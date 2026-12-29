import { createStore } from 'solid-js/store';
import { api } from '../api/client';
import { ApiError } from '../api/ApiError';
import { getInstanceCapabilities } from '../api/instance';
import { getMe } from '../api/users';
import { disconnectStargate, onStargateEvent, setStargateRefusedHandler } from '../services/stargate/client';
import { auth, logout, markVoluntarySignOut } from './auth';
import { publicWebDomain } from '../lib/instanceDomain';
import { apiUrl } from '../lib/runtimeConfig';
import { regionSuspended, savedRegion, saveRegion } from '../lib/regionEndpoint';
import type { GifProviderId } from '../lib/gif/providers';

/**
 * What this client knows about the instance it's connected to. Federation info decides
 * how E2EE identities are formed: with a domain, every local user is @<id>:<domain> and
 * remote users keep their own home domain; without one, the pre-federation synthetic
 * server name is used so existing installs keep decrypting.
 */
export interface InstanceState {
  loaded: boolean;
  version: string;
  federationEnabled: boolean;
  /** This instance's federation domain ('' when federation is off). */
  domain: string;
  /** Public web hostname for local profile labels; never an encryption identity. */
  publicDomain: string;
  /** Official community chosen by the connected instance; empty hides the Home action. */
  communityInviteUrl: string;
  /** Registration challenge, when the instance runs one. The site key is public by design.
   * `apiUrl` is set only for providers the browser contacts directly (Cap). */
  captcha: { enabled: boolean; provider: string; siteKey: string; apiUrl: string };
  /** Voice/video calling (a LiveKit server is configured). Off hides every call control. */
  voiceEnabled: boolean;
  /** Registration needs an invite code. The registration form asks for one when this is
   * set; the server still decides, and waives it for the very first account. */
  inviteOnly: boolean;
  /** Whether the instance can send email at all (forgot-password exists, addresses have a
   * verification state) and whether a new account must verify before it can sign in. */
  email: { enabled: boolean; verificationRequired: boolean };
  /** The signed-in account administers this instance. Asked of the server after every
   * connection; false until it answers, which is the safe way to be wrong. */
  instanceAdmin: boolean;
  /** GIF providers the instance has an API key for and proxies (GET /gifs/*). The keys
   * themselves never reach the client. Empty means the GIF tab shows "not configured". */
  gifProviders: GifProviderId[];
  /** The instance shows game activity ("Playing X") and accepts it over the gateway (op 9).
   * The desktop app reports nothing to an instance without it. */
  activitiesEnabled: boolean;
  /** The instance looks up game details (cover, genres, year) on IGDB for what people play
   * (POST /games/lookup). Off: activities show the name alone. */
  gameDetails: boolean;
  /** The instance takes a song beside the game in op 9 and shows it (`presence.listening`).
   * Off on an instance from before it, which refuses the whole report when it has a song. */
  listeningEnabled: boolean;
  /** The instance keeps opt-in recent activity (/users/@me/recent-activity). */
  recentActivity: boolean;
  /** Single sign-on through the operator's identity provider: 'off', 'optional' (a button
   * beside the password form) or 'required' (the only way in, administrators aside). */
  sso: { mode: SsoMode; buttonLabel: string };
  /** A space can start from a Discord server template, which the instance fetches from
   * Discord (the browser never contacts Discord). Operators can turn it off. */
  discordTemplates: boolean;
  /** The operator allows age-restricted rooms and spaces. Off, nobody here is shown any. */
  ageRestricted: boolean;
  /** Days an encryption device may go unused before the instance removes it; 0 when it never does. */
  deviceIdleDays: number;
  /** Places the instance runs in that a person may pick from (Settings -> Region). Empty when
   * it runs in one, or its operator offers no choice. */
  regions: InstanceRegion[];
}

export interface InstanceRegion {
  id: string;
  /** A place name from the operator, shown as it is. */
  name: string;
  apiUrl: string;
  stargateUrl: string;
  lat: number;
  lon: number;
}

export type SsoMode = 'off' | 'optional' | 'required';

export const [instance, setInstance] = createStore<InstanceState>({
  loaded: false,
  version: '',
  federationEnabled: false,
  domain: '',
  publicDomain: '',
  communityInviteUrl: '',
  captcha: { enabled: false, provider: '', siteKey: '', apiUrl: '' },
  voiceEnabled: false,
  inviteOnly: false,
  email: { enabled: false, verificationRequired: false },
  instanceAdmin: false,
  gifProviders: [],
  activitiesEnabled: false,
  listeningEnabled: false,
  gameDetails: false,
  recentActivity: false,
  sso: { mode: 'off', buttonLabel: '' },
  discordTemplates: false,
  ageRestricted: false,
  deviceIdleDays: 0,
  regions: [],
});

