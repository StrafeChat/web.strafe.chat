import { Icon } from '../ui/Icon';
import type { Component } from 'solid-js';
import { createSignal, Show } from 'solid-js';
import { Button } from '../ui/Button';
import { Input } from '../ui/Input';
import { ResponsiveDialog } from '../ui/ResponsiveDialog';
import { t } from '../../i18n';
import { EMAIL_RE } from '../../lib/emailChange';
import type { TwoFactorStatus } from '../../api/twoFactor';
import type { EmailState } from '../../api/users';
import { submitEmailChange } from '../../stores/accountEmail';
import { createSecondFactor, SecondFactorField } from './SecondFactorField';
import { SsoConfirmButton } from './SsoConfirmButton';
import { ssoOnlyAccount } from '../../stores/sso';

/**
 * Settings → Security → Email → Change. Asks for the new address and re-authenticates: the
 * current password, plus the second factor when the account has one (SecondFactorField).
 *
 * With email on, the server sends a confirmation link to the new address and nothing changes
 * until it is opened (`onDone(state, true)`); without it the change applies at once,
 * unverified (`onDone(state, false)`).
 */
export const ChangeEmailDialog: Component<{
  currentEmail: string;
  mailEnabled: boolean;
  twoFactor: TwoFactorStatus | null;
  onDone: (state: EmailState, sent: boolean) => void;
  onClose: () => void;
}> = (props) => {
  const [email, setEmail] = createSignal('');
  const [password, setPassword] = createSignal('');
  // Confirmed at the instance's identity provider instead (password() holds the token).
  const [ssoConfirmed, setSsoConfirmed] = createSignal(false);
  const factor = createSecondFactor(() => props.twoFactor);
  const [emailErr, setEmailErr] = createSignal('');
  const [passwordErr, setPasswordErr] = createSignal('');
  const [codeErr, setCodeErr] = createSignal('');
  const [error, setError] = createSignal('');
  const [busy, setBusy] = createSignal(false);

  function clearErrors() {
    setEmailErr('');
    setPasswordErr('');
    setCodeErr('');
    setError('');
  }

  async function handleSubmit(e: Event) {
    e.preventDefault();
    clearErrors();
    const addr = email().trim();
    if (!addr) {
      setEmailErr(t('auth.register.errors.emailRequired'));
      return;
    }
    if (!EMAIL_RE.test(addr)) {
      setEmailErr(t('auth.register.errors.emailInvalid'));
      return;
    }
    if (addr.toLowerCase() === props.currentEmail.trim().toLowerCase()) {
      setEmailErr(t('settings.security.email.change.errors.same'));
      return;
    }
    if (!password()) {
      setPasswordErr(t('auth.register.errors.passwordRequired'));
      return;
    }
    if (!factor.ready()) {
      setCodeErr(t('settings.security.email.change.errors.codeRequired'));
      return;
    }

    setBusy(true);
    try {
      const state = await submitEmailChange({ email: addr, password: password(), ...(await factor.prove()) });
      setBusy(false);
      props.onDone(state, state.pending !== null);
    } catch (err) {
      setError(factor.failed(err));
      setBusy(false);
    }
  }

  return (
    <ResponsiveDialog
      size="sm"
      onClose={props.onClose}
      closeButton
      dismissible={!busy()}
      title={t('settings.security.email.change.title')}
      description={
        props.mailEnabled
          ? t('settings.security.email.change.descriptionMail')
          : t('settings.security.email.change.descriptionNoMail')
      }
      icon="fa-solid fa-envelope"
    >
      <form onSubmit={handleSubmit} class="space-y-3" novalidate>
        <Input
          type="email"
          autocomplete="email"
          label={t('settings.security.email.change.newLabel')}
          placeholder={t('settings.security.email.change.newPlaceholder')}
          value={email()}
          onInput={(e) => {
            clearErrors();
            setEmail(e.currentTarget.value);
          }}
          error={emailErr()}
          disabled={busy()}
          autofocus
        />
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
              autocomplete="current-password"
              label={t('settings.security.email.change.passwordLabel')}
              value={password()}
              onInput={(e) => {
                clearErrors();
                setPassword(e.currentTarget.value);
              }}
              error={passwordErr()}
              disabled={busy()}
            />
          </Show>
          <SsoConfirmButton
            divider={!ssoOnlyAccount()}
            disabled={busy()}
            onToken={(token) => {
              clearErrors();
              setPassword(token);
              setSsoConfirmed(true);
            }}
          />
        </Show>
        <SecondFactorField factor={factor} error={codeErr()} disabled={busy()} onEdit={clearErrors} />
        <Show when={error()}>
          <p class="text-xs text-destructive">{error()}</p>
        </Show>
        <div class="flex flex-col gap-2 pt-1">
          <Button type="submit" class="w-full" loading={busy()}>
            {props.mailEnabled
              ? t('settings.security.email.change.submitMail')
              : t('settings.security.email.change.submitNoMail')}
          </Button>
          <Button type="button" variant="ghost" class="w-full" disabled={busy()} onClick={props.onClose}>
            {t('common.cancel')}
          </Button>
        </div>
      </form>
    </ResponsiveDialog>
  );
};
