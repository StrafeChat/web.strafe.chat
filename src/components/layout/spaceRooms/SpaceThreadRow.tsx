import { windowFocused } from '../../../lib/media/windowFocus';
import { Icon } from '../../ui/Icon';
import type { Component } from 'solid-js';
import { Show } from 'solid-js';
import { A } from '@solidjs/router';
import type { SpaceRoom } from '../../../api/spaces';
import { auth } from '../../../stores/auth';
import { messages } from '../../../stores/messages';
import { getUnreadCountForDisplay, readState } from '../../../stores/readState';
import { isRoomMuted } from '../../../lib/roomNotify';
import { appCompactRow, appCompactRowActive, appCompactRowIdle } from '../../../theme/appChrome';

/**
 * A thread nested under its channel in the sidebar, the way Discord lists the active threads
 * you are in: indented under a curve from its room, the same unread and mention
 * treatment as a channel row.
 */
export const SpaceThreadRow: Component<{
  room: SpaceRoom;
  spaceId: string;
  activeRoomId: string | undefined;
  onContextMenu: (e: MouseEvent, room: SpaceRoom) => void;
}> = (props) => {
  const uid = () => auth.user?.id ?? '';
  const active = () => props.activeRoomId === props.room.id;
  const reading = () => windowFocused() && active();
  const mentions = () => readState.byRoom[props.room.id]?.mentionCount ?? 0;
  const unread = () => {
    if (!uid() || reading()) return 0;
    return getUnreadCountForDisplay(
      props.room.id,
      { ...props.room, space_id: props.room.space_id ?? props.spaceId },
      messages.byRoom[props.room.id] ?? [],
      uid()
    );
  };
  const muted = () => isRoomMuted(props.room);
  const highlight = () => !reading() && !muted() && (unread() > 0 || mentions() > 0);
  // A padded wrapper rather than a margin on the full-width row, so the thread ends where its
  // room does; the curve joins it to the room above, as Discord draws it.
  return (
    <div class="relative ps-6">
      <span
        class="pointer-events-none absolute start-3 -top-0.5 h-[calc(50%+0.125rem)] w-2.5 rounded-es-md border-b border-s border-muted-foreground/35"
        aria-hidden="true"
      />
      <A
        href={`/spaces/${props.spaceId}/rooms/${props.room.id}`}
        class={`relative ${appCompactRow} ${active() ? appCompactRowActive : appCompactRowIdle}`}
        onContextMenu={(e) => props.onContextMenu(e, props.room)}
        title={props.room.name}
      >
        <Show when={highlight()}>
          <span class="pointer-events-none absolute -left-7 top-1/2 h-2 w-1 -translate-y-1/2 rounded-r-full bg-foreground" aria-hidden="true" />
        </Show>
        <span class={`min-w-0 flex-1 truncate text-[13px] ${highlight() ? 'font-semibold text-foreground' : ''}`}>{props.room.name}</span>
        <Show when={props.room.thread?.locked}>
          <Icon class="fa-solid fa-lock shrink-0 text-[9px] text-muted-foreground/70" aria-hidden="true" />
        </Show>
        <Show when={muted()}>
          <Icon class="fa-solid fa-bell-slash shrink-0 text-[10px] text-muted-foreground/70" aria-hidden="true" />
        </Show>
        <Show when={mentions() > 0 && !reading()}>
          <span class="flex h-[16px] min-w-[16px] shrink-0 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-semibold text-primary-foreground">
            {mentions()}
          </span>
        </Show>
      </A>
    </div>
  );
};
