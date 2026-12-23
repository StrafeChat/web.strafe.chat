import type { Component } from 'solid-js';
import { Show } from 'solid-js';
import { A } from '@solidjs/router';
import { t } from '../../i18n';
import { scheduledList, scheduledMessages } from '../../stores/scheduledMessages';
import { Icon } from '../ui/Icon';

/** Above the composer: what is waiting to be sent in this room, or was not sent. */
export const ScheduledHint: Component<{ roomId?: string }> = (props) => {
  const here = () => scheduledList().filter((it) => it.room_id === props.roomId);
  const failed = () => here().filter((it) => it.status === 'failed').length;
  const saving = () => (scheduledMessages.saving[props.roomId ?? ''] ?? 0) > 0;
  return (
    <Show when={saving() || here().length > 0}>
      <p class="flex px-4 pt-1 max-md:px-3" data-scheduled-hint>
        <A
          href="/scheduled"
          class={`pointer-events-auto inline-flex min-w-0 items-center gap-1.5 rounded-full border border-border/70 bg-card/90 px-2.5 py-1 text-xs font-medium backdrop-blur-md hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring max-md:min-h-9 ${
            failed() > 0 ? 'text-destructive' : 'text-muted-foreground hover:text-foreground'
          }`}
        >
          <Icon class={`fa-solid ${failed() > 0 ? 'fa-circle-exclamation' : 'fa-clock'} shrink-0 text-[11px]`} aria-hidden="true" />
          <span class="truncate" role="status">
            {saving() ? t('scheduled.saving') : failed() > 0 ? t('scheduled.failedHere', { count: failed() }) : t('scheduled.waitingHere', { count: here().length })}
          </span>
        </A>
      </p>
    </Show>
  );
};
