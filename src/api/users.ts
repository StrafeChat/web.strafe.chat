import { api, getApiUrl } from './client';
import { ApiError } from './ApiError';
import type { User } from '../types/api';
import type { DeletionBlockers, DeletionCounts } from './instance';

export interface MeResponse {
  id: string;
  email: string;
  /** Whether a link sent to `email` was ever opened. Meaningful only on instances that can
   * send email (`instance.email.enabled`). */
  verified_email?: boolean;
  username: string;
  display_name: string;
  bio?: string;
  about_me?: string;
  /** Free-text pronouns ("they/them"), shown under the name on profiles. Max 40 characters. */
  pronouns?: string;
  /** Whether the account's birthday is announced in spaces that celebrate it. */
  birthday_opt_in?: boolean;
  /** "MM-DD" derived from the registration date of birth. Sent to the owner whether or
   * not they opted in, so the settings screen can show it; absent when no DOB is on file. */
  birthday?: string;
  avatar?: string;
  banner?: string;
  accent_color?: string;
  public_flags?: number;
  bot?: boolean;
  /** The instance's official account. */
  system?: boolean;
  /** When the account was created - a space's verification level can require a minimum age. */
  created_at?: string;
  /** The account default for bridges (spec 5.9): `deny` = don't copy my messages to other
   * platforms unless a space's own setting says otherwise; null/absent = leave it to spaces. */
  bridge_consent?: 'allow' | 'deny' | null;
  /** "Allow PMs from bots" turned off (private: only ever sent to the owner). */
  block_bot_pms?: boolean;
  presence?: unknown;
}

export function getMe() {
  return api<MeResponse>('/users/@me');
}

export interface PatchMeInput {
  display_name?: string;
  bio?: string;
  about_me?: string;
  /** Free text, max 40 characters. An empty string clears it. */
  pronouns?: string;
  /** Opt in (or out) of birthday announcements. The server keeps the index itself. */
  birthday_opt_in?: boolean;
  /** True stops bots from starting PMs with this account (Settings > Privacy). */
  block_bot_pms?: boolean;
  avatar?: string;
  banner?: string;
  accent_color?: string;
  presence?: {
    status?: 'online' | 'idle' | 'dnd' | 'offline' | 'invisible';
    custom_status?: string;
  };
}

/** Ask the server for a (new) verification link to the account's address. */
export function sendVerificationEmail() {
  return api<{ ok: true }>('/users/@me/email/verification', { method: 'POST' });
}

/** A change of address waiting for the link sent to the new one to be opened. */
export interface PendingEmailChange {
  /** The address that was asked for, in full (the person typed it). */
  email: string;
  /** RFC 3339, UTC. */
  expires_at: string;
}

/**
 * The account's address and any pending change, from `GET /users/@me/email` and every
 * change route. Session only: bots and OAuth2 tokens are refused. The address never goes
 * into AuthState.user - it stays out of the app-wide profile object.
 */
export interface EmailState {
  email: string;
  verified_email: boolean;
  pending: PendingEmailChange | null;
}

export interface EmailChangeInput {
  email: string;
  /** The current password; every change re-authenticates. */
  password: string;
  /** An authenticator code, when the account has a second factor. */
  code?: string;
  /** Or a recovery code (consumed). Never both. */
  recovery_code?: string;
}

export function getEmailState() {
  return api<EmailState>('/users/@me/email');
}

/** 202 with `pending` set when the instance can send email (a link goes to the new address);
 * 200 with the change already applied, unverified, when it cannot. */
export function requestEmailChange(input: EmailChangeInput) {
  return api<EmailState>('/users/@me/email', { method: 'POST', json: input });
}

export function resendEmailChange() {
  return api<EmailState>('/users/@me/email/pending/resend', { method: 'POST' });
}

export function cancelEmailChange() {
  return api<EmailState>('/users/@me/email/pending', { method: 'DELETE' });
}

/** Redeem the link's token. Needs the session of the account that asked for the change. */
export function confirmEmailChange(token: string) {
  return api<EmailState>('/users/@me/email/confirm', { method: 'POST', json: { token } });
}

/** GET /users/@me/deletion-preview: what deleting your own account would do. */
export interface OwnDeletionPreview {
  user_id: string;
  username: string;
  /** Why it cannot be deleted at all: `admin` for an instance administrator. */
  refusal: 'admin' | 'system' | 'remote' | null;
  blockers: DeletionBlockers;
  counts: Partial<DeletionCounts>;
}

export interface DeleteOwnAccountInput {
  /** The current password: deleting re-authenticates. */
  password: string;
  /** An authenticator code, when the account has a second factor. */
  code?: string;
  /** Or a recovery code (consumed). Never both. */
  recovery_code?: string;
  /** Must equal the username exactly (case-sensitive). */
  confirm_username: string;
  /** Delete the spaces you own here (otherwise they block the deletion). */
  delete_spaces: boolean;
  /** Delete the applications you own, and their bots (otherwise they block the deletion). */
  delete_applications: boolean;
}

export function getOwnDeletionPreview() {
  return api<OwnDeletionPreview>('/users/@me/deletion-preview');
}

