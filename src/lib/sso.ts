/**
 * Single sign-on, as the web client and the desktop app run it (the mobile app has its own
 * transport and shares only api/sso.ts).
 *
 * - Signing in from a browser goes to the provider in this tab and comes back to
 *   /auth/sso/callback (pages/SsoCallbackPage.tsx), which finishes it with the client binding
 *   kept in sessionStorage.
 * - Linking and re-authenticating from a browser happen in a popup, so the dialog that asked
 *   stays put: the callback page in the popup hands the code back over a BroadcastChannel
 *   (not window.opener, which a provider's Cross-Origin-Opener-Policy may cut).
 * - The desktop app does all three through the system browser and a loopback listener
 *   (desktop/native.ts): the callback page forwards the code to http://127.0.0.1:<port>/sso.
 */

import { createSignal } from 'solid-js';
import { isMFAChallenge, type LoginResponse, type MFAChallengeResponse } from '../api/auth';
import { isApiError } from '../api/ApiError';
import {
  completeSsoForAccount,
  completeSsoLogin,
  isSsoRegistration,
  startSsoForAccount,
  startSsoLogin,
  type SsoCompleteInput,
  type SsoRegistrationRequired,
  type SsoStartResponse,
} from '../api/sso';
import { isDesktop } from '../desktop/env';
import { openExternalUrl, ssoLoopbackCancel, ssoLoopbackListen, ssoLoopbackWait } from '../desktop/native';
import { setAuth, setAuthToken } from '../stores/auth';

const PENDING_PREFIX = 'strafe.sso.pending.';
const REGISTRATION_KEY = 'strafe.sso.registration';
const AUTOSTART_KEY = 'strafe.sso.autostarted';
export const SSO_CHANNEL = 'strafe-sso';

/** The round trip was abandoned (the popup or browser never came back, or the person cancelled). */
export class SsoCancelled extends Error {
  constructor() {
    super('sso_cancelled');
    this.name = 'SsoCancelled';
  }
}

/** The provider sent the person back with an error (they declined, or it refused them). */
export class SsoProviderError extends Error {
  constructor(readonly providerError: string) {
    super('sso_provider_error');
    this.name = 'SsoProviderError';
  }
}

/** The browser blocked the popup the provider opens in. */
export class SsoPopupBlocked extends Error {
  constructor() {
    super('sso_popup_blocked');
    this.name = 'SsoPopupBlocked';
  }
}

/** The line to show for a round trip that failed before the server was asked anything, or
 * null for an error the API formatter knows (SsoCancelled is silent: the person chose it). */
export function ssoClientErrorKey(err: unknown): { key: string; vars?: Record<string, string> } | null {
  if (err instanceof SsoUnsupported) return { key: 'sso.errors.desktopUpdate' };
  if (err instanceof SsoPopupBlocked) return { key: 'sso.errors.popupBlocked' };
  if (err instanceof SsoProviderError)
    return err.providerError === 'access_denied' ? { key: 'sso.errors.declined' } : { key: 'sso.errors.providerSaid', vars: { error: err.providerError } };
  return null;
}

/** The desktop shell predates single sign-on. */
export class SsoUnsupported extends Error {
  constructor() {
    super('sso_unsupported');
    this.name = 'SsoUnsupported';
  }
}

function storage(): Storage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

// ---- browser sign-in (this tab) --------------------------------------------------------------

interface PendingLogin {
  binding: string;
  redirect: string;
}

/** Start a sign-in from a browser: off to the provider, back at /auth/sso/callback. */
export async function beginBrowserSsoLogin(redirect: string): Promise<void> {
  const res = await startSsoLogin('web');
  storage()?.setItem(PENDING_PREFIX + res.state, JSON.stringify({ binding: res.client_binding, redirect } satisfies PendingLogin));
  window.location.assign(res.authorization_url);
}

