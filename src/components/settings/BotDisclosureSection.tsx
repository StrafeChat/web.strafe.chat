import type { Component } from 'solid-js';
import { createEffect, createSignal, For, on, Show } from 'solid-js';
import { createStore } from 'solid-js/store';
import { updateApplication, type Application, type BotDisclosure } from '../../api/developers';
import { t } from '../../i18n';
import { Button } from '../ui/Button';
import { Checkbox } from '../ui/Checkbox';
import { Input } from '../ui/Input';
import { Textarea } from '../ui/Textarea';
import { settingsGroupFrame, settingsSectionTitle } from './settingsChrome';

const FLAGS = ['reads_messages', 'uses_voice', 'sends_pms', 'show_owner'] as const;

const formOf = (d: BotDisclosure | undefined) => ({
  reads_messages: !!d?.reads_messages,
  uses_voice: !!d?.uses_voice,
  sends_pms: !!d?.sends_pms,
  show_owner: !!d?.show_owner,
  stores: d?.stores ?? '',
  privacy_url: d?.privacy_url ?? '',
});

/** What a bot's developer says it does (components/BotAbout.tsx shows it). */
export const BotDisclosureSection: Component<{ app: Application; onSaved: (app: Application) => void }> = (props) => {
  const [form, setForm] = createStore(formOf(undefined));
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal('');
  createEffect(
    on(
      () => props.app.id,
      () => {
        setForm(formOf(props.app.disclosure));
        setError('');
      }
    )
  );
  // Never said at all: saying "none of this" is worth saving too.
  const dirty = () => !props.app.disclosure || JSON.stringify(form) !== JSON.stringify(formOf(props.app.disclosure));

  async function save() {
    const url = form.privacy_url.trim();
    if (url && !/^https?:\/\/\S+$/i.test(url)) {
      setError(t('settings.developers.about.badUrl'));
      return;
    }
    setBusy(true);
    setError('');
    try {
      const app = await updateApplication(props.app.id, { disclosure: { ...form, stores: form.stores.trim(), privacy_url: url } });
      props.onSaved(app);
      setForm(formOf(app.disclosure));
    } catch {
      setError(t('settings.developers.saveFailed'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div class={settingsSectionTitle}>{t('settings.developers.about.title')}</div>
      <div class={`${settingsGroupFrame} space-y-4`} data-bot-disclosure>
        <p class="text-xs text-muted-foreground">{t('settings.developers.about.hint')}</p>
        <div class="space-y-3">
          <For each={FLAGS}>
            {(key) => (
              <Checkbox
                checked={form[key]}
                onChange={(on) => setForm(key, on)}
                disabled={busy()}
                label={t(`settings.developers.about.${key}`)}
                description={t(`settings.developers.about.${key}_hint`)}
              />
            )}
          </For>
        </div>
        <Textarea
          label={t('settings.developers.about.stores')}
          placeholder={t('settings.developers.about.storesPlaceholder')}
          value={form.stores}
          onInput={(e) => setForm('stores', e.currentTarget.value)}
          maxlength={500}
          rows={2}
          disabled={busy()}
        />
        <Input
          type="url"
          label={t('settings.developers.about.privacyUrl')}
          placeholder="https://"
          value={form.privacy_url}
          onInput={(e) => setForm('privacy_url', e.currentTarget.value)}
          maxlength={300}
          disabled={busy()}
        />
        <Show when={error()}>
          <p class="text-sm text-destructive" role="alert">{error()}</p>
        </Show>
        <Button size="sm" onClick={() => void save()} loading={busy()} disabled={!dirty()}>
          {t('common.saveChanges')}
        </Button>
      </div>
    </>
  );
};
