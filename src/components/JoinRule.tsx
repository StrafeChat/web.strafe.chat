import { Show, type Component } from 'solid-js';
import type { SpaceJoinPolicy } from '../api/spaces';
import { joinRule } from '../lib/joinRule';
import { Icon } from './ui/Icon';

/** Who a space lets in, where someone decides whether to join it. Nothing when that is anyone. */
export const JoinRule: Component<{ space: SpaceJoinPolicy; host: string; class?: string }> = (props) => (
  <Show when={joinRule(props.space, props.host)}>
    {(rule) => (
      <p class={`flex items-start gap-1.5 text-xs leading-snug text-muted-foreground ${props.class ?? ''}`} data-join-rule>
        <Icon class="fa-solid fa-lock mt-0.5 shrink-0 text-[10px]" aria-hidden="true" />
        <span class="min-w-0 [overflow-wrap:anywhere]">{rule()}</span>
      </p>
    )}
  </Show>
);
