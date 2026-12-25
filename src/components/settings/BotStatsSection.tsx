import type { Component, JSX } from 'solid-js';
import { createEffect, createMemo, createSignal, For, on, Show } from 'solid-js';
import { getBotStats, type BotStats, type BotStatsRange } from '../../api/developers';
import { formatNumber, t } from '../../i18n';
import { DayChart, formatDay } from '../DayChart';
import { Button } from '../ui/Button';
import { Tabs } from '../ui/Tabs';
import { settingsGroupFrame, settingsSectionTitle } from './settingsChrome';

type Measure = 'spaces' | 'members' | 'commands' | 'refused';
const MEASURES: Measure[] = ['spaces', 'members', 'commands', 'refused'];
const RANGES: BotStatsRange[] = [7, 30, 90];
const FEW = 8;

const s = (key: string, options?: Record<string, unknown>) => t(`settings.developers.stats.${key}`, options);
const compact = (n: number) => (n >= 10000 ? formatNumber(n, { notation: 'compact', maximumFractionDigits: 1 }) : formatNumber(n));
const share = (part: number, whole: number) => formatNumber(whole ? part / whole : 0, { style: 'percent', maximumFractionDigits: part > 0 && part / whole < 0.01 ? 2 : 0 });
const KNOWN_REFUSALS = [400, 401, 403, 404, 429];
const refusalText = (status: number) => s(status >= 500 ? 'refusal5xx' : KNOWN_REFUSALS.includes(status) ? `refusal${status}` : 'refusalOther');

/** A number's column is as wide as it must be, and the first one gets the rest. */
const cell = 'whitespace-nowrap py-1.5 ps-3 text-end align-top tabular-nums';
const nameCell = 'w-full py-1.5 [overflow-wrap:anywhere]';
const Table: Component<{ name: string; heads: string[]; children: JSX.Element }> = (props) => (
  <table class="w-full text-sm">
    <thead>
      <tr class="border-b border-border/60 text-xs text-muted-foreground">
        <For each={props.heads}>
          {(h, i) => (
            <th scope="col" class={`pb-1.5 align-bottom font-medium ${i() ? 'whitespace-nowrap ps-3 text-end' : 'text-start'}`}>
              {h}
            </th>
          )}
        </For>
      </tr>
    </thead>
    <tbody data-stats-table={props.name}>{props.children}</tbody>
  </table>
);

