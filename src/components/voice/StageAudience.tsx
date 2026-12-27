import { Icon } from '../ui/Icon';
import type { Component } from 'solid-js';
import { createMemo, createSignal, For, Show } from 'solid-js';
import type { VoiceState } from '../../api/voice';
import { auth } from '../../stores/auth';
import { lowerMemberHand, setMemberOnStage } from '../../stores/voice';
import { raisedHands, stageAct, stageAudience } from '../../lib/voice/stage';
import { MessageAvatar } from '../messageList/MessageAvatar';
import { BotTag } from '../BotTag';
import { Button } from '../ui/Button';
import { IconButton } from '../ui/IconButton';
import { openVoiceParticipantProfile } from './participantProfile';
import { openVoiceUserMenu } from './VoiceUserMenu';
import { t } from '../../i18n';

export interface StageAudienceProps {
  roomId: string;
  spaceId?: string;
  /** Everyone in the room, by arrival. */
  states: VoiceState[];
  /** May bring people on stage: gets the list of raised hands, and a menu on each person. */
  moderator: boolean;
  nameOf: (st: VoiceState) => string;
  avatarOf: (st: VoiceState) => string | undefined;
}

/** People drawn at most; the rest are a number. A stage has no size limit of its own. */
const MAX_SHOWN = 80;

/**
 * Under the stage: who is listening, and for a moderator the raised hands in the order they
 * went up, each with the button that answers it.
 */
export const StageAudience: Component<StageAudienceProps> = (props) => {
  const audience = createMemo(() => stageAudience(props.states));
  const hands = createMemo(() => (props.moderator ? raisedHands(props.states) : []));
  const shown = createMemo(() => audience().slice(0, MAX_SHOWN));
  const more = () => audience().length - shown().length;
  /** The person being answered, so a second click does not send it twice. */
  const [busy, setBusy] = createSignal<string | null>(null);

  async function act(userId: string, action: () => Promise<unknown>) {
    if (busy()) return;
    setBusy(userId);
    await stageAct(action);
    setBusy(null);
  }

  function openPerson(e: MouseEvent, st: VoiceState) {
    if (props.moderator && st.user_id !== auth.user?.id) {
      openVoiceUserMenu(e, { userId: st.user_id, roomId: props.roomId, spaceId: props.spaceId });
      return;
    }
    openVoiceParticipantProfile(e.currentTarget as HTMLElement, st, props.spaceId);
  }

  return (
    <Show when={audience().length > 0}>
      <section class="flex max-h-[45%] min-h-0 shrink-0 flex-col gap-3 border-t border-border/50 px-4 py-3" aria-label={t('voice.stage.audience')} data-stage-audience>
        <Show when={hands().length > 0}>
          <div class="flex min-h-0 shrink-0 flex-col gap-1.5" data-stage-hands>
            <h2 class="flex items-center gap-1.5 text-xs font-semibold text-foreground">
              <Icon class="fa-solid fa-hand text-primary" aria-hidden="true" />
              {t('voice.stage.hands')}
              <span class="tabular-nums text-muted-foreground">{hands().length}</span>
            </h2>
            <ol class="flex max-h-32 flex-wrap gap-2 overflow-y-auto">
              <For each={hands()}>
                {(st) => (
                  <li class="flex min-w-0 max-w-full items-center gap-2 rounded-lg border border-border/60 bg-card py-1.5 pe-1.5 ps-2" data-stage-hand={st.user_id}>
                    <MessageAvatar name={props.nameOf(st)} avatar={props.avatarOf(st)} user={st.user ?? st.user_id} class="size-6 text-[10px]" />
                    <span class="min-w-0 max-w-40 truncate text-sm text-foreground">{props.nameOf(st)}</span>
                    <Button
                      size="sm"
                      loading={busy() === st.user_id}
                      aria-label={t('voice.stage.bringUpName', { name: props.nameOf(st) })}
                      onClick={() => void act(st.user_id, () => setMemberOnStage(props.roomId, st.user_id, true))}
                    >
                      {t('voice.stage.bringUp')}
                    </Button>
                    <Show when={st.user_id !== auth.user?.id}>
                      <IconButton
                        size="sm"
                        icon="fa-solid fa-xmark"
                        label={t('voice.stage.lowerHandOf', { name: props.nameOf(st) })}
                        disabled={busy() === st.user_id}
                        onClick={() => void act(st.user_id, () => lowerMemberHand(props.roomId, st.user_id))}
                      />
                    </Show>
                  </li>
                )}
              </For>
            </ol>
          </div>
        </Show>
        <h2 class="shrink-0 text-xs font-semibold text-muted-foreground" data-stage-audience-count>
          {t('voice.stage.inAudience', { count: audience().length })}
        </h2>
        <ul class="flex min-h-0 flex-wrap gap-x-1 gap-y-2 overflow-y-auto pb-0.5">
          <For each={shown()}>
            {(st) => (
              <li>
                <button
                  type="button"
                  class="flex w-[4.75rem] flex-col items-center gap-1 rounded-lg px-1 py-1.5 transition-colors hover:bg-accent/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  title={st.hand_raised_at ? `${props.nameOf(st)} · ${t('voice.stage.handRaised')}` : st.invited_to_speak ? `${props.nameOf(st)} · ${t('voice.stage.invited')}` : props.nameOf(st)}
                  data-avatar-hover
                  data-stage-listener={st.user_id}
                  onClick={(e) => openPerson(e, st)}
                  onContextMenu={(e) => props.moderator && openPerson(e, st)}
                >
                  <span class="relative">
                    <MessageAvatar name={props.nameOf(st)} avatar={props.avatarOf(st)} user={st.user ?? st.user_id} class={`size-10 text-sm ${st.connected ? '' : 'opacity-50'}`} />
                    <Show when={st.hand_raised_at || st.invited_to_speak}>
                      <span
                        class={`absolute -bottom-1 -end-1 flex size-5 items-center justify-center rounded-full ring-2 ring-background ${
                          st.hand_raised_at ? 'bg-primary text-primary-foreground' : 'bg-muted text-foreground'
                        }`}
                        aria-hidden="true"
                      >
                        <Icon class={`fa-solid ${st.hand_raised_at ? 'fa-hand' : 'fa-envelope'} text-[10px]`} />
                      </span>
                    </Show>
                  </span>
                  <span class="flex w-full items-center justify-center gap-1">
                    <span class="truncate text-[11px] leading-tight text-muted-foreground">{props.nameOf(st)}</span>
                    <BotTag bot={st.user?.bot} size="xs" />
                  </span>
                </button>
              </li>
            )}
          </For>
          <Show when={more() > 0}>
            <li class="flex w-[4.75rem] flex-col items-center py-1.5">
              <span class="flex size-10 items-center justify-center rounded-full bg-muted text-xs font-semibold text-muted-foreground">+{more()}</span>
            </li>
          </Show>
        </ul>
      </section>
    </Show>
  );
};