/**
 * Delete your own account for good: every session ends (SESSION_REVOKED, reason
 * `self_deleted`), and the username and email are free again when this returns. A 409 with
 * code `blocked` carries fresh `blockers` in the error body.
 */
export function deleteOwnAccount(input: DeleteOwnAccountInput) {
  return api<{ deleted: true; spaces_deleted: { id: string; name: string }[]; applications_deleted: { id: string; name: string }[] }>(
    '/users/@me/delete',
    { method: 'POST', json: input },
  );
}

export function patchMe(input: PatchMeInput) {
  return api<MeResponse>('/users/@me', { method: 'PATCH', json: input });
}

export function toAuthUser(
  me: MeResponse,
): Pick<User, 'id' | 'username' | 'display_name'> & {
  avatar?: string;
  banner?: string;
  bio?: string;
  about_me?: string;
  pronouns?: string;
  birthday?: string;
  birthday_opt_in?: boolean;
  public_flags?: number;
  bot?: boolean;
  verified_email?: boolean;
  created_at?: string;
  bridge_consent?: 'allow' | 'deny';
  block_bot_pms?: boolean;
} {
  return {
    id: me.id,
    username: me.username,
    display_name: me.display_name,
    ...(me.avatar ? { avatar: me.avatar } : {}),
    ...(me.banner ? { banner: me.banner } : {}),
    ...(typeof me.bio === 'string' ? { bio: me.bio } : {}),
    ...(typeof me.about_me === 'string' ? { about_me: me.about_me } : {}),
    ...(typeof me.pronouns === 'string' ? { pronouns: me.pronouns } : {}),
    ...(typeof me.birthday === 'string' ? { birthday: me.birthday } : {}),
    ...(typeof me.birthday_opt_in === 'boolean' ? { birthday_opt_in: me.birthday_opt_in } : {}),
    ...(typeof me.public_flags === 'number' ? { public_flags: me.public_flags } : {}),
    ...(me.bot ? { bot: true } : {}),
    ...(typeof me.verified_email === 'boolean' ? { verified_email: me.verified_email } : {}),
    ...(typeof me.created_at === 'string' ? { created_at: me.created_at } : {}),
    ...(me.bridge_consent === 'deny' || me.bridge_consent === 'allow' ? { bridge_consent: me.bridge_consent } : {}),
    ...(me.block_bot_pms === true ? { block_bot_pms: true } : {}),
  };
}

/** Multipart avatar upload; Nebula URL is returned as avatar on the user object. */
export async function uploadAvatar(file: File): Promise<MeResponse> {
  const form = new FormData();
  form.append('file', file);
  const token = getToken();
  const headers: HeadersInit = {};
  if (token) headers['Authorization'] = `Bearer ${token}`;
  const res = await fetch(`${getApiUrl()}/users/@me/avatar`, {
    method: 'POST',
    body: form,
    headers,
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: string };
    throw new ApiError(err.error ?? `HTTP ${res.status}`, res.status);
  }
  return res.json() as Promise<MeResponse>;
}

/** Multipart banner upload; Nebula URL is returned as banner on the user object. */
export async function uploadBanner(file: File): Promise<MeResponse> {
  const form = new FormData();
  form.append('file', file);
  const token = getToken();
  const headers: HeadersInit = {};
  if (token) headers['Authorization'] = `Bearer ${token}`;
  const res = await fetch(`${getApiUrl()}/users/@me/banner`, {
    method: 'POST',
    body: form,
    headers,
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: string };
    throw new ApiError(err.error ?? `HTTP ${res.status}`, res.status);
  }
  return res.json() as Promise<MeResponse>;
}

function getToken(): string | null {
  return localStorage.getItem('session_token');
}

/** What the signed-in account and another have in common, as ids: friends of both, and the
 * spaces both are in. Both lists are already the caller's own (friends, spaces), so the
 * client names them from its stores. Empty for oneself and across a block. */
export interface UserMutuals {
  friends: string[];
  spaces: string[];
}

export function getUserMutuals(userId: string) {
  return api<UserMutuals>(`/users/${userId}/mutuals`);
}

/** A folder in the person's synced spaces list (GET/PUT /users/@me/space-layout). */
export interface SpaceLayoutFolder {
  id: string;
  name: string;
  color?: string;
  icon?: string;
  use_space_icons?: boolean;
  space_ids: string[];
  order: number;
}

/** How the person has arranged their spaces list, shared by all their clients. */
export interface SpaceLayout {
  /** Space and folder ids in rail order. */
  rail: string[];
  /** Their order of their spaces. */
  order: string[];
  folders: SpaceLayoutFolder[];
}

export interface SpaceLayoutReply {
  /** Null before any client has saved one. */
  layout: SpaceLayout | null;
  updated_at: string | null;
}

export function getSpaceLayout() {
  return api<SpaceLayoutReply>('/users/@me/space-layout');
}

export function putSpaceLayout(layout: SpaceLayout) {
  return api<SpaceLayoutReply>('/users/@me/space-layout', { method: 'PUT', json: layout });
}
