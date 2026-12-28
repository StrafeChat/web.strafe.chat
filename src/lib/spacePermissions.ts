import type { SpaceRole, SpaceRoomOverride, SpaceRoomUserOverride } from '../api/spaces';
import { t } from '../i18n';
import { andPerms, applyOverwrite, hasAnyPerm, hasPerm, orPerms, permBit, withoutPerms } from './permBits';
import { pending } from './deadline';

// Every operation on a mask lives in permBits (BigInt underneath): bits 31 and up do not survive
// JS's 32-bit `&`/`|`/`~`/`<<`. `npm run check:perm-bits` keeps it that way.
export {
  andPerms,
  applyRoomOverwrites,
  hasAnyPerm,
  hasPerm,
  orPerms,
  parsePerm,
  permBit,
  togglePerm,
  toWire,
  withoutPerms,
  type PermInput,
  type PermWire,
} from './permBits';

/** Mirrors equinox/internal/modules/permissions/bits.go. Bit positions are permanent once
 * shipped (stored in role.permissions) - only ever append a new bit, never renumber one.
 * Written as permBit(n) (2^n), never `1 << n`: that wraps at bit 31 and aliases bit 32 to 0. */
export const PermViewChannel = permBit(0);
export const PermSendMessages = permBit(1);
export const PermReadMessageHistory = permBit(2);
export const PermAddReactions = permBit(3);
export const PermUseExternalEmojis = permBit(4);
export const PermMentionEveryone = permBit(5);
export const PermManageMessages = permBit(6);
export const PermManageRoles = permBit(7);
export const PermManageRooms = permBit(8);
export const PermKickMembers = permBit(9);
export const PermBanMembers = permBit(10);
export const PermAdministrator = permBit(11);
export const PermManageSpace = permBit(12);
export const PermCreateInvite = permBit(13);
export const PermManageEmojis = permBit(14);
/** Voice bits (room-scoped). */
export const PermConnect = permBit(15);
export const PermSpeak = permBit(16);
export const PermVideo = permBit(17);
export const PermMuteMembers = permBit(18);
export const PermDeafenMembers = permBit(19);
export const PermMoveMembers = permBit(20);
export const PermUseVAD = permBit(21);
export const PermPrioritySpeaker = permBit(22);
/** Appended after voice (bit positions are permanent): upload files and images with a message. */
export const PermAttachFiles = permBit(23);
/** Threads (bits 24-27, Discord's four): Send Messages does not grant sending in a thread -
 * Send Messages In Threads does; Manage Threads edits, archives, locks and deletes any
 * thread and sees private ones. A thread otherwise takes its channel's permissions. */
export const PermCreatePublicThreads = permBit(24);
export const PermCreatePrivateThreads = permBit(25);
export const PermSendMessagesInThreads = permBit(26);
export const PermManageThreads = permBit(27);
export const AllThreadsPermMask = orPerms(
  PermCreatePublicThreads,
  PermCreatePrivateThreads,
  PermSendMessagesInThreads,
  PermManageThreads
);
/** Nicknames (appended after threads; space-scoped, never a room override). Change Nickname: a
 * member may set or clear their own nickname in the space (on for @everyone, as on Discord).
 * Manage Nicknames: change or clear other members' nicknames, subject to the role hierarchy,
 * and your own. Only the owner may change the owner's nickname. */
export const PermChangeNickname = permBit(28);
export const PermManageNicknames = permBit(29);
/** Embed Links (room-scoped, on for @everyone): post a message with rich embeds - a bot's
 * `embeds`, on top of Send Messages, as on Discord. Private messages need no bit. */
export const PermEmbedLinks = permBit(30);
/** Manage Webhooks (room-scoped, off by default): create, edit, reset and delete the room's
 * webhooks, and change bridges' settings. Executing a webhook needs only its token. Bit 31, the
 * first one past what 32-bit maths can hold - hence permBits. */
export const PermManageWebhooks = permBit(31);
/** Masquerade (room-scoped, off by default): run bridges that post as people from other
 * platforms. Only through a bridge, never on an ordinary message; creating a bridge needs it on
 * top of Manage Webhooks. Cleared with Send Messages. */
export const PermMasquerade = permBit(32);
/** Manage Events (space-scoped, off by default): create, change and delete the space's events. */
export const PermManageEvents = permBit(33);
/** Time Out Members (space-scoped, off by default): hold a lower-ranked member to reading for a
 * while. */
export const PermTimeoutMembers = permBit(34);
/** All that is left to someone who is timed out, of what they hold (the server's timedOutPerms).
 * Never applied to the owner or an Administrator. */
const TimedOutPermMask = orPerms(PermViewChannel, PermReadMessageHistory);

