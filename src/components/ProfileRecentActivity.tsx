import { Icon } from './ui/Icon';
import type { Component } from 'solid-js';
import { createMemo, For, Show } from 'solid-js';
import { Button } from './ui/Button';
import { EmptyState } from './ui/EmptyState';
import { GameCover, ListeningCard, activityNow, useActivityClock } from './ActivityStatus';
import { activityOf, listeningOf } from '../stores/presence';
import { gameDetailsFor } from '../stores/gameDetails';
import { requestOpenExternalLink } from '../stores/externalLink';
import { formatActivityDuration, type Activity } from '../lib/activity';
import { formatPlayedAgo, gameByline, type GameDetails, type RecentGame } from '../lib/gameDetails';
import { appSectionLabel } from '../theme/appChrome';
import { currentLanguage, t } from '../i18n';

/** What the profile modal loaded for its subject. `enabled` is known for oneself only. */
export interface RecentActivityState {
  userId: string;
  loading: boolean;
  failed: boolean;
  enabled?: boolean;
  games: RecentGame[];
}

const IgdbLink: Component<{ url?: string }> = (props) => (
  <Show when={props.url}>
    {(url) => (
      <button
        type="button"
        class="inline-flex items-center gap-1 text-[11px] text-muted-foreground underline-offset-2 hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded"
        onClick={() => requestOpenExternalLink(url())}
      >
        {t('activity.detailsFrom')}
        <Icon class="fa-solid fa-arrow-up-right-from-square text-[9px]" aria-hidden="true" />
      </button>
    )}
  </Show>
);

/** The game being played now, with everything known about it. */
const NowPlaying: Component<{ activity: Activity; details?: GameDetails }> = (props) => {
  const duration = createMemo(() => {
    const at = props.activity.started_at;
    return at ? formatActivityDuration(activityNow() - at, currentLanguage()) : '';
  });
  return (
    <section class="rounded-2xl border border-border/60 bg-background/30 p-4 sm:p-5">
      <p class={`mb-3 ${appSectionLabel}`}>{t('activity.playingNow')}</p>
      <div class="flex gap-4">
        <GameCover name={props.activity.name} cover={props.details?.cover} size="lg" />
        <div class="min-w-0 flex-1">
          <p class="break-words text-base font-semibold text-foreground" dir="auto">
            {props.activity.name}
          </p>
          <Show when={gameByline(props.details)}>
            {(line) => (
              <p class="mt-0.5 text-xs text-muted-foreground" dir="auto">
                {line()}
              </p>
            )}
          </Show>
          <Show when={duration()}>
            <p class="mt-1 flex items-center gap-1.5 text-xs font-medium text-emerald-500">
              <Icon class="fa-solid fa-circle text-[6px]" aria-hidden="true" />
              {t('activity.elapsed', { duration: duration() })}
            </p>
          </Show>
          <Show when={props.details?.platforms.length}>
            <div class="mt-2 flex flex-wrap gap-1">
              <For each={props.details!.platforms}>
                {(p) => <span class="rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">{p}</span>}
              </For>
            </div>
          </Show>
        </div>
      </div>
      <Show when={props.details?.summary}>
        {(summary) => (
          <p class="mt-3 line-clamp-4 whitespace-pre-line text-sm leading-relaxed text-foreground/80" dir="auto">
            {summary()}
          </p>
        )}
      </Show>
      <div class="mt-2">
        <IgdbLink url={props.details?.url} />
      </div>
    </section>
  );
};

