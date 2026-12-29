import { Show, type Component } from 'solid-js';
import { t } from '../../i18n';
import { confirmDialog } from '../../stores/confirmDialog';
import { appHeaderIndicatorButton } from '../../theme/appChrome';
import { Icon } from '../ui/Icon';

/** In the header of a room that deletes its messages after some days. Clicking says what that means. */
export const RoomRetentionBadge: Component<{ days: number }> = (props) => (
  <Show when={props.days > 0}>
    <button
      type="button"
      class={appHeaderIndicatorButton}
      aria-haspopup="dialog"
      aria-label={t('retention.notice', { count: props.days })}
      data-tooltip={t('retention.notice', { count: props.days })}
      data-retention-badge={props.days}
      onClick={() =>
        void confirmDialog({
          title: t('retention.notice', { count: props.days }),
          body: t('retention.noticeBody'),
          icon: 'fa-solid fa-hourglass-half',
          acknowledgeOnly: true,
          confirmLabel: t('common.close'),
        })
      }
    >
      <Icon class="fa-solid fa-hourglass-half size-4 max-md:size-5" aria-hidden="true" />
      <span class="hidden whitespace-nowrap md:inline">{t('retention.days', { count: props.days })}</span>
    </button>
  </Show>
);
