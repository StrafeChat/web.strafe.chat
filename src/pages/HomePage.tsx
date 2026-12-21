import { Icon } from '../components/ui/Icon';
import type { Component } from 'solid-js';
import { For, Show, createSignal } from 'solid-js';
import { useNavigate } from '@solidjs/router';
import { instance } from '../stores/instance';
import { publicWebOrigin } from '../lib/runtimeConfig';
import { requestOpenExternalLink } from '../stores/externalLink';
import { auth } from '../stores/auth';
import { appPageHeader, appPageTitle } from '../theme/appChrome';
import { authGlassSurface } from '../components/auth/authLayout';
import { Button } from '../components/ui/Button';
import { CreateGroupModal } from '../components/CreateGroupModal';
import { CreateSpaceModal } from '../components/CreateSpaceModal';
import { MobileRailsOpenButton } from '../components/layout/MobileRailsOpenButton';
import { formatDate, t } from '../i18n';

function greetingKey(): string {
  const hour = new Date().getHours();
  if (hour >= 5 && hour < 12) return 'home.greetingMorning';
  if (hour >= 12 && hour < 17) return 'home.greetingAfternoon';
  if (hour >= 17 && hour < 21) return 'home.greetingEvening';
  return 'home.greetingNight';
}

const HomePage: Component = () => {
  const navigate = useNavigate();
  const name = () => auth.user?.display_name || auth.user?.username || t('home.there');
  const [createGroupOpen, setCreateGroupOpen] = createSignal(false);
  const [createSpaceOpen, setCreateSpaceOpen] = createSignal(false);

  function openCommunity() {
    const url = new URL(instance.communityInviteUrl);
    if (url.origin === publicWebOrigin()) navigate(`${url.pathname}${url.search}${url.hash}`);
    else requestOpenExternalLink(url.href);
  }

  const updates = ['unreads', 'voice', 'profiles'] as const;

  return (
    <div class="flex min-h-0 flex-1 flex-col">
      <div class={`${appPageHeader} gap-2`}>
        <MobileRailsOpenButton />
        <Icon class="fa-solid fa-house shrink-0 text-muted-foreground" aria-hidden="true" />
        <h1 class={appPageTitle}>{t('nav.home')}</h1>
      </div>
      <div class="min-h-0 flex-1 overflow-y-auto p-4 sm:p-8">
        <div class="mx-auto w-full max-w-4xl space-y-5">
          <div class={`p-6 text-center sm:p-8 ${authGlassSurface}`}>
            <div class="mx-auto mb-5 flex size-14 items-center justify-center rounded-2xl bg-primary/15 text-primary ring-1 ring-inset ring-primary/20">
              <Icon class="fa-solid fa-shield-halved text-2xl" aria-hidden="true" />
            </div>
            <h2 class="mb-2 text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
              {t('home.greeting', { greeting: t(greetingKey()), name: name() })}
            </h2>
            <p class="mb-8 text-base leading-relaxed text-muted-foreground">{t('home.welcome')}</p>
            <div class="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:justify-center">
              <Button class="whitespace-nowrap px-5 font-semibold" onClick={() => navigate('/friends')}>
                <Icon class="fa-solid fa-user-plus text-xs" aria-hidden="true" />
                {t('home.addFriends')}
              </Button>
              <Button variant="outline" class="whitespace-nowrap px-5" onClick={() => setCreateGroupOpen(true)}>
                <Icon class="fa-solid fa-comments text-xs" aria-hidden="true" />
                {t('home.startGroup')}
              </Button>
              <Button variant="outline" class="whitespace-nowrap px-5" onClick={() => setCreateSpaceOpen(true)}>
                <Icon class="fa-solid fa-plus text-xs" aria-hidden="true" />
                {t('home.createSpace')}
              </Button>
            </div>
          </div>
          <Show when={instance.communityInviteUrl}>
            <section class="flex flex-col gap-4 rounded-xl border border-primary/25 bg-primary/10 p-5 sm:flex-row sm:items-center">
              <div class="flex min-w-0 flex-1 items-start gap-3">
                <span class="flex size-11 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary"><Icon class="fa-solid fa-comments text-xl" aria-hidden="true" /></span>
                <div>
                  <h2 class="font-semibold text-foreground">{t('home.communityTitle')}</h2>
                  <p class="mt-1 text-sm text-muted-foreground">{t('home.communityBody')}</p>
                </div>
              </div>
              <Button class="shrink-0" onClick={openCommunity} data-join-community>{t('home.joinCommunity')}</Button>
            </section>
          </Show>
          <section class="rounded-xl border border-border bg-card p-5 sm:p-6" aria-labelledby="home-changelog-title">
            <div class="mb-5 flex flex-wrap items-baseline justify-between gap-2">
              <h2 id="home-changelog-title" class="text-lg font-semibold text-foreground">{t('home.changelogTitle')}</h2>
              <time dateTime="2026-12-20" class="text-xs text-muted-foreground">{formatDate(new Date('2026-12-20T12:00:00'), { dateStyle: 'medium' })}</time>
            </div>
            <div class="divide-y divide-border/60">
              <For each={updates}>{(update) => <article class="py-4 first:pt-0 last:pb-0">
                <h3 class="text-sm font-semibold text-foreground">{t(`home.updates.${update}Title`)}</h3>
                <p class="mt-1.5 text-sm leading-relaxed text-muted-foreground">{t(`home.updates.${update}Body`)}</p>
              </article>}</For>
            </div>
          </section>
        </div>
      </div>
      <CreateGroupModal open={createGroupOpen()} onClose={() => setCreateGroupOpen(false)} />
      <CreateSpaceModal open={createSpaceOpen()} onClose={() => setCreateSpaceOpen(false)} />
    </div>
  );
};

export default HomePage;