interface IndexResponse {
  community_invite_url?: string;
  strafe?: { version?: string; regions?: unknown };
  federation?: { enabled?: boolean; domain?: string };
  services?: { web?: { url?: string } };
  features?: {
    captcha?: { enabled?: boolean; provider?: string; site_key?: string; api_url?: string };
    voice?: { enabled?: boolean };
    invite_only?: { enabled?: boolean };
    email?: { enabled?: boolean; verification_required?: boolean };
    gifs?: { enabled?: boolean; providers?: unknown };
    activities?: { enabled?: boolean };
    game_details?: { enabled?: boolean };
    recent_activity?: { enabled?: boolean };
    listening?: { enabled?: boolean };
    sso?: { mode?: string; button_label?: string };
    discord_templates?: { enabled?: boolean };
    age_restricted?: { enabled?: boolean };
    device_idle_days?: number;
  };
}

// Keyed by the type so that adding a provider to GifProviderId fails to compile until it is
// listed here too. Only a type is imported from lib/gif/providers: that module reads this
// store, and a runtime import back would make the two modules require each other.
const KNOWN_GIF_PROVIDERS: Record<GifProviderId, true> = { giphy: true, heypster: true };

/** The providers GET / lists, keeping only ids this client can show (a newer server may
 * offer more) and each once. */
function parseGifProviders(v: unknown): GifProviderId[] {
  if (!Array.isArray(v)) return [];
  const out: GifProviderId[] = [];
  for (const p of v) {
    if (typeof p !== 'string' || !Object.prototype.hasOwnProperty.call(KNOWN_GIF_PROVIDERS, p)) continue;
    if (!out.includes(p as GifProviderId)) out.push(p as GifProviderId);
  }
  return out;
}

function parseSso(v: { mode?: string; button_label?: string } | undefined): InstanceState['sso'] {
  const mode: SsoMode = v?.mode === 'optional' || v?.mode === 'required' ? v.mode : 'off';
  return { mode, buttonLabel: mode === 'off' ? '' : (v?.button_label ?? '') };
}

/** The regions GET / lists. Requests with the session token go to these addresses, so a page
 * served over https accepts only https and wss ones. */
function parseRegions(v: unknown): InstanceRegion[] {
  if (!Array.isArray(v)) return [];
  const secure = apiUrl().startsWith('https:');
  const ok = (raw: unknown, plain: string, tls: string): raw is string => {
    if (typeof raw !== 'string') return false;
    try {
      const u = new URL(raw);
      return (u.protocol === tls || (!secure && u.protocol === plain)) && !u.username && !u.password;
    } catch {
      return false;
    }
  };
  return (v as Record<string, unknown>[]).flatMap((r) => {
    if (!r || typeof r.id !== 'string' || !r.id) return [];
    if (!ok(r.api_url, 'http:', 'https:') || !ok(r.gateway_url, 'ws:', 'wss:')) return [];
    return [{
      id: r.id,
      name: typeof r.name === 'string' && r.name ? r.name : r.id,
      apiUrl: r.api_url.replace(/\/+$/, ''),
      stargateUrl: r.gateway_url.replace(/\/+$/, ''),
      lat: Number(r.lat) || 0,
      lon: Number(r.lon) || 0,
    }];
  });
}

/** Keep a saved choice in step with what the instance offers now: a region it no longer
 * lists is forgotten, one that moved gets its new address. */
function refreshSavedRegion(regions: InstanceRegion[]): void {
  const base = apiUrl();
  const saved = savedRegion(base);
  if (!saved || regionSuspended(base)) return;
  const now = regions.find((r) => r.id === saved.id);
  if (now?.apiUrl === saved.apiUrl && now.stargateUrl === saved.stargateUrl) return;
  saveRegion(base, now ? { id: now.id, apiUrl: now.apiUrl, stargateUrl: now.stargateUrl } : null);
}

/** What to call a region: its name when the instance lists it, else the id it reported. */
export function regionName(id: string): string {
  return instance.regions.find((r) => r.id === id)?.name ?? id;
}

/** Reject non-navigation schemes even when connected to an older/custom instance. */
function parseCommunityInvite(value: unknown): string {
  if (typeof value !== 'string') return '';
  try {
    const url = new URL(value);
    return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password ? url.href : '';
  } catch { return ''; }
}

