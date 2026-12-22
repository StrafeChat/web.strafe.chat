import type { Component } from 'solid-js';
import { batch, createEffect, createMemo, createSignal, For, on, onCleanup, onMount, Show, untrack } from 'solid-js';
import { Portal } from 'solid-js/web';
import { Icon } from '../ui/Icon';
import { ColorPicker } from '../ui/ColorPicker';
import {
  BUILTIN_THEMES,
  THEME_TOKENS,
  THEME_TOKEN_GROUPS,
  exportTheme,
  isHexColor,
  normalizeHex,
  type ThemeColors,
  type ThemeDefinition,
  type ThemeTokenKey,
} from '../../theme/themes';
import {
  THEME_CSS_MAX,
  checkThemeCss,
  downloadThemeCss,
  parseThemeCss,
  themeCssProblemText,
  themeToCss,
} from '../../theme/themeCss';
import { hasPartStyle, joinThemeCss, splitThemeCss, type PartStyle, type PartStyles } from '../../theme/partStyles';
import { EDITOR_UI_ATTR, PART_GROUPS, THEME_PARTS, elementsOf, partById, partsAround, type PartState, type ThemePart } from '../../theme/parts';
import { newCustomThemeId, saveCustomTheme, setPreviewTheme } from '../../stores/appearance';
import { closeThemeEditor, themeEditorSession } from '../../stores/themeEditor';
import { openUserSettings } from '../../stores/userSettingsModal';
import { zLayer } from '../../theme/appChrome';
import { t } from '../../i18n';
import {
  DraftColors,
  EdButton,
  EdIconButton,
  EdSegment,
  edTextArea,
  edTextInput,
  editorPanelClass,
  editorVars,
  tokenLabel,
} from './editorUi';
import { PartInspector } from './PartInspector';
import { PartPicker } from './PartPicker';
import { PartSample, hasSample } from './PartSample';

/** The theme being edited, with its CSS taken apart: the parts block, and the rest by hand. */
interface Draft {
  id: string;
  name: string;
  appearance: 'dark' | 'light';
  colors: ThemeColors;
  parts: PartStyles;
  own: string;
  source?: ThemeDefinition['source'];
}

type Tab = 'parts' | 'colors' | 'css' | 'theme';

const WIDTH = 380;
/** Below this the app keeps its full width and the editor floats over one side of it. */
const DOCK_MIN = 1180;
const SIDE_KEY = 'strafe_theme_editor_side';
const HISTORY_MAX = 200;
/** Changes to one control closer together than this are one undo step. */
const MERGE_MS = 700;
/** Room kept for everything else when a picture is squeezed into a theme. */
const CSS_SPARE = 12_000;

const EXTRA_VARS = ['--radius-sm … --radius-3xl', '--font-sans', '--font-brand', '--space-message-group'];
const HOOKS = ['html[data-theme="dark" | "light"]', 'html[data-density="compact" | "spacious"]', 'html.reduce-motion', 'html.no-glass'];

const partLabel = (part: ThemePart) => t(`themeEditor.parts.${part.id}`);
const isMac = typeof navigator !== 'undefined' && /Mac|iP(hone|ad)/.test(navigator.platform);

function draftOf(base: ThemeDefinition | null): Draft {
  const editing = !!base && !base.builtin;
  const { styles, own } = splitThemeCss(base?.css);
  return {
    id: editing ? base.id : newCustomThemeId(),
    name: editing ? base.name : base ? t('themeEditor.copyName', { name: base.name }) : t('themeEditor.defaultName'),
    appearance: base?.appearance ?? 'dark',
    colors: { ...(base ?? BUILTIN_THEMES[0]!).colors },
    parts: styles,
    own,
    // Editing someone's installed theme keeps its credit; a copy is the person's own.
    source: editing ? base.source : undefined,
  };
}

const themeOf = (d: Draft): ThemeDefinition => ({
  id: d.id,
  name: d.name,
  appearance: d.appearance,
  colors: { ...d.colors },
  css: joinThemeCss(d.parts, d.own) || undefined,
  source: d.source,
});

