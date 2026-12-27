import type { Component } from 'solid-js';
import { createSignal, For, Show } from 'solid-js';
import { isApiError } from '../../api/ApiError';
import { beginPasskeyConfirm, type SecondFactorProof, type TwoFactorStatus } from '../../api/twoFactor';
import { isDesktop } from '../../desktop/env';
import { t } from '../../i18n';
import { translateCaughtApiError } from '../../lib/formatApiError';
import { getPasskeyAssertion, isWebauthnCancellation, webauthnSupported } from '../../lib/webauthn';
import { Icon } from '../ui/Icon';
import { Input } from '../ui/Input';

type Method = 'totp' | 'passkey' | 'recovery';

const SWITCH_LABEL: Record<Method, string> = {
  totp: 'auth.login.mfa.useTotp',
  passkey: 'auth.login.mfa.useWebauthn',
  recovery: 'auth.login.mfa.useRecovery',
};

/**
 * The second factor asked for beside the password before something that cannot be undone (a new
 * email address, a copy of the account's data, deleting the account). The status only decides
 * what to offer; the server is what asks, so `failed` also reveals the field when it does.
 */
export function createSecondFactor(status: () => TwoFactorStatus | null | undefined) {
  const [picked, setPicked] = createSignal<Method | null>(null);
  const [code, setCode] = createSignal('');
  const [asked, setAsked] = createSignal(false);

  const passkeys = () => status()?.webauthn_credentials ?? [];
  const totp = () => status()?.totp_enabled === true;
  const needed = () => totp() || passkeys().length > 0 || asked();
  const passkeyHere = () => webauthnSupported() && !isDesktop() && passkeys().some((p) => p.usable !== false);
  /** What can be used here, the one to start with first. */
  const methods = (): Method[] => [
    // Without passkeys either, the status we have is behind: assume the usual factor.
    ...(totp() || passkeys().length === 0 ? (['totp'] as const) : []),
    ...(passkeyHere() ? (['passkey'] as const) : []),
    'recovery',
  ];
  const method = (): Method => {
    const p = picked();
    return p && methods().includes(p) ? p : methods()[0];
  };

  return {
    needed,
    method,
    methods,
    code,
    setCode,
    /** A passkey is on the account and none can be used here, so only a recovery code is left. */
    passkeyElsewhere: () => passkeys().length > 0 && !passkeyHere() && !totp(),
    pick(next: Method) {
      setCode('');
      setPicked(next);
    },
    /** Whether there is something to send: a passkey is only asked for on the way out. */
    ready: () => !needed() || method() === 'passkey' || !!code().trim(),
    /** The fields that go beside the password. Opens the browser's prompt for a passkey. */
    async prove(): Promise<SecondFactorProof> {
      if (!needed()) return {};
      if (method() === 'passkey') {
        const { publicKey } = await beginPasskeyConfirm();
        return { passkey: await getPasskeyAssertion(publicKey) };
      }
      return method() === 'recovery' ? { recovery_code: code().trim() } : { code: code().trim() };
    },
    /** Takes note of a refusal and says what to show for it: nothing for a closed prompt. */
    failed(err: unknown): string {
      if (isWebauthnCancellation(err)) return '';
      if (isApiError(err)) {
        if (err.code === 'mfa_required') setAsked(true);
        // A code is good for one try: a wrong or replayed one has to be typed again anyway.
        if (err.code === 'invalid_code' || err.code === 'invalid_recovery_code') setCode('');
      }
      return translateCaughtApiError(err, t).join(' ');
    },
  };
}

export type SecondFactor = ReturnType<typeof createSecondFactor>;

/** The field itself; nothing when the account has no second factor. */
export const SecondFactorField: Component<{
  factor: SecondFactor;
  disabled?: boolean;
  error?: string;
  /** Typing, or choosing another way: whatever error is showing is about the last try. */
  onEdit: () => void;
}> = (props) => {
  const recovery = () => props.factor.method() === 'recovery';
  return (
    <Show when={props.factor.needed()}>
      <div class="space-y-1.5" data-second-factor={props.factor.method()}>
        <Show
          when={props.factor.method() !== 'passkey'}
          fallback={
            <p class="flex items-start gap-2 rounded-lg border border-border bg-card/55 px-3 py-2 text-sm text-muted-foreground">
              <Icon class="fa-solid fa-passport mt-0.5 text-primary" aria-hidden="true" />
              <span>{t('auth.login.mfa.webauthnHint')}</span>
            </p>
          }
        >
          <Input
            type="text"
            inputmode={recovery() ? 'text' : 'numeric'}
            autocomplete="one-time-code"
            label={recovery() ? t('auth.login.mfa.recoveryLabel') : t('auth.login.mfa.totpLabel')}
            placeholder={recovery() ? t('auth.login.mfa.recoveryPlaceholder') : t('auth.login.mfa.totpPlaceholder')}
            value={props.factor.code()}
            onInput={(e) => {
              props.onEdit();
              props.factor.setCode(e.currentTarget.value);
            }}
            error={props.error}
            disabled={props.disabled}
          />
          <Show when={recovery()}>
            <p class="text-xs text-muted-foreground">
              {props.factor.passkeyElsewhere()
                ? t('settings.security.email.change.passkeyOnlyHint')
                : t('settings.security.email.change.recoveryHint')}
            </p>
          </Show>
        </Show>
        <div class="flex flex-wrap gap-x-4 gap-y-1">
          <For each={props.factor.methods().filter((m) => m !== props.factor.method())}>
            {(m) => (
              <button
                type="button"
                class="text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground"
                disabled={props.disabled}
                onClick={() => {
                  props.onEdit();
                  props.factor.pick(m);
                }}
              >
                {t(SWITCH_LABEL[m])}
              </button>
            )}
          </For>
        </div>
      </div>
    </Show>
  );
};
