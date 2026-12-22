/**
 * The theme editor's own controls. They are deliberately not the shared ui/ components: those
 * carry the `app-*` classes a theme restyles, and an editor that a bad colour or a hidden
 * button can make unusable could not be used to fix it. For the same reason every colour here
 * comes from `editorVars`, set on the editor's root, which the theme being edited cannot reach.
 */
import { createContext, createSignal, createUniqueId, For, Show, splitProps, useContext } from 'solid-js';
import type { Component, JSX } from 'solid-js';
import { Icon } from '../ui/Icon';
import { ColorPicker } from '../ui/ColorPicker';
import { BUILTIN_THEMES, THEME_TOKENS, type ThemeColors } from '../../theme/themes';
import { paintCss, type Paint } from '../../theme/partStyles';
import { zLayer } from '../../theme/appChrome';
import { t } from '../../i18n';

const colorVars = (colors: ThemeColors): Record<string, string> =>
  Object.fromEntries(THEME_TOKENS.map((tok) => [tok.cssVar, colors[tok.key]]));

/** The default look, plus a reset of everything text inherits from a themed <body>. */
export const editorVars: JSX.CSSProperties = {
  ...colorVars(BUILTIN_THEMES[0]!.colors),
  '--radius-sm': '4px',
  '--radius-md': '6px',
  '--radius-lg': '8px',
  '--radius-xl': '12px',
  'color-scheme': 'dark',
  color: 'var(--color-foreground)',
  'font-family': "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
  'font-weight': '400',
  'font-style': 'normal',
  'letter-spacing': 'normal',
  'text-transform': 'none',
  'line-height': '1.5',
};

/** The colours of the theme being edited, for the places in the editor that show it. */
export const themeVars = (colors: ThemeColors): JSX.CSSProperties => ({ ...colorVars(colors) });

export const editorPanelClass = `${zLayer.themeEditorPopover} rounded-xl border border-border bg-popover p-1.5 shadow-2xl shadow-black/60`;

/** What controls need to know about the draft. */
export const DraftColors = createContext<() => ThemeColors>(() => BUILTIN_THEMES[0]!.colors);

export const tokenLabel = (tok: { key: string; label: string }) =>
  t(`themeEditor.tokens.${tok.key}.label`, { defaultValue: tok.label });

const focusRing = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

export const EdButton: Component<
  JSX.ButtonHTMLAttributes<HTMLButtonElement> & { tone?: 'primary' | 'plain' | 'quiet' | 'danger'; icon?: string }
> = (props) => {
  const [local, rest] = splitProps(props, ['tone', 'icon', 'class', 'children']);
  const tone = () =>
    local.tone === 'primary'
      ? 'bg-primary text-primary-foreground hover:bg-primary-hover'
      : local.tone === 'quiet'
        ? 'text-muted-foreground hover:bg-accent hover:text-foreground'
        : local.tone === 'danger'
          ? 'text-status-dnd hover:bg-destructive/15'
          : 'border border-border bg-secondary text-secondary-foreground hover:bg-accent';
  return (
    <button
      type="button"
      {...rest}
      class={`inline-flex min-h-8 cursor-pointer items-center justify-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${focusRing} ${tone()} ${local.class ?? ''}`}
    >
      <Show when={local.icon}>
        <Icon class={`fa-solid ${local.icon} size-3.5 shrink-0`} aria-hidden="true" />
      </Show>
      {local.children}
    </button>
  );
};

export const EdIconButton: Component<JSX.ButtonHTMLAttributes<HTMLButtonElement> & { icon: string; label: string; active?: boolean }> = (props) => (
  <button
    type="button"
    aria-label={props.label}
    aria-pressed={props.active}
    disabled={props.disabled}
    onClick={props.onClick}
    class={`inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-md transition-colors disabled:cursor-not-allowed disabled:opacity-35 max-md:size-10 ${focusRing} ${
      props.active ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-accent hover:text-foreground'
    } ${props.class ?? ''}`}
  >
    <Icon class={`fa-solid ${props.icon} size-4`} aria-hidden="true" />
  </button>
);