export const AllVoicePermMask = orPerms(
  PermConnect,
  PermSpeak,
  PermVideo,
  PermMuteMembers,
  PermDeafenMembers,
  PermMoveMembers,
  PermUseVAD,
  PermPrioritySpeaker
);

export interface PermRow {
  bit: number;
  /** Stable identifier used for the i18n keys. */
  key: string;
  label: string;
  description: string;
}

/** A permission row; `label`/`description` resolve through i18n on every read. */
function row(bit: number, key: string, ns: 'rows' | 'roomRows' = 'rows'): PermRow {
  return {
    bit,
    key,
    get label() {
      return t(`permissions.${ns}.${key}.label`);
    },
    get description() {
      return t(`permissions.${ns}.${key}.description`);
    },
  };
}

function group(categoryKey: string, rows: PermRow[]): { category: string; rows: PermRow[] } {
  return {
    get category() {
      return t(`permissions.categories.${categoryKey}`);
    },
    rows,
  };
}

/** Space-wide permissions grouped the way Discord's role editor groups them. */
export const SPACE_ROLE_PERM_GROUPS: { category: string; rows: PermRow[] }[] = [
  group('general', [
    row(PermAdministrator, 'administrator'),
    row(PermManageSpace, 'manageSpace'),
    row(PermManageRoles, 'manageRoles'),
    row(PermManageRooms, 'manageRooms'),
    row(PermManageEmojis, 'manageEmojis'),
    row(PermManageEvents, 'manageEvents'),
    row(PermManageWebhooks, 'manageWebhooks'),
    row(PermCreateInvite, 'createInvite'),
  ]),
  group('membership', [
    row(PermChangeNickname, 'changeNickname'),
    row(PermManageNicknames, 'manageNicknames'),
    row(PermTimeoutMembers, 'timeoutMembers'),
    row(PermKickMembers, 'kickMembers'),
    row(PermBanMembers, 'banMembers'),
  ]),
  group('text', [
    row(PermViewChannel, 'viewRoom'),
    row(PermSendMessages, 'sendMessages'),
    row(PermAttachFiles, 'attachFiles'),
    row(PermEmbedLinks, 'embedLinks'),
    row(PermReadMessageHistory, 'readMessageHistory'),
    row(PermAddReactions, 'addReactions'),
    row(PermUseExternalEmojis, 'useExternalEmojis'),
    row(PermMentionEveryone, 'mentionEveryone'),
    row(PermManageMessages, 'manageMessages'),
    row(PermCreatePublicThreads, 'createPublicThreads'),
    row(PermCreatePrivateThreads, 'createPrivateThreads'),
    row(PermSendMessagesInThreads, 'sendMessagesInThreads'),
    row(PermManageThreads, 'manageThreads'),
    row(PermMasquerade, 'masquerade'),
  ]),
  group('voice', [
    row(PermConnect, 'connect'),
    row(PermSpeak, 'speak'),
    row(PermVideo, 'video'),
    row(PermUseVAD, 'useVAD'),
    row(PermPrioritySpeaker, 'prioritySpeaker'),
    row(PermMuteMembers, 'muteMembers'),
    row(PermDeafenMembers, 'deafenMembers'),
    row(PermMoveMembers, 'moveMembers'),
  ]),
];

/** Flattened for search and for anything that just wants every row. */
export const SPACE_ROLE_PERM_ROWS: PermRow[] = SPACE_ROLE_PERM_GROUPS.flatMap((g) => g.rows);

/** Per-channel overrides: only bits that make sense scoped to one room (mirrors equinox
 * permissions.AllRoom - no space-management bits, since those aren't room-scoped). */
export const ROOM_OVERRIDE_PERM_ROWS: PermRow[] = [
  row(PermViewChannel, 'viewRoom', 'roomRows'),
  row(PermSendMessages, 'sendMessages', 'roomRows'),
  row(PermAttachFiles, 'attachFiles', 'roomRows'),
  row(PermEmbedLinks, 'embedLinks', 'roomRows'),
  row(PermReadMessageHistory, 'readMessageHistory', 'roomRows'),
  row(PermAddReactions, 'addReactions', 'roomRows'),
  row(PermUseExternalEmojis, 'useExternalEmojis', 'roomRows'),
  row(PermMentionEveryone, 'mentionEveryone', 'roomRows'),
  row(PermManageMessages, 'manageMessages', 'roomRows'),
  row(PermCreatePublicThreads, 'createPublicThreads', 'roomRows'),
  row(PermCreatePrivateThreads, 'createPrivateThreads', 'roomRows'),
  row(PermSendMessagesInThreads, 'sendMessagesInThreads', 'roomRows'),
  row(PermManageThreads, 'manageThreads', 'roomRows'),
  row(PermManageWebhooks, 'manageWebhooks', 'roomRows'),
  row(PermMasquerade, 'masquerade', 'roomRows'),
];

