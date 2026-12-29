import { Show, type Component } from 'solid-js';
import type { RoomGateKind } from '../stores/roomGates';
import { t } from '../i18n';
import { Button } from './ui/Button';
import { EmptyState } from './ui/EmptyState';
import { Icon } from './ui/Icon';

/** Marks a spoiler room by its name. */
export const SpoilerMark: Component<{ class?: string }> = (props) => (
  <Icon class={`fa-solid fa-eye-slash shrink-0 text-[11px] text-muted-foreground ${props.class ?? ''}`} title={t('spoiler.title')} aria-label={t('spoiler.title')} data-spoiler-mark />
);

/** Stands in for a room until the reader chooses to open it (stores/roomGates). */
export const RoomGate: Component<{
  kind: RoomGateKind;
  /** The room, or for an age-restricted space the space. */
  name: string;
  wholeSpace?: boolean;
  topic?: string;
  onContinue: () => void;
  onBack: () => void;
}> = (props) => (
  <div class="flex min-h-0 flex-1 overflow-y-auto" data-room-gate={props.kind}>
    <EmptyState
      size="page"
      icon={props.kind === 'age' ? 'fa-solid fa-shield-halved' : 'fa-solid fa-eye-slash'}
      title={
        props.kind === 'spoiler'
          ? t('spoiler.gateTitle', { name: props.name })
          : props.wholeSpace
            ? t('ageRestricted.gateSpaceTitle')
            : t('ageRestricted.gateTitle')
      }
      body={props.kind === 'spoiler' ? t('spoiler.gateBody') : t('ageRestricted.gateBody', { name: props.name })}
      action={
        <div class="flex max-w-md flex-col items-center gap-4">
          <Show when={props.kind === 'spoiler' && props.topic?.trim()}>
            <div class="w-full rounded-xl border border-border bg-muted/20 px-4 py-3 text-start" data-gate-topic>
              <p class="text-xs font-semibold text-muted-foreground">{t('spoiler.topic')}</p>
              <p class="mt-1 max-h-40 overflow-y-auto whitespace-pre-wrap text-sm text-foreground [overflow-wrap:anywhere]" dir="auto">{props.topic}</p>
            </div>
          </Show>
          <div class="flex flex-wrap justify-center gap-2">
            <Button type="button" variant="outline" onClick={() => props.onBack()}>
              {t('ageRestricted.goBack')}
            </Button>
            <Button type="button" onClick={() => props.onContinue()}>
              {t('ageRestricted.continue')}
            </Button>
          </div>
          <p class="text-xs text-muted-foreground">{props.kind === 'spoiler' ? t('spoiler.gateNote') : t('ageRestricted.gateNote')}</p>
        </div>
      }
    />
  </div>
);
