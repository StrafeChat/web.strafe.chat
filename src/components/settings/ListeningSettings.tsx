import { Icon } from '../ui/Icon';
import type { Component } from 'solid-js';
import { createSignal, onCleanup, onMount, Show } from 'solid-js';
import { Toggle } from '../ui/Toggle';
import { settingsRowIcon, settingsRowShell, settingsSectionTitle } from './settingsChrome';
import { musicGetState, musicSetShare, onListeningChanged, type MusicState } from '../../desktop/native';
import { activeDesktopAccountId } from '../../desktop/accounts';
import { instance } from '../../stores/instance';
import { selfStatus } from '../../stores/presence';
import { t } from '../../i18n';

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/**
 * User settings -> Activity -> Listening (desktop app only, and only a shell that can tell what
 * is playing): whether to share the song playing now, and what that is. The switch lives in the
 * shell, per desktop account, off until turned on; while it is off the shell does not look.
 */
export const ListeningSettings: Component = () => {
  const [state, setState] = createSignal<MusicState | null>(null);
  const [error, setError] = createSignal('');
  const [busy, setBusy] = createSignal(false);

  async function refresh() {
    try {
      setState(await musicGetState());
      setError('');
    } catch (e) {
      setError(t('settings.activity.loadFailed', { error: errorText(e) }));
    }
  }

  onMount(() => {
    void refresh();
    let unlisten: (() => void) | undefined;
    let disposed = false;
    void onListeningChanged(() => void refresh())
      .then((off) => {
        if (disposed) off();
        else unlisten = off;
      })
      .catch(() => undefined);
    onCleanup(() => {
      disposed = true;
      unlisten?.();
    });
  });

  async function setShare(on: boolean) {
    const account = activeDesktopAccountId();
    if (!account) return;
    setBusy(true);
    setError('');
    try {
      await musicSetShare(on, account);
    } catch (e) {
      setError(t('settings.activity.actionFailed', { error: errorText(e) }));
    } finally {
      setBusy(false);
      await refresh();
    }
  }

  const track = () => (state()?.share ? state()?.current : null);

  return (
    <section class="space-y-3">
      <h3 class={settingsSectionTitle}>{t('settings.activity.listeningTitle')}</h3>
      <div class={settingsRowShell}>
        <div class={settingsRowIcon}>
          <Icon class="fa-solid fa-music text-sm" aria-hidden="true" />
        </div>
        <div class="min-w-0 flex-1">
          <p class="text-[15px] font-semibold text-foreground">{t('settings.activity.listeningShare')}</p>
          <div class="mt-0.5 text-xs leading-snug text-muted-foreground">{t('settings.activity.listeningHint')}</div>
        </div>
        <Toggle
          checked={state()?.share === true}
          disabled={!state() || busy() || !activeDesktopAccountId()}
          label={t('settings.activity.listeningShare')}
          onChange={(on) => void setShare(on)}
        />
      </div>
      <p class="px-0.5 text-xs leading-relaxed text-muted-foreground">{t('settings.activity.listeningPlayers')}</p>
      <Show when={state()?.share && !instance.listeningEnabled}>
        <p class="px-0.5 text-xs leading-relaxed text-warning" role="status">
          {t('settings.activity.listeningUnsupported')}
        </p>
      </Show>
      <Show when={state()?.share && instance.listeningEnabled && selfStatus() === 'invisible'}>
        <p class="px-0.5 text-xs leading-relaxed text-muted-foreground" role="status">
          {t('settings.activity.listeningInvisible')}
        </p>
      </Show>
      <Show when={state()?.share}>
        <div class={settingsRowShell}>
          <div class={settingsRowIcon}>
            <Icon class={`fa-solid ${track() ? 'fa-music' : 'fa-volume-xmark'} text-sm`} aria-hidden="true" />
          </div>
          <div class="min-w-0 flex-1">
            <Show when={track()} fallback={<p class="text-[15px] font-semibold text-foreground">{t('settings.activity.listeningNone')}</p>}>
              {(tr) => (
                <>
                  <p class="truncate text-[15px] font-semibold text-foreground">
                    <bdi>{tr().title}</bdi>
                  </p>
                  <p class="mt-0.5 truncate text-xs text-muted-foreground" dir="auto">
                    {[tr().artist, tr().player].filter(Boolean).join(' · ')}
                  </p>
                </>
              )}
            </Show>
          </div>
        </div>
      </Show>
      <Show when={error()}>
        <p class="px-0.5 text-sm text-destructive" role="alert">
          {error()}
        </p>
      </Show>
    </section>
  );
};