/** Overrides that apply to a voice room: viewing it, every voice bit, and the bits of its
 * text chat, which the server holds to the same rules as a text room's. */
export const VOICE_ROOM_OVERRIDE_PERM_ROWS: PermRow[] = [
  row(PermViewChannel, 'viewRoom', 'roomRows'),
  row(PermConnect, 'connect', 'roomRows'),
  row(PermSpeak, 'speak', 'roomRows'),
  row(PermVideo, 'video', 'roomRows'),
  row(PermUseVAD, 'useVAD', 'roomRows'),
  row(PermPrioritySpeaker, 'prioritySpeaker', 'roomRows'),
  row(PermMuteMembers, 'muteMembers', 'roomRows'),
  row(PermDeafenMembers, 'deafenMembers', 'roomRows'),
  row(PermMoveMembers, 'moveMembers', 'roomRows'),
  row(PermSendMessages, 'sendMessages', 'roomRows'),
  row(PermAttachFiles, 'attachFiles', 'roomRows'),
  row(PermEmbedLinks, 'embedLinks', 'roomRows'),
  row(PermReadMessageHistory, 'readMessageHistory', 'roomRows'),
  row(PermAddReactions, 'addReactions', 'roomRows'),
  row(PermUseExternalEmojis, 'useExternalEmojis', 'roomRows'),
  row(PermMentionEveryone, 'mentionEveryone', 'roomRows'),
  row(PermManageMessages, 'manageMessages', 'roomRows'),
  row(PermManageWebhooks, 'manageWebhooks', 'roomRows'),
];

/** The voice slice of an effective permission mask. A null mask (roles unknown) is
 * treated as fully permissive for the member's own actions and non-permissive for
 * moderation, so nothing is offered that the server would refuse. */
export interface VoicePerms {
  connect: boolean;
  speak: boolean;
  video: boolean;
  muteMembers: boolean;
  deafenMembers: boolean;
  moveMembers: boolean;
  vad: boolean;
  priority: boolean;
}

export function voicePermsFromMask(mask: number | null): VoicePerms {
  if (mask === null) {
    return { connect: true, speak: true, video: true, muteMembers: false, deafenMembers: false, moveMembers: false, vad: true, priority: false };
  }
  return {
    connect: hasPerm(mask, PermConnect),
    speak: hasPerm(mask, PermSpeak),
    video: hasPerm(mask, PermVideo),
    muteMembers: hasPerm(mask, PermMuteMembers),
    deafenMembers: hasPerm(mask, PermDeafenMembers),
    moveMembers: hasPerm(mask, PermMoveMembers),
    vad: hasPerm(mask, PermUseVAD),
    priority: hasPerm(mask, PermPrioritySpeaker),
  };
}

/** True if the effective mask allows sending messages in the channel. */
export function canSendMessagesInChannel(mask: number | null): boolean {
  if (mask === null) return true;
  return hasPerm(mask, PermViewChannel) && hasPerm(mask, PermSendMessages);
}

/** Attach Files is its own bit on top of Send Messages, so the attach button, drops and
 * pastes go away when it is denied - matching the server, which refuses the upload. */
export function canAttachFilesInChannel(mask: number | null): boolean {
  if (mask === null) return true;
  return canSendMessagesInChannel(mask) && hasPerm(mask, PermAttachFiles);
}

/** Mirrors equinox/internal/modules/permissions/bits.go AllRoom - what the owner and an
 * Administrator get in every room. A new room bit has to be added here as well as on the
 * server, or the owner is the one member the client wrongly shows as lacking it. */
export const AllRoomPermMask = orPerms(
  PermViewChannel,
  PermSendMessages,
  PermReadMessageHistory,
  PermAddReactions,
  PermUseExternalEmojis,
  PermMentionEveryone,
  PermManageMessages,
  PermAttachFiles,
  PermEmbedLinks,
  AllThreadsPermMask,
  AllVoicePermMask,
  PermManageWebhooks,
  PermMasquerade
);

export interface EffectiveChannelPermInput {
  memberUserId: string;
  ownerId: string;
  everyoneRoleId: string | undefined;
  memberRoleIds: string[] | undefined;
  roles: SpaceRole[];
  overrides: SpaceRoomOverride[];
  userOverrides?: SpaceRoomUserOverride[];
  /** The space's `timed_out_until`, when the member is oneself. */
  timedOutUntil?: string;
}

/**
 * Effective channel permission bits for a member in a space room (mirrors spaces.Service.EffectiveChannelPermissions).
 * Returns null if @everyone role id cannot be resolved (caller should not filter).
 */
