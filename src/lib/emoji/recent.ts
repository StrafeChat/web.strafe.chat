/**
 * The emoji picker's "Recently used" row: 'u:<unicode>' and 'c:<custom emoji id>' keys, newest
 * first, kept in localStorage. Its own module so signing out can clear it without the auth
 * store reaching into a component.
 */
import { createSignal } from 'solid-js';

/** Bumped on every change, so readers that track it (the hover bar's quick reactions) update. */
const [recentVersion, setRecentVersion] = createSignal(0);

const RECENT_KEY = 'strafe_emoji_recent';
const RECENT_MAX = 32;

export function loadRecentEmoji(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_KEY);
    const list = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string').slice(0, RECENT_MAX) : [];
  } catch {
    return [];
  }
}

export function pushRecentEmoji(key: string): void {
  try {
    const next = [key, ...loadRecentEmoji().filter((k) => k !== key)].slice(0, RECENT_MAX);
    localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  setRecentVersion((v) => v + 1);
}

/** Sign-out: the custom emoji in it come from the spaces of the account that is leaving. */
export function clearRecentEmoji(): void {
  try {
    localStorage.removeItem(RECENT_KEY);
  } catch {
    // ignore
  }
  setRecentVersion((v) => v + 1);
}

/** Until three have been used, Discord's own defaults fill the row. */
// The hover bar shows the first three; the phone's message sheet has room for six.
const QUICK_DEFAULTS = ['👍', '❤️', '😂', '😮', '😢', '🔥'];

/**
 * The hover bar's quick reactions: the `n` most recently used, as reaction keys (a Unicode
 * emoji, or `custom:<id>`), topped up with defaults. `allowCustom` decides per custom emoji id
 * (only the room's own space's emoji without Use External Emojis). Tracks changes.
 */
export function quickReactionKeys(n: number, allowCustom: (id: string) => boolean): string[] {
  recentVersion();
  const out: string[] = [];
  for (const key of loadRecentEmoji()) {
    if (out.length >= n) break;
    if (key.startsWith('u:')) out.push(key.slice(2));
    else if (key.startsWith('c:') && allowCustom(key.slice(2))) out.push(`custom:${key.slice(2)}`);
  }
  for (const d of QUICK_DEFAULTS) if (out.length < n && !out.includes(d)) out.push(d);
  return out;
}
