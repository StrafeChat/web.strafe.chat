import type { Component } from 'solid-js';
import { createEffect, untrack } from 'solid-js';
import { IconButton } from '../ui/IconButton';
import { Tooltip } from '../ui/Tooltip';
import { t } from '../../i18n';
import { NotifyModeAll, NotifyModeDefault, NotifyModeMentions, NotifyModeNone } from '../../lib/roomNotify';
import { isMenuOpenFor, showMenuAt, updateMenuItems, type ContextMenuItem } from '../../stores/contextMenu';

export interface RoomNotifyMenuProps {
  notifyMode: number;
  muted: boolean;
  onSetNotifyMode: (mode: number) => void;
  onMute: (durationMs: number | null) => void;
  onUnmute: () => void;
}

const MODES = [NotifyModeDefault, NotifyModeAll, NotifyModeMentions, NotifyModeNone];

const DURATIONS: { key: string; ms: number | null }[] = [
  { key: '15m', ms: 15 * 60 * 1000 },
  { key: '1h', ms: 60 * 60 * 1000 },
  { key: '8h', ms: 8 * 60 * 60 * 1000 },
  { key: '24h', ms: 24 * 60 * 60 * 1000 },
  { key: 'forever', ms: null },
];

/** Bell icon in the room header: notify-mode override (default/all/mentions/none) and
 * mute, mirroring Discord's per-channel notification settings menu. It is the app's shared
 * menu opened as a dropdown, so it looks like every other menu. */
/** The menu's rows, for anywhere else that offers them (the phone header's sheet). */
export function roomNotifyItems(props: RoomNotifyMenuProps): ContextMenuItem[] {
    const modeSection = t('room.notify.title');
    const muteSection = t('room.notify.muteSection');
    const modes: ContextMenuItem[] = MODES.map((mode) => ({
      label: t(`room.notify.modes.${mode}`),
      section: modeSection,
      checked: props.notifyMode === mode,
      keepOpen: true,
      onClick: () => props.onSetNotifyMode(mode),
    }));
    const mute: ContextMenuItem[] = props.muted
      ? [{ label: t('room.notify.unmute'), icon: 'fa-bell', section: muteSection, onClick: () => props.onUnmute() }]
      : DURATIONS.map((d) => ({
          label: t(`room.notify.duration.${d.key}`),
          icon: 'fa-bell-slash',
          section: muteSection,
          onClick: () => props.onMute(d.ms),
        }));
    return [...modes, ...mute];
}

export const RoomNotifyMenu: Component<RoomNotifyMenuProps> = (props) => {
  let triggerEl: HTMLButtonElement | undefined;

  const items = (): ContextMenuItem[] => roomNotifyItems(props);

  // A choice made with the menu open moves its check without closing it.
  createEffect(() => {
    const next = items();
    // untrack: updating the menu must not make this effect depend on the menu's own state.
    untrack(() => {
      if (triggerEl) updateMenuItems(triggerEl, next);
    });
  });

  return (
    <div class="relative">
      <Tooltip label={props.muted ? t('room.notify.muted') : t('room.notify.title')} inline side="top">
        <IconButton
          ref={(el: HTMLButtonElement) => (triggerEl = el)}
          icon={props.muted ? 'fa-solid fa-bell-slash' : 'fa-solid fa-bell'}
          label={t('room.notify.title')}
          title=""
          active={isMenuOpenFor(triggerEl)}
          tone={props.muted ? 'subtle' : 'default'}
          onClick={(e: MouseEvent) => {
            e.stopPropagation();
            if (triggerEl) showMenuAt(triggerEl, items(), { align: 'end', label: t('room.notify.title') });
          }}
        />
      </Tooltip>
    </div>
  );
};
