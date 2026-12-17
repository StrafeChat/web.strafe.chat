import { Icon } from '../components/ui/Icon';
import { createEffect, createSignal, onCleanup, onMount, Show } from 'solid-js';
import { useNavigate, useSearchParams, A } from '@solidjs/router';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { DatePickerField } from '../components/ui/DatePickerField';
import { register } from '../api/auth';
import { checkInstanceInvite } from '../api/instance';
import {
  authCardClass,
  authCardContentClass,
  authCardFooterClass,
  authCardHeaderClass,
  authCardShell,
  authPageOuter,
  authPrimaryLinkClass,
} from '../components/auth/authLayout';
import { AuthBrandMark } from '../components/auth/AuthBrandMark';
import { FormApiErrors } from '../components/auth/FormApiErrors';
import { CaptchaWidget } from '../components/auth/CaptchaWidget';
import { redirectQuery, safeRedirectPath } from '../components/auth/authRedirect';
import { instance, loadInstanceInfo } from '../stores/instance';
import { instanceConfigured } from '../lib/runtimeConfig';
import { chosenInstance } from '../lib/instanceChoice';
import { isDesktop } from '../desktop/env';
import { getDesktopInstance } from '../desktop/instanceOverride';
import { InstancePicker } from '../components/desktop/InstancePicker';
import { AuthLanguageSwitcher, useReactiveTranslate } from '../i18n';
import { translateCaughtApiError } from '../lib/formatApiError';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function parseISODate(iso: string) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]) - 1;
  const d = Number(m[3]);
  const dt = new Date(y, mo, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== mo || dt.getDate() !== d) return null;
  return dt;
}

/** Minimum age 13 (simple calendar-year check is ok for UX; backend may enforce stricter) */
function isAtLeastAge(dob: Date, years: number) {
  const t = new Date();
  const cutoff = new Date(t.getFullYear() - years, t.getMonth(), t.getDate());
  return dob <= cutoff;
}

