import type { Component } from 'solid-js';
import { For, onMount, Show } from 'solid-js';
import { EventCard } from '../components/events/EventCard';
import { MobileRailsOpenButton } from '../components/layout/MobileRailsOpenButton';
import { Button } from '../components/ui/Button';
import { EmptyState } from '../components/ui/EmptyState';
import { Icon } from '../components/ui/Icon';
import { t } from '../i18n';
import { loadMyEvents, myEvents, myEventsState } from '../stores/events';
import { appPageHeader, appPageTitle } from '../theme/appChrome';

/** Every coming event the person is going to or interested in, in all their spaces. */
const MyEventsPage: Component = () => {
  onMount(() => void loadMyEvents());
  return (
    <div class="flex min-h-0 min-w-0 flex-1 flex-col">
      <div class={`${appPageHeader} gap-3`}>
        <MobileRailsOpenButton />
        <Icon class="fa-solid fa-calendar-days text-muted-foreground" aria-hidden="true" />
        <h1 class={appPageTitle}>{t('nav.events')}</h1>
      </div>
      <div class="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <div class="mx-auto w-full max-w-3xl p-4">
          <Show
            when={myEventsState() === 'loaded'}
            fallback={
              <Show when={myEventsState() === 'failed'} fallback={<p class="text-sm text-muted-foreground">{t('common.loading')}</p>}>
                <EmptyState
                  icon="fa-solid fa-calendar-days"
                  body={t('events.loadFailed')}
                  action={<Button onClick={() => void loadMyEvents()}>{t('common.retry')}</Button>}
                />
              </Show>
            }
          >
            <Show
              when={myEvents().length > 0}
              fallback={<EmptyState size="page" icon="fa-solid fa-calendar-days" title={t('events.mineEmptyTitle')} body={t('events.mineEmptyBody')} />}
            >
              <ul class="space-y-3">
                <For each={myEvents()}>
                  {(e) => (
                    <li>
                      <EventCard event={e} showSpace />
                    </li>
                  )}
                </For>
              </ul>
            </Show>
          </Show>
        </div>
      </div>
    </div>
  );
};

export default MyEventsPage;
