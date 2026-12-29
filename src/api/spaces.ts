import type { BridgeConsentMode, BridgeSummary } from './bridges';
import { api, getApiUrl } from './client';
import { apiUrl } from '../lib/runtimeConfig';
import { ApiError, isApiError } from './ApiError';
import type { RoomParticipant } from './rooms';
import type { RoleOrderPlan, RolePosition } from '../lib/roleOrder';
import { parsePerm, toWire, type PermInput } from '../lib/permBits';

// Permission values: masks are held as numbers (exact below 2^53) and every operation on them
// goes through lib/permBits. Reads accept a number or a decimal string (normalised below, so the
// rest of the client sees numbers); writes always send a decimal string (toWire), the server's
// full-value form - a JSON number is read as the legacy 31-bit form.

/** A role with its permissions read as a mask (a string from the server becomes a number). */
export function normalizeRole<T extends { permissions: unknown }>(r: T): T {
  return typeof r.permissions === 'number' ? r : { ...r, permissions: parsePerm(r.permissions) };
}
/** An override with allow/deny read as masks. */
export function normalizeOverride<T extends { allow: unknown; deny: unknown }>(o: T): T {
  return typeof o.allow === 'number' && typeof o.deny === 'number'
    ? o
    : { ...o, allow: parsePerm(o.allow), deny: parsePerm(o.deny) };
}
/** A space whose roles' permissions are masks. */
export function normalizeSpacePerms<T extends { roles?: SpaceRole[] }>(s: T): T {
  return s.roles ? { ...s, roles: s.roles.map(normalizeRole) } : s;
}
/** A room whose overrides are masks. */
export function normalizeRoomPerms<T extends { permission_overrides?: SpaceRoomOverride[]; user_overrides?: SpaceRoomUserOverride[] }>(r: T): T {
  if (!r.permission_overrides && !r.user_overrides) return r;
  return {
    ...r,
    permission_overrides: r.permission_overrides?.map(normalizeOverride),
    user_overrides: r.user_overrides?.map(normalizeOverride),
  };
}


/** Who may join a space, beside what the instance hosting it allows. */
export interface SpaceJoinPolicy {
  /** FEDERATION_*. */
  federation_policy?: number;
  /** The instances let in under FEDERATION_LISTED, by domain. */
  federation_instances?: string[];
  /** Nobody under 18 joins it or sees its rooms. */
  age_restricted?: boolean;
}

export const FEDERATION_ANYONE = 0;
export const FEDERATION_LOCAL_ONLY = 1; // accounts of the instance hosting the space
export const FEDERATION_LISTED = 2; // those, and accounts of federation_instances
export const FEDERATION_INSTANCES_MAX = 100;

export interface Space extends SpaceJoinPolicy {
  id: string;
  name: string;
  name_acronym: string;
  description: string;
  icon: string;
  banner: string;
  owner_id: string;
  /** Blessed by an instance admin as part of this instance. */
  official?: boolean;
  /** Raid protection: what a member with no role must satisfy before sending (VERIFICATION_*). */
  verification_level: number;
  /** You are timed out here, held to reading, until then. */
  timed_out_until?: string;
  /** Light automod: AUTOMOD_* bits, and the mention cap the mass-mention rule uses (0 = default 5). */
  automod_flags?: number;
  automod_mention_limit?: number;
  default_message_notifications: number;
  explicit_content_filter: number;
  features: string[];
  afk_room_id?: string;
  afk_timeout: number;
  system_room_id?: string;
  system_room_flags: number;
  /** Text room the daily birthday greetings are posted in; absent = not celebrated. */
  birthday_channel_id?: string;
  /** Optional template for those greetings; `{user}` is replaced by the member's name. */
  birthday_message?: string;
  /** What a message said before an edit is kept 30 days for its author and the moderators. */
  edit_history?: boolean;
  /** Days after which messages are deleted in rooms that set nothing themselves, 0 for never
   * (stores/retention). */
  retention_days?: number;
  rules_room_id?: string;
  max_presences: number;
  max_members: number;
  vanity_url_code: string;
  preferred_locale: string;
  public_updates_room_id?: string;
  max_video_room_users: number;
  /** Server widget: public member/online counts (+ an invite when widget_room_id is set). */
  widget_enabled?: boolean;
  widget_room_id?: string;
  created_at: string;
  updated_at: string;
  everyone_role_id?: string;
  /** Every role in the space, sorted by position. Present on member-facing payloads (READY,
   * GET /spaces, GET /spaces/:id, join) so permissions can be evaluated locally; kept
   * current by SPACE_ROLE_* gateway events. Absent only on the public invite preview. */
  roles?: SpaceRole[];
  /** Bridge consent (spec 5.9): null/absent = opt-out (everyone is copied to bridged
   * platforms unless they opt out), `optin` = only people who opted in. */
  bridge_consent_mode?: BridgeConsentMode | null;
  /** Set when another instance hosts the space: this is a mirror kept current by that
   * instance (the origin). Members here chat in it like any space, but it can only be
   * managed from the origin. */
  federation?: SpaceFederation;
}

/** A mirrored space's origin: the hosting instance and the id it has there. */
export interface SpaceFederation {
  origin_domain: string;
  origin_id: string;
}

export interface CreateSpaceInput {
  name: string;
  description?: string;
  icon?: string;
  /** Build the space's sections, rooms and roles from a Discord server template. */
  template?: { source: 'discord'; code: string };
}

