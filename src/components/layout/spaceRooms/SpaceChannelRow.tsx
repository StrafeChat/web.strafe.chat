import { windowFocused } from '../../../lib/media/windowFocus';
import { Icon } from '../../ui/Icon';
import { isForumRoom, isLinkRoom } from '../../../lib/forum';
import { openLinkRoom } from '../../../lib/linkRooms';
import type { Component } from 'solid-js';
import { createMemo, Show } from 'solid-js';
import { A } from '@solidjs/router';
import type { SpaceRoom } from '../../../api/spaces';
import { auth } from '../../../stores/auth';
import { messages, warmRoomOnHover } from '../../../stores/messages';
import { rooms } from '../../../stores/rooms';
import { spaceMembers } from '../../../stores/spaceMembers';
import { getTypingUserIds } from '../../../stores/typing';
import { getUnreadCountForDisplay, readState } from '../../../stores/readState';
import { isRoomMuted } from '../../../lib/roomNotify';
import type { ReorderPayload } from '../../../lib/roomReorder';
import { appCompactRow, appCompactRowActive, appCompactRowIdle } from '../../../theme/appChrome';
import { roomTypeIcon } from './RoomTypeIcon';
import { instance } from '../../../stores/instance';
import { spaces } from '../../../stores/spaces';
import { isRoomPrivate } from '../../../lib/spacePermissions';
import { isConnectedTo, joinVoiceRoom, voiceStatesForRoom } from '../../../stores/voice';
import { voicePermsFor } from '../../../lib/voice/perms';
import { VoiceChannelUsers } from '../../voice/VoiceChannelUsers';
import { getSenderDisplay } from '../../messageList/utils';
import { TypingDots, TypingFaces, type TypingPerson } from '../../room/TypingIndicator';
import { AgeTag } from '../../AgeRestricted';
import { SpoilerMark } from '../../RoomGate';
import { roomGate } from '../../../stores/roomGates';
import { t } from '../../../i18n';

const ROOM_TYPE_TEXT = 3;
const ROOM_TYPE_VOICE = 4;

export interface SpaceChannelRowProps {
  room: SpaceRoom;
  spaceId: string;
  activeRoomId: string | undefined;
  onContextMenu: (e: MouseEvent, room: SpaceRoom) => void;
  /** When set with `reorderEnabled`, row participates in HTML5 reorder for this scope only. */
  reorderScopeKey?: string;
  reorderEnabled?: boolean;
  onReorderDragOverTarget?: (e: DragEvent, roomId: string) => void;
  onReorderDrop?: (e: DragEvent, targetId: string) => void;
  /** Begin a pointer drag of this row (the whole row is the handle, Discord-style). */
  onStartPointerReorder?: (e: PointerEvent, payload: ReorderPayload, rowEl: HTMLElement) => void;
  /** True while this row is the item being dragged (same scope). */
  reorderDragSource?: () => boolean;
  /** Hover actions on the row, shown only when the viewer has the permission. Passing the
   * callback is what reveals the button (the parent gates it), Discord-style. */
  onEditRoom?: (room: SpaceRoom) => void;
  onInvite?: (room: SpaceRoom) => void;
}

