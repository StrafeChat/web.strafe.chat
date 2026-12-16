import { Icon } from '../ui/Icon';
import type { Component } from 'solid-js';
import { createSignal, onCleanup, onMount, Show } from 'solid-js';
import { Button } from '../ui/Button';
import { t } from '../../i18n';
import { instance } from '../../stores/instance';
import { canConfirmWithSso, loadSsoStatus } from '../../stores/sso';
import { ssoClientErrorKey, ssoStepUpToken, SsoCancelled } from '../../lib/sso';
import { translateCaughtApiError } from '../../lib/formatApiError';

/**
 * "Confirm with <provider>": signs in again at the instance's identity provider and hands the
 * step-up token it gets to `onToken`, which sends it where the password would go (the server
 * takes it in place of the password for five minutes). Renders nothing unless the account is
 * linked to the provider. The account's own second factor is still asked for, as with a
 * password.
 */
export const SsoConfirmButton: Component<{
  onToken: (token: string) => void | Promise<void>;
  disabled?: boolean;
  /** Shown above the button when the account also has a password: "or". */
  divider?: boolean;
}> = (props) => {
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal('');
  const abort = new AbortController();
  onMount(() => void loadSsoStatus());
  onCleanup(() => abort.abort());

  async function run() {
    setError('');
    setBusy(true);
    try {
      const token = await ssoStepUpToken(abort.signal);
      await props.onToken(token);
    } catch (err) {
      if (err instanceof SsoCancelled) return;
      const own = ssoClientErrorKey(err);
      setError(own ? t(own.key, own.vars) : translateCaughtApiError(err, t).join(' '));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Show when={canConfirmWithSso()}>
      <div class="space-y-2">
        <Show when={props.divider}>
          <div class="flex items-center gap-3 text-xs uppercase tracking-wide text-muted-foreground" aria-hidden="true">
            <span class="h-px flex-1 bg-border" />
            {t('sso.login.or')}
            <span class="h-px flex-1 bg-border" />
          </div>
        </Show>
        <Button type="button" variant="outline" class="w-full" loading={busy()} disabled={props.disabled} onClick={() => void run()}>
          <Icon class="fa-solid fa-right-to-bracket mr-2" aria-hidden="true" />
          {instance.sso.buttonLabel || t('sso.defaultButton')}
        </Button>
        <Show when={error()}>
          <p class="text-xs text-destructive">{error()}</p>
        </Show>
      </div>
    </Show>
  );
};
