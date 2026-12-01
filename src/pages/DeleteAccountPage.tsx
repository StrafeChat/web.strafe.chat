import { createSignal, Show } from 'solid-js';
import { A, useNavigate } from '@solidjs/router';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { auth } from '../stores/auth';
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
import { AuthLanguageSwitcher, useReactiveTranslate } from '../i18n';
import { DeleteOwnAccountDialog } from '../components/settings/DeleteOwnAccountDialog';

/** Where this page lives, on every instance (and the link app stores ask for). */
export const DELETE_ACCOUNT_PATH = '/delete-account';

/**
 * /delete-account: how to delete your account, and the way to do it, without the app. App
 * stores ask for a page like this one (Google Play's account-deletion requirement), and it
 * is on every instance, since an account lives on the instance it was made on. A signed-out
 * visitor signs in and comes back here (Login honours ?redirect=); a signed-in one gets the
 * same dialog as Settings → Security → Delete account.
 */
export default function DeleteAccountPage() {
  const [t] = useReactiveTranslate();
  const navigate = useNavigate();
  const [open, setOpen] = createSignal(false);
  const signedIn = () => !!auth.token;
  const instance = () => window.location.host;

  return (
    <div class={authPageOuter}>
      <AuthBrandMark />
      <AuthLanguageSwitcher />
      <div class={authCardShell}>
        <Card class={authCardClass}>
          <CardHeader class={authCardHeaderClass}>
            <CardTitle class="text-3xl font-bold tracking-tight text-foreground">{t('deleteAccountPage.title')}</CardTitle>
            <CardDescription class="mt-2 text-base leading-relaxed">{t('deleteAccountPage.body', { instance: instance() })}</CardDescription>
          </CardHeader>
          <CardContent class={`${authCardContentClass} space-y-3 text-sm text-muted-foreground`}>
            <ul class="list-disc space-y-1 ps-5">
              <li>{t('deleteAccountPage.removed')}</li>
              <li>{t('deleteAccountPage.kept')}</li>
              <li>{t('deleteAccountPage.inApp')}</li>
            </ul>
            <p>{t('deleteAccountPage.otherInstance', { path: DELETE_ACCOUNT_PATH })}</p>
          </CardContent>
          <CardFooter class={`${authCardFooterClass} flex-col gap-3`}>
            <Show
              when={signedIn()}
              fallback={
                <Button
                  type="button"
                  class="w-full font-semibold"
                  onClick={() => navigate(`/login?redirect=${encodeURIComponent(DELETE_ACCOUNT_PATH)}`)}
                >
                  {t('deleteAccountPage.signIn')}
                </Button>
              }
            >
              <Button type="button" variant="destructive" class="w-full font-semibold" onClick={() => setOpen(true)}>
                {t('deleteAccountPage.start')}
              </Button>
            </Show>
            <A href="/" class={authPrimaryLinkClass}>
              {t('deleteAccountPage.keep')}
            </A>
          </CardFooter>
        </Card>
      </div>
      <Show when={open()}>
        <DeleteOwnAccountDialog onClose={() => setOpen(false)} />
      </Show>
    </div>
  );
}
