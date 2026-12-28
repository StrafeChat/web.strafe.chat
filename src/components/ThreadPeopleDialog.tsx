import type { Component } from 'solid-js';
import { For, Show, createEffect, createMemo, createResource, createSignal, onCleanup, onMount } from 'solid-js';
import { addThreadMember, listThreadMembers, removeThreadMember, type ThreadMember } from '../api/threads';
import type { SpaceMember } from '../api/spaces';
import { auth } from '../stores/auth';
import { formatHandle } from '../stores/instance';
import { ensureSpaceRoles, spaceRoles, spaces } from '../stores/spaces';
import { ensureSpaceMembers, spaceMembers } from '../stores/spaceMembers';
import { closeThreadPeople, threadPeopleRequest, type ThreadPeopleRequest } from '../stores/threadPeopleDialog';
import { stargateEventInnerRecord } from '../stores/spaceSync';
import { onStargateEvent } from '../services/stargate/client';
import { translateCaughtApiError } from '../lib/formatApiError';
import { canViewSpaceChannel } from '../lib/spacePermissions';
import { resolveProfile } from '../lib/spaceProfile';
import { canAddToThread, canRemoveFromThread, managesThread } from '../lib/threadPeople';
import { Button } from './ui/Button';
import { EmptyState } from './ui/EmptyState';
import { FieldError } from './ui/Input';
import { Icon } from './ui/Icon';
import { ResponsiveDialog } from './ui/ResponsiveDialog';
import { SearchInput } from './ui/SearchInput';
import { Tabs } from './ui/Tabs';
import { BotTag } from './BotTag';
import { MessageAvatar } from './messageList/MessageAvatar';
import { appDialogActions } from '../theme/appChrome';
import { t } from '../i18n';

/** Rows drawn at once: past this, searching is quicker than scrolling. */
const SHOWN = 50;

type Tab = 'add' | 'in';
type Person = Partial<SpaceMember> & { id: string };

/** @name, with the instance for someone from another one. */
const handleLabel = (p: Person) => `@${formatHandle(p)}`;

/** Who is in a thread, and adding to them. Keyed, so every thread starts afresh. */
export const ThreadPeopleDialog: Component = () => (
  <Show when={threadPeopleRequest()} keyed>
    {(req) => <Body req={req} />}
  </Show>
);