export function effectiveChannelPermissionsForMember(input: EffectiveChannelPermInput): number | null {
  const { memberUserId, ownerId, memberRoleIds, roles, overrides, userOverrides } = input;
  if (memberUserId === ownerId) {
    return AllRoomPermMask;
  }

  const everyoneId =
    input.everyoneRoleId ?? roles.find((r) => r.name === '@everyone')?.id;
  if (!everyoneId) {
    return null;
  }

  const byId = new Map(roles.map((r) => [r.id, r]));

  let base = 0;
  const everyone = byId.get(everyoneId);
  if (everyone) {
    base = orPerms(base, everyone.permissions);
  }

  const memIds = memberRoleIds ?? [];
  for (const rid of memIds) {
    if (rid === everyoneId) continue;
    const r = byId.get(rid);
    if (r) {
      base = orPerms(base, r.permissions);
    }
  }

  if (hasPerm(base, PermAdministrator)) {
    return AllRoomPermMask;
  }

  let perms = base;

  // 1) @everyone overwrite.
  const everyoneOverride = overrides.find((o) => o.role_id === everyoneId);
  if (everyoneOverride) {
    perms = applyOverwrite(perms, everyoneOverride.allow, everyoneOverride.deny);
  }

  // 2) aggregate role overwrites (excluding @everyone), deny then allow.
  const memberRoleSet = new Set(memIds.filter((rid) => rid !== everyoneId));
  let roleDeny = 0;
  let roleAllow = 0;
  for (const o of overrides) {
    if (!memberRoleSet.has(o.role_id)) continue;
    roleDeny = orPerms(roleDeny, o.deny);
    roleAllow = orPerms(roleAllow, o.allow);
  }
  perms = applyOverwrite(perms, roleAllow, roleDeny);

  // 3) user overwrite (if present), deny then allow.
  const userOverride = userOverrides?.find((o) => o.user_id === memberUserId);
  if (userOverride) {
    perms = applyOverwrite(perms, userOverride.allow, userOverride.deny);
  }

  perms = applyImplicitRoomRules(perms);
  return pending(input.timedOutUntil) ? andPerms(perms, TimedOutPermMask) : perms;
}

/** Discord's two dependent-permission rules, mirroring the server's applyImplicitRoomRules:
 * no View Channel means no permission at all in the room; no Send Messages means no Attach
 * Files, Embed Links, Mention @everyone or Masquerade either (Manage Webhooks stays: it is
 * management, not sending). */
export function applyImplicitRoomRules(perms: number): number {
  if (!hasPerm(perms, PermViewChannel)) return 0;
  if (!hasPerm(perms, PermSendMessages)) {
    return withoutPerms(perms, PermAttachFiles, PermEmbedLinks, PermMentionEveryone, PermMasquerade);
  }
  return perms;
}

/** 24-bit RGB role color for CSS. */
/**
 * The permission overrides that actually apply to a channel: its parent section's when the
 * channel is synced to it (Discord category sync), otherwise its own. Mirrors the server's
 * spaces.Snapshot.EffectiveRoomOverrides so client-side permission checks agree with the
 * server's. `allRooms` is the space's room list (sections included).
 */
export function channelOverridesSource(
  room:
    | {
        type?: number;
        permission_overrides?: SpaceRoomOverride[];
        user_overrides?: SpaceRoomUserOverride[];
        permissions_synced?: boolean;
        parent_id?: string;
      }
    | undefined,
  allRooms:
    | {
        id: string;
        type?: number;
        permission_overrides?: SpaceRoomOverride[];
        user_overrides?: SpaceRoomUserOverride[];
        permissions_synced?: boolean;
        parent_id?: string;
      }[]
    | undefined
): { overrides: SpaceRoomOverride[] | undefined; userOverrides: SpaceRoomUserOverride[] | undefined } {
  if (!room) return { overrides: undefined, userOverrides: undefined };
  // A thread has no overrides of its own: it resolves through its channel, and the channel
  // through its section when synced - Discord's rule, mirrored by the server's snapshot.
  if (room.type === 6 && room.parent_id && allRooms) {
    const parent = allRooms.find((r) => r.id === room.parent_id);
    if (parent) return channelOverridesSource(parent, allRooms);
  }
  if (room.permissions_synced && room.parent_id && allRooms) {
    const parent = allRooms.find((r) => r.id === room.parent_id);
    if (parent) return { overrides: parent.permission_overrides, userOverrides: parent.user_overrides };
  }
  return { overrides: room.permission_overrides, userOverrides: room.user_overrides };
}

