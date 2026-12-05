import { createSignal, onMount, Show } from 'solid-js';
import { A, useNavigate } from '@solidjs/router';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { DatePickerField } from '../components/ui/DatePickerField';
import {
  authCardClass,
  authCardContentClass,
  authCardFooterClass,
  authCardHeaderClass,
  authCardShell,
  authFooterLinkClass,
  authPageOuter,
  authPrimaryLinkClass,
} from '../components/auth/authLayout';
import { AuthBrandMark } from '../components/auth/AuthBrandMark';
import { FormApiErrors } from '../components/auth/FormApiErrors';
import { AuthLanguageSwitcher, useReactiveTranslate } from '../i18n';
import { translateCaughtApiError } from '../lib/formatApiError';
import { registerSso } from '../api/sso';
import { isApiError } from '../api/ApiError';
import { applySsoSession, clearPendingRegistration, readPendingRegistration, type PendingRegistration } from '../lib/sso';
import { loadInstanceInfo } from '../stores/instance';

const USERNAME_RE = /^[A-Za-z0-9_.-]{2,32}$/;

function isoToDate(iso: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return d.getFullYear() === Number(m[1]) && d.getMonth() === Number(m[2]) - 1 && d.getDate() === Number(m[3]) ? d : null;
}

function atLeast13(dob: Date): boolean {
  const now = new Date();
  return dob <= new Date(now.getFullYear() - 13, now.getMonth(), now.getDate());
}

/**
 * /auth/sso/finish: someone's first sign-in through the instance's identity provider. The
 * provider vouched for their email; they pick a username (suggested from the provider) and
 * give a date of birth, and the account is created and signed in. Nothing is created until
 * they do - the proven identity waits in a 15-minute ticket.
 */
export default function SsoFinishPage() {
  const [t] = useReactiveTranslate();
  const navigate = useNavigate();
  const [pending, setPending] = createSignal<PendingRegistration | null>(null);
  const [username, setUsername] = createSignal('');
  const [dob, setDob] = createSignal('');
  const [usernameErr, setUsernameErr] = createSignal('');
  const [dobErr, setDobErr] = createSignal('');
  const [errorLines, setErrorLines] = createSignal<string[]>([]);
  const [busy, setBusy] = createSignal(false);

  onMount(() => {
    void loadInstanceInfo();
    const p = readPendingRegistration();
    setPending(p);
    if (p) setUsername(p.suggestedUsername);
  });

  async function submit(e: Event) {
    e.preventDefault();
    const p = pending();
    if (!p) return;
    setUsernameErr('');
    setDobErr('');
    setErrorLines([]);
    const name = username().trim();
    let ok = true;
    if (!USERNAME_RE.test(name)) {
      setUsernameErr(t('sso.finish.usernameInvalid'));
      ok = false;
    }
    const d = isoToDate(dob());
    if (!d) {
      setDobErr(t('auth.register.errors.dobRequired'));
      ok = false;
    } else if (!atLeast13(d)) {
      setDobErr(t('auth.register.errors.dobAge'));
      ok = false;
    }
    if (!ok) return;
    setBusy(true);
    try {
      const res = await registerSso({ registration_ticket: p.ticket, username: name, date_of_birth: `${dob()}T00:00:00.000Z` });
      clearPendingRegistration();
      applySsoSession(res);
      navigate(p.redirect, { replace: true });
    } catch (err) {
      if (isApiError(err) && err.code === 'username_taken') setUsernameErr(t('errors.api.usernameTaken'));
      else if (isApiError(err) && err.code === 'sso_ticket_invalid') {
        clearPendingRegistration();
        setPending(null);
      } else setErrorLines(translateCaughtApiError(err, t));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div class={authPageOuter}>
      <AuthBrandMark />
      <AuthLanguageSwitcher />
      <div class={authCardShell}>
        <Card class={authCardClass}>
          <Show
            when={pending()}
            fallback={
              <>
                <CardHeader class={authCardHeaderClass}>
                  <CardTitle class="text-3xl font-bold tracking-tight text-foreground">{t('sso.finish.expiredTitle')}</CardTitle>
                  <CardDescription class="mt-2 text-base leading-relaxed">{t('sso.finish.expiredBody')}</CardDescription>
                </CardHeader>
                <CardFooter class={authCardFooterClass}>
                  <A href="/login" class={authPrimaryLinkClass}>
                    {t('sso.callback.backToLogin')}
                  </A>
                </CardFooter>
              </>
            }
          >
            {(p) => (
              <form onSubmit={submit}>
                <CardHeader class={authCardHeaderClass}>
                  <CardTitle class="text-3xl font-bold tracking-tight text-foreground">{t('sso.finish.title')}</CardTitle>
                  <CardDescription class="mt-2 text-base leading-relaxed">
                    {t('sso.finish.subtitle', { email: p().email })}
                  </CardDescription>
                </CardHeader>
                <CardContent class={authCardContentClass}>
                  <Input
                    type="text"
                    label={t('auth.register.usernameLabel')}
                    placeholder={t('auth.register.usernamePlaceholder')}
                    value={username()}
                    onInput={(e) => {
                      setUsernameErr('');
                      setUsername(e.currentTarget.value);
                    }}
                    autocomplete="username"
                    disabled={busy()}
                    error={usernameErr()}
                    autofocus
                  />
                  <DatePickerField
                    label={t('auth.register.dobLabel')}
                    value={dob()}
                    onChange={(v) => {
                      setDobErr('');
                      setDob(v);
                    }}
                    disabled={busy()}
                    required
                    error={dobErr()}
                  />
                  <FormApiErrors messages={errorLines()} id="sso-finish-errors" />
                </CardContent>
                <CardFooter class={authCardFooterClass}>
                  <Button type="submit" class="w-full font-semibold" loading={busy()}>
                    {t('sso.finish.submit')}
                  </Button>
                  <A
                    href="/login"
                    class={authFooterLinkClass}
                    onClick={() => {
                      clearPendingRegistration();
                    }}
                  >
                    {t('sso.finish.cancel')}
                  </A>
                </CardFooter>
              </form>
            )}
          </Show>
        </Card>
      </div>
    </div>
  );
}
