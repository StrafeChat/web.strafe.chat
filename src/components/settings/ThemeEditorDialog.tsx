import { Icon } from '../ui/Icon';
import type { Component } from 'solid-js';
import { createEffect, createSignal, For, Show, on, onCleanup } from 'solid-js';
import { createStore } from 'solid-js/store';
import { ResponsiveDialog } from '../ui/ResponsiveDialog';
import { Button } from '../ui/Button';
import { Input } from '../ui/Input';
import { Tabs } from '../ui/Tabs';
import { Textarea } from '../ui/Textarea';
import { ColorPicker } from '../ui/ColorPicker';
import {
  THEME_TOKENS,
  THEME_TOKEN_GROUPS,
  exportTheme,
  isHexColor,
  normalizeHex,
  type ThemeDefinition,
  type ThemeTokenKey,
} from '../../theme/themes';
import { THEME_CSS_MAX, checkThemeCss, downloadThemeCss, parseThemeCss, themeCssProblemText, themeToCss } from '../../theme/themeCss';
import { newCustomThemeId, saveCustomTheme, setPreviewTheme } from '../../stores/appearance';
import { appDialogActions, appSectionLabel, zLayer } from '../../theme/appChrome';
import { t } from '../../i18n';

function tokenLabel(tok: { key: string; label: string }): string {
  return t(`themeEditor.tokens.${tok.key}.label`, { defaultValue: tok.label });
}
function tokenHint(tok: { key: string; hint: string }): string {
  return t(`themeEditor.tokens.${tok.key}.hint`, { defaultValue: tok.hint });
}

/** Variables beyond the colour tokens that a theme's CSS can set or read. */
const EXTRA_VARS = ['--radius-sm … --radius-3xl', '--font-sans', '--font-brand', '--space-message-group'];
/** Attributes on <html> a theme can key styles on. */
const HOOKS = ['html[data-theme="dark" | "light"]', 'html[data-density="compact" | "spacious"]', 'html.reduce-motion', 'html.no-glass'];

export interface ThemeEditorDialogProps {
  open: boolean;
  /** Theme to start from. When it is a custom theme it's edited in place; a built-in is duplicated. */
  base: ThemeDefinition | null;
  onClose: () => void;
}

/**
 * Create / edit a custom theme. Every change is previewed live on the whole app (via the
 * appearance store's previewTheme) and reverted on cancel.
 */
