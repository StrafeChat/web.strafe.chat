import type { Component } from 'solid-js';
import { createSignal, For, Show } from 'solid-js';
import { createStore } from 'solid-js/store';
import type { MessageComponent } from '../api/messages';
import { t } from '../i18n';
import { closeForm, commandErrorText, openForm, sendForm, type OpenForm } from '../stores/botCommands';
import { confirmDialog } from '../stores/confirmDialog';
import { isRemoteUser } from '../stores/instance';
import { encryptedSpaceRoom } from '../stores/spaces';
import { appDialogActions, zLayer } from '../theme/appChrome';
import { Button } from './ui/Button';
import { FieldError, Input } from './ui/Input';
import { ResponsiveDialog } from './ui/ResponsiveDialog';
import { Textarea } from './ui/Textarea';

/** The form a bot asks someone to fill in. Opened through stores/botCommands. */
export const BotFormDialog: Component = () => (
  <Show when={openForm()} keyed>
    {(open) => <FormBody open={open} />}
  </Show>
);

const FormBody: Component<{ open: OpenForm }> = (props) => {
  const inputs = props.open.form.components.flatMap((row) => row.components ?? []);
  const [text, setText] = createStore<Record<string, string>>(Object.fromEntries(inputs.map((c) => [c.custom_id!, c.value ?? ''])));
  const [checked, setChecked] = createSignal(false);
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal('');
  const bot = () => props.open.bot.display_name || props.open.bot.username;

  function wrong(c: MessageComponent): string | undefined {
    const value = text[c.custom_id!] ?? '';
    if (!value.trim() && c.required !== false) return t('commands.form.required');
    const n = [...value].length;
    if (n && c.min_length && n < c.min_length) return t('commands.form.minLength', { count: c.min_length });
    if (c.max_length && n > c.max_length) return t('commands.form.maxLength', { count: c.max_length });
  }
  const tooLong = (c: MessageComponent) => !!c.max_length && [...(text[c.custom_id!] ?? '')].length > c.max_length;

  async function close() {
    if (busy()) return;
    const written = inputs.some((c) => (text[c.custom_id!] ?? '') !== (c.value ?? ''));
    if (written && !(await confirmDialog({ title: t('commands.form.discard'), confirmLabel: t('common.discard'), tone: 'danger' }))) return;
    closeForm();
  }

  async function submit(e: Event) {
    e.preventDefault();
    if (busy()) return;
    setChecked(true);
    const bad = inputs.find(wrong);
    if (bad) {
      (e.currentTarget as HTMLElement).querySelector<HTMLElement>(`[name="${CSS.escape(bad.custom_id!)}"]`)?.focus();
      return;
    }
    setBusy(true);
    setError('');
    try {
      await sendForm(props.open, { ...text });
      closeForm();
    } catch (err) {
      setError(commandErrorText(err));
      setBusy(false);
    }
  }

  return (
    <ResponsiveDialog
      zClass={zLayer.modalStacked}
      onClose={() => void close()}
      dismissible={!busy()}
      title={<bdi>{props.open.form.title}</bdi>}
      description={
        <>
          {t('commands.form.goesTo', { bot: bot() })}
          <Show when={isRemoteUser(props.open.bot)}> {t('commands.runsOn', { domain: props.open.bot.home_domain! })}.</Show>
          <Show when={encryptedSpaceRoom(props.open.roomId)}> {t('commands.form.notEncrypted', { bot: bot() })}</Show>
        </>
      }
      icon="fa-solid fa-robot"
    >
      <form onSubmit={submit} class="space-y-4" novalidate data-bot-form={props.open.form.custom_id}>
        <For each={inputs}>
          {(c, i) => {
            const field = {
              get label() {
                return c.required === false ? t('commands.form.optional', { label: c.label ?? '' }) : c.label;
              },
              get error() {
                return checked() || tooLong(c) ? wrong(c) : undefined;
              },
              name: c.custom_id!,
              placeholder: c.placeholder,
              dir: 'auto' as const,
              autocomplete: 'off',
              'data-autofocus': i() === 0 ? '' : undefined,
              get value() {
                return text[c.custom_id!];
              },
              onInput: (e: { currentTarget: { value: string } }) => setText(c.custom_id!, e.currentTarget.value),
            };
            return c.style === 2 ? <Textarea {...field} rows={4} class="max-md:text-base" /> : <Input {...field} type="text" class="max-md:text-base" />;
          }}
        </For>
        <FieldError message={error()} />
        <div class={appDialogActions}>
          <Button type="button" variant="ghost" disabled={busy()} onClick={() => void close()}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" loading={busy()}>
            {t('common.send')}
          </Button>
        </div>
      </form>
    </ResponsiveDialog>
  );
};
