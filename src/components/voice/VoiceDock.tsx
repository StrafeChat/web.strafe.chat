import { Icon } from '../ui/Icon';
import type { Component } from 'solid-js';
import { createEffect, createMemo, createSignal, For, onCleanup, Show } from 'solid-js';
import { Portal } from 'solid-js/web';
import { useNavigate } from '@solidjs/router';
import { auth } from '../../stores/auth';
import {
  inAudience,
  joinVoiceRoom,
  leaveVoiceRoom,
  myVoiceState,
  noiseSuppressionEnabled,
  setHandRaised,
  setOnStage,
  setScreenShareEnabled,
  toggleCamera,
  toggleNoiseSuppression,
  voice,
  voiceStatesForRoom,
} from '../../stores/voice';
import { openScreenShareDialog } from './ScreenShareDialog';
import { openVoiceUserMenu } from './VoiceUserMenu';
import { rooms, roomDisplayName } from '../../stores/rooms';
import { spaces } from '../../stores/spaces';
import { spaceMembers } from '../../stores/spaceMembers';
import { voicePermsFor, voiceParticipantName } from '../../lib/voice/perms';
import { resolveSpaceUser } from '../../lib/spaceProfile';
import { stageAct } from '../../lib/voice/stage';
import { appUserDock } from '../../theme/appChrome';
import { IconButton } from '../ui/IconButton';
import { MessageAvatar } from '../messageList/MessageAvatar';
import { toggleVoiceStats } from './VoiceStatsPopover';
import { t } from '../../i18n';

export interface VoiceDockProps {
  /** `rail`: sits above the user area in a sidebar. `mobile`: floating bar over the page. */
  variant: 'rail' | 'mobile';
}

/** Avatars past this collapse into a "+N" chip; the rail is only 240px wide. */
const MAX_AVATARS = 7;

/** One action on the bottom row: a wide pill, because two icon squares in 240px read as debris. */
const actionPill =
  'flex h-8 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-lg border text-xs font-medium transition-all duration-150 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-45';
const actionIdle = 'border-white/[0.06] bg-muted/45 text-muted-foreground hover:bg-accent hover:text-foreground';
const actionOn = 'border-primary/40 bg-primary/20 text-foreground shadow-sm shadow-primary/15 hover:bg-primary/25';

/**
 * Discord's "Voice Connected" panel, in its shape: the call's identity and the two
 * controls you reach for in a hurry (noise suppression, hang up) share the top line, the
 * people in the call sit under it as avatars, and the rest of the controls get a row of
 * their own. Mute and deafen stay next to the user area below, as they do on Discord.
 */