let inflight: Promise<void> | null = null;

/**
 * Forget what was loaded so the next loadInstanceInfo() asks again. The desktop app calls
 * this when the sign-in page is pointed at a different instance: the captcha, invite and
 * email settings the forms adapt to are that instance's, not the last one's.
 */
export function resetInstanceInfo(): void {
  inflight = null;
  setInstance({
    loaded: false,
    version: '',
    federationEnabled: false,
    domain: '',
    publicDomain: '',
    communityInviteUrl: '',
    captcha: { enabled: false, provider: '', siteKey: '', apiUrl: '' },
    voiceEnabled: false,
    inviteOnly: false,
    email: { enabled: false, verificationRequired: false },
    instanceAdmin: false,
    gifProviders: [],
    activitiesEnabled: false,
    listeningEnabled: false,
    gameDetails: false,
    recentActivity: false,
    sso: { mode: 'off', buttonLabel: '' },
    discordTemplates: false,
    ageRestricted: false,
    deviceIdleDays: 0,
    regions: [],
  });
}

/**
 * Fetch GET / once (idempotent; safe to call from several places). A failure leaves the info
 * unloaded rather than marking the defaults as the answer, so the next call asks again - the
 * E2EE identity is named after this instance's federation domain, and settling for "no
 * domain" after one failed request (the desktop app starting before the network is up, the
 * API restarting) provisioned a device under the wrong name for the rest of the session.
 */
export function loadInstanceInfo(): Promise<void> {
  if (instance.loaded) return Promise.resolve();
  if (!inflight) {
    inflight = api<IndexResponse>('/')
      .then((res) => {
        const cap = res.features?.captcha;
        setInstance({
          loaded: true,
          version: res.strafe?.version ?? '',
          federationEnabled: res.federation?.enabled === true,
          domain: res.federation?.enabled ? (res.federation.domain ?? '') : '',
          publicDomain: publicWebDomain(res.services?.web?.url),
          communityInviteUrl: parseCommunityInvite(res.community_invite_url),
          captcha: {
            // Only treat it as on when the widget can actually be rendered: hosted
            // providers need a site key, Cap needs a site key *and* the URL the browser
            // solves against, ALTCHA gets its challenge from this server and has
            // neither. Otherwise the register page would block on a widget it can
            // never show.
            enabled:
              cap?.enabled === true &&
              (cap?.provider === 'altcha'
                ? true
                : cap?.provider === 'cap'
                  ? !!cap?.site_key && !!cap?.api_url
                  : !!cap?.site_key),
            provider: cap?.provider ?? '',
            siteKey: cap?.site_key ?? '',
            apiUrl: cap?.api_url ?? '',
          },
          voiceEnabled: res.features?.voice?.enabled === true,
          inviteOnly: res.features?.invite_only?.enabled === true,
          email: {
            enabled: res.features?.email?.enabled === true,
            verificationRequired: res.features?.email?.enabled === true && res.features?.email?.verification_required === true,
          },
          gifProviders: parseGifProviders(res.features?.gifs?.providers),
          activitiesEnabled: res.features?.activities?.enabled === true,
          gameDetails: res.features?.game_details?.enabled === true,
          recentActivity: res.features?.recent_activity?.enabled === true,
          listeningEnabled: res.features?.listening?.enabled === true,
          sso: parseSso(res.features?.sso),
          discordTemplates: res.features?.discord_templates?.enabled === true,
          ageRestricted: res.features?.age_restricted?.enabled === true,
          deviceIdleDays: Number(res.features?.device_idle_days) || 0,
          regions: parseRegions(res.strafe?.regions),
        });
        refreshSavedRegion(instance.regions);
      })
      .catch((e) => {
        console.warn('[instance] could not load instance info', e);
      })
      .finally(() => {
        inflight = null;
      });
  }
  return inflight;
}

/** Format a user as name[@domain], showing the domain only for remote users. Usernames are
 * unique on their own (no #0001 tag), so this is also what you give someone to add you. */
export function formatHandle(u: { username?: string; home_domain?: string }): string {
  const base = u.username ?? '';
  if (u.home_domain && instance.domain && u.home_domain !== instance.domain) return `${base}@${u.home_domain}`;
  return base;
}

/** A member's label for an <option> or a one-line list: the display name with the username
 * after it when they differ ("Alice (alice)"), otherwise just "@username". */
