import type { Component } from 'solid-js';
import { Match, Show, Switch } from 'solid-js';
import type { RoomParticipant } from '../../api/rooms';
import type { SpaceRole } from '../../api/spaces';
import { t } from '../../i18n';
import { formatMessageTimestamp } from '../../lib/utils/datetime';
import { dismissReply, type CommandReply } from '../../stores/botCommands';
import { BotTag } from '../BotTag';
import { Icon } from '../ui/Icon';
import { CommandReference } from './CommandReference';
import { MessageAvatar } from './MessageAvatar';
import { MessageComponents } from './MessageComponents';
import { MessageBody } from './MessageBody';
import { MessageEmbeds } from './MessageEmbed';
import { NotEncryptedMark } from './NotEncryptedMark';

/** What became of a command the reader used, or of a button they pressed, for their eyes only: the bot is working on it, did
 * not answer, or answered just them. Gone when dismissed or when the page is left. */
export const CommandReplyRow: Component<{
  reply: CommandReply;
  /** The room is end-to-end encrypted; what a bot answers is not. */
  encrypted: boolean;
  spaceId?: string;
  participants?: RoomParticipant[];
  spaceRoles?: SpaceRole[];
  currentUserId?: string;
  showEmbeds: boolean;
  allowLinkPreviews: boolean;
  onOpenProfile: (userId: string, anchor: HTMLElement) => void;
}> = (props) => {
  const name = () => props.reply.bot.display_name || props.reply.bot.username;
  const failed = () => props.reply.state === 'failed';
  return (
    <div
      data-command-reply={props.reply.state}
      role={failed() ? 'alert' : 'status'}
      class="app-message -mx-2 mt-[var(--space-message-group)] flex gap-3 rounded-md bg-primary/5 px-2 py-1"
    >
      <button
        type="button"
        class={`${props.reply.name ? 'mt-6' : 'mt-0.5'} h-10 shrink-0 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring`}
        aria-label={name()}
        onClick={(e) => props.onOpenProfile(props.reply.bot.id, e.currentTarget)}
      >
        <MessageAvatar name={name()} avatar={props.reply.bot.avatar} user={props.reply.bot} />
      </button>
      <div class="min-w-0 flex-1">
        <Show when={props.reply.name}>
          <CommandReference
            interaction={{ id: props.reply.interactionId, type: props.reply.type, name: props.reply.name, user_id: props.currentUserId ?? '' }}
            participants={props.participants}
            spaceRoles={props.spaceRoles}
            currentUserId={props.currentUserId}
            onOpenProfile={props.onOpenProfile}
          />
        </Show>
        <div class="mb-0.5 flex flex-wrap items-baseline gap-2">
          <span class="app-message-author truncate text-sm font-semibold text-foreground" dir="auto">{name()}</span>
          <BotTag bot size="sm" class="-ms-0.5" />
          <span class="app-message-time shrink-0 text-[11px] tabular-nums text-muted-foreground/75">{formatMessageTimestamp(new Date(props.reply.at))}</span>
          <Show when={props.encrypted && props.reply.message}>
            <NotEncryptedMark bot={name()} />
          </Show>
        </div>
        <Switch>
          <Match when={props.reply.state === 'waiting' || props.reply.state === 'thinking'}>
            <p class="flex items-center gap-2 text-sm italic text-muted-foreground">
              <Icon class="fa-solid fa-spinner fa-spin text-xs" aria-hidden="true" />
              {t(props.reply.state === 'waiting' ? 'commands.sending' : 'commands.thinking')}
            </p>
          </Match>
          <Match when={failed()}>
            <p class="flex items-center gap-2 text-sm text-destructive">
              <Icon class="fa-solid fa-circle-exclamation text-xs" aria-hidden="true" />
              {props.reply.error}
            </p>
          </Match>
          <Match when={props.reply.message}>
            {(m) => (
              <>
                <Show when={m().plaintext}>
                  <div class="app-message-text break-words text-sm leading-[1.45] text-foreground/92">
                    <MessageBody
                      text={m().plaintext!}
                      participants={props.participants}
                      spaceRoles={props.spaceRoles}
                      onMentionClick={props.onOpenProfile}
                      allowLinkPreviews={props.allowLinkPreviews}
                    />
                  </div>
                </Show>
                <Show when={props.showEmbeds && m().embeds?.length}>
                  <MessageEmbeds embeds={m().embeds!} participants={props.participants} spaceRoles={props.spaceRoles} onMentionClick={props.onOpenProfile} />
                </Show>
                <Show when={m().components?.length}>
                  <MessageComponents
                    rows={m().components!}
                    message={{ id: m().id, roomId: props.reply.roomId, bot: props.reply.bot, token: m().component_token }}
                    spaceId={props.spaceId}
                    participants={props.participants}
                    spaceRoles={props.spaceRoles}
                  />
                </Show>
              </>
            )}
          </Match>
        </Switch>
        <p class="mt-1 flex flex-wrap items-center gap-x-1.5 text-[11px] text-muted-foreground">
          <Show when={props.reply.ephemeral}>
            <Icon class="fa-solid fa-eye text-[10px]" aria-hidden="true" />
            {t('commands.onlyYou')}
            <span aria-hidden="true">·</span>
          </Show>
          <button
            type="button"
            class="rounded font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            onClick={() => dismissReply(props.reply.roomId, props.reply.key)}
          >
            {t('commands.dismiss')}
          </button>
        </p>
      </div>
    </div>
  );
};
