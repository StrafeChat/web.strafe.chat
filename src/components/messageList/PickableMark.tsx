import type { Component } from 'solid-js';
import { Show } from 'solid-js';
import type { Pickable } from '../../lib/pickables';
import { Icon } from '../ui/Icon';
import { MessageAvatar } from './MessageAvatar';

/** What stands before a person, role or room in a list to pick from. */
export const PickableMark: Component<{ of: Pickable<unknown> }> = (props) => (
  <>
    <Show when={props.of.person}>
      <MessageAvatar name={props.of.label} avatar={props.of.avatar} user={props.of.person} class="size-6 text-[11px]" />
    </Show>
    <Show when={props.of.color}>
      <span class="mx-[7px] size-2.5 shrink-0 rounded-full ring-1 ring-border/40" style={{ 'background-color': props.of.color }} />
    </Show>
    <Show when={props.of.icon}>
      <Icon class={`fa-solid ${props.of.icon} w-6 shrink-0 text-xs text-muted-foreground`} aria-hidden="true" />
    </Show>
  </>
);
