import type { Component } from 'solid-js';
import { createEffect, createResource, createSignal, For, on, onMount, Show } from 'solid-js';
import type { SavedMessage } from '../api/savedMessages';
import { MobileRailsOpenButton } from '../components/layout/MobileRailsOpenButton';
import { getMessageBodyText, getMessageSenderDisplay } from '../components/messageList';
import { MessageAvatar } from '../components/messageList/MessageAvatar';
import { MessageBody } from '../components/messageList/MessageBody';
import { Button } from '../components/ui/Button';
import { EmptyState } from '../components/ui/EmptyState';
import { Icon } from '../components/ui/Icon';
import { IconButton } from '../components/ui/IconButton';
import { openRoomLink } from '../lib/openRoomLink';
import { resolveRoomLink } from '../lib/roomLinks';
import { formatMessageTimestamp } from '../lib/utils/datetime';
import { auth } from '../stores/auth';
import { showContextMenu } from '../stores/contextMenu';
import { fetchSavedMessage, loadSavedMessages, peopleOf, reminderMenuItems, reminderNeedsAttention, savedList, savedMessages, saveMessage, unsaveMessage } from '../stores/savedMessages';
import { spaces } from '../stores/spaces';
import { appPageHeader, appPageTitle } from '../theme/appChrome';
import { formatDate, t } from '../i18n';

/** Each row fetches its own message, so only so many are drawn at a time. */
const PAGE = 25;

/** Messages the person saved for later, and their reminders. */
const SavedPage: Component = () => {
  const [shown, setShown] = createSignal(PAGE);
  onMount(() => {
    if (!savedMessages.loaded) void loadSavedMessages();
  });
  return (
    <div class="flex min-h-0 min-w-0 flex-1 flex-col">
      <div class={`${appPageHeader} gap-3`}>
        <MobileRailsOpenButton />
        <Icon class="fa-solid fa-bookmark text-muted-foreground" aria-hidden="true" />
        <h1 class={appPageTitle}>{t('nav.saved')}</h1>
      </div>
      <div class="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <div class="mx-auto w-full max-w-3xl space-y-2 p-4">
          <Show
            when={savedMessages.loaded}
            fallback={
              <Show when={savedMessages.failed} fallback={<p class="text-sm text-muted-foreground">{t('common.loading')}</p>}>
                <EmptyState
                  icon="fa-solid fa-bookmark"
                  body={t('saved.loadFailed')}
                  action={<Button onClick={() => void loadSavedMessages()}>{t('common.retry')}</Button>}
                />
              </Show>
            }
          >
            <Show when={savedList().length > 0} fallback={<EmptyState size="page" icon="fa-solid fa-bookmark" title={t('saved.emptyTitle')} body={t('saved.emptyBody')} />}>
              <p class="pb-1 text-xs text-muted-foreground">{t('saved.private')}</p>
              <ul class="space-y-2" data-saved-messages>
                <For each={savedList().slice(0, shown())}>{(it) => <SavedRow item={it} />}</For>
              </ul>
              <Show when={savedList().length > shown()}>
                <Button variant="secondary" onClick={() => setShown((n) => n + PAGE)}>
                  {t('saved.showMore')}
                </Button>
              </Show>
            </Show>
          </Show>
        </div>
      </div>
    </div>
  );
};

