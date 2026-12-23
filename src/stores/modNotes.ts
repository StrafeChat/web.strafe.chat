import { createSignal } from 'solid-js';
import { getModNoteCounts } from '../api/modNotes';

/** Whose notes the Moderator notes dialog (mounted once in AppShell) is showing. */
export interface ModNotesRequest {
  spaceId: string;
  userId: string;
  /** For someone who is not in the member list any more. */
  name?: string;
}

export const [modNotesRequest, setModNotesRequest] = createSignal<ModNotesRequest | null>(null);

// Counts for the space whose settings are open. Nothing announces a note, so they are
// fetched each time a page that shows them opens; the dialog corrects its own changes.
const [counts, setCounts] = createSignal<{ spaceId: string; byUser: Record<string, number> }>({ spaceId: '', byUser: {} });

export function modNoteCount(spaceId: string, userId: string): number {
  const c = counts();
  return c.spaceId === spaceId ? (c.byUser[userId] ?? 0) : 0;
}

export function loadModNoteCounts(spaceId: string): void {
  // The counts are a hint; without them the notes themselves still open.
  void getModNoteCounts(spaceId)
    .then((byUser) => setCounts({ spaceId, byUser }))
    .catch(() => undefined);
}

export function setModNoteCount(spaceId: string, userId: string, n: number): void {
  setCounts((c) => (c.spaceId === spaceId ? { spaceId, byUser: { ...c.byUser, [userId]: n } } : c));
}