const RecentRow: Component<{ game: RecentGame; playing: boolean }> = (props) => {
  const details = () => props.game.game ?? gameDetailsFor(props.game.name) ?? undefined;
  const when = createMemo(() =>
    props.playing ? t('activity.playingNow') : t('activity.lastPlayed', { when: formatPlayedAgo(props.game.lastPlayedAt, activityNow(), currentLanguage()) }),
  );
  const length = createMemo(() => {
    const ms = props.game.lastPlayedAt - props.game.startedAt;
    return !props.playing && ms >= 60_000 ? t('activity.elapsed', { duration: formatActivityDuration(ms, currentLanguage()) }) : '';
  });
  return (
    <li class="flex items-center gap-3 px-3 py-2.5">
      <GameCover name={props.game.name} cover={details()?.cover} size="sm" />
      <div class="min-w-0 flex-1">
        <p class="truncate text-sm font-semibold text-foreground" dir="auto">
          {props.game.name}
        </p>
        <Show when={gameByline(details())}>
          {(line) => (
            <p class="truncate text-xs text-muted-foreground" dir="auto">
              {line()}
            </p>
          )}
        </Show>
        <p class={`truncate text-xs ${props.playing ? 'font-medium text-emerald-500' : 'text-muted-foreground'}`}>
          {when()}
          <Show when={length()}>{` · ${length()}`}</Show>
        </p>
      </div>
    </li>
  );
};

/**
 * The profile modal's Activity tab: what the person is playing now, in full, and the games they
 * played in the last 14 days when they keep recent activity. Live activity comes from the
 * presence store; the list from the modal's one load of /users/:id/recent-activity.
 */
export const ProfileRecentActivity: Component<{
  userId: string;
  isSelf: boolean;
  state: RecentActivityState | null;
  onRetry: () => void;
  onOpenSettings?: () => void;
}> = (props) => {
  useActivityClock();
  const live = () => activityOf(props.userId);
  const liveDetails = () => {
    const a = live();
    return a ? (gameDetailsFor(a.name) ?? undefined) : undefined;
  };
  const games = () => props.state?.games ?? [];
  const selfOff = () => props.isSelf && props.state?.enabled === false;

  return (
    <div class="min-w-0 space-y-4">
      <Show when={live()}>{(a) => <NowPlaying activity={a()} details={liveDetails()} />}</Show>
      <Show when={listeningOf(props.userId)}>{(s) => <ListeningCard song={s()} />}</Show>

      <section class="min-w-0 space-y-3">
        <div class="flex items-baseline justify-between gap-3 px-1">
          <h3 id="profile-recent-activity-heading" class={appSectionLabel}>
            {t('activity.recentTitle')}
          </h3>
          <span class="text-xs text-muted-foreground">{t('activity.recentWindow')}</span>
        </div>
        <Show
          when={!props.state?.loading}
          fallback={
            <div class="flex justify-center py-6">
              <span class="size-5 animate-spin rounded-full border-2 border-primary border-t-transparent" aria-hidden="true" />
            </div>
          }
        >
          <Show when={!props.state?.failed} fallback={
            <div class="flex flex-wrap items-center gap-2 px-1">
              <p class="text-xs text-warning">{t('activity.loadFailed')}</p>
              <Button size="sm" variant="ghost" onClick={() => props.onRetry()}>{t('profile.mutual.retry')}</Button>
            </div>
          }>
            <Show
              when={games().length > 0}
              fallback={
                <Show
                  when={selfOff()}
                  fallback={<EmptyState icon="fa-solid fa-clock-rotate-left" title={t('activity.recentEmpty')} />}
                >
                  <EmptyState
                    icon="fa-solid fa-clock-rotate-left"
                    title={t('activity.recentOffTitle')}
                    body={t('activity.recentOffBody')}
                    action={
                      <Show when={props.onOpenSettings}>
                        <Button size="sm" onClick={() => props.onOpenSettings?.()}>{t('activity.openSettings')}</Button>
                      </Show>
                    }
                  />
                </Show>
              }
            >
              <ul
                class="divide-y divide-border/40 overflow-hidden rounded-xl border border-border/70 bg-card/20"
                aria-labelledby="profile-recent-activity-heading"
              >
                <For each={games()}>{(g) => <RecentRow game={g} playing={live()?.name === g.name} />}</For>
              </ul>
            </Show>
          </Show>
        </Show>
      </section>
    </div>
  );
};
