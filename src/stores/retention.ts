import type { SpaceRoom } from '../api/spaces';
import { t } from '../i18n';
import { confirmDialog } from './confirmDialog';
import { spaces } from './spaces';

/** How long rooms keep their messages (rooms/retention.go in equinox). On a room 0 follows the space. */
export const RETENTION_KEEP = -1;
const CHOICES = [1, 3, 7, 14, 30, 60, 90, 180, 365];

/** After how many days this room's messages are deleted, 0 for never. A thread is as its room is; a
 * forum's posts, and so a thread in a forum, always stay. */
export function retentionDays(spaceId: string | undefined, room: SpaceRoom | null | undefined): number {
  if (!spaceId || !room) return 0;
  const of = room.thread ? spaces.spaceRoomsBySpaceId[spaceId]?.find((r) => r.id === room.parent_id) : room;
  if (!of || (of.type !== 3 && of.type !== 4)) return 0;
  const own = of.retention_days ?? 0;
  return own === 0 ? spaceRetentionDays(spaceId) : Math.max(own, 0);
}

export const spaceRetentionDays = (spaceId: string) => spaces.spaces.find((s) => s.id === spaceId)?.retention_days ?? 0;

/** What to choose from. A number of days set through the API that is not on the list is added to it. */
export function retentionOptions(current: number) {
  const days = current > 0 && !CHOICES.includes(current) ? [...CHOICES, current].sort((a, b) => a - b) : CHOICES;
  return days.map((n) => ({ value: String(n), label: t('retention.days', { count: n }) }));
}

/** Asks before a change that starts deleting, or deletes sooner. */
export function confirmRetention(from: number, to: number): Promise<boolean> {
  if (to <= 0 || (from > 0 && to >= from)) return Promise.resolve(true);
  return confirmDialog({
    title: t('retention.confirmTitle', { count: to }),
    body: t('retention.confirmBody'),
    confirmLabel: t('retention.confirm'),
    tone: 'danger',
  });
}
