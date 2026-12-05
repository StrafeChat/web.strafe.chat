/**
 * The three dialogs the key-backup flow needs, as promises the flow can await.
 *
 * Kept as a store rather than local component state because the flow that needs them runs
 * outside the component tree (stores/e2eeBackup.ts, driven by device bootstrap), and it has
 * to be able to ask a question and wait for the answer.
 */

import { createStore } from 'solid-js/store';

export type RecoveryPromptKind =
  /** A newly created recovery code, to be written down. Resolves when acknowledged. */
  | 'showCode'
  /** Ask for the recovery code so the backup can be read. Resolves with the code. */
  | 'enterCode'
  /** Ask for the old 6-digit PIN so a pre-upgrade backup can be folded in. Resolves with it. */
  | 'enterLegacyPin'
  /** A new account's introduction to encryption and the backup, ending in the choice of a
   * passphrase or the recovery code alone. Resolves with the passphrase, or '' for code only. */
  | 'setupIntro'
  /** Choose a passphrase (twice) for an existing backup. Resolves with it. */
  | 'choosePassphrase';

/** Why a prompt ended without an answer - the flow branches on this. */
export type RecoveryCancelReason = 'dismissed' | 'lostCode';

export class RecoveryPromptCancelled extends Error {
  constructor(readonly reason: RecoveryCancelReason) {
    super(`recovery prompt cancelled: ${reason}`);
    this.name = 'RecoveryPromptCancelled';
  }
}

export interface RecoveryPromptState {
  pending: {
    kind: RecoveryPromptKind;
    /** Only set for 'showCode'. */
    code?: string;
    /** 'showCode': a passphrase opens this backup too, so the code is the spare.
     * 'enterCode': a passphrase can be typed instead of the code. */
    withPassphrase?: boolean;
    /** 'enterCode' asked to unlock for a change rather than to restore (wording only). */
    purpose?: 'restore' | 'unlock';
    /** 'setupIntro' skips the welcome and starts at choosing how to unlock (settings). */
    startAtChoice?: boolean;
    resolve: (value: string) => void;
    reject: (err: Error) => void;
  } | null;
  /** Shown under the input after a failed attempt (wrong code / wrong PIN). */
  lastSubmitError: string | null;
  /** Web Crypto unavailable (an insecure context) - not a wrong answer, a broken environment. */
  e2eeEnvironmentError: string | null;
  /** This device's encryption store cannot be opened (lib/e2ee/machine E2eeStoreUnusableError);
   * the dialog offers the reset. `store` and `detail` are its fine print. */
  e2eeStoreError: { store: string; detail: string } | null;
}

export const [recoveryPrompt, setRecoveryPrompt] = createStore<RecoveryPromptState>({
  pending: null,
  lastSubmitError: null,
  e2eeEnvironmentError: null,
  e2eeStoreError: null,
});

function open(
  kind: RecoveryPromptKind,
  code: string | undefined,
  retainError: boolean,
  extra: { withPassphrase?: boolean; purpose?: 'restore' | 'unlock'; startAtChoice?: boolean } = {}
): Promise<string> {
  return new Promise((resolve, reject) => {
    setRecoveryPrompt({
      pending: { kind, code, resolve, reject, ...extra },
      lastSubmitError: retainError ? recoveryPrompt.lastSubmitError : null,
    });
  });
}

/** Show a freshly generated recovery code. Resolves once the user confirms they saved it,
 * rejects if they dismiss the dialog without confirming. */
export function promptShowRecoveryCode(code: string, opts?: { withPassphrase?: boolean }): Promise<string> {
  return open('showCode', code, false, { withPassphrase: opts?.withPassphrase === true });
}

/** Ask for the recovery code. Rejects with RecoveryPromptCancelled on skip or "I lost it". */
export function promptRecoveryCode(opts?: { retainSubmitError?: boolean }): Promise<string> {
  return open('enterCode', undefined, opts?.retainSubmitError === true);
}

/** What the restore prompt answered with: the recovery code, or the passphrase. */
export interface RecoverySecretAnswer {
  kind: 'code' | 'passphrase';
  secret: string;
}

/**
 * Ask for whatever opens the backup: the recovery code, or - when the backup has one - the
 * passphrase, which the dialog then offers first. Rejects like promptRecoveryCode.
 */
export async function promptRecoverySecret(opts: {
  withPassphrase: boolean;
  retainSubmitError?: boolean;
  purpose?: 'restore' | 'unlock';
}): Promise<RecoverySecretAnswer> {
  const raw = await open('enterCode', undefined, opts.retainSubmitError === true, {
    withPassphrase: opts.withPassphrase,
    purpose: opts.purpose ?? 'restore',
  });
  try {
    const parsed = JSON.parse(raw) as RecoverySecretAnswer;
    if ((parsed.kind === 'code' || parsed.kind === 'passphrase') && typeof parsed.secret === 'string') return parsed;
  } catch {
    /* a plain code from an older caller */
  }
  return { kind: 'code', secret: raw };
}

/** A new account's encryption introduction. Resolves with the chosen passphrase, or '' when
 * they chose the recovery code alone; rejects with RecoveryPromptCancelled on "Not now". */
export function promptSetupIntro(opts?: { startAtChoice?: boolean }): Promise<string> {
  return open('setupIntro', undefined, false, { startAtChoice: opts?.startAtChoice === true });
}

/** Choose a new passphrase for the backup. */
export function promptChoosePassphrase(): Promise<string> {
  return open('choosePassphrase', undefined, false);
}

/** Ask for the legacy 6-digit PIN, to migrate an old backup. */
export function promptLegacyPin(opts?: { retainSubmitError?: boolean }): Promise<string> {
  return open('enterLegacyPin', undefined, opts?.retainSubmitError === true);
}

/** Answer the open prompt. */
export function submitRecoveryPrompt(value: string): void {
  const { pending } = recoveryPrompt;
  if (!pending) return;
  // Settle first: the flow awaiting this answer must never be stranded by something going
  // wrong while the dialog is taken down (it waited forever once, with settings stuck busy).
  pending.resolve(value);
  setRecoveryPrompt({ pending: null, lastSubmitError: null });
}

/** Close the open prompt without an answer. */
export function cancelRecoveryPrompt(reason: RecoveryCancelReason = 'dismissed'): void {
  const { pending } = recoveryPrompt;
  if (!pending) return;
  pending.reject(new RecoveryPromptCancelled(reason));
  setRecoveryPrompt({ pending: null, lastSubmitError: null });
}

/** Put an error under the input of the prompt that is about to be re-opened. */
export function setRecoveryPromptError(message: string | null): void {
  setRecoveryPrompt('lastSubmitError', message);
}