/** The binding a browser sign-in left for its callback; taken, so a reload cannot reuse it. */
export function takePendingBrowserLogin(state: string): PendingLogin | null {
  const s = storage();
  const raw = s?.getItem(PENDING_PREFIX + state);
  if (!s || !raw) return null;
  s.removeItem(PENDING_PREFIX + state);
  try {
    const p = JSON.parse(raw) as PendingLogin;
    return typeof p.binding === 'string' ? p : null;
  } catch {
    return null;
  }
}

/** On an SSO-only instance the sign-in page sends the person to the provider by itself, once
 * per tab: coming back from a failed attempt must not loop. */
export function claimSsoAutostart(): boolean {
  const s = storage();
  if (!s || s.getItem(AUTOSTART_KEY)) return false;
  s.setItem(AUTOSTART_KEY, '1');
  return true;
}

// ---- hand-offs between pages -----------------------------------------------------------------

/**
 * What the sign-in page picks up after a provider round trip that did not end in a session:
 * the account's own second factor, or "sign in with your password once to link".
 */
export type SsoHandoff =
  | { kind: 'mfa'; challenge: MFAChallengeResponse; redirect: string }
  | { kind: 'link'; ticket: string; email: string; redirect: string };

export const [ssoHandoff, setSsoHandoff] = createSignal<SsoHandoff | null>(null);

/** A first sign-in waiting for its finish-account step (pages/SsoFinishPage.tsx). */
export interface PendingRegistration {
  ticket: string;
  email: string;
  suggestedUsername: string;
  redirect: string;
  expiresAt: number;
}

export function savePendingRegistration(r: SsoRegistrationRequired, redirect: string): void {
  const p: PendingRegistration = {
    ticket: r.registration_ticket,
    email: r.email,
    suggestedUsername: r.suggested_username,
    redirect,
    expiresAt: Date.now() + r.expires_in * 1000,
  };
  storage()?.setItem(REGISTRATION_KEY, JSON.stringify(p));
}

export function readPendingRegistration(): PendingRegistration | null {
  const raw = storage()?.getItem(REGISTRATION_KEY);
  if (!raw) return null;
  try {
    const p = JSON.parse(raw) as PendingRegistration;
    if (typeof p.ticket !== 'string' || p.expiresAt < Date.now()) return null;
    return p;
  } catch {
    return null;
  }
}

export function clearPendingRegistration(): void {
  storage()?.removeItem(REGISTRATION_KEY);
}

// ---- round trips that come back to this page (popup, loopback) --------------------------------

const ROUND_TRIP_TIMEOUT_MS = 10 * 60 * 1000;

/**
 * Send the person to the provider and wait for the code: a popup in a browser, the system
 * browser and a loopback listener in the desktop app. `start` asks the server for the
 * authorization URL for this client. Rejects with SsoCancelled, SsoProviderError or
 * SsoUnsupported.
 */
export async function ssoRoundTrip(
  start: (client: 'web' | 'desktop', loopbackPort?: number) => Promise<SsoStartResponse>,
  signal?: AbortSignal,
): Promise<SsoCompleteInput> {
  if (isDesktop()) {
    let port: number;
    try {
      port = await ssoLoopbackListen();
    } catch (e) {
      if (e instanceof Error && e.message === 'sso_unsupported') throw new SsoUnsupported();
      throw e;
    }
    const onAbort = () => void ssoLoopbackCancel(port);
    signal?.addEventListener('abort', onAbort);
    try {
      const res = await start('desktop', port);
      await openExternalUrl(res.authorization_url);
      const back = await ssoLoopbackWait(port);
      if (!back) throw new SsoCancelled();
      if (back.error) throw new SsoProviderError(back.error);
      if (!back.code || back.state !== res.state) throw new SsoCancelled();
      return { code: back.code, state: back.state, client_binding: res.client_binding };
    } catch (e) {
      void ssoLoopbackCancel(port);
      throw e;
    } finally {
      signal?.removeEventListener('abort', onAbort);
    }
  }

  // The popup must open inside the click that asked for it, or it is blocked: open it blank
  // now and point it at the provider once the server has answered.
  const popup = window.open('about:blank', 'strafe-sso', 'popup,width=520,height=720');
  if (!popup) throw new SsoPopupBlocked();
  let res: SsoStartResponse;
  try {
    res = await start('web');
  } catch (e) {
    popup.close();
    throw e;
  }
  popup.location.href = res.authorization_url;
  const channel = new BroadcastChannel(SSO_CHANNEL);
  try {
    const back = await new Promise<{ code?: string; state?: string; error?: string }>((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new SsoCancelled()), ROUND_TRIP_TIMEOUT_MS);
      signal?.addEventListener('abort', () => {
        window.clearTimeout(timer);
        reject(new SsoCancelled());
      });
      channel.onmessage = (ev: MessageEvent) => {
        const d = ev.data as { type?: string; code?: string; state?: string; error?: string } | null;
        if (!d || d.type !== 'strafe-sso' || d.state !== res.state) return;
        window.clearTimeout(timer);
        resolve(d);
      };
    });
    if (back.error) throw new SsoProviderError(back.error);
    if (!back.code) throw new SsoCancelled();
    return { code: back.code, state: res.state, client_binding: res.client_binding };
  } finally {
    channel.close();
    try {
      popup.close();
    } catch {
      /* already gone */
    }
  }
}

