import type { Component } from 'solid-js';
import { createResource, For, onMount, Show } from 'solid-js';
import type { ScheduledMessage } from '../api/scheduledMessages';
import { MobileRailsOpenButton } from '../components/layout/MobileRailsOpenButton';
import { MessageBody } from '../components/messageList/MessageBody';
import { Button } from '../components/ui/Button';
import { EmptyState } from '../components/ui/EmptyState';
import { Icon } from '../components/ui/Icon';
import { IconButton } from '../components/ui/IconButton';
import { openRoomLink } from '../lib/openRoomLink';
import { resolveRoomLink } from '../lib/roomLinks';
import { confirmDialog } from '../stores/confirmDialog';
import { peopleIn } from '../stores/savedMessages';
import {
  cancelScheduled,
  editScheduled,
  loadScheduledMessages,
  openScheduled,
  scheduledFailure,
  scheduledList,
  scheduledMessages,
  sendScheduledNow,
} from '../stores/scheduledMessages';
import { spaces } from '../stores/spaces';
import { appPageHeader, appPageTitle } from '../theme/appChrome';
import { formatDate, t } from '../i18n';

/** Messages the person wrote to be sent later. */
const ScheduledPage: Component = () => {
  onMount(() => {
    if (!scheduledMessages.loaded) void loadScheduledMessages();
  });
  return (
    <div class="flex min-h-0 min-w-0 flex-1 flex-col">
      <div class={`${appPageHeader} gap-3`}>
        <MobileRailsOpenButton />
        <Icon class="fa-solid fa-clock text-muted-foreground" aria-hidden="true" />
        <h1 class={appPageTitle}>{t('nav.scheduled')}</h1>
      </div>
      <div class="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <div class="mx-auto w-full max-w-3xl p-4">
          <Show
            when={scheduledMessages.loaded}
            fallback={
              <Show when={scheduledMessages.failed} fallback={<p class="text-sm text-muted-foreground">{t('common.loading')}</p>}>
                <EmptyState
                  icon="fa-solid fa-clock"
                  body={t('scheduled.loadFailed')}
                  action={<Button onClick={() => void loadScheduledMessages()}>{t('common.retry')}</Button>}
                />
              </Show>
            }
          >
            <Show
              when={scheduledList().length > 0}
              fallback={<EmptyState size="page" icon="fa-solid fa-clock" title={t('scheduled.emptyTitle')} body={t('scheduled.emptyBody')} />}
            >
              <ul class="space-y-2" data-scheduled-messages>
                <For each={scheduledList()}>{(it) => <ScheduledRow item={it} />}</For>
              </ul>
            </Show>
          </Show>
        </div>
      </div>
    </div>
  );
};

const ScheduledRow: Component<{ item: ScheduledMessage }> = (props) => {
  // Neither resource is read while errored: that would rethrow into the page.
  const [content] = createResource(
    () => props.item.content,
    () => openScheduled(props.item)
  );
  const [place] = createResource(() => resolveRoomLink({ roomId: props.item.room_id, spaceId: null, messageId: null }));
  const own = () => (content.state === 'ready' ? content() : null);
  const where = () => {
    const p = place.state === 'ready' ? place() : null;
    if (!p) return '';
    if (p.notes) return t('nav.notes');
    const space = p.spaceId ? spaces.spaces.find((s) => s.id === p.spaceId)?.name : undefined;
    return space ? `#${p.name} · ${space}` : p.name;
  };
  const time = () => formatDate(props.item.send_at, { dateStyle: 'medium', timeStyle: 'short' });
  const failed = () => props.item.status === 'failed';
  const status = () => {
    switch (props.item.status) {
      case 'failed':
        return t('scheduled.notSent', { time: time(), reason: scheduledFailure(props.item) });
      case 'sending':
        return t('scheduled.sending');
      case 'due':
        return scheduledMessages.stuck[props.item.id] ?? t('scheduled.due', { time: time() });
      default:
        return t('scheduled.sendsAt', { time: time() });
    }
  };
  const cancel = async () => {
    const ok = await confirmDialog({
      title: t('scheduled.cancelTitle'),
      body: t('scheduled.cancelBody'),
      confirmLabel: t('scheduled.cancel'),
      cancelLabel: t('scheduled.keep'),
      tone: 'danger',
      icon: 'fa-solid fa-trash',
    });
    if (ok) await cancelScheduled(props.item);
  };

  return (
    <li class={`rounded-xl border bg-card/50 p-3 ${failed() ? 'border-destructive/50' : 'border-border/80'}`}>
      <button
        type="button"
        class="flex max-w-full items-center gap-1.5 rounded text-xs font-medium text-muted-foreground outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring"
        onClick={() => void openRoomLink({ roomId: props.item.room_id, spaceId: null, messageId: null })}
      >
        <Show when={props.item.encrypted}>
          <Icon class="fa-solid fa-lock shrink-0 text-[10px]" aria-hidden="true" />
        </Show>
        <span class="truncate">{where() || t('scheduled.unknownRoom')}</span>
      </button>
      <Show
        when={own()}
        fallback={<p class="py-1 text-sm text-muted-foreground">{content.loading ? t('common.loading') : t('scheduled.noKey')}</p>}
      >
        {(c) => (
          <Show when={c().text}>
            <div class="pointer-events-none mt-1 line-clamp-6 text-sm text-foreground/90" inert>
              <MessageBody text={c().text} participants={peopleIn(props.item.room_id)} />
            </div>
          </Show>
        )}
      </Show>
      <Show when={props.item.attachments.length > 0}>
        <span class="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
          <Icon class="fa-solid fa-paperclip" aria-hidden="true" />
          {t('saved.files', { count: props.item.attachments.length })}
        </span>
      </Show>
      <div class="mt-2 flex flex-wrap items-center justify-between gap-2">
        <span class={`flex min-w-0 items-center gap-1.5 text-xs ${failed() ? 'font-medium text-destructive' : 'text-muted-foreground'}`}>
          <Icon class={`fa-solid ${failed() ? 'fa-circle-exclamation' : 'fa-clock'} shrink-0`} aria-hidden="true" />
          <span>
            {status()}
            <Show when={props.item.encrypted && props.item.status === 'scheduled'}> {t('scheduled.byDevice')}</Show>
          </span>
        </span>
        <Show when={props.item.status !== 'sending'}>
          <span class="ms-auto flex shrink-0 items-center gap-1">
            <Button size="sm" variant="secondary" onClick={() => void sendScheduledNow(props.item)}>
              {t('scheduled.sendNow')}
            </Button>
            <IconButton size="sm" icon="fa-solid fa-pencil" label={t('scheduled.edit')} onClick={() => void editScheduled(props.item)} />
            <IconButton size="sm" icon="fa-solid fa-trash" label={t('scheduled.cancel')} onClick={() => void cancel()} />
          </span>
        </Show>
      </div>
    </li>
  );
};

export default ScheduledPage;
