import type { Component } from 'solid-js';
import { createEffect, createSignal, For, on, Show } from 'solid-js';
import { createStore } from 'solid-js/store';
import { isApiError } from '../../api/ApiError';
import { getBotDeliveries, getBotEndpoint, removeBotEndpoint, saveBotEndpoint, type BotDelivery, type BotEndpoint } from '../../api/developers';
import { formatDate, formatNumber, t } from '../../i18n';
import { publicWebOrigin } from '../../lib/runtimeConfig';
import { confirmDialog } from '../../stores/confirmDialog';
import { Button } from '../ui/Button';
import { Checkbox } from '../ui/Checkbox';
import { Icon } from '../ui/Icon';
import { Input } from '../ui/Input';
import { settingsGroupFrame, settingsSectionTitle } from './settingsChrome';

const FEW = 8;
const s = (key: string, options?: Record<string, unknown>) => t(`settings.developers.endpoint.${key}`, options);
const time = (at: string) => formatDate(at, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const reason = (d: BotDelivery) => s(`reasons.${d.error}`, { status: d.status });

/** Where a bot gets its commands over HTTP instead of the gateway, and how the last requests went. */
export const BotEndpointSection: Component<{ appId: string; onChange: (overHttp: boolean) => void }> = (props) => {
  const [saved, setSaved] = createSignal<BotEndpoint | null>(null);
  const [log, setLog] = createSignal<BotDelivery[]>([]);
  const [form, setForm] = createStore({ url: '', events: [] as string[] });
  const [busy, setBusy] = createSignal<'' | 'save' | 'remove' | 'log'>('');
  const [failed, setFailed] = createSignal(false);
  const [error, setError] = createSignal('');
  const [copied, setCopied] = createSignal(false);
  const [all, setAll] = createSignal(false);

  function take(e: BotEndpoint) {
    setSaved(e);
    setForm({ url: e.url, events: [...e.events] });
    props.onChange(e.url !== '');
  }
  async function loadLog(id = props.appId) {
    const got = await getBotDeliveries(id).catch(() => null);
    if (got && id === props.appId) setLog(got);
  }
  async function load() {
    const id = props.appId;
    setFailed(false);
    try {
      const got = await getBotEndpoint(id);
      if (id !== props.appId) return;
      take(got);
      await loadLog(id);
    } catch {
      if (id === props.appId) setFailed(true);
    }
  }
  createEffect(
    on(
      () => props.appId,
      () => {
        setSaved(null);
        setLog([]);
        setError('');
        setAll(false);
        props.onChange(false);
        void load();
      }
    )
  );

  /** Runs one thing for the application that is open; what comes after it was closed is dropped. */
  async function run(what: 'save' | 'remove' | 'log', work: (id: string) => Promise<void>) {
    const id = props.appId;
    setBusy(what);
    setError('');
    try {
      await work(id);
    } catch (err) {
      if (id === props.appId) setError(why(err));
    } finally {
      setBusy('');
    }
  }
  function why(err: unknown): string {
    const code = isApiError(err) ? (err.code ?? '') : '';
    if (code === 'invalid_endpoint_url') return s('badUrl');
    if (!code.startsWith('endpoint_')) return t('settings.developers.saveFailed');
    // The check is the newest in the log, which says more.
    const check = log()[0];
    const failure = check?.kind === 'ping' && `endpoint_${check.error}` === code ? reason(check) : s(`reasons.${code.slice('endpoint_'.length)}`, { status: '–' });
    return `${s('refusedTitle')} ${failure}`;
  }
  const save = () =>
    run('save', async (id) => {
      try {
        const got = await saveBotEndpoint(id, { url: form.url.trim(), events: form.events });
        if (id === props.appId) take(got);
      } finally {
        await loadLog(id);
      }
    });
  async function remove() {
    if (!(await confirmDialog({ title: s('removeTitle'), body: s('removeMessage'), confirmLabel: s('remove'), tone: 'danger' }))) return;
    await run('remove', async (id) => {
      await removeBotEndpoint(id);
      if (id === props.appId) take({ ...saved()!, url: '', events: [], failing_since: null, stopped: false });
    });
  }
  function copyKey() {
    void navigator.clipboard?.writeText(saved()!.public_key).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  }
  const toggle = (event: string, on: boolean) => setForm('events', (was) => (on ? [...was, event] : was.filter((e) => e !== event)));
  const nameOf = (d: BotDelivery) => (d.kind === 'event' ? s(d.name) : d.kind === 'ping' || !d.name ? s(d.kind) : d.kind === 'command' || d.kind === 'autocomplete' ? `/${d.name}` : d.name);

  return (
    <div class="space-y-3" data-bot-endpoint>
      <div class={settingsSectionTitle}>{s('title')}</div>
      <Show when={failed()}>
        <div class={`${settingsGroupFrame} flex items-center justify-between gap-3`} role="alert">
          <p class="text-sm text-destructive">{s('loadFailed')}</p>
          <Button size="sm" variant="secondary" onClick={() => void load()}>
            {t('common.retry')}
          </Button>
        </div>
      </Show>
      <Show when={saved()} fallback={<Show when={!failed()}><div class={`${settingsGroupFrame} h-72 animate-pulse`} aria-busy="true" /></Show>}>
        {(endpoint) => (
          <>
            <div class={`${settingsGroupFrame} space-y-4`}>
              <p class="text-xs text-muted-foreground">
                {s('hint')}{' '}
                <a href={`${publicWebOrigin()}/docs/http-endpoint/`} target="_blank" rel="noopener" class="text-primary hover:underline">
                  {s('hintDocs')}
                </a>
              </p>
              <Show when={endpoint().failing_since}>
                {(since) => (
                  <p
                    class={`flex gap-2 rounded-lg px-3 py-2.5 text-sm text-foreground ${endpoint().stopped ? 'bg-destructive/10' : 'bg-warning/10'}`}
                    role="status"
                    data-endpoint-failing
                  >
                    <Icon
                      class={`fa-solid fa-triangle-exclamation mt-0.5 shrink-0 ${endpoint().stopped ? 'text-destructive' : 'text-warning'}`}
                      aria-hidden="true"
                    />
                    <span>{endpoint().stopped ? s('stopped') : s('failing', { time: time(since()) })}</span>
                  </p>
                )}
              </Show>
              <div class="space-y-1.5">
                <div class="text-sm font-medium text-foreground">{s('publicKey')}</div>
                <div class="flex items-center gap-2">
                  <code dir="ltr" class="min-w-0 flex-1 truncate rounded-md bg-background/70 px-3 py-2 font-mono text-xs text-foreground">
                    {endpoint().public_key}
                  </code>
                  <Button size="sm" variant="ghost" onClick={copyKey}>
                    {copied() ? t('common.copied') : t('common.copy')}
                  </Button>
                </div>
                <p class="text-xs text-muted-foreground">{s('publicKeyHint')}</p>
              </div>
              <div class="space-y-1.5">
                <Input
                  type="url"
                  dir="ltr"
                  label={s('address')}
                  placeholder="https://"
                  value={form.url}
                  onInput={(e) => setForm('url', e.currentTarget.value)}
                  maxlength={500}
                  disabled={!!busy()}
                  error={error()}
                />
                <Show when={endpoint().url && !error()}>
                  <p class="text-xs text-muted-foreground">{s('inUse')}</p>
                </Show>
              </div>
              <div class="space-y-3" role="group" aria-label={s('events')}>
                <div>
                  <div class="text-sm font-medium text-foreground">{s('events')}</div>
                  <p class="text-xs text-muted-foreground">{s('eventsHint')}</p>
                </div>
                <For each={endpoint().available_events}>
                  {(event) => (
                    <Checkbox
                      checked={form.events.includes(event)}
                      onChange={(on) => toggle(event, on)}
                      disabled={!!busy()}
                      label={s(event)}
                      description={s(`${event}_hint`)}
                    />
                  )}
                </For>
              </div>
              <div class="flex flex-wrap items-center gap-2">
                <Button size="sm" onClick={() => void save()} loading={busy() === 'save'} disabled={!form.url.trim() || !!busy()}>
                  {busy() === 'save' ? s('saving') : s('save')}
                </Button>
                <Show when={endpoint().url}>
                  <Button size="sm" variant="ghost" onClick={() => void remove()} loading={busy() === 'remove'} disabled={!!busy()}>
                    {s('remove')}
                  </Button>
                </Show>
              </div>
            </div>

            <Show when={endpoint().url || log().length > 0}>
              <div class={settingsGroupFrame} data-endpoint-log>
                <div class="mb-3 flex items-start justify-between gap-3">
                  <div>
                    <div class="text-sm font-medium text-foreground">{s('log')}</div>
                    <p class="text-xs text-muted-foreground">{s('logHint')}</p>
                  </div>
                  <Button size="sm" variant="secondary" onClick={() => void run('log', loadLog)} loading={busy() === 'log'} disabled={!!busy()}>
                    {s('refresh')}
                  </Button>
                </div>
                <Show when={log().length > 0} fallback={<p class="text-sm text-muted-foreground">{s('logEmpty')}</p>}>
                  <ul>
                    <For each={all() ? log() : log().slice(0, FEW)}>
                      {(d) => (
                        <li class="flex gap-2.5 border-b border-border/30 py-2 text-sm last:border-0" data-delivery={d.error || 'ok'}>
                          <Icon
                            class={`mt-1 shrink-0 text-xs ${d.error ? 'fa-solid fa-circle-xmark text-destructive' : 'fa-solid fa-circle-check text-status-online'}`}
                            aria-hidden="true"
                          />
                          <div class="min-w-0 flex-1">
                            <div class="flex flex-wrap items-baseline justify-between gap-x-3">
                              <span class="min-w-0 [overflow-wrap:anywhere]">
                                <bdi dir={d.name && d.kind !== 'event' ? 'ltr' : undefined}>{nameOf(d)}</bdi>
                                <Show when={d.name && d.kind !== 'event' && d.kind !== 'command'}>
                                  <span class="text-muted-foreground"> · {s(d.kind)}</span>
                                </Show>
                              </span>
                              <span class="whitespace-nowrap text-xs tabular-nums text-muted-foreground">
                                {time(d.at)} · {s('ms', { ms: formatNumber(d.ms) })}
                              </span>
                            </div>
                            <Show when={d.error}>
                              <p class="text-xs text-muted-foreground [overflow-wrap:anywhere]">
                                <span class="text-destructive">{reason(d)}</span>
                                <Show when={d.detail}>
                                  {' '}
                                  <span dir="ltr" class="font-mono">{d.detail}</span>
                                </Show>
                                <Show when={d.kind === 'event'}> · {s('attempt', { n: formatNumber(d.attempt) })}</Show>
                                <Show when={d.retry_at}>{(at) => <> · {s('retryAt', { time: formatDate(at(), { hour: 'numeric', minute: '2-digit' }) })}</>}</Show>
                              </p>
                            </Show>
                          </div>
                        </li>
                      )}
                    </For>
                  </ul>
                  <Show when={log().length > FEW}>
                    <button type="button" class="mt-2 text-xs font-medium text-primary hover:underline" onClick={() => setAll((v) => !v)}>
                      {all() ? t('settings.developers.stats.showFewer') : t('settings.developers.stats.showAll', { total: formatNumber(log().length) })}
                    </button>
                  </Show>
                </Show>
              </div>
            </Show>
          </>
        )}
      </Show>
    </div>
  );
};
