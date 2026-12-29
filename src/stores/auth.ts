/**
 * Auth store – user, session, token
 * Token persisted in localStorage. User/rooms/relationships come from READY WS event when possible.
 */

import { batch } from 'solid-js';
import { createStore } from 'solid-js/store';
import { getMe, toAuthUser } from '../api/users';
import { api } from '../api/client';
import { ApiError } from '../api/ApiError';
import { clearLinkPreviews } from './linkPreviews';
import { clearWebhooks } from './webhooks';
import { clearBridges } from './bridges';
import { clearMediaDimensions } from '../lib/mediaDimensions';
import { clearRecentEmoji } from '../lib/emoji/recent';
import { lastVisited } from './lastVisited';
import { lastSpaceRoom } from './lastSpaceRoom';
import { spaceOrder } from './spaceOrder';
import { spaceRailOrder } from './spaceRailOrder';
import { spaceFolders } from './spaceFolders';
import { resetSpaceLayoutSync } from './spaceLayoutSync';
import { pruneActivitiesAfterReady, setUserPresence, type UserPresence } from './presence';
import { normalizeActivities, normalizeListening } from '../lib/activity';
import { loadRooms, clearRooms, hydrateRoomsFromReady } from './rooms';
import { loadRelationships, clearRelationships, hydrateRelationshipsFromReady } from './relationships';
import { loadSpaces, clearSpaces, hydrateSpacesFromReady, hydrateSpaceRoomsFromReady } from './spaces';
// Imported from the library rather than the store that drives it: stores/e2eeBackup reaches
// stores/messages, which reaches back here, and this file is the one everything depends on.
import { stopBackupSync } from '../lib/e2ee/keyBackup';
import { cancelRecoveryPrompt } from './recoveryPrompt';
import { clearRoomGates } from './roomGates';
import { clearVoice, hydrateVoiceFromReady } from './voice';

export interface AuthState {
  user: {
    id: string;
    username: string;
    display_name: string;
    avatar?: string;
    banner?: string;
    bio?: string;
    about_me?: string;
    /** Free-text pronouns ("they/them"), shown under the name on profiles. */
    pronouns?: string;
    /** "MM-DD", no year. Sent for the owner whether or not they opted in. */
    birthday?: string;
    birthday_opt_in?: boolean;
    public_flags?: number;
    bot?: boolean;
    /** Whether the address is confirmed, and when the account was made: a space's
     * verification level is decided against these (see lib/spaceVerification.ts). */
    verified_email?: boolean;
    created_at?: string;
    /** Account default for bridges: `deny` = don't copy my messages to other platforms
     * (a space's own setting can still say otherwise). Absent = leave it to each space. */
    bridge_consent?: 'allow' | 'deny';
    /** "Allow PMs from bots" turned off: bots cannot start a PM with this account. */
    block_bot_pms?: boolean;
    /** Under 18: shown no age-restricted rooms, and may not mark any (stores/ageRestricted). */
    underage?: boolean;
  } | null;
  token: string | null;
  sessionId: string | null;
  loading: boolean;
  hydrated: boolean;
  /**
   * The account's data (rooms, spaces, friends) has arrived at least once this session, from
   * READY or the REST fallback. Signing in sets `hydrated` straight away, before any of it is
   * here, so the shell holds the boot screen over itself until this is true instead of
   * showing empty sidebars that fill in a moment later.
   */
  synced: boolean;
}

/** The statuses our own presence can have in READY and GET /users/@me: the self view, where
 * invisible stays invisible (only others see it as offline). */
const SELF_STATUSES: readonly string[] = ['online', 'idle', 'dnd', 'offline', 'invisible'];

export const [auth, setAuth] = createStore<AuthState>({
  user: null,
  token: null,
  sessionId: null,
  loading: true,
  hydrated: false,
  synced: false,
});

export function setAuthUser(user: AuthState['user']) {
  setAuth('user', user);
}

export function setAuthToken(token: string | null) {
  if (token) localStorage.setItem('session_token', token);
  else localStorage.removeItem('session_token');
  setAuth('token', token);
}

export function logout() {
  setAuthToken(null);
  setAuth({ user: null, sessionId: null, synced: false });
  clearRooms();
  clearRelationships();
  clearSpaces();
  clearWebhooks();
  clearBridges();
  // The key-backup sweep would otherwise keep firing against a torn-down session, and a
  // recovery prompt left open belongs to the account that just signed out.
  stopBackupSync();
  cancelRecoveryPrompt();
  // Hang up: the LiveKit connection belongs to the session that just ended.
  clearVoice();
  // Kept in localStorage for a day, and it lists the links (and their page titles) from this
  // account's conversations, encrypted rooms included: not for whoever signs in next.
  clearLinkPreviews();
  // Likewise the media-size and failed-media caches, keyed by the URLs of the images, videos
  // and attachments in those conversations.
  clearMediaDimensions();
  // And where it was last (a PM room, a room in each of its spaces) and its recent custom emoji.
  lastVisited.clear();
  lastSpaceRoom.clear();
  clearRoomGates();
  // Sync state first: otherwise clearing the stores reads as the person emptying their list,
  // and would be saved to the account they are leaving.
  resetSpaceLayoutSync();
  spaceOrder.clear();
  spaceRailOrder.clear();
  spaceFolders.clear();
  clearRecentEmoji();
}

