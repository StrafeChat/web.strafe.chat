import { api } from './client';
import type { LoginResponse, MFAChallengeResponse } from './auth';

/**
 * Single sign-on through the instance's own identity provider (equinox internal/modules/sso).
 * The mobile app imports these too.
 */

export type SsoClient = 'web' | 'mobile' | 'desktop';
export type SsoIntent = 'login' | 'link' | 'reauth';

export interface SsoStartResponse {
  authorization_url: string;
  /** "<client>.<intent>.<port>.<random>": the callback page reads the first three. */
  state: string;
  /** Proof that this client started the sign-in. Kept by the client, sent with the code. */
  client_binding: string;
}

/** The first SSO sign-in of someone with no account: they pick a username next. */
export interface SsoRegistrationRequired {
  registration_required: true;
  registration_ticket: string;
  email: string;
  suggested_username: string;
  expires_in: number;
}

export type SsoLoginResult = LoginResponse | MFAChallengeResponse | SsoRegistrationRequired;

export function isSsoRegistration(r: SsoLoginResult): r is SsoRegistrationRequired {
  return (r as SsoRegistrationRequired).registration_required === true;
}

export interface SsoCompleteInput {
  code: string;
  state: string;
  client_binding: string;
}

export interface SsoStatus {
  linked: boolean;
  linked_at?: string;
  has_password: boolean;
}

/** Begin a sign-in (no session). Desktop passes the loopback port it listens on. */
export function startSsoLogin(client: SsoClient, loopbackPort?: number) {
  return api<SsoStartResponse>('/auth/sso/start', {
    method: 'POST',
    json: { client, intent: 'login', ...(loopbackPort ? { loopback_port: loopbackPort } : {}) },
  });
}

/**
 * Finish a sign-in. A person whose email already has an account here gets a 409
 * `sso_link_required` ApiError whose body carries `link_ticket` and `email`.
 */
export function completeSsoLogin(input: SsoCompleteInput) {
  return api<SsoLoginResult>('/auth/sso/complete', { method: 'POST', json: input });
}

/** The finish-account step: the new account is created and signed in. */
export function registerSso(input: { registration_ticket: string; username: string; date_of_birth: string }) {
  return api<LoginResponse>('/auth/sso/register', { method: 'POST', json: input });
}

/** Link (from Settings) or re-authenticate (for a step-up) the signed-in account. */
export function startSsoForAccount(intent: 'link' | 'reauth', client: SsoClient, loopbackPort?: number) {
  return api<SsoStartResponse>('/users/@me/sso/start', {
    method: 'POST',
    json: { client, intent, ...(loopbackPort ? { loopback_port: loopbackPort } : {}) },
  });
}

/** `step_up_token` for a reauth (use it wherever a password is asked for), `linked` for a link. */
export function completeSsoForAccount(input: SsoCompleteInput) {
  return api<{ step_up_token?: string; expires_in?: number; linked?: boolean; linked_at?: string }>('/users/@me/sso/complete', {
    method: 'POST',
    json: input,
  });
}

/** Link the identity a `sso_link_required` answer carried, after signing in with the password. */
export function linkSsoWithTicket(linkTicket: string) {
  return api<{ linked: true; linked_at: string }>('/users/@me/sso/link', { method: 'POST', json: { link_ticket: linkTicket } });
}

export function getSsoStatus() {
  return api<SsoStatus>('/users/@me/sso');
}

export function unlinkSso() {
  return api<{ linked: false }>('/users/@me/sso', { method: 'DELETE' });
}

/** What the state says about where a sign-in goes back to. */
export interface ParsedSsoState {
  client: SsoClient;
  intent: SsoIntent;
  port: number;
}

/** Read the "<client>.<intent>.<port>.<random>" state the server issued; null when malformed. */
export function parseSsoState(state: string | undefined | null): ParsedSsoState | null {
  const m = /^([wmd])\.([lkr])\.(\d{1,5})\.[0-9a-f]{16,128}$/.exec(state ?? '');
  if (!m) return null;
  const client: SsoClient = m[1] === 'w' ? 'web' : m[1] === 'm' ? 'mobile' : 'desktop';
  const intent: SsoIntent = m[2] === 'l' ? 'login' : m[2] === 'k' ? 'link' : 'reauth';
  const port = Number(m[3]);
  if (client === 'desktop' && (port < 1024 || port > 65535)) return null;
  return { client, intent, port };
}