/** A row of choices, one of them on. */
export function EdSegment<T extends string>(props: {
  label: string;
  value: T | undefined;
  options: { id: T; label: string }[];
  onChange: (v: T) => void;
  class?: string;
}): JSX.Element {
  return (
    <div role="group" aria-label={props.label} class={`flex gap-0.5 rounded-lg bg-background/70 p-0.5 ${props.class ?? ''}`}>
      <For each={props.options}>
        {(o) => (
          <button
            type="button"
            aria-pressed={props.value === o.id}
            onClick={() => props.onChange(o.id)}
            class={`min-h-7 min-w-0 flex-1 cursor-pointer truncate rounded-md px-2 text-xs font-medium transition-colors max-md:min-h-9 ${focusRing} ${
              props.value === o.id ? 'bg-accent text-foreground' : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            {o.label}
          </button>
        )}
      </For>
    </div>
  );
}

/** Name on the left, control on the right, and a way back once it has been changed. */
export const EdRow: Component<{ label: string; set?: boolean; onReset?: () => void; children: JSX.Element; for?: string }> = (props) => (
  <div class="flex min-h-8 items-center gap-2">
    <label for={props.for} class={`w-24 shrink-0 text-xs leading-tight ${props.set ? 'font-medium text-foreground' : 'text-muted-foreground'}`}>
      {props.label}
    </label>
    <div class="flex min-w-0 flex-1 items-center gap-2">{props.children}</div>
    <button
      type="button"
      aria-label={t('themeEditor.resetNamed', { name: props.label })}
      class={`flex size-6 shrink-0 cursor-pointer items-center justify-center rounded text-muted-foreground transition-colors hover:bg-accent hover:text-foreground ${focusRing} ${
        props.set && props.onReset ? '' : 'invisible'
      }`}
      onClick={() => props.onReset?.()}
    >
      <Icon class="fa-solid fa-xmark size-3" aria-hidden="true" />
    </button>
  </div>
);

const fieldClass = `rounded-md border border-input bg-background px-2 text-xs text-foreground ${focusRing}`;

export const EdNumber: Component<{
  label: string;
  value: number | null;
  /** What the part has now, shown until the person sets something. */
  current?: number | null;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  onChange: (n: number | null) => void;
}> = (props) => {
  const id = createUniqueId();
  const shown = () => props.value ?? props.current ?? 0;
  const step = () => props.step ?? 1;
  const tidy = (n: number) => Number(n.toFixed(2));
  return (
    <EdRow label={props.label} set={props.value !== null} onReset={() => props.onChange(null)} for={id}>
      <input
        type="range"
        aria-label={props.label}
        min={props.min}
        max={props.max}
        step={step()}
        value={shown()}
        onInput={(e) => props.onChange(tidy(Number(e.currentTarget.value)))}
        class="h-1 min-w-0 flex-1 cursor-pointer"
        style={{ 'accent-color': 'var(--color-primary)', opacity: props.value === null ? '0.55' : '1' }}
      />
      <div class="relative shrink-0">
        <input
          id={id}
          type="number"
          step={step()}
          value={tidy(shown())}
          onChange={(e) => {
            const n = Number(e.currentTarget.value);
            if (e.currentTarget.value === '' || Number.isNaN(n)) props.onChange(null);
            // Typing may go past the slider's end, but not below zero where that means nothing.
            else props.onChange(tidy(Math.max(props.min < 0 ? -999 : 0, Math.min(9999, n))));
          }}
          class={`${fieldClass} h-7 w-[4.25rem] pe-6 tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none ${props.value === null ? 'opacity-60' : ''}`}
        />
        <span class="pointer-events-none absolute inset-y-0 end-1.5 flex items-center text-[10px] text-muted-foreground">{props.unit ?? 'px'}</span>
      </div>
    </EdRow>
  );
};

export const EdSelect: Component<{
  label: string;
  value: string;
  options: { id: string; label: string }[];
  onChange: (v: string) => void;
}> = (props) => {
  const id = createUniqueId();
  return (
    <EdRow label={props.label} set={props.value !== ''} onReset={() => props.onChange('')} for={id}>
      <select id={id} class={`${fieldClass} h-8 w-full cursor-pointer`} value={props.value} onChange={(e) => props.onChange(e.currentTarget.value)}>
        <option value="">{t('themeEditor.unchanged')}</option>
        <For each={props.options}>{(o) => <option value={o.id} selected={props.value === o.id}>{o.label}</option>}</For>
      </select>
    </EdRow>
  );
};

/** One number for every side, or four when unlinked. */
export const EdSides: Component<{
  label: string;
  value: [number, number, number, number] | null;
  current?: [number, number, number, number] | null;
  names: [string, string, string, string];
  min: number;
  max: number;
  onChange: (v: [number, number, number, number] | null) => void;
}> = (props) => {
  const shown = () => props.value ?? props.current ?? [0, 0, 0, 0];
  const mixed = () => shown().some((x) => x !== shown()[0]);
  const [split, setSplit] = createSignal(false);
  const open = () => split() || (props.value !== null && mixed());
  return (
    <div>
      <div class="flex items-center">
        <div class="min-w-0 flex-1">
          <EdNumber
            label={props.label}
            value={props.value ? shown()[0]! : null}
            current={shown()[0]!}
            min={props.min}
            max={props.max}
            onChange={(n) => props.onChange(n === null ? null : [n, n, n, n])}
          />
        </div>
      </div>
      <button
        type="button"
        class={`ms-24 cursor-pointer rounded ps-2 text-[11px] text-muted-foreground hover:text-foreground hover:underline ${focusRing}`}
        aria-expanded={open()}
        onClick={() => {
          if (open() && mixed()) props.onChange([shown()[0]!, shown()[0]!, shown()[0]!, shown()[0]!]);
          setSplit(!open());
        }}
      >
        {open() ? t('themeEditor.sidesTogether') : t('themeEditor.sidesEach')}
      </button>
      <Show when={open()}>
        <div class="mt-1 grid grid-cols-4 gap-1.5">
          <For each={[0, 1, 2, 3] as const}>
            {(i) => (
              <label class="block min-w-0">
                <input
                  type="number"
                  value={shown()[i]}
                  onChange={(e) => {
                    const next = [...shown()] as [number, number, number, number];
                    next[i] = Math.max(-999, Math.min(9999, Math.round(Number(e.currentTarget.value) || 0)));
                    props.onChange(next);
                  }}
                  class={`${fieldClass} h-7 w-full text-center tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none`}
                />
                <span class="mt-0.5 block truncate text-center text-[10px] text-muted-foreground">{props.names[i]}</span>
              </label>
            )}
          </For>
        </div>
      </Show>
    </div>
  );
};

const checker = 'repeating-conic-gradient(#8a8f99 0% 25%, #5b606b 0% 50%) 50% / 8px 8px';

/** Turn whatever colour text the browser reports into something the picker can start from. */
function hexFromCss(css: string | undefined): { hex: string; alpha: number } | null {
  const m = /^rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?\)$/.exec(css ?? '');
  if (!m) return null;
  const hex = `#${[m[1], m[2], m[3]].map((n) => Number(n).toString(16).padStart(2, '0')).join('')}`;
  return { hex, alpha: m[4] === undefined ? 100 : Math.round(Number(m[4]) * 100) };
}

/** Pick a colour: one of the theme's (keeps following it) or any other, with opacity. */
export const PaintEditor: Component<{ label: string; value: Paint; onChange: (p: Paint) => void }> = (props) => {
  const colors = useContext(DraftColors);
  const [hint, setHint] = createSignal('');
  const tokenOf = (cssVar: string) => THEME_TOKENS.find((tok) => tok.cssVar === cssVar);
  const hex = () => {
    const tok = tokenOf(props.value.token);
    return tok ? colors()[tok.key] : props.value.hex;
  };
  const caption = () => {
    const tok = tokenOf(props.value.token);
    return hint() || (tok ? t('themeEditor.followsColor', { name: tokenLabel(tok) }) : t('themeEditor.fixedColor'));
  };
  return (
    <div class="space-y-2 rounded-lg bg-background/50 p-2">
      <div class="flex flex-wrap gap-1" role="group" aria-label={t('themeEditor.themeColors')}>
        <For each={THEME_TOKENS}>
          {(tok) => (
            <button
              type="button"
              aria-label={tokenLabel(tok)}
              aria-pressed={props.value.token === tok.cssVar}
              onPointerEnter={() => setHint(tokenLabel(tok))}
              onPointerLeave={() => setHint('')}
              onClick={() => props.onChange({ ...props.value, token: tok.cssVar, alpha: props.value.alpha || 100 })}
              class={`size-6 cursor-pointer rounded-md border border-white/15 max-md:size-8 ${focusRing} ${
                props.value.token === tok.cssVar ? 'ring-2 ring-primary ring-offset-1 ring-offset-card' : ''
              }`}
              style={{ background: colors()[tok.key] }}
            />
          )}
        </For>
      </div>
      <div class="flex items-center gap-2">
        <ColorPicker
          compact
          label={props.label}
          value={hex()}
          onChange={(v) => props.onChange({ token: '', hex: v, alpha: props.value.alpha || 100 })}
          panelClass={editorPanelClass}
          panelStyle={editorVars}
        />
        <span class="min-w-0 flex-1 truncate text-[11px] text-muted-foreground">{caption()}</span>
      </div>
      <EdNumber
        label={t('themeEditor.props.opacity')}
        value={props.value.alpha}
        min={0}
        max={100}
        unit="%"
        onChange={(n) => props.onChange({ ...props.value, alpha: Math.max(0, Math.min(100, n ?? 100)) })}
      />
    </div>
  );
};

/** A colour row that opens into PaintEditor. */
export const PaintField: Component<{
  label: string;
  value: Paint | null;
  /** The computed colour, as the browser writes it. */
  current?: string;
  onChange: (p: Paint | null) => void;
}> = (props) => {
  const [open, setOpen] = createSignal(false);
  const start = (): Paint => {
    if (props.value) return props.value;
    const now = hexFromCss(props.current);
    return now && now.alpha > 0 ? { token: '', ...now } : { token: '--color-primary', hex: '#000000', alpha: 100 };
  };
  const colors = useContext(DraftColors);
  return (
    <div class="space-y-1.5">
      <EdRow
        label={props.label}
        set={!!props.value}
        onReset={() => {
          setOpen(false);
          props.onChange(null);
        }}
      >
        <button
          type="button"
          aria-expanded={open()}
          aria-label={t('themeEditor.colorFor', { name: props.label })}
          onClick={() => setOpen((o) => !o)}
          class={`relative h-7 w-full cursor-pointer overflow-hidden rounded-md border border-input ${focusRing}`}
          style={{ background: checker }}
        >
          <span
            class="absolute inset-0"
            style={{ ...themeVars(colors()), background: props.value ? paintCss(props.value) : (props.current ?? 'transparent') }}
          />
        </button>
      </EdRow>
      <Show when={open()}>
        <PaintEditor label={props.label} value={start()} onChange={(p) => props.onChange(p)} />
      </Show>
    </div>
  );
};

/** A collapsible group of controls; the dot says something in it has been changed. */
export const EdSection: Component<{ title: string; changed: boolean; open?: boolean; children: JSX.Element }> = (props) => {
  // eslint-disable-next-line solid/reactivity -- only the starting state
  const [open, setOpen] = createSignal(props.open ?? props.changed);
  return (
    <section class="border-t border-border/70">
      <h3>
        <button
          type="button"
          aria-expanded={open()}
          onClick={() => setOpen((o) => !o)}
          class={`flex w-full cursor-pointer items-center gap-2 py-2.5 text-start text-[13px] font-semibold text-foreground ${focusRing}`}
        >
          <Icon class={`fa-solid ${open() ? 'fa-chevron-down' : 'fa-chevron-right rtl:rotate-180'} size-3 text-muted-foreground`} aria-hidden="true" />
          {props.title}
          <Show when={props.changed}>
            <span class="size-1.5 rounded-full bg-primary" aria-label={t('themeEditor.changed')} role="img" />
          </Show>
        </button>
      </h3>
      <Show when={open()}>
        <div class="space-y-2 pb-3.5">{props.children}</div>
      </Show>
    </section>
  );
};

export const edTextArea = `block w-full resize-y rounded-lg border border-input bg-background px-2.5 py-2 font-mono text-xs leading-relaxed text-foreground placeholder:text-muted-foreground/60 ${focusRing}`;
export const edTextInput = `h-9 w-full rounded-lg border border-input bg-background px-2.5 text-sm text-foreground placeholder:text-muted-foreground ${focusRing}`;
