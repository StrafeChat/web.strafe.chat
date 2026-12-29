import type { Component } from 'solid-js';
import { createSignal, onCleanup, Show, untrack } from 'solid-js';
import { editMessage } from '../../stores/messages';
import { closeMobileMessageEdit, type MobileMessageEdit } from '../../stores/mobileMessageEdit';
import { EDIT_HISTORY_DAYS } from '../../stores/editHistory';
import { t } from '../../i18n';
import { isApiError } from '../../api/ApiError';
import { translateCaughtApiError } from '../../lib/formatApiError';
import { createEditDraft, type EditMentions } from './draftCompletion';
import { RoomMessageInput } from './RoomMessageInput';

export const MobileMessageEditor: Component<{ target: MobileMessageEdit; mentions?: EditMentions }> = (props) => {
  const edit = createEditDraft(untrack(() => props.target.text), () => props.mentions);
  const [draft, setDraft] = createSignal(edit.text);
  const [cursor, setCursor] = createSignal(edit.text.length);
  let inputEl: HTMLTextAreaElement | undefined;
  const [saving, setSaving] = createSignal(false);
  const [failed, setFailed] = createSignal('');
  let active = true;
  onCleanup(() => { active = false; });

  async function save(e: Event) {
    e.preventDefault();
    if (saving() || !draft().trim()) return;
    const text = edit.toWire(draft());
    if (text === null) return closeMobileMessageEdit(props.target);
    setSaving(true);
    setFailed('');
    try {
      const result = await editMessage(props.target.roomId, props.target.messageId, text);
      if (!result) throw new Error('Message edit was not saved');
      closeMobileMessageEdit(props.target);
    } catch (err) {
      if (active) setFailed((isApiError(err) && translateCaughtApiError(err, t).join(' ')) || t('messages.editFailed'));
    } finally {
      if (active) setSaving(false);
    }
  }

  return (
    <>
      <Show when={failed()}>
        <p role="alert" class="px-3 pt-2 text-sm text-destructive">{failed()}</p>
      </Show>
      <Show when={props.target.kept}>
        <p class="px-3 pt-2 text-xs text-muted-foreground" data-edits-kept>{t('editHistory.editing', { days: EDIT_HISTORY_DAYS })}</p>
      </Show>
      <RoomMessageInput
        draft={draft()}
        onInput={(e) => {
          const field = e.currentTarget as HTMLTextAreaElement;
          setDraft(field.value);
          setCursor(field.selectionStart);
        }}
        cursorPos={cursor()}
        onCursorChange={setCursor}
        onInsertMention={(start, end, text) => {
          const before = draft().slice(0, start) + text;
          setDraft(before + draft().slice(end));
          setCursor(before.length);
          // The emoji picker stands in for the keyboard, which only a focused field brings back.
          if (document.activeElement === inputEl) inputEl?.setSelectionRange(before.length, before.length);
        }}
        mentionCatalog={edit.catalog()}
        participants={props.mentions?.participants}
        spaceRoles={props.mentions?.spaceRoles}
        spaceRooms={props.mentions?.spaceRooms}
        canMentionEveryone={props.mentions?.canMentionEveryone}
        currentUserId={props.mentions?.currentUserId}
        customEmojis={props.mentions?.customEmojis}
        customEmojiSpaceId={props.mentions?.customEmojiSpaceId}
        onSubmit={(e) => void save(e)}
        placeholder={t('messages.editPlaceholder')}
        disabled={false}
        sending={saving()}
        editMode={{ onCancel: () => closeMobileMessageEdit(props.target) }}
        inputRef={(el) => {
          inputEl = el;
          if (!el) return;
          queueMicrotask(() => {
            if (!active) return;
            el.focus();
            el.setSelectionRange(el.value.length, el.value.length);
          });
        }}
      />
    </>
  );
};
