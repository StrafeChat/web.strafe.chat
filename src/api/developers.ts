import { api, getApiUrl } from './client';
import { publicWebOrigin } from '../lib/runtimeConfig';
import { ApiError } from './ApiError';
import { toWire, type PermWire } from '../lib/permBits';

/**
 * Developer platform: OAuth2 applications and their bots. An application's client_id is its
 * id; the client secret and bot token are returned once at creation/reset and never again.
 * A bot's user id is the application's id, so an install link needs no lookup.
 */
export interface BotProfile {
  id: string;
  username: string;
  display_name: string;
  avatar: string;
  banner?: string;
  bio?: string;
  about_me?: string;
  accent_color?: string;
  public_flags?: number;
  bot: true;
  /** A bot of another instance: where it lives, and its id there. */
  home_domain?: string;
  origin_id?: string;
}

/** What a bot's developer says it does. Nobody checks it. */
export interface BotDisclosure {
  /** Reads what people write, rather than only the commands they use. */
  reads_messages: boolean;
  uses_voice: boolean;
  sends_pms: boolean;
  /** What it stores and for how long, in the developer's words. */
  stores?: string;
  privacy_url?: string;
  /** Show the developer's username. */
  show_owner?: boolean;
}

/** What is known about a bot: facts from the instance it lives on, and what its developer
 * `says`. Absent wherever that instance does not answer (or runs an older version). */
export interface BotAbout {
  created_at: string;
  /** When what it asks for, or says it does, last changed. */
  changed_at?: string;
  /** At least this many spaces; 0 is fewer than 10. */
  spaces: number;
  owner?: string;
  says?: BotDisclosure;
}

export interface Application {
  id: string;
  client_id: string;
  owner_id: string;
  name: string;
  description: string;
  icon: string;
  redirect_uris: string[];
  has_bot: boolean;
  bot_user_id?: string;
  bot?: BotProfile;
  /** Whether anyone who manages a space may add the bot, or only the owner. */
  bot_public: boolean;
  /** What the bot asks for when added from inside the app; read with parsePerm. */
  install_permissions?: PermWire;
  disclosure?: BotDisclosure;
  created_at: string;
}

/** What anyone may see of an application (consent screen, a bot's profile). */
export interface PublicApplication {
  id: string;
  name: string;
  description: string;
  icon: string;
  has_bot: boolean;
  bot_public: boolean;
  /** The developer's default install permissions; read with parsePerm. */
  install_permissions?: PermWire;
  bot?: BotProfile;
  about?: BotAbout;
}

export interface CreatedApplication extends Application {
  /** Shown once. */
  client_secret: string;
}

export interface BotAccount extends BotProfile {
  /** Shown once. */
  token: string;
}

export function listApplications() {
  return api<Application[]>('/applications');
}
export function createApplication(name: string) {
  return api<CreatedApplication>('/applications', { method: 'POST', json: { name } });
}
export function getApplication(id: string) {
  return api<Application>(`/applications/${encodeURIComponent(id)}`);
}
/** Public profile of any application - resolves a bot user id (= client id) to its app. */
export function getPublicApplication(id: string) {
  return api<PublicApplication>(`/applications/${encodeURIComponent(id)}/public`);
}
export function updateApplication(
  id: string,
  patch: {
    name?: string;
    description?: string;
    redirect_uris?: string[];
    bot_public?: boolean;
    /** '' removes the icon (upload a new one with uploadApplicationIcon). */
    icon?: string;
    /** A decimal string, as every permission written (bits 31 and up). */
    install_permissions?: string;
    disclosure?: BotDisclosure;
  },
) {
  return api<Application>(`/applications/${encodeURIComponent(id)}`, { method: 'PATCH', json: patch });
}
export function deleteApplication(id: string) {
  return api<void>(`/applications/${encodeURIComponent(id)}`, { method: 'DELETE' });
}
export function resetApplicationSecret(id: string) {
  return api<{ client_secret: string }>(`/applications/${encodeURIComponent(id)}/secret`, { method: 'POST' });
}
export function addBot(id: string) {
  return api<BotAccount>(`/applications/${encodeURIComponent(id)}/bot`, { method: 'POST' });
}
export function resetBotToken(id: string) {
  return api<{ token: string }>(`/applications/${encodeURIComponent(id)}/bot/token`, { method: 'POST' });
}

// ---- statistics -------------------------------------------------------------------------

/** One day (UTC). spaces and members are null when nobody counted them that day. */
export interface BotStatsDay {
  date: string;
  spaces: number | null;
  members: number | null;
  commands: number;
  answered: number;
  missed: number;
  presses: number;
  requests: number;
  refused: number;
  disconnects: number;
}

