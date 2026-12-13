/**
 * USER_UPDATE — keep auth user, room participants, relationships, and space member lists in sync when profiles change.
 * USER_EMAIL_UPDATE (self only) - the account's own address and its verification, via stores/accountEmail.
 */

import { onStargateEvent } from '../services/stargate/client';
import { auth, setAuthUser } from './auth';
import { applyEmailUpdateEvent } from './accountEmail';
import { setRelationships } from './relationships';
import { setRooms } from './rooms';
import { setSpaceMembers } from './spaceMembers';
import { markUserDeletedInMessages } from './messages';
import type { Relationship } from '../api/relationships';
import type { RoomParticipant } from '../api/rooms';

function patchFromPayload(data: Record<string, unknown>): Partial<RoomParticipant> {
  const out: Partial<RoomParticipant> = {};
  if (typeof data.avatar === 'string') out.avatar = data.avatar;
  if (typeof data.banner === 'string') out.banner = data.banner;
  if (typeof data.display_name === 'string') out.display_name = data.display_name;
  if (typeof data.username === 'string') out.username = data.username;
  if (typeof data.bio === 'string') out.bio = data.bio;
  if (typeof data.about_me === 'string') out.about_me = data.about_me;
  if (typeof data.pronouns === 'string') out.pronouns = data.pronouns;
  if (typeof data.birthday === 'string') out.birthday = data.birthday || undefined;
  if (typeof data.is_birthday === 'boolean') out.is_birthday = data.is_birthday;
  if (typeof data.public_flags === 'number') out.public_flags = data.public_flags;
  return out;
}

