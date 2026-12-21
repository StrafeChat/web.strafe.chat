import { Icon } from './ui/Icon';
import type { Component, JSX } from 'solid-js';
import { createEffect, createMemo, createSignal, on, onCleanup, onMount, Show } from 'solid-js';
import { activityOf, listeningOf } from '../stores/presence';
import { formatActivityDuration, formatTrackTime, type Activity, type ListeningActivity } from '../lib/activity';
import { gameByline } from '../lib/gameDetails';
import { gameDetailsFor } from '../stores/gameDetails';
import { appSectionLabel } from '../theme/appChrome';
import { currentLanguage, t } from '../i18n';

/** Stands in for the name while the sentence is translated, then marks where to cut it. */
const NAME_SLOT = '\u0000';

/**
 * A translated sentence with someone else's text in it - a game's name - kept apart from the
 * words around it. The sentence is translated as a whole (`sentence` gets a placeholder to put
 * where the name goes) and cut there, so each language keeps its own word order; the name
 * goes in a <bdi>, as plain text, so a right-to-left name cannot reorder the words around it.
 * Never markdown, emoji, mentions or a link.
 */
export const SentenceWithName: Component<{
  sentence: (name: string) => string;
  name: string;
  class?: string;
  nameClass?: string;
}> = (props) => {
  const parts = createMemo(() => {
    const s = props.sentence(NAME_SLOT);
    const at = s.indexOf(NAME_SLOT);
    return at < 0 ? { before: `${s} `, after: '' } : { before: s.slice(0, at), after: s.slice(at + NAME_SLOT.length) };
  });
  return (
    <span class={props.class}>
      {parts().before}
      <bdi class={props.nameClass}>{props.name}</bdi>
      {parts().after}
    </span>
  );
};

/** "Playing <name>" in the reader's language, the name in bold - the one-line form. */
export const PlayingText: Component<{ activity: Activity; class?: string; nameClass?: string }> = (props) => (
  <SentenceWithName
    sentence={(name) => t('activity.playing', { name })}
    name={props.activity.name}
    class={props.class}
    nameClass={props.nameClass ?? 'font-semibold'}
  />
);

/** "Listening to <title>" in the reader's language, the title in bold - the one-line form. */
export const ListeningText: Component<{ song: ListeningActivity; class?: string; nameClass?: string }> = (props) => (
  <SentenceWithName
    sentence={(name) => t('activity.listening', { name })}
    name={props.song.name}
    class={props.class}
    nameClass={props.nameClass ?? 'font-semibold'}
  />
);

/** A song as one plain-text line, for a tooltip: "Title by Artist" or the title alone. The
 * names are isolated (FSI ... PDI) so a right-to-left one cannot reorder the sentence. */
export function songLabel(song: ListeningActivity): string {
  const name = `\u2068${song.name}\u2069`;
  return song.artist
    ? t('activity.listeningBy', { name, artist: `\u2068${song.artist}\u2069` })
    : t('activity.listening', { name });
}

/**
 * The one line under a name in a list (members, PMs, friends). A custom status and a game
 * share it the way Discord does: a gamepad, whose tooltip names the game, then the status.
 * With only one of them it gets the line alone ("Playing X", or the status), and with neither
 * the fallback (usually "Online") shows. A song stands in for the game when there is none:
 * a music note before the status, or "Listening to X" alone. A game always comes first.
 */
export const StatusLine: Component<{
  activity?: Activity;
  listening?: ListeningActivity;
  customStatus?: string;
  fallback?: string;
  class?: string;
}> = (props) => (
  <Show
    when={props.activity}
    fallback={
      <Show
        when={props.listening}
        fallback={
          <Show when={props.customStatus || props.fallback}>
            {(text) => <span class={props.class}>{text()}</span>}
          </Show>
        }
      >
        {(song) => (
          <Show when={props.customStatus} fallback={<ListeningText song={song()} class={props.class} />}>
            {(status) => (
              <span class={props.class}>
                <Icon
                  class="fa-solid fa-music me-1 inline-block size-[1.1em] align-[-0.2em] text-primary"
                  aria-label={songLabel(song())}
                  data-tooltip={songLabel(song())}
                />
                {status()}
              </span>
            )}
          </Show>
        )}
      </Show>
    }
  >
    {(a) => (
      <Show when={props.customStatus} fallback={<PlayingText activity={a()} class={props.class} />}>
        {(status) => (
          <span class={props.class}>
            <Icon
              class="fa-solid fa-gamepad me-1 inline-block size-[1.1em] align-[-0.2em] text-primary"
              aria-label={t('activity.playing', { name: a().name })}
              data-tooltip={t('activity.playing', { name: a().name })}
            />
            {status()}
          </span>
        )}
      </Show>
    )}
  </Show>
);

