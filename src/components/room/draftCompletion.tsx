import type { Component } from 'solid-js';
import { createEffect, createMemo, createSignal, For, onMount, Show, untrack } from 'solid-js';
import type { RoomParticipant } from '../../api/rooms';
import type { SpaceRole, SpaceRoom } from '../../api/spaces';
import type { CustomEmoji } from '../../api/emojis';
import { t } from '../../i18n';
import { emojiCatalogIfLoaded, loadEmojiCatalog, searchEmoji, withSkinTone, type EmojiCatalog } from '../../lib/emoji/data';
import { spaceRoleColorHex } from '../../lib/spacePermissions';
import { resolveProfile } from '../../lib/spaceProfile';
import { buildMentionCatalog, catalogOfMessage, draftFromWire, draftNameFor, EMPTY_CATALOG, mergeCatalogs, personNames, serializeDraft, type MentionCatalog } from '../../lib/utils/mentions';
import { appearance } from '../../stores/appearance';
import type { SlashEntry } from '../../stores/botCommands';
import { formatHandle, isRemoteUser } from '../../stores/instance';
import { appMenuItem } from '../../theme/appChrome';
import { BotTag } from '../BotTag';
import { Emoji } from '../emoji/Emoji';
import { MessageAvatar } from '../messageList/MessageAvatar';
import { Icon } from '../ui/Icon';

/** What can be named in a message here, for the suggestions after `@`, `#` and `:`. */
export interface MentionSources {
  /** Room participants for @mention dropdown (excluding current user if provided) */
  participants?: RoomParticipant[];
  /** Space channels only: roles offered in the @mention dropdown. */
  spaceRoles?: SpaceRole[];
  /** Space channels only: text channels offered in the #channel dropdown. */
  spaceRooms?: SpaceRoom[];
  /** Whether @everyone/@here should be offered - space channels gate this on
   * PermMentionEveryone; group PMs (no permission system) can pass true unconditionally;
   * 1:1 PMs should omit/leave false since mass-notifying one other person is meaningless. */
  canMentionEveryone?: boolean;
  currentUserId?: string;
  /** Custom emoji offered by the picker and the :name: completion. */
  customEmojis?: CustomEmoji[];
}

/** What editing a message needs of its room. */
export interface EditMentions extends MentionSources {
  catalog: MentionCatalog;
  /** Everyone the message may already name, those who cannot see this room included. */
  everyone?: RoomParticipant[];
  /** Set where only this space's custom emoji may be used. */
  customEmojiSpaceId?: string;
}

/** `wire` is what the row stands for: picking it writes the first of `names` that means it. */
type Named = { wire: string; names: string[] };

export type Candidate =
  | { kind: 'user'; key: string; label: string; sublabel: string; insertText: string; participant: RoomParticipant; avatar?: string; named: () => Named }
  | { kind: 'role'; key: string; label: string; colorHex: string; insertText: string; named: () => Named }
  | { kind: 'channel'; key: string; label: string; insertText: string; named: () => Named }
  | { kind: 'special'; key: string; label: string; sublabel: string; insertText: string }
  | { kind: 'command'; key: string; label: string; insertText: string; entry: SlashEntry }
  | { kind: 'emoji'; key: string; label: string; sublabel: string; insertText: string; unicode?: string; custom?: CustomEmoji; named?: () => Named };

export interface CompletionState {
  /** Where the text being completed starts and ends in the draft. */
  queryStart: number;
  cursorEnd: number;
  list: Candidate[];
}

const EVERYONE_ROLE_NAME = '@everyone';
const ROOM_TYPE_TEXT = 3;
const SPECIALS: Array<{ token: 'everyone' | 'here'; sublabelKey: string }> = [
  { token: 'everyone', sublabelKey: 'composer.mentionEveryone' },
  { token: 'here', sublabelKey: 'composer.mentionHere' },
];

function isWordChar(c: string | undefined): boolean {
  return c != null && /[\p{L}\p{N}_]/u.test(c);
}

/** What to write for a custom emoji, of which two spaces may have one by the same name. */
export function emojiNamed(e: CustomEmoji): Named {
  return { wire: `<${e.animated ? 'a' : ''}:${e.name}:${e.id}>`, names: [`:${e.name}:`] };
}

