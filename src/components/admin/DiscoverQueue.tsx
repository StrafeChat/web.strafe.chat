import type { Component } from 'solid-js';
import { createResource, createSignal, For, Show } from 'solid-js';
import {
  listDiscoverQueue,
  reviewDiscoverListing,
  type DiscoverEntry,
  type DiscoverStatus,
} from '../../api/discover';
import { Button } from '../ui/Button';
import { EmptyState } from '../ui/EmptyState';
import { ResponsiveDialog } from '../ui/ResponsiveDialog';
import { Textarea } from '../ui/Textarea';
import { MessageAvatar } from '../messageList/MessageAvatar';
import { AdminFilterTabs } from './AdminTabs';
import { AdminListSkeleton, AdminLoadFailed, loadFailed, settledValue } from './AdminLoading';
import { confirmDialog } from '../../stores/confirmDialog';
import { settingsRowShell } from '../settings/settingsChrome';
import { appDialogActions, zLayer } from '../../theme/appChrome';
import { formatDate, t } from '../../i18n';
import type { AvatarUser } from '../../lib/userAvatar';
import { ThemePreview } from '../themes/ThemePreview';
import { ThemeDetailsDialog } from '../themes/ThemeDetailsDialog';
import { themeOfEntry } from '../../lib/themeInstall';

const when = (iso?: string) => (iso ? formatDate(iso, { dateStyle: 'medium', timeStyle: 'short' }) || iso : '');
const nameOf = (e: DiscoverEntry) => e.space?.name ?? e.bot?.name ?? e.theme?.name ?? e.id;
const avatarOf = (e: DiscoverEntry) => e.space?.icon ?? e.bot?.bot?.avatar ?? e.bot?.icon;
// A bot listing pictures its bot user (default avatar from its id, which is the client id); a
// space keeps its initials.
const avatarIdentity = (e: DiscoverEntry): { user: AvatarUser } | { initial: true } =>
  e.bot ? { user: e.bot.bot ?? e.bot.application_id } : { initial: true };

/**
 * Admin → Discover: the listings waiting for review, the ones on the page, and the ones
 * declined. Approving puts a space or bot on Discover; declining (or removing an approved
 * one) takes a note the applicant sees in their settings.
 */
