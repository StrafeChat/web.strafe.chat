import { Icon } from '../ui/Icon';
import type { Component, JSX } from 'solid-js';
import { Show, createSignal } from 'solid-js';
import { PresenceDot } from '../PresenceDot';
import { appHeaderIndicator, appPageHeader, appPageTitle } from '../../theme/appChrome';
import { MobileRailsOpenButton } from '../layout/MobileRailsOpenButton';
import { IconButton } from '../ui/IconButton';
import { Tooltip } from '../ui/Tooltip';
import { RoomNotifyMenu, roomNotifyItems } from './RoomNotifyMenu';
import { MessageSearchBox, type SearchPerson } from './MessageSearchBox';
import type { SearchChannel } from '../../lib/messageSearch';
import { t } from '../../i18n';
import { BotTag } from '../BotTag';
import { OfficialTag } from '../OfficialTag';
import { showContextMenu, showMenuAt, type ContextMenuItem } from '../../stores/contextMenu';
import { isMdViewport, openMobileRails } from '../../stores/mobileShellLayout';

export interface RoomHeaderProps {
  /** A 1:1 PM with a bot: the BOT tag follows the name. */
  bot?: boolean;
  /** A 1:1 PM with the instance's official account: the OFFICIAL tag follows the name. */
  system?: boolean;
  headerIcon: string;
  name: string;
  /** Space channel topic, shown after the name behind a divider on a wide window only -
   * the header's button row and search box take ~400px, so below `lg` there is no honest
   * room for it (Discord hides it on narrow windows too). Hover gives the full text. */
  topic?: string;
  pmOtherUserId: string | undefined;
  /** Show the end-to-end-encrypted badge next to the name. */
  e2ee?: boolean;
  /** A PM that is not end-to-end encrypted (with a bot): an unlocked badge says so. */
  plaintextPM?: boolean;
  /** More badges after the name (a space room's "Bridged: Discord"). */
  badges?: JSX.Element;
  isGroup: boolean;
  messageCompact: boolean;
  onToggleCompact: () => void;
  hasPinned: boolean;
  pinnedOpen: boolean;
  onTogglePinned: () => void;
  /** Search box state - the header owns the input, the results live in RoomSearchPanel. */
  searchQuery: string;
  onSearchQueryChange: (value: string) => void;
  onSearchSubmit: (raw: string) => void;
  /** People for `from:`/`mentions:`; a space passes its member rows (space profiles). */
  searchPeople?: SearchPerson[];
  /** Space channels, so the box can offer `in:`. Omitted for PMs. */
  searchChannels?: SearchChannel[];
  /** Show the members toggle. Defaults to isGroup (group PMs); space channels pass true. */
  showMembersToggle?: boolean;
  membersPanelOpen: boolean;
  onToggleMembers: () => void;
  onAddPeople: () => void;
  /** When true and isGroup, show settings (cog) in the header button row. */
  isCreator?: boolean;
  /** Opens group settings modal (name, E2EE). Shown as cog next to add people when isCreator. */
  onOpenSettings?: () => void;
  notifyMode: number;
  muted: boolean;
  onSetNotifyMode: (mode: number) => void;
  onMute: (durationMs: number | null) => void;
  onUnmute: () => void;
  /** PMs and group PMs: start (or join) a call from the header. Omitted when voice is
   * off on this instance or the room cannot hold a call. */
  onStartCall?: (video: boolean) => void;
  /** A call is already running in this room (buttons read "join"). */
  callActive?: boolean;
  /** Space text channels: the thread browser toggle. */
  threadsOpen?: boolean;
  onToggleThreads?: () => void;
  /** Threads: the channel the thread lives in (a crumb back to it) and the thread's own
   * actions (join/leave, archive, lock, rename, delete) behind an ellipsis button. */
  parentName?: string;
  onOpenParent?: () => void;
  threadActions?: ContextMenuItem[];
}

