import type { Component } from 'solid-js';
import { For, Show } from 'solid-js';
import type { BotPermissionPlan } from '../lib/botPermissions';
import { hasPerm, togglePerm } from '../lib/spacePermissions';
import { t } from '../i18n';
import { Checkbox } from './ui/Checkbox';

/** The permissions a bot asks for, to tick or leave. */
export const BotPermissionList: Component<{
  plan: BotPermissionPlan;
  value: number;
  onChange: (value: number) => void;
  disabled?: boolean;
  class?: string;
}> = (props) => (
  <ul class={`space-y-2 overflow-y-auto pe-1 ${props.class ?? 'max-h-64'}`} data-bot-permissions>
    <For each={props.plan.rows}>
      {(r) => (
        <li data-permission={r.bit}>
          <Checkbox
            checked={hasPerm(props.value, r.bit)}
            disabled={props.disabled || !props.plan.offers(r.bit)}
            onChange={(on) => props.onChange(togglePerm(props.value, r.bit, on))}
            label={
              <>
                {r.label}
                <Show when={props.plan.missing(r.bit)}>
                  <span class="ms-2 inline-block rounded bg-warning/15 px-1.5 text-[11px] font-medium text-warning" data-permission-new>
                    {t('botInstall.notHeld')}
                  </span>
                </Show>
              </>
            }
            description={props.plan.offers(r.bit) ? r.description : t('oauth.cannotGrant')}
          />
        </li>
      )}
    </For>
  </ul>
);
