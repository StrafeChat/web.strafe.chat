import { api } from './client';
import type { PasskeyAssertionResponse, PasskeyRegistrationResponse } from '../lib/webauthn';

/**
 * Account security: TOTP authenticator app, passkeys/security keys, and the recovery
 * codes that back both up. Distinct from the login-time calls in api/auth.ts (those resolve
 * an mfa_token before there is a session at all; these manage an already-signed-in
 * account's own settings, mirroring equinox's /auth/2fa/* vs /users/@me/2fa/* split).
 */

export interface WebAuthnCredentialView {
  id: string;
  name: string;
  created_at: string;
  last_used_at?: string;
  /** false for a passkey made on another hostname (`made_on`, when known), from before the
   * instance moved: browsers never offer it here. Absent from older servers. */
  usable?: boolean;
  made_on?: string;
}

export interface TwoFactorStatus {
  totp_enabled: boolean;
  webauthn_credentials: WebAuthnCredentialView[];
  recovery_codes_remaining: number;
}

export function getTwoFactorStatus() {
  return api<TwoFactorStatus>('/users/@me/2fa');
}

/** What confirms a sensitive request beside the password: one of these at most. */
export interface SecondFactorProof {
  /** An authenticator code. */
  code?: string;
  /** A recovery code (consumed). */
  recovery_code?: string;
  /** The browser's answer to beginPasskeyConfirm, good for one request within two minutes. */
  passkey?: PasskeyAssertionResponse;
}

export interface TotpSetupResponse {
  secret: string;
  otpauth_url: string;
}

/** Every change to a second factor takes the password and, once the account has one, that
 * factor too - adding another included, or a stolen password could add its own. The setup this
 * starts has to be finished with enableTotp within 15 minutes. */
export function setupTotp(password: string, proof: SecondFactorProof = {}) {
  return api<TotpSetupResponse>('/users/@me/2fa/totp/setup', { method: 'POST', json: { password, ...proof } });
}

/** recovery_codes is only non-null the first time any second factor is enabled on the
 * account - a later passkey added after TOTP, say, reuses the existing set. */
export interface RecoveryCodesResult {
  recovery_codes: string[] | null;
}

export function enableTotp(code: string) {
  return api<RecoveryCodesResult>('/users/@me/2fa/totp/enable', { method: 'POST', json: { code } });
}

export function disableTotp(password: string, proof: SecondFactorProof = {}) {
  return api<{ ok: true }>('/users/@me/2fa/totp/disable', { method: 'POST', json: { password, ...proof } });
}

export function beginPasskeyRegistration(password: string, proof: SecondFactorProof = {}) {
  return api<{ publicKey: PublicKeyCredentialCreationOptionsJSON }>('/users/@me/2fa/webauthn/register/begin', {
    method: 'POST',
    json: { password, ...proof },
  });
}

export function finishPasskeyRegistration(name: string, credential: PasskeyRegistrationResponse) {
  return api<RecoveryCodesResult>(`/users/@me/2fa/webauthn/register/finish?name=${encodeURIComponent(name)}`, {
    method: 'POST',
    json: credential,
  });
}

export function beginPasskeyConfirm() {
  return api<{ publicKey: PublicKeyCredentialRequestOptionsJSON }>('/users/@me/2fa/webauthn/verify/begin', { method: 'POST' });
}

export function deletePasskey(credentialId: string, password: string, proof: SecondFactorProof = {}) {
  return api<{ ok: true }>(`/users/@me/2fa/webauthn/${encodeURIComponent(credentialId)}`, {
    method: 'DELETE',
    json: { password, ...proof },
  });
}

export function regenerateRecoveryCodes(password: string, proof: SecondFactorProof = {}) {
  return api<{ recovery_codes: string[] }>('/users/@me/2fa/recovery_codes/regenerate', {
    method: 'POST',
    json: { password, ...proof },
  });
}
