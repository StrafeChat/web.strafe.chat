import { Icon } from '../ui/Icon';
import type { Component } from 'solid-js';
import { For, Show } from 'solid-js';
import type { DecryptedMessage } from '../../stores/messages';
import type { RoomParticipant } from '../../api/rooms';
import { formatMessageTimestamp } from '../../lib/utils/datetime';
import { getMessageBodyText, getMessageSenderDisplay, formatSystemMessageText, isSystemMessage } from './utils';
import { MessageAvatar } from './MessageAvatar';
import { ResponsiveDialog } from '../ui/ResponsiveDialog';
import { Button } from '../ui/Button';
import { appDialogActions } from '../../theme/appChrome';
import { t } from '../../i18n';
import { attachmentKind, fileIcon, formatFileSize } from '../../lib/attachments/format';

export interface DeleteMessageModalProps {
  pending: { roomId: string; msgId: string; message: DecryptedMessage } | null;
  participants?: RoomParticipant[];
  currentUserId: string | undefined;
  onConfirm: (roomId: string, msgId: string) => void;
  onCancel: () => void;
}

export const DeleteMessageModal: Component<DeleteMessageModalProps> = (props) => (
  <Show when={props.pending}>
    {(pd) => {
      const msg = () => pd().message;
      const sender = () => getMessageSenderDisplay(msg(), props.participants, props.currentUserId);
      const system = () => isSystemMessage(msg());
      const senderName = () => (system() ? t('messages.system.default') : sender().name);
      const preview = () =>
        system()
          ? formatSystemMessageText(
              msg() as DecryptedMessage & { system_type: string; system_payload: string },
              props.participants,
              props.currentUserId,
            )
          : getMessageBodyText(msg());
      return (
        <ResponsiveDialog
          size="md"
          onClose={() => props.onCancel()}
          title={t('messages.actions.delete')}
          description={t('messages.deleteConfirm')}
          icon="fa-solid fa-trash"
          tone="danger"
        >
          <div class="mb-4 rounded-xl border border-border bg-card/50 p-3">
            <div class="flex gap-3">
              <MessageAvatar name={senderName()} avatar={sender().avatar} user={sender()} />
              <div class="min-w-0 flex-1">
                <div class="mb-0.5 flex flex-wrap items-baseline gap-2">
                  <span class="truncate text-sm font-semibold text-foreground">{senderName()}</span>
                  <span class="shrink-0 text-xs text-muted-foreground">
                    {formatMessageTimestamp(new Date(msg().created_at))}
                  </span>
                </div>
                <Show when={preview()}>
                  <p class="line-clamp-6 whitespace-pre-wrap break-words text-sm text-muted-foreground">
                    {preview()}
                  </p>
                </Show>
                {/* What goes with the message: a picture as a thumbnail when it can be shown
                    as is, anything else (and an encrypted file, which would need decrypting
                    just for this) as its name and size. */}
                <Show when={!system() && (msg().attachments?.length ?? 0) > 0}>
                  <div class="mt-1.5 flex flex-wrap gap-1.5">
                    <For each={msg().attachments!.slice(0, 6)}>
                      {(att) => (
                        <Show
                          when={attachmentKind(att.contentType, att.filename) === 'image' && !att.encryption && (att.previewUrl || att.url)}
                          fallback={
                            <span class="flex min-w-0 max-w-full items-center gap-2 rounded-md border border-border/70 bg-muted/40 px-2 py-1 text-xs">
                              <Icon class={`fa-solid ${fileIcon(att.contentType, att.filename)} text-muted-foreground`} aria-hidden="true" />
                              <span class="truncate text-foreground">{att.filename}</span>
                              <span class="shrink-0 text-muted-foreground">{formatFileSize(att.size)}</span>
                            </span>
                          }
                        >
                          {(src) => (
                            <img
                              src={src()}
                              alt={att.filename}
                              class="size-16 rounded-md border border-border/70 object-cover"
                              draggable={false}
                            />
                          )}
                        </Show>
                      )}
                    </For>
                    <Show when={msg().attachments!.length > 6}>
                      <span class="self-center text-xs text-muted-foreground">+{msg().attachments!.length - 6}</span>
                    </Show>
                  </div>
                </Show>
              </div>
            </div>
          </div>
          <p class="mb-4 text-xs">
            <span class="font-semibold uppercase tracking-wide text-primary">{t('messages.protip')}</span>
            <span class="ms-1 text-muted-foreground">
              {t('messages.deleteProtipBefore')}{' '}
              <kbd class="rounded border border-border bg-muted/50 px-1 py-0.5 font-mono text-[10px] text-foreground">Shift</kbd>{' '}
              {t('messages.deleteProtipAfter')}
            </span>
          </p>
          <div class={appDialogActions}>
            <Button variant="outline" onClick={props.onCancel} data-autofocus>
              {t('common.cancel')}
            </Button>
            <Button variant="destructive" onClick={() => props.onConfirm(pd().roomId, pd().msgId)}>
              {t('common.delete')}
            </Button>
          </div>
        </ResponsiveDialog>
      );
    }}
  </Show>
);
