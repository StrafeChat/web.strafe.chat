import { Icon } from '../ui/Icon';
import type { Component } from 'solid-js';
import { For, Show, createSignal, untrack } from 'solid-js';
import { createStore } from 'solid-js/store';
import {
  FORUM_LAYOUT_GALLERY,
  FORUM_LAYOUT_LIST,
  FORUM_SORT_ACTIVITY,
  FORUM_SORT_CREATION,
  MAX_FORUM_TAG_NAME,
  MAX_FORUM_TAGS,
  type ForumEmoji,
  type ForumSettings,
  type ForumTag,
} from '../../api/spaces';
import { EmojiPicker, type EmojiPick } from '../emoji/EmojiPicker';
import { Button } from '../ui/Button';
import { Checkbox } from '../ui/Checkbox';
import { Input } from '../ui/Input';
import { Select } from '../ui/Select';
import { ForumEmojiGlyph } from './ForumTagChip';
import { t } from '../../i18n';

const emojiFromPick = (pick: EmojiPick): ForumEmoji => (pick.custom ? { id: pick.custom.id } : { name: pick.unicode });

/** An emoji button that opens the picker in place (settings have room for it inline). */
const EmojiField: Component<{
  value?: ForumEmoji;
  spaceId: string;
  disabled?: boolean;
  label: string;
  onChange: (e: ForumEmoji | undefined) => void;
}> = (props) => {
  const [open, setOpen] = createSignal(false);
  return (
    <div class="relative">
      <div class="flex items-center gap-1">
        <button
          type="button"
          class="flex size-9 items-center justify-center rounded-lg border border-border bg-muted/20 text-muted-foreground hover:bg-muted/40"
          aria-label={props.label}
          data-tooltip={props.label}
          disabled={props.disabled}
          onClick={() => setOpen(!open())}
        >
          <Show when={props.value} fallback={<Icon class="fa-regular fa-face-smile text-sm" aria-hidden="true" />}>
            <ForumEmojiGlyph emoji={props.value} class="!size-5" />
          </Show>
        </button>
        <Show when={props.value && !props.disabled}>
          <button
            type="button"
            class="text-xs text-muted-foreground hover:text-foreground"
            aria-label={t('forum.settings.clearEmoji')}
            onClick={() => props.onChange(undefined)}
          >
            <Icon class="fa-solid fa-xmark" aria-hidden="true" />
          </button>
        </Show>
      </div>
      <Show when={open()}>
        <div class="mt-2 h-[22rem] w-full max-w-sm overflow-hidden rounded-xl border border-border">
          <EmojiPicker
            embedded
            customEmojiSpaceId={props.spaceId}
            onClose={() => setOpen(false)}
            onPick={(pick) => {
              props.onChange(emojiFromPick(pick));
              setOpen(false);
            }}
          />
        </div>
      </Show>
    </div>
  );
};

/**
 * A forum's settings beyond its name and guidelines: the tags posts can apply (up to 20, each
 * optionally moderated - only Manage Threads applies those - and with an emoji), whether a post
 * needs one, the reaction offered on every post, and the default order and layout. Saving sends
 * the whole document; existing tags keep their ids, so posts keep them.
 */
