/**
 * What this device reports the user is playing (desktop app, main window only).
 *
 * The shell recognises the game and says what to share - after the person's hides and renames,
 * and only while sharing is on for the account signed in now (it is off until they turn it on in
 * Settings > Activity). This module forwards that to the gateway as `op 9`, on this socket only:
 * the instance keeps it in its short-lived cache and drops it when the socket goes.
 *
 * It sends nothing while:
 * - the instance does not take activities (`features.activities` on GET /),
 * - our own status is invisible (a clear goes out on the switch, and the game again on the
 *   way back; the status menu applies either only once the server has it, so the gateway
 *   never fans this out with the old status). Only invisible: an unknown or "offline" own
 *   status is this client not knowing yet, and the server strips the activity from what
 *   others see while we look offline anyway,
 * - this page is not the desktop account the shell has signed in - the accounts file's
 *   active account and the one the shell's state is for must both be this page's own, and
 *   an account switch stops it at once (around a switch the shell already shares for the
 *   next account, and passing that on here would link the two),
 * - sharing is off for this account.
 *
 * The song playing now (Settings > Activity, "Share what I'm listening to") goes beside the
 * game, under the same conditions plus `features.listening`: an instance from before it
 * refuses a report with a song in it, and would then take no game either. Its own switch,
 * also off until turned on per account.
 *
 * Started once, from installAppWideIndicators() in desktop/boot.ts - never from a popup, which
 * runs the whole client with its own socket, and never on mobile (that boot is overridden).
 * Nothing else imports it. There is no logout hook: signing out closes the socket, and the
 * server forgets the report with it.
 */

import { createEffect, createMemo, createRoot, createSignal, on, untrack } from 'solid-js';
import { stargate } from './stargate';
import { instance } from './instance';
import { auth } from './auth';
import { selfStatus } from './presence';
import { sendActivity } from '../services/stargate/client';
import { activeDesktopAccountId, desktopAccountsSaved, desktopAccountSwitching, pageDesktopAccountId } from '../desktop/accounts';
import {
  gamesAvailable,
  gamesGetState,
  musicAvailable,
  musicGetState,
  onActivityChanged,
  onListeningChanged,
  type GameActivity,
  type ListeningTrack,
} from '../desktop/native';
import { cleanActivityName, normalizeListening, sameListening, type ListeningActivity } from '../lib/activity';
import type { ActivityReport } from '../services/stargate/client';

let started = false;

function sameGame(a: GameActivity | null | undefined, b: GameActivity | null | undefined): boolean {
  if (!a || !b) return !a && !b;
  return a.name === b.name && a.started_at === b.started_at;
}

/** The shell's value, made safe to send (the server cleans it again). */
function cleanGame(v: GameActivity | null): GameActivity | null {
  if (!v) return null;
  const name = cleanActivityName(v.name);
  return name ? { name, started_at: v.started_at } : null;
}

export function startActivityReporting(): void {
  if (started) return;
  started = true;
  const no = () => false;
  void Promise.all([gamesAvailable().catch(no), musicAvailable().catch(no)]).then(([games, music]) => {
    if (games || music) install(games, music);
  });
}

/** The shell's track as the song op 9 carries (the server cleans it again and proxies the art). */
function toSong(t: ListeningTrack | null): ListeningActivity | null {
  if (!t) return null;
  const ends = t.ends_at && t.started_at && t.ends_at > t.started_at ? t.ends_at : 0;
  return (
    normalizeListening({
      type: 'listening',
      name: t.title,
      artist: t.artist,
      album: t.album,
      player: t.player,
      art: t.art_url || undefined,
      started_at: t.started_at || undefined,
      ends_at: ends || undefined,
    }) ?? null
  );
}

/**
 * The song half: the same pull-and-follow as the game half, against the music commands.
 * Returns what this page may share now (already gated on account and switch), or null.
 */
function followMusic(): () => ListeningActivity | null {
  const [detected, setDetected] = createSignal<ListeningActivity | null>(null, { equals: sameListening });
  const [share, setShare] = createSignal(false);
  const [shellAccount, setShellAccount] = createSignal<string | null>(null);
  let eventSeq = 0;
  let pullSeq = 0;

  const pull = () => {
    const events = eventSeq;
    const mine = ++pullSeq;
    void musicGetState()
      .then((s) => {
        if (mine !== pullSeq) return;
        setShare(s.share);
        setShellAccount(s.account);
        if (events !== eventSeq) return;
        setDetected(s.share ? toSong(s.current) : null);
      })
      .catch(() => undefined);
  };

  void onListeningChanged((t) => {
    eventSeq += 1;
    setDetected(toSong(t));
    if (t && (!untrack(share) || untrack(shellAccount) !== untrack(pageDesktopAccountId))) pull();
  }).catch((e) => console.warn('[activity] could not follow the shell (music)', e));

  pull();
  createEffect(
    on(
      activeDesktopAccountId,
      () => {
        queueMicrotask(() => void desktopAccountsSaved().then(pull));
      },
      { defer: true },
    ),
  );
  createEffect(
    on(
      () => stargate.ready,
      (ready) => {
        if (ready) pull();
      },
      { defer: true },
    ),
  );

  // eslint-disable-next-line solid/reactivity -- read only inside install()'s wantedSong memo
  return () => {
    const me = pageDesktopAccountId();
    if (!me || shellAccount() !== me || !share()) return null;
    return detected();
  };
}

