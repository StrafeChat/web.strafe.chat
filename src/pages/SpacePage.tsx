import { Icon } from '../components/ui/Icon';
import { IconButton } from '../components/ui/IconButton';
import { Tooltip } from '../components/ui/Tooltip';
import { RoomThreadsPanel } from '../components/room/RoomThreadsPanel';
import { ForumView } from '../components/forum/ForumView';
import { LinkRoomView } from '../components/forum/LinkRoomView';
import { PostTagsBar } from '../components/forum/PostTagsBar';
import { isForumRoom, isLinkRoom } from '../lib/forum';
import { openFollowDialog } from '../components/FollowAnnouncementDialog';
import { AgeTag, MediaCover } from '../components/AgeRestricted';
import { RoomGate, SpoilerMark } from '../components/RoomGate';
import { RoomRetentionBadge } from '../components/room/RoomRetentionBadge';
import { retentionDays } from '../stores/retention';
import { ageKeepsOut, coversMedia, roomAgeRestricted, spaceAgeRestricted } from '../stores/ageRestricted';
import { passGate, roomGate, spoilerRoom } from '../stores/roomGates';
import { CreateThreadModal } from '../components/CreateThreadModal';
import { canAddToThread, threadPeopleItem } from '../lib/threadPeople';
import { createThreadMembers } from '../lib/threadMembers';
import { openThreadPeople } from '../stores/threadPeopleDialog';
import { MAX_THREAD_NAME_LENGTH, deleteThread, joinThread, leaveThread, updateThread } from '../api/threads';
import { getMessage, type Message as ApiMessage } from '../api/messages';
import { decryptServerMessages } from '../stores/messages';
import type { ContextMenuItem } from '../stores/contextMenu';
import type { Component } from 'solid-js';
import {
  createMemo,
  createResource,
  createEffect,
  createSignal,
  on,
  onCleanup,
  Show,
  untrack,
} from 'solid-js';
import { useParams, useNavigate } from '@solidjs/router';
import {
  getSpaceRooms,
  kickSpaceMember,
  type SpaceMember,
  type SpaceRoom,
} from '../api/spaces';
import { spaces, setSpaceRooms, spaceRoles, ensureSpaceRoles, refreshSpaceRooms } from '../stores/spaces';
import {
  messages,
  setMessages,
  loadMessages,
  loadOlderMessages,
  loadNewerMessages,
  jumpToPresent,
  jumpToMessage,
  hasPendingJump,
  prepareToSend,
  sendMessage,
  type DecryptedMessage,
} from '../stores/messages';
import { rooms, addOrUpdateRoom } from '../stores/rooms';
import { spaceRoomToRoom } from '../stores/spaceRoomMirror';
import { subscribe, unsubscribe } from '../services/stargate/client';
import { sendTyping } from '../api/rooms';
import { getTypingUserIds, removeTyping } from '../stores/typing';
import { auth } from '../stores/auth';
import { scheduleMessage } from '../stores/scheduledMessages';
import { stargate } from '../stores/stargate';
import { createDismissOnOutside } from '../lib/dismissOnOutside';
import { readState, ackRoomOptimistic, messageIdGt, getUnreadBannerInfo, hasUnread } from '../stores/readState';
import { createViewportAck } from '../lib/viewportAck';
import { MessageList } from '../components/MessageListView';
import { MessageSkeleton } from '../components/MessageSkeleton';
import {
  RoomComposerDock,
  RoomHeader,
  RoomMessageInput,
  RoomMembersSidebar,
  RoomSearchPanel,
  RoomPinnedPanel,
  UnreadBanner,
  createReachedBottom,
} from '../components/room';
import { VoiceChatResizeHandle } from '../components/layout/VoiceChatResizeHandle';
import { MobileRailsOpenButton } from '../components/layout/MobileRailsOpenButton';
import { RoomBridgeBadge } from '../components/room/RoomBridgeBadge';
import { RoomBridgeHint, bridgeHintShown, markBridgeHintSeen } from '../components/room/RoomBridgeHint';
import { getMessagePreviewSource, getMessageSenderDisplay, getSenderDisplay, messagePreviewText, replyCanMention } from '../components/messageList';
import { spaceMembers, loadSpaceMembers, ensureSpaceMembers } from '../stores/spaceMembers';
import { lastSpaceRoom } from '../stores/lastSpaceRoom';
import { pickLandingRoomId } from '../lib/spaceRoomsNav';
import { resolveRoomLink } from '../lib/roomLinks';
import { roomTargetPath } from '../lib/openRoomLink';
import { EmptyState } from '../components/ui/EmptyState';
import { createPM } from '../api/rooms';
import { dismissNewHeader, clearNewHeaderDismissed, newHeaderDismissed } from '../stores/newHeaderDismissed';
import { ensureRoomPins, pinnedMessages } from '../stores/pinnedMessages';
import { settings } from '../stores/settings';
import { membersShown, toggleMembersShown } from '../stores/membersPanel';
import { createComposerAutoFocus } from '../lib/composerFocus';
import { scrollToMessage } from '../lib/utils/messages';
import { appHeaderIndicator, appPageHeader, appPageTitle, zLayer } from '../theme/appChrome';
import { confirmDialog } from '../stores/confirmDialog';
import { automodWarningText, noteAutomodWarning } from '../stores/automodNotice';
import { canTimeOutIn, loadTimeouts, ownTimeoutIn } from '../stores/timeouts';
import { BanMemberDialog } from '../components/settings/space/BanMemberDialog';
import { createAttachmentDraft } from '../lib/attachments/draft';
import { allCustomEmojis } from '../stores/customEmojis';
import { isRoomMuted, muteRoom, setRoomNotifyMode, unmuteRoom } from '../lib/roomNotify';
import { slowmodeRemaining, startSlowmode } from '../stores/slowmode';
import { formatWait, gateApplies, verificationGate } from '../lib/spaceVerification';
import {
  isMdViewport,
  hasSideArea,
  mobileMembersOpen,
  setMobileMembersAvailable,
  setMobileMembersOpen,
} from '../stores/mobileShellLayout';
import { buildMentionCatalog, serializeDraft } from '../lib/utils/mentions';
import type { ReplyTarget, TypingPerson } from '../components/room';
import type { EditMentions } from '../components/room/draftCompletion';
import { createRoomDrafts } from '../components/room/roomDrafts';
import {
  canAttachFilesInChannel,
  canSendMessagesInChannel,
  effectiveChannelPermissionsForMember,
  channelOverridesSource,
  hasPerm,
  memberCanBanMembers,
  memberCanChangeNickname,
  memberCanKickMembers,
  memberCanManageNicknames,
  memberCanManageRoles,
  memberHighestRolePosition,
  memberNameColorHex,
  PermAddReactions,
  PermManageMessages,
  PermManageRooms,
  PermMentionEveryone,
  PermReadMessageHistory,
  PermUseExternalEmojis,
  PermViewChannel,
  PermCreatePublicThreads,
  PermCreatePrivateThreads,
  PermSendMessagesInThreads,
  PermManageThreads,
  PermSendMessages,
  PermAttachFiles,
} from '../lib/spacePermissions';
import { instance } from '../stores/instance';
import { resolveProfile, resolveSpaceUser } from '../lib/spaceProfile';
import { VoiceStage } from '../components/voice/VoiceStage';
import { isConnectedTo, voice, voiceStatesForRoom } from '../stores/voice';
import { formatDate, t } from '../i18n';
import { SpeakerIcon, StageIcon } from '../components/layout/spaceRooms/RoomTypeIcon';
import { translateCaughtApiError } from '../lib/formatApiError';
import { isApiError } from '../api/ApiError';

const ROOM_TYPE_TEXT = 3;
const ROOM_TYPE_THREAD = 6;
/** Text channels and threads both hold a message list. */
const isTextLike = (type: number | undefined) => type === ROOM_TYPE_TEXT || type === ROOM_TYPE_THREAD;
const ROOM_TYPE_VOICE = 4;

/** Seconds the server told us to wait (slowmode and the per-account limiter both answer
 * 429 with `retry_after`), or 0 when the refusal was about something else. */
function retryAfterSeconds(err: unknown): number {
  if (!isApiError(err) || err.status !== 429) return 0;
  const v = (err.body as { retry_after?: unknown } | undefined)?.retry_after;
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0;
}
/** How often we re-announce "still typing" while the user keeps going. Must sit above
 * the server's 5s per-user rate limit (announcements inside it are dropped) and below
 * the client's 10s TTL, so a continuous typist never flickers out. */
const TYPING_PING_MS = 6000;

