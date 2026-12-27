import type { Component } from 'solid-js';
import { createSignal, Show } from 'solid-js';
import type { SecondFactorProof, TwoFactorStatus } from '../../api/twoFactor';
import { Button } from '../ui/Button';
import { Icon } from '../ui/Icon';
import { Input } from '../ui/Input';
import { ResponsiveDialog } from '../ui/ResponsiveDialog';
import { t } from '../../i18n';
import { translateCaughtApiError } from '../../lib/formatApiError';
import { createSecondFactor, SecondFactorField } from './SecondFactorField';
import { SsoConfirmButton } from './SsoConfirmButton';
import { ssoOnlyAccount } from '../../stores/sso';

function apiErrorText(err: unknown): string {
  return translateCaughtApiError(err, t).join(' ');
}

/**
 * "Enter your password to continue" - the step-up in front of a change that must not be
 * possible with a stolen session alone (turning 2FA off, removing a passkey, replacing the
 * message history backup). `onConfirm` runs the change; if it throws, the dialog stays open
 * and shows the error, so a wrong password is corrected in place. With `twoFactor` it asks
 * for the account's second factor as well.
 *
 * Rendered directly by settings pages, and by PasswordPromptHost for flows that run outside
 * the component tree (stores/passwordPrompt.ts).
 */
export const PasswordPromptDialog: Component<{
  title: string;
  description?: string;
  confirmLabel: string;
  tone?: 'default' | 'danger';
  /**
   * An error the caller already knows about, shown until the user edits the field - a wrong
   * password reported by a previous attempt when the prompt is raised again.
   */
  error?: string;
  /** Stacking tier when raised over something other than the settings shell. */
  zClass?: string;
  /** The account's factors (null while unknown), for a change the server wants one of them for. */
  twoFactor?: TwoFactorStatus | null;
  onConfirm: (password: string, proof: SecondFactorProof) => Promise<void>;
  onClose: () => void;
}> = (props) => {
  const [password, setPassword] = createSignal('');
  const [busy, setBusy] = createSignal(false);
  // null until this dialog has something of its own to say (or the user starts typing), so
  // that the caller's error shows first and typing clears it like any other.
  const [ownError, setOwnError] = createSignal<string | null>(null);
  const error = () => ownError() ?? props.error ?? '';

  const factor = createSecondFactor(() => props.twoFactor);
  const [codeErr, setCodeErr] = createSignal('');
  // Confirmed at the instance's identity provider instead (password() holds the token).
  const [ssoConfirmed, setSsoConfirmed] = createSignal(false);

  function clearErrors() {
    setOwnError('');
    setCodeErr('');
  }

  async function submit() {
    clearErrors();
    if (!password()) return;
    if (!factor.ready()) {
      setCodeErr(t('settings.security.email.change.errors.codeRequired'));
      return;
    }
    setBusy(true);
    try {
      await props.onConfirm(password(), await factor.prove());
    } catch (err) {
      setOwnError(props.twoFactor === undefined ? apiErrorText(err) : factor.failed(err));
      // Without a second factor to correct, what was refused is the token: get another.
      if (ssoConfirmed() && !factor.needed()) {
        setSsoConfirmed(false);
        setPassword('');
      }
      setBusy(false);
    }
  }

  // An account linked to the instance's identity provider can confirm there instead: the
  // step-up token it brings back goes where the password would.
  function confirmWithSso(token: string) {
    clearErrors();
    setPassword(token);
    setSsoConfirmed(true);
    if (!factor.needed()) void submit();
  }

  return (
    <ResponsiveDialog
      size="sm"
      zClass={props.zClass}
      onClose={props.onClose}
      closeButton
      dismissible={!busy()}
      // An account with no password confirms with its identity provider: same question, the
      // caller's description says why it is asked.
      title={ssoOnlyAccount() ? t('sso.confirm.title') : props.title}
      description={props.description}
      icon="fa-solid fa-lock"
      tone={props.tone ?? 'default'}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
        class="space-y-3"
      >
        <Show
          when={!ssoConfirmed()}
          fallback={
            <p class="flex items-center gap-2 rounded-lg border border-primary/40 bg-primary/10 px-3 py-2 text-sm text-foreground">
              <Icon class="fa-solid fa-circle-check text-primary" aria-hidden="true" />
              {t('sso.confirm.done')}
            </p>
          }
        >
          <Show when={!ssoOnlyAccount()}>
            <Input
              type="password"
              label={t('settings.security.passwordPromptLabel')}
              value={password()}
              onInput={(e) => {
                clearErrors();
                setPassword(e.currentTarget.value);
              }}
              autocomplete="current-password"
              autofocus
            />
          </Show>
        </Show>
        <SecondFactorField factor={factor} error={codeErr()} disabled={busy()} onEdit={clearErrors} />
        <Show when={error()}>
          <p class="text-xs text-destructive">{error()}</p>
        </Show>
        <Show when={!ssoOnlyAccount() || ssoConfirmed()}>
          <Button type="submit" class="w-full" variant={props.tone === 'danger' ? 'destructive' : 'primary'} loading={busy()}>
            {props.confirmLabel}
          </Button>
        </Show>
        <Show when={!ssoConfirmed()}>
          <Show when={ssoOnlyAccount()}>
            <p class="text-xs text-muted-foreground">{t('sso.confirm.hint')}</p>
          </Show>
          <SsoConfirmButton onToken={confirmWithSso} disabled={busy()} divider={!ssoOnlyAccount()} />
        </Show>
      </form>
    </ResponsiveDialog>
  );
};