export function initUserProfileHandler(): () => void {
  return onStargateEvent((event) => {
    // Self-only (the account's own channel): the address moved or was verified. It is never
    // inside USER_UPDATE, which fans out to friends, shared rooms and other instances.
    if (event.t === 'USER_EMAIL_UPDATE') {
      applyEmailUpdateEvent((event.d as { d?: unknown } | undefined)?.d ?? event.d);
      return;
    }
    if (event.t !== 'USER_UPDATE') return;
    const ep = event.d as { d?: Record<string, unknown> } | undefined;
    const data = ep?.d;
    if (!data || typeof data !== 'object') return;
    const userId = typeof data.user_id === 'string' ? data.user_id : null;
    if (!userId) return;

    // An administrator deleted the account. Every surface that still holds it shows the
    // placeholder from now on: PM participants and member rows are blanked and flagged,
    // loaded messages get the placeholder author, and the friend list drops it (the server
    // already has). Never applied to ourselves - our own deletion arrives as SESSION_REVOKED.
    if (data.deleted === true) {
      if (auth.user?.id === userId) return;
      applyUserDeleted(userId);
      return;
    }

    const patch = patchFromPayload(data as Record<string, unknown>);

    const selfId = auth.user?.id;
    if (selfId === userId && auth.user) {
      setAuthUser({
        ...auth.user,
        ...patch,
        display_name: typeof data.display_name === 'string' ? data.display_name : auth.user.display_name,
        username: typeof data.username === 'string' ? data.username : auth.user.username,
        avatar: typeof data.avatar === 'string' ? data.avatar : auth.user.avatar,
        banner: typeof data.banner === 'string' ? data.banner : auth.user.banner,
        bio: typeof data.bio === 'string' ? data.bio : auth.user.bio,
        about_me: typeof data.about_me === 'string' ? data.about_me : auth.user.about_me,
        pronouns: typeof data.pronouns === 'string' ? data.pronouns : auth.user.pronouns,
        birthday: typeof data.birthday === 'string' ? data.birthday || undefined : auth.user.birthday,
        ...(typeof data.public_flags === 'number' ? { public_flags: data.public_flags } : {}),
      });
    }

    setRelationships('relationships', (rels: Relationship[]) =>
      rels.map((r) =>
        r.user.id === userId
          ? {
              ...r,
              user: {
                ...r.user,
                ...patch,
                display_name: (data.display_name as string) ?? r.user.display_name,
                username: (data.username as string) ?? r.user.username,
                avatar: typeof data.avatar === 'string' ? data.avatar : r.user.avatar,
                banner: typeof data.banner === 'string' ? data.banner : r.user.banner,
                bio: typeof data.bio === 'string' ? data.bio : r.user.bio,
                about_me: typeof data.about_me === 'string' ? data.about_me : r.user.about_me,
                pronouns: typeof data.pronouns === 'string' ? data.pronouns : r.user.pronouns,
                birthday: typeof data.birthday === 'string' ? data.birthday || undefined : r.user.birthday,
                is_birthday: typeof data.is_birthday === 'boolean' ? data.is_birthday : r.user.is_birthday,
                ...(typeof data.public_flags === 'number' ? { public_flags: data.public_flags } : {}),
              },
            }
          : r,
      ),
    );

    setRooms('rooms', (list) =>
      list.map((room) => ({
        ...room,
        participants: room.participants?.map((p) =>
          p.id === userId
            ? {
                ...p,
                ...patch,
                display_name: (data.display_name as string) ?? p.display_name,
                bio: typeof data.bio === 'string' ? data.bio : p.bio,
                about_me: typeof data.about_me === 'string' ? data.about_me : p.about_me,
                pronouns: typeof data.pronouns === 'string' ? data.pronouns : p.pronouns,
                birthday: typeof data.birthday === 'string' ? data.birthday || undefined : p.birthday,
                is_birthday: typeof data.is_birthday === 'boolean' ? data.is_birthday : p.is_birthday,
                ...(typeof data.public_flags === 'number' ? { public_flags: data.public_flags } : {}),
              }
            : p,
        ),
      })),
    );

    setSpaceMembers('bySpaceId', (prev) => {
      const next: typeof prev = { ...prev };
      for (const sid of Object.keys(next)) {
        const list = next[sid];
        if (!list?.length) continue;
        next[sid] = list.map((m) =>
          m.id === userId
            ? {
                ...m,
                ...patch,
                display_name: (data.display_name as string) ?? m.display_name,
                username: (data.username as string) ?? m.username,
                bio: typeof data.bio === 'string' ? data.bio : m.bio,
                about_me: typeof data.about_me === 'string' ? data.about_me : m.about_me,
                pronouns: typeof data.pronouns === 'string' ? data.pronouns : m.pronouns,
                birthday: typeof data.birthday === 'string' ? data.birthday || undefined : m.birthday,
                is_birthday: typeof data.is_birthday === 'boolean' ? data.is_birthday : m.is_birthday,
                ...(typeof data.public_flags === 'number' ? { public_flags: data.public_flags } : {}),
              }
            : m,
        );
      }
      return next;
    });
  });
}

/** The blank profile a deleted account keeps wherever it is still listed. */
const DELETED_PROFILE = {
  username: '',
  display_name: '',
  avatar: '',
  banner: '',
  bio: '',
  about_me: '',
  pronouns: '',
  deleted: true,
} as const;

function applyUserDeleted(userId: string): void {
  setRelationships('relationships', (rels: Relationship[]) => rels.filter((r) => r.user.id !== userId));
  setRooms('rooms', (list) =>
    list.map((room) =>
      room.participants?.some((p) => p.id === userId)
        ? {
            ...room,
            participants: room.participants.map((p) =>
              p.id === userId
                ? { ...p, ...DELETED_PROFILE, bot: false, system: false, birthday: undefined, is_birthday: false, public_flags: 0 }
                : p,
            ),
          }
        : room,
    ),
  );
  setSpaceMembers('bySpaceId', (prev) => {
    const next: typeof prev = { ...prev };
    for (const sid of Object.keys(next)) {
      const list = next[sid];
      if (!list?.some((m) => m.id === userId)) continue;
      next[sid] = list.map((m) => (m.id === userId ? { ...m, ...DELETED_PROFILE, nick: undefined } : m));
    }
    return next;
  });
  markUserDeletedInMessages(userId);
}