export function userOptionLabel(u: { username?: string; display_name?: string }): string {
  const name = u.display_name?.trim();
  const user = u.username ?? '';
  if (name && name !== user) return `${name} (${user})`;
  return `@${user}`;
}

/** True when the user lives on another instance. */
export function isRemoteUser(u: { home_domain?: string } | undefined | null): boolean {
  return !!u?.home_domain && !!instance.domain && u.home_domain !== instance.domain;
}

// ---- the signed-in account's standing on this instance --------------------------------

/**
 * Whether the current account administers this instance. Decides whether the admin
 * dashboard link and the instance settings section exist at all; every action behind
 * them is checked again by the server.
 */
export function loadInstanceCapabilities(): Promise<void> {
  return getInstanceCapabilities()
    .then((res) => setInstance('instanceAdmin', res.instance_admin === true))
    .catch(() => setInstance('instanceAdmin', false));
}

/**
 * The gateway tells a session it has been revoked - the account was banned, or signed out
 * everywhere - just before the server closes the socket. Sign out here rather than
 * waiting for the next API call to 401, and land on the login page with a reason so the
 * person is not left staring at a reconnecting spinner. A hard navigation on purpose:
 * it also drops every bit of in-memory state that belonged to the session.
 */
export function initInstanceHandlers(): () => void {
  setStargateRefusedHandler(() => void leaveIfSessionEnded());
  const off = onStargateEvent((event) => {
    if (event.t === 'DEVICE_REVOKED') {
      // This device was removed from the account in another one's settings, and its session with it.
      const d = ((event.d as { d?: unknown })?.d ?? event.d) as { session_id?: string } | undefined;
      if (d?.session_id && d.session_id === auth.sessionId) leaveEndedSession('ended');
      return;
    }
    if (event.t !== 'SESSION_REVOKED') return;
    const d = ((event.d as { d?: unknown })?.d ?? event.d) as { reason?: string } | undefined;
    if (d?.reason === 'deleted' || d?.reason === 'self_deleted') {
      void signOutDeletedAccount(auth.user?.id, d.reason);
      return;
    }
    leaveEndedSession(d?.reason === 'banned' ? 'banned' : 'revoked');
  });
  return () => {
    setStargateRefusedHandler(null);
    off();
  };
}

function leaveEndedSession(reason: 'banned' | 'revoked' | 'ended'): void {
  logout();
  disconnectStargate();
  window.location.assign(`/login?reason=${reason}`);
}

/**
 * The gateway turned this page away. If the session was ended while the page was asleep or
 * offline, it missed the event saying so and would go on "reconnecting" for good: ask, and leave
 * only when the instance refuses the token.
 */
async function leaveIfSessionEnded(): Promise<void> {
  const token = auth.token;
  if (!token || !auth.hydrated) return; // still starting: bootstrapFromRest asks
  try {
    await getMe();
  } catch (e) {
    if (e instanceof ApiError && e.status === 401 && auth.token === token) leaveEndedSession('ended');
  }
}

let signingOutDeleted = false;

/**
 * This account was deleted - by an administrator (`deleted`) or by the person themselves
 * (`self_deleted`: the delete dialog calls this when the request returns, and the gateway's
 * SESSION_REVOKED may get here first). Its encryption store on this device is useless now
 * (every key belonged to an id that will never exist again) and the device may be shared, so
 * it is wiped before signing out. Only this account's store and device id: other accounts
 * signed in on this origin (the desktop switcher) keep theirs. Bounded, so a slow IndexedDB
 * can never leave the person on a dead session. Runs once.
 */
export async function signOutDeletedAccount(userId: string | undefined, reason: 'deleted' | 'self_deleted' = 'deleted'): Promise<void> {
  if (signingOutDeleted) return;
  signingOutDeleted = true;
  disconnectStargate();
  if (userId) {
    const wipe = import('../lib/e2ee/machine')
      .then((m) => m.resetLocalE2eeStore(userId))
      .catch((err) => console.warn('[e2ee] could not wipe the deleted account\'s local store', err));
    await Promise.race([wipe, new Promise((resolve) => setTimeout(resolve, 4000))]);
  }
  // A deleted account is gone for good: the desktop app forgets it rather than keeping it to
  // sign back in to.
  markVoluntarySignOut();
  logout();
  window.location.assign(`/login?reason=${reason}`);
}

/** Domain shown on profiles. Remote identities always retain their actual home. */
export function profileDomain(homeDomain?: string): string {
  if (isRemoteUser({ home_domain: homeDomain })) return homeDomain!;
  return instance.publicDomain || homeDomain || instance.domain;
}
