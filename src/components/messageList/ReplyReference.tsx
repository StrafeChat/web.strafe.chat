import { Icon } from '../ui/Icon';
import type { Component } from 'solid-js';
import { Show, createMemo } from 'solid-js';
import type { DecryptedMessage } from '../../stores/messages';
import type { RoomParticipant } from '../../api/rooms';
import type { SpaceRole } from '../../api/spaces';
import { memberNameColorHex } from '../../lib/spacePermissions';
import { getMessagePreviewSource, getMessageSenderDisplay, messagePreviewText } from './utils';
import { MessageAvatar } from './MessageAvatar';
import { jumpToMessage } from '../../stores/messages';
import { t } from '../../i18n';
import { BotTag } from '../BotTag';
import { WebhookTag } from '../WebhookTag';

export interface ReplyReferenceProps {
  replyToId: string;
  /** Room the reply lives in - lets the jump load a window around the target when it isn't
   * in the loaded history (older than the current page). */
  roomId?: string;
  messages: DecryptedMessage[];
  /** The replied-to message embedded on the parent (server `referenced_message`), used when it
   * isn't in the loaded list - so a reply to older history still shows author + preview instead
   * of "original unavailable". For an E2EE room it carries ciphertext only, so the text falls
   * back to the loading placeholder; the author still resolves. */
  referenced?: DecryptedMessage;
  participants?: RoomParticipant[];
  spaceRoles?: SpaceRole[];
  currentUserId?: string;
  /** Compact mode has no avatar gutter, so show a reply glyph instead of relying on the spine. */
  compact?: boolean;
}

const PREVIEW_MAX = 90;

/**
 * The "replying to …" line above a message (Discord-style): small avatar, author, one-line
 * preview; click to jump. The curved spine that connects it to the message's avatar is
 * drawn by the message row itself, in the avatar gutter.
 */
export const ReplyReference: Component<ReplyReferenceProps> = (props) => {
  const replied = createMemo(() => props.messages.find((m) => m.id === props.replyToId) ?? props.referenced);
  const sender = createMemo(() => {
    const r = replied();
    return r ? getMessageSenderDisplay(r, props.participants, props.currentUserId) : null;
  });
  const preview = createMemo(() => {
    const r = replied();
    if (!r) return '';
    // A raw `referenced_message` was never resolved, so it has no notEncrypted flag and its
    // embeds (if any) are not used.
    return messagePreviewText(getMessagePreviewSource(r), props.participants, props.currentUserId, PREVIEW_MAX);
  });
  const senderNameColor = createMemo(() => {
    const r = replied();
    if (!r) return undefined;
    // A webhook or bridged author is not the account that posted it: a bridged person must
    // not wear the bridge bot's role colour, only their own when the bridge allows one. The
    // same rule as the message header.
    const s = sender();
    if (s?.webhook) return s.colour;
    const p = props.participants?.find((x) => x.id === r.sender_id);
    return memberNameColorHex((p as { roles?: string[] } | undefined)?.roles, props.spaceRoles);
  });
  const senderNameStyle = () => {
    const color = senderNameColor();
    return color ? { color } : undefined;
  };

  return (
    <div class="app-message-reply mb-1 flex h-5 min-w-0 items-center gap-1.5 text-xs">
      <Show when={props.compact}>
        <Icon class="fa-solid fa-reply -scale-x-100 text-[10px] text-muted-foreground" aria-hidden="true" />
      </Show>
      <Show
        when={replied()}
        fallback={
          <span class="flex min-w-0 items-center gap-1.5 italic text-muted-foreground">
            <span class="flex size-4 shrink-0 items-center justify-center rounded-full bg-muted">
              <Icon class="fa-solid fa-ban text-[9px]" aria-hidden="true" />
            </span>
            <span class="truncate">{t('messages.replyMissing')}</span>
          </span>
        }
      >
        <button
          type="button"
          class="group/reply flex min-w-0 items-center gap-1.5 rounded text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          title={t('messages.replyJump')}
          onClick={(e) => {
            e.stopPropagation();
            if (props.roomId) void jumpToMessage(props.roomId, props.replyToId);
          }}
        >
          <MessageAvatar name={sender()!.name} avatar={sender()!.avatar} user={sender()} class="size-4 text-[9px] ring-0" />
          <span
            class={`shrink-0 font-semibold group-hover/reply:underline ${senderNameColor() ? '' : 'text-foreground/90'}`}
            style={senderNameStyle()}
          >
            {sender()!.name}
          </span>
          <BotTag bot={sender()!.bot} size="xs" class="ms-0" />
          {/* A bridged reply shows the bridged person and their platform, never the bot. */}
          <WebhookTag webhook={sender()!.webhook} size="xs" class="ms-0" />
          <span class="min-w-0 truncate text-muted-foreground group-hover/reply:text-foreground/80">
            {preview() || <span class="italic">{t('messages.noText')}</span>}
          </span>
        </button>
      </Show>
    </div>
  );
};
