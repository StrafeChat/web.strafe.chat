import type { Component, JSX } from 'solid-js';
import { createMemo, For, Show } from 'solid-js';
import type { BotAbout, BotDisclosure } from '../api/developers';
import { formatDate, formatNumber, t } from '../i18n';
import { Icon } from './ui/Icon';

const day = (iso: string) => formatDate(iso, { dateStyle: 'medium' });
const DAY_MS = 86_400_000;

/** What the bot's own instance knows, in a line. */
export function botFacts(about: BotAbout): string {
  const spaces = about.spaces > 0 ? t('botAbout.spaces', { count: about.spaces, number: formatNumber(about.spaces) }) : t('botAbout.fewSpaces');
  const facts = [t('botAbout.created', { date: day(about.created_at) }), spaces];
  if (about.owner) facts.unshift(t('botAbout.owner', { name: about.owner }));
  return facts.join(' · ');
}

/** When what it asks for or says last changed, unless that was when it was made. */
export function botChanged(about: BotAbout): string {
  if (!about.changed_at || Date.parse(about.changed_at) - Date.parse(about.created_at) < DAY_MS) return '';
  return t('botAbout.changed', { date: day(about.changed_at) });
}

/** The address of a developer's privacy policy, when it is a web page. */
function policyLink(url: string | undefined): URL | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u : null;
  } catch {
    return null;
  }
}

const Line: Component<{ icon: string; strong?: boolean; children: JSX.Element }> = (props) => (
  <li class="flex items-start gap-2.5">
    <Icon class={`fa-solid ${props.icon} mt-0.5 w-4 shrink-0 text-center text-xs ${props.strong ? 'text-foreground' : 'text-muted-foreground'}`} aria-hidden="true" />
    <span class="min-w-0 break-words">{props.children}</span>
  </li>
);

const Says: Component<{ says: BotDisclosure }> = (props) => {
  const lines = createMemo(() => [
    { icon: 'fa-comment', on: props.says.reads_messages, text: props.says.reads_messages ? t('botAbout.readsMessages') : t('botAbout.readsCommands') },
    { icon: 'fa-volume-high', on: props.says.uses_voice, text: props.says.uses_voice ? t('botAbout.usesVoice') : t('botAbout.noVoice') },
    { icon: 'fa-envelope', on: props.says.sends_pms, text: props.says.sends_pms ? t('botAbout.sendsPms') : t('botAbout.noPms') },
  ]);
  return (
    <ul class="mt-1.5 space-y-1 text-sm text-foreground">
      <For each={lines()}>{(l) => <Line icon={l.icon} strong={l.on}>{l.text}</Line>}</For>
      <Line icon="fa-box-archive" strong={!!props.says.stores}>
        <Show when={props.says.stores} fallback={t('botAbout.storesUnsaid')}>
          {(stores) => (
            <>
              {t('botAbout.stores')} <bdi class="whitespace-pre-wrap text-muted-foreground">{stores()}</bdi>
            </>
          )}
        </Show>
      </Line>
      <Show when={policyLink(props.says.privacy_url)}>
        {(url) => (
          <Line icon="fa-file-lines">
            <a href={url().href} target="_blank" rel="noopener noreferrer" class="text-primary hover:underline">
              {t('botAbout.privacy')}
            </a>{' '}
            <bdi class="text-xs text-muted-foreground">{url().host}</bdi>
          </Line>
        )}
      </Show>
    </ul>
  );
};

/**
 * What is known about a bot, before adding it and in the space's settings: first what the
 * instance it lives on counted, then - kept apart, because nobody checks it - what its developer
 * says it does.
 */
export const BotAboutCard: Component<{ about?: BotAbout; class?: string }> = (props) => (
  <div class={`rounded-lg border border-border bg-muted/30 px-3 py-2.5 text-start ${props.class ?? ''}`} data-bot-about>
    <Show when={props.about} fallback={<p class="text-xs text-muted-foreground">{t('botAbout.unknown')}</p>}>
      {(about) => (
        <>
          <div class="space-y-0.5 text-xs text-muted-foreground" data-bot-facts>
            <p>{botFacts(about())}</p>
            <Show when={botChanged(about())}>{(changed) => <p>{changed()}</p>}</Show>
          </div>
          <div class="mt-2.5 border-t border-border/60 pt-2.5" data-bot-says>
            <Show when={about().says} fallback={<p class="text-sm text-foreground">{t('botAbout.saysNothing')}</p>}>
              {(says) => (
                <>
                  <p class="text-xs font-semibold text-muted-foreground">{t('botAbout.says')}</p>
                  <Says says={says()} />
                </>
              )}
            </Show>
            <p class="mt-2 text-xs text-muted-foreground">{t('botAbout.unchecked')}</p>
          </div>
        </>
      )}
    </Show>
  </div>
);
