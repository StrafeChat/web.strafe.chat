/**
 * Game activity ("Playing X") - the parts every client shares: the shape, how a name from the
 * wire is made safe to show, and how long someone has been playing.
 *
 * Plain TypeScript with no Solid or JSX, so the mobile app (which runs the web client's stores
 * but draws its own UI) can use the same rules.
 *
 * A name comes from another person's desktop app, possibly through another instance, so it is
 * untrusted text: the server already cleans it, and this cleans it again. It is always shown as
 * plain text inside a <bdi> (or dir="auto"), never as markdown, emoji, mentions or a link.
 */

/** What someone is doing. v1 knows one type. */
export interface Activity {
  type: 'playing';
  /** The game's name, 1..128 code points after cleaning. */
  name: string;
  /** Unix ms the game started, when known. */
  started_at?: number;
}

/** Longest name, counted in code points (the server counts runes, which is the same). */
export const ACTIVITY_NAME_MAX = 128;

// Never allowed anywhere: control characters, the line and paragraph separators (they break
// the line), and the bidi embeddings, overrides and isolates (they reverse how the text after
// them reads). Joiners (U+200D) and variation selectors (U+FE0F) stay: emoji need them.
const FORBIDDEN = /[\p{Cc}\u2028\u2029\u202A-\u202E\u2066-\u2069]/gu;
// Something that renders: not a space, an invisible format character, a lone combining mark,
// or one of the letters that draw as nothing (Hangul fillers, the blank braille pattern).
const VISIBLE = /[^\s\p{Cf}\p{Mn}\p{Me}\u115F\u1160\u3164\uFFA0\u2800]/u;

/**
 * A game name cleaned the way the server cleans it: forbidden characters removed, runs of
 * whitespace collapsed to one space, trimmed, at most `ACTIVITY_NAME_MAX` code points. Null
 * when nothing visible is left. Also what the Settings page checks a rename against.
 */
export function cleanActivityName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const s = raw.replace(FORBIDDEN, '').replace(/\s+/gu, ' ').trim();
  if (!s || !VISIBLE.test(s)) return null;
  const points = [...s];
  return points.length > ACTIVITY_NAME_MAX ? points.slice(0, ACTIVITY_NAME_MAX).join('').trim() : s;
}

/** Whether a name typed by the person is one the shell and the server will take as it is. */
export function validActivityName(raw: string): boolean {
  const s = raw.replace(FORBIDDEN, '').replace(/\s+/gu, ' ').trim();
  return !!s && VISIBLE.test(s) && [...s].length <= ACTIVITY_NAME_MAX;
}

/**
 * The `activities` of a presence payload as this client keeps them: the first well-formed
 * entry only (one activity at a time), or undefined when there is none. Anything malformed is
 * dropped rather than shown.
 */
export function normalizeActivities(raw: unknown): Activity[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const o = item as Record<string, unknown>;
    if (o.type !== 'playing') continue;
    const name = cleanActivityName(o.name);
    if (!name) continue;
    const at = typeof o.started_at === 'number' && Number.isFinite(o.started_at) && o.started_at > 0 ? Math.floor(o.started_at) : 0;
    return [at ? { type: 'playing', name, started_at: at } : { type: 'playing', name }];
  }
  return undefined;
}

/** Same activity (type, name and start), so an unchanged one is not written again. */
export function sameActivity(a: Activity | null | undefined, b: Activity | null | undefined): boolean {
  if (!a || !b) return !a && !b;
  return a.type === b.type && a.name === b.name && (a.started_at ?? 0) === (b.started_at ?? 0);
}

export function sameActivities(a: Activity[] | undefined, b: Activity[] | undefined): boolean {
  const la = a?.length ?? 0;
  const lb = b?.length ?? 0;
  if (la !== lb) return false;
  for (let i = 0; i < la; i += 1) if (!sameActivity(a![i], b![i])) return false;
  return true;
}

/**
 * How long someone has been playing, in the reader's language: "1 hr 2 min", "45 min".
 * Whole minutes, at least one (a game started seconds ago reads "1 min", not "0 min"); hours
 * from sixty minutes on. A sender's clock running ahead of ours never makes it negative.
 *
 * Built from `Intl.NumberFormat` unit styles so no plural keys are needed. Where an engine
 * lacks unit formatting - it throws, or quietly formats a bare number (some embedded engines
 * ignore options they do not know) - it falls back to "h:mm".
 */
