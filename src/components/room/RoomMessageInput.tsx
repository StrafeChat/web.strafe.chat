import { quickTimeItems } from '../../lib/quickTimes';
import { showContextMenu, type ContextMenuItem } from '../../stores/contextMenu';
import { setScheduleRequest } from '../../stores/scheduledMessages';
import { Icon } from '../ui/Icon';
import { isTouchKeyboard, returnSends } from '../../lib/touchInput';
import { recordMediaDimensions } from '../../lib/mediaDimensions';
import type { Component, JSX } from 'solid-js';
import { createEffect, createMemo, createSignal, For, Show, onCleanup, onMount, untrack } from 'solid-js';
import { Portal } from 'solid-js/web';
import type { RoomParticipant } from '../../api/rooms';
import type { SpaceRole, SpaceRoom } from '../../api/spaces';
import type { CustomEmoji } from '../../api/emojis';
import { spaceRoleColorHex } from '../../lib/spacePermissions';
import { EMPTY_CATALOG, tokenizeDraft, type MentionCatalog } from '../../lib/utils/mentions';
import { resolveProfile } from '../../lib/spaceProfile';
import { emojiCatalogIfLoaded, loadEmojiCatalog, searchEmoji, withSkinTone, type EmojiCatalog } from '../../lib/emoji/data';
import type { PendingAttachment } from '../../lib/attachments/draft';
import { attachmentKind, fileIcon, formatFileSize, isVoiceMessage } from '../../lib/attachments/format';
import {
  isVoiceRecordingSupported,
  startVoiceRecording,
  VOICE_MESSAGE_MAX_MS,
  VoiceRecorderError,
  type VoiceRecorderHandle,
} from '../../lib/voiceRecorder';
import { appearance } from '../../stores/appearance';
import { settings } from '../../stores/settings';
import { appComposerCard, appComposerStrip, appMenuItem, appMenuPanel, zLayer } from '../../theme/appChrome';
import { IconButton } from '../ui/IconButton';
import { MessageAvatar } from '../messageList/MessageAvatar';
import { Emoji } from '../emoji/Emoji';
import { ExpressionPicker, type ExpressionTab } from '../emoji/ExpressionPicker';
import { VoiceMessagePlayer } from '../media';
import { WAVEFORM_BARS } from '../media/waveform';
import { VoiceRecordingBar } from './VoiceRecordingBar';
import { LatexPreview } from './LatexPreview';
import { isMdViewport } from '../../stores/mobileShellLayout';
import { requestEditLastMessage } from '../../lib/chatShortcuts';
import { TypingIndicator, type TypingPerson } from './TypingIndicator';
import { t } from '../../i18n';
import { BotTag } from '../BotTag';
import { ensureRoomCommands, slashEntries, type SlashEntry } from '../../stores/botCommands';
import { isRemoteUser } from '../../stores/instance';
import { CommandForm } from './CommandForm';

export interface ReplyTarget {
  /** Author of the message being replied to. */
  name: string;
  colorHex?: string;
  /** One-line preview of that message ('' when unavailable). */
  preview: string;
  /** Whether sending notifies the author, with its switch. Null when there is nobody to
   * notify (your own message, a webhook's) or a reply notifies them anyway (a one-to-one PM). */
  mention: boolean | null;
  onToggleMention: () => void;
  onJump?: () => void;
  onCancel: () => void;
}

export interface RoomMessageInputProps {
  editMode?: { onCancel: () => void };
  draft: string;
  onInput: (e: InputEvent) => void;
  onSubmit: (e: Event) => void;
  /** A send is in flight: block a second submit without disabling the textarea. Disabling
   * it would blur it - and on a phone that closes the keyboard on every message. */
  sending?: boolean;
  placeholder: string;
  disabled: boolean;
  inputRef: (el: HTMLTextAreaElement | undefined) => void;
  /** Who is currently typing here, oldest first. The indicator stacks their avatars. */
  typingUsers?: TypingPerson[];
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
  /** Space channels: set when the viewer lacks Use External Emojis there, so the picker
   * offers only this space's custom emoji (Discord greys the others out). */
  customEmojiSpaceId?: string;
  currentUserId?: string;
  /** Current selection start in the input (for mention trigger detection) */
  cursorPos?: number;
  /** Called when user selects a completion: replace [queryStart, cursorEnd) with insertText. */
  onInsertMention?: (queryStart: number, cursorEnd: number, insertText: string) => void;
  /** Optional: sync cursor position when user moves caret without typing (arrows, click) */
  onCursorChange?: (pos: number) => void;
  /** When set, the textarea is hidden and this message is shown (e.g. missing send permission). */
  noSendMessage?: string;
  /** Resolves @names / #channels / :emoji: in the draft for the styled overlay. */
  mentionCatalog?: MentionCatalog;
  /** Shown as a strip attached to the top of the box while replying. */
  replyTo?: ReplyTarget | null;
  /** A strip joined to the top of the card (a bridged room's hint), and whether it shows. */
  topNotice?: JSX.Element;
  hasTopNotice?: boolean;
  /** Files queued to go with the next message. */
  attachments?: PendingAttachment[];
  /** Enables the attach button, drag-and-drop and paste-to-attach. */
  onAddFiles?: (files: File[]) => void;
  onRemoveAttachment?: (localId: string) => void;
  /** Validation message from the attachment queue (too large, too many…). */
  attachmentError?: string;
  /** Custom emoji offered by the picker and the :name: completion. */
  customEmojis?: CustomEmoji[];
  /** Send a GIF (its direct .gif URL) as a message, straight from the GIF picker. */
  onSendGif?: (url: string) => void;
  /** Seconds left on this channel's slowmode cooldown (0 = may send). While it counts down
   * the composer shows the number and refuses to submit, as Discord does. */
  slowmodeRemaining?: number;
  /** Send what the composer holds later instead. Left out where that is not offered. */
  onSchedule?: (at: Date) => void;
  /** The room is end-to-end encrypted, which changes who sends a scheduled message. */
  encrypted?: boolean;
  /** The room, where bots' commands may be used in it. */
  commandRoomId?: string;
}

type Candidate =
  | { kind: 'user'; key: string; label: string; sublabel: string; insertText: string; participant: RoomParticipant; avatar?: string }
  | { kind: 'role'; key: string; label: string; colorHex: string; insertText: string }
  | { kind: 'channel'; key: string; label: string; insertText: string }
  | { kind: 'special'; key: string; label: string; sublabel: string; insertText: string }
  | { kind: 'command'; key: string; label: string; insertText: string; entry: SlashEntry }
  | { kind: 'emoji'; key: string; label: string; sublabel: string; insertText: string; unicode?: string; custom?: CustomEmoji };

