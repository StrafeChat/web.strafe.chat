import type { Component } from 'solid-js';
import { createSignal, Show } from 'solid-js';
import { endTimeout, timeOutMember } from '../api/timeouts';
import { formatDate, t } from '../i18n';
import { durationOptions, TIMEOUT_CHOICES } from '../lib/durations';
import { translateCaughtApiError } from '../lib/formatApiError';
import { resolveSpaceUser } from '../lib/spaceProfile';
import { putTimeout, setTimeoutRequest, timeoutOf, timeoutRequest } from '../stores/timeouts';
import { appDialogActions, zLayer } from '../theme/appChrome';
import { Button } from './ui/Button';
import { Icon } from './ui/Icon';
import { MenuSelect } from './ui/MenuSelect';
import { ResponsiveDialog } from './ui/ResponsiveDialog';
import { Textarea } from './ui/Textarea';

/** Times a member out, or changes or ends the timeout they have. Opened through stores/timeouts. */
export const TimeoutDialog: Component = () => (
  <Show when={timeoutRequest()} keyed>
    {(req) => <TimeoutBody spaceId={req.spaceId} userId={req.userId} />}
  </Show>
);

const untilText = (date: string) => formatDate(date, { dateStyle: 'medium', timeStyle: 'short' });

const TimeoutBody: Component<{ spaceId: string; userId: string }> = (props) => {
  const { spaceId, userId } = props;
  const [duration, setDuration] = createSignal('3600');
  const [reason, setReason] = createSignal('');
  const [busy, setBusy] = createSignal<'' | 'set' | 'end'>('');
  const [error, setError] = createSignal('');
  const current = () => timeoutOf(spaceId, userId);
  const name = () => resolveSpaceUser(spaceId, userId).name || t('common.someone');
  const by = () => {
    const c = current();
    return c?.by_user?.display_name || c?.by_user?.username || (c?.by ? resolveSpaceUser(spaceId, c.by).name : '');
  };

  async function run(kind: 'set' | 'end', action: () => Promise<void>) {
    if (busy()) return;
    setBusy(kind);
    setError('');
    try {
      await action();
      setTimeoutRequest(null);
    } catch (err) {
      setError(translateCaughtApiError(err, t).join(' ') || t(kind === 'set' ? 'timeouts.failed' : 'timeouts.endFailed'));
    } finally {
      setBusy('');
    }
  }

  const submit = (e: Event) => {
    e.preventDefault();
    void run('set', async () => putTimeout(spaceId, userId, await timeOutMember(spaceId, userId, Number(duration()), reason().trim() || undefined)));
  };
  const end = () =>
    void run('end', async () => {
      await endTimeout(spaceId, userId);
      putTimeout(spaceId, userId, null);
    });

  return (
    <ResponsiveDialog
      size="sm"
      zClass={zLayer.modalStacked}
      onClose={() => !busy() && setTimeoutRequest(null)}
      dismissible={!busy()}
      title={t('timeouts.title', { name: name() })}
      description={t('timeouts.body')}
      icon="fa-solid fa-clock"
    >
      <form onSubmit={submit} class="space-y-4" data-timeout>
        <Show when={current()}>
          {(c) => (
            <div class="space-y-2 rounded-lg border border-border bg-muted/20 p-3 text-sm">
              <p class="text-foreground">{by() ? t('timeouts.current', { date: untilText(c().until), name: by() }) : t('timeouts.until', { date: untilText(c().until) })}</p>
              <Show when={c().reason}>
                <p class="whitespace-pre-wrap break-words text-muted-foreground" dir="auto">{c().reason}</p>
              </Show>
              <Button type="button" size="sm" variant="outline" loading={busy() === 'end'} disabled={!!busy()} onClick={end}>
                {t('timeouts.end')}
              </Button>
            </div>
          )}
        </Show>
        <MenuSelect label={t('timeouts.duration')} value={duration()} options={durationOptions(TIMEOUT_CHOICES)} onValueChange={setDuration} disabled={!!busy()} />
        <Textarea
          label={t('spaceSettings.members.banReason')}
          placeholder={t('timeouts.reasonPlaceholder')}
          rows={3}
          maxLength={512}
          value={reason()}
          disabled={!!busy()}
          error={error() || undefined}
          onInput={(e) => setReason(e.currentTarget.value)}
        />
        <div class={appDialogActions}>
          <Button type="button" variant="outline" onClick={() => setTimeoutRequest(null)} disabled={!!busy()}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" loading={busy() === 'set'} disabled={!!busy()}>
            {t(current() ? 'timeouts.change' : 'timeouts.action')}
          </Button>
        </div>
      </form>
    </ResponsiveDialog>
  );
};

/** The mark beside the name of someone who is timed out, for those who may know. */
export const TimeoutMark: Component<{ spaceId: string | undefined; userId: string }> = (props) => (
  <Show when={timeoutOf(props.spaceId, props.userId)}>
    {(c) => <Icon class="fa-solid fa-clock shrink-0 text-[11px] text-warning" title={t('timeouts.until', { date: untilText(c().until) })} />}
  </Show>
);