/**
 * The room header on a phone, laid out like the native app's: back, the room's name with its
 * topic under it, and only the actions people reach for mid-conversation (calls, threads,
 * members). Everything else - search, pins, notifications, group settings, thread actions -
 * is one tap away in the sheet that the name and the ellipsis both open. Search swaps the row
 * for a full-width field.
 */
const PhoneRoomHeader: Component<RoomHeaderProps> = (props) => {
  const [searching, setSearching] = createSignal(false);

  const back = () => {
    if (props.parentName && props.onOpenParent) props.onOpenParent();
    else openMobileRails();
  };

  const sheetItems = (): ContextMenuItem[] => [
    { label: t('room.searchMessages'), icon: 'fa-magnifying-glass', onClick: () => setSearching(true) },
    {
      label: props.hasPinned ? t('room.pinned') : t('room.noPinned'),
      icon: 'fa-thumbtack',
      onClick: () => props.onTogglePinned(),
    },
    {
      label: props.muted ? t('room.notify.muted') : t('room.notify.title'),
      icon: props.muted ? 'fa-bell-slash' : 'fa-bell',
      onClick: () => {},
      // A sheet's submenu is a snapshot, so a choice there closes it rather than waiting
      // for a check mark that would not move.
      submenu: roomNotifyItems(props).map((item) => ({ ...item, keepOpen: false })),
    },
    ...(props.isGroup
      ? [
          { label: t('room.addPeople'), icon: 'fa-user-plus', onClick: () => props.onAddPeople() },
          ...(props.isCreator && props.onOpenSettings
            ? [{ label: t('common.settings'), icon: 'fa-gear', onClick: () => props.onOpenSettings?.() }]
            : []),
        ]
      : []),
    ...(props.threadActions?.length
      ? [{ label: t('threads.actions'), icon: 'fa-ellipsis', onClick: () => {}, submenu: props.threadActions }]
      : []),
  ];

  const openSheet = (e: MouseEvent) =>
    showMenuAt(e.currentTarget as HTMLElement, sheetItems(), { sheet: { title: props.name } });

  return (
    <div class={`${appPageHeader} gap-1 !px-1.5`}>
      <Show
        when={!searching()}
        fallback={
          <>
            <IconButton
              size="lg"
              icon="fa-solid fa-arrow-left"
              label={t('common.back')}
              onClick={() => setSearching(false)}
            />
            <MessageSearchBox
              fill
              value={props.searchQuery}
              onValueChange={props.onSearchQueryChange}
              onSubmit={(raw) => {
                props.onSearchSubmit(raw);
                // The results take the screen; closing them comes back to the room header.
                if (raw.trim()) setSearching(false);
              }}
              people={props.searchPeople}
              channels={props.searchChannels}
            />
          </>
        }
      >
        <IconButton size="lg" icon="fa-solid fa-arrow-left" label={t('nav.showRails')} onClick={back} />
        <button
          type="button"
          class="flex min-w-0 flex-1 flex-col items-start justify-center rounded-lg px-1.5 py-0.5 text-start transition-colors active:bg-accent/60"
          aria-haspopup="menu"
          onClick={openSheet}
        >
          <span class="flex max-w-full items-center gap-1.5">
            <Icon class={`fa-solid ${props.headerIcon} shrink-0 text-sm text-muted-foreground`} aria-hidden="true" />
            <h1 class={`flex min-w-0 items-center ${appPageTitle}`}>
              <span class="truncate">{props.name}</span>
              <BotTag bot={props.bot} size="sm" />
              <OfficialTag system={props.system} size="sm" />
            </h1>
            <Show when={props.pmOtherUserId}>
              {(uid) => <PresenceDot userId={uid()} class="size-3 shrink-0" />}
            </Show>
            <Show when={props.e2ee}>
              <Icon class="fa-solid fa-lock shrink-0 text-[10px] text-primary" aria-label={t('room.e2eeBadge')} />
            </Show>
            <Show when={props.plaintextPM}>
              <Icon class="fa-solid fa-lock-open shrink-0 text-[10px] text-muted-foreground" aria-label={t('room.plainBadge')} />
            </Show>
            <Show when={props.muted}>
              <Icon class="fa-solid fa-bell-slash shrink-0 text-[10px] text-muted-foreground" aria-label={t('room.notify.muted')} />
            </Show>
            <Icon class="fa-solid fa-chevron-right shrink-0 text-[9px] text-muted-foreground" aria-hidden="true" />
          </span>
          <Show when={props.topic?.trim() || props.parentName}>
            <span class="max-w-full truncate text-xs leading-tight text-muted-foreground">
              {props.topic?.trim() || props.parentName}
            </span>
          </Show>
        </button>
        {props.badges}
        <Show when={props.onStartCall}>
          {(start) => (
            <>
              <IconButton
                size="lg"
                icon="fa-solid fa-phone"
                label={props.callActive ? t('voice.joinCall') : t('room.callVoice')}
                class={props.callActive ? 'text-status-online' : ''}
                onClick={() => start()(false)}
              />
              <IconButton
                size="lg"
                icon="fa-solid fa-video"
                label={props.callActive ? t('voice.joinWithVideo') : t('room.callVideo')}
                class={props.callActive ? 'text-status-online' : ''}
                onClick={() => start()(true)}
              />
            </>
          )}
        </Show>
        <Show when={props.onToggleThreads}>
          <IconButton
            size="lg"
            icon="fa-solid fa-comments"
            label={t('threads.title')}
            active={props.threadsOpen}
            data-panel-toggle
            onClick={() => props.onToggleThreads?.()}
          />
        </Show>
        <Show when={props.showMembersToggle ?? props.isGroup}>
          <IconButton
            size="lg"
            icon="fa-solid fa-user-group"
            label={props.membersPanelOpen ? t('room.hideMembers') : t('room.showMembers')}
            active={props.membersPanelOpen}
            onClick={props.onToggleMembers}
          />
        </Show>
        <IconButton size="lg" icon="fa-solid fa-ellipsis-vertical" label={t('room.moreActions')} onClick={openSheet} />
      </Show>
    </div>
  );
};