/** What the owner sees of their bot: totals, never who or in which space. */
export interface BotStats {
  days: BotStatsDay[];
  /** '' is every command past the ones counted apart. missed: the bot was offline. */
  commands: { name: string; uses: number; answered: number; missed: number }[];
  /** domain '' is this instance. */
  instances: { domain: string; spaces: number; members: number; uses: number }[];
  refusals: { status: number; count: number }[];
  /** How often it connected, and how that ended: by the bot, without a word, by the instance. */
  connections: { online: boolean; opened: number; closed: number; lost: number; dropped: number };
}

export type BotStatsRange = 7 | 30 | 90;

export function getBotStats(id: string, days: BotStatsRange) {
  return api<BotStats>(`/applications/${encodeURIComponent(id)}/stats?days=${days}`);
}

// ---- HTTP endpoint ----------------------------------------------------------------------

/** Where a bot gets its commands over HTTP; `url` is '' when it gets them on the gateway. */
export interface BotEndpoint {
  url: string;
  events: string[];
  /** Ed25519, hex: what the bot checks the instance's requests with. */
  public_key: string;
  /** Since when every event failed. */
  failing_since: string | null;
  /** No more events are sent, until it is saved again. */
  stopped: boolean;
  available_events: string[];
}

/** One request to the endpoint. It names no person, space or room. */
export interface BotDelivery {
  id: string;
  delivery_id?: string;
  kind: 'ping' | 'command' | 'press' | 'form' | 'autocomplete' | 'event';
  /** The command or event. */
  name: string;
  attempt: number;
  /** 0 when nothing came back. */
  status: number;
  /** '' when it arrived. */
  error: string;
  detail: string;
  ms: number;
  at: string;
  retry_at: string | null;
}

const endpointPath = (id: string) => `/applications/${encodeURIComponent(id)}/endpoint`;
export function getBotEndpoint(id: string) {
  return api<BotEndpoint>(endpointPath(id));
}
/** Checks the address first; a refusal's code is `endpoint_<BotDelivery.error>`. */
export function saveBotEndpoint(id: string, endpoint: { url: string; events: string[] }) {
  return api<BotEndpoint>(endpointPath(id), { method: 'PUT', json: endpoint });
}
export function removeBotEndpoint(id: string) {
  return api<void>(endpointPath(id), { method: 'DELETE' });
}
export function getBotDeliveries(id: string) {
  return api<BotDelivery[]>(`${endpointPath(id)}/deliveries`);
}

// ---- the bot's profile (edited by the application's owner) -------------------------------

export interface BotProfilePatch {
  display_name?: string;
  bio?: string;
  about_me?: string;
  accent_color?: string;
}
export function updateBotProfile(id: string, patch: BotProfilePatch) {
  return api<BotProfile>(`/applications/${encodeURIComponent(id)}/bot`, { method: 'PATCH', json: patch });
}

async function uploadBotImage(id: string, kind: 'avatar' | 'banner', file: File): Promise<BotProfile> {
  const form = new FormData();
  form.append('file', file);
  const headers: HeadersInit = {};
  const token = localStorage.getItem('session_token');
  if (token) headers['Authorization'] = `Bearer ${token}`;
  const res = await fetch(`${getApiUrl()}/applications/${encodeURIComponent(id)}/bot/${kind}`, {
    method: 'POST',
    body: form,
    headers,
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: string };
    throw new ApiError(err.error ?? `HTTP ${res.status}`, res.status);
  }
  return res.json() as Promise<BotProfile>;
}
/** Multipart upload of the application's own icon (consent screen, lists); answers its URL. */
export async function uploadApplicationIcon(id: string, file: File): Promise<{ icon: string }> {
  const form = new FormData();
  form.append('file', file);
  const headers: HeadersInit = {};
  const token = localStorage.getItem('session_token');
  if (token) headers['Authorization'] = `Bearer ${token}`;
  const res = await fetch(`${getApiUrl()}/applications/${encodeURIComponent(id)}/icon`, { method: 'POST', body: form, headers });
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error || `HTTP ${res.status}`);
  }
  return res.json() as Promise<{ icon: string }>;
}
/** Multipart avatar upload for the bot; the stored URL comes back on the profile. */
export function uploadBotAvatar(id: string, file: File) {
  return uploadBotImage(id, 'avatar', file);
}
/** Multipart banner upload for the bot. */
export function uploadBotBanner(id: string, file: File) {
  return uploadBotImage(id, 'banner', file);
}

// ---- OAuth2 (as an authorization server, for the consent screen) --------------------------