/**
 * The strip above your own user area while you play (Discord's): the game's cover and name,
 * with how long for, and `action` at the end (the user area's stream button). Yours alone, so it shows while you appear invisible too - only others
 * stop seeing your game then.
 */
export const OwnNowPlaying: Component<{ activity: Activity; action?: JSX.Element; class?: string }> = (props) => {
  useActivityClock();
  const details = () => gameDetailsFor(props.activity.name) ?? undefined;
  const duration = createMemo(() => {
    const at = props.activity.started_at;
    return at ? formatActivityDuration(now() - at, currentLanguage()) : '';
  });
  return (
    <div class={`flex min-w-0 items-center gap-2.5 ${props.class ?? ''}`} role="status">
      <GameCover name={props.activity.name} cover={details()?.cover} size="sm" />
      <div class="min-w-0 flex-1">
        <p class="truncate text-[13px] font-semibold leading-tight text-foreground" dir="auto">
          {props.activity.name}
        </p>
        <Show when={duration()}>
          <p class="mt-0.5 truncate text-[11px] leading-tight text-muted-foreground">{t('activity.elapsed', { duration: duration() })}</p>
        </Show>
      </div>
      {props.action}
    </div>
  );
};

/**
 * One clock for every activity card on screen, re-read every 15 s so "for 12 min" moves on
 * within the minute. It runs only while at least one card is mounted.
 */
const [now, setNow] = createSignal(Date.now());
let live = 0;
let timer: ReturnType<typeof setInterval> | undefined;

/** The shared clock's current time (reactive), for "2 hours ago" next to the cards. */
export const activityNow = now;

export function useActivityClock(): void {
  onMount(() => {
    live += 1;
    if (timer === undefined) timer = setInterval(() => setNow(Date.now()), 15_000);
    setNow(Date.now());
    onCleanup(() => {
      live -= 1;
      if (live <= 0 && timer !== undefined) {
        clearInterval(timer);
        timer = undefined;
      }
    });
  });
}

/**
 * A game's cover from the instance's image proxy, or the gamepad tile when there is none (no
 * details, IGDB has no cover, or it failed to load). `size` picks the tile: `sm` for list rows,
 * `md` for the activity card, `lg` for the profile's Activity tab.
 */
export const GameCover: Component<{ name: string; cover?: string; size?: 'sm' | 'md' | 'lg'; class?: string }> = (props) => {
  const [failed, setFailed] = createSignal(false);
  createEffect(on(() => props.cover, () => setFailed(false), { defer: true }));
  const box = () =>
    props.size === 'lg' ? 'h-24 w-[4.5rem] rounded-lg' : props.size === 'sm' ? 'h-11 w-8 rounded-md' : 'h-14 w-10 rounded-md';
  return (
    <Show
      when={props.cover && !failed()}
      fallback={
        <div class={`flex shrink-0 items-center justify-center bg-primary/15 text-primary ${box()} ${props.class ?? ''}`}>
          <Icon class={`fa-solid fa-gamepad ${props.size === 'lg' ? 'text-2xl' : 'text-base'}`} aria-hidden="true" />
        </div>
      }
    >
      <img
        src={props.cover}
        alt={t('activity.coverAlt', { name: props.name })}
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        draggable={false}
        onError={() => setFailed(true)}
        class={`shrink-0 bg-muted object-cover shadow-sm ${box()} ${props.class ?? ''}`}
      />
    </Show>
  );
};

const ActivityCard: Component<{ activity: Activity }> = (props) => {
  useActivityClock();
  const details = () => gameDetailsFor(props.activity.name) ?? undefined;
  const duration = createMemo(() => {
    const at = props.activity.started_at;
    if (!at) return '';
    return formatActivityDuration(now() - at, currentLanguage());
  });
  return (
    <div>
      <p class={`mb-1.5 ${appSectionLabel}`}>{t('activity.playingGame')}</p>
      <div class="flex items-center gap-3 rounded-lg border border-border/70 bg-muted/30 px-3 py-2.5">
        <GameCover name={props.activity.name} cover={details()?.cover} />
        <div class="min-w-0 flex-1">
          <p class="truncate text-sm font-semibold text-foreground" dir="auto">
            {props.activity.name}
          </p>
          <Show when={gameByline(details())}>
            {(line) => (
              <p class="mt-0.5 truncate text-xs text-muted-foreground" dir="auto">
                {line()}
              </p>
            )}
          </Show>
          <Show when={duration()}>
            <p class="mt-0.5 truncate text-xs text-muted-foreground">{t('activity.elapsed', { duration: duration() })}</p>
          </Show>
        </div>
      </div>
    </div>
  );
};

