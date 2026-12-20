/**
 * Game details by name, for every surface that shows what someone plays. Asked of the
 * instance in batches (one POST /games/lookup per tick, up to 20 names), kept for the session:
 * a found game and a name IGDB does not know alike, so a name is asked about once. A name the
 * instance could not answer (IGDB down, or the request's share of lookups ran out) is asked
 * about again a minute later, when something shows it.
 *
 * Nothing is asked when the instance has no game details (`features.game_details`).
 */
import { createStore } from 'solid-js/store';
import { lookupGames } from '../api/games';
import { normalizeGameDetails, type GameDetails } from '../lib/gameDetails';
import { instance } from './instance';

const BATCH = 20;
const RETRY_MS = 60_000;

/** name -> details, null for "no such game"; absent while unknown. */
const [known, setKnown] = createStore<Record<string, GameDetails | null>>({});
const pending = new Set<string>();
const inflight = new Set<string>();
const failedAt = new Map<string, number>();
let scheduled = false;

function flush(): void {
  scheduled = false;
  if (!instance.gameDetails) {
    pending.clear();
    return;
  }
  const names = [...pending].slice(0, BATCH);
  for (const n of names) {
    pending.delete(n);
    inflight.add(n);
  }
  if (pending.size) schedule();
  if (!names.length) return;
  lookupGames(names)
    .then((res) => {
      const games = res?.games && typeof res.games === 'object' ? res.games : {};
      for (const n of names) {
        if (Object.prototype.hasOwnProperty.call(games, n)) {
          const raw = (games as Record<string, unknown>)[n];
          setKnown(n, raw === null ? null : normalizeGameDetails(raw));
          failedAt.delete(n);
        } else {
          failedAt.set(n, Date.now());
        }
      }
    })
    .catch(() => {
      const now = Date.now();
      for (const n of names) failedAt.set(n, now);
    })
    .finally(() => {
      for (const n of names) inflight.delete(n);
    });
}

function schedule(): void {
  if (scheduled) return;
  scheduled = true;
  queueMicrotask(flush);
}

/** Ask about a name unless it is known, on its way, or failed less than a minute ago. */
export function requestGameDetails(name: string | undefined | null): void {
  if (!name || !instance.gameDetails) return;
  if (name in known || inflight.has(name) || pending.has(name)) return;
  const failed = failedAt.get(name);
  if (failed && Date.now() - failed < RETRY_MS) return;
  pending.add(name);
  schedule();
}

/** What is known about a game (reactive): details, null for none, undefined while unknown.
 * Reading it asks for it. */
export function gameDetailsFor(name: string | undefined | null): GameDetails | null | undefined {
  if (!name) return undefined;
  const v = known[name];
  if (v === undefined) requestGameDetails(name);
  return v;
}

/** Details a recent-activity answer already carried, so they need no lookup of their own. */
export function primeGameDetails(name: string, details: GameDetails | undefined): void {
  if (details && known[name] === undefined) setKnown(name, details);
}
