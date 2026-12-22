import type { Component } from 'solid-js';
import { createMemo, Show } from 'solid-js';
import { globalPttLimit, globalShortcutsProblem, globalShortcutsSupport } from '../../stores/globalShortcuts';
import { setGlobalShortcuts, settings } from '../../stores/settings';
import { effectiveInputMode } from '../../stores/voice';
import { Icon } from '../ui/Icon';
import { Toggle } from '../ui/Toggle';
import { settingsRowIcon, settingsRowShell } from './settingsChrome';
import { t } from '../../i18n';

const HINTS = {
  passive: 'settings.keybinds.globalHint',
  grab: 'settings.keybinds.globalHintGrab',
  portal: 'settings.keybinds.globalHintPortal',
} as const;

/** The switch for voice shortcuts outside Strafe. Renders nothing where the app cannot do it
 * (a browser, a desktop without global shortcuts). */
export const GlobalShortcutsRow: Component = () => {
  const warning = createMemo(() => {
    const problem = globalShortcutsProblem();
    if (problem === 'denied') return t('settings.keybinds.globalDenied');
    if (!settings.globalShortcuts) return '';
    if (problem === 'failed') return t('settings.keybinds.globalFailed');
    const limit = effectiveInputMode() === 'ptt' ? globalPttLimit() : null;
    if (limit === 'key') return t('settings.keybinds.globalPttKey');
    if (limit === 'release') return t('settings.keybinds.globalPttUnsupported');
    return '';
  });

  return (
    <Show when={globalShortcutsSupport()}>
      {(support) => (
        <div class={settingsRowShell}>
          <div class={settingsRowIcon}>
            <Icon class="fa-solid fa-globe text-sm" aria-hidden="true" />
          </div>
          <div class="min-w-0 flex-1">
            <p class="text-[15px] font-semibold text-foreground">{t('settings.keybinds.global')}</p>
            <p class="mt-0.5 text-xs leading-snug text-muted-foreground">{t(HINTS[support().mode])}</p>
            <Show when={warning()}>
              <p class="mt-1 text-xs leading-snug text-warning" role="status">
                {warning()}
              </p>
            </Show>
          </div>
          <div class="shrink-0">
            <Toggle label={t('settings.keybinds.global')} checked={settings.globalShortcuts} onChange={setGlobalShortcuts} />
          </div>
        </div>
      )}
    </Show>
  );
};
