import { api } from './client';

/** What a banned person may know about their own ban; never the moderators' reason. */
export interface OwnBan {
  banned: boolean;
  since?: string;
  /** When it ends by itself; absent for a ban that stays. */
  until?: string;
  /** Absent until they appeal. An accepted appeal is a lifted ban. */
  appeal?: 'open' | 'denied';
  appeal_at?: string;
}

/** The server's cap (spaces.MaxBanAppealRunes). */
export const MAX_BAN_APPEAL = 1000;

/** How the ban endpoints name a space, so a space whose mirror is gone still resolves. */
export function spaceRef(space: { id: string; federation?: { origin_domain: string; origin_id: string } | null }): string {
  const f = space.federation;
  return f?.origin_domain ? `${f.origin_id}@${f.origin_domain}` : space.id;
}

export function getOwnBan(ref: string) {
  return api<OwnBan>(`/spaces/${encodeURIComponent(ref)}/bans/@me`);
}

export function appealBan(ref: string, text: string) {
  return api<OwnBan>(`/spaces/${encodeURIComponent(ref)}/bans/@me/appeal`, { method: 'POST', json: { text } });
}

/** Turn down the open appeal on a ban. Requires Ban Members (or owner). */
export function denyBanAppeal(spaceId: string, userId: string) {
  return api<void>(`/spaces/${spaceId}/bans/${userId}/appeal/deny`, { method: 'POST' });
}