/**
 * Whether a member can see a space channel - used to hide private channels (and private
 * categories, via sync) from the sidebar, the way Discord does. Permissive (true) until the
 * roles/overrides needed to decide are loaded, so nothing flickers out during hydration.
 *
 * The one thing that is not permissive is a synced room whose section is missing from
 * `allRooms`. The server leaves a section out only for a member who cannot view it, and a
 * room synced to it is no more visible than it is; falling back to the room's own (empty)
 * overrides listed every such room at the top level. The owner and Administrators are never
 * denied a section, so for them it is merely dangling, and they keep the room.
 */
export function canViewSpaceChannel(input: {
  room: {
    id: string;
    type?: number;
    permission_overrides?: SpaceRoomOverride[];
    user_overrides?: SpaceRoomUserOverride[];
    permissions_synced?: boolean;
    parent_id?: string;
  };
  allRooms: { id: string; permission_overrides?: SpaceRoomOverride[]; user_overrides?: SpaceRoomUserOverride[] }[] | undefined;
  memberUserId: string | undefined;
  ownerId: string | undefined;
  everyoneRoleId: string | undefined;
  memberRoleIds: string[] | undefined;
  roles: SpaceRole[] | undefined;
}): boolean {
  if (!input.memberUserId || !input.roles) return true;
  const { room, allRooms } = input;
  if (room.permissions_synced && room.parent_id && allRooms && !allRooms.some((r) => r.id === room.parent_id)) {
    if (input.memberUserId === input.ownerId) return true;
    const base = memberEffectivePermBase(
      { owner_id: input.ownerId ?? "", everyone_role_id: input.everyoneRoleId },
      input.roles,
      { id: input.memberUserId, roles: input.memberRoleIds },
      input.memberUserId
    );
    return base !== null && hasPerm(base, PermAdministrator);
  }
  const { overrides, userOverrides } = channelOverridesSource(room, allRooms);
  if (overrides === undefined) return true;
  const mask = effectiveChannelPermissionsForMember({
    memberUserId: input.memberUserId,
    ownerId: input.ownerId ?? "",
    everyoneRoleId: input.everyoneRoleId,
    memberRoleIds: input.memberRoleIds,
    roles: input.roles,
    overrides,
    userOverrides,
  });
  if (mask === null) return true;
  return hasPerm(mask, PermViewChannel);
}

/**
 * Whether a room is restricted from @everyone - its effective overrides deny @everyone the
 * View permission (its own, or its section's when synced). Used to mark private rooms with a
 * lock so members who do have access can tell they're not open to everyone.
 */
export function isRoomPrivate(
  room:
    | {
        permission_overrides?: SpaceRoomOverride[];
        user_overrides?: SpaceRoomUserOverride[];
        permissions_synced?: boolean;
        parent_id?: string;
      }
    | undefined,
  allRooms: { id: string; permission_overrides?: SpaceRoomOverride[]; user_overrides?: SpaceRoomUserOverride[] }[] | undefined,
  everyoneRoleId: string | undefined
): boolean {
  if (!room || !everyoneRoleId) return false;
  const { overrides } = channelOverridesSource(room, allRooms);
  const ev = overrides?.find((o) => o.role_id === everyoneRoleId);
  return !!ev && hasAnyPerm(ev.deny, PermViewChannel);
}

export function spaceRoleColorHex(c: number): string {
  // The low 24 bits, as a non-negative number (no 32-bit operators in this file).
  const rgb = ((Math.trunc(c) % 0x1000000) + 0x1000000) % 0x1000000;
  return `#${rgb.toString(16).padStart(6, '0')}`;
}

/** Among roles the member has with `hoist`, pick the highest by `position`. */
export function highestHoistedRole(
  memberRoleIds: string[] | undefined,
  roles: SpaceRole[] | undefined
): SpaceRole | undefined {
  if (!memberRoleIds?.length || !roles?.length) return undefined;
  const hoisted = roles.filter((r) => r.hoist && memberRoleIds.includes(r.id));
  if (hoisted.length === 0) return undefined;
  return hoisted.reduce((a, b) => (b.position > a.position ? b : a));
}

/**
 * The colour a member's name is drawn in on every surface that shows one: chat sender names,
 * the member list, and profile headers. Undefined when they have no coloured role, which
 * callers render as the normal foreground.
 *
 * One helper because these three surfaces were each rolling their own version of "the colour
 * of my role", and they disagreed: chat drew no colour at all, and the member list only
 * coloured people who happened to be online.
 *
 * Discord's rule: the colour of the member's highest-positioned role that has one, whether or
 * not that role is hoisted (shown separately in the member list). Hoisting decides where a
 * member is listed, never their colour - preferring a hoisted role used to show a lower
 * separated role's colour over a higher colour-only role. `memberRoleIds` comes off the
 * participant, never off presence, so an offline member's name stays coloured exactly like an
 * online one.
 */
