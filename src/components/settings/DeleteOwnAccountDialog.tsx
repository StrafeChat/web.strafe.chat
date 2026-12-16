import { Icon } from '../ui/Icon';
import type { Component } from 'solid-js';
import { createMemo, createResource, createSignal, For, Show } from 'solid-js';
import { deleteOwnAccount, getOwnDeletionPreview, type OwnDeletionPreview } from '../../api/users';
import type { DeletionBlockers, DeletionCounts } from '../../api/instance';
import { getTwoFactorStatus } from '../../api/twoFactor';
import { isApiError } from '../../api/ApiError';
import { signOutDeletedAccount } from '../../stores/instance';
import { Button } from '../ui/Button';
import { Checkbox } from '../ui/Checkbox';
import { Input } from '../ui/Input';
import { ResponsiveDialog } from '../ui/ResponsiveDialog';
import { settingsGroupFrame, settingsSectionTitle } from './settingsChrome';
import { appDialogActions, zLayer } from '../../theme/appChrome';
import { translateCaughtApiError } from '../../lib/formatApiError';
import { t } from '../../i18n';
import { SsoConfirmButton } from './SsoConfirmButton';
import { ssoOnlyAccount } from '../../stores/sso';

/** Preview count field -> its line in settings.security.deleteAccount.count.*. */
const COUNT_LINES: { field: keyof DeletionCounts; key: string; icon: string }[] = [
  { field: 'spaces', key: 'spaces', icon: 'fa-layer-group' },
  { field: 'group_pms', key: 'groupPms', icon: 'fa-users' },
  { field: 'devices', key: 'devices', icon: 'fa-key' },
  { field: 'sessions', key: 'sessions', icon: 'fa-laptop' },
];

/**
 * Deleting your own account (POST /users/@me/delete), from Settings → Security and from the
 * public /delete-account page. Two steps: what goes, what stays and what stands in the way
 * (spaces and applications you own, which you may delete with it); then your username typed
 * exactly, your password, and an authenticator or recovery code when you have a second
 * factor. Loads its own preview and two-factor status, so it works outside the app shell.
 *
 * The server re-checks everything. On success - or when the gateway's SESSION_REVOKED gets
 * here first - this device's encryption store is wiped and the page signs out
 * (signOutDeletedAccount).
 */