/**
 * Whether the sign-out under way is one the person asked for (Sign out, deleting the account).
 * The desktop app forgets an account - and what was set for it, like game sharing - only then;
 * a session that expired or was revoked keeps the account on the device, marked signed out,
 * so signing back in picks everything up again (desktop/accounts.ts).
 */
let voluntarySignOut = false;

export function markVoluntarySignOut(): void {
  voluntarySignOut = true;
}

/** Read once by whoever handles the sign-out. */
export function takeVoluntarySignOut(): boolean {
  const v = voluntarySignOut;
  voluntarySignOut = false;
  return v;
}

/** How long signing out waits for the instance to confirm before going ahead anyway. */
const SIGN_OUT_TIMEOUT_MS = 5_000;

/**
 * The person signing out: end the session on the instance too (POST /auth/logout), then
 * locally. Without the first step the token stays valid until it expires and anyone holding
 * a copy of it keeps the account. Offline or slow, the local sign-out still happens; the
 * server's session then lapses at its expiry. Not for a session the server already ended
 * (SESSION_REVOKED, a 401) - plain logout() is.
 *
 * The caller should leave with a hard navigation afterwards, as SESSION_REVOKED does
 * (stores/instance.ts): logout() clears the stores that name the account, but the page
 * still holds the previous account's messages, members and presence in memory.
 */
export async function signOut(): Promise<void> {
  markVoluntarySignOut();
  if (auth.token) {
    // api() reads the token as it is called, so the request keeps it even when the timeout
    // lets logout() clear it first.
    const revoke = api('/auth/logout', { method: 'POST' }).catch(() => undefined);
    await Promise.race([revoke, new Promise<void>((resolve) => setTimeout(resolve, SIGN_OUT_TIMEOUT_MS))]);
  }
  logout();
}

/** Hydrate auth + rooms + relationships + spaces + space_rooms from READY payload. Skips REST. */
export function hydrateFromReady(payload: {
  user?: {
    id: string;
    username: string;
    display_name: string;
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
    bridge_consent?: 'allow' | 'deny' | null;
    block_bot_pms?: boolean;
    underage?: boolean;
    presence?: { status: string; custom_status?: string; activities?: unknown; listening?: unknown };
  };
  session_id?: string;
  rooms?: unknown[];
  relationships?: unknown[];
  spaces?: unknown[];
  space_rooms?: Record<string, unknown[]>;
  voice_states?: unknown[];
  calls?: unknown[];
}) {
  // One batch: READY replaces rooms, spaces, friends, voice and the user at once, and every
  // effect watching any of them should run once over the finished picture, not after each.
  batch(() => applyReady(payload));
}

function applyReady(payload: Parameters<typeof hydrateFromReady>[0]) {
  if (payload.user) {
    const user = {
      id: payload.user.id,
      username: payload.user.username,
      display_name: payload.user.display_name,
      ...(typeof payload.user.avatar === 'string' ? { avatar: payload.user.avatar } : {}),
      ...(typeof payload.user.banner === 'string' ? { banner: payload.user.banner } : {}),
      ...(typeof payload.user.bio === 'string' ? { bio: payload.user.bio } : {}),
      ...(typeof payload.user.about_me === 'string' ? { about_me: payload.user.about_me } : {}),
      ...(typeof payload.user.pronouns === 'string' ? { pronouns: payload.user.pronouns } : {}),
      ...(typeof payload.user.birthday === 'string' ? { birthday: payload.user.birthday } : {}),
      ...(typeof payload.user.birthday_opt_in === 'boolean'
        ? { birthday_opt_in: payload.user.birthday_opt_in }
        : {}),
      ...(typeof payload.user.public_flags === 'number' ? { public_flags: payload.user.public_flags } : {}),
      ...(payload.user.bot ? { bot: true } : {}),
      ...(typeof payload.user.verified_email === 'boolean'
        ? { verified_email: payload.user.verified_email }
        : {}),
      ...(typeof payload.user.created_at === 'string' ? { created_at: payload.user.created_at } : {}),
      ...(payload.user.bridge_consent === 'deny' || payload.user.bridge_consent === 'allow'
        ? { bridge_consent: payload.user.bridge_consent }
        : {}),
      ...(payload.user.block_bot_pms === true ? { block_bot_pms: true } : {}),
      ...(payload.user.underage === true ? { underage: true } : {}),
    };
    setAuth('user', user);
    if (payload.user.presence?.status) {
      const p = payload.user.presence;
      // Our own view: invisible is a real status here (others see offline), and the
      // activity we are reporting from any of our devices rides along.
      if (SELF_STATUSES.includes(p.status)) {
        setUserPresence(
          user.id,
          {
            status: p.status as UserPresence['status'],
            custom_status: p.custom_status,
            activities: normalizeActivities(p.activities),
            listening: normalizeListening(p.listening),
          },
          { activities: true },
        );
      }
    }
  }
  if (payload.session_id) setAuth('sessionId', payload.session_id);
  if (Array.isArray(payload.rooms)) {
    hydrateRoomsFromReady(payload.rooms);
  }
  if (Array.isArray(payload.relationships)) {
    hydrateRelationshipsFromReady(payload.relationships);
  }
  if (Array.isArray(payload.spaces)) {
    hydrateSpacesFromReady(payload.spaces);
  } else {
    loadSpaces().catch(() => {});
  }
  if (payload.space_rooms && typeof payload.space_rooms === 'object' && !Array.isArray(payload.space_rooms)) {
    hydrateSpaceRoomsFromReady(payload.space_rooms as Record<string, unknown[]>);
  }
  // Games shown for people who left our audience while the socket was down: READY's friends
  // and the spaces we are still in say who is left. After both are hydrated.
  pruneActivitiesAfterReady();
  // Absent when the instance has no voice: an empty picture is the right one then.
  hydrateVoiceFromReady(payload.voice_states ?? [], payload.calls ?? []);
  setAuth({ loading: false, hydrated: true, synced: true });
}

