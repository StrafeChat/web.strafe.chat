import type { Component } from 'solid-js';
import { Icon } from './ui/Icon';
import { t } from '../i18n';

/** Said before a bot of another instance is added: that instance gets its own copy of what the
 * bot can see, so whoever runs it is being trusted with it too. */
export const BotHomeNotice: Component<{ domain: string; class?: string }> = (props) => (
  <div class={`flex gap-2.5 rounded-lg border border-border bg-muted/30 px-3 py-2.5 text-start ${props.class ?? ''}`} data-bot-home-notice>
    <Icon class="fa-solid fa-globe mt-0.5 text-sm text-primary" aria-hidden="true" />
    <div class="min-w-0">
      <p class="break-words text-sm font-medium text-foreground">{t('oauth.botHome', { domain: props.domain })}</p>
      <p class="mt-0.5 text-xs text-muted-foreground">{t('oauth.botHomeHint')}</p>
    </div>
  </div>
);