function install(gamesOk: boolean, musicOk: boolean): void {
  createRoot(() => {
    // What the shell says to share now, and whether sharing is on for the account signed in.
    // Events are not buffered, so the state is pulled at start and after every READY too.
    const [detected, setDetected] = createSignal<GameActivity | null>(null, { equals: sameGame });
    const [share, setShare] = createSignal(false);
    // The account the shell's `share` and game are for (its own idea of who is signed in).
    const [shellAccount, setShellAccount] = createSignal<string | null>(null);
    // Bumped by every event, so a pull that an event overtook does not undo it; and only the
    // newest pull's answer counts.
    let eventSeq = 0;
    let pullSeq = 0;

    const pull = () => {
      if (!gamesOk) return;
      const events = eventSeq;
      const mine = ++pullSeq;
      void gamesGetState()
        .then((s) => {
          if (mine !== pullSeq) return;
          setShare(s.share);
          setShellAccount(s.account);
          if (events !== eventSeq) return;
          setDetected(s.share && s.current ? cleanGame({ name: s.current.name, started_at: s.current.started_at }) : null);
        })
        .catch(() => undefined);
    };

    if (gamesOk) void onActivityChanged((a) => {
      eventSeq += 1;
      setDetected(cleanGame(a));
      // A game while we believe sharing is off, or is for another account: it was just
      // turned on (in Settings, or for this account), or the shell has moved to another
      // account - ask the shell rather than assume, so nothing goes out for an account that
      // is not listed or is not this page's.
      if (a && (!untrack(share) || untrack(shellAccount) !== untrack(pageDesktopAccountId))) pull();
    }).catch((e) => console.warn('[activity] could not follow the shell', e));

    pull();

    // The active account changed (signed in, or the file caught up with this page): the shell
    // hears of it from the save, so ask again once that is written.
    createEffect(
      on(
        activeDesktopAccountId,
        () => {
          queueMicrotask(() => void desktopAccountsSaved().then(pull));
        },
        { defer: true },
      ),
    );

    const musicNow = musicOk ? followMusic() : () => null;

    // Whether this page may report anything at all now (instance, account, status).
    const reporting = () => {
      if (!instance.activitiesEnabled) return false;
      if (!auth.user || desktopAccountSwitching()) return false;
      const me = pageDesktopAccountId();
      if (!me || activeDesktopAccountId() !== me) return false;
      return selfStatus() !== 'invisible';
    };

    const wanted = createMemo<GameActivity | null>(
      () => {
        if (!reporting()) return null;
        if (shellAccount() !== pageDesktopAccountId() || !share()) return null;
        return detected();
      },
      null,
      { equals: sameGame },
    );

    const wantedSong = createMemo<ListeningActivity | null>(
      () => (reporting() && instance.listeningEnabled ? musicNow() : null),
      null,
      { equals: sameListening },
    );

    // What this socket has been told: undefined = nothing yet (a new socket holds no report).
    let sent: GameActivity | null | undefined;
    let sentSong: ListeningActivity | null = null;

    createEffect(
      on(
        () => stargate.ready,
        (ready) => {
          if (!ready) {
            sent = undefined;
            sentSong = null;
            return;
          }
          pull();
        },
      ),
    );

    // READY flips `ready` before its payload is applied (our own status among it), so the
    // decision waits for the end of the task that changed something: it then sees the
    // status READY brought, not the one from before the reconnect.
    let queued = false;
    const flush = () => {
      queued = false;
      if (!stargate.ready) return;
      const want = wanted();
      const song = wantedSong();
      if (sent === undefined && want === null && song === null) {
        sent = null;
        sentSong = null;
        return;
      }
      if (sent !== undefined && sameGame(sent, want) && sameListening(sentSong, song)) return;
      // op 9 is the whole state: a type left out is cleared, so both always go together.
      const report: ActivityReport[] = [];
      if (want) report.push({ type: 'playing', name: want.name, ...(want.started_at ? { started_at: want.started_at } : {}) });
      if (song) report.push(song);
      const ok = sendActivity(report.length ? report : null);
      if (ok) {
        sent = want;
        sentSong = song;
      }
    };
    createEffect(() => {
      void stargate.ready;
      void wanted();
      void wantedSong();
      if (queued) return;
      queued = true;
      queueMicrotask(() => untrack(flush));
    });
  });
}