export const VoiceDock: Component<VoiceDockProps> = (props) => {
  const navigate = useNavigate();
  const s = () => voice.session;
  const active = () => s().status !== 'idle' && !!s().roomId;
  const visible = () => active() && (props.variant === 'rail' || !voice.stageVisible);

  const roomName = createMemo(() => {
    const rid = s().roomId;
    if (!rid) return '';
    const sid = s().spaceId;
    if (sid) return spaces.spaceRoomsBySpaceId[sid]?.find((r) => r.id === rid)?.name ?? '';
    const r = rooms.rooms.find((x) => x.id === rid);
    return r && auth.user?.id ? roomDisplayName(r, auth.user.id) : '';
  });
  /** Where being inactive took us from, while that room is still there to go back to. */
  const cameFrom = createMemo(() => {
    const { inactiveFrom, spaceId } = s();
    return inactiveFrom && spaceId ? spaces.spaceRoomsBySpaceId[spaceId]?.find((r) => r.id === inactiveFrom) : undefined;
  });
  const spaceName = () => (s().spaceId ? spaces.spaces.find((x) => x.id === s().spaceId)?.name ?? '' : t('nav.privateMessages'));
  const href = () => (s().spaceId ? `/spaces/${s().spaceId}/rooms/${s().roomId}` : `/rooms/${s().roomId}`);
  const perms = createMemo(() => voicePermsFor(auth.user?.id, s().spaceId ?? undefined, s().roomId ?? undefined));
  // Camera and screen wait for the call's frame encryption: until it is on, anything
  // published would go out unencrypted (the store refuses it too).
  const videoReady = () => s().status !== 'connecting' && s().encrypted;

  // Everyone *else* in the call. Your own avatar is left out: you are already the user
  // area directly below this, and in a one-to-one call showing yourself back is noise.
  const participants = createMemo(() => {
    const me = auth.user?.id;
    return [...voiceStatesForRoom(s().roomId ?? '')]
      .filter((st) => st.user_id !== me)
      // In a stage, who is on it comes before who is listening.
      .sort((a, b) => Number(!!b.speaker) - Number(!!a.speaker) || a.joined_at.localeCompare(b.joined_at));
  });
  const handUp = () => !!myVoiceState()?.hand_raised_at;
  const shown = createMemo(() => participants().slice(0, MAX_AVATARS));
  const overflow = createMemo(() => Math.max(0, participants().length - MAX_AVATARS));
  const nameOf = (st: { user_id: string; user?: { display_name?: string; username?: string } }) =>
    voiceParticipantName(st.user_id, st, s().spaceId ?? undefined);
  const avatarOf = (st: { user_id: string; user?: { avatar?: string } }) => {
    const sid = s().spaceId;
    if (sid) {
      // In a space call: their space avatar there when they set one, else their global one.
      const m = spaceMembers.bySpaceId[sid]?.find((x) => x.id === st.user_id);
      const a = resolveSpaceUser(sid, st.user_id, m ?? st.user).avatar;
      if (a) return a;
    }
    return st.user?.avatar;
  };

  const statusText = () => {
    switch (s().status) {
      case 'connecting':
        return t('voice.connecting');
      case 'reconnecting':
        return t('voice.reconnecting');
      default:
        return inAudience() ? t('voice.stage.listening') : t('voice.connected');
    }
  };
  const statusTone = () => (s().status === 'connected' ? 'text-status-online' : 'text-warning');

  // How long you have been in the call, from your voice state (it survives a reload of the
  // page, since the state is the server's). Ticks once a second only while connected.
  const [now, setNow] = createSignal(Date.now());
  createEffect(() => {
    if (s().status !== 'connected') return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    onCleanup(() => window.clearInterval(timer));
  });
  const elapsed = () => {
    const joined = myVoiceState()?.joined_at;
    if (s().status !== 'connected' || !joined) return '';
    const secs = Math.max(0, Math.floor((now() - Date.parse(joined)) / 1000));
    const h = Math.floor(secs / 3600);
    const m = Math.floor((secs % 3600) / 60);
    const sec = String(secs % 60).padStart(2, '0');
    return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
  };
  /** Only a connection in trouble gets an icon; a healthy one is the status dot. */
  const qualityIcon = () => {
    switch (s().quality) {
      case 'poor':
        return 'fa-triangle-exclamation';
      case 'lost':
        return 'fa-xmark';
      default:
        return null;
    }
  };

  /**
   * The panel itself. Rendered in place on the rail; on mobile it is portaled to the
   * body, because AppShell's swipe track is `transform`ed and a `position: fixed` child
   * of a transformed ancestor is laid out against *that* box rather than the viewport -
   * which stretched this to the full 200vw track instead of the phone's width.
   */
  const panel = () => (
    <div
      class={`app-voice-dock ${
        props.variant === 'mobile'
          ? 'fixed inset-x-3 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-30 rounded-2xl border border-border shadow-2xl shadow-black/45 md:hidden'
          : ''
      } ${appUserDock} space-y-2 px-2.5 py-2.5`}
      data-voice-dock
    >
        {/* Where you are, and the two controls worth reaching for without looking. */}
        <div class="flex items-center gap-1">
          <button
            type="button"
            class="flex min-w-0 flex-1 items-center gap-1.5 rounded-lg px-1.5 py-1 text-start transition-colors hover:bg-accent/50"
            aria-label={t('voice.stats.title')}
            title={t('voice.stats.title')}
            onClick={(e) => toggleVoiceStats(e.currentTarget)}
          >
            <span class={`flex min-w-0 flex-1 items-center gap-1.5 text-[13px] font-semibold leading-tight ${statusTone()}`}>
              <Show when={qualityIcon()} fallback={<span class="size-2 shrink-0 rounded-full bg-current" aria-hidden="true" />}>
                {(icon) => <Icon class={`fa-solid ${icon()} shrink-0 text-[11px]`} aria-hidden="true" />}
              </Show>
              <span class="truncate">{statusText()}</span>
            </span>
            <Show when={s().encrypted}>
              <Icon class="fa-solid fa-lock shrink-0 text-[10px] text-muted-foreground" aria-hidden="true" title={t('voice.e2ee')} />
            </Show>
          </button>
          <IconButton
            size="sm"
            icon="fa-solid fa-wind"
            label={noiseSuppressionEnabled() ? t('voice.noiseSuppressionOff') : t('voice.noiseSuppressionOn')}
            active={noiseSuppressionEnabled()}
            onClick={toggleNoiseSuppression}
          />
          <IconButton
            size="sm"
            icon="fa-solid fa-phone-slash"
            label={t('voice.leave')}
            tone="danger"
            onClick={() => void leaveVoiceRoom()}
          />
        </div>

        {/* The room, on its own line so a long name has the full width to be read in. */}
        <button
          type="button"
          class="group flex w-full items-center gap-1.5 rounded-lg px-1.5 py-0.5 text-start text-xs leading-tight text-muted-foreground transition-colors hover:bg-accent/40 hover:text-foreground"
          title={`${roomName()} / ${spaceName()}`}
          onClick={() => navigate(href())}
        >
          <Icon class={`fa-solid ${s().stage ? 'fa-microphone-stage' : s().spaceId ? 'fa-volume-high' : 'fa-phone'} shrink-0 text-[10px] text-muted-foreground/70`} aria-hidden="true" />
          <span class="min-w-0 flex-1 truncate">
            <span class="font-medium text-foreground/90 group-hover:text-foreground">{roomName()}</span>{' '}
            <span class="text-muted-foreground/60">/ {spaceName()}</span>
          </span>
          {/* The time in the call shares this line: beside the status it pushed "Voice
              connected" down to "Voice co…" in the rail's width. */}
          <Show when={elapsed()}>
            <span class="shrink-0 font-mono text-[11px] tabular-nums text-muted-foreground" data-voice-elapsed>
              {elapsed()}
            </span>
          </Show>
          <Icon class="fa-solid fa-chevron-right shrink-0 text-[9px] text-muted-foreground/50 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
        </button>

        <Show when={cameFrom()}>
          {(room) => (
            <div class="flex items-center gap-2 rounded-lg bg-muted/45 py-1.5 pe-1.5 ps-2.5 text-xs leading-snug" role="status" data-voice-inactive>
              <span class="min-w-0 flex-1 text-muted-foreground">{t('voice.movedInactive')}</span>
              <button
                type="button"
                class="h-7 shrink-0 rounded-md px-2 font-medium text-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                title={room().name}
                onClick={() => void joinVoiceRoom(room().id).catch((err) => console.warn('[voice] going back failed', err))}
              >
                {t('voice.goBack')}
              </button>
            </div>
          )}
        </Show>

        {/* Who is in it. Speaking rings come from the same active-speaker data as the tiles. */}
        <Show when={participants().length > 0}>
          <div
            class="flex flex-wrap items-center gap-1.5 px-1.5"
            aria-label={t('voice.participants', { count: participants().length })}
          >
            <For each={shown()}>
              {(st) => (
                <span
                  class={`shrink-0 rounded-full ring-2 transition-[box-shadow,ring-color] duration-150 ${
                    voice.speaking[st.user_id] ? 'ring-status-online' : 'ring-transparent'
                  }`}
                  title={nameOf(st)}
                  onContextMenu={(e) =>
                    openVoiceUserMenu(e, {
                      userId: st.user_id,
                      roomId: s().roomId ?? '',
                      spaceId: s().spaceId ?? undefined,
                    })
                  }
                >
                  <MessageAvatar name={nameOf(st)} avatar={avatarOf(st)} user={st.user ?? st.user_id} class="size-6 text-[10px]" />
                </span>
              )}
            </For>
            <Show when={overflow() > 0}>
              <span class="flex size-6 shrink-0 items-center justify-center rounded-full border border-white/10 bg-muted/70 text-[10px] font-semibold text-muted-foreground">
                +{overflow()}
              </span>
            </Show>
          </div>
        </Show>

        {/* Everything else, as wide buttons rather than a row of small squares. */}
        <Show when={inAudience() && perms().speak}>
          <button
            type="button"
            class={`${actionPill} w-full ${handUp() ? actionOn : actionIdle}`}
            aria-pressed={perms().muteMembers ? undefined : handUp()}
            data-dock-stage
            onClick={() => void stageAct(() => (perms().muteMembers ? setOnStage(s().roomId!, true) : setHandRaised(s().roomId!, !handUp())))}
          >
            <Icon class={`fa-solid ${perms().muteMembers ? 'fa-arrow-up' : 'fa-hand'} text-[11px]`} aria-hidden="true" />
            <span class="truncate">
              {perms().muteMembers ? t('voice.stage.goOnStage') : handUp() ? t('voice.stage.lowerHand') : t('voice.stage.raiseHand')}
            </span>
          </button>
        </Show>
        <Show when={!inAudience()}>
          <div class="flex items-center gap-1.5">
            <button
              type="button"
              class={`${actionPill} ${s().camera ? actionOn : actionIdle}`}
              aria-pressed={s().camera}
              disabled={!perms().video || !videoReady()}
              title={s().camera ? t('voice.cameraOff') : t('voice.cameraOn')}
              onClick={toggleCamera}
            >
              <Icon class={`fa-solid ${s().camera ? 'fa-video' : 'fa-video-slash'} text-[11px]`} aria-hidden="true" />
              <span class="truncate">{t('voice.dockCamera')}</span>
            </button>
            <button
              type="button"
              class={`${actionPill} ${s().screen ? actionOn : actionIdle}`}
              aria-pressed={s().screen}
              disabled={!perms().video || !videoReady() || typeof navigator.mediaDevices?.getDisplayMedia !== 'function'}
              title={s().screen ? t('voice.stopSharing') : t('voice.shareScreen')}
              onClick={() => (s().screen ? void setScreenShareEnabled(false) : openScreenShareDialog())}
            >
              <Icon class="fa-solid fa-display text-[11px]" aria-hidden="true" />
              <span class="truncate">{t('voice.dockScreen')}</span>
            </button>
          </div>
        </Show>
    </div>
  );

  return (
    <Show when={visible()}>
      <Show when={props.variant === 'mobile'} fallback={panel()}>
        <Portal mount={document.body}>{panel()}</Portal>
      </Show>
    </Show>
  );
};