export const ForumSettingsEditor: Component<{
  value: ForumSettings;
  spaceId: string;
  disabled: boolean;
  busy: boolean;
  onSave: (next: ForumSettings) => void;
}> = (props) => {
  // An edit form: it starts from the settings as they were when it opened.
  // A store, not a signal array: <For> keys rows by object identity, so replacing the edited
  // tag with a new object on every keystroke would rebuild the row and blur the name input
  // after each letter. Updating the tag in place keeps the row's DOM and its focus.
  const [tags, setTags] = createStore<ForumTag[]>(untrack(() => props.value.tags.map((tag) => ({ ...tag }))));
  const [requireTag, setRequireTag] = createSignal(untrack(() => props.value.require_tag === true));
  const [reaction, setReaction] = createSignal<ForumEmoji | undefined>(untrack(() => props.value.default_reaction));
  const [sort, setSort] = createSignal(untrack(() => props.value.sort_order));
  const [layout, setLayout] = createSignal(untrack(() => props.value.layout));
  const [error, setError] = createSignal('');
  let newTagSeq = 0;

  function updateTag(index: number, patch: Partial<ForumTag>) {
    setError('');
    setTags(index, patch);
  }

  function addTag() {
    if (tags.length >= MAX_FORUM_TAGS) return;
    // The server gives a new tag its id; this placeholder only keys the row.
    setTags((prev) => [...prev, { id: `new-${++newTagSeq}`, name: '' }]);
  }

  function save() {
    const list = tags.map((tag) => ({ ...tag, name: tag.name.trim() }));
    const names = new Set<string>();
    for (const tag of list) {
      if (!tag.name || tag.name.length > MAX_FORUM_TAG_NAME || names.has(tag.name)) {
        setError(t('forum.settings.tagInvalid'));
        return;
      }
      names.add(tag.name);
    }
    props.onSave({
      tags: list.map((tag) => (tag.id.startsWith('new-') ? { ...tag, id: '0' } : tag)),
      require_tag: requireTag(),
      ...(reaction() ? { default_reaction: reaction() } : {}),
      sort_order: sort(),
      layout: layout(),
    });
  }

  return (
    <div class="max-w-xl space-y-5" data-forum-settings>
      <section class="space-y-2">
        <div class="flex items-baseline justify-between gap-2">
          <h3 class="text-sm font-semibold text-foreground">{t('forum.settings.tags')}</h3>
          <span class="text-xs text-muted-foreground">{t('forum.settings.tagCount', { n: tags.length, max: MAX_FORUM_TAGS })}</span>
        </div>
        <p class="text-xs text-muted-foreground">{t('forum.settings.tagsHint')}</p>
        <div class="space-y-2">
          <For each={tags}>
            {(tag, i) => (
              <div class="flex flex-wrap items-start gap-2 rounded-lg border border-border/70 bg-muted/10 p-2" data-forum-tag-row>
                <EmojiField
                  value={tag.emoji}
                  spaceId={props.spaceId}
                  disabled={props.disabled}
                  label={t('forum.settings.tagEmoji')}
                  onChange={(emoji) => updateTag(i(), { emoji })}
                />
                <div class="min-w-[10rem] flex-1">
                  <Input
                    value={tag.name}
                    placeholder={t('forum.settings.tagName')}
                    aria-label={t('forum.settings.tagName')}
                    maxlength={MAX_FORUM_TAG_NAME}
                    disabled={props.disabled}
                    onInput={(e) => updateTag(i(), { name: e.currentTarget.value })}
                  />
                </div>
                <div class="pt-2">
                  <Checkbox
                    checked={tag.moderated === true}
                    onChange={(v) => updateTag(i(), { moderated: v })}
                    disabled={props.disabled}
                    label={t('forum.settings.moderated')}
                  />
                </div>
                <button
                  type="button"
                  class="mt-1.5 flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                  aria-label={t('forum.settings.removeTag', { name: tag.name || '?' })}
                  disabled={props.disabled}
                  onClick={() => setTags((prev) => prev.filter((_, j) => j !== i()))}
                >
                  <Icon class="fa-solid fa-trash text-xs" aria-hidden="true" />
                </button>
              </div>
            )}
          </For>
        </div>
        <Button type="button" size="sm" variant="outline" disabled={props.disabled || tags.length >= MAX_FORUM_TAGS} onClick={addTag}>
          <Icon class="fa-solid fa-plus me-1.5" aria-hidden="true" />
          {t('forum.settings.addTag')}
        </Button>
        <Checkbox
          checked={requireTag()}
          onChange={setRequireTag}
          disabled={props.disabled}
          label={t('forum.settings.requireTag')}
          description={t('forum.settings.requireTagHint')}
        />
      </section>

      <section class="space-y-2">
        <h3 class="text-sm font-semibold text-foreground">{t('forum.settings.defaultReaction')}</h3>
        <p class="text-xs text-muted-foreground">{t('forum.settings.defaultReactionHint')}</p>
        <EmojiField
          value={reaction()}
          spaceId={props.spaceId}
          disabled={props.disabled}
          label={t('forum.settings.defaultReaction')}
          onChange={setReaction}
        />
      </section>

      <section class="grid gap-3 sm:grid-cols-2">
        <Select
          label={t('forum.settings.defaultSort')}
          value={String(sort())}
          onValueChange={(v) => setSort(Number(v) === FORUM_SORT_CREATION ? FORUM_SORT_CREATION : FORUM_SORT_ACTIVITY)}
          disabled={props.disabled}
        >
          <option value={String(FORUM_SORT_ACTIVITY)}>{t('forum.sortActivity')}</option>
          <option value={String(FORUM_SORT_CREATION)}>{t('forum.sortCreation')}</option>
        </Select>
        <Select
          label={t('forum.settings.defaultLayout')}
          value={String(layout())}
          onValueChange={(v) => setLayout(Number(v) === FORUM_LAYOUT_GALLERY ? FORUM_LAYOUT_GALLERY : FORUM_LAYOUT_LIST)}
          disabled={props.disabled}
        >
          <option value={String(FORUM_LAYOUT_LIST)}>{t('forum.layoutList')}</option>
          <option value={String(FORUM_LAYOUT_GALLERY)}>{t('forum.layoutGallery')}</option>
        </Select>
      </section>

      <Show when={error()}>
        <p class="text-xs text-destructive" role="alert">{error()}</p>
      </Show>
      <div class="pt-1">
        <Button type="button" onClick={save} disabled={props.disabled || props.busy} loading={props.busy}>
          {t('roomSettings.save')}
        </Button>
      </div>
    </div>
  );
};