const SpacePage: Component = () => {
  const params = useParams<{ spaceId: string; roomId?: string }>();
  const navigate = useNavigate();
  const spaceId = () => params.spaceId;
  const roomId = () => params.roomId;
  const space = createMemo(() => spaces.spaces.find((s) => s.id === spaceId()));
  const [searchOpen, setSearchOpen] = createSignal(false);
  /** Raw text in the header search box, and the query the results panel is showing -
   * separate so typing doesn't re-run the search until Enter (Discord's behaviour). */
  const [searchDraft, setSearchDraft] = createSignal('');
  const [searchQuery, setSearchQuery] = createSignal('');
  const [pinnedOpen, setPinnedOpen] = createSignal(false);
  const [pinnedPanelEl, setPinnedPanelEl] = createSignal<HTMLElement>();
  createDismissOnOutside(pinnedOpen, pinnedPanelEl, () => setPinnedOpen(false));
  /** Measured height of the floating composer; the list pads itself by this much. */
  const [composerHeight, setComposerHeight] = createSignal(0);

  const [roomsRes] = createResource(spaceId, async (id) => {
    if (!id) return [];
    const fromStore = spaces.spaceRoomsBySpaceId[id];
    if (fromStore?.length) return fromStore;
    const list = await getSpaceRooms(id);
    setSpaceRooms(id, list);
    return list;
  });

  // Roles live in the spaces store (delivered with the space in READY and patched by
  // SPACE_ROLE_* events); the ensure call only fetches for a space that arrived without them.
  createEffect(() => {
    const id = spaceId();
    if (id) void ensureSpaceRoles(id);
  });
  const spaceRolesRes = createMemo(() => {
    const id = spaceId();
    return id ? spaceRoles(id) : undefined;
  });
  const spaceRooms = createMemo(() => {
    const id = spaceId();
    if (!id) return [];
    const fromStore = spaces.spaceRoomsBySpaceId[id];
    if (fromStore) return fromStore; // emptied: every room was taken away
    return roomsRes() ?? [];
  });
  const currentRoom = createMemo(() => {
    const id = roomId();
    if (!id) return null;
    return spaceRooms().find((r) => r.id === id) ?? null;
  });
  /** An age-restricted or spoiler room this person has not agreed to open: only its name shows. */
  const gated = createMemo(() => roomGate(spaceId(), currentRoom()));

  createEffect(() => {
    const sid = spaceId();
    if (!sid || roomId()) return;
    const target = pickLandingRoomId(sid);
    if (target) navigate(`/spaces/${sid}/rooms/${target}`, { replace: true });
  });

  /**
   * An address naming a room the space's list does not have (a link opened in a new tab, an
   * old bookmark): an archived thread is fetched into the list and opens; a room of another
   * space or a PM is opened where it lives; anything else is gone or hidden from us, and the
   * page says so (`roomMissing`) instead of staying blank.
   */
  const [missingRoomId, setMissingRoomId] = createSignal<string | null>(null);
  createEffect(
    on([roomId, spaceId, () => !!currentRoom(), () => spaceRooms().length > 0], ([rid, sid, found, listed]) => {
      if (!rid || !sid || found || !listed) return;
      void resolveRoomLink({ roomId: rid, spaceId: sid, messageId: null }).then((target) => {
        if (roomId() !== rid || currentRoom()) return;
        if (target && target.spaceId !== sid) navigate(roomTargetPath(target), { replace: true });
        else if (!target) setMissingRoomId(rid);
      });
    })
  );
  /** A member of an age-restricted space who is sent none of its rooms. */
  const keptOut = () => spaceAgeRestricted(spaceId()) && ageKeepsOut();
  const roomMissing = () => !!roomId() && missingRoomId() === roomId() && !currentRoom();

  // Keyed on the room *id* (plus the E2EE flag, which the send path reads from the
  // rooms-store copy), not the room object: updateSpaceRoomLastMessage replaces the
  // SpaceRoom object on every incoming message, and re-running this per message pushed the
  // page-load read snapshot back into the store each time (addOrUpdateRoom syncs read
  // state), fighting the live viewport ack. For the same reason the copy must carry the read
  // cursor and mention count (spaceRoomToRoom does): addOrUpdateRoom re-syncs read state from
  // whatever it is given, and a copy without them reset the cursor on every visit.
  //
  // The effect tracks currentRoom() so a room or E2EE-flag change still re-runs it, then
  // compares a joined key before doing anything - `on` cannot do that comparison for us, it
  // only narrows what a tracked scope reads, which is why the per-message storm it was meant
  // to stop was still happening.
  let lastSpaceRoomSync = '';
  createEffect(() => {
    const room = currentRoom();
    const sid = spaceId();
    const key = `${room?.id ?? ''}|${room?.type ?? ''}|${room?.e2ee_enabled ? 1 : 0}|${sid ?? ''}`;
    if (key === lastSpaceRoomSync) return;
    lastSpaceRoomSync = key;
    if (!room || !sid || !isTextLike(room.type)) return;
    addOrUpdateRoom(spaceRoomToRoom(room, sid));
    lastSpaceRoom.set(sid, room.id);
  });

  const [draft, setDraft] = createSignal('');
  const attachmentDraft = createAttachmentDraft();
  const [cursorPos, setCursorPos] = createSignal(0);
  /** One typed character from the "just start typing" shortcut. */
  function appendToDraft(char: string) {
    setDraft((d) => {
      const next = d + char;
      queueMicrotask(() => setCursorPos(next.length));
      return next;
    });
  }

  const [inputRef, setInputRef] = createSignal<HTMLTextAreaElement | undefined>();
  const [replyToMessageId, setReplyToMessageId] = createSignal<string | null>(null);
  /** Whether that reply notifies its author; null when there is nobody to notify. */
  const [replyMention, setReplyMention] = createSignal<boolean | null>(null);
  // This page stays mounted from one room to the next, and from one space to another, so each
  // room's unsent text, files and reply are swapped out on the way out and back in on return.
  const roomDrafts = createRoomDrafts({
    roomId,
    draft,
    setDraft,
    setCursorPos,
    attachments: attachmentDraft,
    replyTo: replyToMessageId,
    setReplyTo: setReplyToMessageId,
    replyMention,
    setReplyMention,
  });
  const [maxMessageIdWhenEntered, setMaxMessageIdWhenEntered] = createSignal<string | null>(null);
  /** Read cursor as it stood the moment we entered - frozen for the whole visit so the NEW
   * divider doesn't computationally vanish as the live cursor advances from viewport-ack
   * while still looking at it (Discord's divider stays put until you leave and come back). */
  const [lastReadMessageIdWhenEntered, setLastReadMessageIdWhenEntered] = createSignal<string | null>(null);
  const viewportAck = createViewportAck(roomId);
  /** Mirrors MessageList's own scroll-position tracking (same signal its "jump to present"
   * button uses) so the banner only shows once there's unread content actually scrolled out
   * of view - not for a couple of messages already visible at the bottom of the list. */
  const [isNearBottom, setIsNearBottom] = createSignal(true);
  const reachedBottom = createReachedBottom(roomId, isNearBottom);
  let lastTypingSent = 0;

  const roomMessages = () => (roomId() ? messages.byRoom[roomId()!] ?? [] : []);
  const isLoading = () => (roomId() ? messages.loading[roomId()!] : false);
  /** The room the loading skeleton was last drawn for: its messages fade in over it. */
  let skeletonRoom: string | null = null;
  const isSending = () => (roomId() ? messages.sending[roomId()!] : false);
  const unreadBannerInfo = () => {
    const id = roomId();
    if (!id || newHeaderDismissed.byRoom[id]) return null;
    if (isNearBottom() || reachedBottom()) return null;
    const uid = auth.user?.id;
    if (!uid) return null;
    return getUnreadBannerInfo(
      roomMessages(),
      lastReadMessageIdWhenEntered(),
      maxMessageIdWhenEntered(),
      uid,
      messages.hasMoreOlder[id] ?? false
    );
  };
  function handleMarkAsRead() {
    const id = roomId();
    if (!id) return;
    const list = roomMessages();
    if (list.length === 0) return;
    const snowflakes = list.filter((m) => /^\d+$/.test(m.id));
    if (snowflakes.length === 0) return;
    const latest = snowflakes.reduce((a, b) => (messageIdGt(b.id, a.id) ? b : a));
    ackRoomOptimistic(id, latest.id);
    dismissNewHeader(id);
  }
  // Load messages for a space room once, then reuse cached messages like PMs do.
  createEffect(() => {
    const id = roomId();
    if (!id) return;
    // A forum's messages are in its posts; a link room has none.
    const room = currentRoom();
    if (isForumRoom(room) || isLinkRoom(room) || gated()) return;
    const cached = messages.byRoom[id];
    if (cached === undefined) {
      // A jump to a specific message (reply/search, possibly in another channel) is loading a
      // window around it; skip the normal tail-load so it doesn't race and win.
      if (hasPendingJump(id)) return;
      loadMessages(id);
      // Reset \"NEW messages\" header visibility when entering a channel.
      clearNewHeaderDismissed(id);
      return;
    }
    // Entering a cached channel: the list lands itself (saved spot, unread divider or the
    // bottom) when the room changes under it, so there is nothing to trigger here.
    if (cached.length > 0 && messages.hasMoreOlder[id] === undefined) {
      setMessages('hasMoreOlder', id, true);
    }
  });

  // Track the max message ID that existed when we entered this channel,
  // so NEW header ignores messages that arrived while we were already viewing. Also
  // snapshot the read cursor as of THIS instant (untracked - a one-time read, not a
  // subscription) so later reactive advances to the live cursor (from this visit's own
  // viewport-ack) don't feed back into the divider/banner computation.
  //
  // Gated on auth.hydrated (tracked): hydrateFromReady populates rooms/spaceRoomsBySpaceId/
  // readState and only THEN flips this true, all synchronously in one call - but on a fresh
  // page load landing directly on a space channel, this effect's first run can land before
  // that WS round trip finishes, while readState/rooms are still empty. Since the actual
  // capture is untracked, that premature run would freeze the snapshot at null forever (no
  // unread ever looked read), showing the NEW divider on every single visit regardless of
  // real read state - this is what made it "always come back" in space channels specifically:
  // a space channel's read state only exists in these stores post-hydration, unlike the
  // room list PMs render from, which tends to already be populated by the time this runs.
  createEffect(() => {
    const id = roomId();
    const isHydrated = auth.hydrated;
    // Reset when switching channels.
    setMaxMessageIdWhenEntered(null);
    if (id) clearNewHeaderDismissed(id);
    if (!isHydrated) {
      setLastReadMessageIdWhenEntered(null);
      return;
    }
    untrack(() => {
      const r = rooms.rooms.find((x) => x.id === id);
      setLastReadMessageIdWhenEntered(id ? readState.byRoom[id]?.lastReadMessageId ?? r?.last_read_message_id ?? null : null);
    });
  });

  // Without this, the previous channel's scroll position would leak into the new one until
  // its own first scroll event, letting the banner flash on/off for a beat after switching.
  createEffect(() => {
    void roomId();
    setIsNearBottom(true);
  });

  createEffect(() => {
    const id = roomId();
    const list = roomMessages();
    const current = maxMessageIdWhenEntered();
    if (!id || list.length === 0 || current != null) return;
    const snowflakes = list.filter((m) => /^\d+$/.test(m.id));
    if (snowflakes.length === 0) return;
    const max = snowflakes.reduce((a, b) => (messageIdGt(b.id, a.id) ? b : a));
    setMaxMessageIdWhenEntered(max.id);
  });

  // The viewport ack (createViewportAck) deliberately does NOT call dismissNewHeader -
  // passively scrolling past/into view shouldn't hide the NEW divider or unread banner
  // (matches Discord: those stay put for the whole visit); only sending a message or an
  // explicit Mark As Read should.

  createEffect(() => {
    const sid = spaceId();
    const rid = roomId();
    if (!stargate.ready) return;
    if (sid) subscribe(sid, undefined);
    if (rid) subscribe(rid, undefined);
    onCleanup(() => {
      if (sid) unsubscribe(sid, undefined);
      if (rid) unsubscribe(rid, undefined);
    });
  });

  onCleanup(() => {
    if (roomId()) clearNewHeaderDismissed(roomId()!);
  });

  // Members are fetched once per space per gateway session and kept current by
  // SPACE_MEMBER_* events, so revisiting a space renders its list from the store.
  createEffect(() => {
    const sid = spaceId();
    if (sid) {
      ensureSpaceMembers(sid).catch(() => {});
    }
  });

  function handleSubmit(e: Event) {
    e.preventDefault();
    submitWith(sendMessage, (id) => {
      dismissNewHeader(id);
      startSlowmode(id, slowmodeSeconds());
      markBridgeHintSeen(spaceId(), id);
    });
  }

  /** Hand what the composer holds to `send`: sendMessage, or scheduleMessage with a time. */
  function submitWith(send: (...message: Parameters<typeof sendMessage>) => Promise<unknown>, sent?: (roomId: string) => void) {
    const id = roomId();
    const raw = draft().trim();
    if (!id || (!raw && attachmentDraft.items().length === 0) || isSending()) return;
    // @username / @Role / #channel / :emoji: in the draft become <@id> / <@&id> / <#id> /
    // <:name:id> (or the Unicode emoji) for the wire.
    const text = raw ? serializeDraft(raw, mentionCatalog()) : '';
    if (auth.user?.id) removeTyping(id, auth.user.id);
    // Sending ends this typing run; the next keystroke should announce immediately
    // rather than waiting out the ping interval from before the send.
    lastTypingSent = 0;
    const files = attachmentDraft.take();
    const replyTo = replyToMessageId() ?? undefined;
    const mentionAuthor = replyMention() === true;
    setDraft('');
    setReplyToMessageId(null);
    // Refocus synchronously, inside the send gesture, so the mobile on-screen keyboard doesn't
    // close and pop back (a focus() after the send promise resolves lands outside the gesture,
    // which some mobile browsers answer by flashing the keyboard).
    inputRef()?.focus();
    send(id, text, replyTo, files, mentionAuthor)
      .then(() => sent?.(id))
      .catch((err) => {
        console.error('Send failed:', err);
        // A refused send carries the authoritative wait (slowmode answers 429 + retry_after),
        // which also covers a message sent from another device.
        startSlowmode(id, retryAfterSeconds(err));
        // Give the user their message back to retry rather than silently losing it - and say
        // why in their language (slowmode, rate limit, automod, verification level). It goes
        // back to the room it was written in, even if that is no longer the one on screen.
        roomDrafts.restoreFailedSend(id, raw, files, translateCaughtApiError(err, t).join(' ') || t('room.sendFailed'));
      });
  }

  /** Send a GIF picked from the composer's GIF tab (its .gif URL becomes the message). */
  function handleSendGif(url: string) {
    const id = roomId();
    if (!id || isSending() || slowmodeRemaining(id) > 0) return;
    sendMessage(id, url)
      .then(() => {
        dismissNewHeader(id);
        startSlowmode(id, slowmodeSeconds());
        markBridgeHintSeen(spaceId(), id);
      })
      .catch((err) => {
        console.error('Send GIF failed:', err);
        startSlowmode(id, retryAfterSeconds(err));
        if (roomId() === id) attachmentDraft.setError(translateCaughtApiError(err, t).join(' ') || t('room.sendFailed'));
      });
  }

  function handleReplyToMessage(msg: DecryptedMessage) {
    setReplyToMessageId(msg.id);
    setReplyMention(replyCanMention(msg, auth.user?.id) ? settings.replyMention : null);
    queueMicrotask(() => inputRef()?.focus());
  }

  function onInput(e: InputEvent) {
    const el = e.target as HTMLTextAreaElement;
    setDraft(el.value);
    setCursorPos(el.selectionStart);
    const id = roomId();
    if (id) {
      const now = Date.now();
      if (now - lastTypingSent >= TYPING_PING_MS) {
        lastTypingSent = now;
        sendTyping(id).catch(() => {});
        void prepareToSend(id);
      }
    }
  }

  // Was entirely missing - the @mention dropdown rendered and looked selectable, but
  // choosing a user did nothing at all, since RoomMessageInput's onInsertMention has no
  // default behavior of its own.
  function onInsertMention(queryStart: number, cursorEnd: number, insertText: string) {
    const before = draft().slice(0, queryStart);
    const after = draft().slice(cursorEnd);
    setDraft(before + insertText + after);
    setCursorPos(before.length + insertText.length);
    queueMicrotask(() => {
      const input = inputRef();
      if (input) {
        const pos = before.length + insertText.length;
        input.focus();
        input.setSelectionRange(pos, pos);
      }
    });
  }

  const isTextChannel = () => !gated() && isTextLike(currentRoom()?.type);
  const isThread = () => currentRoom()?.type === ROOM_TYPE_THREAD;
  /** The channel a thread lives in. */
  const parentRoom = createMemo(() => {
    const r = currentRoom();
    if (!r || r.type !== ROOM_TYPE_THREAD || !r.parent_id) return null;
    return spaceRooms().find((x) => x.id === r.parent_id) ?? null;
  });
  const isVoiceChannel = () => !gated() && currentRoom()?.type === ROOM_TYPE_VOICE;
  /** A room with messages: a text room or thread, or a voice room's own text chat. The
   * server holds a voice room's chat to exactly a text room's permissions. */
  const hasChat = () => isTextChannel() || isVoiceChannel();
  /** Whether a voice room's chat is open beside the call (Discord's chat button). Kept
   * across voice rooms, like the members panel. */
  const [voiceChatOpen, setVoiceChatOpen] = createSignal(false);
  /** For the voice room header: how many are in it, and whether this device's call there
   * is encrypted (it always is once connected; a join that cannot encrypt is refused). */
  const voiceCount = () => (isVoiceChannel() && roomId() ? voiceStatesForRoom(roomId()!).length : 0);
  const voiceEncrypted = () => !!roomId() && isConnectedTo(roomId()!) && voice.session.encrypted;
  /** New messages in a voice room's chat while it is closed, for a dot on its button. */
  const voiceChatUnread = () => {
    const id = roomId();
    const uid = auth.user?.id;
    if (!id || !uid || !isVoiceChannel()) return false;
    return hasUnread(id, messages.byRoom[id] ?? [], uid);
  };
  /** The messages and composer are on screen. */
  const chatShown = () => isTextChannel() || (isVoiceChannel() && voiceChatOpen());
  const isForum = () => !gated() && isForumRoom(currentRoom());
  const isLink = () => !gated() && isLinkRoom(currentRoom());
  /** The forum a post belongs to, when the open thread is a forum post. */
  const postForum = createMemo(() => {
    const r = currentRoom();
    if (!r || r.type !== ROOM_TYPE_THREAD || !r.post || !r.parent_id) return undefined;
    return spaceRooms().find((x) => x.id === r.parent_id && isForumRoom(x));
  });

  // Space text rooms get the same composer behaviour as PMs: focused on arrival, and a
  // stray keystroke anywhere on the page starts a message rather than being swallowed.
  createComposerAutoFocus({
    inputRef,
    focusKey: () => (currentRoom() && chatShown() ? roomId() : undefined),
    enabled: () => chatShown(),
    onType: appendToDraft,
  });


  /** A space text channel has a member list, so a left swipe here opens it. */
  createEffect(() => {
    setMobileMembersAvailable(isTextChannel());
  });
  onCleanup(() => {
    setMobileMembersAvailable(false);
    setMobileMembersOpen(false);
  });

  // Overrides ride on the room objects (like Discord's permission_overwrites on a
  // channel) and are patched in place by SPACE_ROOM_*OVERRIDE_* events, so switching
  // channels costs no request. `undefined` means the room arrived without them (an older
  // server payload): consumers stay permissive and the list is refreshed once.
  const roomOverridesRes = createMemo(() => {
    const r = currentRoom();
    if (!r || (!isTextLike(r.type) && !isForumRoom(r) && r.type !== ROOM_TYPE_VOICE)) return undefined;
    return channelOverridesSource(r, spaceRooms()).overrides;
  });
  const roomUserOverridesRes = createMemo(() => {
    const r = currentRoom();
    if (!r || (!isTextLike(r.type) && !isForumRoom(r) && r.type !== ROOM_TYPE_VOICE)) return undefined;
    return channelOverridesSource(r, spaceRooms()).userOverrides;
  });
  const refreshedForMissingOverrides = new Set<string>();
  createEffect(() => {
    const sid = spaceId();
    const r = currentRoom();
    if (!sid || !r || (!isTextLike(r.type) && r.type !== ROOM_TYPE_VOICE)) return;
    if (r.permission_overrides !== undefined && r.user_overrides !== undefined) return;
    if (refreshedForMissingOverrides.has(sid)) return;
    refreshedForMissingOverrides.add(sid);
    void refreshSpaceRooms(sid).catch(() => undefined);
  });

  // Every member of the space, whether or not they can see this room: the pool names are
  // resolved from. A mentioned member, or the author of an old message, who cannot view the
  // room is still called by their nickname here, not by the global profile the server embeds
  // on the message. visibleMembers and the lists made from it are for who is listed,
  // mentionable and typing.
  const allSpaceMembers = createMemo(() => {
    const sid = spaceId();
    return sid ? spaceMembers.bySpaceId[sid] ?? [] : [];
  });

  /** What a member may do in the open room, or null while that is not known. */
  const roomMaskOf = createMemo(() => {
    const roles = spaceRolesRes();
    const ovs = roomOverridesRes();
    const userOvs = roomUserOverridesRes();
    const sp = space();
    if (!roomId() || !sp || !hasChat() || roles === undefined || ovs === undefined || userOvs === undefined) return null;
    return (m: SpaceMember) =>
      effectiveChannelPermissionsForMember({
        memberUserId: m.id,
        ownerId: sp.owner_id,
        everyoneRoleId: sp.everyone_role_id,
        memberRoleIds: m.roles,
        roles,
        overrides: ovs,
        userOverrides: userOvs,
      });
  });
  /** Members who can see the room, or the room a thread is in. */
  const visibleMembers = createMemo(() => {
    const members = allSpaceMembers();
    const maskOf = roomMaskOf();
    if (!maskOf) return members;
    return members.filter((m) => {
      const mask = maskOf(m);
      return mask === null || hasPerm(mask, PermViewChannel);
    });
  });

  // A private thread is seen only by the people in it and by whoever holds Manage Threads.
  const inPrivateThread = () => isThread() && currentRoom()?.thread?.private === true;
  const threadMembers = createThreadMembers(() => (inPrivateThread() ? roomId() : undefined));
  /** The member panel: for a private thread the people in it, and nobody until that is known. */
  const listedMembers = createMemo(() => {
    if (!inPrivateThread()) return visibleMembers();
    const ids = threadMembers.ids();
    return ids ? visibleMembers().filter((m) => ids.has(m.id)) : [];
  });
  /** Whom a mention reaches: in a private thread the server tells nobody who cannot see it. */
  const mentionableMembers = createMemo(() => {
    const ids = inPrivateThread() ? threadMembers.ids() : undefined;
    const maskOf = roomMaskOf();
    if (!ids || !maskOf) return visibleMembers();
    return visibleMembers().filter((m) => ids.has(m.id) || hasPerm(maskOf(m) ?? 0, PermManageThreads));
  });

  // Declared after visibleMembers on purpose: createMemo runs its function immediately, and
  // reading a `const` memo declared further down threw "Cannot access 'visibleMembers'
  // before initialization" whenever someone happened to be typing as the channel mounted.
  const typingUsers = createMemo((): TypingPerson[] => {
    const id = roomId();
    if (!id) return [];
    return getTypingUserIds(id, auth.user?.id).map((uid) => {
      const s = getSenderDisplay(uid, visibleMembers(), auth.user?.id);
      return { id: uid, origin_id: s.originId, name: s.name, avatar: s.avatar };
    });
  });

  const mentionCatalog = createMemo(() =>
    buildMentionCatalog({
      participants: mentionableMembers(),
      roles: spaceRolesRes(),
      channels: spaceRooms(),
      emojis: allCustomEmojis(),
    })
  );
  const replyTarget = createMemo((): ReplyTarget | null => {
    const id = replyToMessageId();
    if (!id) return null;
    const target = roomMessages().find((m) => m.id === id);
    const sender = target ? getMessageSenderDisplay(target, allSpaceMembers(), auth.user?.id) : null;
    const member = target ? allSpaceMembers().find((m) => m.id === target.sender_id) : undefined;
    return {
      name: sender?.name ?? t('room.replyFallback'),
      colorHex: sender?.colour ?? memberNameColorHex(member?.roles, spaceRolesRes()),
      preview: target ? messagePreviewText(getMessagePreviewSource(target), allSpaceMembers(), auth.user?.id, 120) : '',
      onJump: target ? () => scrollToMessage(id) : undefined,
      mention: replyMention(),
      onToggleMention: () => setReplyMention((on) => !on),
      onCancel: () => setReplyToMessageId(null),
    };
  });

  /** Until when the viewer may only read here. */
  const timedOut = createMemo(() => ownTimeoutIn(spaceId()));
  /** This member's effective permission mask in the open text channel, or null while the
   * roles/overrides are still loading (null reads as permissive so nothing flickers off). */
  const myChannelMask = createMemo<number | null>(() => {
    const uid = auth.user?.id;
    if (!uid || (!hasChat() && !isForum())) return null;
    const sid = spaceId();
    const rid = roomId();
    const sp = space();
    if (!sid || !rid || !sp) return null;
    const roles = spaceRolesRes();
    const ovs = roomOverridesRes();
    const userOvs = roomUserOverridesRes();
    if (roles === undefined || ovs === undefined || userOvs === undefined) return null;
    const me = spaceMembers.bySpaceId[sid]?.find((m) => m.id === uid);
    return effectiveChannelPermissionsForMember({
      memberUserId: uid,
      ownerId: sp.owner_id,
      everyoneRoleId: sp.everyone_role_id,
      memberRoleIds: (me as SpaceMember | undefined)?.roles,
      roles,
      overrides: ovs,
      userOverrides: userOvs,
      timedOutUntil: sp.timed_out_until,
    });
  });
  const canSendMessages = createMemo(() => {
    const mask = myChannelMask();
    const room = currentRoom();
    if (room?.type !== ROOM_TYPE_THREAD) return canSendMessagesInChannel(mask);
    // In a thread, Send Messages In Threads is what counts (Discord's rule); a locked thread
    // takes nothing from members without Manage Threads. An archived one still takes a
    // message - sending unarchives it.
    if (mask === null) return true;
    if (!hasPerm(mask, PermViewChannel) || !hasPerm(mask, PermSendMessagesInThreads)) return false;
    if (room.thread?.locked && !hasPerm(mask, PermManageThreads)) return false;
    return true;
  });
  const canCreatePublicThreads = createMemo(() => {
    const mask = myChannelMask();
    return mask === null ? false : hasPerm(mask, PermViewChannel) && hasPerm(mask, PermCreatePublicThreads);
  });
  const canCreatePrivateThreads = createMemo(() => {
    const mask = myChannelMask();
    return mask === null ? false : hasPerm(mask, PermViewChannel) && hasPerm(mask, PermCreatePrivateThreads);
  });
  const canManageThreads = createMemo(() => {
    const mask = myChannelMask();
    return mask === null ? false : hasPerm(mask, PermManageThreads);
  });
  /** A forum: starting a post is Send Messages there (Discord's "Create Posts"). */
  const canCreatePost = createMemo(() => {
    const mask = myChannelMask();
    return mask === null ? false : hasPerm(mask, PermViewChannel) && hasPerm(mask, PermSendMessages);
  });
  const canAttachInForum = createMemo(() => {
    const mask = myChannelMask();
    return mask === null ? false : hasPerm(mask, PermAttachFiles);
  });
  const canReactInForum = createMemo(() => {
    const mask = myChannelMask();
    return mask === null ? true : hasPerm(mask, PermAddReactions) && hasPerm(mask, PermReadMessageHistory);
  });
  /** Active threads of the open text channel, for its thread browser. */
  const channelThreads = createMemo(() => {
    const rid = roomId();
    if (!rid || isThread()) return [] as SpaceRoom[];
    return spaceRooms().filter((r) => r.type === ROOM_TYPE_THREAD && r.parent_id === rid && !r.thread?.archived);
  });
  const [threadsOpen, setThreadsOpen] = createSignal(false);
  const [threadsPanelEl, setThreadsPanelEl] = createSignal<HTMLElement>();
  createDismissOnOutside(threadsOpen, threadsPanelEl, () => setThreadsOpen(false));
  const [createThreadFor, setCreateThreadFor] = createSignal<{ starter?: { id: string; preview: string }; privateDefault?: boolean } | null>(null);
  function handleToggleThreads() {
    const next = !threadsOpen();
    setThreadsOpen(next);
    if (next) {
      setSearchOpen(false);
      setPinnedOpen(false);
    }
  }
  function handleCreateThread(msg: DecryptedMessage) {
    // The suggested name is the message as people read it - mentions and emoji resolved,
    // markdown stripped - never the wire form (`<#id>` would sit in the name verbatim).
    const preview = messagePreviewText(getMessagePreviewSource(msg), allSpaceMembers(), auth.user?.id, MAX_THREAD_NAME_LENGTH);
    setCreateThreadFor({ starter: { id: msg.id, preview } });
  }
  function openThread(threadId: string) {
    setThreadsOpen(false);
    navigate(`/spaces/${spaceId()}/rooms/${threadId}`);
  }
  /** The starter message's text for the thread intro, read from the parent channel. */
  const [threadStarter] = createResource(
    () => {
      const r = currentRoom();
      return r?.type === ROOM_TYPE_THREAD && r.thread?.starter_message_id && r.parent_id
        ? { pid: r.parent_id, mid: r.thread.starter_message_id }
        : null;
    },
    async (key) => {
      if (!key) return null;
      try {
        const raw = (await getMessage(key.pid, key.mid)) as unknown as ApiMessage;
        const [m] = await decryptServerMessages([raw]);
        return m ? messagePreviewText(getMessagePreviewSource(m), allSpaceMembers(), auth.user?.id, 300) : null;
      } catch {
        return null;
      }
    }
  );
  const threadIntro = createMemo(() => {
    const r = currentRoom();
    if (!r || r.type !== ROOM_TYPE_THREAD) return undefined;
    const owner = spaceMembers.bySpaceId[spaceId()]?.find((m) => m.id === r.thread?.owner_id);
    return {
      name: r.name,
      // Their nickname in this space, as the thread's messages show them.
      ownerName: resolveProfile(owner, owner, t('common.someone')).name,
      private: r.thread?.private,
      starter: threadStarter() ?? null,
      onAddPeople:
        r.thread?.private && canAddToThread(r.thread, canManageThreads(), !!timedOut())
          ? () => openThreadPeople({ spaceId: spaceId(), threadId: r.id })
          : undefined,
    };
  });
  /** The thread's own actions, Discord's thread menu: membership for anyone, archive and
   * rename for the owner or Manage Threads, lock and delete for Manage Threads. */
  const threadActions = createMemo(() => {
    const r = currentRoom();
    if (!r || r.type !== ROOM_TYPE_THREAD) return [] as ContextMenuItem[];
    const th = r.thread;
    const owner = th?.owner_id === auth.user?.id && !timedOut();
    const manage = canManageThreads();
    const items: ContextMenuItem[] = [
      threadPeopleItem(spaceId(), r),
      {
        label: th?.joined ? t('threads.leave') : t('threads.join'),
        icon: th?.joined ? 'fa-right-from-bracket' : 'fa-right-to-bracket',
        onClick: () => void (th?.joined ? leaveThread(r.id) : joinThread(r.id)).catch((err) => console.error('Thread membership change failed:', err)),
      },
    ];
    if (manage || owner) {
      items.push({
        label: t('threads.rename'),
        icon: 'fa-pen',
        onClick: () => {
          const typed = window.prompt(t('threads.renamePrompt'), r.name)?.trim();
          // Same plain-text rule as the create dialog: mention syntax becomes its readable form.
          const next = typed ? messagePreviewText(typed, allSpaceMembers(), auth.user?.id, 1000).slice(0, MAX_THREAD_NAME_LENGTH).trim() : '';
          if (next && next !== r.name) void updateThread(r.id, { name: next }).catch((err) => console.error('Rename thread failed:', err));
        },
      });
      items.push({
        label: th?.archived ? t('threads.unarchive') : t('threads.archive'),
        icon: th?.archived ? 'fa-box-open' : 'fa-box-archive',
        onClick: () => void updateThread(r.id, { archived: !th?.archived }).catch((err) => console.error('Archive thread failed:', err)),
      });
    }
    if (manage && r.post) {
      items.push({
        label: r.post.pinned ? t('forum.unpinPost') : t('forum.pinPost'),
        icon: 'fa-thumbtack',
        onClick: () => void updateThread(r.id, { pinned: !r.post?.pinned }).catch((err) => console.error('Pin post failed:', err)),
      });
    }
    if (manage) {
      items.push({
        label: th?.locked ? t('threads.unlock') : t('threads.lock'),
        icon: th?.locked ? 'fa-lock-open' : 'fa-lock',
        onClick: () => void updateThread(r.id, { locked: !th?.locked }).catch((err) => console.error('Lock thread failed:', err)),
      });
      items.push({
        label: t('threads.delete'),
        icon: 'fa-trash',
        danger: true,
        onClick: async () => {
          const ok = await confirmDialog({
            title: t('threads.delete'),
            body: t('threads.deleteConfirm', { name: r.name }),
            confirmLabel: t('threads.delete'),
            tone: 'danger',
          });
          if (!ok) return;
          const parent = r.parent_id;
          try {
            await deleteThread(r.id);
            navigate(parent ? `/spaces/${spaceId()}/rooms/${parent}` : `/spaces/${spaceId()}`);
          } catch (err) {
            console.error('Delete thread failed:', err);
          }
        },
      });
    }
    return items;
  });
  /** What this space's verification level holds against the viewer, if anything. Steady
   * over time: an age rule reports when the wait ends rather than whether it has. */
  const verification = createMemo(() =>
    verificationGate({
      space: space(),
      member: spaceMembers.bySpaceId[spaceId()]?.find((m) => m.id === auth.user?.id),
      channelMask: myChannelMask(),
      verifiedEmail: auth.user?.verified_email,
      accountCreatedAt: auth.user?.created_at,
      emailEnabled: instance.email.enabled,
    })
  );
  /** Ticks only while a verification countdown is actually running. */
  const [verificationNow, setVerificationNow] = createSignal(Date.now());
  createEffect(() => {
    const gate = verification();
    if (!gate?.unlockAt) return;
    setVerificationNow(Date.now());
    const timer = setInterval(() => {
      const now = Date.now();
      setVerificationNow(now);
      if (now >= gate.unlockAt!) clearInterval(timer);
    }, 1000);
    onCleanup(() => clearInterval(timer));
  });
  /** The line the composer shows in place of the input, or undefined when it may be used. */
  const verificationNotice = createMemo(() => {
    const gate = verification();
    if (!gateApplies(gate, verificationNow())) return undefined;
    if (gate!.requirement === 'email') return t('space.verification.email');
    const wait = formatWait(gate!.unlockAt! - verificationNow());
    return gate!.requirement === 'account_age'
      ? t('space.verification.accountAge', { time: wait })
      : t('space.verification.memberAge', { time: wait });
  });

  /** How long this channel makes *this* member wait between messages, 0 when slowmode is off
   * or they are exempt. Mirrors the server's rule exactly (messages/service.go exempts Manage
   * Messages and Manage Rooms), so the countdown never appears for someone who can ignore it. */
  const slowmodeSeconds = createMemo(() => {
    const secs = currentRoom()?.slowmode_seconds ?? 0;
    if (secs <= 0) return 0;
    const mask = myChannelMask();
    if (mask !== null && (hasPerm(mask, PermManageMessages) || hasPerm(mask, PermManageRooms))) return 0;
    return secs;
  });
  /** Attach Files is its own bit: without it the attach button, drag-and-drop and
   * paste-to-attach are off, matching the server's refusal. */
  const canAttachFiles = createMemo(() => canAttachFilesInChannel(myChannelMask()));

  /** Gates whether @everyone/@here are offered in the mention dropdown - matches the
   * backend's own PermMentionEveryone check, so the dropdown never promises a mass-notify
   * the send won't actually deliver. */
  const canMentionEveryone = createMemo(() => {
    const uid = auth.user?.id;
    if (!uid || !hasChat()) return false;
    const sid = spaceId();
    const rid = roomId();
    const sp = space();
    if (!sid || !rid || !sp) return false;
    const roles = spaceRolesRes();
    const ovs = roomOverridesRes();
    const userOvs = roomUserOverridesRes();
    if (roles === undefined || ovs === undefined || userOvs === undefined) return false;
    const me = spaceMembers.bySpaceId[sid]?.find((m) => m.id === uid);
    const mask = effectiveChannelPermissionsForMember({
      memberUserId: uid,
      ownerId: sp.owner_id,
      everyoneRoleId: sp.everyone_role_id,
      memberRoleIds: (me as SpaceMember | undefined)?.roles,
      roles,
      overrides: ovs,
      userOverrides: userOvs,
      timedOutUntil: sp.timed_out_until,
    });
    return mask !== null && hasPerm(mask, PermMentionEveryone);
  });

  createEffect(() => {
    if (!canSendMessages()) setReplyToMessageId(null);
  });

  const canManageRoles = createMemo(() => {
    const sid = spaceId();
    const me = auth.user?.id;
    if (!sid || !me) return false;
    return memberCanManageRoles(
      space(),
      spaceRolesRes(),
      spaceMembers.bySpaceId[sid]?.find((m) => m.id === me) as
        | ({ roles?: string[] } & { id: string })
        | undefined,
      me
    );
  });

  const currentSpaceMember = createMemo(() => {
    const sid = spaceId();
    const me = auth.user?.id;
    if (!sid || !me) return undefined;
    return spaceMembers.bySpaceId[sid]?.find((m) => m.id === me) as
      | ({ roles?: string[] } & { id: string })
      | undefined;
  });
  const canKickMembers = createMemo(() =>
    memberCanKickMembers(space(), spaceRolesRes(), currentSpaceMember(), auth.user?.id)
  );
  const canBanMembers = createMemo(() =>
    memberCanBanMembers(space(), spaceRolesRes(), currentSpaceMember(), auth.user?.id)
  );
  // Space profiles: who may change their own nickname here, and who may change (and reset the
  // space profiles of) lower-ranked members. The author menu, the member list and the profile
  // card all decide from these two, so they always agree.
  const canChangeOwnNickname = createMemo(() =>
    memberCanChangeNickname(space(), spaceRolesRes(), currentSpaceMember(), auth.user?.id)
  );
  const canManageNicknames = createMemo(() =>
    memberCanManageNicknames(space(), spaceRolesRes(), currentSpaceMember(), auth.user?.id)
  );
  /** Number.MAX_SAFE_INTEGER for the owner - no ceiling, can moderate anyone. */
  const viewerHighestRolePosition = createMemo(() => {
    const me = auth.user?.id;
    if (!me) return -1;
    if (space()?.owner_id === me) return Number.MAX_SAFE_INTEGER;
    return memberHighestRolePosition(space()?.everyone_role_id, spaceRolesRes(), currentSpaceMember());
  });

  async function handleKickMember(userId: string) {
    const sid = spaceId();
    if (!sid) return;
    const ok = await confirmDialog({
      title: t('room.members.kick'),
      body: t('space.kickConfirm'),
      confirmLabel: t('room.members.kick'),
      tone: 'danger',
      icon: 'fa-solid fa-user-minus',
    });
    if (!ok) return;
    try {
      await kickSpaceMember(sid, userId);
    } catch (err) {
      console.error('Failed to kick member:', err);
    }
  }

  const [banTarget, setBanTarget] = createSignal<{ id: string; name: string } | null>(null);
  const handleBanMember = (userId: string) => setBanTarget({ id: userId, name: resolveSpaceUser(spaceId(), userId).name || t('common.someone') });

  const timeoutNotice = () => {
    const until = timedOut();
    return until ? t('timeouts.notice', { date: formatDate(until, { dateStyle: 'medium', timeStyle: 'short' }) }) : undefined;
  };
  const canTimeOut = createMemo(() => canTimeOutIn(spaceId()));
  createEffect(() => {
    const sid = spaceId();
    if (sid && canTimeOut()) loadTimeouts(sid);
  });

  /** If we're kicked/banned/leave (locally or from another session), the space disappears
   * from the store - bounce back home instead of showing a dead page. */
  createEffect(() => {
    const sid = spaceId();
    if (!sid || !spaces.hydrated) return;
    if (!space()) navigate('/', { replace: true });
  });

  const canManageMessagesInRoom = createMemo(() => {
    const uid = auth.user?.id;
    if (!uid || !hasChat()) return true;
    const sid = spaceId();
    const rid = roomId();
    const sp = space();
    if (!sid || !rid || !sp) return true;
    const roles = spaceRolesRes();
    const ovs = roomOverridesRes();
    const userOvs = roomUserOverridesRes();
    if (roles === undefined || ovs === undefined || userOvs === undefined) return true;
    const me = spaceMembers.bySpaceId[sid]?.find((m) => m.id === uid);
    const mask = effectiveChannelPermissionsForMember({
      memberUserId: uid,
      ownerId: sp.owner_id,
      everyoneRoleId: sp.everyone_role_id,
      memberRoleIds: (me as SpaceMember | undefined)?.roles,
      roles,
      overrides: ovs,
      userOverrides: userOvs,
      timedOutUntil: sp.timed_out_until,
    });
    if (mask === null) return true;
    return hasPerm(mask, PermManageMessages);
  });

  /** Gates the reaction-add button/pills/context-menu entry - matches the backend's
   * PermAddReactions check on PUT .../reactions/:emoji, including per-room overrides. */
  const canReact = createMemo(() => {
    const uid = auth.user?.id;
    if (!uid || !hasChat()) return true;
    const sid = spaceId();
    const rid = roomId();
    const sp = space();
    if (!sid || !rid || !sp) return true;
    const roles = spaceRolesRes();
    const ovs = roomOverridesRes();
    const userOvs = roomUserOverridesRes();
    if (roles === undefined || ovs === undefined || userOvs === undefined) return true;
    const me = spaceMembers.bySpaceId[sid]?.find((m) => m.id === uid);
    const mask = effectiveChannelPermissionsForMember({
      memberUserId: uid,
      ownerId: sp.owner_id,
      everyoneRoleId: sp.everyone_role_id,
      memberRoleIds: (me as SpaceMember | undefined)?.roles,
      roles,
      overrides: ovs,
      userOverrides: userOvs,
      timedOutUntil: sp.timed_out_until,
    });
    if (mask === null) return true;
    return hasPerm(mask, PermAddReactions);
  });

  /** Discord lets anyone with Read Message History join an existing reaction; Add Reactions
   * (canReact) is only needed to start a new one. */
  const canJoinReactions = createMemo(() => {
    if (!hasChat()) return true;
    const mask = myChannelMask();
    if (mask === null) return true;
    return hasPerm(mask, PermReadMessageHistory);
  });

  /** Which custom emoji the pickers offer: without Use External Emojis in this room only this
   * space's own, the way Discord greys out other servers' emoji. Undefined = no restriction. */
  const customEmojiSpaceId = createMemo(() => {
    const mask = myChannelMask();
    if (mask === null || hasPerm(mask, PermUseExternalEmojis)) return undefined;
    return spaceId() || undefined;
  });
  const editMentions = createMemo(
    (): EditMentions => ({
      catalog: mentionCatalog(),
      participants: mentionableMembers(),
      everyone: allSpaceMembers(),
      spaceRoles: spaceRolesRes(),
      spaceRooms: spaceRooms(),
      canMentionEveryone: canMentionEveryone(),
      currentUserId: auth.user?.id,
      customEmojis: allCustomEmojis(),
      customEmojiSpaceId: customEmojiSpaceId(),
    })
  );

  /** The channel's pins as the server keeps them (shared by everyone in it), newest pin first. */
  const pinnedMessagesForRoom = createMemo(() => {
    const id = roomId();
    return id ? (pinnedMessages.byRoom[id] ?? []) : [];
  });
  // Fetched once per channel so the header's pin icon knows whether anything is pinned.
  createEffect(() => {
    const id = roomId();
    if (id && isTextChannel()) void ensureRoomPins(id);
  });

  const headerName = createMemo(() => {
    if (currentRoom()) return currentRoom()!.name || t('space.defaultRoom');
    return space()?.name || t('space.fallbackName', { id: spaceId() });
  });

  /** The same message-bearing rooms searched by Equinox, including threads. */
  const searchChannels = createMemo(() => {
    const rooms = spaceRooms();
    const names = new Map(rooms.map((r) => [r.id, r.name]));
    return rooms
      .filter((r) => isTextLike(r.type) || r.type === ROOM_TYPE_VOICE)
      .map((r) => ({ id: r.id, name: r.name, parentName: r.parent_id ? names.get(r.parent_id) : undefined }));
  });

  function handleSearchSubmit(raw: string) {
    setSearchQuery(raw);
    if (!raw) {
      setSearchOpen(false);
      return;
    }
    setSearchOpen(true);
    setPinnedOpen(false);
  }

  function handleCloseSearch() {
    setSearchOpen(false);
    setSearchDraft('');
    setSearchQuery('');
  }

  function handleTogglePinned() {
    const next = !pinnedOpen();
    setPinnedOpen(next);
    if (next) {
      setSearchOpen(false);
      void ensureRoomPins(roomId());
    }
  }

  /** A hit in another channel has to get there first; its history then loads before the
   * row exists to scroll to. */
  function handleSelectSearchedMessage(messageId: string, hitRoomId: string) {
    if (hitRoomId && hitRoomId !== roomId()) {
      navigate(`/spaces/${spaceId()}/rooms/${hitRoomId}`);
      // jumpToMessage loads a window around the hit (the new channel's tail-load is deferred via
      // hasPendingJump) and scrolls to it once rendered.
      void jumpToMessage(hitRoomId, messageId);
      return;
    }
    void jumpToMessage(roomId()!, messageId);
  }

  function handleSelectPinnedMessage(messageId: string) {
    void jumpToMessage(roomId()!, messageId);
  }

  /** The messages and composer of the open room: a text room's whole page, or the chat
   * panel beside a voice room's call. The composer floats over the list, so this is its
   * positioning context and carries the measured bar height for the list's bottom padding. */
  const chatColumn = () => (
    <div
      class="relative flex-1 flex flex-col min-h-0 min-w-0"
      style={{ '--composer-height': `${composerHeight()}px` }}
    >
      <Show when={postForum() && currentRoom()}>
        <PostTagsBar
          post={currentRoom()!}
          forum={postForum()}
          canEdit={canManageThreads() || (!timedOut() && currentRoom()?.thread?.owner_id === auth.user?.id)}
          canManageThreads={canManageThreads()}
        />
      </Show>
      <Show when={isThread() && currentRoom()?.thread?.archived}>
        <div class="shrink-0 border-b border-border/60 bg-muted/20 px-4 py-2 text-center text-xs text-muted-foreground">
          <Icon class="fa-solid fa-box-archive me-1.5 text-[10px]" aria-hidden="true" />
          {currentRoom()?.thread?.locked ? t('threads.archivedBannerLocked') : t('threads.archivedBanner')}
        </div>
      </Show>
      <div class="relative flex min-h-0 flex-1 flex-col">
      <UnreadBanner
        info={unreadBannerInfo()}
        onMarkAsRead={handleMarkAsRead}
        onJump={(messageId) => void jumpToMessage(roomId()!, messageId)}
      />
      <Show when={!isLoading()} fallback={<MessageSkeleton onShow={() => (skeletonRoom = roomId() ?? null)} />}>
        <MessageList
          editMentions={editMentions()}
          reveal={skeletonRoom === roomId()}
          messages={roomMessages()}
          roomId={roomId()!}
          roomType={currentRoom()!.type}
          threadIntro={threadIntro()}
          onCreateThread={!isThread() && canCreatePublicThreads() ? handleCreateThread : undefined}
          roomName={currentRoom()!.name}
          e2eeEnabled={currentRoom()!.e2ee_enabled === true}
          participants={allSpaceMembers()}
          spaceRoles={spaceRolesRes()}
          spaceId={spaceId()!}
          spaceOwnerId={space()?.owner_id ?? ''}
          canManageMemberRoles={canManageRoles()}
          onSpaceMemberRolesUpdated={() => {
            const sid = spaceId();
            if (sid) loadSpaceMembers(sid).catch(() => {});
          }}
          onMessageUser={(userId) => {
            createPM(userId)
              .then((r) => navigate(`/rooms/${r.id}`))
              .catch((err) => console.error('Failed to open DM:', err));
          }}
          hasMoreOlder={messages.hasMoreOlder[roomId()!]}
          onLoadOlder={(getScroll) => loadOlderMessages(roomId()!, getScroll)}
          hasMoreNewer={messages.hasMoreNewer[roomId()!]}
          onLoadNewer={(getScroll) => void loadNewerMessages(roomId()!, getScroll)}
          onJumpToPresent={() => void jumpToPresent(roomId()!)}
          lastReadMessageId={lastReadMessageIdWhenEntered()}
          maxMessageIdWhenEntered={maxMessageIdWhenEntered()}
          onReply={handleReplyToMessage}
          canReply={canSendMessages()}
          canEditOwn={!timedOut()}
          canManageMessages={canManageMessagesInRoom()}
          announcement={currentRoom()?.announcement === true && !roomAgeRestricted(spaceId(), currentRoom())}
          canKickMembers={canKickMembers()}
          canBanMembers={canBanMembers()}
          viewerHighestRolePosition={viewerHighestRolePosition()}
          onKickMember={handleKickMember}
          onBanMember={handleBanMember}
          canChangeOwnNickname={canChangeOwnNickname()}
          canManageNicknames={canManageNicknames()}
          canReact={canReact()}
          canJoinReactions={canJoinReactions()}
          customEmojiSpaceId={customEmojiSpaceId()}
        onBottomVisibleMessageChange={viewportAck.setBottomVisibleMessageId}
        onNearBottomChange={setIsNearBottom}
        />
      </Show>
      </div>
      <RoomComposerDock roomId={roomId()} editMentions={editMentions()} onHeightChange={setComposerHeight}>
      {/* Keyed on the room so the composer's own state (a voice recording in progress, an
          open picker, the completion list) ends with the room instead of following you. */}
      <Show when={roomId()} keyed>
      <RoomMessageInput
        draft={draft()}
        onInput={onInput}
        onSubmit={handleSubmit}
        onSchedule={(at) => submitWith((...message) => scheduleMessage(at, ...message))}
        encrypted={currentRoom()?.e2ee_enabled === true}
        commandRoomId={canSendMessages() && !verificationNotice() ? roomId() : undefined}
        placeholder={t('room.messageSpaceRoom', { name: currentRoom()!.name || t('space.defaultRoom') })}
        topNotice={<RoomBridgeHint spaceId={spaceId()} roomId={roomId()} />}
        hasTopNotice={!isThread() && canSendMessages() && bridgeHintShown(spaceId(), roomId())}
        disabled={!canSendMessages() || !!verificationNotice()}
        sending={isSending()}
        inputRef={setInputRef}
        typingUsers={typingUsers()}
        participants={mentionableMembers()}
        commandParticipants={visibleMembers()}
        spaceRoles={spaceRolesRes()}
        spaceRooms={spaceRooms()}
        canMentionEveryone={canMentionEveryone()}
        customEmojiSpaceId={customEmojiSpaceId()}
        currentUserId={auth.user?.id}
        cursorPos={cursorPos()}
        onInsertMention={onInsertMention}
        onCursorChange={setCursorPos}
        mentionCatalog={mentionCatalog()}
        replyTo={canSendMessages() ? replyTarget() : null}
        attachments={attachmentDraft.items()}
        onAddFiles={canAttachFiles() ? (files) => void roomDrafts.addFiles(files) : undefined}
        onRemoveAttachment={attachmentDraft.remove}
        attachmentError={attachmentDraft.error()}
        automodWarning={automodWarningText(roomId())}
        onDismissAutomodWarning={() => noteAutomodWarning(roomId() ?? '', undefined)}
        customEmojis={allCustomEmojis()}
        slowmodeRemaining={slowmodeRemaining(roomId())}
        noSendMessage={timeoutNotice() ?? (canSendMessages() ? verificationNotice() : isThread() && currentRoom()?.thread?.locked ? t('threads.lockedNotice') : t('space.noSendPermission'))}
        onSendGif={handleSendGif}
      />
      </Show>
      </RoomComposerDock>
    </div>
  );

  return (
    <MediaCover.Provider value={() => coversMedia(spaceId(), currentRoom())}>
    <div class="relative flex-1 flex flex-col min-h-0">
      <Show
        when={roomId() && isTextChannel() && currentRoom()}
        fallback={
          <div class={`${appPageHeader} justify-between gap-3`}>
            <div class="flex min-w-0 flex-1 items-center gap-2">
              <MobileRailsOpenButton />
              {/* A voice room is named with its speaker, as a text room is with its hash. */}
              <Show when={isVoiceChannel()}>
                <span class="shrink-0 text-muted-foreground" aria-hidden="true">
                  <Show when={currentRoom()?.stage} fallback={<SpeakerIcon />}>
                    <StageIcon />
                  </Show>
                </span>
              </Show>
              <h1 class={`min-w-0 truncate ${appPageTitle}`}>{headerName()}</h1>
              <Show when={roomAgeRestricted(spaceId(), currentRoom())}>
                <AgeTag />
              </Show>
              <Show when={spoilerRoom(spaceId(), currentRoom())}>
                <SpoilerMark />
              </Show>
              <RoomRetentionBadge days={retentionDays(spaceId(), currentRoom())} />
              <Show when={isVoiceChannel() && voiceEncrypted()}>
                <Tooltip label={t('voice.e2ee')} inline side="bottom">
                  <span class={`${appHeaderIndicator} cursor-default !px-1`} aria-label={t('voice.e2ee')}>
                    <Icon class="fa-solid fa-lock text-[10px]" aria-hidden="true" />
                  </span>
                </Tooltip>
              </Show>
              <Show when={isVoiceChannel() && voiceCount() > 0}>
                <span class={appHeaderIndicator} data-voice-count>
                  <Icon class="fa-solid fa-user text-[10px]" aria-hidden="true" />
                  {t('voice.participants', { count: voiceCount() })}
                </span>
              </Show>
              <Show when={isVoiceChannel() && currentRoom()?.topic?.trim()}>
                {(topic) => (
                  <>
                    <span class="hidden h-5 w-px shrink-0 bg-border/80 lg:block" aria-hidden="true" />
                    <p class="hidden min-w-0 flex-1 truncate text-sm text-muted-foreground lg:block" title={topic()}>
                      {topic()}
                    </p>
                  </>
                )}
              </Show>
            </div>
            <Show when={isVoiceChannel() && instance.voiceEnabled}>
              <div class="flex shrink-0 items-center gap-1">
                <span class="relative">
                  <IconButton
                    size="lg"
                    icon="fa-solid fa-message"
                    label={voiceChatOpen() ? t('voice.hideChat') : t('voice.showChat')}
                    active={voiceChatOpen()}
                    onClick={() => setVoiceChatOpen((v) => !v)}
                    data-voice-chat-toggle
                  />
                  <Show when={!voiceChatOpen() && voiceChatUnread()}>
                    <span class="pointer-events-none absolute end-1 top-1 size-2 rounded-full bg-destructive ring-2 ring-background" aria-hidden="true" />
                  </Show>
                </span>
              </div>
            </Show>
          </div>
        }
      >
        <RoomHeader
          headerIcon={isThread() ? 'fa-comments' : currentRoom()?.announcement === true ? 'fa-bullhorn' : 'fa-hashtag'}
          name={headerName()}
          topic={currentRoom()?.topic}
          threadsOpen={threadsOpen()}
          onToggleThreads={isThread() ? undefined : handleToggleThreads}
          parentName={parentRoom()?.name}
          onOpenParent={() => {
            const p = parentRoom();
            if (p) navigate(`/spaces/${spaceId()}/rooms/${p.id}`);
          }}
          threadActions={isThread() ? threadActions() : undefined}
          pmOtherUserId={undefined}
          e2ee={currentRoom()?.e2ee_enabled === true}
          // What the room is bridged with: anyone who can see the room may know (spec 5.9).
          // Bridges copy the room itself, never its threads.
          badges={
            <>
            <Show when={roomAgeRestricted(spaceId(), currentRoom())}>
              <AgeTag class="ms-1.5" />
            </Show>
            <Show when={spoilerRoom(spaceId(), currentRoom())}>
              <SpoilerMark class="ms-1.5" />
            </Show>
            <RoomRetentionBadge days={retentionDays(spaceId(), currentRoom())} />
            <Show when={!isThread()}>
                <RoomBridgeBadge spaceId={spaceId()} roomId={roomId()} />
                {/* An announcement room can be followed into a room of your own (Discord's Follow),
                    unless it is age-restricted: a copy would reach people it is kept from. */}
                <Show when={currentRoom()?.announcement === true && !roomAgeRestricted(spaceId(), currentRoom())}>
                  <button
                    type="button"
                    class="ms-1 inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md border border-border/70 px-2 text-xs font-medium text-foreground transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    onClick={() => {
                      const r = currentRoom();
                      if (r) openFollowDialog({ roomId: r.id, roomName: r.name, spaceName: space()?.name ?? '' });
                    }}
                    data-follow-room
                  >
                    <Icon class="fa-solid fa-bullhorn text-[11px]" aria-hidden="true" />
                    {t('announcements.follow')}
                  </button>
                </Show>
            </Show>
            </>
          }
          isGroup={false}
          messageCompact={!!settings.messageCompact}
          onToggleCompact={() => {}}
          hasPinned={pinnedMessagesForRoom().length > 0}
          pinnedOpen={pinnedOpen()}
          onTogglePinned={handleTogglePinned}
          searchQuery={searchDraft()}
          onSearchQueryChange={setSearchDraft}
          onSearchSubmit={handleSearchSubmit}
          searchPeople={visibleMembers()}
          searchChannels={searchChannels()}
          showMembersToggle
          membersPanelOpen={membersShown()}
          onToggleMembers={toggleMembersShown}
          onAddPeople={() => {}}
          notifyMode={currentRoom()?.notify_mode ?? 0}
          muted={isRoomMuted(currentRoom())}
          onSetNotifyMode={(mode) => {
            const rid = roomId();
            if (rid) void setRoomNotifyMode(rid, mode).catch((err) => console.error('Set notify mode failed:', err));
          }}
          onMute={(ms) => {
            const rid = roomId();
            if (rid) void muteRoom(rid, ms).catch((err) => console.error('Mute room failed:', err));
          }}
          onUnmute={() => {
            const rid = roomId();
            if (rid) void unmuteRoom(rid).catch((err) => console.error('Unmute room failed:', err));
          }}
        />
      </Show>

      {/* Content: space overview when no room, text channel when room is text, voice placeholder when voice */}
      <Show when={!roomId() && !keptOut()}>
        <div class="flex-1 flex flex-col items-center justify-center p-8 text-center">
          <p class="text-muted-foreground">{t('space.selectRoom')}</p>
        </div>
      </Show>

      <Show when={keptOut()}>
        <EmptyState size="page" icon="fa-solid fa-shield-halved" title={t('ageRestricted.gateSpaceTitle')} body={instance.ageRestricted ? t('ageRestricted.tooYoung') : t('ageRestricted.hiddenHere')} />
      </Show>

      {/* Not through Show's accessor: a room taken away while its gate is up would be read again. */}
      <Show when={gated() && !keptOut()}>
        <RoomGate
          kind={gated() ?? 'spoiler'}
          name={
            (gated() === 'age' ? spaceAgeRestricted(spaceId()) && space()?.name : spoilerRoom(spaceId(), currentRoom())?.name) || headerName()
          }
          wholeSpace={spaceAgeRestricted(spaceId())}
          topic={spoilerRoom(spaceId(), currentRoom())?.topic ?? ''}
          onContinue={() => passGate(spaceId()!, currentRoom()!)}
          onBack={() => (window.history.length > 1 ? navigate(-1) : navigate('/'))}
        />
      </Show>

      <Show when={roomMissing() && !keptOut()}>
        <EmptyState
          size="page"
          icon="fa-solid fa-link-slash"
          title={t('messages.roomLink.unavailableTitle')}
          body={t('messages.roomLink.unavailableBody')}
        />
      </Show>

      <Show when={roomId() && isForum() && currentRoom()}>
        <ForumView
          forum={currentRoom()!}
          spaceId={spaceId()!}
          canCreatePost={canCreatePost()}
          canManageThreads={canManageThreads()}
          canAttachFiles={canAttachInForum()}
          canReact={canReactInForum()}
          onOpenPost={openThread}
        />
      </Show>
      <Show when={roomId() && isLink() && currentRoom()}>
        <LinkRoomView room={currentRoom()!} />
      </Show>

      <Show when={roomId() && isVoiceChannel()}>
        <Show
          when={instance.voiceEnabled}
          fallback={
            <div class="flex-1 flex flex-col items-center justify-center p-8 text-center">
              <p class="text-muted-foreground">{t('space.voiceUnsupported')}</p>
            </div>
          }
        >
          <div class="flex-1 flex min-h-0">
            {/* On a phone the chat takes the whole screen; the header button goes back. */}
            <div class={`flex min-h-0 min-w-0 flex-1 flex-col ${voiceChatOpen() ? 'max-md:hidden' : ''}`}>
              <VoiceStage
                roomId={roomId()!}
                spaceId={spaceId()!}
                roomName={currentRoom()?.name || t('space.defaultRoom')}
                kind="space"
                stage={currentRoom()?.stage === true}
                layout="page"
              />
            </div>
            <Show when={voiceChatOpen() && currentRoom()}>
              <section
                class="relative flex min-h-0 w-full shrink-0 flex-col border-border/50 md:w-[min(var(--voice-chat-width,416px),65%)] md:border-s"
                aria-label={t('voice.showChat')}
                data-voice-chat
              >
                <VoiceChatResizeHandle />
                {chatColumn()}
              </section>
            </Show>
          </div>
        </Show>
      </Show>

      <Show when={roomId() && isTextChannel() && !isThread() && currentRoom() && threadsOpen()}>
        <div ref={setThreadsPanelEl} class={`absolute inset-x-3 top-[calc(3.5rem+env(safe-area-inset-top))] md:inset-x-auto md:top-14 md:end-4 ${zLayer.drawer}`}>
          <RoomThreadsPanel
            spaceId={spaceId()!}
            roomId={roomId()!}
            threads={channelThreads()}
            canCreate={canCreatePublicThreads()}
            canCreatePrivate={canCreatePrivateThreads()}
            onOpenThread={openThread}
            onCreate={(privateThread) => setCreateThreadFor({ privateDefault: privateThread })}
          />
        </div>
      </Show>
      <CreateThreadModal
        open={!!createThreadFor() && !!roomId()}
        spaceId={spaceId()!}
        roomId={roomId()!}
        starter={createThreadFor()?.starter ?? null}
        allowPrivate={canCreatePrivateThreads()}
        privateDefault={createThreadFor()?.privateDefault}
        encrypted={currentRoom()?.e2ee_enabled === true}
        onClose={() => setCreateThreadFor(null)}
        onCreated={(threadId) => {
          openThread(threadId);
          // Nobody sees a private thread until they are added: ask whom straight away.
          const made = spaceRooms().find((r) => r.id === threadId);
          if (made?.thread?.private) openThreadPeople({ spaceId: spaceId(), threadId });
        }}
      />

      <Show when={roomId() && isTextChannel() && currentRoom() && pinnedOpen()}>
        <div ref={setPinnedPanelEl} class={`absolute inset-x-3 top-[calc(3.5rem+env(safe-area-inset-top))] md:inset-x-auto md:top-14 md:end-4 ${zLayer.drawer}`}>
          <RoomPinnedPanel
            roomId={roomId()!}
            messages={pinnedMessagesForRoom()}
            participants={allSpaceMembers()}
            spaceRoles={spaceRolesRes()}
            spaceId={spaceId()}
            onSelectMessage={handleSelectPinnedMessage}
            canManage={canManageMessagesInRoom()}
          />
        </div>
      </Show>

      <Show when={roomId() && isTextChannel()}>
        <div class="relative flex-1 flex min-h-0 overflow-hidden">
          <Show when={!currentRoom()}>
            <div class="flex-1 flex items-center justify-center p-8 text-muted-foreground">{t('space.loadingRoom')}</div>
          </Show>
          <Show when={currentRoom()}>
            {chatColumn()}
            {/* Tapping the chat closes the swiped-in member drawer, the way any drawer
                dismisses on an outside tap. */}
            <Show when={!hasSideArea() && mobileMembersOpen() && !(isMdViewport() && searchOpen())}>
              <button
                type="button"
                class="absolute inset-0 z-20 bg-black/40 lg:hidden"
                aria-label={t('room.hideMembers')}
                onClick={() => setMobileMembersOpen(false)}
              />
            </Show>
            <Show
              when={
                hasSideArea()
                  ? settings.membersPanelOpen || searchOpen()
                  : isTextChannel()
              }
            >
              <Show
                when={isMdViewport() && searchOpen()}
                fallback={
                  <RoomMembersSidebar
                    mobileOpen={mobileMembersOpen()}
                    participants={listedMembers()}
                    currentUserId={auth.user?.id}
                    onMessageUser={(userId) => {
                      createPM(userId)
                        .then((r) => navigate(`/rooms/${r.id}`))
                        .catch((err) => console.error('Failed to open DM:', err));
                    }}
                    creatorId={space()?.owner_id}
                    spaceRoles={spaceRolesRes()}
                    spaceId={spaceId()!}
                    roomId={roomId()}
                    spaceOwnerId={space()?.owner_id ?? ''}
                    canManageMemberRoles={canManageRoles()}
                    onSpaceMemberRolesUpdated={() => {
                      const sid = spaceId();
                      if (sid) loadSpaceMembers(sid).catch(() => {});
                    }}
                    canKickMembers={canKickMembers()}
                    canBanMembers={canBanMembers()}
                    viewerHighestRolePosition={viewerHighestRolePosition()}
                    onKickMember={handleKickMember}
                    onBanMember={handleBanMember}
                    canChangeOwnNickname={canChangeOwnNickname()}
                    canManageNicknames={canManageNicknames()}
                    showMembersHeader={false}
                    listAriaLabel={t('space.membersAria')}
                  />
                }
              >
                <RoomSearchPanel
                  spaceId={spaceId()}
                  roomId={roomId()!}
                  query={searchQuery()}
                  participants={allSpaceMembers()}
                  channels={searchChannels()}
                  spaceRoles={spaceRolesRes()}
                  roomE2EE={currentRoom()?.e2ee_enabled === true}
                  onClose={handleCloseSearch}
                  onSelectMessage={handleSelectSearchedMessage}
                />
              </Show>
            </Show>
          </Show>
          {/* A phone has no side area: results open as their own full screen. */}
          <Show when={!isMdViewport() && searchOpen() && roomId()}>
            <RoomSearchPanel
              spaceId={spaceId()}
              roomId={roomId()!}
              query={searchQuery()}
              participants={allSpaceMembers()}
              channels={searchChannels()}
              spaceRoles={spaceRolesRes()}
              roomE2EE={currentRoom()?.e2ee_enabled === true}
              onClose={handleCloseSearch}
              onSelectMessage={handleSelectSearchedMessage}
            />
          </Show>
        </div>
      </Show>
      <BanMemberDialog spaceId={spaceId()} target={banTarget()} onClose={() => setBanTarget(null)} onBanned={() => undefined} />
    </div>
    </MediaCover.Provider>
  );
};

export default SpacePage;
