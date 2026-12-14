import type { Component } from 'solid-js';
import { For, Show, createSignal } from 'solid-js';
import { listReactors, type MessageReaction, type Reactor } from '../../api/messages';
import { resolveCustomEmoji } from '../../stores/customEmojis';
import { Emoji } from '../emoji/Emoji';
import { Tooltip } from '../ui/Tooltip';
import { resolveSpaceUser } from '../../lib/spaceProfile';
import { t } from '../../i18n';
import { bridgePlatformLabel } from '../../lib/bridgePlatforms';

const CUSTOM_PREFIX = 'custom:';

/** A reactor's name: "Alice (Discord)" for a bridged person (a puppet id is nobody here, so
 * it never goes through the member list), else the member's name in this space. */
function reactorName(u: Reactor, spaceId?: string): string {
  const b = u.puppet ?? (u.bridge ? { platform: u.bridge.platform, platform_name: u.bridge.platform_name } : undefined);
  if (b) {
    const name = u.display_name || u.username || t('webhooks.defaultName');
    return t('bridges.notificationName', { name, platform: bridgePlatformLabel(b.platform, b.platform_name) });
  }
  return resolveSpaceUser(spaceId, u.id, u, u.username).name;
}

/** The server sends reactors with their global profile; in a space room each name is
 * overlaid with that member's nickname from the member list, as the author rows are. */
function reactorLabel(users: (Reactor | null)[], spaceId?: string): string {
  // A deleted reactor arrives as a `deleted` placeholder (resolved to "Deleted User"); an older
  // server sent null for it, which must not take the tooltip down.
  const names = users.filter((u): u is Reactor => !!u).map((u) => reactorName(u, spaceId));
  if (names.length <= 3) return names.join(', ');
  return t('messages.reactions.andOthers', { names: names.slice(0, 3).join(', '), count: names.length - 3 });
}

const ReactionPill: Component<{
  roomId: string;
  messageId: string;
  /** The space the message is in, so reactor names show nicknames; unset in PMs. */
  spaceId?: string;
  reaction: MessageReaction;
  /** False when the viewer may not join this reaction (no Read Message History in the room -
   * Discord's requirement for reacting at all) - they can still remove their own (mine). */
  canReact: boolean;
  onToggle: (emoji: string, currentlyMine: boolean) => void;
}> = (props) => {
  const [reactors, setReactors] = createSignal<Reactor[] | null>(null);
  const [loading, setLoading] = createSignal(false);

  function loadReactors() {
    if (reactors() || loading()) return;
    setLoading(true);
    listReactors(props.roomId, props.messageId, props.reaction.emoji)
      .then(setReactors)
      .catch(() => setReactors([]))
      .finally(() => setLoading(false));
  }

  const isCustom = () => props.reaction.emoji.startsWith(CUSTOM_PREFIX);
  const customEmoji = () => (isCustom() ? resolveCustomEmoji(props.reaction.emoji.slice(CUSTOM_PREFIX.length)) : undefined);
  const emojiName = () => (isCustom() ? customEmoji()?.name ?? '' : props.reaction.emoji);

  const label = () => {
    const list = reactors();
    if (loading() && !list) return t('common.loading');
    if (!list || list.length === 0) return `:${emojiName()}:`;
    return t('messages.reactions.tooltip', { names: reactorLabel(list, props.spaceId), emoji: `:${emojiName()}:` });
  };

  const canClick = () => props.canReact || props.reaction.me;

  return (
    <Tooltip inline side="top" label={label()}>
      <button
        type="button"
        disabled={!canClick()}
        class={`flex h-6 items-center gap-1.5 rounded-full border px-2 text-xs font-medium transition-all duration-150 ${
          props.reaction.me
            ? 'border-primary/60 bg-primary/15 text-primary hover:bg-primary/20 active:scale-95'
            : canClick()
              ? 'border-border/70 bg-card/40 text-foreground hover:border-border hover:bg-accent/60 active:scale-95'
              : 'cursor-not-allowed border-border/50 bg-card/20 text-muted-foreground'
        }`}
        onClick={() => canClick() && props.onToggle(props.reaction.emoji, props.reaction.me)}
        onMouseEnter={loadReactors}
        onFocus={loadReactors}
      >
        <Show when={isCustom()} fallback={<Emoji emoji={props.reaction.emoji} noTitle class="!m-0 !size-3.5" />}>
          <Show when={customEmoji()} fallback={<span class="size-3.5" />}>
            <img src={customEmoji()!.url} alt={emojiName()} class="size-3.5 object-contain" draggable={false} loading="lazy" />
          </Show>
        </Show>
        <span class="tabular-nums leading-none">{props.reaction.count}</span>
      </button>
    </Tooltip>
  );
};

/** Reaction pill row shown under a message's content, Discord-style: click a pill to toggle
 * your own reaction, hover for who reacted. */
export const MessageReactions: Component<{
  roomId: string;
  messageId: string;
  /** The space the message is in, so reactor names show nicknames; unset in PMs. */
  spaceId?: string;
  reactions: MessageReaction[];
  /** False when the viewer may not join existing reactions in this room. Default true. */
  canReact?: boolean;
  onToggle: (emoji: string, currentlyMine: boolean) => void;
}> = (props) => (
  <div class="mt-1 flex flex-wrap gap-1">
    <For each={props.reactions}>
      {(r) => (
        <ReactionPill
          roomId={props.roomId}
          messageId={props.messageId}
          spaceId={props.spaceId}
          reaction={r}
          canReact={props.canReact !== false}
          onToggle={props.onToggle}
        />
      )}
    </For>
  </div>
);
