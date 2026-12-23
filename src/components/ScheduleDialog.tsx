import type { Component } from 'solid-js';
import { createSignal, Show } from 'solid-js';
import { fieldTime, fieldValue, YEAR_MS } from '../lib/quickTimes';
import { changeScheduled, scheduledErrorText, scheduleRequest, setScheduleRequest, type ScheduleRequest } from '../stores/scheduledMessages';
import { appDialogActions, zLayer } from '../theme/appChrome';
import { t } from '../i18n';
import { Button } from './ui/Button';
import { Input } from './ui/Input';
import { ResponsiveDialog } from './ui/ResponsiveDialog';
import { Textarea } from './ui/Textarea';

/** Picks the time for a message, or edits a scheduled one. Opened through stores/scheduledMessages. */
export const ScheduleDialog: Component = () => (
  <Show when={scheduleRequest()} keyed>
    {(req) => <ScheduleBody request={req} />}
  </Show>
);

const ScheduleBody: Component<{ request: ScheduleRequest }> = (props) => {
  // Opened for one request, never changed under it.
  // eslint-disable-next-line solid/reactivity
  const req = props.request;
  const editing = req.kind === 'edit' ? req : null;
  const current = Date.parse(editing?.item.send_at ?? '');
  const initial = fieldValue(new Date(current > Date.now() ? current : Date.now() + 60 * 60_000));
  const [value, setValue] = createSignal(initial);
  const [text, setText] = createSignal(editing?.text ?? '');
  const [timeError, setTimeError] = createSignal('');
  const [error, setError] = createSignal('');
  const [saving, setSaving] = createSignal(false);
  const encrypted = editing ? editing.item.encrypted : req.kind === 'pick' && req.encrypted;
  const close = () => setScheduleRequest(null);

  async function submit(e: Event) {
    e.preventDefault();
    if (saving()) return;
    // An untouched time keeps its seconds.
    const at = value() === initial && current > Date.now() ? new Date(current) : fieldTime(value());
    if (!at) {
      setTimeError(t('saved.badTime'));
      return;
    }
    if (req.kind === 'pick') {
      close();
      req.onPick(at);
      return;
    }
    if (!text().trim() && req.item.attachments.length === 0) {
      setError(t('scheduled.empty'));
      return;
    }
    setSaving(true);
    setError('');
    try {
      await changeScheduled(req.item, { ...(text().trim() !== req.text ? { text: text().trim() } : {}), at });
      close();
    } catch (err) {
      setError(scheduledErrorText(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <ResponsiveDialog
      size="sm"
      zClass={zLayer.modalStacked}
      onClose={close}
      title={editing ? t('scheduled.edit') : t('scheduled.schedule')}
      icon="fa-solid fa-clock"
    >
      <form onSubmit={(e) => void submit(e)} class="space-y-4" novalidate>
        <Show when={editing}>
          <Textarea label={t('scheduled.message')} rows={4} value={text()} onInput={(e) => setText(e.currentTarget.value)} />
        </Show>
        <Input
          type="datetime-local"
          label={t('saved.when')}
          value={value()}
          min={fieldValue(new Date())}
          max={fieldValue(new Date(Date.now() + YEAR_MS))}
          error={timeError()}
          onInput={(e) => {
            setValue(e.currentTarget.value);
            setTimeError('');
          }}
        />
        <Show when={encrypted}>
          <p class="text-xs text-muted-foreground">{t('scheduled.encryptedNote')}</p>
        </Show>
        <Show when={error()}>
          <p role="alert" class="text-sm text-destructive">{error()}</p>
        </Show>
        <div class={appDialogActions}>
          <Button type="button" variant="ghost" onClick={close}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" disabled={saving()}>
            {editing ? t('common.save') : t('scheduled.schedule')}
          </Button>
        </div>
      </form>
    </ResponsiveDialog>
  );
};