/** What a space made from a Discord template would hold (GET /spaces/templates/discord/:code). */
export interface DiscordTemplatePreview {
  source: 'discord';
  code: string;
  name: string;
  description: string;
  usage_count: number;
  /** Highest first, @everyone left out. */
  roles: { name: string; color: number; hoist: boolean }[];
  /** In the order the room list will show them; parent is the index of the room's section. */
  rooms: { name: string; type: number; parent?: number; announcement?: boolean; stage?: boolean; private?: boolean; age_restricted?: boolean }[];
  /** Channels of a kind Strafe has no room for (directories and the like). */
  skipped: number;
}

const DISCORD_TEMPLATE_CODE = /^[A-Za-z0-9]{2,64}$/;
const DISCORD_HOSTS = ['discord.com', 'discordapp.com', 'ptb.discord.com', 'canary.discord.com'];

/**
 * The template code in what someone pasted: a bare code, discord.new/CODE, or a
 * discord.com/template/CODE link. Null when it is none of those. The server checks again.
 */
export function discordTemplateCode(input: string): string | null {
  const s = input.trim();
  if (DISCORD_TEMPLATE_CODE.test(s)) return s;
  let url: URL;
  try {
    url = new URL(s.includes('://') ? s : `https://${s}`);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase().replace(/^www\./, '');
  const parts = url.pathname.split('/').filter(Boolean);
  let code = '';
  if (host === 'discord.new' && parts.length === 1) code = parts[0]!;
  else if (DISCORD_HOSTS.includes(host) && parts.length === 2 && parts[0] === 'template') code = parts[1]!;
  return DISCORD_TEMPLATE_CODE.test(code) ? code : null;
}

export function previewDiscordTemplate(code: string) {
  return api<DiscordTemplatePreview>(`/spaces/templates/discord/${encodeURIComponent(code)}`);
}

export function listSpaces() {
  return api<Space[]>('/spaces').then((list) => list.map(normalizeSpacePerms));
}

export function getSpace(id: string) {
  return api<Space>(`/spaces/${id}`).then(normalizeSpacePerms);
}

/** Room ids are strings; an empty string clears the setting. */
export interface PatchSpaceInput extends SpaceJoinPolicy {
  name?: string;
  description?: string;
  system_room_id?: string;
  system_room_flags?: number;
  /** Must be a text room in this space; an empty string turns birthday greetings off. */
  birthday_channel_id?: string;
  /** Greeting template, max 500 characters, `{user}` marks where the member is named. */
  birthday_message?: string;
  /** What a message said before an edit is kept 30 days for its author and the moderators. */
  edit_history?: boolean;
  /** Days after which messages are deleted in rooms that set nothing themselves, 0 for never
   * (stores/retention). */
  retention_days?: number;
  default_message_notifications?: number;
  afk_room_id?: string;
  afk_timeout?: number;
  widget_enabled?: boolean;
  widget_room_id?: string;
  verification_level?: number;
  automod_flags?: number;
  /** 1-50; 0 means the default of 5. */
  automod_mention_limit?: number;
}

/** spaces.system_room_flags bits - set = that notice is suppressed. */
export const SYSTEM_FLAG_SUPPRESS_JOIN = 1;
export const SYSTEM_FLAG_SUPPRESS_LEAVE = 2;

/** Verification levels (cumulative; members with any role are exempt). Same values as Discord's 0-3. */
export const VERIFICATION_NONE = 0;
export const VERIFICATION_LOW = 1; // verified email
export const VERIFICATION_MEDIUM = 2; // + account older than 5 minutes
export const VERIFICATION_HIGH = 3; // + member for 10 minutes
export const VERIFICATION_LEVELS = [VERIFICATION_NONE, VERIFICATION_LOW, VERIFICATION_MEDIUM, VERIFICATION_HIGH] as const;

/** spaces.automod_flags bits. Content rules only apply in channels the server can read (E2EE off). */
export const AUTOMOD_REPEATED_MESSAGES = 1;
export const AUTOMOD_INVITE_LINKS = 2;
export const AUTOMOD_MASS_MENTIONS = 4;
export const AUTOMOD_DEFAULT_MENTION_LIMIT = 5;
export const AUTOMOD_MAX_MENTION_LIMIT = 50;

/** Accepted afk_timeout values (seconds). */
export const AFK_TIMEOUTS = [60, 300, 900, 1800, 3600] as const;

export function patchSpace(spaceId: string, body: PatchSpaceInput) {
  return api<Space>(`/spaces/${spaceId}`, { method: 'PATCH', json: body });
}

export function createSpace(input: CreateSpaceInput) {
  return api<Space>('/spaces', {
    method: 'POST',
    json: {
      name: input.name.trim(),
      ...(input.description != null && input.description !== '' && { description: input.description.trim() }),
      ...(input.icon != null && input.icon !== '' && { icon: input.icon }),
      ...(input.template && { template: input.template }),
    },
  });
}

/** Room within a space (section, text channel, or voice channel). */
export interface SpaceRoom {
  id: string;
  type: number; // 3 = text, 4 = voice, 5 = section, 6 = thread, 7 = forum, 8 = link
  name: string;
  topic?: string;
  slowmode_seconds?: number;
  position: number;
  space_id?: string;
  parent_id?: string;
  last_message_id?: string;
  last_read_message_id?: string;
  mention_count?: number;
  /** This user's own per-room notification settings - never visible to anyone else. */
  muted?: boolean;
  muted_until?: string;
  /** 0 = follow the global default for this room type, 1 = all, 2 = mentions only, 3 = none. */
  notify_mode?: number;
  /** Text rooms only. Off by default for spaces; when on, messages are Megolm-encrypted
   * client-side and the server only ever stores ciphertext. */
  e2ee_enabled?: boolean;
  /** A text/voice channel follows its parent section's permission overrides (Discord category
   * sync) instead of its own. Resolved client-side in spacePermissions.channelOverridesSource. */
  permissions_synced?: boolean;
  /** Text rooms only: an announcement room, which other spaces follow and whose messages reach
   * them when someone publishes them. Never end-to-end encrypted. */
  announcement?: boolean;
  /** Voice rooms only: a stage, where everyone arrives in the audience and a moderator brings
   * people up to speak. Set when the room is made and never changed. */
  stage?: boolean;
  /** Marked for people aged 18 and over. Its threads and a marked space's rooms are too, without
   * saying so themselves: ask stores/ageRestricted. */
  age_restricted?: boolean;
  /** A spoiler room: people are told what it is about and asked before it opens (stores/roomGates). */
  spoiler?: boolean;
  /** Days after which this room's messages are deleted. Absent or 0 follows the space, -1 keeps
   * them all: ask stores/retention. */
  retention_days?: number;
  /** Voice rooms only: connection cap (0 = unlimited) and audio bitrate in bits per
   * second (0 = the 64 kbps default). */
  user_limit?: number;
  bitrate?: number;
  /** Threads (type 6): Discord's thread metadata plus the counts and whether the viewer has
   * joined. Permissions come from the parent channel (`parent_id`). */
  thread?: ThreadInfo;
  /** Link rooms (type 8): where the room goes when it is clicked. */
  link_url?: string;
  /** Forum rooms (type 7): tags, defaults. Its guidelines are `topic`. */
  forum?: ForumSettings;
  /** Forum posts (a thread whose parent is a forum): its tags and pin. */
  post?: PostInfo;
  /** Per-room permission overrides, carried on the room like Discord's
   * `permission_overwrites` on a channel. Always present on READY / GET /spaces/:id/rooms
   * (empty arrays when there are none) and kept current by SPACE_ROOM_*OVERRIDE_* events,
   * so opening a channel never has to fetch them. */
  permission_overrides?: SpaceRoomOverride[];
  user_overrides?: SpaceRoomUserOverride[];
  /** The room's global identity when its space spans instances (see rooms.federation);
   * what the E2EE engine keys the channel's Megolm sessions by. */
  federation?: { origin_domain: string; origin_id: string };
  /** What the room is bridged with (public summaries; READY, room payloads, BRIDGE_* events).
   * Absent when the server sent none; an empty list when it is bridged with nothing. */
  bridges?: BridgeSummary[];
  created_at: string;
  updated_at?: string;
}

export function getSpaceRooms(spaceId: string) {
  return api<SpaceRoom[]>(`/spaces/${spaceId}/rooms`).then((list) => list.map(normalizeRoomPerms));
}

export function createSpaceRoom(
  spaceId: string,
  body: {
    name: string;
    type: number;
    parent_id?: string;
    e2ee_enabled?: boolean;
    user_limit?: number;
    bitrate?: number;
    stage?: boolean;
    age_restricted?: boolean;
    spoiler?: boolean;
    link_url?: string;
    forum?: ForumSettings;
  }
) {
  return api<SpaceRoom>(`/spaces/${spaceId}/rooms`, { method: 'POST', json: body });
}

export function reorderSpaceRooms(
  spaceId: string,
  body: {
    scope: 'sections' | 'channels';
    parent_section_id?: string | null;
    room_ids: string[];
  }
) {
  return api<void>(`/spaces/${spaceId}/rooms/reorder`, { method: 'POST', json: body });
}

export function moveSpaceChannel(
  spaceId: string,
  body: {
    channel_id: string;
    parent_section_id?: string | null;
    before_room_id?: string | null;
  }
) {
  return api<void>(`/spaces/${spaceId}/rooms/move`, { method: 'POST', json: body });
}

/**
 * The member's space profile, as every member serialization carries it (REST rows,
 * SPACE_MEMBER_ADD / SPACE_MEMBER_UPDATE). Each one overrides the global profile inside that
 * one space only; null (or blank) means "no override, show the global value".
 *
 * They are separate keys rather than overwriting `avatar`/`bio`/... on the member because
 * USER_UPDATE writes the global profile onto every member row: an override stored in the
 * global keys would be reverted by the member's next global profile edit.
 */
export const SPACE_PROFILE_KEYS = ['nick', 'space_avatar', 'space_banner', 'space_about_me', 'space_bio', 'space_pronouns'] as const;

export interface SpaceProfileFields {
  nick?: string | null;
  space_avatar?: string | null;
  space_banner?: string | null;
  space_about_me?: string | null;
  space_bio?: string | null;
  space_pronouns?: string | null;
}

/** Member in a space – mirrors RoomParticipant with optional metadata. The RoomParticipant
 * keys are always the member's GLOBAL profile; the space profile is the `SpaceProfileFields`
 * keys, overlaid at render time by lib/spaceProfile's resolveProfile. */
export interface SpaceMember extends RoomParticipant, SpaceProfileFields {
  joined_at?: string;
  roles?: string[];
}

/**
 * A partial space-profile write (PATCH /spaces/:id/members/:userId). An absent key is left
 * alone; null or "" clears it. Avatar and banner can only be cleared here - an image is set
 * through the upload endpoints, so the server only ever stores its own Nebula URLs.
 *
 * On yourself (`@me`) every key is allowed. On someone else a moderator with Manage Nicknames
 * who outranks them may set or clear `nick` and clear (null only) the other five.
 */
export type SpaceProfilePatch = {
  nick?: string | null;
  avatar?: null;
  banner?: null;
  about_me?: string | null;
  bio?: string | null;
  pronouns?: string | null;
};

/** One member with their space profile. `userId` may be `@me`. Never touches a store: the
 * caller upserts the result (`upsertSpaceMember`), so web and mobile follow one rule. */
export function getSpaceMember(spaceId: string, userId: string) {
  // Not encodeURIComponent: the server's route params stay percent-encoded, so "%40me" would
  // not match "@me", and real user ids are digits anyway.
  return api<SpaceMember>(`/spaces/${spaceId}/members/${userId}`);
}

/** Write part of a space profile; returns the updated member. Like getSpaceMember, the caller
 * upserts the result. A request that changes nothing comes back unchanged with no event. */
export function patchSpaceMember(spaceId: string, userId: string, patch: SpaceProfilePatch) {
  return api<SpaceMember>(`/spaces/${spaceId}/members/${userId}`, { method: 'PATCH', json: patch });
}

async function uploadSpaceMemberImage(spaceId: string, kind: 'avatar' | 'banner', file: File): Promise<SpaceMember> {
  const form = new FormData();
  form.append('file', file);
  const token = getSessionToken();
  const headers: HeadersInit = {};
  if (token) headers['Authorization'] = `Bearer ${token}`;
  const res = await fetch(`${getApiUrl()}/spaces/${spaceId}/members/@me/${kind}`, {
    method: 'POST',
    body: form,
    headers,
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: string; code?: string } & Record<string, unknown>;
    throw new ApiError(err.error ?? `HTTP ${res.status}`, res.status, undefined, err.code, err);
  }
  return res.json() as Promise<SpaceMember>;
}

/** Multipart upload of your own space avatar (returned as `space_avatar`). Only membership is
 * needed. The caller upserts the returned member. */
export function uploadSpaceMemberAvatar(spaceId: string, file: File): Promise<SpaceMember> {
  return uploadSpaceMemberImage(spaceId, 'avatar', file);
}

/** Multipart upload of your own space banner (returned as `space_banner`). */
export function uploadSpaceMemberBanner(spaceId: string, file: File): Promise<SpaceMember> {
  return uploadSpaceMemberImage(spaceId, 'banner', file);
}

export interface SpaceRole {
  id: string;
  name: string;
  permissions: number;
  /** Higher outranks lower; @everyone is 0 and custom roles are unique from 1 up (an instance
   * from before that may still have ties - lib/roleOrder breaks them as the server does). */
  position: number;
  color: number;
  hoist: boolean;
  mentionable: boolean;
  /** Set when a bot install created the role (the bot's user id): it can be edited but
   * not deleted or given to anyone else, and it leaves with the bot. */
  bot_id?: string;
  created_at: string;
  updated_at: string;
}

/** A thread's state as the server keeps it (see api/threads.ts). */
export const ROOM_TYPE_FORUM = 7;
export const ROOM_TYPE_LINK = 8;
export const FORUM_SORT_ACTIVITY = 0;
export const FORUM_SORT_CREATION = 1;
export const FORUM_LAYOUT_LIST = 1;
export const FORUM_LAYOUT_GALLERY = 2;
export const MAX_FORUM_TAGS = 20;
export const MAX_POST_TAGS = 5;
export const MAX_FORUM_TAG_NAME = 50;
export const MAX_FORUM_GUIDELINES = 4096;

/** A Unicode emoji (`name`) or one of the space's custom emoji (`id`). */
export interface ForumEmoji {
  id?: string;
  name?: string;
}

export interface ForumTag {
  /** Absent (or unknown to the server) for a tag being created. */
  id: string;
  name: string;
  emoji?: ForumEmoji;
  /** Only members with Manage Threads may apply or remove it. */
  moderated?: boolean;
}

export interface ForumSettings {
  tags: ForumTag[];
  require_tag?: boolean;
  default_reaction?: ForumEmoji;
  /** FORUM_SORT_* */
  sort_order: number;
  /** FORUM_LAYOUT_* */
  layout: number;
}

export interface PostInfo {
  tags?: string[];
  pinned?: boolean;
}

export interface ThreadInfo {
  archived: boolean;
  archived_at?: string;
  locked: boolean;
  private: boolean;
  invitable: boolean;
  auto_archive_minutes: number;
  owner_id: string;
  starter_message_id?: string;
  last_active_at?: string;
  message_count: number;
  member_count: number;
  /** Whether the viewer is a member (gets notified, sees it nested in the sidebar). */
  joined: boolean;
}

export interface SpaceRoomOverride {
  role_id: string;
  allow: number;
  deny: number;
  created_at: string;
  updated_at: string;
}

export interface SpaceRoomUserOverride {
  user_id: string;
  allow: number;
  deny: number;
  created_at: string;
  updated_at: string;
}

/** Compact public profile embedded in moderation payloads (invites, bans, audit log). */
export interface UserSummary {
  id: string;
  username: string;
  display_name: string;
  avatar?: string;
  bot?: boolean;
}

export interface SpaceInvite {
  code: string;
  space_id: string;
  inviter_id: string;
  inviter?: UserSummary;
  /** 0 = unlimited */
  max_uses: number;
  current_uses: number;
  /** Absent = never expires */
  expires_at?: string;
  created_at: string;
}

export interface CreateInviteInput {
  /** 0 = never expires (max 30 days) */
  max_age_seconds?: number;
  /** 0 = unlimited (max 1000) */
  max_uses?: number;
}

export function listSpaceInvites(spaceId: string) {
  return api<SpaceInvite[]>(`/spaces/${spaceId}/invites`);
}

export function deleteSpaceInvite(spaceId: string, code: string) {
  return api<void>(`/spaces/${spaceId}/invites/${encodeURIComponent(code)}`, { method: 'DELETE' });
}

/** Set or clear an official space's vanity link (an empty code clears it). Requires Manage space or the owner. */
export function setSpaceVanityURL(spaceId: string, code: string) {
  return api<Space>(`/spaces/${spaceId}/vanity-url`, { method: 'PATCH', json: { code } });
}

export type AuditActionType =
  | 'space_update'
  | 'room_create'
  | 'room_update'
  | 'room_delete'
  | 'role_create'
  | 'role_update'
  | 'role_delete'
  | 'member_kick'
  | 'member_ban_add'
  | 'member_ban_remove'
  | 'member_ban_appeal_deny'
  | 'member_timeout'
  | 'member_timeout_end'
  | 'automod_rule_create'
  | 'automod_rule_update'
  | 'automod_rule_delete'
  | 'automod_warn'
  | 'automod_block'
  | 'automod_timeout'
  | 'member_note_add'
  | 'member_note_delete'
  | 'event_create'
  | 'event_update'
  | 'event_delete'
  | 'member_roles_update'
  | 'member_nick_update'
  | 'member_profile_reset'
  | 'bot_add'
  | 'command_settings_update'
  | 'bot_reports_dismiss'
  | 'bot_blocked'
  | 'member_blocked'
  | 'invite_create'
  | 'invite_delete'
  | 'vanity_update'
  | 'emoji_create'
  | 'emoji_update'
  | 'emoji_delete'
  | 'override_update'
  | 'override_delete'
  | 'member_voice_mute'
  | 'member_voice_deafen'
  | 'member_voice_move'
  | 'member_voice_disconnect'
  | 'member_stage'
  | 'webhook_create'
  | 'webhook_update'
  | 'webhook_delete'
  | 'webhook_token_reset'
  | 'bridge_create'
  | 'bridge_update'
  | 'bridge_delete'
  | 'bridge_puppet_block'
  | 'bridge_puppet_unblock'
  | 'bridge_consent_update';

export const AUDIT_ACTION_TYPES: AuditActionType[] = [
  'space_update',
  'room_create',
  'room_update',
  'room_delete',
  'role_create',
  'role_update',
  'role_delete',
  'member_kick',
  'member_ban_add',
  'member_ban_remove',
  'member_ban_appeal_deny',
  'member_timeout',
  'member_timeout_end',
  'automod_rule_create',
  'automod_rule_update',
  'automod_rule_delete',
  'automod_warn',
  'automod_block',
  'automod_timeout',
  'member_note_add',
  'member_note_delete',
  'event_create',
  'event_update',
  'event_delete',
  'member_roles_update',
  'member_nick_update',
  'member_profile_reset',
  'bot_add',
  'command_settings_update',
  'bot_reports_dismiss',
  'bot_blocked',
  'member_blocked',
  'invite_create',
  'invite_delete',
  'vanity_update',
  'emoji_create',
  'emoji_update',
  'emoji_delete',
  'override_update',
  'override_delete',
  'member_voice_mute',
  'member_voice_deafen',
  'member_voice_move',
  'member_voice_disconnect',
  'member_stage',
  'webhook_create',
  'webhook_update',
  'webhook_delete',
  'webhook_token_reset',
  'bridge_create',
  'bridge_update',
  'bridge_delete',
  'bridge_puppet_block',
  'bridge_puppet_unblock',
  'bridge_consent_update',
];

export interface AuditLogEntry {
  id: string;
  action_type: AuditActionType | string;
  /** Actor */
  user_id: string;
  /** Depends on the action: user id, role id, room id, invite code, emoji id, "room:role:id" */
  target_id: string;
  changes?: Record<string, { old?: unknown; new?: unknown }>;
  reason?: string;
  created_at: string;
}

export interface AuditLogPage {
  entries: AuditLogEntry[];
  users: Record<string, UserSummary>;
}

export function listSpaceAuditLog(spaceId: string, opts: { before?: string; limit?: number; action?: string } = {}) {
  const q = new URLSearchParams();
  if (opts.before) q.set('before', opts.before);
  if (opts.limit) q.set('limit', String(opts.limit));
  if (opts.action) q.set('action', opts.action);
  const qs = q.toString();
  return api<AuditLogPage>(`/spaces/${spaceId}/audit-log${qs ? `?${qs}` : ''}`);
}

/** Public widget document (no auth). Rejects when the widget is disabled. */
export interface SpaceWidget {
  id: string;
  name: string;
  icon: string;
  description: string;
  member_count: number;
  presence_count: number;
  instant_invite: string | null;
  invite_room_name?: string;
}

export function spaceWidgetUrl(spaceId: string): string {
  return `${apiUrl()}/spaces/${spaceId}/widget.json`;
}

export function getSpaceWidget(spaceId: string): Promise<SpaceWidget> {
  return fetch(spaceWidgetUrl(spaceId)).then((res) => {
    if (!res.ok) throw new ApiError(`HTTP ${res.status}`, res.status);
    return res.json() as Promise<SpaceWidget>;
  });
}

export function listSpaceMembers(spaceId: string) {
  return api<SpaceMember[]>(`/spaces/${spaceId}/members`);
}

/** Remove a member; they can rejoin with a new invite. Requires Kick Members (or owner). */
export function kickSpaceMember(spaceId: string, userId: string) {
  return api<void>(`/spaces/${spaceId}/members/${userId}`, { method: 'DELETE' });
}

export interface SpaceBan {
  user_id: string;
  user?: UserSummary;
  reason?: string;
  banned_by: string;
  banned_by_user?: UserSummary;
  created_at: string;
  /** When it ends by itself; absent for a ban that stays. */
  expires_at?: string;
  /** The banned person's one appeal, if they sent it. */
  appeal?: {
    status: 'open' | 'denied';
    text: string;
    created_at: string;
    decided_by?: string;
    decided_by_user?: UserSummary;
    decided_at?: string;
  };
}

/** Remove a member and block them from rejoining until unbanned, or for `duration` seconds.
 * Requires Ban Members (or owner). */
export function banSpaceMember(spaceId: string, userId: string, reason?: string, duration?: number) {
  return api<void>(`/spaces/${spaceId}/bans/${userId}`, {
    method: 'POST',
    json: { ...(reason ? { reason } : {}), ...(duration ? { duration } : {}) },
  });
}

export function unbanSpaceMember(spaceId: string, userId: string) {
  return api<void>(`/spaces/${spaceId}/bans/${userId}`, { method: 'DELETE' });
}

export function listSpaceBans(spaceId: string) {
  return api<SpaceBan[]>(`/spaces/${spaceId}/bans`);
}

/** Leave a space. The owner must transfer ownership or delete the space instead. */
export function leaveSpace(spaceId: string) {
  return api<void>(`/spaces/${spaceId}/leave`, { method: 'POST' });
}

/**
 * Hand the space to another member. Owner only - an Administrator can neither give the
 * space away nor take it. The previous owner stays a member.
 */
export function transferSpaceOwnership(spaceId: string, userId: string) {
  return api<Space>(`/spaces/${spaceId}/transfer-ownership`, { method: 'POST', json: { user_id: userId } });
}

/**
 * Delete a space and everything in it. Owner only and irreversible; `name` must be the
 * space's own name, which the server checks too rather than trusting the dialog.
 */
export function deleteSpace(spaceId: string, name: string) {
  return api<void>(`/spaces/${spaceId}`, { method: 'DELETE', json: { name } });
}

/** Mark every text/voice room in the space read - Discord's per-server "Mark As Read". */
export function ackAllSpaceRooms(spaceId: string) {
  return api<void>(`/spaces/${spaceId}/ack-all`, { method: 'POST' });
}

export function createSpaceInvite(spaceId: string, opts?: CreateInviteInput) {
  return api<SpaceInvite>(`/spaces/${spaceId}/invites`, { method: 'POST', ...(opts ? { json: opts } : {}) });
}

/** Public invite preview (no auth). */
/** How many members a space has from one instance; `admitted`: more could join from there. */
export interface InstanceMembers {
  domain: string;
  members: number;
  bots: number;
  admitted: boolean;
}

/** Requires Manage Space. The instance hosting the space comes first, then the most members. */
export function listSpaceInstances(spaceId: string) {
  return api<InstanceMembers[]>(`/spaces/${spaceId}/instances`);
}

/** Kick the members the space would not let in today, some at a time: call it until none are
 * `remaining`. `kept` are those the caller may not remove. Requires Kick Members. */
export function removeOutsiders(spaceId: string) {
  return api<{ removed: number; kept: number; remaining: number }>(`/spaces/${spaceId}/instances/remove-outsiders`, { method: 'POST' });
}

export interface InvitePreview {
  /** Your instance's accounts may not join. */
  closed?: boolean;
  space: Space;
  inviter?: { display_name: string };
  member_count?: number;
}

/**
 * An invite code as people share it: the code alone for a space on this instance, or
 * `code@domain` for one hosted elsewhere (joining goes through that instance). Codes are
 * passed to the API percent-encoded because of the "@".
 */
export function parseInviteCode(raw: string): { code: string; domain: string } | null {
  const s = raw.trim();
  const at = s.lastIndexOf('@');
  const code = at >= 0 ? s.slice(0, at) : s;
  const domain = at >= 0 ? s.slice(at + 1).toLowerCase() : '';
  if (!/^[A-Za-z0-9-]{1,64}$/.test(code)) return null;
  if (at >= 0 && !/^[A-Za-z0-9.-]+(?::\d+)?$/.test(domain)) return null;
  return { code, domain };
}

/** The invite code inside an invite URL from any Strafe instance, or the raw code typed as-is. */
export function inviteCodeFromInput(raw: string): string | null {
  const s = raw.trim();
  const m = s.match(/\/invite\/([^/?#\s]+)\/?(?:[?#].*)?$/);
  const candidate = m ? decodeURIComponent(m[1]) : s;
  return parseInviteCode(candidate) ? candidate : null;
}

export function getInvitePreview(code: string): Promise<InvitePreview> {
  return fetch(`${getApiUrl()}/spaces/invites/${encodeURIComponent(code)}`)
    .then((res) => {
      if (!res.ok) {
        return res.json().then((body: { error?: string }) => {
          throw new Error(body.error ?? `HTTP ${res.status}`);
        });
      }
      return res.json() as Promise<InvitePreview>;
    });
}

export function joinSpaceByInvite(code: string) {
  return api<Space>(`/spaces/invites/${encodeURIComponent(code)}/join`, { method: 'POST' });
}

export function getSessionToken(): string | null {
  return localStorage.getItem('session_token');
}

/** Multipart upload; Nebula URL is returned on the space as `icon`. Requires Manage space (or owner). */
export async function uploadSpaceIcon(spaceId: string, file: File): Promise<Space> {
  const form = new FormData();
  form.append('file', file);
  const token = getSessionToken();
  const headers: HeadersInit = {};
  if (token) headers['Authorization'] = `Bearer ${token}`;
  const res = await fetch(`${getApiUrl()}/spaces/${spaceId}/icon`, {
    method: 'POST',
    body: form,
    headers,
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: string };
    throw new ApiError(err.error ?? `HTTP ${res.status}`, res.status);
  }
  return res.json() as Promise<Space>;
}

/** Multipart upload; Nebula URL is returned on the space as `banner`. Requires Manage space (or owner). */
export async function uploadSpaceBanner(spaceId: string, file: File): Promise<Space> {
  const form = new FormData();
  form.append('file', file);
  const token = getSessionToken();
  const headers: HeadersInit = {};
  if (token) headers['Authorization'] = `Bearer ${token}`;
  const res = await fetch(`${getApiUrl()}/spaces/${spaceId}/banner`, {
    method: 'POST',
    body: form,
    headers,
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: string };
    throw new ApiError(err.error ?? `HTTP ${res.status}`, res.status);
  }
  return res.json() as Promise<Space>;
}

/** Remove the space banner (Manage Space). */
export function removeSpaceBanner(spaceId: string): Promise<Space> {
  return api<Space>(`/spaces/${spaceId}/banner`, { method: 'DELETE' });
}

export function listSpaceRoles(spaceId: string) {
  return api<SpaceRole[]>(`/spaces/${spaceId}/roles`).then((list) => list.map(normalizeRole));
}

/** A new role goes in at position 1, just above @everyone (Discord's default), so whoever made
 * it can manage it. Only the unbroken run of roles directly above it moves up one; roles above a
 * gap keep their positions. Read the new positions from the response and SPACE_UPDATE rather
 * than working them out. */
export function createSpaceRole(
  spaceId: string,
  body: { name: string; permissions: PermInput; color?: number; hoist?: boolean; mentionable?: boolean }
) {
  return api<SpaceRole>(`/spaces/${spaceId}/roles`, {
    method: 'POST',
    json: { ...body, permissions: toWire(body.permissions) },
  }).then(normalizeRole);
}

/**
 * PATCH /spaces/:id/roles - Discord's Modify Guild Role Positions: move several roles at once,
 * all or nothing. Needs Manage Roles; except for the owner, every role listed must be below your
 * highest and so must every position asked for. Returns every role of the space.
 *
 * Build the list with lib/roleOrder (planRoleOrder), and save through saveSpaceRoleOrder, which
 * also covers instances from before this endpoint.
 */
export function reorderSpaceRoles(spaceId: string, positions: RolePosition[]): Promise<SpaceRole[]> {
  return api<SpaceRole[]>(`/spaces/${spaceId}/roles`, { method: 'PATCH', json: positions }).then((list) =>
    list.map(normalizeRole)
  );
}

/**
 * An instance older than an endpoint: 404 for a path it has no route for, 405 for one it only
 * routes other methods on - as opposed to the endpoint's own "not found" answers.
 */
function isMissingEndpoint(e: unknown, ownNotFound: readonly string[]): boolean {
  if (!isApiError(e)) return false;
  if (e.status === 405) return true;
  return e.status === 404 && !ownNotFound.includes(e.message.trim().toLowerCase());
}

/** What saveSpaceRoleOrder got back. */
export interface SavedRoleOrder {
  /** Every role of the space when `complete` - merge it in (stores/spaces mergeSpaceRoles), never
   * replace the list with it, as role events may have overtaken it; otherwise only the roles an
   * older instance returned for the single-role writes (upsert them). */
  roles: SpaceRole[];
  complete: boolean;
}

/**
 * Save a role order on any instance: PATCH /spaces/:id/roles, or - when the instance predates
 * it - the plan's single-role writes, one PATCH /spaces/:id/roles/:roleId after another in the
 * order given. Nothing is sent when the plan changes nothing.
 */
export async function saveSpaceRoleOrder(spaceId: string, plan: RoleOrderPlan): Promise<SavedRoleOrder> {
  if (plan.positions.length === 0) return { roles: [], complete: false };
  try {
    return { roles: await reorderSpaceRoles(spaceId, plan.positions), complete: true };
  } catch (e) {
    if (!isMissingEndpoint(e, ['role not found', 'space not found'])) throw e;
  }
  const roles: SpaceRole[] = [];
  for (const w of plan.sequential) {
    roles.push(await patchSpaceRole(spaceId, w.id, { position: w.position }));
  }
  return { roles, complete: false };
}

/** `position` swaps the role with the one holding that position, or puts it there as sent when
 * the position is free, so positions stay unique. Except for the owner, both the role and the
 * position must be below your highest role. To reorder several roles use saveSpaceRoleOrder. */
export function patchSpaceRole(
  spaceId: string,
  roleId: string,
  body: Partial<{
    name: string;
    permissions: PermInput;
    position: number;
    color: number;
    hoist: boolean;
    mentionable: boolean;
  }>
) {
  const json = body.permissions === undefined ? body : { ...body, permissions: toWire(body.permissions) };
  return api<SpaceRole>(`/spaces/${spaceId}/roles/${roleId}`, { method: 'PATCH', json }).then(normalizeRole);
}

export function deleteSpaceRole(spaceId: string, roleId: string) {
  return api<void>(`/spaces/${spaceId}/roles/${roleId}`, { method: 'DELETE' });
}

/**
 * Replace a member's custom roles (@everyone is implied). As on Discord only the roles decide:
 * any member may be changed - yourself, the owner, someone ranked above you - as long as every
 * role added or taken away is below your own highest (owner: any). Roles at or above it that the
 * member holds are kept whatever the list says, and a bot's managed role never moves. Every
 * instance has this, so the client's role toggles use it.
 */
export function setMemberSpaceRoles(spaceId: string, userId: string, roleIds: string[]) {
  return api<void>(`/spaces/${spaceId}/members/${userId}/roles`, {
    method: 'PUT',
    json: { role_ids: roleIds },
  });
}

/**
 * PUT /spaces/:id/members/:userId/roles/:roleId - Discord's Add Guild Member Role: one role, as
 * an atomic add, so two bots giving out different roles at once cannot undo each other (once
 * the space's origin is up to date; a space mirrored from an older origin gets a full-list write
 * instead). 204, also when they already have it. The same rules as setMemberSpaceRoles;
 * instances from before October 2026 answer 404 or 405.
 */
export function addMemberSpaceRole(spaceId: string, userId: string, roleId: string) {
  return api<void>(`/spaces/${spaceId}/members/${userId}/roles/${roleId}`, { method: 'PUT' });
}

/** DELETE /spaces/:id/members/:userId/roles/:roleId - Remove Guild Member Role; see addMemberSpaceRole. */
export function removeMemberSpaceRole(spaceId: string, userId: string, roleId: string) {
  return api<void>(`/spaces/${spaceId}/members/${userId}/roles/${roleId}`, { method: 'DELETE' });
}

export function listRoomPermissionOverrides(spaceId: string, roomId: string) {
  return api<SpaceRoomOverride[]>(`/spaces/${spaceId}/rooms/${roomId}/overrides`).then((list) =>
    list.map(normalizeOverride)
  );
}

export function putRoomPermissionOverride(
  spaceId: string,
  roomId: string,
  roleId: string,
  body: { allow: PermInput; deny: PermInput }
) {
  return api<void>(`/spaces/${spaceId}/rooms/${roomId}/overrides/${roleId}`, {
    method: 'PUT',
    json: { allow: toWire(body.allow), deny: toWire(body.deny) },
  });
}

export function deleteRoomPermissionOverride(spaceId: string, roomId: string, roleId: string) {
  return api<void>(`/spaces/${spaceId}/rooms/${roomId}/overrides/${roleId}`, { method: 'DELETE' });
}

export function listRoomUserPermissionOverrides(spaceId: string, roomId: string) {
  return api<SpaceRoomUserOverride[]>(`/spaces/${spaceId}/rooms/${roomId}/overrides/users`).then((list) =>
    list.map(normalizeOverride)
  );
}

export function putRoomUserPermissionOverride(
  spaceId: string,
  roomId: string,
  userId: string,
  body: { allow: PermInput; deny: PermInput }
) {
  return api<void>(`/spaces/${spaceId}/rooms/${roomId}/overrides/users/${userId}`, {
    method: 'PUT',
    json: { allow: toWire(body.allow), deny: toWire(body.deny) },
  });
}

export function deleteRoomUserPermissionOverride(spaceId: string, roomId: string, userId: string) {
  return api<void>(`/spaces/${spaceId}/rooms/${roomId}/overrides/users/${userId}`, { method: 'DELETE' });
}

/** Partial update: only the fields present are written. */
export function patchSpaceRoom(
  spaceId: string,
  roomId: string,
  body: {
    name?: string;
    topic?: string;
    slowmode_seconds?: number;
    e2ee_enabled?: boolean;
    user_limit?: number;
    bitrate?: number;
    permissions_synced?: boolean;
    announcement?: boolean;
    age_restricted?: boolean;
    spoiler?: boolean;
    retention_days?: number;
    link_url?: string;
    forum?: ForumSettings;
  }
) {
  return api<void>(`/spaces/${spaceId}/rooms/${roomId}`, { method: 'PATCH', json: body });
}

export function deleteSpaceRoom(spaceId: string, roomId: string) {
  return api<void>(`/spaces/${spaceId}/rooms/${roomId}`, { method: 'DELETE' });
}
