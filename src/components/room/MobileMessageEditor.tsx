import type { Component } from 'solid-js';
import { createSignal, onCleanup, Show, untrack } from 'solid-js';
import { editMessage } from '../../stores/messages';
import { closeMobileMessageEdit, type MobileMessageEdit } from '../../stores/mobileMessageEdit';
import { t } from '../../i18n';
import { RoomMessageInput } from './RoomMessageInput';

export const MobileMessageEditor: Component<{ target: MobileMessageEdit }> = (props) => {
  const [draft, setDraft] = createSignal(untrack(() => props.target.text));
  const [saving, setSaving] = createSignal(false);
  const [failed, setFailed] = createSignal(false);
  let active = true;
  onCleanup(() => { active = false; });

  async function save(e: Event) {
    e.preventDefault();
    if (saving() || !draft().trim()) return;
    setSaving(true);
    setFailed(false);
    try {
      const result = await editMessage(props.target.roomId, props.target.messageId, draft().trim());
      if (!result) throw new Error('Message edit was not saved');
      closeMobileMessageEdit(props.target);
    } catch {
      if (active) setFailed(true);
    } finally {
      if (active) setSaving(false);
    }
  }

  return (
    <>
      <Show when={failed()}>
        <p role="alert" class="px-3 pt-2 text-sm text-destructive">{t('messages.editFailed')}</p>
      </Show>
      <RoomMessageInput
        draft={draft()}
        onInput={(e) => setDraft((e.currentTarget as HTMLTextAreaElement).value)}
        onSubmit={(e) => void save(e)}
        placeholder={t('messages.editPlaceholder')}
        disabled={false}
        sending={saving()}
        editMode={{ onCancel: () => closeMobileMessageEdit(props.target) }}
        inputRef={(el) => {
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
