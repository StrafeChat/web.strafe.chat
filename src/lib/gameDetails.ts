/**
 * Game details and recent activity - the parts every client shares: the shapes, how what the
 * server sends is checked before it is shown, and the "2 hours ago" wording.
 *
 * Plain TypeScript with no Solid or JSX, so the mobile app can use the same rules.
 *
 * Details come from IGDB through the instance: text is shown as plain text, the cover loads
 * only from the instance's image proxy (never IGDB's CDN), and the one outside link is the
 * game's IGDB page, which credits where the details came from.
 */
import { cleanActivityName } from './activity';
import { resolveProxyUrl } from './embeds/messageEmbeds';

export interface GameDetails {
  igdbId: number;
  name: string;
  summary?: string;
  /** The game's page on igdb.com. */
  url?: string;
  releaseYear?: number;
  genres: string[];
  platforms: string[];
  developers: string[];
  /** Where to load the cover from: the instance's image proxy. */
  cover?: string;
}

/** One game in someone's recent activity (unix ms). */
export interface RecentGame {
  name: string;
  startedAt: number;
  lastPlayedAt: number;
  game?: GameDetails;
}

const FORBIDDEN = /[\p{Cc}\u2028\u2029\u202A-\u202E\u2066-\u2069]/gu;

function text(raw: unknown, max: number, multiline = false): string | undefined {
  if (typeof raw !== 'string') return undefined;
  let s = raw.replace(/\r\n/g, '\n');
  s = multiline
    ? s.split('\n').map((line) => line.replace(FORBIDDEN, '')).join('\n')
    : s.replace(FORBIDDEN, ' ').replace(/\s+/gu, ' ');
  s = s.trim();
  if (!s) return undefined;
  const points = [...s];
  return points.length > max ? `${points.slice(0, max).join('').trimEnd()}…` : s;
}

function list(raw: unknown, max: number): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const v of raw) {
    const s = text(v, 64);
    if (s && !out.includes(s)) out.push(s);
    if (out.length >= max) break;
  }
  return out;
}

/** The IGDB page link, only when it is one. */
function igdbUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' && u.hostname === 'www.igdb.com' && u.pathname.startsWith('/games/') ? u.href : undefined;
  } catch {
    return undefined;
  }
}

/** A details object from the server, or null when it is not one. */
export function normalizeGameDetails(raw: unknown): GameDetails | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  const name = text(o.name, 128);
  const igdbId = typeof o.igdb_id === 'number' && Number.isFinite(o.igdb_id) ? o.igdb_id : 0;
  if (!name || !igdbId) return null;
  const year = typeof o.release_year === 'number' && o.release_year > 1950 && o.release_year < 2200 ? Math.floor(o.release_year) : undefined;
  return {
    igdbId,
    name,
    summary: text(o.summary, 600, true),
    url: igdbUrl(o.url),
    releaseYear: year,
    genres: list(o.genres, 4),
    platforms: list(o.platforms, 6),
    developers: list(o.developers, 2),
    cover: typeof o.cover === 'string' ? resolveProxyUrl(o.cover) : undefined,
  };
}

/** A recent-activity list from the server: well-formed entries, most recent first. */
export function normalizeRecentGames(raw: unknown): RecentGame[] {
  if (!Array.isArray(raw)) return [];
  const out: RecentGame[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const o = item as Record<string, unknown>;
    const name = cleanActivityName(o.name);
    const last = typeof o.last_played_at === 'number' && Number.isFinite(o.last_played_at) ? o.last_played_at : 0;
    if (!name || last <= 0) continue;
    let started = typeof o.started_at === 'number' && Number.isFinite(o.started_at) ? o.started_at : last;
    if (started <= 0 || started > last) started = last;
    out.push({ name, startedAt: started, lastPlayedAt: last, game: normalizeGameDetails(o.game) ?? undefined });
  }
  out.sort((a, b) => b.lastPlayedAt - a.lastPlayedAt);
  return out.slice(0, 20);
}

/** "3 hours ago", "yesterday" in the reader's language. */
export function formatPlayedAgo(atMs: number, nowMs: number, locale: string): string {
  const diff = Math.max(0, nowMs - atMs);
  const minutes = Math.floor(diff / 60_000);
  let rtf: Intl.RelativeTimeFormat;
  try {
    rtf = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
  } catch {
    rtf = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
  }
  if (minutes < 60) return rtf.format(-Math.max(1, minutes), 'minute');
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return rtf.format(-hours, 'hour');
  return rtf.format(-Math.floor(hours / 24), 'day');
}

/** The short line under a game's name: "Developer · 2020 · RPG, Action". */
export function gameByline(d: GameDetails | undefined | null): string {
  if (!d) return '';
  const parts: string[] = [];
  if (d.developers[0]) parts.push(d.developers[0]);
  if (d.releaseYear) parts.push(String(d.releaseYear));
  if (d.genres.length) parts.push(d.genres.slice(0, 2).join(', '));
  return parts.join(' · ');
}
