import { api } from './client';
import type { UserSummary } from './spaces';

/** A member held to reading until then. */
export interface MemberTimeout {
  user_id: string;
  until: string;
  reason?: string;
  by?: string;
  by_user?: UserSummary;
}

const path = (spaceId: string, userId: string) => `/spaces/${spaceId}/members/${userId}/timeout`;

/** Who is timed out. All three require Time Out Members (or owner). */
export function listTimeouts(spaceId: string) {
  return api<MemberTimeout[]>(`/spaces/${spaceId}/timeouts`);
}

/** Time a member out for that many seconds from now, whether or not they are already. */
export function timeOutMember(spaceId: string, userId: string, duration: number, reason?: string) {
  return api<MemberTimeout>(path(spaceId, userId), { method: 'PUT', json: { duration, ...(reason ? { reason } : {}) } });
}

export function endTimeout(spaceId: string, userId: string) {
  return api<void>(path(spaceId, userId), { method: 'DELETE' });
}
