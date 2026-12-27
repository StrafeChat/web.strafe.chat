import { Icon } from '../../ui/Icon';
import type { JSX } from 'solid-js';
import { ROOM_TYPE_FORUM, ROOM_TYPE_LINK, type SpaceRoom } from '../../../api/spaces';
import { t } from '../../../i18n';

const ROOM_TYPE_VOICE = 4;

export const ChevronDownIcon = (props: { class?: string }) => (
  <Icon name="caret-down" class={props.class ?? 'size-4'} />
);

const HashIcon = () => (
  <Icon name="room" class="size-4 shrink-0 text-muted-foreground" />
);

/** A voice room's speaker; exported for the room header, which shows the same icon. */
export const SpeakerIcon = () => (
  <Icon name="voice" class="size-4 shrink-0 text-muted-foreground" />
);

/** A stage: a microphone where a voice room has its speaker. */
export const StageIcon = () => (
  <span class="flex size-4 shrink-0 items-center justify-center text-muted-foreground" title={t('voice.stage.badge')}>
    <Icon class="fa-solid fa-microphone-stage size-4" />
  </span>
);

/** An announcement room: a megaphone where a text room has its hash. */
const AnnouncementIcon = () => (
  <span class="flex size-4 shrink-0 items-center justify-center text-muted-foreground" title={t('announcements.roomBadge')}>
    <Icon name="announcement" class="size-4" />
  </span>
);

/** A forum room: speech bubbles where a text room has its hash. */
const ForumIcon = () => (
  <span class="flex size-4 shrink-0 items-center justify-center text-muted-foreground" title={t('forum.roomBadge')}>
    <Icon name="forum" class="size-4" />
  </span>
);

/** A link room: it opens somewhere else. */
const LinkIcon = () => (
  <span class="flex size-4 shrink-0 items-center justify-center text-muted-foreground" title={t('linkRoom.roomBadge')}>
    <Icon name="arrow-square-out" class="size-4" />
  </span>
);

/**
 * Hash, microphone (stage), megaphone (announcement room), speech bubbles (forum), an arrow (link room) or speaker by room type, with a small lock badge when the room is end-to-end encrypted
 * (brand-colored) or restricted from @everyone (muted). E2EE takes the color when both apply.
 */
export function roomTypeIcon(room: SpaceRoom, opts?: { private?: boolean }): JSX.Element {
  const base =
    room.stage === true ? (
      <StageIcon />
    ) : room.type === ROOM_TYPE_VOICE ? (
      <SpeakerIcon />
    ) : room.type === ROOM_TYPE_FORUM ? (
      <ForumIcon />
    ) : room.type === ROOM_TYPE_LINK ? (
      <LinkIcon />
    ) : room.announcement === true ? (
      <AnnouncementIcon />
    ) : (
      <HashIcon />
    );
  const e2ee = room.e2ee_enabled === true;
  const isPrivate = opts?.private === true;
  if (!e2ee && !isPrivate) return base;
  return (
    <span
      class="relative flex size-4 shrink-0 items-center justify-center"
      title={e2ee ? t('room.e2eeBadge') : t('room.privateBadge')}
    >
      {base}
      <span
        class={`absolute -bottom-0.5 -right-1 flex size-[11px] items-center justify-center rounded-full bg-card ring-1 ring-card ${
          e2ee ? 'text-primary' : 'text-muted-foreground'
        }`}
        aria-hidden="true"
      >
        <Icon class="fa-solid fa-lock text-[7px] leading-none" />
      </span>
    </span>
  );
}