/** The people, roles, rooms or emoji that finish the word at the caret. */
function suggestionsAt(textBefore: string, sources: MentionSources, emojiCatalog: () => EmojiCatalog | null): CompletionState | null {
  const pos = textBefore.length;
  const atIndex = textBefore.lastIndexOf('@');
  const hashIndex = sources.spaceRooms?.length ? textBefore.lastIndexOf('#') : -1;
  const colonIndex = textBefore.lastIndexOf(':');
  let triggerIndex = Math.max(atIndex, hashIndex, colonIndex);
  if (triggerIndex === -1) return null;
  const trigger = textBefore[triggerIndex]!;
  // "@sam@exa": the instance of a name being typed out belongs to the name.
  const handle = trigger === '@' ? /(?:^|[^\p{L}\p{N}_])@([^\s@]+@[^\s@]*)$/u.exec(textBefore)?.[1] : undefined;
  if (handle) triggerIndex = pos - handle.length - 1;
  // Only trigger at a word boundary ("email@" / "10:30" must not open the menu).
  if (triggerIndex > 0 && isWordChar(textBefore[triggerIndex - 1])) return null;
  const query = textBefore.slice(triggerIndex + 1);
  if (query.includes('\n') || /\s/.test(query)) return null;
  const q = query.toLowerCase();

  const candidates: Candidate[] = [];
  if (trigger === ':') {
    // Emoji needs a couple of characters so a lone ":" (smileys, times) stays quiet.
    if (q.length < 2) return null;
    for (const c of sources.customEmojis ?? []) {
      if (!c.name.toLowerCase().includes(q)) continue;
      candidates.push({ kind: 'emoji', key: `custom:${c.id}`, label: `:${c.name}:`, sublabel: t('composer.customEmoji'), insertText: `:${c.name}: `, custom: c, named: () => emojiNamed(c) });
      if (candidates.length >= 6) break;
    }
    const cat = emojiCatalog();
    if (cat) {
      for (const e of searchEmoji(cat, q, 8)) {
        const unicode = withSkinTone(e, appearance.emojiSkinTone);
        candidates.push({ kind: 'emoji', key: `u:${e.hexcode}`, label: `:${e.shortcode}:`, sublabel: e.label, insertText: `${unicode} `, unicode });
      }
    }
  } else if (trigger === '#') {
    for (const r of sources.spaceRooms ?? []) {
      if (r.type !== ROOM_TYPE_TEXT || !r.name) continue;
      if (q !== '' && !r.name.toLowerCase().startsWith(q)) continue;
      candidates.push({ kind: 'channel', key: `channel:${r.id}`, label: r.name, insertText: `#${r.name} `, named: () => ({ wire: `<#${r.id}>`, names: [`#${r.name}`] }) });
    }
  } else {
    // Including yourself: mentioning yourself is legitimate and Discord allows it, but the
    // list used to filter the current user out, so typing your own name after `@` produced
    // nothing at all. Self is flagged instead, so the row is identifiable rather than just
    // mysteriously present.
    //
    // In a space the row shows the member's space profile (nickname, space avatar), and
    // typing their nickname, display name or username finds them. What gets inserted stays
    // `@username`, with the instance where someone else has the name too: handles are unique
    // and nicknames are not, and the draft tokenizer only ever converts the exact username.
    for (const p of sources.participants ?? []) {
      const prof = resolveProfile(p, p);
      const username = p.username ?? '';
      if (!username) continue;
      if (q !== '') {
        const keys = [prof.nick, p.display_name, username, handle && `${username}@${p.home_domain ?? ''}`];
        if (!keys.some((k) => !!k && k.toLowerCase().startsWith(q))) continue;
      }
      const isSelf = p.id === sources.currentUserId;
      candidates.push({
        kind: 'user',
        key: `user:${p.id}`,
        label: prof.name,
        sublabel: isSelf ? t('common.you') : `@${formatHandle(p)}`,
        insertText: `@${username} `,
        participant: p,
        avatar: prof.avatar,
        named: () => ({ wire: `<@${p.id}>`, names: buildMentionCatalog({ participants: [p] }).users.flatMap(personNames) }),
      });
    }
    // Roles: the mentionable ones, or every one for someone who may mention @everyone (the
    // same permission lets them ping any role, Discord's rule and the server's). People come
    // first, but the list is capped at 12, so the people are trimmed to leave the roles that
    // match a few rows - with a dozen members a role could otherwise never be suggested.
    const roleMatches = (sources.spaceRoles ?? []).filter(
      (r) => r.name !== EVERYONE_ROLE_NAME && (r.mentionable || sources.canMentionEveryone) && (q === '' || r.name.toLowerCase().startsWith(q))
    );
    const specials = sources.canMentionEveryone ? SPECIALS.filter((sp) => q === '' || sp.token.startsWith(q)) : [];
    const userCap = 12 - Math.min(roleMatches.length, 4) - specials.length;
    if (candidates.length > userCap) candidates.length = Math.max(0, userCap);
    for (const r of roleMatches.slice(0, 12 - candidates.length - specials.length)) {
      candidates.push({
        kind: 'role',
        key: `role:${r.id}`,
        label: r.name,
        colorHex: spaceRoleColorHex(r.color),
        insertText: `@${r.name} `,
        named: () => ({ wire: `<@&${r.id}>`, names: [`@${r.name}`] }),
      });
    }
    for (const sp of specials) {
      candidates.push({
        kind: 'special',
        key: `special:${sp.token}`,
        label: sp.token,
        sublabel: t(sp.sublabelKey),
        insertText: `@${sp.token} `,
      });
    }
  }
  if (candidates.length === 0) return null;
  return { queryStart: triggerIndex, cursorEnd: pos, list: candidates.slice(0, 12) };
}

