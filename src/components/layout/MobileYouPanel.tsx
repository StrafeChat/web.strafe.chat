import { failedScheduledCount, scheduledList } from '../../stores/scheduledMessages';
import { myEvents } from '../../stores/events';
import { dueReminderCount } from '../../stores/savedMessages';
import { Icon } from '../ui/Icon';
import type { Component } from 'solid-js';
import { For, Show, createSignal } from 'solid-js';
import { useNavigate } from '@solidjs/router';
import { MessageAvatar } from '../messageList/MessageAvatar';
import { PresenceIcon, PresenceBadge } from '../PresenceDot';
import { auth } from '../../stores/auth';
import { presence, setOwnStatus, type UserPresence } from '../../stores/presence';
import { openUserSettings } from '../../stores/userSettingsModal';
import { openMobileRoom, setMobileTab } from '../../stores/mobileShellLayout';
import { incomingFriendRequests } from '../../lib/mobileNotifications';
import { appChannelRail, appListRow, appListRowIdle, appPageHeader, appPageTitle, appSectionLabel } from '../../theme/appChrome';
import { MOBILE_TAB_BAR_HEIGHT } from './MobileTabBar';
import { t } from '../../i18n';

const STATUS_OPTIONS: { id: UserPresence['status']; labelKey: string }[] = [
  { id: 'online', labelKey: 'presence.online' },
  { id: 'idle', labelKey: 'presence.idle' },
  { id: 'dnd', labelKey: 'presence.dnd' },
  { id: 'invisible', labelKey: 'presence.invisible' },
];

/** You tab: identity, presence and the places that used to live in the desktop user dock
 * (friends, notes, settings) - Discord folded the Friends tab into this page too. */
