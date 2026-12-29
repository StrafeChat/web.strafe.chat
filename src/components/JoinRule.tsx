import { Show, type Component } from 'solid-js';
import type { SpaceJoinPolicy } from '../api/spaces';
import { joinRule } from '../lib/joinRule';
import { instance } from '../stores/instance';
import { t } from '../i18n';
import { Icon } from './ui/Icon';

const Rule: Component<{ icon: string; text: string }> = (props) => (
  <p class="flex items-start gap-1.5 text-xs leading-snug text-muted-foreground" data-join-rule>
    <Icon class={`fa-solid ${props.icon} mt-0.5 shrink-0 text-[10px]`} aria-hidden="true" />
    <span class="min-w-0 [overflow-wrap:anywhere]">{props.text}</span>
  </p>
);

/** Who a space lets in, where someone decides whether to join it. Nothing when that is anyone. */
export const JoinRule: Component<{ space: SpaceJoinPolicy; host: string; class?: string }> = (props) => (
  <Show when={props.space.age_restricted || joinRule(props.space, props.host)}>
    <div class={`space-y-1 ${props.class ?? ''}`}>
      <Show when={props.space.age_restricted}>
        <Rule icon="fa-shield-halved" text={instance.ageRestricted ? t('ageRestricted.joinRule') : t('ageRestricted.notShownHere')} />
      </Show>
      <Show when={joinRule(props.space, props.host)}>{(rule) => <Rule icon="fa-lock" text={rule()} />}</Show>
    </div>
  </Show>
);
