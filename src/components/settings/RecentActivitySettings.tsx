import { Icon } from '../ui/Icon';
import type { Component } from 'solid-js';
import { createSignal, For, onMount, Show } from 'solid-js';
import { Button } from '../ui/Button';
import { IconButton } from '../ui/IconButton';
import { Toggle } from '../ui/Toggle';
import { GameCover, activityNow, useActivityClock } from '../ActivityStatus';
import { settingsRowIcon, settingsRowShell, settingsSectionTitle } from './settingsChrome';
import { getMyRecentActivity, removeRecentActivity, setRecentActivityEnabled } from '../../api/games';
import { formatPlayedAgo, normalizeRecentGames, type RecentGame } from '../../lib/gameDetails';
import { primeGameDetails, gameDetailsFor } from '../../stores/gameDetails';
import { confirmDialog } from '../../stores/confirmDialog';
import { currentLanguage, t } from '../../i18n';

/**
 * Settings -> Activity -> Recent activity: whether the instance keeps the games this account
 * played in the last 14 days for its profile, and what it keeps now, to remove. An account
 * setting on the server, so it is here in every client, not only the desktop app that shares
 * games. Turning it off deletes the list there.
 */
export const RecentActivitySettings: Component<{ desktop: boolean }> = (props) => {
  useActivityClock();
  const [enabled, setEnabled] = createSignal<boolean | null>(null);
  const [games, setGames] = createSignal<RecentGame[]>([]);
  const [busy, setBusy] = createSignal('');
  const [error, setError] = createSignal('');

  function apply(res: { enabled?: boolean; games?: unknown[] } | undefined) {
    const list = normalizeRecentGames(res?.games);
    for (const g of list) primeGameDetails(g.name, g.game);
    setEnabled(res?.enabled === true);
    setGames(list);
  }

  onMount(() => {
    getMyRecentActivity()
      .then(apply)
      .catch(() => setError(t('settings.activity.recentLoadFailed')));
  });

  async function run(key: string, fn: () => Promise<void>) {
    setBusy(key);
    setError('');
    try {
      await fn();
    } catch {
      setError(t('settings.activity.recentSaveFailed'));
    } finally {
      setBusy('');
    }
  }

  const toggle = (on: boolean) => run('toggle', async () => apply(await setRecentActivityEnabled(on)));

  const remove = (name: string) =>
    run(name, async () => {
      await removeRecentActivity(name);
      setGames((list) => list.filter((g) => g.name !== name));
    });

  async function clearAll() {
    const ok = await confirmDialog({
      title: t('settings.activity.recentClearTitle'),
      body: t('settings.activity.recentClearBody'),
      confirmLabel: t('settings.activity.recentClear'),
      tone: 'danger',
    });
    if (ok) {
      void run('clear', async () => {
        await removeRecentActivity();
        setGames([]);
      });
    }
  }

  return (
    <section class="space-y-3" data-recent-activity-settings>
      <h3 class={settingsSectionTitle}>{t('settings.activity.recentTitle')}</h3>
      <div class={settingsRowShell}>
        <div class={settingsRowIcon}>
          <Icon class="fa-solid fa-clock-rotate-left text-sm" aria-hidden="true" />
        </div>
        <div class="min-w-0 flex-1">
          <p class="text-[15px] font-semibold text-foreground">{t('settings.activity.recentToggle')}</p>
          <div class="mt-0.5 text-xs leading-snug text-muted-foreground">{t('settings.activity.recentHint')}</div>
        </div>
        <div class="shrink-0">
          <Toggle
            checked={enabled() === true}
            disabled={enabled() === null || busy() === 'toggle'}
            label={t('settings.activity.recentToggle')}
            onChange={(on) => void toggle(on)}
          />
        </div>
      </div>
      <p class="px-0.5 text-xs leading-relaxed text-muted-foreground">
        {t('settings.activity.recentOffNote')}
        <Show when={!props.desktop}>{` ${t('settings.activity.recentDesktopNote')}`}</Show>
      </p>
      <Show when={error()}>
        <p class="px-0.5 text-sm text-destructive" role="alert">
          {error()}
        </p>
      </Show>
      <Show when={enabled()}>
        <Show
          when={games().length > 0}
          fallback={<p class="px-0.5 text-xs leading-relaxed text-muted-foreground">{t('settings.activity.recentEmpty')}</p>}
        >
          <div class="space-y-2">
            <For each={games()}>
              {(g) => (
                <div class={settingsRowShell}>
                  <GameCover name={g.name} cover={(g.game ?? gameDetailsFor(g.name))?.cover} size="sm" />
                  <div class="min-w-0 flex-1">
                    <p class="truncate text-[15px] font-semibold text-foreground">
                      <bdi>{g.name}</bdi>
                    </p>
                    <p class="truncate text-xs text-muted-foreground">
                      {t('activity.lastPlayed', { when: formatPlayedAgo(g.lastPlayedAt, activityNow(), currentLanguage()) })}
                    </p>
                  </div>
                  <IconButton
                    icon="fa-solid fa-xmark"
                    label={t('settings.activity.recentRemove')}
                    disabled={busy() === g.name}
                    onClick={() => void remove(g.name)}
                  />
                </div>
              )}
            </For>
            <div class="flex justify-end">
              <Button size="sm" variant="ghost" disabled={busy() === 'clear'} onClick={() => void clearAll()}>
                {t('settings.activity.recentClear')}
              </Button>
            </div>
          </div>
        </Show>
      </Show>
    </section>
  );
};
