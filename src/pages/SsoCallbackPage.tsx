import { createSignal, onMount, Show } from 'solid-js';
import { A, useNavigate } from '@solidjs/router';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '../components/ui/Card';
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
import { AuthLanguageSwitcher, useReactiveTranslate } from '../i18n';
import { translateCaughtApiError } from '../lib/formatApiError';
import { parseSsoState } from '../api/sso';
import { finishSsoLogin, SSO_CHANNEL, takePendingBrowserLogin } from '../lib/sso';

/**
 * /auth/sso/callback: where the identity provider sends every sign-in back, whichever app
 * started it (the one redirect URI the operator registers). The state says where it goes on:
 *
 * - a browser sign-in finishes here, with the binding this tab kept;
 * - a browser link or re-authentication was a popup: hand the code to the page that opened it
 *   (BroadcastChannel) and close;
 * - the mobile app gets `strafe://auth/sso?...`, which its in-app browser session is waiting
 *   for; the desktop app gets its loopback listener, http://127.0.0.1:<port>/sso?...
 *
 * Forwarding only moves the code to the app the state names; the server finishes a sign-in
 * only with the client binding that app kept, so a code sent elsewhere is useless.
 */
export default function SsoCallbackPage() {
  const [t] = useReactiveTranslate();
  const navigate = useNavigate();
  const [phase, setPhase] = createSignal<'working' | 'app' | 'popup' | 'failed'>('working');
  const [appLink, setAppLink] = createSignal('');
  const [errorLines, setErrorLines] = createSignal<string[]>([]);

  onMount(() => {
    // Read straight from the address bar: the provider's parameters, not the router's.
    const q = new URLSearchParams(window.location.search);
    const code = q.get('code') ?? '';
    const state = q.get('state') ?? '';
    const error = q.get('error') ?? '';
    // Out of the address bar and history: a code is single use, but nothing gains from
    // leaving it lying around.
    window.history.replaceState(null, '', '/auth/sso/callback');

    const parsed = parseSsoState(state);
    if (!parsed) {
      setErrorLines([t('sso.errors.state')]);
      setPhase('failed');
      return;
    }
    const forward = new URLSearchParams();
    if (code) forward.set('code', code);
    forward.set('state', state);
    if (error) forward.set('error', error);

    if (parsed.client === 'mobile' || parsed.client === 'desktop') {
      const target =
        parsed.client === 'mobile'
          ? `strafe://auth/sso?${forward.toString()}`
          : `http://127.0.0.1:${parsed.port}/sso?${forward.toString()}`;
      setAppLink(target);
      setPhase('app');
      window.location.replace(target);
      return;
    }

    if (parsed.intent !== 'login') {
      // A popup the signed-in page opened to link or re-authenticate.
      try {
        const ch = new BroadcastChannel(SSO_CHANNEL);
        ch.postMessage({ type: 'strafe-sso', code, state, error });
        ch.close();
      } catch {
        /* no BroadcastChannel: nothing to hand back to */
      }
      setPhase('popup');
      window.setTimeout(() => window.close(), 300);
      return;
    }

    if (error) {
      setErrorLines([error === 'access_denied' ? t('sso.errors.declined') : t('sso.errors.providerSaid', { error })]);
      setPhase('failed');
      return;
    }
    const pending = takePendingBrowserLogin(state);
    if (!pending || !code) {
      setErrorLines([t('sso.errors.state')]);
      setPhase('failed');
      return;
    }
    void finishSsoLogin({ code, state, client_binding: pending.binding }, pending.redirect, navigate).catch((err) => {
      setErrorLines(translateCaughtApiError(err, t));
      setPhase('failed');
    });
  });

  const title = () =>
    phase() === 'failed' ? t('sso.callback.failedTitle') : phase() === 'working' ? t('sso.callback.working') : t('sso.callback.returnTitle');

  return (
    <div class={authPageOuter}>
      <AuthBrandMark />
      <AuthLanguageSwitcher />
      <div class={authCardShell}>
        <Card class={authCardClass}>
          <CardHeader class={authCardHeaderClass}>
            <CardTitle class="text-3xl font-bold tracking-tight text-foreground">{title()}</CardTitle>
            <Show when={phase() === 'app'}>
              <CardDescription class="mt-2 text-base leading-relaxed">{t('sso.callback.returnBody')}</CardDescription>
            </Show>
            <Show when={phase() === 'popup'}>
              <CardDescription class="mt-2 text-base leading-relaxed">{t('sso.callback.popupBody')}</CardDescription>
            </Show>
          </CardHeader>
          <CardContent class={authCardContentClass}>
            <Show when={phase() === 'working'}>
              <div class="flex justify-center py-2" role="status" aria-live="polite">
                <span class="size-8 animate-spin rounded-full border-2 border-primary border-t-transparent" />
              </div>
            </Show>
            <FormApiErrors messages={errorLines()} id="sso-callback-errors" />
          </CardContent>
          <Show when={phase() === 'app'}>
            <CardFooter class={authCardFooterClass}>
              <a href={appLink()} class={authPrimaryLinkClass}>
                {t('sso.callback.openApp')}
              </a>
            </CardFooter>
          </Show>
          <Show when={phase() === 'failed'}>
            <CardFooter class={authCardFooterClass}>
              <A href="/login" class={authPrimaryLinkClass}>
                {t('sso.callback.backToLogin')}
              </A>
            </CardFooter>
          </Show>
        </Card>
      </div>
    </div>
  );
}
