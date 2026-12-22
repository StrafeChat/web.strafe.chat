import { Icon } from '../ui/Icon';
import type { Component } from 'solid-js';
import { For, Show, createSignal } from 'solid-js';
import { listReactors, type MessageReaction, type Reactor } from '../../api/messages';
import { resolveCustomEmoji } from '../../stores/customEmojis';
import { Emoji } from '../emoji/Emoji';
import { Tooltip } from '../ui/Tooltip';
import { resolveSpaceUser } from '../../lib/spaceProfile';
import { currentLanguage, t } from '../../i18n';
import { shortcodeFor } from '../../lib/emoji/data';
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

/** How many reactors a tooltip names before "and N others", as Discord does. */
const NAMED_REACTORS = 3;

/**
 * Who reacted, as a sentence part: "Alice, Bob, and 22 others", joined the way the reader's
 * language joins a list. `others` is the "22 others" part (the tooltip colours it), or null.
 * The server sends reactors with their global profile; in a space room each name is overlaid
 * with that member's nickname from the member list, as the author rows are. The total comes
 * from the reaction's count, not the fetched list, which the server may cut short.
 */
function reactorList(users: (Reactor | null)[], total: number, spaceId?: string): { text: string; others: string | null } {
  // A deleted reactor arrives as a `deleted` placeholder (resolved to "Deleted User"); an older
  // server sent null for it, which must not take the tooltip down.
  const names = users
    .filter((u): u is Reactor => !!u)
    .slice(0, NAMED_REACTORS)
    .map((u) => reactorName(u, spaceId));
  const rest = Math.max(0, total - names.length);
  const others = rest > 0 ? t('messages.reactions.others', { count: rest }) : null;
  const parts = others ? [...names, others] : names;
  let text: string;
  try {
    text = new Intl.ListFormat(currentLanguage(), { type: 'conjunction' }).format(parts);
  } catch {
    text = parts.join(', ');
  }
  return { text, others };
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
  const emojiName = () =>
    isCustom() ? customEmoji()?.name ?? '' : shortcodeFor(props.reaction.emoji) ?? props.reaction.emoji;

  /** Discord's reaction tooltip: the emoji large on the left, ":eyes: reacted by Alice, Bob,
   * Carol, and 22 others" beside it. */
  const who = () => {
    const list = reactors();
    return list && list.length ? reactorList(list, props.reaction.count, props.spaceId) : null;
  };
  const label = () => {
    const w = who();
    if (w) return t('messages.reactions.reactedBy', { emoji: `:${emojiName()}:`, names: w.text });
    if (loading()) return t('common.loading');
    return `:${emojiName()}:`;
  };

  const canClick = () => props.canReact || props.reaction.me;

  return (
    <Tooltip
      inline
      side="top"
      label={label()}
      emoji={isCustom() ? undefined : props.reaction.emoji}
      image={customEmoji()?.url}
      emphasis={who()?.others ?? undefined}
    >
      <button
        type="button"
        disabled={!canClick()}
        class={`app-reaction flex h-6 items-center gap-1.5 rounded-reaction border px-2 text-xs font-medium transition-all duration-150 ${
          props.reaction.me
            ? 'app-active border-primary/60 bg-primary/15 text-primary hover:bg-primary/20 active:scale-95'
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
 * your own reaction, hover for who reacted, and the smiley at the end adds a new one. */
export const MessageReactions: Component<{
  roomId: string;
  messageId: string;
  /** The space the message is in, so reactor names show nicknames; unset in PMs. */
  spaceId?: string;
  reactions: MessageReaction[];
  /** False when the viewer may not join existing reactions in this room. Default true. */
  canReact?: boolean;
  onToggle: (emoji: string, currentlyMine: boolean) => void;
  /** Opens the emoji picker for a new reaction. Leave unset when the viewer may not add
   * reactions here (no Add Reactions), and no button is drawn. */
  onAdd?: (button: HTMLElement) => void;
  /** The picker opened from here is showing. */
  adding?: boolean;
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
    <Show when={props.onAdd}>
      {(add) => (
        <Tooltip inline side="top" label={t('messages.actions.addReaction')}>
          {/* With a mouse it shows while the message is hovered or focused, as in Discord; a
              touch screen has no hover, so there it always shows. */}
          <button
            type="button"
            class={`app-reaction flex h-6 items-center rounded-reaction border px-2 text-muted-foreground transition-all duration-150 hover:border-border hover:bg-accent/60 hover:text-foreground focus-visible:opacity-100 active:scale-95 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 [@media(hover:hover)]:group-focus-within:opacity-100 ${
              props.adding ? 'border-border bg-accent/60 text-foreground [@media(hover:hover)]:opacity-100' : 'border-border/70 bg-card/40'
            }`}
            aria-label={t('messages.actions.addReaction')}
            aria-expanded={!!props.adding}
            data-reaction-picker-toggle
            onClick={(e) => {
              e.preventDefault();
              add()(e.currentTarget);
            }}
          >
            <Icon class="fa-regular fa-face-smile text-[13px]" aria-hidden="true" />
          </button>
        </Tooltip>
      )}
    </Show>
  </div>
);