/** Restore session from localStorage. Data comes from READY when WS connects; fallback to REST. */
export async function hydrateAuth() {
  const token = localStorage.getItem('session_token');
  if (!token) {
    setAuth({ loading: false, hydrated: true });
    return;
  }
  setAuth('token', token);
  setAuth('loading', false);
  // User, rooms, relationships will be hydrated from READY in StargateProvider.
  // We set hydrated: false so RootLayout shows loading until READY arrives.
  // bootstrapFromRest() is the fallback if READY never comes.
}

/** How long the REST fallback waits before trying again after a failure that was not the
 * server refusing the token; doubles up to the cap. */
const REST_RETRY_MS = 5_000;
const REST_RETRY_MAX_MS = 60_000;
let restRetryDelay = REST_RETRY_MS;
let restRetryTimer: number | undefined;
let restRetryOnline: (() => void) | undefined;

function scheduleRestRetry(): void {
  const again = () => {
    window.clearTimeout(restRetryTimer);
    if (restRetryOnline) window.removeEventListener('online', restRetryOnline);
    restRetryTimer = undefined;
    restRetryOnline = undefined;
    if (!auth.hydrated && auth.token) void bootstrapFromRest();
  };
  window.clearTimeout(restRetryTimer);
  restRetryTimer = window.setTimeout(again, restRetryDelay);
  restRetryDelay = Math.min(restRetryDelay * 2, REST_RETRY_MAX_MS);
  if (!restRetryOnline) {
    restRetryOnline = again;
    window.addEventListener('online', restRetryOnline);
  }
}

/** Fallback when READY unavailable (WS failed, etc.). Fetches getMe + rooms + relationships. */
export async function bootstrapFromRest() {
  const token = auth.token;
  if (!token) {
    setAuth({ loading: false, hydrated: true });
    return;
  }
  try {
    // getMe() and the room/relationship/space loads are independent REST calls (the
    // API client reads the token straight from localStorage) - run them concurrently
    // instead of waiting on getMe() first, to shave a full round trip off this fallback.
    const [me] = await Promise.all([getMe(), loadRooms(), loadRelationships(), loadSpaces()]);
    if (me.presence && typeof me.presence === 'object' && 'status' in me.presence) {
      const p = me.presence as { status: string; custom_status?: string; activities?: unknown; listening?: unknown };
      if (SELF_STATUSES.includes(p.status)) {
        setUserPresence(
          me.id,
          {
            status: p.status as UserPresence['status'],
            custom_status: p.custom_status,
            activities: normalizeActivities(p.activities),
            listening: normalizeListening(p.listening),
          },
          { activities: true },
        );
      }
    }
    restRetryDelay = REST_RETRY_MS;
    setAuth({ user: toAuthUser(me), loading: false, hydrated: true, synced: true });
  } catch (e) {
    // Only the instance refusing the token ends the session. Anything else - no network yet
    // (the desktop app starting at login before the Wi-Fi is up), the instance briefly down -
    // keeps it and tries again; READY hydrates instead if the gateway gets through first.
    // Signing out here used to throw the session away, and on desktop the saved account too.
    if (e instanceof ApiError && e.status === 401) {
      localStorage.removeItem('session_token');
      setAuth({ token: null, user: null, loading: false, hydrated: true });
      return;
    }
    scheduleRestRetry();
  }
}
