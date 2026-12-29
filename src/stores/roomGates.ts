import type { SpaceRoom } from '../api/spaces';
import { rememberedIds } from '../lib/rememberedIds';
import { clearAgeConfirmed, confirmAge, needsAgeConfirmation } from './ageRestricted';
import { spaces } from './spaces';

/** What a room says about itself before it opens: 'age' once for its space, 'spoiler' for itself. */
export type RoomGateKind = 'age' | 'spoiler';

/** Spoiler rooms opened here. */
const opened = rememberedIds('strafe-spoilers-opened');

/** The spoiler room a room is, or is a thread of. */
export function spoilerRoom(spaceId: string | undefined, room: SpaceRoom | null | undefined): SpaceRoom | null {
  if (!spaceId || !room) return null;
  if (room.spoiler) return room;
  if (!room.thread || !room.parent_id) return null;
  const parent = spaces.spaceRoomsBySpaceId[spaceId]?.find((r) => r.id === room.parent_id);
  return parent?.spoiler ? parent : null;
}

/** What stands before a room this person has not opened, if anything. Until it is passed nothing
 * said in the room is shown anywhere. */
export function roomGate(spaceId: string | undefined, room: SpaceRoom | null | undefined): RoomGateKind | null {
  if (needsAgeConfirmation(spaceId, room)) return 'age';
  const spoiler = spoilerRoom(spaceId, room);
  return spoiler && !opened.has(spoiler.id) ? 'spoiler' : null;
}

export function passGate(spaceId: string, room: SpaceRoom): void {
  if (roomGate(spaceId, room) === 'age') confirmAge(spaceId);
  else opened.add(spoilerRoom(spaceId, room)?.id ?? room.id);
}

/** Sign-out: what was opened is the leaving account's. */
export function clearRoomGates(): void {
  clearAgeConfirmed();
  opened.clear();
}
