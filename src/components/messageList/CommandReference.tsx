import type { Component } from 'solid-js';
import { createMemo } from 'solid-js';
import { COMMAND_TYPE } from '../../api/commands';
import type { Message } from '../../api/messages';
import type { RoomParticipant } from '../../api/rooms';
import type { SpaceRole } from '../../api/spaces';
import { t } from '../../i18n';
import { memberNameColorHex } from '../../lib/spacePermissions';
import { getSenderDisplay } from './utils';
import { MessageAvatar } from './MessageAvatar';

/** The line above a bot's answer: who used which command. */
export const CommandReference: Component<{
  interaction: NonNullable<Message['interaction']>;
  participants?: RoomParticipant[];
  spaceRoles?: SpaceRole[];
  currentUserId?: string;
  onOpenProfile: (userId: string, anchor: HTMLElement) => void;
}> = (props) => {
  const user = createMemo(() => getSenderDisplay(props.interaction.user_id, props.participants, props.currentUserId));
  const color = () =>
    memberNameColorHex((props.participants?.find((p) => p.id === props.interaction.user_id) as { roles?: string[] } | undefined)?.roles, props.spaceRoles);
  // Cut where the names go, so each language keeps its own word order.
  const parts = () => t('commands.used', { user: '\u0000', command: '\u0001' }).split(/([\u0000\u0001])/); // eslint-disable-line no-control-regex
  const command = () => (props.interaction.type === COMMAND_TYPE.slash ? `/${props.interaction.name}` : props.interaction.name);
  return (
    <div class="app-message-reply mb-1 flex h-5 min-w-0 items-center gap-1.5 text-xs text-muted-foreground" data-command-used={props.interaction.name}>
      <MessageAvatar name={user().name} avatar={user().avatar} user={user()} class="size-4 text-[9px] ring-0" />
      <span class="min-w-0 truncate">
        {parts().map((part) =>
          part === '\u0000' ? (
            <button
              type="button"
              class={`rounded font-semibold hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${color() ? '' : 'text-foreground/90'}`}
              style={color() ? { color: color() } : undefined}
              onClick={(e) => {
                e.stopPropagation();
                props.onOpenProfile(props.interaction.user_id, e.currentTarget);
              }}
            >
              <bdi>{user().name}</bdi>
            </button>
          ) : part === '\u0001' ? (
            <bdi class="font-medium text-primary">{command()}</bdi>
          ) : (
            part
          )
        )}
      </span>
    </div>
  );
};