export function formatActivityDuration(elapsedMs: number, locale: string): string {
  const total = Math.max(1, Math.floor((Number.isFinite(elapsedMs) ? Math.max(0, elapsedMs) : 0) / 60_000));
  const hours = Math.floor(total / 60);
  const minutes = total % 60;
  try {
    const parts: string[] = [];
    if (hours > 0) parts.push(formatUnit(locale, 'hour', hours));
    if (minutes > 0 || hours === 0) parts.push(formatUnit(locale, 'minute', minutes));
    if (parts.length < 2) return parts[0];
    try {
      return new Intl.ListFormat(locale, { type: 'unit', style: 'narrow' }).format(parts);
    } catch {
      return parts.join(' ');
    }
  } catch {
    return `${hours}:${String(minutes).padStart(2, '0')}`;
  }
}

/** "2 hr", "5 min" - or a throw when the engine cannot put a unit on a number. */
function formatUnit(locale: string, unit: 'hour' | 'minute', n: number): string {
  const s = new Intl.NumberFormat(locale, { style: 'unit', unit, unitDisplay: 'short' }).format(n);
  if (s === new Intl.NumberFormat(locale).format(n)) throw new RangeError('no unit formatting');
  return s;
}

/**
 * What someone is listening to, from their desktop app's media detection (a presence's
 * `listening`, beside the game in `activities`). Kept apart from `activities` on the wire so a
 * client or instance from before it, which reads `activities[0]` as "Playing X", never shows a
 * song as a game.
 *
 * Every text field is untrusted the same way a game's name is, and is shown as plain text.
 * `art` is the instance's image-proxy address for the cover, never the cover's own host: the
 * server only signs covers from known music hosts and never relays them to other instances.
 */
export interface ListeningActivity {
  type: 'listening';
  /** The track's title. */
  name: string;
  artist?: string;
  album?: string;
  /** The app playing it ("Spotify", "Music"). */
  player?: string;
  /** Cover art through the instance's image proxy. */
  art?: string;
  /** Unix ms the track started (now minus its position). */
  started_at?: number;
  /** Unix ms the track ends, when its length is known. */
  ends_at?: number;
}

/** Longest player name, in code points. */
export const LISTENING_PLAYER_MAX = 32;

function cleanText(raw: unknown, max: number): string | undefined {
  const s = cleanActivityName(raw);
  if (!s) return undefined;
  const points = [...s];
  return points.length > max ? points.slice(0, max).join('').trim() : s;
}

function unixMs(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0;
}

/**
 * A presence's `listening` as this client keeps it, or undefined when it is absent or
 * malformed. Optional fields that do not pass are dropped, not the whole song. `art` must be
 * an https address (the server hands out the proxy's); an end before the start is dropped.
 */
export function normalizeListening(raw: unknown): ListeningActivity | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const o = raw as Record<string, unknown>;
  if (o.type !== 'listening') return undefined;
  const name = cleanActivityName(o.name);
  if (!name) return undefined;
  const out: ListeningActivity = { type: 'listening', name };
  const artist = cleanText(o.artist, ACTIVITY_NAME_MAX);
  if (artist) out.artist = artist;
  const album = cleanText(o.album, ACTIVITY_NAME_MAX);
  if (album) out.album = album;
  const player = cleanText(o.player, LISTENING_PLAYER_MAX);
  if (player) out.player = player;
  if (typeof o.art === 'string' && o.art.length <= 2048 && /^https:\/\/[^\s]+$/i.test(o.art)) out.art = o.art;
  const start = unixMs(o.started_at);
  if (start) out.started_at = start;
  const end = unixMs(o.ends_at);
  if (end && start && end > start) out.ends_at = end;
  return out;
}

/** Same song, every field. */
export function sameListening(a: ListeningActivity | null | undefined, b: ListeningActivity | null | undefined): boolean {
  if (!a || !b) return !a && !b;
  return (
    a.name === b.name &&
    a.artist === b.artist &&
    a.album === b.album &&
    a.player === b.player &&
    a.art === b.art &&
    (a.started_at ?? 0) === (b.started_at ?? 0) &&
    (a.ends_at ?? 0) === (b.ends_at ?? 0)
  );
}

/** "3:07" (or "1:02:03"), for a track's position and length. Never negative. */
export function formatTrackTime(ms: number): string {
  const total = Math.max(0, Math.floor((Number.isFinite(ms) ? ms : 0) / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}
