import { api } from './client';
import type { UserSummary } from './spaces';

/** A moderator's private note on a person in a space. */
export interface ModNote {
  id: string;
  text: string;
  author_id: string;
  author?: UserSummary;
  created_at: string;
  /** Whether you may delete it: your own, or anyone's with Manage Space. */
  deletable: boolean;
}

/** The server's cap (spaces.MaxMemberNoteRunes). */
export const MAX_MOD_NOTE = 1000;

const path = (spaceId: string, userId: string) => `/spaces/${spaceId}/members/${userId}/notes`;

/** Oldest first. Requires Kick or Ban Members and a rank above the person. */
export function listModNotes(spaceId: string, userId: string) {
  return api<ModNote[]>(path(spaceId, userId));
}

export function addModNote(spaceId: string, userId: string, text: string) {
  return api<ModNote>(path(spaceId, userId), { method: 'POST', json: { text } });
}

export function deleteModNote(spaceId: string, userId: string, noteId: string) {
  return api<void>(`${path(spaceId, userId)}/${noteId}`, { method: 'DELETE' });
}

/** How many notes each person has, for those whose notes you may read. */
export function getModNoteCounts(spaceId: string) {
  return api<Record<string, number>>(`/spaces/${spaceId}/notes`);
}