export default function Register() {
  const [t] = useReactiveTranslate();
  const navigate = useNavigate();
  // ?redirect=<path> from the sign-in page, handed back to it so the person still lands where
  // they were going (an invite, the OAuth consent page) once the new account signs in.
  const [params] = useSearchParams<{ redirect?: string; instance?: string }>();
  const loginHref = (extra?: string) => {
    const q = [extra, redirectQuery(safeRedirectPath(params.redirect))].filter(Boolean).join('&');
    return q ? `/login?${q}` : '/login';
  };
  // 3 is "check your inbox": shown instead of the login redirect when the instance wants
  // the address verified before the first sign-in.
  const [step, setStep] = createSignal<1 | 2 | 3>(1);
  const [registeredEmail, setRegisteredEmail] = createSignal('');

  const [email, setEmail] = createSignal('');
  const [username, setUsername] = createSignal('');
  const [password, setPassword] = createSignal('');
  const [dateOfBirth, setDateOfBirth] = createSignal('');

  const [errorLines, setErrorLines] = createSignal<string[]>([]);
  const [emailErr, setEmailErr] = createSignal('');
  const [dobErr, setDobErr] = createSignal('');
  const [usernameErr, setUsernameErr] = createSignal('');
  const [passwordErr, setPasswordErr] = createSignal('');

  const [loading, setLoading] = createSignal(false);

  // Registration challenge, when this instance runs one.
  const [captchaToken, setCaptchaToken] = createSignal('');
  const [captchaBroken, setCaptchaBroken] = createSignal(false);
  let resetCaptcha: (() => void) | null = null;
  const captchaRequired = () => instance.captcha.enabled;

  // Instance invite, when registration is closed to everyone without one.
  const [invite, setInvite] = createSignal('');
  const [inviteErr, setInviteErr] = createSignal('');
  const [inviteChecked, setInviteChecked] = createSignal(false);
  const inviteRequired = () => instance.inviteOnly;

  // Say the code is wrong while it can still be fixed, rather than after a username and
  // password have been filled in and the button pressed. The server remains the only
  // authority - this is only about when the bad news arrives - so a check that fails
  // (offline, rate limited) says nothing and leaves the decision to submit.
  let inviteCheckTimer: ReturnType<typeof setTimeout> | undefined;
  function onInviteInput(value: string) {
    setInvite(value);
    setInviteErr('');
    setInviteChecked(false);
    setErrorLines([]);
    clearTimeout(inviteCheckTimer);
    const code = value.trim();
    if (!code) return;
    inviteCheckTimer = setTimeout(() => {
      void checkInstanceInvite(code)
        .then((res) => {
          // Drop a reply for a code the user has since edited away from.
          if (invite().trim() !== code) return;
          setInviteChecked(true);
          if (!res.valid) setInviteErr(t('auth.register.errors.inviteInvalid'));
        })
        .catch(() => undefined);
    }, 400);
  }
  onCleanup(() => clearTimeout(inviteCheckTimer));

  // The desktop app, and a browser build on a static host (see Login), ask which instance
  // first (InstancePicker).
  const needsInstance = !isDesktop() && !instanceConfigured();
  const [instanceReady, setInstanceReady] = createSignal(
    isDesktop() ? !!getDesktopInstance() : instanceConfigured() || !!chosenInstance(),
  );
  let instanceAsked = false;
  const askInstance = () => {
    if (instanceAsked || !instanceReady()) return;
    instanceAsked = true;
    // An SSO-only instance creates accounts through its identity provider: the sign-in
    // page's button does both.
    void loadInstanceInfo().then(() => {
      if (instance.sso.mode === 'required') navigate(loginHref(), { replace: true });
    });
  };
  onMount(askInstance);
  // A build on a static host only learns its instance when the picker answers, after the
  // page is up.
  createEffect(() => {
    instanceReady();
    askInstance();
  });

  function clearStep1Errors() {
    setEmailErr('');
    setDobErr('');
    setErrorLines([]);
  }

  function clearStep2Errors() {
    setUsernameErr('');
    setPasswordErr('');
    setErrorLines([]);
  }

  function goStep1() {
    setStep(1);
    clearStep2Errors();
    setErrorLines([]);
  }

  function handleStep1Next(e: Event) {
    e.preventDefault();
    clearStep1Errors();
    const eVal = email().trim();
    const dobIso = dateOfBirth();

    let ok = true;
    if (!eVal) {
      setEmailErr(t('auth.register.errors.emailRequired'));
      ok = false;
    } else if (!EMAIL_RE.test(eVal)) {
      setEmailErr(t('auth.register.errors.emailInvalid'));
      ok = false;
    }

    if (!dobIso) {
      setDobErr(t('auth.register.errors.dobRequired'));
      ok = false;
    } else {
      const dob = parseISODate(dobIso);
      if (!dob) {
        setDobErr(t('auth.register.errors.dobInvalid'));
        ok = false;
      } else if (!isAtLeastAge(dob, 13)) {
        setDobErr(t('auth.register.errors.dobAge'));
        ok = false;
      }
    }

    if (!ok) return;
    setStep(2);
  }

  async function handleFinalSubmit(e: Event) {
    e.preventDefault();
    clearStep2Errors();
    setErrorLines([]);

    const uVal = username().trim();
    const pVal = password();
    const eVal = email().trim();
    const dobIso = dateOfBirth();

    let ok = true;
    if (!uVal) {
      setUsernameErr(t('auth.register.errors.usernameRequired'));
      ok = false;
    }
    if (!pVal) {
      setPasswordErr(t('auth.register.errors.passwordRequired'));
      ok = false;
    } else if (pVal.length < 8) {
      setPasswordErr(t('auth.register.errors.passwordMin'));
      ok = false;
    }

    if (captchaRequired() && !captchaToken()) {
      setErrorLines([captchaBroken() ? t('auth.register.captchaUnavailable') : t('auth.register.captchaRequired')]);
      ok = false;
    }

    // Only block on a code the server has already called bad. An empty one still goes
    // through: this account may be the instance's first, which needs no invite, and only
    // the server knows whether that is so.
    if (inviteRequired() && inviteChecked() && inviteErr()) {
      ok = false;
    }

    if (!ok) return;

    setLoading(true);
    try {
      const dateOfBirthRFC3339 = `${dobIso}T00:00:00.000Z`;
      const res = await register({
        email: eVal,
        username: uVal,
        password: pVal,
        date_of_birth: dateOfBirthRFC3339,
        ...(captchaToken() ? { captcha_token: captchaToken() } : {}),
        ...(invite().trim() ? { invite: invite().trim() } : {}),
      });
      if (res.email_verification_required) {
        setRegisteredEmail(eVal);
        setStep(3);
        return;
      }
      navigate(loginHref('registered=1'), { replace: true });
    } catch (err) {
      setErrorLines(translateCaughtApiError(err, t));
      // A token is single-use: whatever went wrong, the old one can't be replayed, so
      // re-arm the widget instead of leaving a dead token in the form.
      resetCaptcha?.();
    } finally {
      setLoading(false);
    }
  }

  return (
    <div class={authPageOuter}>
      <AuthBrandMark />
      <AuthLanguageSwitcher />
      <div class={authCardShell}>
        <Card class={authCardClass}>
          <CardHeader class={authCardHeaderClass}>
            <CardTitle class="text-3xl font-bold tracking-tight text-foreground">
              {step() === 3 ? t('auth.register.verify.title') : t('auth.register.title')}
            </CardTitle>
            <CardDescription class="mt-2 text-base leading-relaxed">
              {step() === 3 ? t('auth.register.verify.body', { email: registeredEmail() }) : t('auth.register.subtitle')}
            </CardDescription>
          </CardHeader>

          <Show when={step() === 1}>
            <form onSubmit={handleStep1Next}>
              <CardContent class={authCardContentClass}>
                <Show when={isDesktop() || needsInstance}>
                  <InstancePicker
                    variant={isDesktop() ? 'desktop' : 'web'}
                    initialDomain={params.instance}
                    disabled={loading()}
                    onReady={setInstanceReady}
                  />
                </Show>
                <Input
                  type="email"
                  label={t('auth.register.emailLabel')}
                  placeholder={t('auth.register.emailPlaceholder')}
                  value={email()}
                  onInput={(e) => setEmail(e.currentTarget.value)}
                  autocomplete="email"
                  disabled={loading()}
                  required
                  error={emailErr()}
                />
                <DatePickerField
                  label={t('auth.register.dobLabel')}
                  value={dateOfBirth()}
                  onChange={setDateOfBirth}
                  disabled={loading()}
                  required
                  error={dobErr()}
                />
              </CardContent>
              <CardFooter class={authCardFooterClass}>
                <Button type="submit" class="w-full font-semibold" loading={loading()} disabled={!instanceReady()}>
                  {t('auth.register.next')}
                </Button>
                <A
                  href={loginHref()}
                  class="text-xs text-muted-foreground hover:text-foreground underline underline-offset-4 text-start rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-0"
                >
                  {t('auth.register.signInLink')}
                </A>
              </CardFooter>
            </form>
          </Show>

          <Show when={step() === 2}>
            <form onSubmit={handleFinalSubmit}>
              <CardContent class={authCardContentClass}>
                <Input
                  type="text"
                  label={t('auth.register.usernameLabel')}
                  placeholder={t('auth.register.usernamePlaceholder')}
                  value={username()}
                  onInput={(e) => {
                    setErrorLines([]);
                    setUsername(e.currentTarget.value);
                  }}
                  autocomplete="username"
                  disabled={loading()}
                  required
                  error={usernameErr()}
                />
                <Input
                  type="password"
                  label={t('auth.register.passwordLabel')}
                  placeholder={t('auth.register.passwordPlaceholder')}
                  value={password()}
                  onInput={(e) => {
                    setErrorLines([]);
                    setPassword(e.currentTarget.value);
                  }}
                  autocomplete="new-password"
                  disabled={loading()}
                  required
                  error={passwordErr()}
                />
                <Show when={inviteRequired()}>
                  <Input
                    type="text"
                    label={t('auth.register.inviteLabel')}
                    placeholder={t('auth.register.invitePlaceholder')}
                    value={invite()}
                    onInput={(e) => onInviteInput(e.currentTarget.value)}
                    autocomplete="off"
                    autocapitalize="none"
                    spellcheck={false}
                    disabled={loading()}
                    error={inviteErr()}
                  />
                </Show>
                <Show when={captchaRequired()}>
                  <CaptchaWidget
                    provider={instance.captcha.provider}
                    siteKey={instance.captcha.siteKey}
                    apiUrl={instance.captcha.apiUrl}
                    onToken={(token) => {
                      setCaptchaToken(token);
                      if (token) setErrorLines([]);
                    }}
                    onReady={(reset) => (resetCaptcha = reset)}
                    onLoadError={() => {
                      setCaptchaBroken(true);
                      setErrorLines([t('auth.register.captchaUnavailable')]);
                    }}
                  />
                </Show>
                <FormApiErrors messages={errorLines()} id="register-api-errors" />
              </CardContent>
              <CardFooter class={authCardFooterClass}>
                <Button
                  type="submit"
                  class="w-full font-semibold"
                  loading={loading()}
                  disabled={captchaRequired() && !captchaToken()}
                >
                  {t('auth.register.createAccount')}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  class="w-full"
                  disabled={loading()}
                  onClick={goStep1}
                >
                  {t('auth.register.back')}
                </Button>
                <A
                  href={loginHref()}
                  class="text-xs text-muted-foreground hover:text-foreground underline underline-offset-4 text-start rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-0"
                >
                  {t('auth.register.signInLink')}
                </A>
              </CardFooter>
            </form>
          </Show>

          <Show when={step() === 3}>
            <CardContent class={authCardContentClass}>
              <div class="flex flex-col items-center gap-3 text-center">
                <span class="flex size-14 items-center justify-center rounded-full bg-primary/15 text-primary">
                  <Icon class="fa-solid fa-envelope-open-text text-2xl" aria-hidden="true" />
                </span>
                <p class="text-xs leading-relaxed text-muted-foreground">{t('auth.register.verify.hint')}</p>
              </div>
            </CardContent>
            <CardFooter class={authCardFooterClass}>
              <A href={loginHref()} class={authPrimaryLinkClass}>
                {t('auth.register.verify.goToLogin')}
              </A>
            </CardFooter>
          </Show>
        </Card>
      </div>
    </div>
  );
}