/**
 * The suggestions for a field a message is written in: the composer, and the box for editing a
 * message. The field draws them with DraftCompletionList and hands its keys to `handleKey` first.
 */
export function createDraftCompletion(opts: {
  draft: () => string;
  cursorPos: () => number;
  sources: () => MentionSources;
  /** What the draft is read with when it is sent. */
  catalog: () => MentionCatalog | undefined;
  /** Something else that may take the whole draft (a bot's command), asked first. */
  first?: () => CompletionState | null;
  onSelect: (candidate: Candidate, state: CompletionState) => void;
}) {
  const [emojiCatalog, setEmojiCatalog] = createSignal<EmojiCatalog | null>(emojiCatalogIfLoaded());
  // The Unicode catalogue backs :shortcode: completion and serialization; load it once
  // the field exists rather than on first keystroke, so the first ":smi" already works.
  onMount(() => {
    if (!emojiCatalog()) loadEmojiCatalog().then(setEmojiCatalog).catch(() => undefined);
  });

  const [selected, setSelected] = createSignal(0);
  /** Escape put the suggestions for the word starting here away. */
  const [dismissed, setDismissed] = createSignal<number | null>(null);
  const found = createMemo(() => opts.first?.() ?? suggestionsAt(opts.draft().slice(0, opts.cursorPos()), opts.sources(), emojiCatalog));
  createEffect(() => {
    if (!found()) setSelected(0);
    if (found()?.queryStart !== dismissed()) setDismissed(null);
  });
  const state = () => {
    const s = found();
    return s && s.queryStart !== dismissed() ? s : null;
  };
  const list = () => state()?.list ?? [];
  const maxIndex = () => Math.max(0, list().length - 1);
  const index = () => Math.min(selected(), maxIndex());
  let menuEl: HTMLElement | undefined;

  function move(to: number) {
    setSelected(Math.max(0, Math.min(to, maxIndex())));
    menuEl?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }
  function select(candidate: Candidate) {
    const s = state();
    if (!s) return;
    const named = 'named' in candidate ? candidate.named?.() : undefined;
    const insertText = named ? `${draftNameFor(named.wire, named.names, opts.catalog() ?? EMPTY_CATALOG)} ` : candidate.insertText;
    opts.onSelect({ ...candidate, insertText }, s);
    setSelected(0);
  }
  /** True when the key was for the suggestions and the field should leave it alone. */
  function handleKey(e: KeyboardEvent): boolean {
    if (!state()) return false;
    // An arrow with a modifier is not the composer's: Alt+Up and Alt+Down change rooms, and
    // taking them here left those shortcuts dead whenever the empty box had focus.
    const chord = e.altKey || e.ctrlKey || e.metaKey;
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && !chord) {
      e.preventDefault();
      move(index() + (e.key === 'ArrowDown' ? 1 : -1));
      return true;
    }
    if (e.key === 'Enter' || e.key === 'Tab') {
      const candidate = list()[index()];
      if (candidate) {
        e.preventDefault();
        select(candidate);
      }
      return true;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      setSelected(0);
      setDismissed(state()!.queryStart);
      return true;
    }
    return false;
  }

  return { open: () => state() !== null, list, index, setIndex: setSelected, select, handleKey, menuRef: (el: HTMLElement) => (menuEl = el) };
}