/** Album art from the instance's image proxy, or the music-note tile when there is none. */
export const SongArt: Component<{ song: ListeningActivity; size?: 'sm' | 'md'; class?: string }> = (props) => {
  const [failed, setFailed] = createSignal(false);
  createEffect(on(() => props.song.art, () => setFailed(false), { defer: true }));
  const box = () => (props.size === 'sm' ? 'size-10 rounded-md' : 'size-14 rounded-md');
  return (
    <Show
      when={props.song.art && !failed()}
      fallback={
        <div class={`flex shrink-0 items-center justify-center bg-primary/15 text-primary ${box()} ${props.class ?? ''}`}>
          <Icon class="fa-solid fa-music text-base" aria-hidden="true" />
        </div>
      }
    >
      <img
        src={props.song.art}
        alt={t('activity.artAlt', { name: props.song.album || props.song.name })}
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        draggable={false}
        onError={() => setFailed(true)}
        class={`shrink-0 bg-muted object-cover shadow-sm ${box()} ${props.class ?? ''}`}
      />
    </Show>
  );
};

/**
 * Where in the track they are, from when it started and when it ends: a bar with the time
 * played and the length. Ticks every second while shown. Nothing when the length is unknown.
 */
const TrackProgress: Component<{ song: ListeningActivity }> = (props) => {
  const [tick, setTick] = createSignal(Date.now());
  onMount(() => {
    const timer = setInterval(() => setTick(Date.now()), 1000);
    onCleanup(() => clearInterval(timer));
  });
  const span = () => {
    const a = props.song.started_at ?? 0;
    const b = props.song.ends_at ?? 0;
    return a && b > a ? { start: a, length: b - a } : null;
  };
  return (
    <Show when={span()}>
      {(sp) => {
        const played = () => Math.min(sp().length, Math.max(0, tick() - sp().start));
        return (
          <div class="mt-1.5">
            <div
              class="h-1 overflow-hidden rounded-full bg-muted"
              role="progressbar"
              aria-label={t('activity.trackProgress')}
              aria-valuemin={0}
              aria-valuemax={Math.round(sp().length / 1000)}
              aria-valuenow={Math.round(played() / 1000)}
              aria-valuetext={`${formatTrackTime(played())} / ${formatTrackTime(sp().length)}`}
            >
              <div class="h-full rounded-full bg-foreground/70" style={{ width: `${(played() / sp().length) * 100}%` }} />
            </div>
            <div class="mt-1 flex justify-between text-[11px] tabular-nums text-muted-foreground" dir="ltr">
              <span>{formatTrackTime(played())}</span>
              <span>{formatTrackTime(sp().length)}</span>
            </div>
          </div>
        );
      }}
    </Show>
  );
};

export const ListeningCard: Component<{ song: ListeningActivity }> = (props) => (
  <div>
    <p class={`mb-1.5 ${appSectionLabel}`}>
      <Show when={props.song.player} fallback={t('activity.listeningMusic')}>
        {(player) => <SentenceWithName sentence={(name) => t('activity.listening', { name })} name={player()} nameClass="" />}
      </Show>
    </p>
    <div class="flex items-center gap-3 rounded-lg border border-border/70 bg-muted/30 px-3 py-2.5">
      <SongArt song={props.song} />
      <div class="min-w-0 flex-1">
        <p class="truncate text-sm font-semibold text-foreground" dir="auto">
          {props.song.name}
        </p>
        <Show when={props.song.artist}>
          {(artist) => (
            <SentenceWithName
              sentence={(name) => t('activity.byArtist', { name })}
              name={artist()}
              nameClass=""
              class="mt-0.5 block truncate text-xs text-muted-foreground"
            />
          )}
        </Show>
        <Show when={props.song.album}>
          {(album) => (
            <SentenceWithName
              sentence={(name) => t('activity.onAlbum', { name })}
              name={album()}
              nameClass=""
              class="mt-0.5 block truncate text-xs text-muted-foreground"
            />
          )}
        </Show>
        <TrackProgress song={props.song} />
      </div>
    </div>
  </div>
);

/**
 * The activity block on a profile (popover and full modal): what the person is playing and for
 * how long, and what they are listening to. Read live from the presence store by user id - the
 * profile subject is a snapshot taken when the card opened and would freeze both the game and
 * the timer. Renders nothing when they are doing neither, or are offline or invisible.
 */
export const ProfileActivity: Component<{ userId: string | undefined; class?: string }> = (props) => {
  const activity = () => activityOf(props.userId);
  const song = () => listeningOf(props.userId);
  return (
    <Show when={activity() || song()}>
      <div class={`space-y-3 ${props.class ?? ''}`}>
        <Show when={activity()}>{(a) => <ActivityCard activity={a()} />}</Show>
        <Show when={song()}>{(s) => <ListeningCard song={s()} />}</Show>
      </div>
    </Show>
  );
};
