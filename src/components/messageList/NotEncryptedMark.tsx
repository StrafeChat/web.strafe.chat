import type { Component } from 'solid-js';
import { t } from '../../i18n';
import { Icon } from '../ui/Icon';

/** Beside the name on what a bot says in an end-to-end encrypted room, the only thing there that is not. */
export const NotEncryptedMark: Component<{ bot: string }> = (props) => (
  <span
    data-not-encrypted
    class="inline-flex shrink-0 items-center gap-1 self-center text-[11px] text-muted-foreground"
    title={t('commands.notEncryptedHint', { bot: props.bot })}
  >
    <Icon class="fa-solid fa-lock-open text-[9px]" aria-hidden="true" />
    {t('commands.notEncrypted')}
  </span>
);
