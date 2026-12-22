import { Icon } from '../ui/Icon';
import type { Component } from 'solid-js';
import { createMemo, For, Show } from 'solid-js';
import type { VoiceState } from '../../api/voice';
import type { RoomParticipant } from '../../api/rooms';
import { auth } from '../../stores/auth';
import { voice, voiceStatesForRoom } from '../../stores/voice';
import { spaceMembers } from '../../stores/spaceMembers';
import { spaceRoles } from '../../stores/spaces';
import { openUserProfileFromParticipant } from '../../stores/userProfilePopover';
import { voiceParticipantName } from '../../lib/voice/perms';
import { resolveSpaceUser } from '../../lib/spaceProfile';
import { MessageAvatar } from '../messageList/MessageAvatar';
import { openVoiceUserMenu } from './VoiceUserMenu';
import { t } from '../../i18n';
import { BotTag } from '../BotTag';

export interface VoiceChannelUsersProps {
  roomId: string;
  spaceId: string;
}

/** The people in a voice room, listed under its row in the space sidebar. */
export const VoiceChannelUsers: Component<VoiceChannelUsersProps> = (props) => {
  const states = createMemo(() =>
    [...voiceStatesForRoom(props.roomId)].sort((a, b) => a.joined_at.localeCompare(b.joined_at))
  );
  const member = (st: VoiceState) => spaceMembers.bySpaceId[props.spaceId]?.find((m) => m.id === st.user_id);
  // Their space avatar here when they set one; the member row's global avatar beats the voice
  // state's copy, which is only as fresh as the join.
  const avatar = (st: VoiceState) => resolveSpaceUser(props.spaceId, st.user_id, member(st) ?? st.user).avatar;
  const name = (st: VoiceState) => voiceParticipantName(st.user_id, st, props.spaceId);

  function openProfile(e: MouseEvent, st: VoiceState) {
    const m = member(st);
    const participant: RoomParticipant = m ?? {
      id: st.user_id,
      username: st.user?.username ?? '',
      display_name: st.user?.display_name ?? '',
      avatar: st.user?.avatar,
      bot: st.user?.bot,
    };
    openUserProfileFromParticipant({
      participant,
      anchor: e.currentTarget as HTMLElement,
      currentUserId: auth.user?.id,
      spaceRoles: spaceRoles(props.spaceId),
      spaceId: props.spaceId,
    });
  }

  return (
    <Show when={states().length > 0}>
      <div class="mb-1 ms-6 space-y-px" data-voice-users={props.roomId}>
        <For each={states()}>
          {(st) => {
            const speaking = () => !!voice.speaking[st.user_id];
            return (
              <button
                type="button"
                class={`app-voice-user flex w-full min-w-0 items-center gap-2 rounded-md px-1.5 py-1 text-start text-[13px] transition-colors hover:bg-accent/50 ${
                  speaking() ? 'text-foreground' : 'text-muted-foreground'
                }`}
                onClick={(e) => openProfile(e, st)}
                onContextMenu={(e) => openVoiceUserMenu(e, { userId: st.user_id, roomId: props.roomId, spaceId: props.spaceId })}
                title={name(st)}
              >
                <span
                  class={`shrink-0 rounded-full ring-2 transition-[box-shadow,ring-color] duration-150 ${
                    speaking()
                      ? 'ring-status-online shadow-[0_0_8px_color-mix(in_srgb,var(--color-status-online)_55%,transparent)]'
                      : 'ring-transparent'
                  }`}
                >
                  <MessageAvatar name={name(st)} avatar={avatar(st)} user={st.user ?? st.user_id} class="size-6 text-[11px]" />
                </span>
                <span class="flex min-w-0 flex-1 items-center gap-1">
                  <span class={`truncate ${speaking() ? 'font-medium' : ''}`}>{name(st)}</span>
                  <BotTag bot={st.user?.bot ?? member(st)?.bot} size="xs" />
                </span>
                <span class="flex shrink-0 items-center gap-1.5 text-[10px]">
                  <Show when={st.self_stream}>
                    <span
                      class="inline-flex items-center gap-1 rounded-full bg-destructive/90 px-1.5 py-px text-[9px] font-bold uppercase tracking-wider text-white"
                      title={t('voice.status.streaming')}
                    >
                      <span class="size-1 rounded-full bg-white motion-safe:animate-pulse" aria-hidden="true" />
                      {t('voice.liveBadge')}
                    </span>
                  </Show>
                  <Show when={st.self_video}>
                    <Icon class="fa-solid fa-video text-primary/90" aria-hidden="true" title={t('voice.status.video')} />
                  </Show>
                  <Show when={st.self_mute || st.mute}>
                    <Icon class={`fa-solid fa-microphone-slash ${st.mute ? 'text-destructive' : ''}`} aria-hidden="true" title={st.mute ? t('voice.status.serverMuted') : t('voice.status.muted')} />
                  </Show>
                  <Show when={st.self_deaf || st.deaf}>
                    <Icon class={`fa-solid fa-volume-xmark ${st.deaf ? 'text-destructive' : ''}`} aria-hidden="true" title={st.deaf ? t('voice.status.serverDeafened') : t('voice.status.deafened')} />
                  </Show>
                </span>
              </button>
            );
          }}
        </For>
      </div>
    </Show>
  );
};