/** A stored message as a draft to edit, and the way back. */
export function createEditDraft(wire: string, mentions: () => EditMentions | undefined) {
  // What the message names is taken once, as it was when the edit began, and wins over the
  // room's: of two roles or rooms with one name, `@name` stays the one the message meant.
  const own = untrack(() => {
    const m = mentions();
    return catalogOfMessage(wire, { participants: m?.everyone ?? m?.participants, rooms: m?.spaceRooms, roles: m?.catalog.roles });
  });
  const catalog = createMemo(() => mergeCatalogs(own, mentions()?.catalog ?? EMPTY_CATALOG));
  const text = draftFromWire(wire, untrack(catalog));
  return {
    text,
    catalog,
    /** Null when the text is as it was: saving that leaves the message alone. */
    toWire: (draft: string): string | null => (draft.trim() === text.trim() ? null : serializeDraft(draft.trim(), catalog())),
  };
}

export type DraftCompletion = ReturnType<typeof createDraftCompletion>;

/** The rows; the field places the panel around them. */
export const DraftCompletionList: Component<{ completion: DraftCompletion }> = (props) => (
  <div class="flex flex-col gap-0.5" ref={(el) => props.completion.menuRef(el)}>
    <For each={props.completion.list()}>
      {(c, i) => (
        <button
          type="button"
          role="option"
          aria-selected={i() === props.completion.index()}
          class={`${appMenuItem} ${
            i() === props.completion.index()
              ? 'bg-primary/15 text-foreground ring-1 ring-inset ring-primary/20'
              : 'text-foreground hover:bg-accent/70'
          }`}
          onMouseEnter={() => props.completion.setIndex(i())}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => props.completion.select(c)}
        >
          <Show when={c.kind === 'user'}>
            <MessageAvatar
              name={c.label}
              avatar={(c as { avatar?: string }).avatar}
              user={(c as { participant: RoomParticipant }).participant}
              class="size-6 text-[11px]"
            />
            <span class="truncate">{c.label}</span>
            <BotTag bot={(c as { participant: RoomParticipant }).participant.bot} size="xs" class="ms-0" />
            <span class="truncate text-xs text-muted-foreground">
              {(c as { sublabel?: string }).sublabel}
            </span>
          </Show>
          <Show when={c.kind === 'command' && c.entry} keyed>
            {(entry) => (
              <>
                <MessageAvatar name={entry.bot.display_name || entry.bot.username} avatar={entry.bot.avatar} user={entry.bot} class="size-6 text-[11px]" />
                <span class="flex min-w-0 flex-1 flex-col">
                  <span class="truncate font-medium"><bdi>/{entry.name}</bdi></span>
                  <span class="truncate text-xs text-muted-foreground"><bdi>{entry.description}</bdi></span>
                </span>
                <span class="max-w-[40%] shrink-0 truncate text-xs text-muted-foreground" dir="auto">
                  {entry.bot.display_name || entry.bot.username}
                  <Show when={isRemoteUser(entry.bot)}> · {entry.bot.home_domain}</Show>
                </span>
              </>
            )}
          </Show>
          <Show when={c.kind === 'role'}>
            <span class="flex size-6 shrink-0 items-center justify-center">
              <span
                class="size-2.5 rounded-full ring-1 ring-border/40"
                style={{ 'background-color': (c as { colorHex: string }).colorHex }}
              />
            </span>
            <span class="truncate">{c.label}</span>
            <span class="truncate text-xs text-muted-foreground">{t('composer.role')}</span>
          </Show>
          <Show when={c.kind === 'channel'}>
            <span class="flex size-6 shrink-0 items-center justify-center text-muted-foreground">
              <Icon class="fa-solid fa-hashtag text-xs" aria-hidden="true" />
            </span>
            <span class="truncate">{c.label}</span>
            <span class="truncate text-xs text-muted-foreground">{t('composer.room')}</span>
          </Show>
          <Show when={c.kind === 'special'}>
            <span class="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/20 text-primary">
              <Icon class="fa-solid fa-at text-[11px]" aria-hidden="true" />
            </span>
            <span class="truncate">@{c.label}</span>
            <span class="truncate text-xs text-muted-foreground">
              {(c as { sublabel?: string }).sublabel}
            </span>
          </Show>
          <Show when={c.kind === 'emoji'}>
            {(() => {
              const ec = c as Extract<Candidate, { kind: 'emoji' }>;
              return (
                <>
                  <span class="flex size-6 shrink-0 items-center justify-center">
                    <Show when={ec.custom} fallback={<Emoji emoji={ec.unicode!} class="!m-0 !size-5" />}>
                      <img src={ec.custom!.url} alt="" class="size-5 object-contain" />
                    </Show>
                  </span>
                  <span class="truncate">{ec.label}</span>
                  <span class="truncate text-xs text-muted-foreground">{ec.sublabel}</span>
                </>
              );
            })()}
          </Show>
        </button>
      )}
    </For>
  </div>
);