const Panel: Component<{ base: ThemeDefinition | null }> = (props) => {
  /* ---------------------------------------------------------------- the draft and its history */
  // eslint-disable-next-line solid/reactivity -- the session's starting point; a new session remounts this
  const [draft, setDraft] = createSignal<Draft>(draftOf(props.base));
  const [saved, setSaved] = createSignal(untrack(draft));
  const [past, setPast] = createSignal<Draft[]>([]);
  const [future, setFuture] = createSignal<Draft[]>([]);
  let lastKey = '';
  let lastAt = 0;

  function change(next: Partial<Draft>, key: string) {
    const now = Date.now();
    const merge = key !== '' && key === lastKey && now - lastAt < MERGE_MS;
    lastKey = key;
    lastAt = now;
    batch(() => {
      if (!merge) setPast((p) => [...p.slice(-HISTORY_MAX), draft()]);
      setFuture([]);
      setDraft((d) => ({ ...d, ...next }));
    });
  }
  function step(from: () => Draft[], setFrom: (v: Draft[]) => void, to: () => Draft[], setTo: (v: Draft[]) => void) {
    const target = from()[from().length - 1];
    if (!target) return;
    lastKey = '';
    batch(() => {
      setFrom(from().slice(0, -1));
      setTo([...to(), draft()]);
      setDraft(target);
    });
  }
  const undo = () => step(past, setPast, future, setFuture);
  const redo = () => step(future, setFuture, past, setPast);
  const dirty = () => draft() !== saved();

  const theme = createMemo(() => themeOf(draft()));
  const problem = createMemo(() => (theme().css ? checkThemeCss(theme().css!) : null));
  const imageBudget = () => THEME_CSS_MAX - CSS_SPARE - new TextEncoder().encode(theme().css ?? '').length;

  /* ----------------------------------------------------------------- showing it in the app */
  const [comparing, setComparing] = createSignal(false);
  /** Bumped a frame after the app has repainted, so controls re-read the real values. */
  const [painted, setPainted] = createSignal(0);
  createEffect(() => {
    const next = comparing() ? null : theme();
    // One application per frame however fast a slider moves.
    let after = 0;
    const raf = requestAnimationFrame(() => {
      setPreviewTheme(next);
      after = requestAnimationFrame(() => setPainted((n) => n + 1));
    });
    onCleanup(() => {
      cancelAnimationFrame(raf);
      cancelAnimationFrame(after);
    });
  });
  onCleanup(() => setPreviewTheme(null));

  /* --------------------------------------------------------------------------- the window */
  const [side, setSide] = createSignal<'left' | 'right'>(localStorage.getItem(SIDE_KEY) === 'left' ? 'left' : 'right');
  const [small, setSmall] = createSignal(false);
  const [width, setWidth] = createSignal(window.innerWidth);
  const phone = () => width() < 768;
  const onResize = () => setWidth(window.innerWidth);
  window.addEventListener('resize', onResize);
  onCleanup(() => window.removeEventListener('resize', onResize));
  createEffect(() => {
    const root = document.documentElement;
    const docked = !small() && width() >= DOCK_MIN;
    root.style.setProperty('--theme-editor-width', `${WIDTH}px`);
    root.classList.toggle('theme-editor-left', docked && side() === 'left');
    root.classList.toggle('theme-editor-right', docked && side() === 'right');
    // Everything that measures itself (the message list, popovers) hears about the new width.
    window.dispatchEvent(new Event('resize'));
  });
  onCleanup(() => {
    const root = document.documentElement;
    root.classList.remove('theme-editor-left', 'theme-editor-right');
    root.style.removeProperty('--theme-editor-width');
    window.dispatchEvent(new Event('resize'));
  });

  /* ---------------------------------------------------------------------------- the parts */
  const [tab, setTab] = createSignal<Tab>('parts');
  const [partId, setPartId] = createSignal<string | null>(null);
  const [state, setState] = createSignal<PartState>('base');
  const [around, setAround] = createSignal<ThemePart[]>([]);
  const [picked, setPicked] = createSignal<Element | null>(null);
  const [picking, setPicking] = createSignal(false);
  const [hovered, setHovered] = createSignal<ThemePart | null>(null);
  const [query, setQuery] = createSignal('');
  const [clip, setClip] = createSignal<PartStyle | null>(null);
  const part = () => partById(partId() ?? '') ?? null;
  const styleOf = (id: string): PartStyle => draft().parts[id] ?? {};
  let body: HTMLDivElement | undefined;

  function openPart(id: string, el: Element | null, inside: ThemePart[]) {
    batch(() => {
      setTab('parts');
      setPartId(id);
      setState('base');
      setPicked(el);
      setAround(inside);
      setHovered(null);
      setSmall(false);
    });
    if (body) body.scrollTop = 0;
  }
  function choose(p: ThemePart) {
    const el = elementsOf(p, 1)[0] ?? null;
    openPart(p.id, el, partsAround(el).map((a) => a.part));
  }

  /** The element the controls read current values from. */
  const live = createMemo<CSSStyleDeclaration | null>(
    () => {
      painted();
      const p = part();
      if (!p) return null;
      const was = picked();
      const el = was?.isConnected && was.matches(p.selector) ? was : elementsOf(p, 1)[0];
      return el ? getComputedStyle(el) : null;
    },
    null,
    { equals: false }
  );

  function setPart(id: string, style: PartStyle | null, key: string) {
    const parts = { ...draft().parts };
    if (hasPartStyle(style ?? undefined)) parts[id] = style!;
    else delete parts[id];
    change({ parts }, key);
  }
  function changeDecls(diff: Record<string, string | null>, key: string) {
    const id = partId();
    if (!id) return;
    const decls = { ...(styleOf(id)[state()] ?? {}) };
    for (const [k, v] of Object.entries(diff)) {
      if (v === null || v === '') delete decls[k];
      else decls[k] = v;
    }
    setPart(id, { ...styleOf(id), [state()]: decls }, `${id}.${state()}.${key}`);
  }

  // Which parts can be seen right now: the list marks the rest. Polled, because the app is live.
  const [onScreen, setOnScreen] = createSignal<Set<string>>(new Set());
  const scan = () => setOnScreen(new Set(THEME_PARTS.filter((p) => elementsOf(p, 1).length > 0).map((p) => p.id)));
  scan();
  const scanner = setInterval(scan, 1200);
  onCleanup(() => clearInterval(scanner));

  const groups = createMemo(() => {
    const q = query().trim().toLowerCase();
    return PART_GROUPS.map((group) => ({
      group,
      parts: THEME_PARTS.filter((p) => p.group === group && (!q || partLabel(p).toLowerCase().includes(q) || p.selector.includes(q))),
    })).filter((g) => g.parts.length > 0);
  });
  const editedCount = () => Object.keys(draft().parts).length;

  /* ------------------------------------------------------------------- colours, CSS, files */
  const [hexDrafts, setHexDrafts] = createSignal<Partial<Record<ThemeTokenKey, string>>>({});
  const setColor = (key: ThemeTokenKey, value: string) =>
    change({ colors: { ...draft().colors, [key]: normalizeHex(value) } }, `color.${key}`);
  const [showVars, setShowVars] = createSignal(false);
  const [importText, setImportText] = createSignal('');
  const [importError, setImportError] = createSignal('');
  const [copied, setCopied] = createSignal<'css' | 'json' | ''>('');
  let fileInput: HTMLInputElement | undefined;

  function loadText(text: string) {
    const res = parseThemeCss(text, draft().colors);
    if (!res.ok) {
      setImportError(res.error);
      return;
    }
    const { styles, own } = splitThemeCss(res.theme.css);
    change({ name: res.theme.name, appearance: res.theme.appearance, colors: { ...res.theme.colors }, parts: styles, own }, '');
    setImportError('');
    setImportText('');
  }
  async function onFile(file: File | undefined) {
    if (!file) return;
    if (file.size > THEME_CSS_MAX + 20_000) setImportError(themeCssProblemText('too_long'));
    else loadText(await file.text());
  }
  async function copyAs(kind: 'json' | 'css') {
    try {
      await navigator.clipboard.writeText(kind === 'css' ? themeToCss(theme()) : exportTheme(theme()));
      setCopied(kind);
      setTimeout(() => setCopied(''), 1500);
    } catch {
      return;
    }
  }
  function resetToBase() {
    const b = props.base;
    if (!b) return;
    const { styles, own } = splitThemeCss(b.css);
    change({ colors: { ...b.colors }, appearance: b.appearance, parts: styles, own }, '');
  }

  /* --------------------------------------------------------------------------- save, close */
  const [asking, setAsking] = createSignal(false);
  const canSave = () => !!draft().name.trim() && !problem();
  function save() {
    if (!canSave()) return;
    saveCustomTheme(theme());
    setSaved(draft());
    setAsking(false);
  }
  function leave() {
    closeThemeEditor();
    openUserSettings('appearance');
  }
  const close = () => (dirty() ? setAsking(true) : leave());

  let panel: HTMLElement | undefined;
  const onKey = (e: KeyboardEvent) => {
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.shiftKey && e.code === 'KeyE') {
      e.preventDefault();
      e.stopImmediatePropagation();
      setPicking((p) => !p);
      return;
    }
    if (!(e.target instanceof Element) || !panel?.contains(e.target)) return;
    // Only the app's: Escape in here must not close a dialog open behind the editor.
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopImmediatePropagation();
      setAsking(false);
      return;
    }
    const typing = e.target.matches('textarea, input:not([type="range"])');
    if (!mod || typing) return;
    const key = e.key.toLowerCase();
    if (key === 'z' || key === 'y') {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (key === 'y' || e.shiftKey) redo();
      else undo();
    }
  };
  const onLeavePage = (e: BeforeUnloadEvent) => {
    if (dirty()) e.preventDefault();
  };
  onMount(() => {
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('beforeunload', onLeavePage);
    panel?.focus({ preventScroll: true });
    onCleanup(() => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('beforeunload', onLeavePage);
    });
  });
  createEffect(on(tab, () => { if (body) body.scrollTop = 0; }, { defer: true }));

  const stateOptions = () =>
    (['base', ...(part()?.states ?? [])] as PartState[]).map((id) => ({
      id,
      label: `${t(`themeEditor.states.${id}`)}${Object.keys(styleOf(partId()!)[id] ?? {}).length ? ' •' : ''}`,
    }));

  const PartList = () => (
    <div class="space-y-4">
      <p class="text-xs leading-relaxed text-muted-foreground">
        {t('themeEditor.partsIntro', { keys: isMac ? '⌘⇧E' : 'Ctrl+Shift+E' })}
      </p>
      <input
        type="search"
        class={edTextInput}
        value={query()}
        placeholder={t('themeEditor.searchParts')}
        aria-label={t('themeEditor.searchParts')}
        onInput={(e) => setQuery(e.currentTarget.value)}
      />
      <For each={groups()} fallback={<p class="text-xs text-muted-foreground">{t('themeEditor.noParts')}</p>}>
        {(g) => (
          <section>
            <h3 class="mb-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{t(`themeEditor.partGroups.${g.group}`)}</h3>
            <ul class="overflow-hidden rounded-lg border border-border/70 bg-background/40">
              <For each={g.parts}>
                {(p) => (
                  <li>
                    <button
                      type="button"
                      data-part-row={p.id}
                      class="flex min-h-8 w-full cursor-pointer items-center gap-2 px-2.5 py-1 text-start text-[13px] transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring max-md:min-h-11"
                      onPointerEnter={(e) => e.pointerType !== 'touch' && setHovered(p)}
                      onPointerLeave={() => setHovered(null)}
                      onClick={() => choose(p)}
                    >
                      <span class={`min-w-0 flex-1 truncate ${onScreen().has(p.id) ? 'text-foreground' : 'text-muted-foreground/70'}`}>{partLabel(p)}</span>
                      <Show when={hasPartStyle(draft().parts[p.id])}>
                        <span class="size-1.5 shrink-0 rounded-full bg-primary" role="img" aria-label={t('themeEditor.changed')} />
                      </Show>
                      <Icon class="fa-solid fa-chevron-right size-3 shrink-0 text-muted-foreground/60 rtl:rotate-180" aria-hidden="true" />
                    </button>
                  </li>
                )}
              </For>
            </ul>
          </section>
        )}
      </For>
    </div>
  );

  const PartView: Component<{ part: ThemePart }> = (view) => (
    <div>
      <div class="flex items-center gap-1">
        <EdIconButton icon="fa-arrow-left rtl:rotate-180" label={t('themeEditor.allParts')} class="-ms-2" onClick={() => setPartId(null)} />
        <h2 class="min-w-0 flex-1 truncate text-[15px] font-semibold">{partLabel(view.part)}</h2>
        <EdIconButton icon="fa-copy" label={t('themeEditor.copyStyle')} disabled={!hasPartStyle(styleOf(view.part.id))} onClick={() => setClip(styleOf(view.part.id))} />
        <EdIconButton
          icon="fa-paste"
          label={t('themeEditor.pasteStyle')}
          disabled={!clip()}
          onClick={() => {
            const from = clip();
            if (!from) return;
            // Only the states this part has.
            const allowed = ['base', ...(view.part.states ?? [])];
            setPart(view.part.id, Object.fromEntries(Object.entries(from).filter(([k]) => allowed.includes(k))), '');
          }}
        />
        <EdIconButton icon="fa-trash" label={t('themeEditor.resetPart')} disabled={!hasPartStyle(styleOf(view.part.id))} onClick={() => setPart(view.part.id, null, '')} />
      </div>
      <Show when={around().length > 1}>
        <nav aria-label={t('themeEditor.inside')} class="mb-1 flex flex-wrap items-center gap-1 text-[11px] text-muted-foreground">
          <span>{t('themeEditor.inside')}</span>
          <For each={around()}>
            {(a) => (
              <button
                type="button"
                aria-current={a.id === view.part.id ? 'true' : undefined}
                class={`cursor-pointer rounded px-1.5 py-0.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                  a.id === view.part.id ? 'bg-primary/20 text-foreground' : 'bg-background/60 hover:bg-accent hover:text-foreground'
                }`}
                onPointerEnter={() => setHovered(a)}
                onPointerLeave={() => setHovered(null)}
                onClick={() => openPart(a.id, elementsOf(a, 1)[0] ?? null, around())}
              >
                {partLabel(a)}
              </button>
            )}
          </For>
        </nav>
      </Show>
      <Show when={!onScreen().has(view.part.id)}>
        <p class="mb-2 mt-1 text-xs text-muted-foreground">{t(hasSample(view.part.id) ? 'themeEditor.offScreenSample' : 'themeEditor.offScreen')}</p>
        <PartSample id={view.part.id} colors={draft().colors} />
      </Show>
      <Show when={view.part.states?.length}>
        <EdSegment class="my-2" label={t('themeEditor.stateLabel')} value={state()} onChange={setState} options={stateOptions()} />
      </Show>
      {/* Keyed: a control's own open/closed state and typed text belong to one part and state. */}
      <Show when={`${view.part.id}.${state()}`} keyed>
        {(_) => (
          <PartInspector
            part={view.part}
            state={state()}
            decls={styleOf(view.part.id)[state()] ?? {}}
            live={live()}
            imageBudget={imageBudget}
            onChange={changeDecls}
          />
        )}
      </Show>
    </div>
  );

  const ColorsView = () => (
    <div class="space-y-4">
      <For each={THEME_TOKEN_GROUPS}>
        {(group) => (
          <section>
            <h3 class="mb-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              {t(`themeEditor.groups.${group}`, { defaultValue: group })}
            </h3>
            <div class="rounded-lg border border-border/70 bg-background/40 p-1">
              <For each={THEME_TOKENS.filter((tok) => tok.group === group)}>
                {(tk) => (
                  <div class="flex items-center gap-2.5 rounded-md px-1.5 py-1 hover:bg-accent/40">
                    <ColorPicker
                      compact
                      label={t('themeEditor.colorFor', { name: tokenLabel(tk) })}
                      value={draft().colors[tk.key]}
                      onChange={(hex) => {
                        setHexDrafts((h) => ({ ...h, [tk.key]: undefined }));
                        setColor(tk.key, hex);
                      }}
                      panelClass={editorPanelClass}
                      panelStyle={editorVars}
                    />
                    <div class="min-w-0 flex-1">
                      <p class="truncate text-[13px] font-medium leading-tight">{tokenLabel(tk)}</p>
                      <p class="truncate text-[11px] text-muted-foreground">{t(`themeEditor.tokens.${tk.key}.hint`, { defaultValue: tk.hint })}</p>
                    </div>
                    <input
                      type="text"
                      dir="ltr"
                      spellcheck={false}
                      value={hexDrafts()[tk.key] ?? draft().colors[tk.key]}
                      aria-label={t('themeEditor.hexFor', { name: tokenLabel(tk) })}
                      aria-invalid={hexDrafts()[tk.key] !== undefined && !isHexColor(hexDrafts()[tk.key])}
                      onInput={(e) => {
                        const raw = e.currentTarget.value;
                        setHexDrafts((h) => ({ ...h, [tk.key]: raw }));
                        if (isHexColor(raw)) setColor(tk.key, raw);
                      }}
                      onBlur={() => setHexDrafts((h) => ({ ...h, [tk.key]: undefined }))}
                      class="h-7 w-[4.75rem] shrink-0 rounded-md border border-input bg-background px-1.5 font-mono text-[11px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-invalid:border-destructive"
                    />
                  </div>
                )}
              </For>
            </div>
          </section>
        )}
      </For>
    </div>
  );

  const CssView = () => (
    <div class="space-y-3">
      <p class="text-xs leading-relaxed text-muted-foreground">{t('themeEditor.cssIntro')}</p>
      <textarea
        rows={16}
        dir="ltr"
        spellcheck={false}
        aria-label={t('themeEditor.cssTab')}
        class={edTextArea}
        value={draft().own}
        onInput={(e) => change({ own: e.currentTarget.value }, 'css')}
        placeholder={'.app-message:hover .app-avatar {\n  rotate: -6deg;\n}'}
      />
      <button
        type="button"
        class="cursor-pointer rounded text-xs font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        aria-expanded={showVars()}
        onClick={() => setShowVars((v) => !v)}
      >
        {t('themeEditor.varsTitle')}
      </button>
      <Show when={showVars()}>
        <div class="space-y-2 rounded-lg border border-border/70 bg-background/40 p-2.5 text-[11px]">
          <p class="text-muted-foreground">{t('themeEditor.partClassesIntro')}</p>
          <ul class="space-y-0.5 font-mono" dir="ltr">
            <For each={THEME_PARTS}>{(p) => <li class="truncate">{p.selector}</li>}</For>
          </ul>
          <p class="text-muted-foreground">{t('themeEditor.varsIntro')}</p>
          <ul class="space-y-0.5 font-mono" dir="ltr">
            <For each={THEME_TOKENS}>{(tk) => <li class="truncate">{tk.cssVar}</li>}</For>
            <For each={EXTRA_VARS}>{(v) => <li class="truncate">{v}</li>}</For>
          </ul>
          <p class="text-muted-foreground">{t('themeEditor.hooksIntro')}</p>
          <ul class="space-y-0.5 font-mono" dir="ltr">
            <For each={HOOKS}>{(h) => <li class="truncate">{h}</li>}</For>
          </ul>
        </div>
      </Show>
    </div>
  );

  const ThemeView = () => (
    <div class="space-y-5">
      <label class="block space-y-1.5">
        <span class="text-xs font-medium">{t('common.name')}</span>
        <input
          type="text"
          maxLength={60}
          class={edTextInput}
          value={draft().name}
          placeholder={t('themeEditor.defaultName')}
          onInput={(e) => change({ name: e.currentTarget.value }, 'name')}
        />
      </label>
      <div class="space-y-1.5">
        <span class="block text-xs font-medium">{t('themeEditor.mode')}</span>
        <EdSegment
          label={t('themeEditor.mode')}
          value={draft().appearance}
          onChange={(appearance) => change({ appearance }, '')}
          options={[
            { id: 'dark', label: t('settings.appearance.theme.dark') },
            { id: 'light', label: t('settings.appearance.theme.light') },
          ]}
        />
      </div>
      <div class="space-y-2">
        <span class="block text-xs font-medium">{t('themeEditor.exportTitle')}</span>
        <div class="flex flex-wrap gap-2">
          <EdButton icon="fa-download" disabled={!!problem()} onClick={() => downloadThemeCss(theme())}>{t('themeEditor.downloadCss')}</EdButton>
          <EdButton icon={copied() === 'css' ? 'fa-check' : 'fa-copy'} disabled={!!problem()} onClick={() => void copyAs('css')}>
            {copied() === 'css' ? t('common.copied') : t('themeEditor.copyCss')}
          </EdButton>
          <EdButton icon={copied() === 'json' ? 'fa-check' : 'fa-code'} onClick={() => void copyAs('json')}>
            {copied() === 'json' ? t('common.copied') : t('themeEditor.copyJson')}
          </EdButton>
        </div>
      </div>
      <div class="space-y-2">
        <span class="block text-xs font-medium">{t('themeEditor.importTitle')}</span>
        <textarea
          rows={4}
          dir="ltr"
          spellcheck={false}
          aria-label={t('themeEditor.importPaste')}
          class={edTextArea}
          value={importText()}
          onInput={(e) => {
            setImportText(e.currentTarget.value);
            setImportError('');
          }}
          placeholder={'/*! strafe-theme\n name: …\n appearance: dark\n*/'}
        />
        <Show when={importError()}>
          <p class="text-xs text-status-dnd" role="alert">{importError()}</p>
        </Show>
        <div class="flex flex-wrap gap-2">
          <EdButton icon="fa-paste" disabled={!importText().trim()} onClick={() => loadText(importText())}>{t('themeEditor.loadIntoEditor')}</EdButton>
          <EdButton icon="fa-folder-open" onClick={() => fileInput?.click()}>{t('themeEditor.importFile')}</EdButton>
          <input
            ref={fileInput}
            type="file"
            accept=".css,.json,text/css,application/json"
            class="hidden"
            onChange={(e) => {
              void onFile(e.currentTarget.files?.[0]);
              e.currentTarget.value = '';
            }}
          />
        </div>
      </div>
      <div class="flex flex-wrap gap-2 border-t border-border/70 pt-4">
        <EdButton icon="fa-eraser" tone="danger" disabled={!editedCount()} onClick={() => change({ parts: {} }, '')}>{t('themeEditor.resetAllParts')}</EdButton>
        <Show when={props.base}>
          {(b) => <EdButton icon="fa-rotate-left" tone="danger" onClick={resetToBase}>{t('themeEditor.resetTo', { name: b().name })}</EdButton>}
        </Show>
      </div>
    </div>
  );

  const place = () =>
    phone()
      ? 'inset-x-0 bottom-0 h-[min(58dvh,34rem)] rounded-t-2xl border-t pb-[env(safe-area-inset-bottom)]'
      : `top-[var(--desktop-titlebar-height,0px)] bottom-0 ${side() === 'left' ? 'left-0 border-r' : 'right-0 border-l'}`;

  return (
    <DraftColors.Provider value={() => draft().colors}>
      <PartPicker
        active={picking()}
        highlight={hovered()}
        onCancel={() => setPicking(false)}
        onPick={(hits) => {
          setPicking(false);
          openPart(hits[0]!.part.id, hits[0]!.el, hits.map((h) => h.part));
        }}
      />
      <Portal>
        <Show
          when={!small()}
          fallback={
            <div
              {...{ [EDITOR_UI_ATTR]: '' }}
              class={`fixed bottom-20 flex items-center gap-1 rounded-xl border border-border bg-card p-1 shadow-2xl shadow-black/60 ${side() === 'left' ? 'left-4' : 'right-4'} ${zLayer.themeEditor}`}
              style={editorVars}
            >
              <EdIconButton icon="fa-expand" label={t('themeEditor.pick')} active={picking()} onClick={() => setPicking((p) => !p)} />
              <EdButton tone="quiet" icon="fa-palette" onClick={() => setSmall(false)}>{t('themeEditor.showEditor')}</EdButton>
            </div>
          }
        >
          <aside
            ref={panel}
            tabIndex={-1}
            {...{ [EDITOR_UI_ATTR]: '' }}
            data-theme-editor=""
            aria-label={t('themeEditor.title')}
            class={`fixed flex max-w-full flex-col border-border bg-card shadow-2xl shadow-black/50 outline-none ${place()} ${zLayer.themeEditor} ${picking() && phone() ? 'translate-y-[calc(100%-7rem)]' : ''} transition-transform`}
            style={{ ...editorVars, ...(phone() ? {} : { width: `${WIDTH}px` }) }}
          >
            <header class="shrink-0 border-b border-border px-3 pb-2 pt-2.5">
              <div class="flex items-center gap-0.5">
                <h1 class="min-w-0 flex-1 truncate ps-1 text-sm font-semibold">{draft().name.trim() || t('themeEditor.title')}</h1>
                <EdIconButton icon="fa-rotate-left" label={t('themeEditor.undo')} disabled={!past().length} onClick={undo} />
                <EdIconButton icon="fa-rotate-right" label={t('themeEditor.redo')} disabled={!future().length} onClick={redo} />
                <EdIconButton
                  icon={comparing() ? 'fa-eye-slash' : 'fa-eye'}
                  label={t('themeEditor.compare')}
                  active={comparing()}
                  onClick={() => setComparing((c) => !c)}
                />
                <Show when={!phone()}>
                  <EdIconButton
                    icon="fa-left-right"
                    label={t('themeEditor.otherSide')}
                    onClick={() => {
                      const next = side() === 'left' ? 'right' : 'left';
                      setSide(next);
                      localStorage.setItem(SIDE_KEY, next);
                    }}
                  />
                </Show>
                <EdIconButton icon="fa-minus" label={t('themeEditor.minimize')} onClick={() => setSmall(true)} />
                <EdIconButton icon="fa-xmark" label={t('common.close')} onClick={close} />
              </div>
              <EdButton
                tone={picking() ? 'primary' : 'plain'}
                icon="fa-expand"
                class="mt-2 w-full !min-h-9 !text-[13px]"
                aria-pressed={picking()}
                onClick={() => setPicking((p) => !p)}
                data-theme-pick=""
              >
                {picking() ? t('themeEditor.pickingHint') : t('themeEditor.pick')}
              </EdButton>
              <EdSegment
                class="mt-2"
                label={t('themeEditor.sections')}
                value={tab()}
                onChange={setTab}
                options={[
                  { id: 'parts', label: t('themeEditor.partsTab') },
                  { id: 'colors', label: t('themeEditor.colorsTab') },
                  { id: 'css', label: t('themeEditor.cssShort') },
                  { id: 'theme', label: t('themeEditor.themeTab') },
                ]}
              />
            </header>

            <div ref={body} class="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3">
              <Show when={tab() === 'parts'}>
                <Show when={part()} fallback={<PartList />}>{(p) => <PartView part={p()} />}</Show>
              </Show>
              <Show when={tab() === 'colors'}><ColorsView /></Show>
              <Show when={tab() === 'css'}><CssView /></Show>
              <Show when={tab() === 'theme'}><ThemeView /></Show>
            </div>

            <footer class="shrink-0 space-y-2 border-t border-border px-4 py-2.5">
              <Show when={problem()}>
                {(pr) => <p class="text-xs text-status-dnd" role="alert">{themeCssProblemText(pr())}</p>}
              </Show>
              <Show
                when={asking()}
                fallback={
                  <div class="flex items-center gap-2">
                    <span class="min-w-0 flex-1 truncate text-xs text-muted-foreground" aria-live="polite">
                      {dirty() ? t('themeEditor.unsaved') : past().length ? t('themeEditor.savedNow') : t('themeEditor.previewing')}
                    </span>
                    <EdButton tone="primary" class="!min-h-9 px-4" disabled={!canSave() || (!dirty() && !!props.base && !props.base.builtin)} onClick={save}>
                      {t('themeEditor.saveTheme')}
                    </EdButton>
                  </div>
                }
              >
                <p class="text-xs" role="alert">{t('themeEditor.discardQuestion')}</p>
                <div class="flex gap-2">
                  <EdButton class="flex-1" onClick={() => setAsking(false)}>{t('themeEditor.keepEditing')}</EdButton>
                  <EdButton class="flex-1" tone="danger" onClick={leave}>{t('themeEditor.discard')}</EdButton>
                  <EdButton
                    class="flex-1"
                    tone="primary"
                    disabled={!canSave()}
                    onClick={() => {
                      save();
                      leave();
                    }}
                  >
                    {t('common.save')}
                  </EdButton>
                </div>
              </Show>
            </footer>
          </aside>
        </Show>
      </Portal>
    </DraftColors.Provider>
  );
};

/** Mounted once at the root; a new session starts from a clean draft. */
export const ThemeEditor: Component = () => (
  <Show when={themeEditorSession()} keyed>
    {(s) => <Panel base={s.base} />}
  </Show>
);