/** Text/voice/forum/link row (shared by top-level channels and channels inside sections). */
export const SpaceChannelRow: Component<SpaceChannelRowProps> = (props) => {

  const list = () => messages.byRoom[props.room.id] ?? [];
  const roomMeta = () => {
    const m = rooms.rooms.find((x) => x.id === props.room.id) ?? props.room;
    return { ...m, space_id: m.space_id ?? props.spaceId };
  };
  const uid = () => auth.user?.id ?? '';
  const isTextChannel = () => props.room.type === ROOM_TYPE_TEXT;
  const typingPeople = createMemo((): TypingPerson[] => {
    const me = uid();
    if (!me || !isTextChannel() || props.activeRoomId === props.room.id) return [];
    const members = spaceMembers.bySpaceId[props.spaceId] ?? [];
    return getTypingUserIds(props.room.id, me).map((id) => {
      const sender = getSenderDisplay(id, members, me);
      return { id, origin_id: sender.originId, name: sender.name, avatar: sender.avatar };
    });
  });
  /** Server-authoritative count (room_mention_counts) - real for every room, not just loaded ones. */
  const mentions = () => {
    if (!isTextChannel()) return 0;
    return readState.byRoom[props.room.id]?.mentionCount ?? 0;
  };
  const baseUnread = () => {
    if (!uid() || !isTextChannel()) return 0;
    if (windowFocused() && props.activeRoomId === props.room.id) return 0;
    return getUnreadCountForDisplay(props.room.id, roomMeta(), list(), uid());
  };
  const muted = () => isRoomMuted(props.room);
  const reorderOn = () => !!(props.reorderEnabled && props.reorderScopeKey && props.onReorderDrop);
  function handleReorderPointerDown(e: PointerEvent) {
    if (!reorderOn() || !props.reorderScopeKey || !props.onStartPointerReorder) return;
    // Don't hijack the row's own controls (invite / settings hover buttons).
    if ((e.target as HTMLElement).closest('button')) return;
    props.onStartPointerReorder(
      e,
      { kind: 'channel', scopeKey: props.reorderScopeKey, id: props.room.id },
      e.currentTarget as HTMLElement
    );
  }
  // Still the drop target: the pointer layer dispatches synthetic dragover/drop at the row under
  // the cursor, and these keep the existing per-scope indicator/commit wiring.
  function handleReorderDragOver(e: DragEvent) {
    if (!reorderOn()) return;
    e.preventDefault();
    props.onReorderDragOverTarget?.(e, props.room.id);
  }
  function handleReorderDrop(e: DragEvent) {
    if (!reorderOn() || !props.reorderScopeKey || !props.onReorderDrop) return;
    e.preventDefault();
    props.onReorderDrop(e, props.room.id);
  }
  const reorderSource = () => props.reorderDragSource?.() ?? false;
  const isVoice = () => props.room.type === ROOM_TYPE_VOICE;
  /** Restricted from @everyone - shows a lock so members with access know it isn't open. */
  const isPrivate = () =>
    isRoomPrivate(
      props.room,
      spaces.spaceRoomsBySpaceId[props.spaceId],
      spaces.spaces.find((sp) => sp.id === props.spaceId)?.everyone_role_id
    );
  /** Its page asks first, instead of the click joining the call or following the link. */
  const gated = () => roomGate(props.spaceId, props.room) !== null;
  const voiceCount = () => (isVoice() ? voiceStatesForRoom(props.room.id).length : 0);
  const canConnect = () => voicePermsFor(uid(), props.spaceId, props.room.id).connect;
  /** Clicking a voice room joins it (Discord's behaviour) as well as opening its view. */
  function handleVoiceClick() {
    if (!isVoice() || gated() || !instance.voiceEnabled || isConnectedTo(props.room.id) || !canConnect()) return;
    void joinVoiceRoom(props.room.id).catch((err) => console.warn('[voice] join from sidebar failed', err));
  }
  return (
    <>
    <A
      href={`/spaces/${props.spaceId}/rooms/${props.room.id}`}
      class={`group/room relative ${appCompactRow} ${
        reorderSource()
          ? 'bg-muted/60 text-muted-foreground ring-1 ring-inset ring-dashed ring-primary/35'
          : props.activeRoomId === props.room.id
            ? appCompactRowActive
            : appCompactRowIdle
      }`}
      onPointerEnter={(e) => {
        // Rooms with a message list of their own: hovering one loads it ahead of the click.
        if (e.pointerType === 'touch' || isVoice() || isLinkRoom(props.room) || isForumRoom(props.room) || gated()) return;
        const cancel = warmRoomOnHover(props.room.id);
        e.currentTarget.addEventListener('pointerleave', cancel, { once: true });
      }}
      onPointerDown={handleReorderPointerDown}
      onDragOver={handleReorderDragOver}
      onDrop={handleReorderDrop}
      onClick={(e) => {
        if (isLinkRoom(props.room) && !gated()) {
          // A link room goes where it points, not to a page of its own.
          e.preventDefault();
          openLinkRoom(props.room);
          return;
        }
        handleVoiceClick();
      }}
      onContextMenu={(e) => props.onContextMenu(e, props.room)}
    >
      <Show when={baseUnread() > 0 && mentions() === 0 && !muted()}>
        <span
          class="app-unread-dot pointer-events-none absolute -left-3 top-1/2 h-2 w-1 -translate-y-1/2 rounded-r-full bg-foreground"
          aria-hidden="true"
        />
      </Show>
      {roomTypeIcon(props.room, { private: isPrivate() })}
      <span
        class={`truncate min-w-0 flex-1 ${
          (baseUnread() > 0 || mentions() > 0) && !muted() ? 'font-semibold text-foreground' : ''
        }`}
      >
        {props.room.name || t('space.unnamed')}
      </span>
      <Show when={props.room.age_restricted}>
        <AgeTag />
      </Show>
      <Show when={props.room.spoiler}>
        <SpoilerMark />
      </Show>
      {/* Hover actions (invite + settings). Shown only when the parent passes the handler, i.e.
          the viewer has the permission. The name is flex-1, so these shrink it on hover rather
          than shoving the unread/mention indicators. Inside the <A>, so each stops navigation. */}
      <Show when={props.onInvite || props.onEditRoom}>
        <span
          class={`shrink-0 items-center gap-0.5 ps-1 ${
            props.activeRoomId === props.room.id ? 'flex' : 'hidden group-hover/room:flex'
          }`}
        >
          <Show when={props.onInvite}>
            <button
              type="button"
              class="flex size-5 items-center justify-center rounded text-muted-foreground transition-colors hover:text-foreground"
              aria-label={t('space.inviteMembers')}
              data-tooltip={t('space.inviteMembers')}
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                props.onInvite!(props.room);
              }}
            >
              <Icon class="fa-solid fa-user-plus text-[11px]" aria-hidden="true" />
            </button>
          </Show>
          <Show when={props.onEditRoom}>
            <button
              type="button"
              class="flex size-5 items-center justify-center rounded text-muted-foreground transition-colors hover:text-foreground"
              aria-label={t('space.roomSettings')}
              data-tooltip={t('space.roomSettings')}
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                props.onEditRoom!(props.room);
              }}
            >
              <Icon class="fa-solid fa-gear text-[11px]" aria-hidden="true" />
            </button>
          </Show>
        </span>
      </Show>
      <Show when={muted()}>
        <Icon class="fa-solid fa-bell-slash shrink-0 text-[10px] text-muted-foreground/70" aria-hidden="true" />
      </Show>
      <Show when={isVoice() && (voiceCount() > 0 || (props.room.user_limit ?? 0) > 0)}>
        <span class="shrink-0 text-[10px] tabular-nums text-muted-foreground/80">
          <Icon class="fa-solid fa-user me-0.5 text-[9px]" aria-hidden="true" />
          {voiceCount()}
          <Show when={(props.room.user_limit ?? 0) > 0}>/{props.room.user_limit}</Show>
        </span>
      </Show>
      <Show when={mentions() > 0 && !muted()}>
        <span class="app-badge shrink-0 min-w-[16px] h-[16px] flex items-center justify-center rounded-full bg-primary text-primary-foreground text-[10px] font-semibold px-1.5">
          {mentions() > 99 ? '99+' : mentions()}
        </span>
      </Show>
      <Show when={typingPeople().length > 0}>
        <span class="flex shrink-0 items-center gap-1.5">
          <TypingFaces people={typingPeople()} />
          <TypingDots />
        </span>
      </Show>
    </A>
    <Show when={isVoice()}>
      <VoiceChannelUsers roomId={props.room.id} spaceId={props.spaceId} />
    </Show>
    </>
  );
};

