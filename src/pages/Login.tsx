import { Icon } from '../components/ui/Icon';
import { createEffect, createSignal, onMount, Show } from 'solid-js';
import { linkSsoWithTicket } from '../api/sso';
import {
  beginBrowserSsoLogin,
  claimSsoAutostart,
  desktopSsoLogin,
  finishSsoLogin,
  setSsoHandoff,
  ssoHandoff,
  SsoCancelled,
  ssoClientErrorKey,
} from '../lib/sso';
import { useNavigate, useSearchParams, A } from '@solidjs/router';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import {
  login,
  isMFAChallenge,
  verifyTotp,
  verifyRecoveryCode,
  beginWebauthnLogin,
  finishWebauthnLogin,
  type LoginResponse,
} from '../api/auth';
import { isApiError } from '../api/ApiError';
import { setAuth, setAuthToken } from '../stores/auth';
import { getPasskeyAssertion, isWebauthnCancellation } from '../lib/webauthn';
import {
  authCardClass,
  authCardContentClass,
  authCardFooterClass,
  authCardHeaderClass,
  authCardShell,
  authFooterLinkClass,
  authPageOuter,
} from '../components/auth/authLayout';
import { instance, loadInstanceInfo } from '../stores/instance';
import { instanceConfigured } from '../lib/runtimeConfig';
import { chosenInstance } from '../lib/instanceChoice';
import { AuthBrandMark } from '../components/auth/AuthBrandMark';
import { FormApiErrors } from '../components/auth/FormApiErrors';
import { AuthLanguageSwitcher, useReactiveTranslate } from '../i18n';
import { translateCaughtApiError } from '../lib/formatApiError';
import { isDesktop } from '../desktop/env';
import { getDesktopInstance } from '../desktop/instanceOverride';
import { InstancePicker } from '../components/desktop/InstancePicker';
import { DesktopSavedAccounts } from '../components/desktop/SavedAccounts';
import { redirectQuery, safeRedirectPath } from '../components/auth/authRedirect';

