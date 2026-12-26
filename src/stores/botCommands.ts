/**
 * Bots' commands: which ones can be used in a room, using them, pressing the buttons and menus on
 * a bot's messages, filling in its forms, and the answers only the person who did any of that
 * gets. Those answers are stored nowhere: they stay on this page until dismissed.
 */
import { createEffect, createRoot, createSignal, on } from 'solid-js';
import { createStore, produce, reconcile, unwrap } from 'solid-js/store';
import {
  COMMAND_TYPE,
  listRoomCommands,
  OPTION_TYPE,
  postInteraction,
  type BotCommand,
  type BotCommands,
  type BotForm,
  type CommandChoice,
  type CommandOption,
  type GivenOption,
  type InteractionResponse,
  type PressInput,
  type SendFormInput,
  type UseCommandInput,
} from '../api/commands';
import type { MessageComponent } from '../api/messages';
import type { RoomParticipant } from '../api/rooms';
import { isApiError } from '../api/ApiError';
import { t } from '../i18n';
import { translateCaughtApiError } from '../lib/formatApiError';
import { onStargateEvent } from '../services/stargate/client';
import { auth } from './auth';
import type { ContextMenuItem } from './contextMenu';
import { jumpToPresent, messages, setMessages, type DecryptedMessage } from './messages';

/** A slash command as someone types it: with subcommands, one entry for each. */
export interface SlashEntry {
  key: string;
  bot: RoomParticipant;
  command: BotCommand;
  /** The group and subcommand, outermost first. */
  path: string[];
  /** "tag add" */
  name: string;
  description: string;
  options: CommandOption[];
}

export interface CommandReply {
  key: string;
  interactionId: string;
  roomId: string;
  bot: RoomParticipant;
  type: number;
  /** '' when it answers something pressed rather than a command. */
  name: string;
  /** `waiting` for a first answer, `thinking` once the bot said it is working on it. */
  state: 'waiting' | 'thinking' | 'failed' | 'message';
  /** The answer will be for this person only. */
  ephemeral: boolean;
  message?: DecryptedMessage;
  error?: string;
  /** The message it is drawn after: the newest one with an id up to this. */
  after: string;
  at: string;
}

/** Something pressed on a message, until the bot reacts to it. */
export interface PressState {
  customId: string;
  busy: boolean;
  error?: string;
}

interface State {
  rooms: Record<string, BotCommands[]>;
  replies: Record<string, CommandReply[]>;
  /** By message id: one press at a time on each. */
  presses: Record<string, PressState | undefined>;
}

const [state, setState] = createStore<State>({ rooms: {}, replies: {}, presses: {} });

/** A list is asked for again after this long: roles change without a word about commands. */
const FRESH_MS = 60_000;
/** How long a bot has to say anything, and to finish what it said it is working on. */
const ANSWER_MS = 6_000;
const THINKING_MS = 15 * 60_000;
const CHOICES_MS = 4_000;
const MAX_REPLIES = 30;

const loadedAt = new Map<string, number>();
const loads = new Map<string, Promise<void>>();
/** Moves on whenever lists went stale, so an open room asks again. */
const [stale, setStale] = createSignal(0);

function load(roomId: string): Promise<void> {
  const running = loads.get(roomId);
  if (running) return running;
  const user = auth.user?.id;
  const p = listRoomCommands(roomId)
    .then(({ bots }) => {
      if (auth.user?.id !== user) return;
      loadedAt.set(roomId, Date.now());
      setState('rooms', roomId, bots);
    })
    // An older server, or a room that takes no commands: nothing to offer.
    .catch(() => void loadedAt.set(roomId, Date.now()))
    .finally(() => loads.delete(roomId));
  loads.set(roomId, p);
  return p;
}

/** Have the room's commands ready. Tracks: runs again in an effect when they may have changed. */
export function ensureRoomCommands(roomId: string): void {
  stale();
  if (Date.now() - (loadedAt.get(roomId) ?? 0) > FRESH_MS) void load(roomId);
}

