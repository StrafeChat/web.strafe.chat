import { Icon } from '../ui/Icon';
import type { Component } from 'solid-js';
import { Show } from 'solid-js';
import type { ForumEmoji, ForumTag } from '../../api/spaces';
import { resolveCustomEmoji } from '../../stores/customEmojis';
import { Emoji } from '../emoji/Emoji';

/** A forum emoji (tag or default reaction): a Unicode emoji or one of the space's custom ones. */
export const ForumEmojiGlyph: Component<{ emoji?: ForumEmoji; class?: string }> = (props) => {
  const custom = () => (props.emoji?.id ? resolveCustomEmoji(props.emoji.id) : undefined);
  return (
    <Show when={props.emoji}>
      <Show
        when={props.emoji?.id}
        fallback={<Emoji emoji={props.emoji!.name ?? ''} noTitle class={`!m-0 ${props.class ?? '!size-3.5'}`} />}
      >
        <Show when={custom()} fallback={<span class={props.class ?? 'size-3.5'} />}>
          <img src={custom()!.url} alt={custom()!.name} class={`${props.class ?? 'size-3.5'} object-contain`} draggable={false} loading="lazy" />
        </Show>
      </Show>
    </Show>
  );
};

/**
 * A forum tag as a chip. With `onToggle` it is a toggle button (the filter bar, the tag picker);
 * `selected` highlights it, `disabled` greys it (a moderated tag the viewer may not change).
 */
export const ForumTagChip: Component<{
  tag: ForumTag;
  selected?: boolean;
  disabled?: boolean;
  size?: 'sm' | 'md';
  onToggle?: () => void;
}> = (props) => {
  const cls = () =>
    `inline-flex max-w-full items-center gap-1 rounded-full border ${
      props.size === 'md' ? 'h-7 px-2.5 text-xs' : 'h-5 px-1.5 text-[11px]'
    } ${
      props.selected
        ? 'border-primary/60 bg-primary/15 text-primary'
        : 'border-border/70 bg-muted/40 text-muted-foreground'
    } ${props.onToggle && !props.disabled ? 'transition-colors hover:bg-accent/60 hover:text-foreground' : ''} ${
      props.disabled ? 'cursor-not-allowed opacity-50' : ''
    }`;
  const inner = () => (
    <>
      <ForumEmojiGlyph emoji={props.tag.emoji} class={props.size === 'md' ? '!size-3.5' : '!size-3'} />
      <span class="truncate">{props.tag.name}</span>
      <Show when={props.tag.moderated}>
        <Icon class="fa-solid fa-shield-halved text-[9px] opacity-70" aria-hidden="true" />
      </Show>
    </>
  );
  return (
    <Show when={props.onToggle} fallback={<span class={cls()}>{inner()}</span>}>
      <button
        type="button"
        class={cls()}
        aria-pressed={props.selected === true}
        disabled={props.disabled}
        onClick={() => props.onToggle?.()}
      >
        {inner()}
      </button>
    </Show>
  );
};