export const ThemeEditorDialog: Component<ThemeEditorDialogProps> = (props) => {
  const [draft, setDraft] = createStore<ThemeDefinition>({
    id: '',
    name: '',
    appearance: 'dark',
    colors: { ...THEME_TOKENS.reduce((acc, tok) => ({ ...acc, [tok.key]: '#000000' }), {} as ThemeDefinition['colors']) },
  });
  const [hexDrafts, setHexDrafts] = createStore<Record<string, string>>({});
  const [importOpen, setImportOpen] = createSignal(false);
  const [importText, setImportText] = createSignal('');
  const [importError, setImportError] = createSignal('');
  const [copied, setCopied] = createSignal<'' | 'json' | 'css'>('');
  const [section, setSection] = createSignal<'colors' | 'css'>('colors');
  const [showVars, setShowVars] = createSignal(false);
  let fileInput: HTMLInputElement | undefined;
  const cssProblem = () => (draft.css ? checkThemeCss(draft.css) : null);

  const isEditingCustom = () => !!props.base && !props.base.builtin;

  // Seed the draft each time the dialog opens.
  createEffect(
    on(
      () => props.open,
      (open) => {
        if (!open) return;
        const base = props.base;
        const editing = base && !base.builtin;
        setDraft({
          id: editing ? base.id : newCustomThemeId(),
          name: editing ? base.name : base ? t('themeEditor.copyName', { name: base.name }) : t('themeEditor.defaultName'),
          appearance: base?.appearance ?? 'dark',
          colors: { ...(base?.colors ?? draft.colors) },
          css: base?.css ?? '',
          // Editing someone's installed theme keeps its credit; a copy is the person's own.
          source: editing ? base.source : undefined,
        });
        setSection('colors');
        setShowVars(false);
        setHexDrafts({});
        setImportOpen(false);
        setImportText('');
        setImportError('');
      }
    )
  );

  // Live preview while open; clear it when the dialog closes or unmounts.
  createEffect(() => {
    if (!props.open) {
      setPreviewTheme(null);
      return;
    }
    setPreviewTheme({
      id: draft.id,
      name: draft.name,
      appearance: draft.appearance,
      colors: { ...draft.colors },
      css: draft.css,
    });
  });
  onCleanup(() => setPreviewTheme(null));

  function setColor(key: ThemeTokenKey, value: string) {
    setDraft('colors', key, normalizeHex(value));
  }

  function hexValue(key: ThemeTokenKey): string {
    return hexDrafts[key] ?? draft.colors[key];
  }

  function onHexInput(key: ThemeTokenKey, raw: string) {
    setHexDrafts(key, raw);
    if (isHexColor(raw)) setColor(key, raw);
  }

  function onHexBlur(key: ThemeTokenKey) {
    setHexDrafts(key, undefined as unknown as string);
  }

  function onPickerColor(key: ThemeTokenKey, value: string) {
    setHexDrafts(key, undefined as unknown as string);
    setColor(key, value);
  }

  function resetToBase() {
    if (!props.base) return;
    setDraft('colors', { ...props.base.colors });
    setDraft('appearance', props.base.appearance);
    setDraft('css', props.base.css ?? '');
    setHexDrafts({});
  }

  function handleSave() {
    saveCustomTheme({
      id: draft.id,
      name: draft.name,
      appearance: draft.appearance,
      colors: { ...draft.colors },
      css: draft.css?.trim() || undefined,
      source: draft.source,
    });
    props.onClose();
  }

  const snapshot = (): ThemeDefinition => ({
    id: draft.id,
    name: draft.name,
    appearance: draft.appearance,
    colors: { ...draft.colors },
    css: draft.css?.trim() || undefined,
    source: draft.source,
  });

  async function copyAs(kind: 'json' | 'css') {
    try {
      await navigator.clipboard.writeText(kind === 'css' ? themeToCss(snapshot()) : exportTheme(snapshot()));
      setCopied(kind);
      setTimeout(() => setCopied(''), 1500);
    } catch {
      return;
    }
  }

  /** Load a theme file (CSS, or the older JSON) into the editor. */
  function loadText(text: string): boolean {
    const res = parseThemeCss(text, draft.colors);
    if (!res.ok) {
      setImportError(res.error);
      setImportOpen(true);
      return false;
    }
    setImportError('');
    setDraft('name', res.theme.name);
    setDraft('appearance', res.theme.appearance);
    setDraft('colors', { ...res.theme.colors });
    setDraft('css', res.theme.css ?? '');
    setHexDrafts({});
    return true;
  }

  function applyImport() {
    if (!loadText(importText())) return;
    setImportOpen(false);
    setImportText('');
  }

  async function onFile(file: File | undefined) {
    if (!file) return;
    if (file.size > THEME_CSS_MAX + 20_000) {
      setImportError(themeCssProblemText('too_long'));
      setImportOpen(true);
      return;
    }
    if (loadText(await file.text())) setImportOpen(false);
  }

  return (
    <Show when={props.open}>
        <ResponsiveDialog
          size="lg"
          zClass={zLayer.modalStacked}
          onClose={props.onClose}
          title={isEditingCustom() ? t('themeEditor.editTitle') : t('themeEditor.createTitle')}
          description={t('themeEditor.description')}
        >
          <div class="space-y-5">
            <div class="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
              <Input
                label={t('common.name')}
                value={draft.name}
                maxLength={60}
                onInput={(e) => setDraft('name', e.currentTarget.value)}
                placeholder={t('themeEditor.defaultName')}
              />
              <div class="space-y-1.5">
                <span class="block text-sm font-medium text-foreground">{t('themeEditor.mode')}</span>
                <Tabs
                  size="md"
                  aria-label={t('themeEditor.mode')}
                  value={draft.appearance}
                  onChange={(v) => setDraft('appearance', v)}
                  items={[
                    { id: 'dark', label: t('settings.appearance.theme.dark') },
                    { id: 'light', label: t('settings.appearance.theme.light') },
                  ]}
                />
              </div>
            </div>

            <Tabs
              size="sm"
              aria-label={t('themeEditor.sections')}
              value={section()}
              onChange={setSection}
              items={[
                { id: 'colors', label: t('themeEditor.colorsTab') },
                { id: 'css', label: t('themeEditor.cssTab') },
              ]}
            />

            <Show when={section() === 'css'}>
              <div class="space-y-3" data-theme-css-editor>
                <p class="text-xs text-muted-foreground">{t('themeEditor.cssIntro')}</p>
                <Textarea
                  rows={12}
                  value={draft.css ?? ''}
                  spellcheck={false}
                  dir="ltr"
                  onInput={(e) => setDraft('css', e.currentTarget.value)}
                  placeholder={':root {\n  --radius-lg: 4px;\n}\n[data-theme="dark"] .message:hover {\n  background: var(--color-accent);\n}'}
                  class="font-mono text-xs"
                  error={cssProblem() ? themeCssProblemText(cssProblem()!) : undefined}
                />
                <button type="button" class="text-xs font-medium text-primary hover:underline" onClick={() => setShowVars((v) => !v)} aria-expanded={showVars()}>
                  <Icon class={`fa-solid ${showVars() ? 'fa-chevron-down' : 'fa-chevron-right'} text-[10px]`} aria-hidden="true" /> {t('themeEditor.varsTitle')}
                </button>
                <Show when={showVars()}>
                  <div class="space-y-2 rounded-xl border border-border/70 bg-card/20 p-3 text-xs" dir="ltr">
                    <p class="text-muted-foreground">{t('themeEditor.varsIntro')}</p>
                    <div class="grid gap-x-4 gap-y-1 sm:grid-cols-2">
                      <For each={THEME_TOKENS}>
                        {(tk) => (
                          <div class="flex items-center gap-2">
                            <span class="size-3 shrink-0 rounded-sm border border-border" style={{ 'background-color': draft.colors[tk.key] }} />
                            <code class="truncate font-mono text-foreground">{tk.cssVar}</code>
                          </div>
                        )}
                      </For>
                      <For each={EXTRA_VARS}>
                        {(v) => <code class="truncate font-mono text-foreground">{v}</code>}
                      </For>
                    </div>
                    <p class="text-muted-foreground">{t('themeEditor.hooksIntro')}</p>
                    <ul class="space-y-0.5 font-mono text-foreground">
                      <For each={HOOKS}>{(h) => <li>{h}</li>}</For>
                    </ul>
                  </div>
                </Show>
              </div>
            </Show>

            <Show when={section() === 'colors'}>
            <For each={THEME_TOKEN_GROUPS}>
              {(group) => (
                <div>
                  <p class={`mb-2 ${appSectionLabel}`}>{t(`themeEditor.groups.${group}`, { defaultValue: group })}</p>
                  <div class="space-y-1 rounded-xl border border-border/70 bg-card/20 p-1.5">
                    <For each={THEME_TOKENS.filter((tok) => tok.group === group)}>
                      {(tk) => (
                        <div class="flex items-center gap-3 rounded-lg px-2 py-1.5 hover:bg-muted/20">
                          <ColorPicker
                            compact
                            label={t('themeEditor.colorFor', { name: tokenLabel(tk) })}
                            value={draft.colors[tk.key]}
                            onChange={(hex) => onPickerColor(tk.key, hex)}
                          />
                          <div class="min-w-0 flex-1">
                            <p class="text-sm font-medium text-foreground">{tokenLabel(tk)}</p>
                            <p class="truncate text-[11px] text-muted-foreground">{tokenHint(tk)}</p>
                          </div>
                          <input
                            type="text"
                            value={hexValue(tk.key)}
                            onInput={(e) => onHexInput(tk.key, e.currentTarget.value)}
                            onBlur={() => onHexBlur(tk.key)}
                            spellcheck={false}
                            aria-label={t('themeEditor.hexFor', { name: tokenLabel(tk) })}
                            class={`h-8 w-24 shrink-0 rounded-lg border bg-background/80 px-2 font-mono text-xs text-foreground transition-colors focus:border-ring/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                              hexDrafts[tk.key] != null && !isHexColor(hexDrafts[tk.key]!) ? 'border-destructive' : 'border-input'
                            }`}
                          />
                        </div>
                      )}
                    </For>
                  </div>
                </div>
              )}
            </For>
            </Show>

            <div class="rounded-xl border border-border/70 bg-card/20 p-3">
              <div class="flex flex-wrap items-center gap-2">
                <Button size="sm" variant="outline" onClick={() => setImportOpen((o) => !o)}>
                  <Icon class="fa-solid fa-paste text-xs" aria-hidden="true" />
                  {t('themeEditor.importPaste')}
                </Button>
                <Button size="sm" variant="outline" onClick={() => fileInput?.click()}>
                  <Icon class="fa-solid fa-file-import text-xs" aria-hidden="true" />
                  {t('themeEditor.importFile')}
                </Button>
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
                <Button size="sm" variant="outline" onClick={() => downloadThemeCss(snapshot())} disabled={!!cssProblem()}>
                  <Icon class="fa-solid fa-download text-xs" aria-hidden="true" />
                  {t('themeEditor.downloadCss')}
                </Button>
                <Button size="sm" variant="outline" onClick={() => void copyAs('css')} disabled={!!cssProblem()}>
                  <Icon class={`fa-solid ${copied() === 'css' ? 'fa-check' : 'fa-copy'} text-xs`} aria-hidden="true" />
                  {copied() === 'css' ? t('common.copied') : t('themeEditor.copyCss')}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => void copyAs('json')}>
                  <Icon class={`fa-solid ${copied() === 'json' ? 'fa-check' : 'fa-code'} text-xs`} aria-hidden="true" />
                  {copied() === 'json' ? t('common.copied') : t('themeEditor.copyJson')}
                </Button>
                <Show when={props.base}>
                  <Button size="sm" variant="ghost" class="ms-auto" onClick={resetToBase}>
                    {t('themeEditor.resetTo', { name: props.base!.name })}
                  </Button>
                </Show>
              </div>
              <Show when={importOpen()}>
                <div class="mt-3 space-y-2">
                  <Textarea
                    rows={5}
                    value={importText()}
                    onInput={(e) => {
                      setImportText(e.currentTarget.value);
                      setImportError('');
                    }}
                    placeholder={'/*! strafe-theme\n name: …\n appearance: dark\n*/\n:root {\n  --color-primary: #509b6b;\n}'}
                    class="font-mono text-xs"
                    error={importError() || undefined}
                  />
                  <div class="flex justify-end">
                    <Button size="sm" onClick={applyImport} disabled={!importText().trim()}>
                      {t('themeEditor.loadIntoEditor')}
                    </Button>
                  </div>
                </div>
              </Show>
            </div>
          </div>

          <div class={`${appDialogActions} mt-5`}>
            <Button variant="outline" onClick={props.onClose}>
              {t('common.cancel')}
            </Button>
            <Button onClick={handleSave} disabled={!draft.name.trim() || !!cssProblem()}>
              {isEditingCustom() ? t('common.saveChanges') : t('themeEditor.saveTheme')}
            </Button>
          </div>
        </ResponsiveDialog>
    </Show>
  );
};