export const MobileYouPanel: Component = () => {
  const navigate = useNavigate();
  const [saving, setSaving] = createSignal(false);
  const userId = () => auth.user?.id ?? '';
  const me = () => (userId() ? presence.byUser[userId()] : undefined);
  const displayName = () => auth.user?.display_name || auth.user?.username || '';
  const handle = () => auth.user?.username ?? '';
  const requestCount = () => incomingFriendRequests().length;

  async function setStatus(status: UserPresence['status']) {
    setSaving(true);
    try {
      // Instant, except to or from invisible, which shows once the server has it (see
      // setOwnStatus); a failed save puts the old status back.
      await setOwnStatus(status);
    } catch (err) {
      console.error('Failed to update status:', err);
    } finally {
      setSaving(false);
    }
  }

  function go(path: string) {
    // These are full pages, so they belong on the content side of the pager.
    openMobileRoom();
    setMobileTab('home');
    navigate(path);
  }

  return (
    <section
      class={`flex w-screen shrink-0 flex-col overflow-hidden ${appChannelRail}`}
      style={{ 'padding-bottom': `calc(${MOBILE_TAB_BAR_HEIGHT} + env(safe-area-inset-bottom))` }}
      aria-label={t('mobile.tabs.you')}
    >
      <div class={`${appPageHeader} justify-between gap-2`}>
        <h1 class={appPageTitle}>{t('mobile.tabs.you')}</h1>
        <button
          type="button"
          class="inline-flex size-9 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
          aria-label={t('common.settings')}
          onClick={() => openUserSettings()}
        >
          <Icon class="fa-solid fa-gear" aria-hidden="true" />
        </button>
      </div>

      <div class="min-h-0 flex-1 overflow-y-auto px-4 py-4">
        <div class="flex items-center gap-3">
          <div class="presence-host shrink-0">
            <MessageAvatar name={displayName()} avatar={auth.user?.avatar} user={auth.user?.id} class="size-16 text-xl" />
            <PresenceBadge userId={userId()} />
          </div>
          <div class="min-w-0">
            <p class="truncate text-lg font-semibold text-foreground">{displayName()}</p>
            <p class="truncate text-sm text-muted-foreground">{handle()}</p>
            <Show when={me()?.custom_status}>
              <p class="truncate text-xs text-muted-foreground/90">{me()!.custom_status}</p>
            </Show>
          </div>
        </div>

        <h2 class={`${appSectionLabel} mt-6 px-1 pb-1.5`}>{t('mobile.you.status')}</h2>
        <div class="grid grid-cols-2 gap-2">
          <For each={STATUS_OPTIONS}>
            {(opt) => {
              const active = () => (me()?.status ?? 'offline') === opt.id;
              return (
                <button
                  type="button"
                  aria-pressed={active()}
                  disabled={saving()}
                  class={`flex items-center gap-2 rounded-xl border px-3 py-2.5 text-sm transition-colors ${
                    active()
                      ? 'border-primary/40 bg-primary/10 text-foreground'
                      : 'border-border/70 bg-card/40 text-muted-foreground hover:bg-card/70'
                  }`}
                  onClick={() => void setStatus(opt.id)}
                >
                  <PresenceIcon status={opt.id} class="size-3.5" />
                  {t(opt.labelKey)}
                </button>
              );
            }}
          </For>
        </div>

        <h2 class={`${appSectionLabel} mt-6 px-1 pb-1.5`}>{t('mobile.you.shortcuts')}</h2>
        <div class="flex flex-col gap-1">
          <button type="button" class={`${appListRow} ${appListRowIdle}`} onClick={() => go('/friends')}>
            <Icon class="fa-solid fa-user-group w-5 text-center text-sm text-muted-foreground" aria-hidden="true" />
            <span class="flex-1">{t('nav.friends')}</span>
            <Show when={requestCount() > 0}>
              <span class="rounded-full bg-destructive px-1.5 text-[11px] font-bold leading-5 text-destructive-foreground">
                {requestCount()}
              </span>
            </Show>
          </button>
          <button type="button" class={`${appListRow} ${appListRowIdle}`} onClick={() => go('/notes')}>
            <Icon class="fa-solid fa-note-sticky w-5 text-center text-sm text-muted-foreground" aria-hidden="true" />
            <span class="flex-1">{t('nav.notes')}</span>
          </button>
          <button type="button" class={`${appListRow} ${appListRowIdle}`} onClick={() => go('/saved')}>
            <Icon class="fa-solid fa-bookmark w-5 text-center text-sm text-muted-foreground" aria-hidden="true" />
            <span class="flex-1">{t('nav.saved')}</span>
            <Show when={dueReminderCount() > 0}>
              <span class="rounded-full bg-destructive px-1.5 text-[11px] font-bold leading-5 text-destructive-foreground">
                {dueReminderCount()}
              </span>
            </Show>
          </button>
          <Show when={myEvents().length > 0}>
            <button type="button" class={`${appListRow} ${appListRowIdle}`} onClick={() => go('/events')}>
              <Icon class="fa-solid fa-calendar-days w-5 text-center text-sm text-muted-foreground" aria-hidden="true" />
              <span class="flex-1">{t('nav.events')}</span>
            </button>
          </Show>
          <Show when={scheduledList().length > 0}>
            <button type="button" class={`${appListRow} ${appListRowIdle}`} onClick={() => go('/scheduled')}>
              <Icon class="fa-solid fa-clock w-5 text-center text-sm text-muted-foreground" aria-hidden="true" />
              <span class="flex-1">{t('nav.scheduled')}</span>
              <Show when={failedScheduledCount() > 0}>
                <span class="rounded-full bg-destructive px-1.5 text-[11px] font-bold leading-5 text-destructive-foreground">
                  {failedScheduledCount()}
                </span>
              </Show>
            </button>
          </Show>
          <button type="button" class={`${appListRow} ${appListRowIdle}`} onClick={() => openUserSettings()}>
            <Icon class="fa-solid fa-gear w-5 text-center text-sm text-muted-foreground" aria-hidden="true" />
            <span class="flex-1">{t('common.settings')}</span>
          </button>
        </div>
      </div>
    </section>
  );
};
