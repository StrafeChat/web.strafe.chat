import type { Component } from 'solid-js';
import { createEffect, createSignal, onCleanup, onMount, Show, untrack } from 'solid-js';
import { Portal } from 'solid-js/web';
import { settings } from '../../stores/settings';
import { t } from '../../i18n';
import { EDIT_HISTORY_DAYS } from '../../stores/editHistory';
import { returnSends } from '../../lib/touchInput';
import { appMenuPanel, zLayer } from '../../theme/appChrome';
import { createDraftCompletion, createEditDraft, DraftCompletionList, type EditMentions } from '../room/draftCompletion';
import { DraftHighlight } from '../room/DraftHighlight';

export interface MessageEditBoxProps {
  /** The message as it is stored, `<@id>` and all. */
  initialValue: string;
  /** The room's people, roles, rooms and emoji, to show and suggest their names. */
  mentions?: EditMentions;
  /** The new text, as it is stored. */
  onSave: (text: string) => void;
  onCancel: () => void;
  /** The space keeps what it said before, which the person changing it is told. */
  kept?: boolean;
  /** Why the last try to save it was refused. */
  error?: string;
}

/** Composer grows with the edited message up to this, then scrolls. */
const MAX_HEIGHT_PX = 320;
/** The tallest the suggestions get, and the space they keep from the field and the window. */
const MENU_HEIGHT_PX = 240;
const MENU_GAP_PX = 6;

/** Shared by the field and the coloured text behind it, so every glyph lines up. */
const TEXT = 'whitespace-pre-wrap break-words rounded-lg border px-3 py-2 text-sm leading-5';

/**
 * Inline message editor (Discord-style): the message text becomes a rounded, auto-growing
 * field that focuses itself on open with the caret at the end, and below it a small
 * "escape to cancel · enter to save" hint whose actions are clickable. Enter saves, Shift+Enter
 * newlines, Escape cancels. Mentions read and are suggested as in the composer. Autofocus is done
 * imperatively - the browser's `autofocus` attribute only fires on initial page load, not when
 * this is inserted on demand.
 */
export const MessageEditBox: Component<MessageEditBoxProps> = (props) => {
  let el: HTMLTextAreaElement | undefined;
  let mirrorEl: HTMLDivElement | undefined;
  const edit = createEditDraft(untrack(() => props.initialValue), () => props.mentions);
  const [value, setValue] = createSignal(edit.text);
  const [cursor, setCursor] = createSignal(edit.text.length);

  function grow() {
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight + 2, MAX_HEIGHT_PX)}px`;
    el.style.overflowY = el.scrollHeight > MAX_HEIGHT_PX ? 'auto' : 'hidden';
    if (mirrorEl) mirrorEl.scrollTop = el.scrollTop;
  }

  onMount(() => {
    if (!el) return;
    el.focus();
    const end = el.value.length;
    el.setSelectionRange(end, end);
    grow();
  });

  const completion = createDraftCompletion({
    draft: value,
    cursorPos: cursor,
    sources: () => props.mentions ?? {},
    catalog: () => edit.catalog(),
    onSelect: (candidate, state) => {
      const before = value().slice(0, state.queryStart) + candidate.insertText;
      setValue(before + value().slice(state.cursorEnd));
      setCursor(before.length);
      el?.focus();
      el?.setSelectionRange(before.length, before.length);
      grow();
    },
  });

  // The suggestions hang off the field from <body>, or the scrolling list would cut them off.
  // Over it where there is room for them, as over the composer, and under it otherwise.
  const [place, setPlace] = createSignal<Record<string, string> | null>(null);
  createEffect(() => {
    if (!completion.open()) return;
    const measure = () => {
      if (!el) return;
      const r = el.getBoundingClientRect();
      const above = r.top - MENU_GAP_PX * 2;
      const below = window.innerHeight - r.bottom - MENU_GAP_PX * 2;
      const over = above >= MENU_HEIGHT_PX || above >= below;
      setPlace({
        left: `${r.left}px`,
        width: `${r.width}px`,
        'max-height': `${Math.min(MENU_HEIGHT_PX, over ? above : below)}px`,
        ...(over ? { bottom: `${window.innerHeight - r.top + MENU_GAP_PX}px` } : { top: `${r.bottom + MENU_GAP_PX}px` }),
      });
    };
    measure();
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    onCleanup(() => {
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
    });
  });

  function save() {
    // Emptying the message or changing nothing is no edit.
    const text = value().trim() ? edit.toWire(value()) : null;
    if (text) props.onSave(text);
    else props.onCancel();
  }

  return (
    <div class="py-1">
      <div class="relative">
        <div aria-hidden="true" class="absolute inset-0 rounded-lg bg-background/70" />
        <div
          ref={(e) => (mirrorEl = e)}
          aria-hidden="true"
          class={`pointer-events-none absolute inset-0 overflow-hidden border-transparent text-foreground ${TEXT}`}
        >
          <DraftHighlight text={value()} catalog={edit.catalog()} />
        </div>
        <textarea
          ref={(e) => (el = e)}
          value={value()}
          rows={1}
          spellcheck={settings.spellcheck}
          placeholder={t('messages.editPlaceholder')}
          onInput={(e) => {
            setValue(e.currentTarget.value);
            setCursor(e.currentTarget.selectionStart);
            grow();
          }}
          onKeyDown={(e) => {
            // While an input method is composing, Enter commits its candidate and Escape cancels
            // it - neither is meant to save or throw away the edit. Safari reports that Enter as
            // keyCode 229 rather than isComposing.
            if (e.isComposing || e.keyCode === 229) return;
            if (completion.handleKey(e)) return;
            if (e.key === 'Escape') {
              e.preventDefault();
              props.onCancel();
            } else if (returnSends(e)) {
              // A phone's Return starts a new line; the Save link below saves.
              e.preventDefault();
              save();
            }
          }}
          onKeyUp={(e) => setCursor(e.currentTarget.selectionStart)}
          onClick={(e) => setCursor(e.currentTarget.selectionStart)}
          onScroll={(e) => {
            if (mirrorEl) mirrorEl.scrollTop = e.currentTarget.scrollTop;
          }}
          class={`relative block w-full resize-none overflow-hidden border-input bg-transparent text-transparent caret-foreground placeholder:text-muted-foreground outline-none transition-colors focus:border-ring/60 focus-visible:ring-2 focus-visible:ring-ring ${TEXT}`}
        />
      </div>
      <Show when={completion.open() && place()}>
        {(style) => (
          <Portal>
            <div class={`fixed overflow-y-auto ${zLayer.popover} ${appMenuPanel}`} style={style()} role="listbox" aria-label={t('composer.completionAria')}>
              <DraftCompletionList completion={completion} />
            </div>
          </Portal>
        )}
      </Show>
      <Show when={props.error}>
        <p class="mt-1 px-0.5 text-xs text-destructive" role="alert">{props.error}</p>
      </Show>
      <p class="mt-1 px-0.5 text-[11px] text-muted-foreground">
        {t('messages.editEscapeTo')}{' '}
        <button type="button" class="text-primary hover:underline" onClick={() => props.onCancel()}>
          {t('messages.editActionCancel')}
        </button>
        {' · '}
        {t('messages.editEnterTo')}{' '}
        <button type="button" class="text-primary hover:underline" onClick={save}>
          {t('messages.editActionSave')}
        </button>
      </p>
      <Show when={props.kept}>
        <p class="mt-0.5 px-0.5 text-[11px] text-muted-foreground" data-edits-kept>{t('editHistory.editing', { days: EDIT_HISTORY_DAYS })}</p>
      </Show>
    </div>
  );
};