const SavedRow: Component<{ item: SavedMessage }> = (props) => {
  // Neither resource is read while errored: that would rethrow into the page.
  const [message, { refetch }] = createResource(() => fetchSavedMessage(props.item));
  const [place] = createResource(() => resolveRoomLink({ roomId: props.item.room_id, spaceId: null, messageId: null }));
  const msg = () => (message.state === 'ready' ? message() : null);
  const sender = () => {
    const m = msg();
    return m ? getMessageSenderDisplay(m, peopleOf(m), auth.user?.id) : null;
  };
  const where = () => {
    const p = place.state === 'ready' ? place() : null;
    if (!p) return '';
    if (p.notes) return t('nav.notes');
    const space = p.spaceId ? spaces.spaces.find((s) => s.id === p.spaceId)?.name : undefined;
    return space ? `#${p.name} · ${space}` : p.name;
  };
  const failed = () => props.item.reminder_failed;
  const due = () => reminderNeedsAttention(props.item);
  const reminderLabel = () => failed() ? 'saved.missed' : due() ? 'saved.wasDue' : 'saved.remindsAt';
  const files = () => msg()?.attachments?.length ?? 0;
  // One that could not be loaded while offline is tried again when it changes.
  createEffect(on(() => props.item.reminded_at, () => message.state === 'errored' && void refetch(), { defer: true }));

  const open = () => void openRoomLink({ roomId: props.item.room_id, spaceId: null, messageId: props.item.message_id });

  return (
    <li class={`rounded-xl border bg-card/50 p-3 ${failed() ? 'border-destructive/50' : due() ? 'border-primary/50' : 'border-border/80'}`}>
      <Show
        when={msg()}
        fallback={
          <p class="py-1 text-sm text-muted-foreground">
            {message.loading ? t('common.loading') : message.state === 'errored' ? t('saved.messageFailed') : t('saved.gone')}
          </p>
        }
      >
        {(m) => (
          <button
            type="button"
            class="flex w-full gap-2.5 rounded-lg text-start outline-none focus-visible:ring-2 focus-visible:ring-ring"
            aria-label={t('saved.open', { name: sender()?.name ?? '' })}
            onClick={open}
          >
            <MessageAvatar name={sender()!.name} avatar={sender()!.avatar} user={sender()!} class="size-9 shrink-0 text-[11px]" />
            <span class="block min-w-0 flex-1">
              <span class="flex flex-wrap items-baseline gap-x-2">
                <span class="truncate text-sm font-semibold text-foreground">{sender()!.name}</span>
                <span class="truncate text-xs text-muted-foreground">{where()}</span>
                <span class="text-xs text-muted-foreground">{formatMessageTimestamp(new Date(m().created_at))}</span>
              </span>
              {/* The row is one link: what is inside it is read, not used. */}
              <span class="pointer-events-none line-clamp-4 text-sm text-foreground/90" inert>
                <MessageBody text={getMessageBodyText(m())} participants={peopleOf(m())} />
              </span>
              <Show when={files() > 0}>
                <span class="flex items-center gap-1 text-xs text-muted-foreground">
                  <Icon class="fa-solid fa-paperclip" aria-hidden="true" />
                  {t('saved.files', { count: files() })}
                </span>
              </Show>
            </span>
          </button>
        )}
      </Show>
      <div class="mt-2 flex items-center justify-between gap-2">
        <span class={`flex min-w-0 items-center gap-1.5 text-xs ${failed() ? 'font-medium text-destructive' : due() ? 'font-medium text-primary' : 'text-muted-foreground'}`}>
          <Show when={props.item.remind_at}>
            {(at) => (
              <>
                <Icon class={`fa-solid ${failed() ? 'fa-circle-exclamation' : 'fa-bell'} shrink-0`} aria-hidden="true" />
                <span>{t(reminderLabel(), { time: formatDate(at(), { dateStyle: 'medium', timeStyle: 'short' }) })}</span>
              </>
            )}
          </Show>
        </span>
        <span class="flex shrink-0 items-center gap-1">
          <Show when={due()}>
            <Button size="sm" variant="secondary" onClick={() => void saveMessage(props.item.room_id, props.item.message_id, null)}>
              {t('saved.dismiss')}
            </Button>
          </Show>
          <IconButton
            size="sm"
            icon="fa-solid fa-bell"
            label={due() ? t('saved.remindAgain') : t('saved.remindMe')}
            onClick={(e) => showContextMenu(e, reminderMenuItems(props.item.room_id, props.item.message_id))}
          />
          <IconButton size="sm" icon="fa-solid fa-trash" label={t('saved.unsave')} onClick={() => void unsaveMessage(props.item.message_id)} />
        </span>
      </div>
    </li>
  );
};

export default SavedPage;
