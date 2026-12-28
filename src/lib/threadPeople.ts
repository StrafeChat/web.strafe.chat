import type { SpaceRoom, ThreadInfo } from '../api/spaces';
import { auth } from '../stores/auth';
import type { ContextMenuItem } from '../stores/contextMenu';
import { spaceMembers } from '../stores/spaceMembers';
import { spaceRoles, spaces } from '../stores/spaces';
import { openThreadPeople } from '../stores/threadPeopleDialog';
import { ownTimeoutIn } from '../stores/timeouts';
import { t } from '../i18n';
import { channelOverridesSource, effectiveChannelPermissionsForMember, hasPerm, PermManageThreads } from './spacePermissions';

/** Whether the viewer holds Manage Threads in the room a thread is in. */
export function managesThread(spaceId: string, thread: SpaceRoom | undefined): boolean {
  const uid = auth.user?.id;
  const space = spaces.spaces.find((s) => s.id === spaceId);
  const roles = spaceRoles(spaceId);
  const { overrides, userOverrides } = channelOverridesSource(thread, spaces.spaceRoomsBySpaceId[spaceId]);
  if (!uid || !space || !roles || !overrides) return false;
  const mask = effectiveChannelPermissionsForMember({
    memberUserId: uid,
    ownerId: space.owner_id,
    everyoneRoleId: space.everyone_role_id,
    memberRoleIds: spaceMembers.bySpaceId[spaceId]?.find((m) => m.id === uid)?.roles,
    roles,
    overrides,
    userOverrides,
    timedOutUntil: space.timed_out_until,
  });
  return mask !== null && hasPerm(mask, PermManageThreads);
}

/** Whether the viewer may add people to a thread, as the server decides it (threads.AddMember):
 * Manage Threads, or being in it - unless it is private and its members may not add others.
 * Nobody is added to an archived thread. */
export function canAddToThread(thread: ThreadInfo | undefined, manages: boolean, timedOut = false): boolean {
  if (!thread || thread.archived || timedOut) return false;
  return manages || (thread.joined && (!thread.private || thread.invitable));
}

/** Whether the viewer may remove others: Manage Threads, or having started the thread. */
export function canRemoveFromThread(thread: ThreadInfo | undefined, manages: boolean, timedOut = false): boolean {
  return !!thread && !timedOut && (manages || (!!auth.user?.id && thread.owner_id === auth.user.id));
}

/** The entry in a thread's menus: adding people, or only seeing who is in it. */
export function threadPeopleItem(spaceId: string, room: SpaceRoom): ContextMenuItem {
  const add = canAddToThread(room.thread, managesThread(spaceId, room), !!ownTimeoutIn(spaceId));
  return {
    label: add ? t('threads.people.add') : t('threads.people.title'),
    icon: add ? 'fa-user-plus' : 'fa-user-group',
    onClick: () => openThreadPeople({ spaceId, threadId: room.id }),
  };
}
