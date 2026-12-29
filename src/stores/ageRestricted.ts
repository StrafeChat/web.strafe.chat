import { createStore, reconcile } from 'solid-js/store';
import type { SpaceRoom } from '../api/spaces';
import { rememberedIds } from '../lib/rememberedIds';
import { auth } from './auth';
import { instance } from './instance';
import { settings } from './settings';
import { spaces } from './spaces';

/**
 * Age-restricted rooms: marked themselves, a marked room's threads, or every room of a marked
 * space. The server never sends one to somebody under 18, nor to anyone where the operator does
 * not have them; what is left for the client is asking an adult before the first one of a space
 * opens (stores/roomGates), and covering the pictures and videos in them.
 */

/** Spaces whose age-restricted rooms were opened here. */
const confirmed = rememberedIds('strafe-age-confirmed');
/** Covered media the reader asked to see, until the page is reloaded. */
const [revealed, setRevealed] = createStore<Record<string, true>>({});

export { revealed };
export const revealMedia = (id: string) => setRevealed(id, true);
export const confirmAge = confirmed.add;

export function clearAgeConfirmed(): void {
  confirmed.clear();
  setRevealed(reconcile({}));
}

/** This person is shown no age-restricted room, and can join no such space. */
export const ageKeepsOut = () => auth.user?.underage === true || !instance.ageRestricted;

export const spaceAgeRestricted = (spaceId: string | undefined) => spaces.spaces.find((s) => s.id === spaceId)?.age_restricted === true;

export function roomAgeRestricted(spaceId: string | undefined, room: SpaceRoom | null | undefined): boolean {
  if (!spaceId || !room) return false;
  if (room.age_restricted || spaceAgeRestricted(spaceId)) return true;
  if (!room.thread || !room.parent_id) return false;
  return spaces.spaceRoomsBySpaceId[spaceId]?.find((r) => r.id === room.parent_id)?.age_restricted === true;
}

/** The room waits for the reader to say they want to see it. */
export const needsAgeConfirmation = (spaceId: string | undefined, room: SpaceRoom | null | undefined) =>
  roomAgeRestricted(spaceId, room) && !confirmed.has(spaceId!);

/** The room's pictures and videos are covered until clicked. */
export const coversMedia = (spaceId: string | undefined, room: SpaceRoom | null | undefined) =>
  roomAgeRestricted(spaceId, room) && (settings.blurAgeRestricted || !confirmed.has(spaceId!));
