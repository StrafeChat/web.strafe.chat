import type { Component } from 'solid-js';
import { createSignal, Show } from 'solid-js';
import { reminderRequest, saveMessage, savedMessages, setReminderRequest } from '../stores/savedMessages';
import { appDialogActions, zLayer } from '../theme/appChrome';
import { t } from '../i18n';
import { Button } from './ui/Button';
import { Input } from './ui/Input';
import { ResponsiveDialog } from './ui/ResponsiveDialog';

/** Picks a reminder's exact time. Opened through stores/savedMessages. */
export const ReminderDialog: Component = () => (
  <Show when={reminderRequest()} keyed>
    {(req) => <ReminderBody roomId={req.roomId} messageId={req.messageId} />}
  </Show>
);

const YEAR_MS = 365 * 24 * 60 * 60 * 1000;

/** A date as a datetime-local field writes it: local time, to the minute. */
function fieldValue(d: Date): string {
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

const ReminderBody: Component<{ roomId: string; messageId: string }> = (props) => {
  const current = Date.parse(savedMessages.byId[props.messageId]?.remind_at ?? '');
  const [value, setValue] = createSignal(fieldValue(new Date(current > Date.now() ? current : Date.now() + 60 * 60_000)));
  const [error, setError] = createSignal('');
  const close = () => setReminderRequest(null);

  function submit(e: Event) {
    e.preventDefault();
    const at = new Date(value());
    const ahead = at.getTime() - Date.now();
    if (!(ahead > 0 && ahead <= YEAR_MS)) {
      setError(t('saved.badTime'));
      return;
    }
    void saveMessage(props.roomId, props.messageId, at);
    close();
  }

  return (
    <ResponsiveDialog size="sm" zClass={zLayer.modalStacked} onClose={close} title={t('saved.remindMe')} icon="fa-solid fa-bell">
      <form onSubmit={submit} class="space-y-4" novalidate>
        <Input
          type="datetime-local"
          label={t('saved.when')}
          value={value()}
          min={fieldValue(new Date())}
          max={fieldValue(new Date(Date.now() + YEAR_MS))}
          error={error()}
          onInput={(e) => {
            setValue(e.currentTarget.value);
            setError('');
          }}
        />
        <div class={appDialogActions}>
          <Button type="button" variant="ghost" onClick={close}>
            {t('common.cancel')}
          </Button>
          <Button type="submit">{t('saved.setReminder')}</Button>
        </div>
      </form>
    </ResponsiveDialog>
  );
};
