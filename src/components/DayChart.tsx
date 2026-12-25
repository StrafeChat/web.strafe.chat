import type { Component } from 'solid-js';
import { createMemo, createSignal, createUniqueId, For, onCleanup, onMount, Show } from 'solid-js';
import { currentLanguage, formatDate, formatNumber } from '../i18n';

export interface DayPoint {
  /** YYYY-MM-DD, a UTC day. */
  date: string;
  /** null: not known that day. */
  value: number | null;
}

export const formatDay = (date: string, style: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short' }) =>
  formatDate(`${date}T00:00:00Z`, { ...style, timeZone: 'UTC' });

const HEIGHT = 168;
const TOP = 10;
const BOTTOM = 22;
const RIGHT = 8;
const PLOT = HEIGHT - TOP - BOTTOM;

/** The next round step up: 1, 2 or 5 times a power of ten, and never less than 1. */
function roundStep(raw: number): number {
  if (raw <= 1) return 1;
  const power = 10 ** Math.floor(Math.log10(raw));
  return ([1, 2, 5].find((m) => m * power >= raw) ?? 10) * power;
}

/** One number a day: columns for what happened that day, a line for how many there were. */
export const DayChart: Component<{ points: DayPoint[]; form: 'columns' | 'line'; label: string }> = (props) => {
  const [width, setWidth] = createSignal(0);
  const [active, setActive] = createSignal<number | null>(null);
  const tipId = createUniqueId();
  let frame!: HTMLDivElement;
  onMount(() => {
    const seen = new ResizeObserver(() => setWidth(frame.clientWidth));
    seen.observe(frame);
    setWidth(frame.clientWidth);
    onCleanup(() => seen.disconnect());
  });

  const scale = createMemo(() => {
    const known = props.points.flatMap((p) => (p.value === null ? [] : [p.value]));
    const most = Math.max(1, ...known);
    // Counts of what there is start where they are, so a small change can be seen; what happened
    // in a day is a length, and starts at 0.
    const least = props.form === 'line' && known.length ? Math.min(...known) : 0;
    const from = least > most / 2 ? least : 0;
    const step = roundStep((most - from || most) / 3);
    const low = Math.floor(from / step) * step;
    const high = Math.max(Math.ceil(most / step) * step, low + step);
    const ticks: number[] = [];
    for (let v = low; v <= high; v += step) ticks.push(v);
    return { low, high, ticks };
  });
  const tickText = (v: number) => (scale().high >= 10000 ? formatNumber(v, { notation: 'compact', maximumFractionDigits: 1 }) : formatNumber(v));
  const left = () => Math.max(...scale().ticks.map((v) => tickText(v).length)) * 6.5 + 10;
  const band = () => Math.max(0, width() - left() - RIGHT) / Math.max(1, props.points.length);
  const x = (i: number) => left() + band() * (i + 0.5);
  const y = (v: number) => TOP + PLOT * (1 - (v - scale().low) / (scale().high - scale().low));

  const column = (i: number, v: number) => {
    const w = Math.min(24, Math.max(1, band() - 2));
    const top = y(v);
    const base = TOP + PLOT;
    const r = Math.min(4, w / 2, base - top);
    const l = x(i) - w / 2;
    return `M${l},${base}V${top + r}Q${l},${top} ${l + r},${top}H${l + w - r}Q${l + w},${top} ${l + w},${top + r}V${base}Z`;
  };
  /** Runs of days next to each other: a day nobody counted is a gap, not a slope. */
  const runs = createMemo(() => {
    const out: number[][] = [];
    props.points.forEach((p, i) => {
      if (p.value === null) return;
      const last = out[out.length - 1];
      if (last && last[last.length - 1] === i - 1) last.push(i);
      else out.push([i]);
    });
    return out;
  });
  const line = (run: number[]) => run.map((i, n) => `${n ? 'L' : 'M'}${x(i)},${y(props.points[i].value!)}`).join('');
  const area = (run: number[]) => `${line(run)}L${x(run[run.length - 1])},${TOP + PLOT}L${x(run[0])},${TOP + PLOT}Z`;

  const dates = createMemo(() => {
    const n = props.points.length;
    const every = Math.max(1, Math.ceil(n / Math.max(2, Math.floor((width() - left()) / 78))));
    // Counted back from today, which is always named.
    return props.points.map((p, i) => ({ ...p, i })).filter((p) => (n - 1 - p.i) % every === 0);
  });

  const point = () => {
    const i = active();
    return i === null ? undefined : props.points[i];
  };
  const pick = (clientX: number) => {
    const i = Math.floor((clientX - frame.getBoundingClientRect().left - left()) / band());
    setActive(Math.min(props.points.length - 1, Math.max(0, i)));
  };
  function onKeyDown(e: KeyboardEvent) {
    const last = props.points.length - 1;
    const now = active() ?? last;
    const to = { ArrowLeft: now - 1, ArrowRight: now + 1, Home: 0, End: last }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    setActive(Math.min(last, Math.max(0, to)));
  }

  return (
    // Time runs left to right in every language here, as the numbers on the axis do.
    <div
      ref={frame}
      dir="ltr"
      class="relative w-full touch-pan-y rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring"
      style={{ height: `${HEIGHT}px` }}
      role="group"
      aria-label={props.label}
      aria-describedby={point() ? tipId : undefined}
      tabindex="0"
      onPointerMove={(e) => pick(e.clientX)}
      onPointerDown={(e) => pick(e.clientX)}
      onPointerLeave={(e) => e.pointerType === 'mouse' && setActive(null)}
      onFocus={() => setActive((i) => i ?? props.points.length - 1)}
      onBlur={() => setActive(null)}
      onKeyDown={onKeyDown}
      data-day-chart
    >
      <Show when={width() > 0}>
        <svg width={width()} height={HEIGHT} aria-hidden="true" class="block">
          <For each={scale().ticks}>
            {(v) => (
              <>
                <line x1={left()} x2={width() - RIGHT} y1={Math.round(y(v)) + 0.5} y2={Math.round(y(v)) + 0.5} class="stroke-border" stroke-opacity="0.6" />
                <text x={left() - 6} y={y(v) + 3.5} text-anchor="end" class="fill-muted-foreground text-[11px] tabular-nums">
                  {tickText(v)}
                </text>
              </>
            )}
          </For>
          <For each={dates()}>
            {(d) => (
              <text
                x={Math.min(x(d.i), width() - RIGHT)}
                y={HEIGHT - 5}
                text-anchor={x(d.i) > width() - 34 ? 'end' : 'middle'}
                class="fill-muted-foreground text-[11px]"
                lang={currentLanguage()}
              >
                {formatDay(d.date)}
              </text>
            )}
          </For>
          <Show
            when={props.form === 'line'}
            fallback={
              <For each={props.points}>
                {(p, i) => (
                  <Show when={p.value}>
                    {(v) => <path d={column(i(), v())} class="fill-primary transition-opacity" classList={{ 'opacity-60': active() !== null && active() !== i() }} />}
                  </Show>
                )}
              </For>
            }
          >
            <For each={runs()}>
              {(run) => (
                <Show when={run.length > 1} fallback={<circle cx={x(run[0])} cy={y(props.points[run[0]].value!)} r="4" class="fill-primary" />}>
                  <path d={area(run)} class="fill-primary" fill-opacity="0.1" />
                  <path d={line(run)} class="stroke-primary" fill="none" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" />
                </Show>
              )}
            </For>
            <Show when={point()}>
              <line x1={x(active()!)} x2={x(active()!)} y1={TOP} y2={TOP + PLOT} class="stroke-muted-foreground" stroke-opacity="0.6" />
              <Show when={point()!.value !== null}>
                <circle cx={x(active()!)} cy={y(point()!.value!)} r="4.5" class="fill-primary stroke-card" stroke-width="2" />
              </Show>
            </Show>
          </Show>
        </svg>
      </Show>
      <Show when={point()}>
        {(p) => (
          <div
            id={tipId}
            role="status"
            class="pointer-events-none absolute top-0 z-10 whitespace-nowrap rounded-lg border border-border bg-popover px-2.5 py-1.5 text-xs text-popover-foreground shadow-lg"
            style={{ left: `${x(active()!)}px`, transform: `translateX(${x(active()!) > width() / 2 ? 'calc(-100% - 10px)' : '10px'})` }}
          >
            <div class="text-sm font-semibold">{p().value === null ? '–' : formatNumber(p().value!)}</div>
            <div class="text-muted-foreground">{formatDay(p().date, { weekday: 'short', day: 'numeric', month: 'short' })}</div>
          </div>
        )}
      </Show>
    </div>
  );
};
