import { Icon } from '../ui/Icon';
import type { Accessor, Component } from 'solid-js';
import { Show, createEffect, createSignal, on } from 'solid-js';
import type { UnreadBannerInfo } from '../../stores/readState';
import { formatDate, t } from '../../i18n';

export interface UnreadBannerProps {
  info: UnreadBannerInfo | null;
  onMarkAsRead: () => void;
  /** Scroll to the oldest unread message (the banner's text is the button). */
  onJump?: (messageId: string) => void;
}

function formatSince(iso: string): string {
  return t('room.unread.since', {
    time: formatDate(iso, { hour: 'numeric', minute: '2-digit' }),
    date: formatDate(iso, { month: 'long', day: 'numeric', year: 'numeric' }),
  });
}

/**
 * Whether the message list has been scrolled to the bottom since this room was opened. The
 * unread banner goes for good once it has (Discord's behaviour) - scrolling back up does not
 * bring it back; the NEW divider in the list is separate and stays. Reset on every room change.
 */
export function createReachedBottom(roomId: Accessor<string | undefined>, isNearBottom: Accessor<boolean>): Accessor<boolean> {
  const [reached, setReached] = createSignal(false);
  // The list reports "near bottom" before it has landed in a new room; only a return to the
  // bottom after being away from it counts.
  let wasAway = false;
  createEffect(
    on(roomId, () => {
      wasAway = false;
      setReached(false);
    })
  );
  createEffect(() => {
    if (!isNearBottom()) wasAway = true;
    else if (wasAway) setReached(true);
  });
  return reached;
}

/**
 * The "N new messages since TIME" bar, overlaid on the top of the message list (Discord's
 * pattern) so it never moves the list or the panels beside it. Distinct from the NEW divider
 * in the list itself: it shows while the unread from before this visit is out of view, until
 * the list reaches the bottom or Mark As Read is pressed. Its text jumps to the first unread.
 */
export const UnreadBanner: Component<UnreadBannerProps> = (props) => (
  <Show when={props.info}>
    {(info) => (
      <div class="pointer-events-none absolute inset-x-0 top-0 z-10 px-3" data-unread-banner>
        <div class="app-unread-banner pointer-events-auto flex items-center gap-2 rounded-b-lg bg-primary px-3 py-1 text-[13px] font-medium text-primary-foreground shadow-md">
          <button
            type="button"
            class="min-w-0 flex-1 truncate text-start hover:underline"
            disabled={!props.onJump}
            onClick={() => props.onJump?.(info().firstId)}
          >
            {t('room.unread.count', {
              // Capped counts read as "50+", and "50+" is never singular.
              count: info().capped ? info().count + 1 : info().count,
              shown: `${info().count}${info().capped ? '+' : ''}`,
              since: formatSince(info().since),
            })}
          </button>
          <button
            type="button"
            class="flex shrink-0 items-center gap-1.5 rounded px-1.5 py-0.5 font-semibold hover:bg-primary-foreground/15"
            onClick={props.onMarkAsRead}
          >
            {t('room.unread.markAsRead')}
            <Icon class="fa-solid fa-check-double text-[11px]" aria-hidden="true" />
          </button>
        </div>
      </div>
    )}
  </Show>
);