export const DeleteOwnAccountDialog: Component<{ onClose: () => void }> = (props) => {
  const [step, setStep] = createSignal<'review' | 'confirm'>('review');
  const [deleteSpaces, setDeleteSpaces] = createSignal(false);
  const [deleteApps, setDeleteApps] = createSignal(false);
  const [typed, setTyped] = createSignal('');
  const [password, setPassword] = createSignal('');
  // Confirmed at the instance's identity provider instead: password() then holds the
  // step-up token it brought back, which the server takes in the password's place.
  const [ssoConfirmed, setSsoConfirmed] = createSignal(false);
  const [code, setCode] = createSignal('');
  const [useRecovery, setUseRecovery] = createSignal<boolean | null>(null);
  const [mfaRevealed, setMfaRevealed] = createSignal(false);
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal('');
  /** Fresher blockers from a 409, overriding the preview's. */
  const [freshBlockers, setFreshBlockers] = createSignal<DeletionBlockers | null>(null);

  const [previewRes, { refetch }] = createResource(() => getOwnDeletionPreview());
  // Only decides which code field to offer; the server is what asks for a code.
  const [status] = createResource(() => getTwoFactorStatus().catch(() => null));

  const preview = (): OwnDeletionPreview | undefined => (previewRes.state === 'ready' ? previewRes() : previewRes.latest);
  const blockers = createMemo<DeletionBlockers>(() => {
    const b = freshBlockers() ?? preview()?.blockers;
    return { owned_spaces: b?.owned_spaces ?? [], owned_applications: b?.owned_applications ?? [] };
  });
  const localSpaces = () => blockers().owned_spaces.filter((s) => !s.hosted_on);
  const remoteSpaces = () => blockers().owned_spaces.filter((s) => !!s.hosted_on);
  const apps = () => blockers().owned_applications;
  const username = () => preview()?.username ?? '';
  const countLines = () => {
    const c = preview()?.counts ?? {};
    return COUNT_LINES.map((l) => ({ ...l, count: c[l.field] ?? 0 })).filter((l) => l.count > 0);
  };
  const remoteInstances = () => preview()?.counts.remote_instances ?? 0;

  const totpEnabled = () => status()?.totp_enabled === true;
  const hasPasskeys = () => (status()?.webauthn_credentials.length ?? 0) > 0;
  const showCode = () => totpEnabled() || hasPasskeys() || mfaRevealed();
  const canTotp = () => totpEnabled() || !hasPasskeys();
  const passkeyOnly = () => !totpEnabled() && hasPasskeys();
  // A passkey-only account has only recovery codes; the toggle owns the mode once used.
  const recoveryMode = () => useRecovery() ?? passkeyOnly();

  const canContinue = () =>
    !!preview() &&
    !preview()!.refusal &&
    remoteSpaces().length === 0 &&
    (localSpaces().length === 0 || deleteSpaces()) &&
    (apps().length === 0 || deleteApps());
  // The server trims what was typed, then compares case-sensitively; so does this.
  const confirmed = () => !!username() && typed().trim() === username();
  const ready = () => confirmed() && !!password() && (!showCode() || !!code().trim());

  async function submit(e: Event) {
    e.preventDefault();
    if (!ready() || busy()) return;
    setBusy(true);
    setError('');
    const c = code().trim();
    try {
      await deleteOwnAccount({
        password: password(),
        ...(showCode() ? (recoveryMode() ? { recovery_code: c } : { code: c }) : {}),
        confirm_username: typed().trim(),
        delete_spaces: deleteSpaces() && localSpaces().length > 0,
        delete_applications: deleteApps() && apps().length > 0,
      });
      await signOutDeletedAccount(preview()?.user_id, 'self_deleted');
    } catch (err) {
      if (isApiError(err) && err.code === 'mfa_required') setMfaRevealed(true);
      // A code is good for one try: a wrong or replayed one has to be typed again anyway.
      if (isApiError(err) && (err.code === 'invalid_code' || err.code === 'invalid_recovery_code')) setCode('');
      if (isApiError(err) && err.status === 409 && err.code === 'blocked') {
        // Something changed since the preview: back to the review with what the server says now.
        const b = err.body?.blockers as DeletionBlockers | undefined;
        if (b) setFreshBlockers(b);
        setDeleteSpaces(false);
        setDeleteApps(false);
        setStep('review');
        setError(t('settings.security.deleteAccount.blockedChanged'));
      } else if (isApiError(err) && err.code === 'confirm_mismatch') {
        setError(t('settings.security.deleteAccount.confirmMismatch'));
      } else if (isApiError(err) && err.code === 'admin') {
        setError(t('settings.security.deleteAccount.refused.admin'));
      } else {
        setError(translateCaughtApiError(err, t).join(' ') || t('settings.security.deleteAccount.failed'));
      }
      setBusy(false);
    }
  }

  return (
    <ResponsiveDialog
      size="md"
      zClass={zLayer.modalStacked}
      onClose={props.onClose}
      dismissible={!busy()}
      closeButton
      title={t('settings.security.deleteAccount.title')}
      icon="fa-solid fa-user-xmark"
      tone="danger"
    >
      <Show
        when={preview()}
        fallback={
          <Show
            when={previewRes.error}
            fallback={
              <p class="py-6 text-center text-sm text-muted-foreground">
                <Icon class="fa-solid fa-spinner fa-spin me-2" aria-hidden="true" />
                {t('settings.security.deleteAccount.loading')}
              </p>
            }
          >
            <div class="space-y-3">
              <p class="text-sm text-destructive">{translateCaughtApiError(previewRes.error, t).join(' ') || t('settings.security.deleteAccount.loadFailed')}</p>
              <div class={appDialogActions}>
                <Button type="button" variant="ghost" onClick={props.onClose}>{t('common.cancel')}</Button>
                <Button type="button" variant="outline" onClick={() => void refetch()}>{t('settings.security.deleteAccount.retry')}</Button>
              </div>
            </div>
          </Show>
        }
      >
        {(p) => (
          <Show
            when={!p().refusal}
            fallback={
              <div class="space-y-4">
                <p class={`${settingsGroupFrame} text-sm`}>
                  {p().refusal === 'admin' ? t('settings.security.deleteAccount.refused.admin') : t('settings.security.deleteAccount.refused.other')}
                </p>
                <div class={appDialogActions}>
                  <Button type="button" variant="ghost" onClick={props.onClose}>{t('common.close')}</Button>
                </div>
              </div>
            }
          >
            <Show
              when={step() === 'confirm'}
              fallback={
                <div class="space-y-4" data-delete-account-review>
                  <p class="text-sm text-muted-foreground">{t('settings.security.deleteAccount.intro')}</p>

                  <section class="space-y-1.5">
                    <div class={settingsSectionTitle}>{t('settings.security.deleteAccount.removed')}</div>
                    <ul class="space-y-1 text-sm">
                      <li class="flex items-start gap-2">
                        <Icon class="fa-solid fa-id-badge mt-1 w-4 text-center text-xs text-muted-foreground" aria-hidden="true" />
                        <span>{t('settings.security.deleteAccount.removedIdentity', { username: username() })}</span>
                      </li>
                      <li class="flex items-start gap-2">
                        <Icon class="fa-solid fa-user-group mt-1 w-4 text-center text-xs text-muted-foreground" aria-hidden="true" />
                        <span>{t('settings.security.deleteAccount.removedProfile')}</span>
                      </li>
                      <For each={countLines()}>
                        {(l) => (
                          <li class="flex items-start gap-2">
                            <Icon class={`fa-solid ${l.icon} mt-1 w-4 text-center text-xs text-muted-foreground`} aria-hidden="true" />
                            <span>{t(`settings.security.deleteAccount.count.${l.key}`, { count: l.count })}</span>
                          </li>
                        )}
                      </For>
                    </ul>
                  </section>

                  <section class="space-y-1.5">
                    <div class={settingsSectionTitle}>{t('settings.security.deleteAccount.kept')}</div>
                    <p class="text-sm text-muted-foreground">{t('settings.security.deleteAccount.keptBody')}</p>
                    <Show when={remoteInstances() > 0}>
                      <p class="text-sm text-muted-foreground">{t('settings.security.deleteAccount.federation', { count: remoteInstances() })}</p>
                    </Show>
                  </section>

                  <Show when={blockers().owned_spaces.length > 0 || apps().length > 0}>
                    <section class={`${settingsGroupFrame} space-y-3 border-destructive/40`}>
                      <Show when={blockers().owned_spaces.length > 0}>
                        <div class="space-y-1.5">
                          <div class="text-sm font-medium">{t('settings.security.deleteAccount.ownedSpaces')}</div>
                          <p class="text-xs text-muted-foreground">{t('settings.security.deleteAccount.ownedSpacesBody')}</p>
                          <ul class="space-y-1 text-sm">
                            <For each={blockers().owned_spaces}>
                              {(sp) => (
                                <li class="flex flex-wrap items-center gap-x-2">
                                  <span class="font-medium">{sp.name}</span>
                                  <Show when={sp.hosted_on}>
                                    {(domain) => (
                                      <span class="text-xs text-destructive">{t('settings.security.deleteAccount.ownedSpaceRemote', { domain: domain() })}</span>
                                    )}
                                  </Show>
                                </li>
                              )}
                            </For>
                          </ul>
                          <Show when={localSpaces().length > 0 && remoteSpaces().length === 0}>
                            <Checkbox
                              checked={deleteSpaces()}
                              onChange={setDeleteSpaces}
                              label={t('settings.security.deleteAccount.deleteSpaces', { count: localSpaces().length })}
                              description={t('settings.security.deleteAccount.deleteSpacesHint')}
                            />
                          </Show>
                        </div>
                      </Show>
                      <Show when={apps().length > 0}>
                        <div class="space-y-1.5">
                          <div class="text-sm font-medium">{t('settings.security.deleteAccount.ownedApplications')}</div>
                          <ul class="space-y-1 text-sm">
                            <For each={apps()}>{(a) => <li class="font-medium">{a.name}</li>}</For>
                          </ul>
                          <Checkbox
                            checked={deleteApps()}
                            onChange={setDeleteApps}
                            label={t('settings.security.deleteAccount.deleteApplications', { count: apps().length })}
                            description={t('settings.security.deleteAccount.deleteApplicationsHint')}
                          />
                        </div>
                      </Show>
                    </section>
                  </Show>

                  <Show when={error()}>
                    <p class="text-xs text-destructive">{error()}</p>
                  </Show>
                  <div class={appDialogActions}>
                    <Button type="button" variant="ghost" onClick={props.onClose}>{t('common.cancel')}</Button>
                    <Button
                      type="button"
                      variant="destructive"
                      disabled={!canContinue()}
                      onClick={() => {
                        setError('');
                        setStep('confirm');
                      }}
                    >
                      {t('settings.security.deleteAccount.continue')}
                    </Button>
                  </div>
                </div>
              }
            >
              <form class="space-y-3" onSubmit={submit} novalidate data-delete-account-confirm>
                <p class="text-sm text-muted-foreground">{t('settings.security.deleteAccount.confirmIntro')}</p>
                <Input
                  type="text"
                  autocomplete="off"
                  spellcheck={false}
                  label={t('settings.security.deleteAccount.confirmLabel', { username: username() })}
                  placeholder={username()}
                  value={typed()}
                  onInput={(e) => {
                    setError('');
                    setTyped(e.currentTarget.value);
                  }}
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
                        setError('');
                        setPassword(e.currentTarget.value);
                      }}
                      disabled={busy()}
                    />
                  </Show>
                  <SsoConfirmButton
                    divider={!ssoOnlyAccount()}
                    disabled={busy()}
                    onToken={(token) => {
                      setError('');
                      setPassword(token);
                      setSsoConfirmed(true);
                    }}
                  />
                </Show>
                <Show when={showCode()}>
                  <div class="space-y-1.5">
                    <Input
                      type="text"
                      inputmode={recoveryMode() ? 'text' : 'numeric'}
                      autocomplete="one-time-code"
                      label={recoveryMode() ? t('auth.login.mfa.recoveryLabel') : t('auth.login.mfa.totpLabel')}
                      placeholder={recoveryMode() ? t('auth.login.mfa.recoveryPlaceholder') : t('auth.login.mfa.totpPlaceholder')}
                      value={code()}
                      onInput={(e) => {
                        setError('');
                        setCode(e.currentTarget.value);
                      }}
                      disabled={busy()}
                    />
                    <Show when={recoveryMode()}>
                      <p class="text-xs text-muted-foreground">
                        {passkeyOnly() ? t('settings.security.email.change.passkeyOnlyHint') : t('settings.security.email.change.recoveryHint')}
                      </p>
                    </Show>
                    <Show when={canTotp()}>
                      <button
                        type="button"
                        class="text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground"
                        disabled={busy()}
                        onClick={() => {
                          setError('');
                          setCode('');
                          setUseRecovery(!recoveryMode());
                        }}
                      >
                        {recoveryMode() ? t('auth.login.mfa.useTotp') : t('auth.login.mfa.useRecovery')}
                      </button>
                    </Show>
                  </div>
                </Show>
                <Show when={error()}>
                  <p class="text-xs text-destructive" role="alert">{error()}</p>
                </Show>
                <div class={appDialogActions}>
                  <Button type="button" variant="ghost" disabled={busy()} onClick={() => setStep('review')}>
                    {t('settings.security.deleteAccount.back')}
                  </Button>
                  <Button type="submit" variant="destructive" loading={busy()} disabled={!ready()}>
                    {t('settings.security.deleteAccount.submit')}
                  </Button>
                </div>
              </form>
            </Show>
          </Show>
        )}
      </Show>
    </ResponsiveDialog>
  );
};
