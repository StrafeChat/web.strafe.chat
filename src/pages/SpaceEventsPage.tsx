import type { Component } from 'solid-js';
import { createEffect, createMemo, createSignal, For, on, Show } from 'solid-js';
import { useNavigate, useParams } from '@solidjs/router';
import { EventCard } from '../components/events/EventCard';
import { EventDialog } from '../components/events/EventDialog';
import { MobileRailsOpenButton } from '../components/layout/MobileRailsOpenButton';
import { Button } from '../components/ui/Button';
import { EmptyState } from '../components/ui/EmptyState';
import { Icon } from '../components/ui/Icon';
import { Tabs } from '../components/ui/Tabs';
import { t } from '../i18n';
import { memberCanManageEvents } from '../lib/spacePermissions';
import { auth } from '../stores/auth';
import { events, loadSpaceEvents, pastEvents, upcomingEvents } from '../stores/events';
import { spaceMembers } from '../stores/spaceMembers';
import { spaceRoles, spaces } from '../stores/spaces';
import { appPageHeader, appPageTitle } from '../theme/appChrome';

/** A space's events: what is coming up, and what ended in the last two weeks. */
const SpaceEventsPage: Component = () => {
  const params = useParams<{ spaceId: string }>();
  const navigate = useNavigate();
  const [tab, setTab] = createSignal<'upcoming' | 'past'>('upcoming');
  const [creating, setCreating] = createSignal(false);
  const space = () => spaces.spaces.find((s) => s.id === params.spaceId);
  const canManage = createMemo(() =>
    memberCanManageEvents(
      space(),
      spaceRoles(params.spaceId),
      spaceMembers.bySpaceId[params.spaceId]?.find((m) => m.id === auth.user?.id),
      auth.user?.id
    )
  );
  const list = createMemo(() => (tab() === 'upcoming' ? upcomingEvents(params.spaceId) : pastEvents(params.spaceId)));
  // The sidebar reads the list too, once: this is for coming back to the page.
  createEffect(on(() => params.spaceId, () => void loadSpaceEvents(params.spaceId)));
  createEffect(() => {
    if (auth.hydrated && !space()) navigate('/', { replace: true });
  });
  const state = () => events.lists[params.spaceId];

  return (
    <div class="flex min-h-0 min-w-0 flex-1 flex-col">
      <div class={`${appPageHeader} gap-3`}>
        <MobileRailsOpenButton />
        <Icon class="fa-solid fa-calendar-days text-muted-foreground" aria-hidden="true" />
        <h1 class={`${appPageTitle} min-w-0 flex-1 truncate`}>{t('events.title')}</h1>
        <Show when={canManage()}>
          <Button size="sm" onClick={() => setCreating(true)}>
            <Icon class="fa-solid fa-plus text-xs" aria-hidden="true" />
            {t('events.create')}
          </Button>
        </Show>
      </div>
      <div class="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <div class="mx-auto w-full max-w-3xl space-y-3 p-4">
          <Tabs
            value={tab()}
            onChange={setTab}
            aria-label={t('events.title')}
            items={[
              { id: 'upcoming', label: t('events.upcoming') },
              { id: 'past', label: t('events.past') },
            ]}
          />
          <Show
            when={state() === 'loaded'}
            fallback={
              <Show when={state() === 'failed'} fallback={<p class="text-sm text-muted-foreground">{t('common.loading')}</p>}>
                <EmptyState
                  icon="fa-solid fa-calendar-days"
                  body={t('events.loadFailed')}
                  action={<Button onClick={() => void loadSpaceEvents(params.spaceId)}>{t('common.retry')}</Button>}
                />
              </Show>
            }
          >
            <Show
              when={list().length > 0}
              fallback={
                <EmptyState
                  size="page"
                  icon="fa-solid fa-calendar-days"
                  title={t(tab() === 'upcoming' ? 'events.emptyTitle' : 'events.emptyPast')}
                  body={tab() === 'upcoming' ? t(canManage() ? 'events.emptyManager' : 'events.emptyBody') : undefined}
                />
              }
            >
              <ul class="space-y-3">
                <For each={list()}>
                  {(e) => (
                    <li>
                      <EventCard event={e} canManage={canManage()} />
                    </li>
                  )}
                </For>
              </ul>
            </Show>
          </Show>
        </div>
      </div>
      <Show when={creating()}>
        <EventDialog
          spaceId={params.spaceId}
          onClose={() => {
            setCreating(false);
            setTab('upcoming');
          }}
        />
      </Show>
    </div>
  );
};

export default SpaceEventsPage;
