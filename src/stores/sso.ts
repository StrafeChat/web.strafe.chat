import { createStore } from 'solid-js/store';
import { getSsoStatus, type SsoStatus } from '../api/sso';
import { auth } from './auth';
import { instance } from './instance';

/**
 * The signed-in account's single sign-on state: whether it is linked to the instance's
 * provider, and whether it has a password at all (an account created through SSO has none,
 * so wherever a password confirms something it confirms with the provider instead).
 */
interface SsoState {
  /** Whose status this is; a different account means it must be asked again. */
  userId: string | null;
  loaded: boolean;
  linked: boolean;
  linkedAt: string | null;
  /** Assumed until the server says otherwise: the password field is the safe default. */
  hasPassword: boolean;
}

export const [ssoState, setSsoState] = createStore<SsoState>({
  userId: null,
  loaded: false,
  linked: false,
  linkedAt: null,
  hasPassword: true,
});

let inflight: Promise<void> | null = null;

function apply(userId: string, st: SsoStatus) {
  setSsoState({ userId, loaded: true, linked: st.linked, linkedAt: st.linked_at ?? null, hasPassword: st.has_password });
}

/** Ask the server once per account (refresh forces it). Nothing to ask while SSO is off. */
export function loadSsoStatus(refresh = false): Promise<void> {
  const userId = auth.user?.id ?? null;
  if (!userId || instance.sso.mode === 'off') return Promise.resolve();
  if (!refresh && ssoState.loaded && ssoState.userId === userId) return Promise.resolve();
  if (!inflight || refresh) {
    inflight = getSsoStatus()
      .then((st) => apply(userId, st))
      .catch((e) => console.warn('[sso] status', e))
      .finally(() => {
        inflight = null;
      });
  }
  return inflight;
}

/** The account can confirm a sensitive change with the provider instead of a password. */
export function canConfirmWithSso(): boolean {
  return instance.sso.mode !== 'off' && ssoState.loaded && ssoState.userId === (auth.user?.id ?? null) && ssoState.linked;
}

/** The account has no password: the provider is its only way to confirm anything. */
export function ssoOnlyAccount(): boolean {
  return canConfirmWithSso() && !ssoState.hasPassword;
}