const flatCache = new WeakMap<BotCommands[], SlashEntry[]>();

export function slashEntries(roomId: string): SlashEntry[] {
  const bots = state.rooms[roomId];
  if (!bots) return [];
  const cached = flatCache.get(bots);
  if (cached) return cached;
  const out: SlashEntry[] = [];
  for (const { bot, commands } of bots) {
    for (const command of commands) {
      if (command.type !== COMMAND_TYPE.slash) continue;
      const walk = (path: string[], description: string, options: CommandOption[]) => {
        const nested = options.filter((o) => o.type === OPTION_TYPE.subcommand || o.type === OPTION_TYPE.group);
        if (nested.length) {
          for (const o of nested) walk([...path, o.name], o.description, o.options ?? []);
          return;
        }
        const name = [command.name, ...path].join(' ');
        out.push({ key: `${command.id}:${name}`, bot, command, path, name, description, options });
      };
      walk([], command.description, command.options ?? []);
    }
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

/** The "Bot commands" row of a person's or a message's menu; none when there are no commands. */
export function commandMenuItems(roomId: string | undefined, type: number, targetId: string): ContextMenuItem[] {
  const bots = roomId ? state.rooms[roomId] : undefined;
  if (!roomId || !bots) return [];
  const submenu = bots.flatMap(({ bot, commands }) =>
    commands
      .filter((c) => c.type === type)
      .map((command) => ({
        label: command.name,
        section: bot.display_name || bot.username,
        onClick: () => void runMenuCommand(roomId, bot, command, targetId),
      }))
  );
  return submenu.length ? [{ label: t('commands.menu'), icon: 'fa-robot', submenu, onClick: () => undefined }] : [];
}

const ERRORS: Record<string, string> = {
  unknown_command: 'gone',
  command_changed: 'changed',
  command_not_allowed: 'notAllowed',
  bot_offline: 'offline',
  room_encrypted: 'encrypted',
  instance_unreachable: 'unreachable',
  instance_too_old: 'tooOld',
  command_needs_more: 'needsMore',
  unknown_component: 'pressGone',
  form_expired: 'formOver',
};

export function commandErrorText(err: unknown): string {
  const key = isApiError(err) && err.code ? ERRORS[err.code] : undefined;
  return key ? t(`commands.errors.${key}`) : translateCaughtApiError(err, t).join(' ') || t('commands.errors.failed');
}

// ---- interactions ------------------------------------------------------------------------------

interface Mine {
  roomId: string;
  bot: RoomParticipant;
  type: number;
  name: string;
  /** What was pressed, when it was not a command. */
  press?: { messageId: string; customId: string };
}
/** What was used from this page. Every device of the account hears the answers; the one that
 * asked shows them. */
const mine = new Map<string, Mine>();
const waitingChoices = new Map<string, (choices: CommandChoice[]) => void>();
/** Answers that came before the request's own reply said which interaction it is. */
let asking = 0;
let early: InteractionResponse[] = [];
const timers = new Map<string, ReturnType<typeof setTimeout>>();

/** Sends a use and hands `started` its id before any answer to it is handled. */
async function ask(roomId: string, input: UseCommandInput | PressInput | SendFormInput, started: (id: string) => void): Promise<void> {
  asking++;
  try {
    const { id } = await postInteraction(roomId, input);
    started(id);
    const now = early.filter((e) => e.interaction_id === id);
    early = early.filter((e) => e.interaction_id !== id);
    now.forEach(answer);
  } finally {
    if (--asking === 0) early = [];
  }
}

function patchReply(roomId: string, key: string, patch: Partial<CommandReply>) {
  setState('replies', roomId, (r) => r.key === key, patch);
}

function newestId(roomId: string): string {
  const list = messages.byRoom[roomId] ?? [];
  for (let i = list.length - 1; i >= 0; i--) if (/^\d+$/.test(list[i]!.id)) return list[i]!.id;
  return '0';
}

function addReply(reply: CommandReply) {
  setState('replies', reply.roomId, (prev) => [...(prev ?? []), reply].slice(-MAX_REPLIES));
  // Someone at the end of the room sees it; someone further up is left where they are.
  setMessages('scrollToBottomTick', reply.roomId, (n) => (n ?? 0) + 1);
}

export function dismissReply(roomId: string, key: string): void {
  clearTimeout(timers.get(key));
  timers.delete(key);
  setState('replies', roomId, (prev) => (prev ?? []).filter((r) => r.key !== key));
}

function failAfter(roomId: string, key: string, ms: number) {
  clearTimeout(timers.get(key));
  timers.set(
    key,
    setTimeout(() => {
      timers.delete(key);
      patchReply(roomId, key, { state: 'failed', error: t('commands.errors.noAnswer') });
    }, ms)
  );
}

function row(id: string, m: Mine, over: Partial<CommandReply> & Pick<CommandReply, 'state'>): CommandReply {
  return {
    key: id,
    interactionId: id,
    roomId: m.roomId,
    bot: m.bot,
    type: m.type,
    name: m.name,
    ephemeral: true,
    after: newestId(m.roomId),
    at: new Date().toISOString(),
    ...over,
  };
}

function begin(id: string, m: Mine) {
  mine.set(id, m);
  addReply(row(id, m, { state: 'waiting' }));
  failAfter(m.roomId, id, ANSWER_MS);
  if (messages.hasMoreNewer[m.roomId]) void jumpToPresent(m.roomId);
  else setMessages('scrollToBottomForce', m.roomId, (n) => (n ?? 0) + 1);
}

// ---- buttons, menus and forms --------------------------------------------------------------------

export const pressState = (messageId: string): PressState | undefined => state.presses[messageId];

const pressTimers = new Map<string, ReturnType<typeof setTimeout>>();

function setPress(messageId: string, press: PressState | undefined) {
  clearTimeout(pressTimers.get(messageId));
  pressTimers.delete(messageId);
  setState('presses', messageId, press);
  if (press?.busy) {
    pressTimers.set(
      messageId,
      setTimeout(() => setPress(messageId, { ...press, busy: false, error: t('commands.errors.noAnswer') }), ANSWER_MS)
    );
  }
}

export interface PressedMessage {
  id: string;
  roomId: string;
  bot: RoomParticipant;
  /** Of one only this person sees. */
  token?: string;
}

/** Press a button, or send what was picked in a menu. What went wrong is said by the message. */
export async function pressComponent(m: PressedMessage, c: MessageComponent, values?: string[]): Promise<void> {
  if (state.presses[m.id]?.busy) return;
  const customId = c.custom_id ?? '';
  setPress(m.id, { customId, busy: true });
  try {
    await ask(
      m.roomId,
      {
        type: 3,
        bot_id: m.bot.id,
        ...(m.token ? { token: m.token } : { message_id: m.id }),
        custom_id: customId,
        component_type: c.type,
        ...(values ? { values } : {}),
      },
      (id) => mine.set(id, { roomId: m.roomId, bot: m.bot, type: 0, name: '', press: { messageId: m.id, customId } })
    );
  } catch (err) {
    setPress(m.id, { customId, busy: false, error: commandErrorText(err) });
  }
}

export interface OpenForm {
  form: BotForm;
  bot: RoomParticipant;
  roomId: string;
  interactionId: string;
}

/** The form a bot asked for, until it is sent or closed. */
const [openForm, setOpenForm] = createSignal<OpenForm | null>(null);
export { openForm };
export const closeForm = () => setOpenForm(null);

/** Send a form. Throws the refusal, for the form to show with what was written still in it. */
export async function sendForm(open: OpenForm, fields: Record<string, string>): Promise<void> {
  const from = mine.get(open.interactionId);
  if (!from) throw new Error('unknown form');
  await ask(from.roomId, { type: 5, bot_id: open.bot.id, token: open.form.token, interaction_id: open.interactionId, fields }, (id) => {
    if (!from.press) return begin(id, from);
    mine.set(id, from);
    setPress(from.press.messageId, { customId: from.press.customId, busy: true });
  });
}

/** Use a command. Throws the refusal, for the form to show beside what was typed. */
export async function useSlashCommand(roomId: string, e: SlashEntry, options: GivenOption[]): Promise<void> {
  try {
    await ask(roomId, request(e, options, 2), (id) => begin(id, { roomId, bot: e.bot, type: COMMAND_TYPE.slash, name: e.name }));
  } catch (err) {
    if (isApiError(err) && (err.code === 'command_changed' || err.code === 'unknown_command' || err.code === 'command_not_allowed')) await reload(roomId);
    throw err;
  }
}

function reload(roomId: string): Promise<void> {
  loadedAt.delete(roomId);
  return load(roomId);
}

function request(e: SlashEntry, options: GivenOption[], type: 2 | 4): UseCommandInput {
  const nested = e.path.reduceRight<GivenOption[]>((inner, name) => [{ name, options: inner }], options);
  return { type, bot_id: e.bot.id, command_id: e.command.id, version: e.command.version, options: nested };
}

async function runMenuCommand(roomId: string, bot: RoomParticipant, command: BotCommand, targetId: string): Promise<void> {
  const m: Mine = { roomId, bot, type: command.type, name: command.name };
  const use = (c: BotCommand) =>
    ask(roomId, { type: 2, bot_id: bot.id, command_id: c.id, version: c.version, target_id: targetId }, (id) => begin(id, m));
  try {
    try {
      await use(command);
    } catch (err) {
      // It takes no arguments, so a newer version of it can be used just the same.
      if (!isApiError(err) || err.code !== 'command_changed') throw err;
      await reload(roomId);
      const again = state.rooms[roomId]?.find((b) => b.bot.id === bot.id)?.commands.find((c) => c.id === command.id);
      if (!again) throw err;
      await use(again);
    }
  } catch (err) {
    addReply({ ...row(`refused-${Date.now()}`, m, { state: 'failed', error: commandErrorText(err) }), interactionId: '' });
  }
}

/** What the bot suggests for the option being typed; none when it does not say in time. */
export async function askChoices(roomId: string, e: SlashEntry, options: GivenOption[]): Promise<CommandChoice[]> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let id = '';
  try {
    return await new Promise<CommandChoice[]>((resolve) => {
      timer = setTimeout(() => resolve([]), CHOICES_MS);
      ask(roomId, request(e, options, 4), (got) => waitingChoices.set((id = got), resolve)).catch(() => resolve([]));
    });
  } finally {
    clearTimeout(timer);
    waitingChoices.delete(id);
  }
}

function answer(e: InteractionResponse): void {
  if (e.kind === 'choices') {
    waitingChoices.get(e.interaction_id)?.(e.choices ?? []);
    return;
  }
  const m = mine.get(e.interaction_id);
  if (!m) return;
  // Whatever it is, the bot has reacted to what was pressed.
  if (m.press && state.presses[m.press.messageId]?.customId === m.press.customId) setPress(m.press.messageId, undefined);
  const open = (state.replies[m.roomId] ?? []).find((r) => r.key === e.interaction_id && r.state !== 'message');
  const message = e.message && ({ ...e.message, notEncrypted: true, attachments: [] } as DecryptedMessage);
  switch (e.kind) {
    case 'deferred':
      if (open) patchReply(m.roomId, open.key, { state: 'thinking', ephemeral: !!e.ephemeral, error: undefined });
      else if (m.press) addReply(row(e.interaction_id, m, { state: 'thinking', ephemeral: !!e.ephemeral }));
      else return;
      failAfter(m.roomId, e.interaction_id, THINKING_MS);
      return;
    case 'message':
      if (!message) return;
      if (open) {
        clearTimeout(timers.get(open.key));
        patchReply(m.roomId, open.key, { state: 'message', ephemeral: true, message, error: undefined, after: newestId(m.roomId) });
      } else {
        addReply({ ...row(e.interaction_id, m, { state: 'message', message, at: message.created_at }), key: message.id });
      }
      return;
    case 'update':
      if (message) setState('replies', m.roomId, (r) => r.message?.id === message.id, 'message', (was) => reconcile(updated(message, was, e.keep))(was));
      return;
    case 'form':
      if (open) dismissReply(m.roomId, open.key);
      // One that comes late does not take what is being written in another.
      if (e.form && !openForm()) setOpenForm({ form: e.form, bot: m.bot, roomId: m.roomId, interactionId: e.interaction_id });
      return;
    case 'failed': {
      const error = t('commands.errors.noAnswer');
      if (open) {
        clearTimeout(timers.get(open.key));
        timers.delete(open.key);
        patchReply(m.roomId, open.key, { state: 'failed', error });
      } else if (m.press) setPress(m.press.messageId, { customId: m.press.customId, busy: false, error });
      return;
    }
    case 'done': // it is in the room, for everyone
    case 'delete': {
      const gone = e.kind === 'delete' && e.message_id ? state.replies[m.roomId]?.find((r) => r.message?.id === e.message_id) : open;
      if (gone) dismissReply(m.roomId, gone.key);
    }
  }
}

/** A private answer after a change to it, with the parts the bot left alone as they were. */
function updated(next: DecryptedMessage, was: DecryptedMessage | undefined, keep: InteractionResponse['keep']): DecryptedMessage {
  if (!was || !keep?.length) return next;
  const old = unwrap(was);
  const out = { ...next };
  if (keep.includes('plaintext')) out.plaintext = old.plaintext;
  if (keep.includes('embeds')) out.embeds = old.embeds;
  if (keep.includes('components')) {
    out.components = old.components;
    out.component_token = old.component_token;
  }
  return out;
}

export const commandReplies = (roomId: string): CommandReply[] => state.replies[roomId] ?? [];

function markStale() {
  loadedAt.clear();
  setStale((n) => n + 1);
}

function clear() {
  timers.forEach((timer) => clearTimeout(timer));
  timers.clear();
  pressTimers.forEach((timer) => clearTimeout(timer));
  pressTimers.clear();
  setOpenForm(null);
  mine.clear();
  waitingChoices.clear();
  early = [];
  loadedAt.clear();
  setState(
    produce((s) => {
      s.rooms = {};
      s.replies = {};
      s.presses = {};
    })
  );
}

/** Register the gateway handler. Call once on app init. */
export function initBotCommandsHandler(): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const off = onStargateEvent((evt) => {
    if (evt.t !== 'INTERACTION_RESPONSE' && evt.t !== 'SPACE_COMMANDS_UPDATE') return;
    const d = ((evt.d as Record<string, unknown>)?.d ?? evt.d) as Record<string, unknown>;
    if (evt.t === 'INTERACTION_RESPONSE') {
      const e = d as unknown as InteractionResponse;
      if (asking && !mine.has(e.interaction_id) && !waitingChoices.has(e.interaction_id)) early.push(e);
      else answer(e);
      return;
    }
    // Everyone in the space hears this at once: spread the asking out.
    timer ??= setTimeout(() => {
      timer = undefined;
      markStale();
    }, Math.random() * 3000);
  });
  return () => {
    clearTimeout(timer);
    off();
  };
}

createRoot(() =>
  createEffect(
    on(
      () => auth.user?.id,
      (id, was) => {
        if (was && id !== was) clear();
      }
    )
  )
);
