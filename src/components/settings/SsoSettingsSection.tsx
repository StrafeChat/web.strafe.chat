import { Icon } from '../ui/Icon';
import type { Component } from 'solid-js';
import { createSignal, onCleanup, onMount, Show } from 'solid-js';
import { Button } from '../ui/Button';
import { t } from '../../i18n';
import { instance } from '../../stores/instance';
import { loadSsoStatus, ssoState } from '../../stores/sso';
import { unlinkSso } from '../../api/sso';
import { ssoClientErrorKey, ssoLinkAccount, SsoCancelled } from '../../lib/sso';
import { confirmDialog } from '../../stores/confirmDialog';
import { translateCaughtApiError } from '../../lib/formatApiError';
import { settingsRowIcon, settingsRowShell, settingsSectionTitle } from './settingsChrome';

/**
 * Settings -> Security: whether this account signs in through the instance's identity
 * provider. Connect links it (a round trip to the provider); disconnect is offered only while
 * the account has a password to fall back on and the instance does not require SSO.
 */
export const SsoSettingsSection: Component = () => {
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal('');
  const abort = new AbortController();
  onMount(() => void loadSsoStatus(true));
  onCleanup(() => abort.abort());

  const label = () => instance.sso.buttonLabel || t('sso.defaultButton');

  async function connect() {
    setError('');
    setBusy(true);
    try {
      await ssoLinkAccount(abort.signal);
      await loadSsoStatus(true);
    } catch (err) {
      if (err instanceof SsoCancelled) return;
      const own = ssoClientErrorKey(err);
      setError(own ? t(own.key, own.vars) : translateCaughtApiError(err, t).join(' '));
    } finally {
      setBusy(false);
    }
  }

  async function disconnect() {
    const ok = await confirmDialog({
      title: t('sso.settings.disconnectTitle'),
      body: t('sso.settings.disconnectBody'),
      confirmLabel: t('sso.settings.disconnect'),
      tone: 'danger',
    });
    if (!ok) return;
    setError('');
    setBusy(true);
    try {
      await unlinkSso();
      await loadSsoStatus(true);
    } catch (err) {
      setError(translateCaughtApiError(err, t).join(' '));
    } finally {
      setBusy(false);
    }
  }

  const hint = () => {
    if (!ssoState.linked) return t('sso.settings.notLinkedHint');
    if (!ssoState.hasPassword) return t('sso.settings.onlyWayHint');
    if (instance.sso.mode === 'required') return t('sso.settings.requiredHint');
    return t('sso.settings.linkedHint');
  };

  return (
    <Show when={instance.sso.mode !== 'off' && ssoState.loaded}>
      <section class="space-y-2" data-sso-section>
        <h3 class={settingsSectionTitle}>{t('sso.settings.sectionTitle')}</h3>
        <div class={`${settingsRowShell} flex-wrap`}>
          <div class={settingsRowIcon}>
            <Icon class="fa-solid fa-right-to-bracket" aria-hidden="true" />
          </div>
          <div class="min-w-0 flex-1">
            <p class="text-sm font-medium text-foreground">{label()}</p>
            <p class="text-xs text-muted-foreground">{hint()}</p>
          </div>
          <Show
            when={ssoState.linked}
            fallback={
              <Button size="sm" loading={busy()} onClick={() => void connect()}>
                {t('sso.settings.connect')}
              </Button>
            }
          >
            <Show when={ssoState.hasPassword && instance.sso.mode !== 'required'}>
              <Button size="sm" variant="destructive" loading={busy()} onClick={() => void disconnect()}>
                {t('sso.settings.disconnect')}
              </Button>
            </Show>
          </Show>
        </div>
        <Show when={error()}>
          <p class="px-0.5 text-xs text-destructive">{error()}</p>
        </Show>
      </section>
    </Show>
  );
};