export function memberNameColorHex(
  memberRoleIds: string[] | undefined,
  roles: SpaceRole[] | undefined
): string | undefined {
  if (!memberRoleIds?.length || !roles?.length) return undefined;
  const held = roles.filter((r) => memberRoleIds.includes(r.id) && r.color);
  if (!held.length) return undefined;
  const pick = held.reduce((a, b) => (b.position > a.position ? b : a));
  if (!pick) return undefined;
  const hex = spaceRoleColorHex(pick.color);
  return hex === '#000000' ? undefined : hex;
}

/** The viewer's own permissions across a space, null for the owner or while not known. */
function memberEffectivePermBase(
  space: { owner_id: string; everyone_role_id?: string; timed_out_until?: string } | undefined,
  roles: SpaceRole[] | undefined,
  member: { id: string; roles?: string[] } | undefined,
  userId: string | undefined
): number | null {
  if (!space || !userId || !roles?.length) return null;
  if (space.owner_id === userId) return null;
  const everyoneId = space.everyone_role_id ?? roles.find((r) => r.name === '@everyone')?.id;
  const byId = new Map(roles.map((r) => [r.id, r]));
  let base = 0;
  if (everyoneId) base = orPerms(base, byId.get(everyoneId)?.permissions);
  for (const rid of member?.roles ?? []) {
    if (rid === everyoneId) continue;
    base = orPerms(base, byId.get(rid)?.permissions);
  }
  return pending(space.timed_out_until) && !hasPerm(base, PermAdministrator) ? andPerms(base, TimedOutPermMask) : base;
}

/** Owner or roles that include Manage space — edit icon, name, and other space-wide settings. */
export function memberCanManageSpace(
  space: { owner_id: string; everyone_role_id?: string } | undefined,
  roles: SpaceRole[] | undefined,
  member: { id: string; roles?: string[] } | undefined,
  userId: string | undefined
): boolean {
  if (!space || !userId || !roles?.length) return false;
  if (space.owner_id === userId) return true;
  const base = memberEffectivePermBase(space, roles, member, userId);
  if (base === null) return false;
  return hasPerm(base, PermManageSpace) || hasPerm(base, PermAdministrator);
}

/** Owner or Manage emojis / Manage space / Administrator — upload and rename custom emoji. */
export function memberCanManageEmojis(
  space: { owner_id: string; everyone_role_id?: string } | undefined,
  roles: SpaceRole[] | undefined,
  member: { id: string; roles?: string[] } | undefined,
  userId: string | undefined
): boolean {
  if (!space || !userId || !roles?.length) return false;
  if (space.owner_id === userId) return true;
  const base = memberEffectivePermBase(space, roles, member, userId);
  if (base === null) return false;
  return hasPerm(base, PermManageEmojis) || hasPerm(base, PermManageSpace) || hasPerm(base, PermAdministrator);
}

/** Owner or Manage events / Administrator — create, change and delete events. */
export function memberCanManageEvents(
  space: { owner_id: string; everyone_role_id?: string } | undefined,
  roles: SpaceRole[] | undefined,
  member: { id: string; roles?: string[] } | undefined,
  userId: string | undefined
): boolean {
  if (!space || !userId || !roles?.length) return false;
  if (space.owner_id === userId) return true;
  const base = memberEffectivePermBase(space, roles, member, userId);
  if (base === null) return false;
  return hasPerm(base, PermManageEvents) || hasPerm(base, PermAdministrator);
}

/** Owner or Manage rooms / Administrator — create, rename, reorder and delete rooms. */
export function memberCanManageRooms(
  space: { owner_id: string; everyone_role_id?: string } | undefined,
  roles: SpaceRole[] | undefined,
  member: { id: string; roles?: string[] } | undefined,
  userId: string | undefined
): boolean {
  if (!space || !userId || !roles?.length) return false;
  if (space.owner_id === userId) return true;
  const base = memberEffectivePermBase(space, roles, member, userId);
  if (base === null) return false;
  return hasPerm(base, PermManageRooms) || hasPerm(base, PermAdministrator);
}

/** Owner or Manage roles / Administrator — create and edit roles, assign members. */
export function memberCanManageRoles(
  space: { owner_id: string; everyone_role_id?: string } | undefined,
  roles: SpaceRole[] | undefined,
  member: { id: string; roles?: string[] } | undefined,
  userId: string | undefined
): boolean {
  if (!space || !userId || !roles?.length) return false;
  if (space.owner_id === userId) return true;
  const base = memberEffectivePermBase(space, roles, member, userId);
  if (base === null) return false;
  return hasPerm(base, PermManageRoles) || hasPerm(base, PermAdministrator);
}