/** Re-authenticate with the provider and get a step-up token, which works wherever a
 * password is asked for to confirm something (for five minutes). */
export async function ssoStepUpToken(signal?: AbortSignal): Promise<string> {
  const input = await ssoRoundTrip((client, port) => startSsoForAccount('reauth', client, port), signal);
  const res = await completeSsoForAccount(input);
  if (!res.step_up_token) throw new SsoCancelled();
  return res.step_up_token;
}

/** Link the signed-in account to the provider (Settings -> Security). */
export async function ssoLinkAccount(signal?: AbortSignal): Promise<void> {
  const input = await ssoRoundTrip((client, port) => startSsoForAccount('link', client, port), signal);
  await completeSsoForAccount(input);
}

/** Desktop sign-in: the system browser, then back into the app through the loopback. */
export async function desktopSsoLogin(signal?: AbortSignal): Promise<SsoCompleteInput> {
  return ssoRoundTrip((_client, port) => startSsoLogin('desktop', port), signal);
}


// ---- finishing a sign-in ----------------------------------------------------------------------

/** Sign in with a session the server just issued: the same as the password sign-in does. */
export function applySsoSession(res: LoginResponse): void {
  setAuthToken(res.token);
  setAuth({ user: res.user, token: res.token, sessionId: null, loading: false, hydrated: true });
}

/**
 * Finish a provider round trip that was a sign-in, wherever it came back (the callback page,
 * the desktop app's loopback) and send the person on: signed in, to the second factor or the
 * password step (via ssoHandoff on /login), or to the finish-account step. Errors are thrown
 * for the caller to show.
 */
export async function finishSsoLogin(input: SsoCompleteInput, redirect: string, navigate: (to: string, opts?: { replace?: boolean }) => void): Promise<void> {
  let res: Awaited<ReturnType<typeof completeSsoLogin>>;
  try {
    res = await completeSsoLogin(input);
  } catch (err) {
    if (isApiError(err) && err.code === 'sso_link_required') {
      const ticket = typeof err.body?.link_ticket === 'string' ? err.body.link_ticket : '';
      const email = typeof err.body?.email === 'string' ? err.body.email : '';
      if (ticket) {
        setSsoHandoff({ kind: 'link', ticket, email, redirect });
        navigate('/login', { replace: true });
        return;
      }
    }
    throw err;
  }
  if (isSsoRegistration(res)) {
    savePendingRegistration(res, redirect);
    navigate('/auth/sso/finish', { replace: true });
    return;
  }
  if (isMFAChallenge(res)) {
    setSsoHandoff({ kind: 'mfa', challenge: res, redirect });
    navigate('/login', { replace: true });
    return;
  }
  applySsoSession(res);
  navigate(redirect, { replace: true });
}
