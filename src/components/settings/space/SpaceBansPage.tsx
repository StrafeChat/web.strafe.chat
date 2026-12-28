import type { Component } from 'solid-js';
import { createEffect, createMemo, createSignal, For, onMount, Show } from 'solid-js';
import { listSpaceBans, unbanSpaceMember, type SpaceBan } from '../../../api/spaces';
import { denyBanAppeal } from '../../../api/banAppeals';
import { pending } from '../../../lib/deadline';
import { confirmDialog } from '../../../stores/confirmDialog';
import { loadModNoteCounts } from '../../../stores/modNotes';
import { ModNotesButton } from '../../ModNotesDialog';
import { Button } from '../../ui/Button';
import { SearchInput } from '../../ui/SearchInput';
import { UserCell } from '../../ui/UserCell';
import { EmptyState } from '../../ui/EmptyState';
import { appTable, appTableCell, appTableFrame, appTableHeadCell, appTableRow } from '../../../theme/appChrome';
import { formatDate, t } from '../../../i18n';

interface Props {
  spaceId: string;
  canBan: boolean;
  onError: (msg: string) => void;
  /** Told how many appeals are waiting, whenever that changes. */
  onOpenAppeals?: (n: number) => void;
}

/** Space settings → Bans: who is banned, why, by whom, with a revoke action, and the
 * appeals waiting for an answer above the list. */
