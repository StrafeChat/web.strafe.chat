import type { Component } from 'solid-js';
import { createResource, For, Show } from 'solid-js';
import type { DecryptedMessage } from '../../stores/messages';
import type { RoomParticipant } from '../../api/rooms';
import type { SpaceRole } from '../../api/spaces';
import { getEditHistory } from '../../api/messages';
import { EDIT_HISTORY_DAYS } from '../../stores/editHistory';
import { formatMessageTimestamp } from '../../lib/utils/datetime';
import { translateCaughtApiError } from '../../lib/formatApiError';
import { ResponsiveDialog } from '../ui/ResponsiveDialog';
import { MessageBody } from './MessageBody';
import { getMessageBodyText } from './utils';
import { t } from '../../i18n';

interface Props {
  roomId: string;
  message: DecryptedMessage;
  participants?: RoomParticipant[];
  spaceRoles?: SpaceRole[];
  onClose: () => void;
}

/** What a message said before each edit, newest first, under what it says now. */
export const EditHistoryDialog: Component<Props> = (props) => {
  // Read again when the message is edited while this is open.
  const [history] = createResource(
    () => ({ roomId: props.roomId, id: props.message.id, at: props.message.updated_at }),
    (m) => getEditHistory(m.roomId, m.id),
  );
  const versions = () => (history.error ? [] : history.latest?.items ?? []);

  const Version: Component<{ text: string; at: string; current?: boolean }> = (v) => (
    <li class={`rounded-xl border p-3 ${v.current ? 'border-primary/40 bg-primary/5' : 'border-border bg-card/50'}`} data-version={v.current ? 'current' : 'earlier'}>
      <p class="mb-1 text-xs text-muted-foreground">
        <Show when={v.current}>
          <span class="font-semibold text-primary">{t('editHistory.now')}</span>
          {' · '}
        </Show>
        <time dateTime={v.at}>{formatMessageTimestamp(new Date(v.at))}</time>
      </p>
      <div class="app-message-text min-w-0 break-words text-sm text-foreground/90">
        <Show when={v.text.trim()} fallback={<span class="italic text-muted-foreground">{t('editHistory.noText')}</span>}>
          <MessageBody text={v.text} participants={props.participants} spaceRoles={props.spaceRoles} allowLinkPreviews={false} />
        </Show>
      </div>
    </li>
  );

  return (
    <ResponsiveDialog
      size="md"
      onClose={props.onClose}
      closeButton
      title={t('editHistory.title')}
      description={t('editHistory.body', { days: EDIT_HISTORY_DAYS })}
      icon="fa-solid fa-clock-rotate-left"
    >
      <ul class="space-y-2" data-edit-history>
        <Version current text={getMessageBodyText(props.message)} at={props.message.updated_at ?? props.message.created_at} />
        <For each={versions()}>{(v) => <Version text={v.content} at={v.written_at} />}</For>
      </ul>
      <Show when={history.loading && !history.latest}>
        <p class="mt-3 text-sm text-muted-foreground">{t('common.loading')}</p>
      </Show>
      <Show when={history.error}>
        <p class="mt-3 text-sm text-destructive" role="alert">
          {translateCaughtApiError(history.error, t).join(' ') || t('editHistory.failed')}
        </p>
      </Show>
      <Show when={history.state === 'ready' && versions().length === 0}>
        <p class="mt-3 text-sm text-muted-foreground">{t('editHistory.none', { days: EDIT_HISTORY_DAYS })}</p>
      </Show>
    </ResponsiveDialog>
  );
};