/** Owner or Kick members / Administrator. */
export function memberCanKickMembers(
  space: { owner_id: string; everyone_role_id?: string } | undefined,
  roles: SpaceRole[] | undefined,
  member: { id: string; roles?: string[] } | undefined,
  userId: string | undefined
): boolean {
  if (!space || !userId || !roles?.length) return false;
  if (space.owner_id === userId) return true;
  const base = memberEffectivePermBase(space, roles, member, userId);
  if (base === null) return false;
  return hasPerm(base, PermKickMembers) || hasPerm(base, PermAdministrator);
}

/** Owner or Time out members / Administrator. */
export function memberCanTimeOut(
  space: { owner_id: string; everyone_role_id?: string } | undefined,
  roles: SpaceRole[] | undefined,
  member: { id: string; roles?: string[] } | undefined,
  userId: string | undefined
): boolean {
  if (!space || !userId || !roles?.length) return false;
  if (space.owner_id === userId) return true;
  const base = memberEffectivePermBase(space, roles, member, userId);
  return base !== null && (hasPerm(base, PermTimeoutMembers) || hasPerm(base, PermAdministrator));
}

/** Owner or Ban members / Administrator. */
export function memberCanBanMembers(
  space: { owner_id: string; everyone_role_id?: string } | undefined,
  roles: SpaceRole[] | undefined,
  member: { id: string; roles?: string[] } | undefined,
  userId: string | undefined
): boolean {
  if (!space || !userId || !roles?.length) return false;
  if (space.owner_id === userId) return true;
  const base = memberEffectivePermBase(space, roles, member, userId);
  if (base === null) return false;
  return hasPerm(base, PermBanMembers) || hasPerm(base, PermAdministrator);
}

/** Highest position among a member's roles, excluding @everyone (always the floor, 0).
 * -1 if they hold no role above @everyone. Mirrors equinox's highestRolePosition -
 * used so the UI can pre-emptively hide what the server would refuse: kick, ban and nickname
 * actions on a member who outranks the viewer, and roles at or above the viewer's own. */
export function memberHighestRolePosition(
  everyoneRoleId: string | undefined,
  roles: SpaceRole[] | undefined,
  member: { roles?: string[] } | undefined
): number {
  if (!roles?.length) return -1;
  const everyoneId = everyoneRoleId ?? roles.find((r) => r.name === '@everyone')?.id;
  const byId = new Map(roles.map((r) => [r.id, r]));
  let highest = -1;
  for (const rid of member?.roles ?? []) {
    if (rid === everyoneId) continue;
    const pos = byId.get(rid)?.position;
    if (pos != null && pos > highest) highest = pos;
  }
  return highest;
}

/**
 * How high a viewer may reach when handing out roles: no ceiling for the space owner,
 * otherwise their own highest role's position. A role at or above this cannot be added
 * or removed by them — the server applies the same rule in SetMemberRoles, so the UI
 * locks those toggles instead of letting the save come back 403.
 */
export function viewerRoleCeiling(
  spaceOwnerId: string | undefined,
  viewerId: string | undefined,
  roles: SpaceRole[] | undefined,
  members: { id: string; roles?: string[] }[] | undefined,
  everyoneRoleId?: string
): number {
  if (!viewerId) return -1;
  if (spaceOwnerId && spaceOwnerId === viewerId) return Number.POSITIVE_INFINITY;
  return memberHighestRolePosition(everyoneRoleId, roles, members?.find((m) => m.id === viewerId));
}

/**
 * Whether a viewer with Manage Roles may give this role to a member or take it away - the client
 * copy of the server's rule (SetMemberRoles / resolveMemberRoles). As on Discord it depends on
 * the role alone, never on the member: anyone's roles can be changed, the owner's and those of
 * people ranked above you included, as long as the role is below `viewerCeiling`
 * (viewerRoleCeiling: Infinity for the owner). @everyone is implicit, and a bot's managed role is
 * never given to anyone nor taken from its bot.
 */
export function canChangeMemberRole(role: Pick<SpaceRole, 'name' | 'position' | 'bot_id'>, viewerCeiling: number): boolean {
  return role.name !== '@everyone' && !role.bot_id && role.position < viewerCeiling;
}

/** Owner or Create invite / Administrator — matches the server default (on for @everyone). */
export function memberCanCreateInvite(
  space: { owner_id: string; everyone_role_id?: string } | undefined,
  roles: SpaceRole[] | undefined,
  member: { id: string; roles?: string[] } | undefined,
  userId: string | undefined
): boolean {
  if (!space || !userId || !roles?.length) return false;
  if (space.owner_id === userId) return true;
  const base = memberEffectivePermBase(space, roles, member, userId);
  if (base === null) return false;
  return hasPerm(base, PermCreateInvite) || hasPerm(base, PermAdministrator);
}