/** How a bot is doing, for its owner. Totals a day; the server keeps nothing else. */
export const BotStatsSection: Component<{ appId: string; overHttp: boolean }> = (props) => {
  const [range, setRange] = createSignal<BotStatsRange>(30);
  const [measure, setMeasure] = createSignal<Measure>('commands');
  const [asTable, setAsTable] = createSignal(false);
  const [allCommands, setAllCommands] = createSignal(false);
  const [stats, setStats] = createSignal<BotStats | null>(null);
  const [loading, setLoading] = createSignal(false);
  const [failed, setFailed] = createSignal(false);
  let asked = 0;

  async function load() {
    const mine = ++asked;
    setLoading(true);
    setFailed(false);
    try {
      const got = await getBotStats(props.appId, range());
      if (mine === asked) setStats(got);
    } catch {
      if (mine === asked) setFailed(true);
    } finally {
      if (mine === asked) setLoading(false);
    }
  }
  createEffect(
    on(
      () => props.appId,
      () => setStats(null)
    )
  );
  createEffect(on([() => props.appId, range], () => void load()));

  const total = (key: 'commands' | 'answered' | 'missed' | 'presses' | 'requests' | 'refused') => stats()?.days.reduce((n, d) => n + d[key], 0) ?? 0;
  /** The first and the last count in this time. */
  const counts = (key: 'spaces' | 'members') => {
    const known = stats()?.days.flatMap((d) => (d[key] === null ? [] : [d[key]])) ?? [];
    return known.length ? { first: known[0], last: known[known.length - 1] } : null;
  };
  const value = (m: Measure) => {
    if (m === 'commands' || m === 'refused') return compact(total(m));
    const c = counts(m);
    return c ? compact(c.last) : '–';
  };
  const under = (m: Measure) => {
    if (m === 'commands') return total('commands') ? s('answered', { share: share(total('answered'), total('commands')) }) : '';
    if (m === 'refused') return total('requests') ? s('ofRequests', { share: share(total('refused'), total('requests')), total: compact(total('requests')) }) : '';
    const c = counts(m);
    if (!c) return s('notCounted');
    return c.last === c.first ? s('noChange') : s('change', { change: formatNumber(c.last - c.first, { signDisplay: 'always' }) });
  };
  const points = createMemo(() => (stats()?.days ?? []).map((d) => ({ date: d.date, value: d[measure()] })));
  const empty = () => points().every((p) => !p.value);
  const commands = () => (allCommands() ? stats()!.commands : stats()!.commands.slice(0, FEW));
  /** Only this instance: the numbers above already say it. */
  const elsewhere = () => stats()!.instances.some((i) => i.domain !== '');

  return (
    <div class="space-y-3" data-bot-stats>
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class={settingsSectionTitle}>{s('title')}</div>
        <Tabs<string>
          size="sm"
          aria-label={s('range')}
          value={String(range())}
          onChange={(r) => setRange(Number(r) as BotStatsRange)}
          items={RANGES.map((r) => ({ id: String(r), label: s(`days${r}`) }))}
        />
      </div>
      <Show when={failed()}>
        <div class={`${settingsGroupFrame} flex items-center justify-between gap-3`} role="alert">
          <p class="text-sm text-destructive">{s('loadFailed')}</p>
          <Button size="sm" variant="secondary" onClick={() => void load()}>
            {t('common.retry')}
          </Button>
        </div>
      </Show>
      <Show when={stats()} fallback={<Show when={!failed()}><div class={`${settingsGroupFrame} h-72 animate-pulse`} aria-busy="true" /></Show>}>
        {(data) => (
          <div class="space-y-3 transition-opacity" classList={{ 'opacity-50': loading() }} aria-busy={loading()}>
            <div class={`${settingsGroupFrame} space-y-4`}>
              <div class="grid grid-cols-2 gap-2 sm:grid-cols-4" role="group" aria-label={s('measure')}>
                <For each={MEASURES}>
                  {(m) => (
                    <button
                      type="button"
                      aria-pressed={measure() === m}
                      class={`flex min-w-0 flex-col items-start rounded-lg border px-3 py-2.5 text-start transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                        measure() === m ? 'border-primary bg-primary/10' : 'border-border/60 hover:bg-muted/40'
                      }`}
                      onClick={() => setMeasure(m)}
                      data-stat={m}
                    >
                      <span class="block text-xs text-muted-foreground">{s(m)}</span>
                      <span class="mt-auto block pt-0.5 text-xl font-semibold text-foreground">{value(m)}</span>
                      <span class="mt-0.5 block min-h-4 text-xs text-muted-foreground">{under(m)}</span>
                    </button>
                  )}
                </For>
              </div>

              <div>
                <div class="mb-2 flex items-center justify-between gap-2">
                  <div class="text-sm font-medium text-foreground">{s(`${measure()}PerDay`)}</div>
                  <Show when={!empty()}>
                    <button type="button" class="text-xs font-medium text-primary hover:underline" onClick={() => setAsTable((v) => !v)}>
                      {asTable() ? s('asChart') : s('asTable')}
                    </button>
                  </Show>
                </div>
                <Show
                  when={!empty()}
                  fallback={<p class="flex h-[168px] items-center justify-center text-sm text-muted-foreground">{s('empty')}</p>}
                >
                  <Show
                    when={asTable()}
                    fallback={<DayChart points={points()} form={measure() === 'spaces' || measure() === 'members' ? 'line' : 'columns'} label={s(`${measure()}PerDay`)} />}
                  >
                    <div class="max-h-[168px] overflow-y-auto pe-2">
                      <Table name="days" heads={[s('day'), s(measure())]}>
                        <For each={[...points()].reverse()}>
                          {(p) => (
                            <tr class="border-b border-border/30 last:border-0">
                              <td class="py-1.5">{formatDay(p.date, { weekday: 'short', day: 'numeric', month: 'short' })}</td>
                              <td class={cell}>{p.value === null ? '–' : formatNumber(p.value)}</td>
                            </tr>
                          )}
                        </For>
                      </Table>
                    </div>
                  </Show>
                </Show>
                <Show when={measure() === 'members'}>
                  <p class="mt-2 text-xs text-muted-foreground">{s('membersHint')}</p>
                </Show>
              </div>
            </div>

            <div class={settingsGroupFrame}>
              <div class="mb-3 text-sm font-medium text-foreground">{s('commandsTitle')}</div>
              <Show when={data().commands.length > 0} fallback={<p class="text-sm text-muted-foreground">{s('commandsEmpty')}</p>}>
                <Table name="commands" heads={[s('command'), s('used'), s('notAnswered'), s('missed')]}>
                  <For each={commands()}>
                    {(c) => (
                      <tr class="border-b border-border/30 last:border-0">
                        <td class={nameCell}>{c.name || s('otherCommands')}</td>
                        <td class={cell}>{formatNumber(c.uses)}</td>
                        <td class={cell} classList={{ 'text-muted-foreground': c.uses <= c.answered }}>{formatNumber(Math.max(0, c.uses - c.answered))}</td>
                        <td class={cell} classList={{ 'text-muted-foreground': !c.missed }}>{formatNumber(c.missed)}</td>
                      </tr>
                    )}
                  </For>
                </Table>
                <Show when={data().commands.length > FEW}>
                  <button type="button" class="mt-2 text-xs font-medium text-primary hover:underline" onClick={() => setAllCommands((v) => !v)}>
                    {allCommands() ? s('showFewer') : s('showAll', { total: formatNumber(data().commands.length) })}
                  </button>
                </Show>
              </Show>
              <Show when={total('presses') > 0}>
                <p class="mt-3 text-xs text-muted-foreground">{s('presses', { total: formatNumber(total('presses')) })}</p>
              </Show>
            </div>

            <Show when={elsewhere()}>
              <div class={settingsGroupFrame}>
                <div class="mb-3 text-sm font-medium text-foreground">{s('instancesTitle')}</div>
                <Table name="instances" heads={[s('instance'), s('spaces'), s('members'), s('uses')]}>
                  <For each={data().instances}>
                    {(i) => (
                      <tr class="border-b border-border/30 last:border-0">
                        <td class={nameCell}>{i.domain || s('thisInstance')}</td>
                        <td class={cell}>{formatNumber(i.spaces)}</td>
                        <td class={cell}>{formatNumber(i.members)}</td>
                        <td class={cell}>{formatNumber(i.uses)}</td>
                      </tr>
                    )}
                  </For>
                </Table>
              </div>
            </Show>

            <div class="grid gap-3 sm:grid-cols-2">
              <div class={settingsGroupFrame} data-stats-connection>
                <div class="mb-3 flex items-center justify-between gap-2">
                  <span class="text-sm font-medium text-foreground">{s('connection')}</span>
                  <span class="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <span class={`size-2 rounded-full ${data().connections.online || props.overHttp ? 'bg-status-online' : 'bg-muted-foreground'}`} aria-hidden="true" />
                    {data().connections.online ? s('online') : s(props.overHttp ? 'overHttp' : 'offline')}
                  </span>
                </div>
                <Pairs rows={(['opened', 'closed', 'lost', 'dropped'] as const).map((k) => [s(k), data().connections[k]])} />
              </div>
              <div class={settingsGroupFrame} data-stats-refusals>
                <div class="mb-3 text-sm font-medium text-foreground">{s('refusalsTitle')}</div>
                <Show when={data().refusals.length > 0} fallback={<p class="text-sm text-muted-foreground">{s('refusalsEmpty')}</p>}>
                  <Pairs rows={data().refusals.slice(0, 6).map((r) => [`${r.status} · ${refusalText(r.status)}`, r.count])} />
                </Show>
              </div>
            </div>
            <p class="px-0.5 text-xs text-muted-foreground">{s('hint')}</p>
          </div>
        )}
      </Show>
    </div>
  );
};

const Pairs: Component<{ rows: [string, number][] }> = (props) => (
  <dl class="space-y-1.5 text-sm">
    <For each={props.rows}>
      {([label, n]) => (
        <div class="flex items-baseline justify-between gap-3">
          <dt class="min-w-0 text-muted-foreground">{label}</dt>
          <dd class="tabular-nums text-foreground">{formatNumber(n)}</dd>
        </div>
      )}
    </For>
  </dl>
);