export default function Login() {
  const [t] = useReactiveTranslate();
  const navigate = useNavigate();
  // ?reason=banned|revoked|ended|deleted|self_deleted: set by whatever signed us out. Read once;
  // it is a one-line explanation, not state.
  // ?redirect=<path>: where the person was going when a page sent them here to sign in (an
  // invite, the OAuth consent page). Same-site paths only; see safeRedirectPath.
  // ?instance=<host>: which instance to connect to, for a link to a client hosted somewhere
  // that is not an instance (see InstancePicker).
  const [params] = useSearchParams<{ reason?: string; redirect?: string; instance?: string }>();
  const redirectTo = () => safeRedirectPath(params.redirect);
  const withRedirect = (path: string) => {
    const q = redirectQuery(redirectTo());
    return q ? `${path}?${q}` : path;
  };
  const arrivalNotice = () => {
    switch (params.reason) {
      case 'banned':
        return t('auth.login.bannedNotice');
      case 'revoked':
        return t('auth.login.revokedNotice');
      case 'ended':
        return t('auth.login.endedNotice');
      case 'deleted':
        return t('auth.login.deletedNotice');
      case 'self_deleted':
        return t('auth.login.selfDeletedNotice');
      default:
        return '';
    }
  };
  const [email, setEmail] = createSignal('');
  const [password, setPassword] = createSignal('');
  const [errorLines, setErrorLines] = createSignal<string[]>([]);
  const [loading, setLoading] = createSignal(false);

  // The desktop app, and a browser build dropped on a static host that is not proxying an
  // instance, have to be told which instance first (InstancePicker); until one has answered
  // there is nowhere to send a password. A browser served by its instance already knows.
  const needsInstance = !isDesktop() && !instanceConfigured();
  const [instanceReady, setInstanceReady] = createSignal(
    isDesktop() ? !!getDesktopInstance() : instanceConfigured() || !!chosenInstance(),
  );
  // Passkeys need the instance's domain as the page origin, which the desktop app's webview
  // is not: when the account has one, only the other factors are offered there.
  // A passkey on the account cannot be used here: this is the desktop app, or the passkey was
  // made before the instance moved to this address.
  const [passkeyHidden, setPasskeyHidden] = createSignal<'desktop' | 'moved' | null>(null);

  // Single sign-on. linkTicket is set when the person came back from the provider with an
  // identity whose email already has an account here: they sign in with its password once
  // and the identity is linked. passwordOpen shows the password form on an SSO-only instance
  // (instance administrators keep their password there).
  const [linkTicket, setLinkTicket] = createSignal('');
  const [linkEmail, setLinkEmail] = createSignal('');
  const [ssoBusy, setSsoBusy] = createSignal(false);
  const [passwordOpen, setPasswordOpen] = createSignal(false);
  const ssoMode = () => instance.sso.mode;
  const ssoLabel = () => instance.sso.buttonLabel || t('sso.defaultButton');
  const showPasswordForm = () => ssoMode() !== 'required' || passwordOpen() || !!linkTicket();
  // Where to land: a hand-off carries the redirect the round trip started with.
  const [handoffRedirect, setHandoffRedirect] = createSignal<string | null>(null);
  const landing = () => handoffRedirect() ?? redirectTo();

  // A hand-off from the provider, or an SSO round trip's redirect, is read once when the page
  // comes up and kept across the instance picker below.
  const handoff = ssoHandoff();
  let instanceAsked = false;
  const askInstance = () => {
    if (instanceAsked || !instanceReady()) return;
    instanceAsked = true;
    void loadInstanceInfo().then(() => {
      // An SSO-only instance sends the person to the provider by itself - in a browser, once
      // per tab, and not when something here needs them first (a hand-off, a ban notice).
      if (ssoMode() === 'required' && !isDesktop() && !handoff && !arrivalNotice() && claimSsoAutostart()) {
        void startSso();
      }
    });
  };
  onMount(() => {
    if (handoff) {
      setSsoHandoff(null);
      setHandoffRedirect(handoff.redirect);
      if (handoff.kind === 'mfa') handleLoginResult(handoff.challenge);
      else {
        setLinkTicket(handoff.ticket);
        setLinkEmail(handoff.email);
        setEmail(handoff.email);
      }
    }
    askInstance();
  });
  // A build on a static host only learns its instance when the picker answers, after the
  // page is up.
  createEffect(() => {
    instanceReady();
    askInstance();
  });

  async function startSso() {
    setErrorLines([]);
    setSsoBusy(true);
    try {
      if (!isDesktop()) {
        await beginBrowserSsoLogin(redirectTo());
        return; // leaving the page
      }
      const input = await desktopSsoLogin();
      await finishSsoLogin(input, redirectTo(), navigate);
    } catch (err) {
      if (err instanceof SsoCancelled) return;
      const own = ssoClientErrorKey(err);
      setErrorLines(own ? [t(own.key, own.vars)] : translateCaughtApiError(err, t));
    } finally {
      setSsoBusy(false);
    }
  }

  // Second factor, once a password check comes back with mfa_required instead of a session;
  // or 'unverified', when the password was right but the instance wants the address
  // confirmed first (the server re-sends the link on each such attempt, once a minute).
  const [step, setStep] = createSignal<'password' | 'mfa' | 'unverified'>('password');
  const [unverifiedSent, setUnverifiedSent] = createSignal(false);
  const [resending, setResending] = createSignal(false);
  const [mfaToken, setMfaToken] = createSignal('');
  const [mfaMethods, setMfaMethods] = createSignal<('totp' | 'webauthn')[]>([]);
  const [activeMethod, setActiveMethod] = createSignal<'totp' | 'webauthn'>('totp');
  // 'totp' also serves the recovery-code form - useRecovery just swaps which one is showing.
  const [useRecovery, setUseRecovery] = createSignal(false);
  const [mfaCode, setMfaCode] = createSignal('');
  const [webauthnBusy, setWebauthnBusy] = createSignal(false);

  async function completeLogin(res: LoginResponse) {
    setAuthToken(res.token);
    setAuth({
      user: res.user,
      token: res.token,
      sessionId: null,
      loading: false,
      hydrated: true,
    });
    const ticket = linkTicket();
    if (ticket) {
      // Signed in with the password: now the identity from the provider is linked. If that
      // fails (the ticket ran out meanwhile) the person is still signed in and can link from
      // Settings -> Security.
      setLinkTicket('');
      await linkSsoWithTicket(ticket).catch((err) => console.warn('[sso] link after sign-in failed', err));
    }
    navigate(landing(), { replace: true });
  }

  async function handleSubmit(e: Event) {
    e.preventDefault();
    setErrorLines([]);
    const eVal = email().trim();
    const pVal = password();
    if (!eVal || !pVal) {
      setErrorLines([t('auth.login.clientErrorRequired')]);
      return;
    }
    setLoading(true);
    try {
      handleLoginResult(await login({ email: eVal, password: pVal, ...(linkTicket() ? { sso_link_ticket: linkTicket() } : {}) }));
    } catch (err) {
      if (!handleUnverified(err)) setErrorLines(translateCaughtApiError(err, t));
    } finally {
      setLoading(false);
    }
  }

  function handleLoginResult(res: Awaited<ReturnType<typeof login>>) {
    if (isMFAChallenge(res)) {
      const methods = isDesktop() ? res.methods.filter((m) => m !== 'webauthn') : res.methods;
      setPasskeyHidden(methods.length !== res.methods.length ? 'desktop' : res.methods.length === 0 ? 'moved' : null);
      setMfaToken(res.mfa_token);
      setMfaMethods(methods);
      setActiveMethod(methods.includes('totp') ? 'totp' : 'webauthn');
      // Nothing but a passkey on the account: the recovery code is the way in from here.
      setUseRecovery(methods.length === 0);
      setMfaCode('');
      setStep('mfa');
      return;
    }
    void completeLogin(res);
  }

  /** The password was right but the address is not verified: show that state (with whether
   * a fresh link just went out) instead of an error. Returns false for any other failure. */
  function handleUnverified(err: unknown): boolean {
    if (!isApiError(err) || err.code !== 'email_unverified') return false;
    setUnverifiedSent(err.body?.verification_email_sent === true);
    setStep('unverified');
    return true;
  }

  /** "Send a new link" is simply another sign-in attempt: the server mails again (or says
   * one went out less than a minute ago), and if the address got verified in the meantime
   * this attempt signs the person in. */
  async function resendVerification() {
    setErrorLines([]);
    setResending(true);
    try {
      handleLoginResult(await login({ email: email().trim(), password: password() }));
    } catch (err) {
      if (!handleUnverified(err)) setErrorLines(translateCaughtApiError(err, t));
    } finally {
      setResending(false);
    }
  }

  function backToPassword() {
    setStep('password');
    setMfaToken('');
    setMfaCode('');
    setErrorLines([]);
  }

  /**
   * A second-factor attempt failed. Two of the failures mean the pending login is dead -
   * the mfa_token expired (five minutes) or five wrong codes burned it - and retrying on
   * the same step can only fail the same way; the server's own message says "log in
   * again", so go back to the password step and keep that explanation on screen. Every
   * other failure (a wrong code, a cancelled passkey prompt) stays on the step so the
   * user can try again.
   */
  function failMfa(err: unknown) {
    const lines = translateCaughtApiError(err, t);
    if (isApiError(err) && (err.code === 'mfa_token_invalid' || err.code === 'mfa_too_many_attempts')) {
      backToPassword();
    }
    setErrorLines(lines);
  }

  async function handleMfaSubmit(e: Event) {
    e.preventDefault();
    setErrorLines([]);
    const code = mfaCode().trim();
    if (!code) {
      setErrorLines([t('auth.login.clientErrorRequired')]);
      return;
    }
    setLoading(true);
    try {
      const res = useRecovery()
        ? await verifyRecoveryCode({ mfa_token: mfaToken(), code })
        : await verifyTotp({ mfa_token: mfaToken(), code });
      await completeLogin(res);
    } catch (err) {
      failMfa(err);
    } finally {
      setLoading(false);
    }
  }

  async function handleWebauthnLogin() {
    setErrorLines([]);
    setWebauthnBusy(true);
    try {
      const { publicKey } = await beginWebauthnLogin(mfaToken());
      const credential = await getPasskeyAssertion(publicKey);
      const res = await finishWebauthnLogin(mfaToken(), credential);
      await completeLogin(res);
    } catch (err) {
      if (!isWebauthnCancellation(err)) failMfa(err);
    } finally {
      setWebauthnBusy(false);
    }
  }

  const UnverifiedCard = () => (
    <>
      <CardHeader class={authCardHeaderClass}>
        <CardTitle class="text-3xl font-bold tracking-tight text-foreground">{t('auth.login.unverified.title')}</CardTitle>
        <CardDescription class="mt-2 text-base leading-relaxed">
          {unverifiedSent()
            ? t('auth.login.unverified.sent', { email: email().trim() })
            : t('auth.login.unverified.notSent', { email: email().trim() })}
        </CardDescription>
      </CardHeader>
      <CardContent class={authCardContentClass}>
        <div class="flex justify-center">
          <span class="flex size-14 items-center justify-center rounded-full bg-primary/15 text-primary">
            <Icon class="fa-solid fa-envelope-open-text text-2xl" aria-hidden="true" />
          </span>
        </div>
        <FormApiErrors messages={errorLines()} id="login-unverified-api-errors" />
      </CardContent>
      <CardFooter class={authCardFooterClass}>
        <Button type="button" class="w-full font-semibold" loading={resending()} onClick={() => void resendVerification()}>
          {t('auth.login.unverified.resend')}
        </Button>
        <Button type="button" variant="outline" class="w-full" disabled={resending()} onClick={backToPassword}>
          {t('auth.login.unverified.back')}
        </Button>
      </CardFooter>
    </>
  );

  const MfaSwitchLinks = () => (
    <div class="flex flex-col items-center gap-2 text-xs">
      <Show when={!useRecovery() && mfaMethods().length > 1}>
        <button
          type="button"
          class="text-muted-foreground underline underline-offset-4 hover:text-foreground"
          onClick={() => {
            setErrorLines([]);
            setActiveMethod(activeMethod() === 'totp' ? 'webauthn' : 'totp');
          }}
        >
          {activeMethod() === 'totp' ? t('auth.login.mfa.useWebauthn') : t('auth.login.mfa.useTotp')}
        </button>
      </Show>
      <Show when={mfaMethods().length > 0}>
        <button
          type="button"
          class="text-muted-foreground underline underline-offset-4 hover:text-foreground"
          onClick={() => {
            setErrorLines([]);
            setMfaCode('');
            setUseRecovery(!useRecovery());
          }}
        >
          {useRecovery() ? t('auth.login.mfa.backToTwoFactor') : t('auth.login.mfa.useRecovery')}
        </button>
      </Show>
      <button type="button" class="text-muted-foreground underline underline-offset-4 hover:text-foreground" onClick={backToPassword}>
        {t('auth.login.mfa.backToPassword')}
      </button>
    </div>
  );

  return (
    <div class={authPageOuter}>
      <AuthBrandMark />
      <AuthLanguageSwitcher />
      <div class={authCardShell}>
        <Card class={authCardClass}>
          <Show when={step() === 'unverified'} fallback={
          <Show
            when={step() === 'mfa'}
            fallback={
              <>
                <CardHeader class={authCardHeaderClass}>
                  <CardTitle class="text-3xl font-bold tracking-tight text-foreground">{t('auth.login.title')}</CardTitle>
                  <CardDescription class="mt-2 text-base leading-relaxed">{t('auth.login.subtitle')}</CardDescription>
                </CardHeader>
                <form onSubmit={handleSubmit}>
                  <CardContent class={authCardContentClass}>
                    <Show when={arrivalNotice()}>
                      <p role="status" class="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-foreground">
                        {arrivalNotice()}
                      </p>
                    </Show>
                    <Show when={isDesktop() || needsInstance}>
                      <InstancePicker
                        variant={isDesktop() ? 'desktop' : 'web'}
                        initialDomain={params.instance}
                        disabled={loading()}
                        onReady={setInstanceReady}
                      />
                    </Show>
                    <Show when={linkTicket()}>
                      <p role="status" class="rounded-lg border border-primary/40 bg-primary/10 px-3 py-2 text-sm text-foreground">
                        {t('sso.login.linkNotice', { email: linkEmail() })}
                      </p>
                    </Show>
                    <Show when={ssoMode() !== 'off' && !linkTicket()}>
                      <Button
                        type="button"
                        variant={ssoMode() === 'required' ? 'primary' : 'outline'}
                        class="w-full font-semibold"
                        loading={ssoBusy()}
                        disabled={!instanceReady() || loading()}
                        onClick={() => void startSso()}
                      >
                        <Icon class="fa-solid fa-right-to-bracket mr-2" aria-hidden="true" />
                        {ssoLabel()}
                      </Button>
                      <Show when={showPasswordForm()}>
                        <div class="flex items-center gap-3 text-xs uppercase tracking-wide text-muted-foreground" aria-hidden="true">
                          <span class="h-px flex-1 bg-border" />
                          {t('sso.login.or')}
                          <span class="h-px flex-1 bg-border" />
                        </div>
                      </Show>
                    </Show>
                    <Show when={showPasswordForm()}>
                      <Input
                        type="email"
                        label={t('auth.login.emailLabel')}
                        placeholder={t('auth.login.emailPlaceholder')}
                        value={email()}
                        onInput={(e) => {
                          setErrorLines([]);
                          setEmail(e.currentTarget.value);
                        }}
                        autocomplete="email"
                        disabled={loading()}
                      />
                      <Input
                        type="password"
                        label={t('auth.login.passwordLabel')}
                        placeholder={t('auth.login.passwordPlaceholder')}
                        value={password()}
                        onInput={(e) => {
                          setErrorLines([]);
                          setPassword(e.currentTarget.value);
                        }}
                        autocomplete="current-password"
                        disabled={loading()}
                      />
                    </Show>
                    <FormApiErrors messages={errorLines()} id="login-api-errors" />
                  </CardContent>
                  <CardFooter class={authCardFooterClass}>
                    <Show when={showPasswordForm()}>
                      <Button type="submit" class="w-full font-semibold" loading={loading()} disabled={!instanceReady() || ssoBusy()}>
                        {linkTicket() ? t('sso.login.linkSubmit') : t('auth.login.submit')}
                      </Button>
                    </Show>
                    <Show when={linkTicket()}>
                      <button
                        type="button"
                        class={authFooterLinkClass}
                        onClick={() => {
                          setLinkTicket('');
                          setErrorLines([]);
                        }}
                      >
                        {t('sso.login.linkCancel')}
                      </button>
                    </Show>
                    <Show when={ssoMode() === 'required' && !showPasswordForm()}>
                      <button type="button" class={authFooterLinkClass} onClick={() => setPasswordOpen(true)}>
                        {t('sso.login.adminPassword')}
                      </button>
                    </Show>
                    <Show when={ssoMode() !== 'required'}>
                      <A href={withRedirect('/register')} class={authFooterLinkClass}>
                        {t('auth.login.registerLink')}
                      </A>
                    </Show>
                    <Show when={instance.email.enabled && showPasswordForm()}>
                      <A href="/forgot-password" class={authFooterLinkClass}>
                        {t('auth.login.forgotPassword')}
                      </A>
                    </Show>
                  </CardFooter>
                </form>
              </>
            }
          >
            <CardHeader class={authCardHeaderClass}>
              <CardTitle class="text-3xl font-bold tracking-tight text-foreground">{t('auth.login.mfa.title')}</CardTitle>
              <CardDescription class="mt-2 text-base leading-relaxed">
                {useRecovery() ? t('auth.login.mfa.recoverySubtitle') : t('auth.login.mfa.subtitle')}
              </CardDescription>
              <Show when={passkeyHidden()}>
                <p class="mt-2 text-xs text-muted-foreground">{passkeyHidden() === 'moved' ? t('auth.login.mfa.passkeyElsewhere') : t('desktop.passkeyUnavailable')}</p>
              </Show>
            </CardHeader>
            <Show
              when={!useRecovery() && activeMethod() === 'webauthn'}
              fallback={
                <form onSubmit={handleMfaSubmit}>
                  <CardContent class={authCardContentClass}>
                    <Input
                      type="text"
                      inputmode={useRecovery() ? 'text' : 'numeric'}
                      autocomplete="one-time-code"
                      label={useRecovery() ? t('auth.login.mfa.recoveryLabel') : t('auth.login.mfa.totpLabel')}
                      placeholder={useRecovery() ? t('auth.login.mfa.recoveryPlaceholder') : t('auth.login.mfa.totpPlaceholder')}
                      value={mfaCode()}
                      onInput={(e) => {
                        setErrorLines([]);
                        setMfaCode(e.currentTarget.value);
                      }}
                      disabled={loading()}
                      autofocus
                    />
                    <FormApiErrors messages={errorLines()} id="login-mfa-api-errors" />
                  </CardContent>
                  <CardFooter class={authCardFooterClass}>
                    <Button type="submit" class="w-full font-semibold" loading={loading()}>
                      {t('auth.login.mfa.submit')}
                    </Button>
                    <MfaSwitchLinks />
                  </CardFooter>
                </form>
              }
            >
              <CardContent class={authCardContentClass}>
                <Button
                  type="button"
                  variant="outline"
                  class="w-full font-semibold"
                  loading={webauthnBusy()}
                  onClick={() => void handleWebauthnLogin()}
                >
                  <Icon class="fa-solid fa-passport mr-2" aria-hidden="true" />
                  {t('auth.login.mfa.webauthnPrompt')}
                </Button>
                <p class="text-center text-xs text-muted-foreground">{t('auth.login.mfa.webauthnHint')}</p>
                <FormApiErrors messages={errorLines()} id="login-mfa-api-errors" />
              </CardContent>
              <CardFooter class={authCardFooterClass}>
                <MfaSwitchLinks />
              </CardFooter>
            </Show>
          </Show>
          }>
            <UnverifiedCard />
          </Show>
        </Card>
        <Show when={isDesktop()}>
          <DesktopSavedAccounts />
        </Show>
      </div>
    </div>
  );
}