const MAX_COMMANDS = 50;
const EVERYONE_ROLE_NAME = '@everyone';
const ROOM_TYPE_TEXT = 3;
const SPECIALS: Array<{ token: 'everyone' | 'here'; sublabelKey: string }> = [
  { token: 'everyone', sublabelKey: 'composer.mentionEveryone' },
  { token: 'here', sublabelKey: 'composer.mentionHere' },
];

/** Composer grows with its content up to this height, then scrolls (Discord-style). */
const COMPOSER_MAX_HEIGHT_PX = 200;

/** Typography shared by the textarea and its mirror so they stay glyph-aligned. The
 * horizontal padding leaves room for the attach (left) and the GIF, emoji and voice-message
 * (right) buttons - three size-9 buttons plus their gaps, so the text never runs under them. */
/** `slowmode` widens the right padding for the countdown pill, so text never runs under it. */
/** The round buttons beside the phone composer's field (attach, record). */
const phoneRoundButton =
  'inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-card/80 text-muted-foreground shadow-sm backdrop-blur-md transition-colors active:bg-accent disabled:opacity-50';

const composerTextClass = (slowmode: boolean, schedule: boolean) =>
  // 51px: with the form's 16px gutter and the 1px border, typed text starts on the same line
  // as message text (list padding 16 + avatar 40 + gap 12 = 68px), as Discord lines them up.
  // On a phone only the emoji button sits inside the field (attach and send/record are
  // outside it, as in the native app), and the text is 16px so iOS never zooms in on focus.
  `pl-[51px] ${
    slowmode
      ? schedule
        ? 'pr-[12.875rem] max-md:pr-[7.625rem]'
        : 'pr-[10.5rem] max-md:pr-[5.25rem]'
      : schedule
        ? 'pr-[10.375rem] max-md:pr-[5rem]'
        : 'pr-[8rem] max-md:pr-11'
  } py-[13px] text-sm leading-5 max-md:py-[9px] max-md:pl-4 max-md:text-base max-md:leading-6`;

function isWordChar(c: string | undefined): boolean {
  return c != null && /[\p{L}\p{N}_]/u.test(c);
}