export const DiscoverQueue: Component<{ onOpenUser: (id: string) => void; onOpenSpace: (id: string) => void }> = (props) => {
  const [status, setStatus] = createSignal<DiscoverStatus>('pending');
  const [rowsRes, { refetch }] = createResource(status, (s) => listDiscoverQueue(s));
  const rows = () => settledValue(rowsRes);
  const [declining, setDeclining] = createSignal<DiscoverEntry | null>(null);
  const [note, setNote] = createSignal('');
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal('');
  /** A theme opened to read its CSS and try it on before deciding. */
  const [viewing, setViewing] = createSignal<DiscoverEntry | null>(null);

  async function approve(e: DiscoverEntry) {
    const ok = await confirmDialog({
      title: t('admin.discover.approveTitle', { name: nameOf(e) }),
      body: t('admin.discover.approveBody'),
      confirmLabel: t('admin.discover.approve'),
    });
    if (!ok) return;
    setError('');
    try {
      await reviewDiscoverListing(e.kind, e.id, 'approve');
    } catch {
      setError(t('admin.actionFailed'));
    }
    void refetch();
  }

  async function decline() {
    const e = declining();
    if (!e) return;
    setBusy(true);
    setError('');
    try {
      await reviewDiscoverListing(e.kind, e.id, 'deny', note().trim());
      setDeclining(null);
      setNote('');
      void refetch();
    } catch {
      setError(t('admin.actionFailed'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div class="space-y-4" data-admin-discover>
      <AdminFilterTabs<DiscoverStatus>
        value={status()}
        onChange={setStatus}
        items={[
          { id: 'pending', icon: 'fa-hourglass-half', label: t('admin.discover.pending') },
          { id: 'approved', icon: 'fa-circle-check', label: t('admin.discover.approved') },
          { id: 'denied', icon: 'fa-circle-xmark', label: t('admin.discover.denied') },
        ]}
      />
      <Show when={error()}>
        <p class="text-sm text-destructive" role="alert">{error()}</p>
      </Show>
      <Show
        when={rows()}
        fallback={loadFailed(rowsRes) ? <AdminLoadFailed onRetry={() => void refetch()} /> : <AdminListSkeleton rows={5} />}
      >
        {(list) => (
          <Show when={list().length > 0} fallback={<EmptyState icon="fa-compass" title={t('admin.discover.empty')} size="inline" />}>
            <div class="space-y-1.5">
              <For each={list()}>
                {(e, i) => (
                  <div
                    style={{ 'animation-delay': `${Math.min(i() * 30, 300)}ms` }}
                    class={`admin-row-in ${settingsRowShell}`}
                    data-discover-row={`${e.kind}:${e.id}`}
                  >
                    <Show
                      when={e.theme && themeOfEntry(e)}
                      fallback={<MessageAvatar name={nameOf(e)} avatar={avatarOf(e)} {...avatarIdentity(e)} class="size-10 text-sm" />}
                    >
                      {(th) => (
                        <button type="button" class="w-16 shrink-0 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" onClick={() => setViewing(e)} aria-label={t('admin.discover.viewTheme', { name: nameOf(e) })}>
                          <ThemePreview colors={th().colors} class="h-10" badge={e.theme?.has_css} />
                        </button>
                      )}
                    </Show>
                    <div class="min-w-0 flex-1">
                      <div class="flex flex-wrap items-center gap-2 text-sm font-medium">
                        <Show when={e.kind === 'space'} fallback={<span class="truncate">{nameOf(e)}</span>}>
                          <button type="button" class="truncate hover:underline" onClick={() => props.onOpenSpace(e.id)}>
                            {nameOf(e)}
                          </button>
                        </Show>
                        <span class="rounded-md bg-muted/50 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                          {e.kind === 'space' ? t('admin.discover.kindSpace') : e.kind === 'theme' ? t('admin.discover.kindTheme') : t('admin.discover.kindBot')}
                        </span>
                        <Show when={e.space}>{(s) => <span class="text-xs font-normal text-muted-foreground">{t('discover.members', { count: s().member_count })}</span>}</Show>
                      </div>
                      <Show when={e.tagline}>
                        <div class="truncate text-sm text-muted-foreground">{e.tagline}</div>
                      </Show>
                      <div class="truncate text-xs text-muted-foreground">
                        <Show when={e.requested_by_user}>
                          {(u) => (
                            <>
                              {t('admin.discover.requestedBy')}{' '}
                              <button type="button" class="hover:underline" onClick={() => props.onOpenUser(u().id)}>
                                @{u().username}
                              </button>
                              {' · '}
                            </>
                          )}
                        </Show>
                        {when(e.requested_at)}
                        <Show when={e.tags.length > 0}> · {e.tags.join(', ')}</Show>
                        <Show when={e.status === 'denied' && e.note}> · {e.note}</Show>
                      </div>
                    </div>
                    <div class="flex shrink-0 items-center gap-1.5">
                      <Show when={e.kind === 'theme'}>
                        <Button size="sm" variant="ghost" onClick={() => setViewing(e)}>{t('admin.discover.viewThemeShort')}</Button>
                      </Show>
                      <Show when={e.status !== 'approved'}>
                        <Button size="sm" onClick={() => void approve(e)}>{t('admin.discover.approve')}</Button>
                      </Show>
                      <Show when={e.status === 'pending'}>
                        <Button size="sm" variant="outline" onClick={() => { setNote(''); setDeclining(e); }}>{t('admin.discover.deny')}</Button>
                      </Show>
                      <Show when={e.status === 'approved'}>
                        <Button size="sm" variant="outline" onClick={() => { setNote(''); setDeclining(e); }}>{t('admin.discover.remove')}</Button>
                      </Show>
                    </div>
                  </div>
                )}
              </For>
            </div>
          </Show>
        )}
      </Show>

      <Show when={viewing()}>{(e) => <ThemeDetailsDialog entry={e()} onClose={() => setViewing(null)} />}</Show>

      <Show when={declining()}>
        {(e) => (
          <ResponsiveDialog
            size="sm"
            zClass={zLayer.modalStacked}
            onClose={() => setDeclining(null)}
            dismissible={!busy()}
            title={e().status === 'approved' ? t('admin.discover.removeTitle', { name: nameOf(e()) }) : t('admin.discover.denyTitle', { name: nameOf(e()) })}
            icon="fa-solid fa-compass"
          >
            <div class="space-y-3">
              <Textarea
                label={t('admin.discover.noteLabel')}
                rows={3}
                value={note()}
                maxLength={500}
                placeholder={t('admin.discover.notePlaceholder')}
                onInput={(ev) => setNote(ev.currentTarget.value)}
              />
              <div class={appDialogActions}>
                <Button variant="ghost" disabled={busy()} onClick={() => setDeclining(null)}>{t('common.cancel')}</Button>
                <Button variant="destructive" loading={busy()} onClick={() => void decline()}>
                  {e().status === 'approved' ? t('admin.discover.remove') : t('admin.discover.deny')}
                </Button>
              </div>
            </div>
          </ResponsiveDialog>
        )}
      </Show>
    </div>
  );
};
