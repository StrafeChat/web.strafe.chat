import type { Component } from 'solid-js';
import { createEffect, createSignal, For, on, Show } from 'solid-js';
import { listEventPeople, type RsvpStatus, type SpaceEvent } from '../../api/events';
import type { UserSummary } from '../../api/spaces';
import { t } from '../../i18n';
import { translateCaughtApiError } from '../../lib/formatApiError';
import { spaceMembers } from '../../stores/spaceMembers';
import { Button } from '../ui/Button';
import { ResponsiveDialog } from '../ui/ResponsiveDialog';
import { Tabs } from '../ui/Tabs';
import { UserCell } from '../ui/UserCell';

/** Who gave which answer to an event. */
export const EventPeopleDialog: Component<{ event: SpaceEvent; status: RsvpStatus; canManage?: boolean; onClose: () => void }> = (props) => {
  // eslint-disable-next-line solid/reactivity -- the tab it opens on
  const [status, setStatus] = createSignal(props.status);
  const [people, setPeople] = createSignal<UserSummary[]>([]);
  const [next, setNext] = createSignal<string | null>(null);
  const [loading, setLoading] = createSignal(true);
  const [error, setError] = createSignal('');
  const nameOf = (u: UserSummary) => {
    const m = spaceMembers.bySpaceId[props.event.space_id]?.find((it) => it.id === u.id);
    return m?.nick || u.display_name || u.username;
  };

  async function load(tab: RsvpStatus, after: string | null) {
    setLoading(true);
    setError('');
    try {
      const page = await listEventPeople(props.event.space_id, props.event.id, tab, after);
      if (tab !== status()) return;
      setPeople((had) => (after ? [...had, ...page.people] : page.people));
      setNext(page.next);
    } catch (err) {
      if (tab === status()) setError(translateCaughtApiError(err, t).join(' '));
    } finally {
      if (tab === status()) setLoading(false);
    }
  }
  createEffect(
    on(status, (tab) => {
      setPeople([]);
      setNext(null);
      void load(tab, null);
    })
  );

  return (
    <ResponsiveDialog onClose={props.onClose} title={t('events.people')} description={props.event.title} closeButton>
      <Tabs
        value={status()}
        onChange={setStatus}
        class="mb-3 self-start"
        aria-label={t('events.people')}
        items={[
          { id: 'going', label: t('events.going') },
          { id: 'interested', label: t('events.interested') },
          ...(props.canManage ? [{ id: 'declined' as const, label: t('events.declined') }] : []),
        ]}
      />
      <ul class="space-y-2" aria-busy={loading()}>
        <For each={people()}>
          {(u) => (
            <li>
              <UserCell size="sm" name={nameOf(u)} username={u.username} avatar={u.avatar} user={u} bot={u.bot} />
            </li>
          )}
        </For>
      </ul>
      <Show when={error()}>
        <p role="alert" class="text-sm text-destructive">{error()}</p>
      </Show>
      <Show when={loading()}>
        <p class="py-2 text-sm text-muted-foreground">{t('common.loading')}</p>
      </Show>
      <Show when={!loading() && !error() && people().length === 0}>
        <p class="py-2 text-sm text-muted-foreground">{t('events.nobody')}</p>
      </Show>
      <Show when={!loading() && next()}>
        {(after) => (
          <Button size="sm" variant="ghost" class="mt-2" onClick={() => void load(status(), after())}>
            {t('events.morePeople')}
          </Button>
        )}
      </Show>
    </ResponsiveDialog>
  );
};