/** Change Nickname or Manage Nicknames (or Administrator / owner): may set their own nickname.
 * Manage Nicknames counts because the server lets it cover your own nickname too. */
export function memberCanChangeNickname(
  space: { owner_id: string; everyone_role_id?: string } | undefined,
  roles: SpaceRole[] | undefined,
  member: { id: string; roles?: string[] } | undefined,
  userId: string | undefined
): boolean {
  if (!space || !userId || !roles?.length) return false;
  if (space.owner_id === userId) return true;
  const base = memberEffectivePermBase(space, roles, member, userId);
  if (base === null) return false;
  return hasPerm(base, PermChangeNickname) || hasPerm(base, PermManageNicknames) || hasPerm(base, PermAdministrator);
}

/** Manage Nicknames (or Administrator / owner): may change or clear other members' nicknames
 * and reset their space profiles, for members ranked below them. */
export function memberCanManageNicknames(
  space: { owner_id: string; everyone_role_id?: string } | undefined,
  roles: SpaceRole[] | undefined,
  member: { id: string; roles?: string[] } | undefined,
  userId: string | undefined
): boolean {
  if (!space || !userId || !roles?.length) return false;
  if (space.owner_id === userId) return true;
  const base = memberEffectivePermBase(space, roles, member, userId);
  if (base === null) return false;
  return hasPerm(base, PermManageNicknames) || hasPerm(base, PermAdministrator);
}

/**
 * THE client copy of the server's nicknamePermission (spaces/member_profile.go), from
 * precomputed inputs so menus that already hold them need no member lookups. Same order as
 * the server: the owner may change anyone's (their own included); nobody else may change the
 * owner's, Administrator included; your own needs Change Nickname (or Manage Nicknames);
 * someone else's needs Manage Nicknames and a target ranked strictly below you - equal rank is
 * refused, as for kick and ban.
 */
export function canEditNicknameOf(o: {
  viewerId?: string;
  targetId: string;
  spaceOwnerId?: string;
  canChangeOwnNickname?: boolean;
  canManageNicknames?: boolean;
  /** Number.MAX_SAFE_INTEGER / Infinity for the owner. */
  viewerHighestRolePosition?: number;
  /** memberHighestRolePosition(...) of the target. */
  targetHighestRolePosition: number;
}): boolean {
  if (!o.viewerId) return false;
  if (o.spaceOwnerId && o.viewerId === o.spaceOwnerId) return true;
  if (o.spaceOwnerId && o.targetId === o.spaceOwnerId) return false;
  if (o.viewerId === o.targetId) return !!o.canChangeOwnNickname;
  return !!o.canManageNicknames && o.targetHighestRolePosition < (o.viewerHighestRolePosition ?? -1);
}

/** canEditNicknameOf for surfaces holding member objects. `viewer` is the viewer's own member
 * row (or just `{ id }` while the list loads, which falls back to @everyone's permissions). */
export function memberCanEditNickname(
  space: { owner_id: string; everyone_role_id?: string } | undefined,
  roles: SpaceRole[] | undefined,
  viewer: { id: string; roles?: string[] } | undefined,
  target: { id: string; roles?: string[] } | undefined
): boolean {
  if (!space || !viewer || !target) return false;
  return canEditNicknameOf({
    viewerId: viewer.id,
    targetId: target.id,
    spaceOwnerId: space.owner_id,
    canChangeOwnNickname: memberCanChangeNickname(space, roles, viewer, viewer.id),
    canManageNicknames: memberCanManageNicknames(space, roles, viewer, viewer.id),
    viewerHighestRolePosition:
      space.owner_id === viewer.id
        ? Number.MAX_SAFE_INTEGER
        : memberHighestRolePosition(space.everyone_role_id, roles, viewer),
    targetHighestRolePosition: memberHighestRolePosition(space.everyone_role_id, roles, target),
  });
}

/**
 * Whether the viewer may reset (clear) someone else's space avatar, banner, pronouns, About Me
 * and bio - the moderator half of space profiles. The same rule as changing their nickname
 * (Manage Nicknames, a target ranked below you, the owner's profile only by the owner), but
 * never yourself: your own reset is in Settings > Space Profiles. Whether the target has
 * anything to reset is a separate question (lib/spaceProfile's hasResettableSpaceProfile).
 */
export function memberCanResetSpaceProfile(
  space: { owner_id: string; everyone_role_id?: string } | undefined,
  roles: SpaceRole[] | undefined,
  viewer: { id: string; roles?: string[] } | undefined,
  target: { id: string; roles?: string[] } | undefined
): boolean {
  if (!viewer || !target || viewer.id === target.id) return false;
  return memberCanEditNickname(space, roles, viewer, target);
}