const Body: Component<{ req: ThreadPeopleRequest }> = (props) => {
  const { spaceId, threadId } = props.req;
  const me = () => auth.user?.id;
  const allRooms = () => spaces.spaceRoomsBySpaceId[spaceId] ?? [];
  const room = createMemo(() => allRooms().find((r) => r.id === threadId));
  const parent = createMemo(() => allRooms().find((r) => r.id === room()?.parent_id));
  const space = createMemo(() => spaces.spaces.find((s) => s.id === spaceId));
  const everyone = () => spaceMembers.bySpaceId[spaceId] ?? [];
  const byId = createMemo(() => new Map(everyone().map((m) => [m.id, m])));

  onMount(() => {
    void ensureSpaceMembers(spaceId).catch(() => undefined);
    void ensureSpaceRoles(spaceId).catch(() => undefined);
  });
  // Removed from it, or the thread is gone: there is nothing left to show.
  createEffect(() => {
    if (!room()) closeThreadPeople();
  });

  const manages = createMemo(() => managesThread(spaceId, room()));
  const canAdd = () => canAddToThread(room()?.thread, manages());
  const canRemove = () => canRemoveFromThread(room()?.thread, manages());

  const [members, { mutate, refetch }] = createResource<ThreadMember[]>(() => listThreadMembers(threadId));
  const inThread = createMemo(() => new Set((members.error ? [] : members() ?? []).map((m) => m.user_id)));
  // Who was in it when the list arrived. They are left out of the people to add; someone added
  // since keeps their row, or the next one would slide under the pointer.
  let before: Set<string> | undefined;
  const ready = () => !members.loading && !members.error && members() !== undefined;
  createEffect(() => {
    if (ready() && !before) before = new Set(inThread());
  });

  onCleanup(
    onStargateEvent((evt) => {
      if (evt.t !== 'THREAD_MEMBERS_UPDATE') return;
      const d = stargateEventInnerRecord(evt);
      if (!d || String(d.room_id ?? '') !== threadId) return;
      const added = Array.isArray(d.added_members) ? (d.added_members as { user_id?: unknown; joined_at?: unknown }[]) : [];
      const gone = Array.isArray(d.removed_member_ids) ? d.removed_member_ids.map(String) : [];
      mutate((list) => {
        if (!list) return list;
        const have = new Set(list.map((m) => m.user_id));
        const fresh = added.map((a) => ({ user_id: String(a.user_id ?? ''), joined_at: String(a.joined_at ?? '') })).filter((a) => a.user_id && !have.has(a.user_id));
        return [...list.filter((m) => !gone.includes(m.user_id)), ...fresh];
      });
    })
  );

  const [tab, setTab] = createSignal<Tab>('add');
  const shownTab = (): Tab => (canAdd() ? tab() : 'in');
  const [query, setQuery] = createSignal('');
  const [busy, setBusy] = createSignal<string | null>(null);
  const [error, setError] = createSignal('');

  const nameOf = (p: Person) => resolveProfile(p, p).name;
  const matching = (list: Person[]): Person[] => {
    const q = query().trim().replace(/^@/, '').toLowerCase();
    const names = new Map(list.map((p) => [p.id, nameOf(p)]));
    return list
      .filter((p) => !q || [names.get(p.id), p.display_name, handleLabel(p)].some((s) => s?.toLowerCase().includes(q)))
      .sort((a, b) => (names.get(a.id) ?? '').localeCompare(names.get(b.id) ?? '', undefined, { sensitivity: 'base' }));
  };

  /** Members of the space who can view the room the thread is in: the server adds nobody else. */
  const addable = createMemo(() => {
    const sp = space();
    const channel = parent();
    if (!ready() || !sp || !channel) return [];
    const roles = spaceRoles(spaceId);
    const inside = inThread();
    return everyone().filter(
      (m) =>
        !(inside.has(m.id) && (before?.has(m.id) ?? true)) &&
        m.id !== me() &&
        canViewSpaceChannel({
          room: channel,
          allRooms: allRooms(),
          memberUserId: m.id,
          ownerId: sp.owner_id,
          everyoneRoleId: sp.everyone_role_id,
          memberRoleIds: m.roles,
          roles,
        })
    );
  });
  const present = createMemo((): Person[] =>
    (ready() ? members() ?? [] : []).map((m) => byId().get(m.user_id) ?? { ...m.user, id: m.user_id })
  );
  const rows = createMemo(() => matching(shownTab() === 'add' ? addable() : present()));

  async function change(userId: string, act: (thread: string, user: string) => Promise<void>, failed: string) {
    if (busy()) return;
    setError('');
    setBusy(userId);
    try {
      await act(threadId, userId);
      // The gateway says so too; this shows it at once.
      mutate((list) => {
        const rest = (list ?? []).filter((m) => m.user_id !== userId);
        return act === addThreadMember ? [...rest, { user_id: userId, joined_at: new Date().toISOString() }] : rest;
      });
    } catch (err) {
      setError(translateCaughtApiError(err, t).join(' ') || failed);
    } finally {
      setBusy(null);
    }
  }

  function empty() {
    if (query().trim()) return t('threads.people.noMatch');
    return shownTab() === 'add' ? t('threads.people.everyoneIn') : t('threads.people.nobody');
  }

  return (
    <ResponsiveDialog
      size="sm"
      onClose={closeThreadPeople}
      title={t('threads.people.title')}
      description={room()?.thread?.private ? t('threads.people.privateBody') : t('threads.people.publicBody')}
    >
      <div class="flex min-h-0 flex-1 flex-col gap-3" data-thread-people>
        <Show when={canAdd()}>
          <Tabs<Tab>
            value={shownTab()}
            onChange={(next) => {
              setTab(next);
              setQuery('');
              setError('');
            }}
            class="self-start"
            size="sm"
            aria-label={t('threads.people.title')}
            items={[
              { id: 'add', label: t('threads.people.add') },
              { id: 'in', label: t('threads.people.inThread', { total: inThread().size }) },
            ]}
          />
        </Show>
        <SearchInput value={query()} onValueChange={setQuery} placeholder={t('threads.people.search')} aria-label={t('threads.people.search')} />
        <Show
          when={!members.error}
          fallback={
            <EmptyState
              icon="fa-solid fa-triangle-exclamation"
              body={t('threads.people.loadFailed')}
              action={
                <Button size="sm" variant="outline" onClick={() => void refetch()}>
                  {t('common.retry')}
                </Button>
              }
            />
          }
        >
          <Show when={ready()} fallback={<p class="py-8 text-center text-sm text-muted-foreground">{t('common.loading')}</p>}>
            <Show when={rows().length > 0} fallback={<EmptyState icon="fa-solid fa-user-group" body={empty()} />}>
              <ul class="max-h-72 min-h-0 space-y-0.5 overflow-y-auto rounded-xl border border-border p-1.5">
                <For each={rows().slice(0, SHOWN)}>
                  {(p) => {
                    const profile = () => resolveProfile(p, p);
                    return (
                      <li class="flex items-center justify-between gap-3 rounded-lg px-2 py-1.5 transition-colors hover:bg-accent/50">
                        <div class="flex min-w-0 items-center gap-3">
                          <MessageAvatar name={profile().name} avatar={profile().avatar} user={p} class="size-8 text-[13px]" />
                          <div class="min-w-0">
                            <p class="flex min-w-0 items-center text-sm text-foreground">
                              <span class="truncate">{profile().name}</span>
                              <BotTag bot={p.bot} size="xs" />
                            </p>
                            <p class="truncate text-xs text-muted-foreground">
                              {/* Its own direction: in Arabic the @ would end up at the other end. */}
                              <bdi dir="ltr">{handleLabel(p)}</bdi>
                              <Show when={shownTab() === 'in' && p.id === room()?.thread?.owner_id}> · {t('threads.people.starter')}</Show>
                            </p>
                          </div>
                        </div>
                        <Show
                          when={shownTab() === 'add'}
                          fallback={
                            <Show when={canRemove() && p.id !== me()}>
                              <Button
                                size="sm"
                                variant="ghost"
                                class="shrink-0"
                                aria-label={t('threads.people.removeName', { name: profile().name })}
                                disabled={busy() !== null}
                                loading={busy() === p.id}
                                onClick={() => void change(p.id, removeThreadMember, t('threads.people.removeFailed'))}
                              >
                                {t('common.remove')}
                              </Button>
                            </Show>
                          }
                        >
                          <Show
                            when={!inThread().has(p.id)}
                            fallback={
                              <span class="flex shrink-0 items-center gap-1.5 px-2 text-xs text-muted-foreground" role="status">
                                <Icon class="fa-solid fa-check text-[11px] text-primary" aria-hidden="true" />
                                {t('threads.people.added')}
                              </span>
                            }
                          >
                            <Button
                              size="sm"
                              variant="outline"
                              class="shrink-0"
                              aria-label={t('threads.people.addName', { name: profile().name })}
                              disabled={busy() !== null}
                              loading={busy() === p.id}
                              onClick={() => void change(p.id, addThreadMember, t('threads.people.addFailed'))}
                            >
                              {t('common.add')}
                            </Button>
                          </Show>
                        </Show>
                      </li>
                    );
                  }}
                </For>
              </ul>
              <Show when={rows().length > SHOWN}>
                <p class="text-xs text-muted-foreground">{t('threads.people.more', { shown: SHOWN })}</p>
              </Show>
            </Show>
          </Show>
        </Show>
        <FieldError message={error() || undefined} />
        <div class={`${appDialogActions} shrink-0`}>
          <Button type="button" variant="outline" onClick={closeThreadPeople}>
            {t('common.done')}
          </Button>
        </div>
      </div>
    </ResponsiveDialog>
  );
};