export type OAuthScope = 'identify' | 'email' | 'spaces' | 'spaces.join' | 'bot' | 'connections';

/** Every scope, in the order the URL generator and consent screen list them. */
export const OAUTH_SCOPES: OAuthScope[] = ['identify', 'email', 'spaces', 'spaces.join', 'bot', 'connections'];

/** i18n key segment for a scope (`spaces.join` would otherwise nest in i18next). */
export function scopeKey(scope: string): string {
  return scope.replace(/\./g, '_');
}

/** A space the consenting user may add a bot to, with the bits they may grant there. */
export interface InstallTarget {
  id: string;
  name: string;
  name_acronym: string;
  icon: string;
  /** A permission mask: read it with parsePerm (a number today, maybe a string later). */
  grantable_permissions: PermWire;
  /** What the bot may do there already; absent when it is not in the space. */
  current_permissions?: PermWire;
  /** The instance hosting the space when it is not this one: the bot is added through it. */
  hosted_on?: string;
}

export interface AuthorizeInfo {
  application: PublicApplication;
  /** The instance the application lives on when it is not this one (`client_id` was
   * `id@domain`). Only its bot can be added. */
  home_domain?: string;
  scopes: OAuthScope[];
  /** Present when `bot` is among the scopes. */
  bot?: BotProfile;
  /** The requested bot permissions; read with parsePerm. */
  permissions?: PermWire;
  spaces?: InstallTarget[];
}

export interface AuthorizeQuery {
  response_type: string;
  client_id: string;
  redirect_uri: string;
  scope: string;
  state?: string;
  permissions?: string;
  /** PKCE (RFC 7636), optional: forwarded untouched from the authorization URL to the
   * consent POST; the server stores the challenge with the code and the client proves the
   * verifier at the token endpoint. Only S256 is accepted. */
  code_challenge?: string;
  code_challenge_method?: string;
}

export function getAuthorizeInfo(q: AuthorizeQuery) {
  const params = new URLSearchParams({
    response_type: q.response_type,
    client_id: q.client_id,
    redirect_uri: q.redirect_uri,
    scope: q.scope,
  });
  if (q.permissions) params.set('permissions', q.permissions);
  return api<AuthorizeInfo>(`/oauth2/authorize/info?${params.toString()}`);
}

export interface AuthorizeResult {
  /** Where to send the browser (with ?code=&state=), or "" for a bare bot install. */
  location: string;
  space_id?: string;
  permissions?: PermWire;
}

/** Records consent (installing the bot when asked) and returns the redirect location. */
export function authorize(q: AuthorizeQuery & { space_id?: string; permissions?: string }) {
  return api<AuthorizeResult>('/oauth2/authorize', { method: 'POST', json: q });
}

export interface OAuthGrant {
  application_id: string;
  /** Absent when the application has since been deleted. */
  application?: PublicApplication;
  scopes: OAuthScope[];
  created_at: string;
}
export function listGrants() {
  return api<OAuthGrant[]>('/oauth2/@me/grants');
}
export function revokeGrant(appId: string) {
  return api<void>(`/oauth2/@me/grants/${encodeURIComponent(appId)}`, { method: 'DELETE' });
}

export interface AuthorizeUrlOptions {
  clientId: string;
  scopes: string[];
  redirectUri?: string;
  permissions?: number;
  spaceId?: string;
  state?: string;
}

function authorizeQuery(opts: AuthorizeUrlOptions): string {
  const params = new URLSearchParams({ response_type: 'code', client_id: opts.clientId, scope: opts.scopes.join(' ') });
  if (opts.redirectUri) params.set('redirect_uri', opts.redirectUri);
  if (opts.permissions !== undefined) params.set('permissions', toWire(opts.permissions));
  if (opts.spaceId) params.set('space_id', opts.spaceId);
  if (opts.state) params.set('state', opts.state);
  return params.toString();
}

/** The consent page for an application, opened inside the app (a tab, or the desktop app's
 * own popup window, which only shows pages of the app's origin). */
export function authorizeUrl(opts: AuthorizeUrlOptions): string {
  return `${window.location.origin}/oauth2/authorize?${authorizeQuery(opts)}`;
}

/** The same consent page as a link to hand to other people - the URL generator and the
 * "add my bot" link. On the instance's own address: in the desktop app the page's origin is
 * tauri://localhost, which opens nothing for anyone else. */
export function shareableAuthorizeUrl(opts: AuthorizeUrlOptions): string {
  return `${publicWebOrigin()}/oauth2/authorize?${authorizeQuery(opts)}`;
}