export const RoomHeader: Component<RoomHeaderProps> = (props) => (
  <Show when={isMdViewport()} fallback={<PhoneRoomHeader {...props} />}>
  <div class={`${appPageHeader} justify-between gap-3`}>
    {/* overflow-hidden: when the header is too narrow even for the badges (the name has
        already shrunk to nothing), they are clipped rather than painted over the buttons. */}
    <div class="flex min-w-0 flex-1 items-center gap-2 overflow-hidden">
      <MobileRailsOpenButton />
      <Show when={props.parentName}>
        {(parent) => (
          <button
            type="button"
            class="hidden shrink-0 items-center gap-1 text-sm text-muted-foreground hover:text-foreground sm:flex"
            onClick={() => props.onOpenParent?.()}
            title={parent()}
          >
            <Icon class="fa-solid fa-hashtag text-[11px]" aria-hidden="true" />
            <span class="max-w-[10rem] truncate">{parent()}</span>
            <Icon class="fa-solid fa-chevron-right text-[9px]" aria-hidden="true" />
          </button>
        )}
      </Show>
      <Icon class={`fa-solid ${props.headerIcon} shrink-0 text-muted-foreground`} aria-hidden="true" />
      <h1 class={`flex min-w-0 items-center ${appPageTitle}`}>
        <span class="truncate">{props.name}</span>
        <BotTag bot={props.bot} size="sm" />
        <OfficialTag system={props.system} size="sm" />
      </h1>
      <Show when={props.pmOtherUserId}>
        {(uid) => <PresenceDot userId={uid()} class="mt-0.5 size-3 shrink-0" />}
      </Show>
      <Show when={props.e2ee}>
        <Tooltip label={t('room.e2eeBadge')} inline side="top">
          <span
            class={`${appHeaderIndicator} cursor-default !px-1`}
            aria-label={t('room.e2eeBadge')}
          >
            <Icon class="fa-solid fa-lock text-[10px]" aria-hidden="true" />
          </span>
        </Tooltip>
      </Show>
      <Show when={props.plaintextPM}>
        <Tooltip label={t('room.plainBadge')} inline side="top">
          <span class={`${appHeaderIndicator} cursor-default !px-1`} aria-label={t('room.plainBadge')}>
            <Icon class="fa-solid fa-lock-open text-[10px]" aria-hidden="true" />
          </span>
        </Tooltip>
      </Show>
      {props.badges}
      <Show when={props.topic?.trim()}>
        {(topic) => (
          <>
            <span class="hidden h-5 w-px shrink-0 bg-border/80 lg:block" aria-hidden="true" />
            {/* The topic is the part that gives way when the header is tight: it shrinks
                and truncates while the name keeps its width. */}
            <p class="app-room-topic hidden min-w-0 flex-1 truncate text-sm text-muted-foreground lg:block" title={topic()}>
              {topic()}
            </p>
          </>
        )}
      </Show>
    </div>
    <div class="flex shrink-0 items-center gap-1">
      <Show when={props.onStartCall}>
        {(start) => (
          <>
            <IconButton
              icon="fa-solid fa-phone"
              label={props.callActive ? t('voice.joinCall') : t('room.callVoice')}
              tone={props.callActive ? 'default' : 'default'}
              class={props.callActive ? 'text-status-online hover:text-status-online' : ''}
              onClick={() => start()(false)}
            />
            <IconButton
              icon="fa-solid fa-video"
              label={props.callActive ? t('voice.joinWithVideo') : t('room.callVideo')}
              class={props.callActive ? 'text-status-online hover:text-status-online' : ''}
              onClick={() => start()(true)}
            />
          </>
        )}
      </Show>
      <RoomNotifyMenu
        notifyMode={props.notifyMode}
        muted={props.muted}
        onSetNotifyMode={props.onSetNotifyMode}
        onMute={props.onMute}
        onUnmute={props.onUnmute}
      />
      <Show when={props.onToggleThreads}>
        <IconButton
          icon="fa-solid fa-comments"
          label={t('threads.title')}
          active={props.threadsOpen}
          data-panel-toggle
          onClick={() => props.onToggleThreads?.()}
        />
      </Show>
      <Show when={props.threadActions?.length}>
        <IconButton
          icon="fa-solid fa-ellipsis"
          label={t('threads.actions')}
          onClick={(e) => showContextMenu(e, props.threadActions!)}
        />
      </Show>
      <IconButton
        icon="fa-solid fa-thumbtack"
        label={t('room.pinned')}
        title={props.hasPinned ? t('room.pinned') : t('room.noPinned')}
        active={props.pinnedOpen}
        data-panel-toggle
        tone={props.hasPinned ? 'default' : 'subtle'}
        onClick={props.onTogglePinned}
      />
      <Show when={props.showMembersToggle ?? props.isGroup}>
        <IconButton
          icon="fa-solid fa-user-group"
          label={props.membersPanelOpen ? t('room.hideMembers') : t('room.showMembers')}
          active={props.membersPanelOpen}
          onClick={props.onToggleMembers}
        />
      </Show>
      <Show when={props.isGroup}>
        <IconButton icon="fa-solid fa-user-plus" label={t('room.addPeople')} onClick={props.onAddPeople} />
        <Show when={props.isCreator && props.onOpenSettings}>
          <IconButton icon="fa-solid fa-gear" label={t('common.settings')} onClick={() => props.onOpenSettings?.()} />
        </Show>
      </Show>
      <MessageSearchBox
        value={props.searchQuery}
        onValueChange={props.onSearchQueryChange}
        onSubmit={props.onSearchSubmit}
        people={props.searchPeople}
        channels={props.searchChannels}
      />
    </div>
  </div>
  </Show>
);
