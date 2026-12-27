/** People, roles and rooms to pick from by typing: a command's arguments and a bot's menus. */
import type { RoomParticipant } from '../api/rooms';
import type { SpaceRole, SpaceRoom } from '../api/spaces';
import { t } from '../i18n';
import { spaceRoleColorHex } from './spacePermissions';
import { resolveProfile } from './spaceProfile';

export interface Pickable<V = string> {
  label: string;
  sub?: string;
  value: V;
  person?: RoomParticipant;
  avatar?: string;
  color?: string;
  icon?: string;
}

const ROOM_ICONS: Record<number, string> = { 4: 'fa-volume-high', 5: 'fa-folder', 6: 'fa-comments', 7: 'fa-comments', 8: 'fa-link' };

export const pickPeople = (list: RoomParticipant[] | undefined, q: string): Pickable[] =>
  (list ?? []).flatMap((p) => {
    const prof = resolveProfile(p, p);
    if (p.deleted || !p.username || (q && ![prof.name, p.display_name, p.username].some((n) => n?.toLowerCase().includes(q)))) return [];
    return [{ label: prof.name, sub: `@${p.username}`, value: p.id, person: p, avatar: prof.avatar }];
  });

export const pickRoles = (list: SpaceRole[] | undefined, q: string): Pickable[] =>
  (list ?? [])
    .filter((r) => r.name.toLowerCase().includes(q))
    .map((r) => ({ label: r.name, sub: t('composer.role'), value: r.id, color: spaceRoleColorHex(r.color) }));

export const pickRooms = (list: SpaceRoom[] | undefined, q: string, types?: number[]): Pickable[] =>
  (list ?? [])
    .filter((r) => r.name?.toLowerCase().includes(q) && (!types?.length || types.includes(r.type)))
    .map((r) => ({ label: r.name, value: r.id, icon: r.stage ? 'fa-microphone-stage' : ROOM_ICONS[r.type] ?? 'fa-hashtag' }));
