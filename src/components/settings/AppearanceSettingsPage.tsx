import { Icon } from '../ui/Icon';
import type { Component, JSX } from 'solid-js';
import { createMemo, createSignal, For, Show } from 'solid-js';
import { ageKeepsOut } from '../../stores/ageRestricted';
import {
  settings,
  setMessageCompact,
  setMembersPanelOpen,
  setLinkPreviewsInEncrypted,
  setBlurAgeRestricted,
  setBotEmbeds,
  type SettingsData,
} from '../../stores/settings';
import {
  allThemes,
  appearance,
  deleteCustomTheme,
  setCorners,
  setCustomCss,
  setCustomCssEnabled,
  setFont,
  setFontScale,
  setGlass,
  setThemeId,
  setUiDensity,
  setMessageGroupSpacing,
  MESSAGE_GROUP_SPACING_MIN,
  MESSAGE_GROUP_SPACING_MAX,
  type CornerStyle,
  type FontChoice,
  type FontScale,
  type UiDensity,
} from '../../stores/appearance';
import type { ThemeDefinition } from '../../theme/themes';
import { setEmojiProvider, setEmojiSkinTone, setExternalAvatars, setGifProvider, setTypingBelowComposer } from '../../stores/appearance';
import { EMOJI_ATTRIBUTIONS, EMOJI_PROVIDERS, getEmojiProvider, type EmojiProviderId } from '../../lib/emoji/providers';
import { GIF_PROVIDERS, type GifProviderId } from '../../lib/gif/providers';
import { SKIN_TONES } from '../../lib/emoji/data';
import { Emoji } from '../emoji/Emoji';
import { Toggle } from '../ui/Toggle';
import { Tabs } from '../ui/Tabs';
import { RangeField } from '../ui/RangeField';
import { MenuSelect } from '../ui/MenuSelect';
import { Button } from '../ui/Button';
import { IconButton } from '../ui/IconButton';
import { Textarea } from '../ui/Textarea';
import { openThemeEditor } from '../../stores/themeEditor';
import { closeUserSettings } from '../../stores/userSettingsModal';
import { ThemePreview } from '../themes/ThemePreview';
import { downloadThemeCss, parseThemeCss, THEME_CSS_MAX, themeCssProblemText } from '../../theme/themeCss';
import { newCustomThemeId, saveCustomTheme } from '../../stores/appearance';
import { confirmDialog } from '../../stores/confirmDialog';
import { settingsGroupFrame, settingsRowIcon, settingsRowShell, settingsSectionTitle } from './settingsChrome';
import { t } from '../../i18n';

const rowShell = settingsRowShell;
const rowIcon = settingsRowIcon;
const sectionTitle = settingsSectionTitle;

const SettingRow: Component<{ icon: string; title: string; description: string; control: JSX.Element }> = (props) => (
  <div class={rowShell}>
    <div class={rowIcon}>
      <Icon class={`fa-solid ${props.icon} text-sm`} aria-hidden="true" />
    </div>
    <div class="min-w-0 flex-1">
      <p class="text-[15px] font-semibold text-foreground">{props.title}</p>
      <p class="mt-0.5 text-xs leading-snug text-muted-foreground">{props.description}</p>
    </div>
    <div class="shrink-0">{props.control}</div>
  </div>
);

/**
 * The line under a theme's name. A built-in theme's blurb comes from the locale files by its
 * id, since themes.ts only carries the English; a built-in added without a key falls back to
 * that English rather than showing the key path. Custom themes have no blurb of their own.
 */
function themeKind(th: ThemeDefinition): string {
  if (th.source?.author) return t('discover.themes.by', { name: th.source.author });
  if (!th.builtin) return t('settings.appearance.theme.custom');
  return t(`settings.appearance.theme.descriptions.${th.id}`, {
    defaultValue: th.description ?? t('settings.appearance.theme.builtIn'),
  });
}

