import type { Component } from 'solid-js';
import { For, Show, createSignal, createUniqueId } from 'solid-js';
import { fieldLabelClass } from './ui/Input';
import { Textarea } from './ui/Textarea';
import { Icon } from './ui/Icon';
import { EmojiPicker } from './emoji/EmojiPicker';
import { ProfileBio } from './ProfileBio';
import { inputMaxLength, profileTextLength, SPACE_PROFILE_LIMITS, spaceProfileFieldError } from '../lib/spaceProfileLimits';
import { t } from '../i18n';

/** Account, bot and space profiles share editing, rune counts and live rendering. */
export const ProfileBioEditor: Component<{
  value: string;
  onValueChange: (value: string) => void;
  label?: string;
  id?: string;
  disabled?: boolean;
}> = (props) => {
  let textarea: HTMLTextAreaElement | undefined;
  const [pickerOpen, setPickerOpen] = createSignal(false);
  const hintId = createUniqueId();
  const inputId = createUniqueId();
  const controls = [
    { key: 'bold', icon: 'fa-bold', before: '**', after: '**' },
    { key: 'italic', icon: 'fa-italic', before: '*', after: '*' },
    { key: 'heading', icon: 'fa-heading', before: '\n## ', after: '\n' },
    { key: 'list', icon: 'fa-list-ul', before: '\n- ', after: '\n' },
    { key: 'quote', icon: 'fa-quote-left', before: '\n> ', after: '\n' },
    { key: 'link', icon: 'fa-link', before: '[', after: '](https://example.com)' },
    { key: 'code', icon: 'fa-code', before: '\n```\n', after: '\n```\n' },
    { key: 'math', icon: 'fa-square-root-variable', before: '\n$$\n', after: '\n$$\n', sample: 'E = mc^2' },
    { key: 'details', icon: 'fa-chevron-down', before: '\n<details>\n<summary>', after: '</summary>\n\n</details>\n' },
    { key: 'table', icon: 'fa-table', before: '\n| ', after: ' |\n| --- |\n| … |\n' },
  ];
  function insert(before: string, after: string, sample?: string, replace = false) {
    if (!textarea || props.disabled) return;
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const selected = replace ? (sample ?? '') : props.value.slice(start, end) || sample || t('settings.profile.bioFormatting.text');
    const next = props.value.slice(0, start) + before + selected + after + props.value.slice(end);
    // Toolbar insertions obey the same cap as a typed/pasted draft.
    if (profileTextLength(next) > SPACE_PROFILE_LIMITS.bio) return;
    props.onValueChange(next);
    queueMicrotask(() => {
      textarea?.focus();
      textarea?.setSelectionRange(start + before.length, start + before.length + selected.length);
    });
  }
  return (
    <div class="min-w-0 space-y-3" data-bio-editor>
      <label for={props.id ?? inputId} class={fieldLabelClass}>{props.label ?? t('settings.profile.bio')}</label>
      <div class="flex flex-wrap gap-1 rounded-xl border border-border/60 bg-background/30 p-1.5" role="toolbar" aria-label={t('settings.profile.bioFormatting.title')}>
        <button type="button" title={t('composer.emoji')} aria-label={t('composer.emoji')} aria-expanded={pickerOpen()} disabled={props.disabled}
          onMouseDown={(e) => e.preventDefault()} onClick={() => setPickerOpen(!pickerOpen())}
          class="flex size-11 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 md:size-9">
          <Icon class="fa-solid fa-face-smile text-lg md:text-base" />
        </button>
        <For each={controls}>{(control) => (
          <button type="button" title={t(`settings.profile.bioFormatting.${control.key}`)} aria-label={t(`settings.profile.bioFormatting.${control.key}`)}
            disabled={props.disabled} onMouseDown={(e) => e.preventDefault()} onClick={() => insert(control.before, control.after, control.sample)}
            class="flex size-11 items-center justify-center md:size-9 rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50">
            <Icon class={`fa-solid ${control.icon} text-lg md:text-base`} />
          </button>
        )}</For>
      </div>
      <Show when={pickerOpen() && !props.disabled}>
        <div class="h-[22rem] w-full max-w-sm overflow-hidden rounded-xl border border-border" role="region" aria-label={t('emoji.picker.title')}
          onKeyDown={(event) => {
            if (event.key !== 'Escape') return;
            event.preventDefault();
            event.stopPropagation();
            setPickerOpen(false);
            textarea?.focus();
          }}>
          <EmojiPicker embedded onClose={() => setPickerOpen(false)} onPick={(pick) => {
            const text = pick.custom ? `<${pick.custom.animated ? 'a' : ''}:${pick.custom.name}:${pick.custom.id}>` : pick.unicode;
            insert('', '', text, true);
            setPickerOpen(false);
          }} />
        </div>
      </Show>
      <Textarea ref={(el) => { textarea = el; }} id={props.id ?? inputId}
        value={props.value} onInput={(e) => props.onValueChange(e.currentTarget.value)} disabled={props.disabled}
        maxLength={inputMaxLength('bio')} rows={12} class="min-h-[280px] border-border bg-background/60 font-mono text-sm"
        placeholder={t('settings.profile.bioPlaceholder')} aria-describedby={hintId}
        error={spaceProfileFieldError('bio', props.value) ? t('errors.api.bioTooLong') : undefined} />
      <div id={hintId} class="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <p class="min-w-0 flex-1 basis-64">{t('settings.profile.bioHint')}</p>
        <span class="shrink-0 tabular-nums" aria-live="polite">{profileTextLength(props.value)} / {SPACE_PROFILE_LIMITS.bio}</span>
      </div>
      <details class="rounded-xl border border-border/60 bg-background/30 px-3 py-2 text-xs text-muted-foreground">
        <summary class="cursor-pointer font-medium text-foreground">{t('settings.profile.bioFormatting.help')}</summary>
        <p class="mt-2 leading-relaxed">{t('settings.profile.bioFormatting.guide')}</p>
        <pre class="mt-2 overflow-x-auto whitespace-pre-wrap rounded-lg bg-muted/50 p-3" dir="ltr">{`**${t('settings.profile.bioFormatting.bold')}** · *${t('settings.profile.bioFormatting.italic')}* · ~~…~~\n# …\n- …\n> …\n[…](https://example.com)\n\`…\` · $x^2$ · $$E = mc^2$$\n<u>…</u> <mark>…</mark> <sub>…</sub> <sup>…</sup>\n<details><summary>…</summary>…</details>`}</pre>
      </details>
      <ProfileBio bio={props.value} preview />
    </div>
  );
};