export const SpaceBansPage: Component<Props> = (props) => {
  const [listed, setBans] = createSignal<SpaceBan[]>([]);
  /** Without those that have ended since. */
  const bans = createMemo(() => listed().filter((b) => !b.expires_at || pending(b.expires_at)));
  const [loading, setLoading] = createSignal(true);
  const [query, setQuery] = createSignal('');
  const [busyId, setBusyId] = createSignal('');

  async function refresh() {
    setLoading(true);
    props.onError('');
    try {
      const list = await listSpaceBans(props.spaceId);
      setBans([...list].sort((a, b) => b.created_at.localeCompare(a.created_at)));
    } catch (e) {
      props.onError(e instanceof Error ? e.message : t('spaceSettings.bans.loadFailed'));
    } finally {
      setLoading(false);
    }
  }
  onMount(() => {
    void refresh();
    loadModNoteCounts(props.spaceId);
  });

  const appeals = createMemo(() =>
    bans()
      .filter((b) => b.appeal?.status === 'open')
      .sort((a, b) => a.appeal!.created_at.localeCompare(b.appeal!.created_at)),
  );
  createEffect(() => {
    const n = appeals().length;
    if (!loading()) props.onOpenAppeals?.(n);
  });

  const nameOf = (b: SpaceBan) => b.user?.display_name || b.user?.username || b.user_id;

  const filtered = createMemo(() => {
    const q = query().trim().toLowerCase();
    if (!q) return bans();
    return bans().filter(
      (b) => nameOf(b).toLowerCase().includes(q) || (b.user?.username ?? '').toLowerCase().includes(q) || (b.reason ?? '').toLowerCase().includes(q)
    );
  });

  async function revoke(b: SpaceBan) {
    const ok = await confirmDialog({
      title: t('spaceSettings.bans.revokeTitle'),
      body: t('spaceSettings.bans.revokeBody', { name: nameOf(b) }),
      confirmLabel: t('spaceSettings.bans.revoke'),
      icon: 'fa-solid fa-user-check',
    });
    if (!ok) return;
    setBusyId(b.user_id);
    props.onError('');
    try {
      await unbanSpaceMember(props.spaceId, b.user_id);
      setBans((prev) => prev.filter((x) => x.user_id !== b.user_id));
    } catch (e) {
      props.onError(e instanceof Error ? e.message : t('spaceSettings.bans.revokeFailed'));
    } finally {
      setBusyId('');
    }
  }

  async function deny(b: SpaceBan) {
    const ok = await confirmDialog({
      title: t('spaceSettings.bans.denyTitle'),
      body: t('spaceSettings.bans.denyBody', { name: nameOf(b) }),
      confirmLabel: t('spaceSettings.bans.deny'),
      tone: 'danger',
    });
    if (!ok) return;
    setBusyId(b.user_id);
    props.onError('');
    try {
      await denyBanAppeal(props.spaceId, b.user_id);
      setBans((prev) => prev.map((x) => (x.user_id === b.user_id && x.appeal ? { ...x, appeal: { ...x.appeal, status: 'denied' as const } } : x)));
    } catch (e) {
      props.onError(e instanceof Error ? e.message : t('spaceSettings.bans.denyFailed'));
    } finally {
      setBusyId('');
    }
  }

  return (
    <div class="space-y-4">
      <Show when={appeals().length > 0}>
        <section class="space-y-2" data-ban-appeals>
          <h3 class="text-sm font-semibold text-foreground">{t('spaceSettings.bans.appealsTitle')}</h3>
          <For each={appeals()}>
            {(b) => (
              <div class="space-y-3 rounded-lg border border-border bg-muted/20 p-3">
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <UserCell name={nameOf(b)} bot={b.user?.bot} username={b.user?.username} avatar={b.user?.avatar} user={b.user ?? b.user_id} />
                  <div class="flex items-center gap-1">
                    <ModNotesButton spaceId={props.spaceId} userId={b.user_id} name={nameOf(b)} />
                    <span class="text-xs text-muted-foreground">{formatDate(b.appeal!.created_at, { dateStyle: 'medium', timeStyle: 'short' })}</span>
                  </div>
                </div>
                <p class="whitespace-pre-wrap break-words text-sm text-foreground" dir="auto">{b.appeal!.text}</p>
                <p class="break-words text-xs text-muted-foreground">
                  {t('spaceSettings.bans.bannedFor', { reason: b.reason || t('spaceSettings.bans.noReason') })}
                  <Show when={b.expires_at}> · {t('spaceSettings.bans.until', { date: formatDate(b.expires_at!, { dateStyle: 'medium', timeStyle: 'short' }) })}</Show>
                </p>
                <Show when={props.canBan}>
                  <div class="flex justify-end gap-2">
                    <Button size="sm" variant="outline" disabled={busyId() === b.user_id} onClick={() => void deny(b)}>
                      {t('spaceSettings.bans.deny')}
                    </Button>
                    <Button size="sm" loading={busyId() === b.user_id} onClick={() => void revoke(b)}>
                      {t('spaceSettings.bans.revoke')}
                    </Button>
                  </div>
                </Show>
              </div>
            )}
          </For>
        </section>
      </Show>
      <div class="flex flex-col gap-3 sm:flex-row sm:items-center">
        <SearchInput
          size="md"
          value={query()}
          onValueChange={setQuery}
          placeholder={t('spaceSettings.bans.search')}
          aria-label={t('spaceSettings.bans.search')}
          wrapperClass="flex-1"
        />
        <p class="text-xs text-muted-foreground sm:ms-auto">{t('spaceSettings.bans.count', { count: bans().length })}</p>
      </div>
      <Show when={!loading()} fallback={<p class="text-sm text-muted-foreground">{t('common.loading')}</p>}>
        <Show when={filtered().length > 0} fallback={<EmptyState icon="fa-solid fa-ban" body={bans().length ? t('spaceSettings.bans.noMatch') : t('spaceSettings.bans.none')} />}>
          <div class={appTableFrame}>
            <table class={appTable}>
              <thead>
                <tr>
                  <th class={appTableHeadCell}>{t('spaceSettings.bans.colUser')}</th>
                  <th class={appTableHeadCell}>{t('spaceSettings.bans.colReason')}</th>
                  <th class={appTableHeadCell}>{t('spaceSettings.bans.colBy')}</th>
                  <th class={appTableHeadCell}>{t('spaceSettings.bans.colDate')}</th>
                  <Show when={props.canBan}>
                    <th class={`${appTableHeadCell} w-32`}>
                      <span class="sr-only">{t('spaceSettings.members.colActions')}</span>
                    </th>
                  </Show>
                </tr>
              </thead>
              <tbody>
                <For each={filtered()}>
                  {(b) => (
                    <tr class={appTableRow}>
                      <td class={appTableCell}>
                        <div class="flex items-center gap-1">
                          <UserCell size="sm" name={nameOf(b)} bot={b.user?.bot} username={b.user?.username} avatar={b.user?.avatar} user={b.user ?? b.user_id} />
                          <ModNotesButton spaceId={props.spaceId} userId={b.user_id} name={nameOf(b)} />
                        </div>
                      </td>
                      <td class={`${appTableCell} max-w-xs`}>
                        <span class={b.reason ? 'text-foreground' : 'text-muted-foreground'}>{b.reason || t('spaceSettings.bans.noReason')}</span>
                        <Show when={b.appeal?.status === 'denied'}>
                          <details class="mt-1 text-xs text-muted-foreground">
                            <summary class="cursor-pointer">{t('spaceSettings.bans.appealDenied')}</summary>
                            <p class="mt-1 whitespace-pre-wrap break-words" dir="auto">{b.appeal!.text}</p>
                          </details>
                        </Show>
                      </td>
                      <td class={appTableCell}>
                        <UserCell
                          size="sm"
                          name={b.banned_by_user?.display_name || b.banned_by_user?.username || t('common.someone')}
                          username={b.banned_by_user?.username}
                          avatar={b.banned_by_user?.avatar}
                          user={b.banned_by_user ?? b.banned_by}
                        />
                      </td>
                      <td class={`${appTableCell} whitespace-nowrap text-muted-foreground`} title={formatDate(b.created_at, { dateStyle: 'medium', timeStyle: 'short' })}>
                        {formatDate(b.created_at, { dateStyle: 'medium' })}
                        <Show when={b.expires_at}>
                          <span class="block whitespace-normal text-xs">{t('spaceSettings.bans.until', { date: formatDate(b.expires_at!, { dateStyle: 'medium', timeStyle: 'short' }) })}</span>
                        </Show>
                      </td>
                      <Show when={props.canBan}>
                        <td class={`${appTableCell} text-end`}>
                          <Button size="sm" variant="outline" class="whitespace-nowrap" loading={busyId() === b.user_id} onClick={() => void revoke(b)}>
                            {t('spaceSettings.bans.revoke')}
                          </Button>
                        </td>
                      </Show>
                    </tr>
                  )}
                </For>
              </tbody>
            </table>
          </div>
        </Show>
      </Show>
    </div>
  );
};