export const RoomMessageInput: Component<RoomMessageInputProps> = (props) => {
  const [selectedIndex, setSelectedIndex] = createSignal(0);
  const [pickerOpen, setPickerOpen] = createSignal(false);
  const [pickerTab, setPickerTab] = createSignal<ExpressionTab>('emoji');
  const [dragDepth, setDragDepth] = createSignal(0);
  const mobile = () => !isMdViewport();

  /** Open the emoji/GIF picker on a tab (or close if that tab is already open). On mobile the
   * picker takes the on-screen keyboard's place, so blur the textarea to dismiss the keyboard. */
  function togglePicker(tab: ExpressionTab) {
    if (pickerOpen() && pickerTab() === tab) {
      setPickerOpen(false);
      return;
    }
    setPickerTab(tab);
    setPickerOpen(true);
    if (mobile()) textareaEl?.blur();
  }
  const [emojiCatalog, setEmojiCatalog] = createSignal<EmojiCatalog | null>(emojiCatalogIfLoaded());
  let textareaEl: HTMLTextAreaElement | undefined;
  let mirrorEl: HTMLDivElement | undefined;
  let fileInputEl: HTMLInputElement | undefined;

  // Desktop expression picker: portaled to <body> and positioned against the toggle buttons,
  // so the room's overflow-hidden scroll area can't clip the tall card (it opens upward from a
  // composer pinned to the bottom - previously the top of the picker was sliced off on short
  // viewports). Measured on open and on resize/scroll; clamped to the viewport, shrinking its
  // height when there isn't room for the full card so it's never cut off.
  let toggleClusterEl: HTMLDivElement | undefined;
  const EXPR_WIDTH = 352; // 22rem
  const EXPR_HEIGHT = 416; // 26rem
  const [exprAnchor, setExprAnchor] = createSignal<
    { left: number; top: number; width: number; height: number } | null
  >(null);
  function measureExprAnchor() {
    const el = toggleClusterEl;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const margin = 8;
    const gap = 8;
    const width = Math.min(EXPR_WIDTH, window.innerWidth - margin * 2);
    const availableAbove = r.top - gap - margin;
    const height = Math.max(0, Math.min(EXPR_HEIGHT, availableAbove));
    const top = r.top - gap - height;
    let left = r.right - width;
    if (left + width > window.innerWidth - margin) left = window.innerWidth - margin - width;
    if (left < margin) left = margin;
    setExprAnchor({ left, top, width, height });
  }
  createEffect(() => {
    if (!pickerOpen() || mobile()) {
      setExprAnchor(null);
      return;
    }
    measureExprAnchor();
    const onReflow = () => measureExprAnchor();
    window.addEventListener('resize', onReflow);
    window.addEventListener('scroll', onReflow, true);
    onCleanup(() => {
      window.removeEventListener('resize', onReflow);
      window.removeEventListener('scroll', onReflow, true);
    });
  });

  // The Unicode catalogue backs :shortcode: completion and serialization; load it once
  // the composer exists rather than on first keystroke, so the first ":smi" already works.
  onMount(() => {
    if (!emojiCatalog()) loadEmojiCatalog().then(setEmojiCatalog).catch(() => undefined);
  });

  function autoGrow(el: HTMLTextAreaElement) {
    // An empty field is always exactly one line. A textarea's scrollHeight counts its
    // placeholder, so a long placeholder in a narrow composer ("Message #some-long-channel")
    // wraps and would inflate the empty box to two lines - which then made the bottom-pinned
    // action buttons sit low instead of centered. Fall back to the CSS min-height until there's
    // real content to grow for.
    if (el.value === '') {
      el.style.height = '';
      el.style.overflowY = 'hidden';
      if (mirrorEl) mirrorEl.scrollTop = 0;
      return;
    }
    el.style.height = 'auto';
    const next = Math.min(el.scrollHeight, COMPOSER_MAX_HEIGHT_PX);
    el.style.height = `${next}px`;
    el.style.overflowY = el.scrollHeight > COMPOSER_MAX_HEIGHT_PX ? 'auto' : 'hidden';
    if (mirrorEl) mirrorEl.scrollTop = el.scrollTop;
  }

  // Re-measure whenever the draft changes (typing, mention insert, clear-after-send).
  createEffect(() => {
    void props.draft;
    const el = textareaEl;
    if (!el) return;
    queueMicrotask(() => autoGrow(el));
  });

  const catalog = () => props.mentionCatalog ?? EMPTY_CATALOG;
  const overlayTokens = createMemo(() => tokenizeDraft(props.draft, catalog()));
  const hasAttachments = () => (props.attachments?.length ?? 0) > 0;
  // Recording blocks sending: the field is hidden behind the recording bar, so an Enter or a
  // click on send must not fire a half-written draft while the mic is hot.
  /** Counting down after a send in a slowmode channel (Discord blocks the send meanwhile). */
  const slowmodeLeft = () => props.slowmodeRemaining ?? 0;
  const canSend = () =>
    (props.draft.trim().length > 0 || hasAttachments()) &&
    !props.disabled &&
    !props.sending &&
    !recording() &&
    slowmodeLeft() === 0;
  /** A slowmode wait does not stop anyone scheduling. */
  const canSchedule = () =>
    !!props.onSchedule && !props.editMode && (props.draft.trim().length > 0 || hasAttachments()) && !props.disabled && !recording();
  const scheduleItems = (): ContextMenuItem[] =>
    quickTimeItems(
      (at) => props.onSchedule?.(at),
      () => setScheduleRequest({ kind: 'pick', encrypted: !!props.encrypted, onPick: (at) => props.onSchedule?.(at) })
    ).map((item) => ({ ...item, section: t(props.encrypted ? 'scheduled.menuEncrypted' : 'scheduled.schedule') }));
  /** The wide layout's send button, for a touch keyboard: once there is something to send, or
   * always where there is no voice message to offer instead. */
  const tabletSend = () => !mobile() && isTouchKeyboard() && !recording() && (canSend() || !!props.sending || !props.onAddFiles);

  // Voice messages. The recorder lives here rather than in the page because it is pure UI
  // state that dies with the composer; the finished clip is handed to the normal
  // attachment queue, so it uploads, encrypts and previews like any other attachment.
  const [recording, setRecording] = createSignal(false);
  const [voiceLevels, setVoiceLevels] = createSignal<number[]>([]);
  const [voiceElapsedMs, setVoiceElapsedMs] = createSignal(0);
  const [voiceError, setVoiceError] = createSignal('');
  let recorder: VoiceRecorderHandle | null = null;
  let recordTimer: number | null = null;
  /** Between the mic click and the recorder actually starting (the permission prompt). The
   * page stays clickable meanwhile, so without this a second click started a second recorder
   * that nothing ever stopped - a live microphone with no UI until the page was reloaded. */
  const [startingRecording, setStartingRecording] = createSignal(false);
  /** Set once the composer is gone: a recorder that finishes starting after that is let go. */
  let disposed = false;

  function clearRecordTimer() {
    if (recordTimer !== null) {
      window.clearInterval(recordTimer);
      recordTimer = null;
    }
  }

  /** Human-readable reason for a failed start, so the UI can say why rather than shrug. */
  function voiceErrorKey(err: unknown): string {
    const reason = err instanceof VoiceRecorderError ? err.reason : 'failed';
    switch (reason) {
      case 'unsupported':
        return t('attachments.voice.unsupported');
      case 'denied':
        return t('attachments.voice.denied');
      case 'unavailable':
        return t('attachments.voice.unavailable');
      default:
        return t('attachments.voice.failed');
    }
  }

  async function beginRecording() {
    if (recording() || startingRecording() || props.disabled) return;
    setVoiceError('');
    setStartingRecording(true);
    let handle: VoiceRecorderHandle;
    try {
      handle = await startVoiceRecording();
    } catch (err) {
      if (!disposed) setVoiceError(voiceErrorKey(err));
      return;
    } finally {
      setStartingRecording(false);
    }
    // The composer went away (the room was left) while the permission prompt was up: there is
    // no UI left to stop this recorder from, so release the microphone now. Likewise if one is
    // somehow already running - this handle would replace it and leave it unstoppable.
    if (disposed || recorder) {
      handle.cancel();
      return;
    }
    recorder = handle;
    setRecording(true);
    setVoiceLevels([]);
    setVoiceElapsedMs(0);
    clearRecordTimer();
    // Poll rather than push: the recorder is deliberately Solid-free, and a 100ms tick is
    // smooth enough for a waveform that grows 72 slots over minutes.
    recordTimer = window.setInterval(() => {
      const h = recorder;
      if (!h) return;
      const elapsed = h.elapsedMs();
      setVoiceElapsedMs(elapsed);
      setVoiceLevels(h.levels().slice(-WAVEFORM_BARS));
      if (elapsed >= VOICE_MESSAGE_MAX_MS) void stopRecording();
    }, 100);
  }

  async function stopRecording() {
    const handle = recorder;
    recorder = null;
    clearRecordTimer();
    if (!handle) return;
    setRecording(false);
    setVoiceLevels([]);
    setVoiceElapsedMs(0);
    const clip = await handle.stop();
    // Left the room while the clip was being finalised: it belongs to that room's composer,
    // which is gone, not to whichever room is on screen now.
    if (disposed) return;
    // A clip shorter than the floor is a mis-click, not a message.
    if (!clip) {
      setVoiceError(t('attachments.voice.tooShort'));
      return;
    }
    props.onAddFiles?.([clip.file]);
  }

  function cancelRecording() {
    recorder?.cancel();
    recorder = null;
    clearRecordTimer();
    setRecording(false);
    setVoiceLevels([]);
    setVoiceElapsedMs(0);
  }

  // Never leave the microphone running if the composer goes away mid-recording.
  onCleanup(() => {
    disposed = true;
    if (recorder) cancelRecording();
  });

  const completion = createMemo(() => {
    const draft = props.draft;
    const pos = props.cursorPos ?? draft.length;
    const textBefore = draft.slice(0, pos);
    if (props.commandRoomId && draft.startsWith('/') && !draft.includes('\n')) {
      const q = textBefore.slice(1).toLowerCase().trimEnd();
      const all = slashEntries(props.commandRoomId);
      const found = [...all.filter((e) => e.name.startsWith(q)), ...all.filter((e) => !e.name.startsWith(q) && e.name.includes(q))];
      if (found.length) {
        const list = found.slice(0, MAX_COMMANDS).map((entry): Candidate => ({ kind: 'command', key: entry.key, label: entry.name, insertText: '', entry }));
        return { queryStart: 0, cursorEnd: draft.length, list };
      }
    }
    const atIndex = textBefore.lastIndexOf('@');
    const hashIndex = props.spaceRooms?.length ? textBefore.lastIndexOf('#') : -1;
    const colonIndex = textBefore.lastIndexOf(':');
    const triggerIndex = Math.max(atIndex, hashIndex, colonIndex);
    if (triggerIndex === -1) return null;
    const trigger = textBefore[triggerIndex]!;
    // Only trigger at a word boundary ("email@" / "10:30" must not open the menu).
    if (triggerIndex > 0 && isWordChar(textBefore[triggerIndex - 1])) return null;
    const query = textBefore.slice(triggerIndex + 1);
    if (query.includes('\n') || /\s/.test(query)) return null;
    const q = query.toLowerCase();

    const candidates: Candidate[] = [];
    if (trigger === ':') {
      // Emoji needs a couple of characters so a lone ":" (smileys, times) stays quiet.
      if (q.length < 2) return null;
      for (const c of props.customEmojis ?? []) {
        if (!c.name.toLowerCase().includes(q)) continue;
        candidates.push({ kind: 'emoji', key: `custom:${c.id}`, label: `:${c.name}:`, sublabel: t('composer.customEmoji'), insertText: `:${c.name}: `, custom: c });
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
      for (const r of props.spaceRooms ?? []) {
        if (r.type !== ROOM_TYPE_TEXT || !r.name) continue;
        if (q !== '' && !r.name.toLowerCase().startsWith(q)) continue;
        candidates.push({ kind: 'channel', key: `channel:${r.id}`, label: r.name, insertText: `#${r.name} ` });
      }
    } else {
      // Including yourself: mentioning yourself is legitimate and Discord allows it, but the
      // list used to filter the current user out, so typing your own name after `@` produced
      // nothing at all. Self is flagged instead, so the row is identifiable rather than just
      // mysteriously present.
      //
      // In a space the row shows the member's space profile (nickname, space avatar), and
      // typing their nickname, display name or username finds them. What gets inserted stays
      // `@username`: handles are unique and nicknames are not, and the draft tokenizer only
      // ever converts the exact username.
      for (const p of props.participants ?? []) {
        const prof = resolveProfile(p, p);
        const username = p.username ?? '';
        if (!username) continue;
        if (q !== '') {
          const keys = [prof.nick, p.display_name, username];
          if (!keys.some((k) => !!k && k.toLowerCase().startsWith(q))) continue;
        }
        const isSelf = p.id === props.currentUserId;
        candidates.push({
          kind: 'user',
          key: `user:${p.id}`,
          label: prof.name,
          sublabel: isSelf ? t('common.you') : `@${username}`,
          insertText: `@${username} `,
          participant: p,
          avatar: prof.avatar,
        });
      }
      // Roles: the mentionable ones, or every one for someone who may mention @everyone (the
      // same permission lets them ping any role, Discord's rule and the server's). People come
      // first, but the list is capped at 12, so the people are trimmed to leave the roles that
      // match a few rows - with a dozen members a role could otherwise never be suggested.
      const roleMatches = (props.spaceRoles ?? []).filter(
        (r) => r.name !== EVERYONE_ROLE_NAME && (r.mentionable || props.canMentionEveryone) && (q === '' || r.name.toLowerCase().startsWith(q))
      );
      const specials = props.canMentionEveryone ? SPECIALS.filter((sp) => q === '' || sp.token.startsWith(q)) : [];
      const userCap = 12 - Math.min(roleMatches.length, 4) - specials.length;
      if (candidates.length > userCap) candidates.length = Math.max(0, userCap);
      for (const r of roleMatches.slice(0, 12 - candidates.length - specials.length)) {
        candidates.push({
          kind: 'role',
          key: `role:${r.id}`,
          label: r.name,
          colorHex: spaceRoleColorHex(r.color),
          insertText: `@${r.name} `,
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
  });

  const completionOpen = () => completion() !== null;
  const completionList = () => completion()?.list ?? [];
  const maxIndex = () => Math.max(0, completionList().length - 1);
  const effectiveSelectedIndex = () => Math.min(selectedIndex(), maxIndex());

  function select(candidate: Candidate) {
    const state = completion();
    if (!state || !props.onInsertMention) return;
    if (candidate.kind === 'command') return startCommand(candidate.entry);
    props.onInsertMention(state.queryStart, state.cursorEnd, candidate.insertText);
    setSelectedIndex(0);
  }

  // A bot's command being filled in takes the field's place.
  const [command, setCommand] = createSignal<SlashEntry | null>(null);
  function startCommand(entry: SlashEntry) {
    setSelectedIndex(0);
    props.onInsertMention?.(0, props.draft.length, '');
    setPickerOpen(false);
    setCommand(entry);
  }
  function endCommand() {
    setCommand(null);
    queueMicrotask(() => textareaEl?.focus());
  }
  createEffect(() => {
    const roomId = props.commandRoomId;
    if (roomId && props.draft.startsWith('/')) ensureRoomCommands(roomId);
  });
  // A command typed out in full, then a space: on to its arguments.
  createEffect(() => {
    const typed = /^\/(\S.*\S|\S)\s$/.exec(props.draft)?.[1]?.toLowerCase();
    if (!typed || !props.commandRoomId) return;
    const found = slashEntries(props.commandRoomId).filter((e) => e.name === typed || e.name.startsWith(`${typed} `));
    if (found.length === 1 && found[0]!.name === typed) untrack(() => startCommand(found[0]!));
  });

  /** Insert text at the caret (used by the emoji picker). */
  function insertAtCaret(text: string) {
    const el = textareaEl;
    const pos = el ? el.selectionStart : props.draft.length;
    props.onInsertMention?.(pos, el ? el.selectionEnd : pos, text);
  }

  const handlePickEmoji = (pick: { custom?: CustomEmoji; unicode?: string }) => {
    insertAtCaret(pick.custom ? `:${pick.custom.name}: ` : `${pick.unicode} `);
    setPickerOpen(false);
    // Keep focus so desktop typing continues; on mobile the picker replaced the keyboard, so
    // don't force it back open until the user taps the field again.
    if (!mobile()) textareaEl?.focus();
  };
  const handlePickGif = (gif: { url: string; width?: number; height?: number }) => {
    // The picker knows the GIF's size: record it so the message holds its box from the first
    // frame instead of a placeholder that resizes when the GIF arrives.
    if (gif.width && gif.height) recordMediaDimensions(gif.url, gif.width, gif.height);
    props.onSendGif?.(gif.url);
    setPickerOpen(false);
  };

  function handleKeyDown(e: KeyboardEvent) {
    // Keys pressed while an input method (Japanese, Chinese, Korean...) is composing belong to
    // it: the Enter that commits a candidate must not also send the half-written message or
    // pick a completion. Safari reports that Enter as keyCode 229 rather than isComposing.
    if (e.isComposing || e.keyCode === 229) return;
    // An arrow with a modifier is not the composer's: Alt+Up and Alt+Down change rooms, and
    // taking them here left those shortcuts dead whenever the empty box had focus.
    const chord = e.altKey || e.ctrlKey || e.metaKey;
    const state = completion();
    if (state) {
      if (e.key === 'ArrowDown' && !chord) {
        e.preventDefault();
        setSelectedIndex((i) => Math.min(i + 1, maxIndex()));
        return;
      }
      if (e.key === 'ArrowUp' && !chord) {
        e.preventDefault();
        setSelectedIndex((i) => Math.max(i - 1, 0));
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        const candidate = completionList()[effectiveSelectedIndex()];
        if (candidate) {
          e.preventDefault();
          select(candidate);
        }
        return;
      }
      if (e.key === 'Escape') {
        setSelectedIndex(0);
        return;
      }
    }
    // ↑ in an empty composer edits your last message (Discord). Only when empty, so it never
    // steals the arrow key from someone moving the caret in a draft.
    if (e.key === 'ArrowUp' && !chord && !e.shiftKey && props.draft === '' && !props.replyTo && !props.editMode) {
      e.preventDefault();
      requestEditLastMessage();
      return;
    }
    if (e.key === 'Escape' && !e.shiftKey && props.editMode) {
      e.preventDefault();
      props.editMode.onCancel();
      return;
    }
    if (e.key === 'Escape' && !e.shiftKey && props.replyTo) {
      e.preventDefault();
      props.replyTo.onCancel();
      return;
    }
    // On a touch keyboard Return starts a new line and the send button sends.
    if (returnSends(e)) {
      e.preventDefault();
      if (canSend()) {
        (e.currentTarget as HTMLTextAreaElement).form?.requestSubmit();
      }
    }
  }

  function handlePaste(e: ClipboardEvent) {
    if (!props.onAddFiles) return;
    const files = [...(e.clipboardData?.files ?? [])];
    if (files.length === 0) return;
    e.preventDefault();
    props.onAddFiles(files);
  }

  function handleDrop(e: DragEvent) {
    setDragDepth(0);
    if (!props.onAddFiles) return;
    const files = [...(e.dataTransfer?.files ?? [])];
    if (files.length === 0) return;
    e.preventDefault();
    props.onAddFiles(files);
  }

  // Files dropped anywhere else in the window come here too, the way Discord takes a drop over
  // the whole conversation. Only the composer strip used to accept them; a file let go over
  // the message list fell through to the browser, which opened it in place of the app and
  // unloaded the page, draft and queued attachments with it.
  onMount(() => {
    const carriesFiles = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files');
    // A modal over the room (settings, a confirm, the image viewer) is not this conversation,
    // so a drop on it is refused rather than quietly queued behind it.
    // Nor does a composer that is not shown (no permission to send, a locked thread) take one:
    // the files would sit in a queue nobody can see or send.
    const accepting = () =>
      !!props.onAddFiles &&
      !props.disabled &&
      !props.noSendMessage &&
      !document.querySelector('[data-modal], [aria-modal="true"]');
    const onWindowDragOver = (e: DragEvent) => {
      // Something nearer the pointer (the composer strip itself) has already taken it.
      if (!carriesFiles(e) || e.defaultPrevented) return;
      // Cancelling dragover is what stops the browser from opening the file; 'none' then
      // refuses the drop outright when this composer cannot take it.
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = accepting() ? 'copy' : 'none';
    };
    const onWindowDrop = (e: DragEvent) => {
      if (!carriesFiles(e) || e.defaultPrevented) return;
      e.preventDefault();
      if (!accepting()) return;
      const files = [...(e.dataTransfer?.files ?? [])];
      if (files.length) props.onAddFiles?.(files);
    };
    window.addEventListener('dragover', onWindowDragOver);
    window.addEventListener('drop', onWindowDrop);
    onCleanup(() => {
      window.removeEventListener('dragover', onWindowDragOver);
      window.removeEventListener('drop', onWindowDrop);
    });
  });

  const tokenClass = (kind: string): string => {
    switch (kind) {
      case 'user':
      case 'channel':
      case 'everyone':
        return 'rounded bg-primary/25 text-primary';
      case 'emoji':
        return 'rounded bg-primary/15 text-primary';
      case 'role':
        return 'rounded';
      case 'url':
        return 'text-primary underline underline-offset-2';
      case 'code':
        return 'rounded bg-muted text-foreground';
      case 'marker':
        return 'text-muted-foreground/60';
      case 'bold':
      case 'italic':
        return 'text-foreground';
      default:
        return '';
    }
  };

  const hasTopStrip = () => hasAttachments() || !!props.replyTo || !!props.editMode || !!props.hasTopNotice;

  return (
    <>
      <Show when={!appearance.typingBelowComposer}>
        <TypingIndicator people={props.typingUsers ?? []} />
      </Show>
      <Show
        when={!props.noSendMessage}
        fallback={
          <div class={`shrink-0 px-4 max-md:px-2 ${appearance.typingBelowComposer ? 'pt-2' : 'pt-0.5 pb-3 max-md:pb-1'}`}>
            <div class={`pointer-events-auto flex min-h-11 items-center gap-2.5 border border-border px-4 py-3 text-sm text-muted-foreground ${appComposerCard} ${appComposerStrip}`}>
              <Icon class="fa-solid fa-lock text-xs" aria-hidden="true" />
              {props.noSendMessage}
            </div>
          </div>
        }
      >
        <form
          onSubmit={(e) => {
            if (props.sending || recording() || command()) {
              e.preventDefault();
              return;
            }
            props.onSubmit(e);
          }}
          class={`relative shrink-0 px-4 max-md:px-2 max-md:pb-1 *:pointer-events-auto ${
            appearance.typingBelowComposer ? 'pt-2 pb-1.5' : 'pt-0.5 pb-3'
          }`}
          onDragEnter={(e) => {
            if (!props.onAddFiles || !e.dataTransfer?.types.includes('Files')) return;
            e.preventDefault();
            setDragDepth((d) => d + 1);
          }}
          onDragOver={(e) => {
            if (!props.onAddFiles || !e.dataTransfer?.types.includes('Files')) return;
            e.preventDefault();
            if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
          }}
          onDragLeave={(e) => {
            if (!props.onAddFiles || !e.dataTransfer?.types.includes('Files')) return;
            setDragDepth((d) => Math.max(0, d - 1));
          }}
          onDrop={handleDrop}
        >
          <Show when={dragDepth() > 0}>
            <div class="pointer-events-none absolute inset-x-4 inset-y-0 z-20 flex items-center justify-center rounded-lg border-2 border-dashed border-primary bg-primary/10 text-sm font-medium text-primary">
              <Icon class="fa-solid fa-paperclip me-2" aria-hidden="true" />
              {t('composer.dropFiles')}
            </div>
          </Show>
          <Show when={props.attachmentError}>
            <p class="mb-1.5 flex items-center gap-1.5 text-xs text-destructive">
              <Icon class="fa-solid fa-circle-exclamation" aria-hidden="true" />
              {props.attachmentError}
            </p>
          </Show>
          <Show when={voiceError()}>
            <p class="mb-1.5 flex items-center gap-1.5 text-xs text-destructive">
              <Icon class="fa-solid fa-circle-exclamation" aria-hidden="true" />
              {voiceError()}
            </p>
          </Show>
          <Show when={!recording()}>
            <LatexPreview text={props.draft} />
          </Show>
          <div class="relative flex items-end gap-2">
            {/* Phone: attach sits outside the field, at its foot (the native app's layout). */}
            <Show when={mobile() && !recording() && !props.editMode && !command()}>
              <button
                type="button"
                class={phoneRoundButton}
                aria-label={t('composer.attachFiles')}
                disabled={!props.onAddFiles || props.disabled}
                onPointerDown={(e) => e.preventDefault()}
                onClick={() => fileInputEl?.click()}
              >
                <Icon class="fa-solid fa-plus text-lg" aria-hidden="true" />
              </button>
            </Show>
            <div class={`app-composer-box relative min-w-0 flex-1 ${appComposerCard} max-md:rounded-3xl`}>
              <Show when={props.hasTopNotice}>{props.topNotice}</Show>
              <Show when={hasAttachments()}>
                <div class={`flex flex-wrap gap-2 border border-b-0 border-input p-2 ${appComposerStrip} ${props.hasTopNotice ? '' : 'rounded-t-lg'}`}>
                  <For each={props.attachments}>
                    {(att) => {
                      const kind = attachmentKind(att.file.type, att.file.name);
                      // A queued voice message is playable straight away, so you can check
                      // the take before committing it to the room.
                      const isVoice = () => isVoiceMessage(att.file.type, att.file.name) && !!att.previewUrl;
                      return (
                        <Show
                          when={!isVoice()}
                          fallback={
                            <div
                              class="group/pending relative w-full max-w-sm"
                              title={`${att.file.name} (${formatFileSize(att.file.size)})`}
                            >
                              <VoiceMessagePlayer src={att.previewUrl!} size={att.file.size} filename={att.file.name} />
                              <div class="absolute end-1.5 top-1.5">
                                <IconButton
                                  size="sm"
                                  tone="overlay"
                                  icon="fa-solid fa-xmark"
                                  label={t('composer.removeAttachment', { name: att.file.name })}
                                  onClick={() => props.onRemoveAttachment?.(att.localId)}
                                />
                              </div>
                            </div>
                          }
                        >
                          <div
                            class="group/pending relative flex w-24 flex-col overflow-hidden rounded-md border border-border/70 bg-background/70"
                            title={`${att.file.name} (${formatFileSize(att.file.size)})`}
                          >
                            <div class="flex h-20 items-center justify-center overflow-hidden bg-muted/40">
                              <Show
                                when={kind === 'image' && att.previewUrl}
                                fallback={
                                  <Show
                                    when={kind === 'video' && att.previewUrl}
                                    fallback={
                                      <Icon class={`fa-solid ${fileIcon(att.file.type, att.file.name)} text-2xl text-muted-foreground`} aria-hidden="true" />
                                    }
                                  >
                                    <video src={att.previewUrl} muted class="size-full object-cover" />
                                  </Show>
                                }
                              >
                                <img src={att.previewUrl} alt="" class="size-full object-cover" />
                              </Show>
                            </div>
                            <p class="truncate px-1.5 py-1 text-[11px] text-muted-foreground">{att.file.name}</p>
                            <div class="absolute right-1 top-1">
                              <IconButton
                                size="sm"
                                tone="overlay"
                                icon="fa-solid fa-xmark"
                                label={t('composer.removeAttachment', { name: att.file.name })}
                                onClick={() => props.onRemoveAttachment?.(att.localId)}
                              />
                            </div>
                          </div>
                        </Show>
                      );
                    }}
                  </For>
                </div>
              </Show>
              <Show when={props.editMode}>
                {(edit) => (
                  <div class={`flex min-h-11 items-center gap-2 rounded-t-3xl border border-b-0 border-input px-3 text-sm ${appComposerStrip}`}>
                    <Icon class="fa-solid fa-pencil text-muted-foreground" aria-hidden="true" />
                    <span class="min-w-0 flex-1 text-muted-foreground">{t('messages.actions.edit')}</span>
                    <IconButton size="lg" icon="fa-solid fa-xmark" label={t('common.cancel')} onClick={() => edit().onCancel()} />
                  </div>
                )}
              </Show>
              <Show when={props.replyTo}>
                {(reply) => (
                  <div
                    class={`flex items-center gap-2 border border-b-0 border-input py-1.5 pl-3 pr-1.5 text-xs ${appComposerStrip} ${
                      hasAttachments() ? 'border-t-0' : props.hasTopNotice ? '' : 'rounded-t-lg'
                    }`}
                  >
                    <Icon class="fa-solid fa-reply shrink-0 -scale-x-100 text-[11px] text-muted-foreground" aria-hidden="true" />
                    <span class="shrink-0 text-muted-foreground">{t('composer.replyingTo')}</span>
                    <span
                      class={`shrink-0 font-semibold ${reply().colorHex ? '' : 'text-foreground'}`}
                      style={reply().colorHex ? { color: reply().colorHex } : undefined}
                    >
                      {reply().name}
                    </span>
                    <span class="min-w-0 flex-1 truncate text-muted-foreground">{reply().preview}</span>
                    <Show when={reply().mention !== null}>
                      <button
                        type="button"
                        aria-pressed={reply().mention === true}
                        aria-label={t('composer.replyMention', { name: reply().name })}
                        data-tooltip={t(reply().mention ? 'composer.replyMentionOnHint' : 'composer.replyMentionOffHint', { name: reply().name })}
                        class={`inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-semibold transition-colors hover:bg-accent max-md:min-h-9 max-md:px-2.5 ${
                          reply().mention ? 'text-primary' : 'text-muted-foreground hover:text-foreground'
                        }`}
                        // Keeps the caret (and a phone's keyboard) in the message box.
                        onPointerDown={(e) => e.preventDefault()}
                        onClick={() => reply().onToggleMention()}
                      >
                        <Icon class="fa-solid fa-at text-[11px]" aria-hidden="true" />
                        {t(reply().mention ? 'composer.replyMentionOn' : 'composer.replyMentionOff')}
                      </button>
                    </Show>
                    <Show when={reply().onJump}>
                      <button
                        type="button"
                        class="shrink-0 rounded px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                        onClick={() => reply().onJump?.()}
                      >
                        {t('composer.jump')}
                      </button>
                    </Show>
                    <IconButton size="sm" icon="fa-solid fa-xmark" label={t('composer.cancelReply')} onClick={() => reply().onCancel()} />
                  </div>
                )}
              </Show>
              <Show when={recording()}>
                <VoiceRecordingBar
                  levels={voiceLevels()}
                  elapsedMs={voiceElapsedMs()}
                  maxMs={VOICE_MESSAGE_MAX_MS}
                  onStop={() => void stopRecording()}
                  onCancel={cancelRecording}
                />
              </Show>
              <Show when={command()} keyed>
                {(entry) => (
                  <CommandForm
                    entry={entry}
                    roomId={props.commandRoomId!}
                    encrypted={!!props.encrypted}
                    participants={props.participants}
                    spaceRoles={props.spaceRoles}
                    spaceRooms={props.spaceRooms}
                    onClose={endCommand}
                  />
                )}
              </Show>
              <div class={`group/field relative ${props.disabled ? 'opacity-50' : ''} ${recording() || command() ? 'hidden' : ''}`}>
                {/* Paint order is DOM order: field fill (which also draws the border and the focus
                    ring, so a theme styles the field in one place), then the styled mirror, then the
                    transparent textarea on top (it owns the caret, selection and events),
                    then the attach/emoji buttons floating at either end. */}
                <div
                  aria-hidden="true"
                  class={`app-composer absolute inset-0 rounded-lg border border-input bg-card/80 backdrop-blur-md transition-[border-color,box-shadow] duration-150 group-has-[textarea:focus]/field:border-primary/50 group-has-[textarea:focus]/field:shadow-[0_0_0_1px_color-mix(in_srgb,var(--color-primary)_20%,transparent)] ${hasTopStrip() ? 'rounded-t-none max-md:rounded-b-3xl' : 'max-md:rounded-3xl'}`}
                />
                <div
                  ref={(el) => {
                    mirrorEl = el;
                  }}
                  aria-hidden="true"
                  class={`pointer-events-none absolute inset-0 overflow-hidden whitespace-pre-wrap break-words rounded-lg border border-transparent text-foreground ${composerTextClass(slowmodeLeft() > 0, canSchedule())} ${
                    hasTopStrip() ? 'rounded-t-none max-md:rounded-b-3xl' : 'max-md:rounded-3xl'
                  }`}
                >
                  <For each={overlayTokens()}>
                    {(t) => (
                      <span
                        class={tokenClass(t.kind)}
                        style={
                          t.kind === 'role' && t.colorHex
                            ? { 'background-color': `${t.colorHex}33`, color: t.colorHex }
                            : undefined
                        }
                      >
                        {t.text}
                      </span>
                    )}
                  </For>
                  {/* A trailing newline needs something after it to take up a line, like the textarea's caret does. */}
                  <Show when={props.draft.endsWith('\n')}>{'​'}</Show>
                </div>
                <textarea
                  ref={(el) => {
                    textareaEl = el;
                    props.inputRef(el);
                  }}
                  value={props.draft}
                  onInput={(e) => props.onInput(e)}
                  onKeyDown={handleKeyDown}
                  onKeyUp={(e) => props.onCursorChange?.((e.target as HTMLTextAreaElement).selectionStart)}
                  onClick={(e) => props.onCursorChange?.((e.target as HTMLTextAreaElement).selectionStart)}
                  onPaste={handlePaste}
                  onScroll={(e) => {
                    if (mirrorEl) mirrorEl.scrollTop = e.currentTarget.scrollTop;
                  }}
                  placeholder={props.placeholder}
                  rows={1}
                  enterkeyhint={isTouchKeyboard() ? 'enter' : 'send'}
                  spellcheck={settings.spellcheck}
                  class={`relative box-border block min-h-12 w-full resize-none overflow-hidden rounded-lg border border-transparent bg-transparent text-transparent caret-foreground placeholder:truncate placeholder:text-muted-foreground focus:outline-none focus-visible:outline-none focus-visible:ring-0 disabled:cursor-not-allowed max-md:min-h-11 ${composerTextClass(slowmodeLeft() > 0, canSchedule())} ${
                    hasTopStrip() ? 'rounded-t-none max-md:rounded-b-3xl' : 'max-md:rounded-3xl'
                  }`}
                  disabled={props.disabled}
                />
                <div class="absolute bottom-1.5 left-1.5 max-md:hidden">
                  <IconButton
                    size="lg"
                    tone="subtle"
                    icon="fa-solid fa-circle-plus"
                    label={t('composer.attachFiles')}
                    title={props.onAddFiles ? t('composer.attachFiles') : t('composer.attachUnavailable')}
                    disabled={!props.onAddFiles || props.disabled}
                    onClick={() => fileInputEl?.click()}
                  />
                  <input
                    ref={(el) => {
                      fileInputEl = el;
                    }}
                    type="file"
                    multiple
                    class="hidden"
                    tabIndex={-1}
                    onChange={(e) => {
                      const files = [...(e.currentTarget.files ?? [])];
                      e.currentTarget.value = '';
                      if (files.length) props.onAddFiles?.(files);
                    }}
                  />
                </div>
                <div class="absolute bottom-1.5 right-1.5 flex items-center gap-0.5 max-md:bottom-0.5 max-md:right-0.5" ref={(el) => (toggleClusterEl = el)}>
                  {/* Slowmode: the seconds left before this channel accepts another message. */}
                  <Show when={slowmodeLeft() > 0}>
                    <span
                      class="mr-1 inline-flex h-7 min-w-7 shrink-0 select-none items-center justify-center rounded-full bg-muted/70 px-1.5 text-xs font-semibold tabular-nums text-muted-foreground"
                      title={t('composer.slowmodeWait', { seconds: String(slowmodeLeft()) })}
                      aria-label={t('composer.slowmodeWait', { seconds: String(slowmodeLeft()) })}
                      aria-live="polite"
                    >
                      {slowmodeLeft()}
                    </span>
                  </Show>
                  <Show when={canSchedule()}>
                    <IconButton
                      size="lg"
                      tone="subtle"
                      icon="fa-solid fa-clock"
                      label={t('scheduled.schedule')}
                      onClick={(e) => showContextMenu(e, scheduleItems(), { title: t('scheduled.schedule') })}
                    />
                  </Show>
                  {/* Same order as the picker's tabs (Emoji, then GIF), so the tab that
                      lights up sits above the button that was pressed. */}
                  <IconButton
                    size="lg"
                    tone="subtle"
                    icon="fa-solid fa-face-smile"
                    label={t('composer.emoji')}
                    active={pickerOpen() && pickerTab() === 'emoji'}
                    disabled={props.disabled}
                    data-expr-toggle=""
                    onClick={() => togglePicker('emoji')}
                  />
                  <IconButton
                    size="lg"
                    tone="subtle"
                    icon="fa-solid fa-film"
                    class="max-md:hidden"
                    label={t('gif.tab')}
                    active={pickerOpen() && pickerTab() === 'gif'}
                    disabled={props.disabled}
                    data-expr-toggle=""
                    onClick={() => togglePicker('gif')}
                  />
                  {/* A tablet has this layout but a keyboard whose Return starts a new line, so
                      it gets a send button: in the microphone's place, as on a phone. */}
                  <Show when={tabletSend()}>
                    <button
                      type="submit"
                      disabled={!canSend()}
                      // Keeps the on-screen keyboard open, as the phone's button below does.
                      onPointerDown={(e) => e.preventDefault()}
                      class="inline-flex size-9 shrink-0 items-center justify-center rounded-md bg-primary text-primary-foreground transition-colors active:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-50"
                      title={props.editMode ? t('common.save') : t('common.send')}
                      aria-label={props.editMode ? t('common.save') : t('common.send')}
                    >
                      <Icon class={`fa-solid ${props.editMode ? 'fa-check' : 'fa-paper-plane'} text-sm`} aria-hidden="true" />
                    </button>
                  </Show>
                  <Show when={props.onAddFiles && !recording() && !mobile() && !tabletSend()}>
                    <IconButton
                      size="lg"
                      tone="subtle"
                      icon="fa-solid fa-microphone"
                      label={t('composer.recordVoice')}
                      title={isVoiceRecordingSupported() ? t('composer.recordVoice') : t('composer.voiceUnavailable')}
                      disabled={props.disabled || startingRecording()}
                      data-expr-toggle=""
                      onClick={() => void beginRecording()}
                    />
                  </Show>
                </div>
              </div>
            </div>
            {/* Phone: record while the field is empty, send once there is something to send
                - one button that changes, as in the native app. */}
            <Show when={!command()}>
            <Show
              when={mobile() && !recording() && !canSend() && props.onAddFiles && !props.sending}
              fallback={
                <button
                  type="submit"
                  disabled={!canSend()}
                  // Keep the textarea focused so the on-screen keyboard does not close and
                  // reopen on every send. preventDefault on pointer-down blocks the focus
                  // change; the click still fires and submits.
                  onPointerDown={(e) => e.preventDefault()}
                  class="inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-sm transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-50 md:hidden"
                  title={props.editMode ? t('common.save') : t('common.send')}
                  aria-label={props.editMode ? t('common.save') : t('common.send')}
                >
                  <Icon class={`fa-solid ${props.editMode ? 'fa-check' : 'fa-paper-plane'} text-sm`} aria-hidden="true" />
                </button>
              }
            >
              <button
                type="button"
                class={phoneRoundButton}
                aria-label={t('composer.recordVoice')}
                title={isVoiceRecordingSupported() ? t('composer.recordVoice') : t('composer.voiceUnavailable')}
                disabled={props.disabled || startingRecording()}
                onPointerDown={(e) => e.preventDefault()}
                onClick={() => void beginRecording()}
              >
                <Icon class="fa-solid fa-microphone text-base" aria-hidden="true" />
              </button>
            </Show>
            </Show>
            {/* Desktop: a floating card, portaled to <body> and positioned above the toggle
                buttons so the room's overflow-hidden scroll area can't clip it. */}
            <Show when={pickerOpen() && !mobile() && exprAnchor()}>
              {(anchor) => (
                <Portal>
                  <div
                    class={`fixed ${zLayer.popover}`}
                    style={{
                      left: `${anchor().left}px`,
                      top: `${anchor().top}px`,
                      width: `${anchor().width}px`,
                      height: `${anchor().height}px`,
                    }}
                  >
                    <ExpressionPicker
                      initialTab={pickerTab()}
                      onTabChange={setPickerTab}
                      onClose={() => setPickerOpen(false)}
                      onPickEmoji={handlePickEmoji}
                      onPickGif={handlePickGif}
                      customEmojiSpaceId={props.customEmojiSpaceId}
                    />
                  </div>
                </Portal>
              )}
            </Show>
            <Show when={completionOpen()}>
              <div
                class={`absolute bottom-full start-0 end-13 mb-2 max-h-60 overflow-y-auto md:end-0 ${appMenuPanel}`}
                role="listbox"
                aria-label={t('composer.completionAria')}
              >
                <div class="flex flex-col gap-0.5">
                  <For each={completionList()}>
                    {(c, i) => (
                      <button
                        type="button"
                        role="option"
                        aria-selected={i() === effectiveSelectedIndex()}
                        class={`${appMenuItem} ${
                          i() === effectiveSelectedIndex()
                            ? 'bg-primary/15 text-foreground ring-1 ring-inset ring-primary/20'
                            : 'text-foreground hover:bg-accent/70'
                        }`}
                        ref={(el) => createEffect(() => c.kind === 'command' && i() === effectiveSelectedIndex() && el.scrollIntoView({ block: 'nearest' }))}
                        onMouseEnter={() => setSelectedIndex(i())}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => select(c)}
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
              </div>
            </Show>
          </div>
          {/* Mobile: dock the picker where the on-screen keyboard was - same spot, replacing it.
              It sits below the input inside the bottom-anchored composer dock, so opening it
              pushes the field up exactly like the keyboard did. Blurring the textarea (in
              togglePicker) dismisses the keyboard so the two never fight for the space. */}
          <Show when={pickerOpen() && mobile()}>
            <div class="mt-2 h-[45vh] max-h-[24rem] min-h-[15rem] overflow-hidden rounded-lg border border-border/70">
              <ExpressionPicker
                fill
                initialTab={pickerTab()}
                onTabChange={setPickerTab}
                onClose={() => setPickerOpen(false)}
                onPickEmoji={handlePickEmoji}
                onPickGif={handlePickGif}
                customEmojiSpaceId={props.customEmojiSpaceId}
              />
            </div>
          </Show>
        </form>
      </Show>
      <Show when={appearance.typingBelowComposer}>
        <TypingIndicator people={props.typingUsers ?? []} />
      </Show>
    </>
  );
};
