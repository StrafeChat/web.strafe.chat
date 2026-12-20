import { api } from './client';

/**
 * Game details (IGDB, looked up by the instance - the browser never talks to IGDB, and covers
 * come through the instance's image proxy) and recent activity (the games someone played in
 * the last 14 days, kept only when they turned it on). Parse what comes back with
 * `lib/gameDetails.ts` before showing it.
 */

/** POST /games/lookup: details per name, null when IGDB has no such game; a name left out
 * could not be answered this time. */
export function lookupGames(names: string[]) {
  return api<{ games: Record<string, unknown> }>('/games/lookup', { method: 'POST', json: { names } });
}

export interface WireRecentActivity {
  games: unknown[];
}

/** GET /users/:id/recent-activity: empty when the caller may not see it, or it is off. */
export function getRecentActivity(userId: string) {
  return api<WireRecentActivity>(`/users/${encodeURIComponent(userId)}/recent-activity`);
}

/** GET /users/@me/recent-activity: the switch, and the list whether or not anyone sees it. */
export function getMyRecentActivity() {
  return api<WireRecentActivity & { enabled: boolean }>('/users/@me/recent-activity');
}

/** PATCH /users/@me/recent-activity: on, or off (which deletes the list). */
export function setRecentActivityEnabled(enabled: boolean) {
  return api<WireRecentActivity & { enabled: boolean }>('/users/@me/recent-activity', { method: 'PATCH', json: { enabled } });
}

/** DELETE /users/@me/recent-activity: one game, or every game when no name is given. */
export function removeRecentActivity(name?: string) {
  const q = name ? `?${new URLSearchParams({ name }).toString()}` : '';
  return api<void>(`/users/@me/recent-activity${q}`, { method: 'DELETE' });
}