export const AppearanceSettingsPage: Component = () => {
  const [cssDraft, setCssDraft] = createSignal(appearance.customCss);

  const themes = createMemo(() => allThemes());
  const cssDirty = () => cssDraft() !== appearance.customCss;

  const [importError, setImportError] = createSignal('');
  let importInput: HTMLInputElement | undefined;

  /** Add a theme from a file (the CSS export, or the older JSON) and switch to it. */
  async function importThemeFile(file: File | undefined) {
    if (!file) return;
    setImportError('');
    if (file.size > THEME_CSS_MAX + 20_000) {
      setImportError(themeCssProblemText('too_long'));
      return;
    }
    const res = parseThemeCss(await file.text());
    if (!res.ok) {
      setImportError(res.error);
      return;
    }
    saveCustomTheme({ ...res.theme, id: newCustomThemeId() });
  }

  /** The editor sits beside the app, so Settings gets out of its way (and comes back after). */
  function openEditor(base: ThemeDefinition | null) {
    closeUserSettings();
    openThemeEditor(base);
  }

  function applyCss() {
    setCustomCss(cssDraft());
    if (cssDraft().trim() && !appearance.customCssEnabled) setCustomCssEnabled(true);
  }

  return (
    <div class="max-w-3xl space-y-8">
      <section class="space-y-3">
        <div class="flex items-center justify-between gap-3">
          <h3 class={sectionTitle}>{t('settings.appearance.theme.title')}</h3>
          <div class="flex gap-2">
            <Button size="sm" variant="ghost" onClick={() => importInput?.click()}>
              <Icon class="fa-solid fa-file-import text-xs" aria-hidden="true" />
              {t('settings.appearance.theme.import')}
            </Button>
            <input
              ref={importInput}
              type="file"
              accept=".css,.json,text/css,application/json"
              class="hidden"
              onChange={(e) => {
                void importThemeFile(e.currentTarget.files?.[0]);
                e.currentTarget.value = '';
              }}
            />
            <Button size="sm" variant="outline" onClick={() => openEditor(themes().find((th) => th.id === appearance.themeId) ?? null)}>
              <Icon class="fa-solid fa-plus text-xs" aria-hidden="true" />
              {t('settings.appearance.theme.create')}
            </Button>
          </div>
        </div>
        <p class="text-xs text-muted-foreground">{t('settings.appearance.theme.shareHint')}</p>
        <Show when={importError()}>
          <p class="text-sm text-destructive" role="alert">{importError()}</p>
        </Show>
        <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <For each={themes()}>
            {(th) => {
              const selected = () => appearance.themeId === th.id;
              return (
                <div class="group/theme relative">
                  <button
                    type="button"
                    class={`w-full rounded-2xl border p-2 text-start transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                      selected()
                        ? 'border-primary/60 bg-primary/10 ring-1 ring-inset ring-primary/40'
                        : 'border-border bg-muted/15 hover:bg-muted/30'
                    }`}
                    aria-pressed={selected()}
                    onClick={() => setThemeId(th.id)}
                  >
                    <ThemePreview colors={th.colors} badge={!!th.css} />
                    <div class="flex items-center gap-2 px-1 pb-0.5 pt-2.5">
                      <span class="min-w-0 flex-1">
                        <span class="block truncate text-sm font-semibold text-foreground">{th.name}</span>
                        <span class="block truncate text-[11px] text-muted-foreground">
                          {themeKind(th)} ·{' '}
                          {th.appearance === 'light' ? t('settings.appearance.theme.light') : t('settings.appearance.theme.dark')}
                        </span>
                      </span>
                      <Show when={selected()}>
                        <Icon class="fa-solid fa-circle-check text-primary" aria-hidden="true" />
                      </Show>
                    </div>
                  </button>
                  <div class="absolute end-3 top-3 flex gap-1 opacity-0 transition-opacity focus-within:opacity-100 group-hover/theme:opacity-100">
                    <IconButton
                      size="sm"
                      icon={th.builtin ? 'fa-solid fa-clone' : 'fa-solid fa-pen'}
                      label={th.builtin ? t('settings.appearance.theme.duplicate', { name: th.name }) : t('settings.appearance.theme.edit', { name: th.name })}
                      class="bg-black/45 text-white/90 backdrop-blur hover:bg-black/65 hover:text-white"
                      onClick={(e) => {
                        e.stopPropagation();
                        openEditor(th);
                      }}
                    />
                    <IconButton
                      size="sm"
                      icon="fa-solid fa-download"
                      label={t('settings.appearance.theme.download', { name: th.name })}
                      class="bg-black/45 text-white/90 backdrop-blur hover:bg-black/65 hover:text-white"
                      onClick={(e) => {
                        e.stopPropagation();
                        downloadThemeCss(th);
                      }}
                    />
                    <Show when={!th.builtin}>
                      <IconButton
                        size="sm"
                        tone="danger"
                        icon="fa-solid fa-trash"
                        label={t('settings.appearance.theme.delete', { name: th.name })}
                        class="bg-black/45 text-white/90 backdrop-blur hover:bg-black/65"
                        onClick={(e) => {
                          e.stopPropagation();
                          void confirmDialog({
                            title: t('settings.appearance.theme.deleteTitle'),
                            body: t('settings.appearance.theme.deleteConfirm', { name: th.name }),
                            confirmLabel: t('common.delete'),
                            tone: 'danger',
                            icon: 'fa-solid fa-trash',
                          }).then((ok) => {
                            if (ok) deleteCustomTheme(th.id);
                          });
                        }}
                      />
                    </Show>
                  </div>
                </div>
              );
            }}
          </For>
          <button
            type="button"
            class="flex min-h-[9.5rem] flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-border bg-transparent p-4 text-muted-foreground transition-colors hover:border-primary/50 hover:bg-muted/20 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            onClick={() => openEditor(themes().find((th) => th.id === appearance.themeId) ?? null)}
          >
            <span class="flex size-9 items-center justify-center rounded-full bg-muted/60">
              <Icon class="fa-solid fa-plus" aria-hidden="true" />
            </span>
            <span class="text-sm font-medium">{t('settings.appearance.theme.new')}</span>
            <span class="text-[11px]">{t('settings.appearance.theme.newHint')}</span>
          </button>
        </div>
      </section>

      <section class="space-y-3">
        <h3 class={sectionTitle}>{t('settings.appearance.styling')}</h3>
        <div class="space-y-2">
          <SettingRow
            icon="fa-font"
            title={t('settings.appearance.font.title')}
            description={t('settings.appearance.font.description')}
            control={
              <div class="w-40">
                <MenuSelect
                  value={appearance.font}
                  options={[
                    { value: 'system', label: t('settings.appearance.font.system') },
                    { value: 'inter', label: 'Inter' },
                    { value: 'outfit', label: 'Outfit' },
                  ]}
                  onValueChange={(v) => setFont(v as FontChoice)}
                  ariaLabel={t('settings.appearance.font.title')}
                />
              </div>
            }
          />
          <SettingRow
            icon="fa-text-height"
            title={t('settings.appearance.textSize.title')}
            description={t('settings.appearance.textSize.description')}
            control={
              <Tabs
                size="sm"
                aria-label={t('settings.appearance.textSize.title')}
                value={appearance.fontScale}
                onChange={(v) => setFontScale(v as FontScale)}
                items={[
                  { id: 'sm', label: t('settings.appearance.textSize.small') },
                  { id: 'md', label: t('settings.appearance.textSize.default') },
                  { id: 'lg', label: t('settings.appearance.textSize.large') },
                ]}
              />
            }
          />
          <SettingRow
            icon="fa-border-top-left"
            title={t('settings.appearance.corners.title')}
            description={t('settings.appearance.corners.description')}
            control={
              <Tabs
                size="sm"
                aria-label={t('settings.appearance.corners.title')}
                value={appearance.corners}
                onChange={(v) => setCorners(v as CornerStyle)}
                items={[
                  { id: 'sharp', label: t('settings.appearance.corners.sharp') },
                  { id: 'soft', label: t('settings.appearance.corners.soft') },
                  { id: 'round', label: t('settings.appearance.corners.round') },
                ]}
              />
            }
          />
          <SettingRow
            icon="fa-droplet"
            title={t('settings.appearance.glass.title')}
            description={t('settings.appearance.glass.description')}
            control={<Toggle label={t('settings.appearance.glass.title')} checked={appearance.glass} onChange={setGlass} />}
          />
        </div>
      </section>

      <section class="space-y-3">
        <h3 class={sectionTitle}>{t('settings.appearance.emoji.title')}</h3>
        <div class="space-y-2">
          <SettingRow
            icon="fa-face-smile"
            title={t('settings.appearance.emoji.style')}
            description={t(`emoji.providers.${getEmojiProvider(appearance.emojiProvider).id}`)}
            control={
              <div class="w-44">
                <MenuSelect
                  value={appearance.emojiProvider}
                  options={EMOJI_PROVIDERS.map((p) => ({ value: p.id, label: p.name }))}
                  onValueChange={(v) => setEmojiProvider(v as EmojiProviderId)}
                  ariaLabel={t('settings.appearance.emoji.style')}
                />
              </div>
            }
          />
          <div class={`${rowShell} justify-center gap-3 py-3`} aria-label={t('settings.appearance.emoji.preview')}>
            <For each={['😀', '👍', '❤️', '🎉', '🐢', '🏳️‍🌈', '👨‍👩‍👧']}>
              {(e) => (
                <span class="text-2xl leading-none">
                  <Emoji emoji={e} />
                </span>
              )}
            </For>
          </div>
          <p class="px-1 text-[11px] leading-relaxed text-muted-foreground">
            {t('settings.appearance.emoji.attribution')}{' '}
            <For each={EMOJI_ATTRIBUTIONS}>
              {(a, i) => (
                <>
                  <Show when={i() > 0}>{' · '}</Show>
                  <a
                    href={a.sourceUrl}
                    target="_blank"
                    rel="noreferrer"
                    class="text-foreground underline decoration-dotted underline-offset-2 hover:text-primary"
                  >
                    {a.name}
                  </a>{' '}
                  (
                  <a
                    href={a.licenseUrl}
                    target="_blank"
                    rel="noreferrer"
                    class="underline decoration-dotted underline-offset-2 hover:text-primary"
                  >
                    {a.license}
                  </a>
                  )
                </>
              )}
            </For>
          </p>
          <SettingRow
            icon="fa-hand"
            title={t('settings.appearance.emoji.skinTone')}
            description={t('settings.appearance.emoji.skinToneDescription')}
            control={
              <div class="flex items-center gap-1" role="radiogroup" aria-label={t('settings.appearance.emoji.skinTone')}>
                <For each={SKIN_TONES}>
                  {(tone) => (
                    <button
                      type="button"
                      role="radio"
                      aria-checked={appearance.emojiSkinTone === tone.tone}
                      title={t(`emoji.skinTones.${tone.tone}`)}
                      class={`size-7 rounded-full border-2 transition-transform hover:scale-110 ${
                        appearance.emojiSkinTone === tone.tone ? 'border-primary' : 'border-transparent'
                      }`}
                      style={{ 'background-color': tone.swatch }}
                      onClick={() => setEmojiSkinTone(tone.tone)}
                    />
                  )}
                </For>
              </div>
            }
          />
        </div>
      </section>

      <section class="space-y-3">
        <h3 class={sectionTitle}>{t('settings.appearance.density.title')}</h3>
        <div class="space-y-2">
          <SettingRow
            icon="fa-up-right-and-down-left-from-center"
            title={t('settings.appearance.density.uiDensity')}
            description={t('settings.appearance.density.uiDensityDescription')}
            control={
              <Tabs
                size="sm"
                aria-label={t('settings.appearance.density.uiDensity')}
                value={appearance.uiDensity}
                onChange={(v) => setUiDensity(v as UiDensity)}
                items={[
                  { id: 'compact', label: t('settings.appearance.density.compact') },
                  { id: 'default', label: t('settings.appearance.density.default') },
                  { id: 'spacious', label: t('settings.appearance.density.spacious') },
                ]}
              />
            }
          />
          <div class={settingsGroupFrame}>
            <RangeField
              label={t('settings.appearance.density.messageGroupSpacing')}
              min={MESSAGE_GROUP_SPACING_MIN}
              max={MESSAGE_GROUP_SPACING_MAX}
              value={appearance.messageGroupSpacing}
              valueLabel={`${appearance.messageGroupSpacing}px`}
              onChange={(v) => setMessageGroupSpacing(v)}
            />
            <p class="mt-1 text-xs leading-snug text-muted-foreground">
              {t('settings.appearance.density.messageGroupSpacingDescription')}
            </p>
          </div>
        </div>
      </section>

      <section class="space-y-3">
        <h3 class={sectionTitle}>{t('settings.appearance.chat.title')}</h3>
        <div class="space-y-2">
          <SettingRow
            icon="fa-compress"
            title={t('settings.appearance.chat.compact')}
            description={t('settings.appearance.chat.compactDescription')}
            control={
              <Toggle
                label={t('settings.appearance.chat.compact')}
                checked={!!settings.messageCompact}
                onChange={() => setMessageCompact(!settings.messageCompact)}
              />
            }
          />
          <SettingRow
            icon="fa-users"
            title={t('settings.appearance.chat.membersPanel')}
            description={t('settings.appearance.chat.membersPanelDescription')}
            control={
              <Toggle
                label={t('settings.appearance.chat.membersPanel')}
                checked={!!(settings as SettingsData).membersPanelOpen}
                onChange={() => setMembersPanelOpen(!(settings as SettingsData).membersPanelOpen)}
              />
            }
          />
          <SettingRow
            icon="fa-link"
            title={t('settings.appearance.chat.linkPreviewsEncrypted')}
            description={t('settings.appearance.chat.linkPreviewsEncryptedDescription')}
            control={
              <Toggle
                label={t('settings.appearance.chat.linkPreviewsEncrypted')}
                checked={!!(settings as SettingsData).linkPreviewsInEncrypted}
                onChange={(on) => setLinkPreviewsInEncrypted(on)}
              />
            }
          />
          <Show when={!ageKeepsOut()}>
            <SettingRow
              icon="fa-shield-halved"
              title={t('ageRestricted.blur')}
              description={t('ageRestricted.blurDescription')}
              control={
                <Toggle
                  label={t('ageRestricted.blur')}
                  checked={settings.blurAgeRestricted}
                  onChange={(on) => setBlurAgeRestricted(on)}
                />
              }
            />
          </Show>
          <SettingRow
            icon="fa-robot"
            title={t('settings.appearance.chat.botEmbeds')}
            description={t('settings.appearance.chat.botEmbedsDescription')}
            control={
              <Toggle
                label={t('settings.appearance.chat.botEmbeds')}
                checked={(settings as SettingsData).botEmbeds !== false}
                onChange={(on) => setBotEmbeds(on)}
              />
            }
          />
          <SettingRow
            icon="fa-bridge"
            title={t('settings.appearance.chat.externalAvatars')}
            description={t('settings.appearance.chat.externalAvatarsDescription')}
            control={
              <Toggle
                label={t('settings.appearance.chat.externalAvatars')}
                checked={appearance.externalAvatars}
                onChange={(on) => setExternalAvatars(on)}
              />
            }
          />
          <SettingRow
            icon="fa-keyboard"
            title={t('settings.appearance.chat.typingBelowComposer')}
            description={t('settings.appearance.chat.typingBelowComposerDescription')}
            control={
              <Toggle
                label={t('settings.appearance.chat.typingBelowComposer')}
                checked={appearance.typingBelowComposer}
                onChange={(on) => setTypingBelowComposer(on)}
              />
            }
          />
          <SettingRow
            icon="fa-film"
            title={t('settings.appearance.gif.title')}
            description={t('settings.appearance.gif.description')}
            control={
              <div class="w-40">
                <MenuSelect
                  value={appearance.gifProvider}
                  options={GIF_PROVIDERS.map((p) => ({ value: p.id, label: p.name }))}
                  onValueChange={(v) => setGifProvider(v as GifProviderId)}
                  ariaLabel={t('settings.appearance.gif.title')}
                />
              </div>
            }
          />
        </div>
      </section>

      <section class="space-y-3">
        <div class="flex items-center justify-between gap-3">
          <h3 class={sectionTitle}>{t('settings.appearance.css.title')}</h3>
          <div class="flex items-center gap-2">
            <span class="text-xs text-muted-foreground">{appearance.customCssEnabled ? t('common.enabled') : t('common.disabled')}</span>
            <Toggle label={t('settings.appearance.css.enable')} checked={appearance.customCssEnabled} onChange={setCustomCssEnabled} />
          </div>
        </div>
        <div class="space-y-3 rounded-xl border border-border bg-muted/20 px-4 py-4">
          <p class="text-xs leading-snug text-muted-foreground">
            {t('settings.appearance.css.helpBefore')}
            <code class="rounded bg-muted px-1 py-0.5 font-mono text-[11px] text-foreground">--color-primary</code>,{' '}
            <code class="rounded bg-muted px-1 py-0.5 font-mono text-[11px] text-foreground">--radius-lg</code>
            {t('settings.appearance.css.helpAfter')}
          </p>
          <Textarea
            rows={10}
            value={cssDraft()}
            onInput={(e) => setCssDraft(e.currentTarget.value)}
            spellcheck={false}
            placeholder={':root {\n  --color-primary: #7c5cff;\n}\n\n[data-msg-id]:hover {\n  outline: 1px solid var(--color-border);\n}'}
            class="min-h-[12rem] font-mono text-xs leading-relaxed"
            aria-label={t('settings.appearance.css.title')}
          />
          <div class="flex flex-wrap items-center gap-2">
            <Button size="sm" onClick={applyCss} disabled={!cssDirty()}>
              <Icon class="fa-solid fa-check text-xs" aria-hidden="true" />
              {t('common.apply')}
            </Button>
            <Button size="sm" variant="outline" onClick={() => setCssDraft(appearance.customCss)} disabled={!cssDirty()}>
              {t('common.discardChanges')}
            </Button>
            <Show when={appearance.customCss}>
              <Button
                size="sm"
                variant="ghost"
                class="ms-auto text-destructive hover:bg-destructive/10 hover:text-destructive"
                onClick={() => {
                  setCssDraft('');
                  setCustomCss('');
                }}
              >
                {t('common.clear')}
              </Button>
            </Show>
            <Show when={cssDirty()}>
              <span class="text-[11px] text-muted-foreground">{t('settings.appearance.css.unapplied')}</span>
            </Show>
          </div>
        </div>
      </section>
    </div>
  );
};
