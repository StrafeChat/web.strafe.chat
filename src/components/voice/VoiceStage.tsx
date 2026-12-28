import { Icon } from '../ui/Icon';
import type { Component } from 'solid-js';
import { createEffect, createMemo, createSignal, For, onCleanup, onMount, Show } from 'solid-js';
import type { VoiceState } from '../../api/voice';
import type { RoomParticipant } from '../../api/rooms';
import { auth } from '../../stores/auth';
import {
  CallEncryptionUnsupportedError,
  enableAudioPlayback,
  inAudience,
  isConnectedTo,
  joinVoiceRoom,
  leaveVoiceRoom,
  myVoiceState,
  noiseSuppressionEnabled,
  ringMembers,
  setHandRaised,
  setOnStage,
  setScreenShareEnabled,
  setVoice,
  setVoiceFocus,
  setVoiceStageVisible,
  toggleCamera,
  toggleDeafen,
  toggleMute,
  toggleNoiseSuppression,
  voice,
  voiceStatesForRoom,
} from '../../stores/voice';
import { voiceSettings } from '../../stores/voiceSettings';
import { spaceMembers } from '../../stores/spaceMembers';
import { voicePermsFor, voiceParticipantName } from '../../lib/voice/perms';
import { resolveSpaceUser } from '../../lib/spaceProfile';
import { stageAct, stageSpeakers } from '../../lib/voice/stage';
import { StageAudience } from './StageAudience';
import { VoiceTile } from './VoiceTile';
import { openVoiceUserMenu } from './VoiceUserMenu';
import { toggleVoiceStats } from './VoiceStatsPopover';
import { openScreenShareDialog } from './ScreenShareDialog';
import { Button } from '../ui/Button';
import { IconButton } from '../ui/IconButton';
import { EmptyState } from '../ui/EmptyState';
import { Tooltip } from '../ui/Tooltip';
import { ApiError } from '../../api/ApiError';
import { ownTimeoutIn } from '../../stores/timeouts';
import { formatDate, t } from '../../i18n';
import { isDesktop } from '../../desktop/env';

export interface VoiceStageProps {
  roomId: string;
  /** Present for space voice rooms; PMs and group PMs have none. */
  spaceId?: string;
  /** For a PM call, the room's participants (names / avatars). */
  participants?: RoomParticipant[];
  /** Name shown in the empty state ("Start a call with …" / room name). */
  roomName: string;
  kind: 'space' | 'call';
  /** A stage room: tiles only for who is on stage, the audience in a list under them. */
  stage?: boolean;
  /** Fill the page (space voice room) or sit above the messages (PM call). */
  layout?: 'page' | 'panel';
}

interface Tile {
  key: string;
  state: VoiceState;
  kind: 'user' | 'screen';
}

/** Call controls: the same square, rounded-lg shape as every other toolbar button. */
const controlBase =
  'flex size-10 items-center justify-center rounded-lg text-[15px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40';
const controlIdle = 'text-foreground hover:bg-accent';
/** Something of yours that is off and normally on (mic, sound). */
const controlOff = 'bg-destructive/15 text-destructive hover:bg-destructive/25';
/** Something you turned on (camera, screen, noise suppression). */
const controlOn = 'bg-accent text-accent-foreground hover:bg-accent/80';
/** A quiet one-line notice above the tiles. */
const notice = 'mx-auto flex max-w-lg items-center gap-2 rounded-lg border border-border/60 bg-card px-3 py-1.5 text-xs text-muted-foreground';

/** Space between tiles, px (matches `gap-2`). */
const TILE_GAP = 8;
/** Height of the strip of tiles under a spotlight, px (VoiceTile's `h-24`) plus its gap. */
const STRIP_HEIGHT = 96 + TILE_GAP;
const ASPECT = 16 / 9;

/**
 * The largest 16:9 tile size at which `count` tiles fit in a `width` x `height` box, and
 * the column count that gets there. Measured rather than left to CSS on purpose: a tile
 * whose height came from `aspect-video` on a full-width box ignored the box's height, so
 * on a short stage (a call above a PM, a small window) the tiles ran over the controls.
 */
export function fitTiles(width: number, height: number, count: number, gap = TILE_GAP): { cols: number; w: number; h: number } {
  if (count <= 0 || width <= 0 || height <= 0) return { cols: 1, w: 0, h: 0 };
  let best = { cols: 1, w: 0, h: 0 };
  for (let cols = 1; cols <= count; cols++) {
    const rows = Math.ceil(count / cols);
    const cellW = (width - gap * (cols - 1)) / cols;
    const cellH = (height - gap * (rows - 1)) / rows;
    const w = Math.floor(Math.min(cellW, cellH * ASPECT));
    if (w > best.w) best = { cols, w, h: Math.floor(w / ASPECT) };
  }
  return best;
}

/**
 * The voice view: tiles for everyone in the room (camera or avatar, plus one per
 * shared screen), a spotlight when a tile is clicked, and the call controls. Used by
 * the space voice room page and the call panel above a PM.
 */
export const VoiceStage: Component<VoiceStageProps> = (props) => {
  const me = () => auth.user?.id;
  const connected = () => isConnectedTo(props.roomId);
  const states = createMemo(() =>
    [...voiceStatesForRoom(props.roomId)].sort((a, b) => a.joined_at.localeCompare(b.joined_at))
  );
  const timedOut = () => ownTimeoutIn(props.spaceId);
  const perms = createMemo(() => voicePermsFor(me(), props.spaceId, props.roomId));
  const [joinError, setJoinError] = createSignal<string | null>(null);
  const [busy, setBusy] = createSignal(false);

  createEffect(() => {
    setVoiceStageVisible(connected());
  });
  onCleanup(() => setVoiceStageVisible(false));

  function nameOf(st: VoiceState): string {
    if (props.participants) {
      const p = props.participants.find((x) => x.id === st.user_id);
      if (p) return p.display_name || p.username;
    }
    return voiceParticipantName(st.user_id, st, props.spaceId);
  }
  function avatarOf(st: VoiceState): string | undefined {
    if (props.participants) {
      const p = props.participants.find((x) => x.id === st.user_id);
      if (p?.avatar) return p.avatar;
    }
    if (props.spaceId) {
      // A space room: their space avatar here when they set one, else their global one.
      const m = spaceMembers.bySpaceId[props.spaceId]?.find((x) => x.id === st.user_id);
      const a = resolveSpaceUser(props.spaceId, st.user_id, m ?? st.user).avatar;
      if (a) return a;
    }
    return st.user?.avatar;
  }

  const tiles = createMemo((): Tile[] => {
    const out: Tile[] = [];
    for (const st of props.stage ? stageSpeakers(states()) : states()) {
      out.push({ key: st.user_id, state: st, kind: 'user' });
      if (st.self_stream || voice.media[st.user_id]?.screen) out.push({ key: `${st.user_id}:screen`, state: st, kind: 'screen' });
    }
    return out;
  });
  const focusedTile = createMemo(() => (voice.focus ? tiles().find((x) => x.key === voice.focus) : undefined));
  const stripTiles = createMemo(() => (focusedTile() ? tiles().filter((x) => x.key !== voice.focus) : []));

  // The tile area is measured and tiles get exact pixel sizes (see fitTiles).
  let areaEl: HTMLDivElement | undefined;
  const [area, setArea] = createSignal({ w: 0, h: 0 });
  onMount(() => {
    const el = areaEl;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const r = entries[0]?.contentRect;
      if (r) setArea({ w: r.width, h: r.height });
    });
    ro.observe(el);
    onCleanup(() => ro.disconnect());
  });
  const gridSize = createMemo(() => fitTiles(area().w, area().h, tiles().length));
  const focusSize = createMemo(() => {
    const { w, h } = area();
    return fitTiles(w, stripTiles().length > 0 ? h - STRIP_HEIGHT : h, 1);
  });
  const call = () => voice.calls[props.roomId];
  const ringingNames = createMemo(() => {
    const c = call();
    if (!c || c.ringing.length === 0) return '';
    return c.ringing
      .map((uid) => {
        const p = props.participants?.find((x) => x.id === uid);
        return p ? p.display_name || p.username : '…';
      })
      .join(', ');
  });
  const notInCall = createMemo(() => {
    if (props.kind !== 'call' || !props.participants) return [] as string[];
    const inRoom = new Set(states().map((s) => s.user_id));
    return props.participants.filter((p) => !inRoom.has(p.id) && p.id !== me()).map((p) => p.id);
  });

  async function join(video: boolean) {
    setJoinError(null);
    setBusy(true);
    try {
      await joinVoiceRoom(props.roomId, { video });
    } catch (err) {
      if (err instanceof CallEncryptionUnsupportedError) {
        // In the desktop app "try another browser" is no help: the engine is the shell's.
        // Say which part is missing - WebRTC altogether (distribution WebKitGTK builds on
        // Linux leave it out), or only the encoded-frame transforms encryption needs.
        setJoinError(
          isDesktop()
            ? t(typeof RTCPeerConnection === 'undefined' ? 'voice.errors.desktopNoWebRtc' : 'voice.errors.desktopNoE2ee')
            : t('voice.errors.e2eeUnsupported'),
        );
      } else if (err instanceof ApiError) {
        if (err.status === 403) setJoinError(t('voice.noConnect'));
        else if (err.status === 409) setJoinError(t('voice.full'));
        else setJoinError(err.message);
      } else {
        setJoinError(t('voice.errors.joinFailed'));
      }
    } finally {
      setBusy(false);
    }
  }

  const s = () => voice.session;
  /** Listening to this stage: no microphone, camera or screen, and a hand to raise. */
  const listening = () => props.stage === true && connected() && inAudience();
  const handUp = () => !!myVoiceState()?.hand_raised_at;
  const [stageBusy, setStageBusy] = createSignal(false);
  async function act(action: () => Promise<unknown>) {
    if (stageBusy()) return;
    setStageBusy(true);
    await stageAct(action);
    setStageBusy(false);
  }
  const micOff = () => s().selfMute || s().selfDeaf || s().serverMute || s().suppress;
  // These controls replace Join the moment a join starts, but camera and screen wait for
  // the call's frame encryption: until it is on, anything published would go out
  // unencrypted (the store refuses it too).
  const videoReady = () => s().status !== 'connecting' && s().encrypted;
  /** Connected participants we don't hold a media key for yet - their audio and video
   * can't be decrypted until their key arrives, which is normally a moment. */
  const unkeyed = createMemo(() => {
    if (!connected() || !s().encrypted) return [] as string[];
    const keyed = new Set(s().keyed);
    // Match on the identity the server issued: in a room shared with another instance
    // it is the federated form, not "<user id>.<session id>".
    return states()
      // Nobody in a stage's audience sends anything, so they hand out no key.
      .filter((st) => st.connected && (!props.stage || st.speaker) && !keyed.has(st.identity ?? `${st.user_id}.${st.session_id}`))
      .map((st) => nameOf(st));
  });
  const emptyText = () =>
    props.stage
      ? !connected()
        ? t('voice.stage.about')
        : perms().muteMembers
          ? t('voice.stage.emptyModerator')
          : t('voice.stage.empty')
      : props.kind === 'call' ? t('voice.emptyCall', { name: props.roomName }) : t('voice.empty');

  const qualityTone = () => {
    switch (s().quality) {
      case 'poor':
        return 'text-warning';
      case 'lost':
        return 'text-destructive';
      default:
        return 'text-foreground';
    }
  };

  const joinButtons = () => (
    <div class="flex flex-col items-center gap-2">
      <div class="flex flex-wrap items-center justify-center gap-2">
        <Button loading={busy()} disabled={busy() || !perms().connect} onClick={() => void join(false)}>
          <Icon class={`fa-solid ${props.kind === 'call' ? 'fa-phone' : 'fa-volume-high'} text-xs`} aria-hidden="true" />
          {props.stage ? t('voice.stage.join') : props.kind === 'call' ? (states().length > 0 ? t('voice.joinCall') : t('voice.startCall')) : t('voice.join')}
        </Button>
        <Show when={perms().video && !props.stage}>
          <Button variant="outline" loading={busy()} disabled={busy() || !perms().connect} onClick={() => void join(true)}>
            <Icon class="fa-solid fa-video text-xs" aria-hidden="true" />
            {props.kind === 'call' && states().length === 0 ? t('voice.startVideoCall') : t('voice.joinWithVideo')}
          </Button>
        </Show>
      </div>
      <Show when={!perms().connect}>
        <p class="text-xs text-muted-foreground">
          {timedOut() ? t('timeouts.notice', { date: formatDate(timedOut()!, { dateStyle: 'medium', timeStyle: 'short' }) }) : t('voice.noConnect')}
        </p>
      </Show>
      <Show when={joinError()}>
        <p class="max-w-md text-center text-xs text-destructive">{joinError()}</p>
      </Show>
    </div>
  );

  return (
    <div
      class={`app-voice-stage relative flex min-h-0 flex-col ${props.layout === 'panel' ? 'h-full bg-muted/20' : 'flex-1'}`}
      data-voice-stage={props.roomId}
    >
      {/* A call above a PM has no header of its own to carry these; a space voice room's
          page header shows them instead. */}
      <Show when={props.kind === 'call' && connected() && (s().encrypted || ringingNames())}>
        <div class="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 px-3 pt-2 text-xs text-muted-foreground">
          <Show when={s().encrypted}>
            <span class="inline-flex items-center gap-1.5">
              <Icon class="fa-solid fa-lock text-[10px]" aria-hidden="true" />
              {t('voice.e2ee')}
            </span>
          </Show>
          <Show when={ringingNames()}>
            <span class="inline-flex items-center gap-1.5 text-foreground">
              <Icon class="fa-solid fa-bell text-[10px] text-primary" aria-hidden="true" />
              {t('voice.ringing', { names: ringingNames() })}
            </span>
          </Show>
        </div>
      </Show>

      <div class="flex shrink-0 flex-col gap-1.5 px-3 pt-2 empty:hidden">
        <Show when={connected() && (s().audioBlocked || s().videoBlocked)}>
          <div class="mx-auto">
            <Button size="sm" onClick={() => void enableAudioPlayback()}>
              <Icon class={`fa-solid ${s().videoBlocked ? 'fa-play' : 'fa-volume-high'} text-xs`} aria-hidden="true" />
              {s().videoBlocked ? t('voice.enablePlayback') : t('voice.enableAudio')}
            </Button>
          </div>
        </Show>
        <Show when={connected() && s().error}>
          {(key) => (
            <div class="mx-auto flex max-w-lg items-center gap-2 rounded-lg border border-destructive/40 bg-destructive/10 py-1.5 pe-1.5 ps-3 text-xs text-foreground" role="alert">
              <Icon class="fa-solid fa-circle-exclamation shrink-0 text-destructive" aria-hidden="true" />
              <span class="flex-1">{t(key())}</span>
              <IconButton size="sm" icon="fa-solid fa-xmark" label={t('common.close')} onClick={() => setVoice('session', 'error', null)} />
            </div>
          )}
        </Show>
        <Show when={props.stage && connected() && (listening() ? handUp() || !perms().speak : s().selfMute && !s().serverMute && !s().serverDeaf)}>
          <div class={notice} data-stage-notice>
            <Icon class={`fa-solid ${listening() && handUp() ? 'fa-hand' : 'fa-microphone-slash'} shrink-0 text-[10px]`} aria-hidden="true" />
            <span>{!listening() ? t('voice.stage.mutedOnStage') : handUp() ? t('voice.stage.waiting') : t('voice.stage.noSpeak')}</span>
          </div>
        </Show>
        <Show when={connected() && !listening() && (s().serverMute || s().serverDeaf || s().suppress)}>
          <div class={notice}>
            <Icon class="fa-solid fa-microphone-slash shrink-0 text-[10px] text-destructive" aria-hidden="true" />
            <span>{s().serverDeaf ? t('voice.serverDeafened') : s().serverMute ? t('voice.serverMuted') : t('voice.suppressed')}</span>
          </div>
        </Show>
        <Show when={connected() && !perms().vad && voiceSettings.inputMode === 'vad' && !(s().serverMute || s().serverDeaf || s().suppress)}>
          <div class={notice}>
            <Icon class="fa-solid fa-keyboard shrink-0 text-[10px]" aria-hidden="true" />
            <span>{t('voice.pttOnly')}</span>
          </div>
        </Show>
        <Show when={connected() && unkeyed().length > 0}>
          <div class={notice}>
            <span class="size-2.5 shrink-0 animate-spin rounded-full border-2 border-primary/80 border-t-transparent" aria-hidden="true" />
            <span>{t('voice.waitingForKeys', { names: unkeyed().join(', ') })}</span>
          </div>
        </Show>
      </div>

      {/* Tiles */}
      <div
        ref={(el) => {
          areaEl = el;
        }}
        class="relative flex min-h-0 flex-1 flex-col overflow-hidden p-3"
      >
        <Show
          when={tiles().length > 0}
          fallback={
            <EmptyState
              size="page"
              icon={props.stage ? 'fa-solid fa-microphone-stage' : props.kind === 'call' ? 'fa-solid fa-phone' : 'fa-solid fa-volume-high'}
              title={props.roomName}
              body={emptyText()}
              action={connected() ? undefined : <div class="mt-5">{joinButtons()}</div>}
              class="!p-4"
            />
          }
        >
          <Show
            when={focusedTile()}
            fallback={
              <div class="flex h-full flex-wrap content-center items-center justify-center gap-2">
                <For each={tiles()}>
                  {(tile) => (
                    <VoiceTile
                      state={tile.state}
                      kind={tile.kind}
                      name={nameOf(tile.state)}
                      avatar={avatarOf(tile.state)}
                      isLocal={tile.state.user_id === me()}
                      width={gridSize().w}
                      height={gridSize().h}
                      onClick={() => setVoiceFocus(tile.key)}
                      onContextMenu={(e) => openVoiceUserMenu(e, { userId: tile.state.user_id, roomId: props.roomId, spaceId: props.spaceId })}
                    />
                  )}
                </For>
              </div>
            }
          >
            {(focused) => (
              <div class="flex h-full flex-col items-center justify-center gap-2">
                <VoiceTile
                  state={focused().state}
                  kind={focused().kind}
                  name={nameOf(focused().state)}
                  avatar={avatarOf(focused().state)}
                  isLocal={focused().state.user_id === me()}
                  focused
                  width={focusSize().w}
                  height={focusSize().h}
                  onClick={() => setVoiceFocus(focused().key)}
                  onContextMenu={(e) => openVoiceUserMenu(e, { userId: focused().state.user_id, roomId: props.roomId, spaceId: props.spaceId })}
                />
                <Show when={stripTiles().length > 0}>
                  <div class="flex w-full shrink-0 justify-center gap-2 overflow-x-auto pb-0.5">
                    <For each={stripTiles()}>
                      {(tile) => (
                        <VoiceTile
                          state={tile.state}
                          kind={tile.kind}
                          name={nameOf(tile.state)}
                          avatar={avatarOf(tile.state)}
                          isLocal={tile.state.user_id === me()}
                          compact
                          onClick={() => setVoiceFocus(tile.key)}
                          onContextMenu={(e) => openVoiceUserMenu(e, { userId: tile.state.user_id, roomId: props.roomId, spaceId: props.spaceId })}
                        />
                      )}
                    </For>
                  </div>
                </Show>
              </div>
            )}
          </Show>
        </Show>
      </div>

      <Show when={props.stage}>
        <StageAudience
          roomId={props.roomId}
          spaceId={props.spaceId}
          states={states()}
          moderator={perms().muteMembers}
          nameOf={nameOf}
          avatarOf={avatarOf}
        />
      </Show>

      {/* Controls. Not connected with nobody here, the join buttons sit in the empty state. */}
      <Show when={connected() || tiles().length > 0}>
        <div class={`flex shrink-0 flex-wrap items-center justify-center px-3 pb-3 ${props.stage ? 'pt-3' : ''}`}>
          <Show when={connected()} fallback={joinButtons()}>
            <div class="flex flex-wrap items-center justify-center gap-1 rounded-xl border border-border/60 bg-card p-1.5 shadow-sm" role="toolbar" aria-label={t('voice.controls')}>
              <Show when={props.stage && (listening() ? perms().speak : true)}>
                <Show
                  when={listening()}
                  fallback={
                    <Button size="sm" variant="ghost" class="!h-10" loading={stageBusy()} data-stage-step-down onClick={() => void act(() => setOnStage(props.roomId, false))}>
                      <Icon class="fa-solid fa-arrow-down text-xs" aria-hidden="true" />
                      {t('voice.stage.stepDown')}
                    </Button>
                  }
                >
                  <Show
                    when={perms().muteMembers}
                    fallback={
                      <Button
                        size="sm"
                        variant={handUp() ? 'secondary' : 'primary'}
                        class="!h-10"
                        loading={stageBusy()}
                        aria-pressed={handUp()}
                        data-stage-raise-hand
                        onClick={() => void act(() => setHandRaised(props.roomId, !handUp()))}
                      >
                        <Icon class="fa-solid fa-hand text-xs" aria-hidden="true" />
                        {handUp() ? t('voice.stage.lowerHand') : t('voice.stage.raiseHand')}
                      </Button>
                    }
                  >
                    <Button size="sm" class="!h-10" loading={stageBusy()} data-stage-go-up onClick={() => void act(() => setOnStage(props.roomId, true))}>
                      <Icon class="fa-solid fa-arrow-up text-xs" aria-hidden="true" />
                      {t('voice.stage.goOnStage')}
                    </Button>
                  </Show>
                </Show>
                <span class="mx-1 h-6 w-px bg-border" aria-hidden="true" />
              </Show>
              <Show when={!listening()}>
                <Tooltip label={micOff() ? t('voice.unmute') : t('voice.mute')} inline side="top">
                  <button
                    type="button"
                    class={`${controlBase} ${micOff() ? controlOff : controlIdle}`}
                    aria-pressed={micOff()}
                    aria-label={micOff() ? t('voice.unmute') : t('voice.mute')}
                    disabled={s().serverMute || s().suppress}
                    onClick={toggleMute}
                  >
                    <Icon class={`fa-solid ${micOff() ? 'fa-microphone-slash' : 'fa-microphone'}`} aria-hidden="true" />
                  </button>
                </Tooltip>
              </Show>
              <Tooltip label={s().selfDeaf ? t('voice.undeafen') : t('voice.deafen')} inline side="top">
                <button
                  type="button"
                  class={`${controlBase} ${s().selfDeaf || s().serverDeaf ? controlOff : controlIdle}`}
                  aria-pressed={s().selfDeaf}
                  aria-label={s().selfDeaf ? t('voice.undeafen') : t('voice.deafen')}
                  disabled={s().serverDeaf}
                  onClick={toggleDeafen}
                >
                  <Icon class={`fa-solid ${s().selfDeaf || s().serverDeaf ? 'fa-volume-xmark' : 'fa-headphones'}`} aria-hidden="true" />
                </button>
              </Tooltip>
              <Show when={!listening()}>
                <Tooltip label={s().camera ? t('voice.cameraOff') : t('voice.cameraOn')} inline side="top">
                  <button
                    type="button"
                    class={`${controlBase} ${s().camera ? controlOn : controlIdle}`}
                    aria-pressed={s().camera}
                    aria-label={s().camera ? t('voice.cameraOff') : t('voice.cameraOn')}
                    disabled={!perms().video || !videoReady()}
                    onClick={toggleCamera}
                  >
                    <Icon class={`fa-solid ${s().camera ? 'fa-video' : 'fa-video-slash'}`} aria-hidden="true" />
                  </button>
                </Tooltip>
                <Tooltip label={s().screen ? t('voice.stopSharing') : t('voice.shareScreen')} inline side="top">
                  <button
                    type="button"
                    class={`${controlBase} ${s().screen ? controlOn : controlIdle}`}
                    aria-pressed={s().screen}
                    aria-label={s().screen ? t('voice.stopSharing') : t('voice.shareScreen')}
                    disabled={!perms().video || !videoReady() || typeof navigator.mediaDevices?.getDisplayMedia !== 'function'}
                    onClick={() => (s().screen ? void setScreenShareEnabled(false) : openScreenShareDialog())}
                  >
                    <Icon class="fa-solid fa-display" aria-hidden="true" />
                  </button>
                </Tooltip>

                <span class="mx-1 h-6 w-px bg-border" aria-hidden="true" />

                <Tooltip
                  label={noiseSuppressionEnabled() ? t('voice.noiseSuppressionOff') : t('voice.noiseSuppressionOn')}
                  inline
                  side="top"
                >
                  <button
                    type="button"
                    class={`${controlBase} ${noiseSuppressionEnabled() ? controlOn : controlIdle}`}
                    aria-pressed={noiseSuppressionEnabled()}
                    aria-label={noiseSuppressionEnabled() ? t('voice.noiseSuppressionOff') : t('voice.noiseSuppressionOn')}
                    onClick={toggleNoiseSuppression}
                  >
                    <Icon class="fa-solid fa-wind" aria-hidden="true" />
                  </button>
                </Tooltip>
              </Show>
              <Show when={props.kind === 'call' && notInCall().length > 0}>
                <Tooltip label={t('voice.ringAgain')} inline side="top">
                  <button
                    type="button"
                    class={`${controlBase} ${controlIdle}`}
                    aria-label={t('voice.ringAgain')}
                    onClick={() => void ringMembers(props.roomId, notInCall()).catch(() => undefined)}
                  >
                    <Icon class="fa-solid fa-bell" aria-hidden="true" />
                  </button>
                </Tooltip>
              </Show>
              <Tooltip label={t('voice.stats.title')} inline side="top">
                <button
                  type="button"
                  class={`${controlBase} hover:bg-accent ${qualityTone()}`}
                  aria-label={t('voice.stats.title')}
                  onClick={(e) => toggleVoiceStats(e.currentTarget)}
                >
                  <Icon class="fa-solid fa-gauge" aria-hidden="true" />
                </button>
              </Tooltip>

              <span class="mx-1 h-6 w-px bg-border" aria-hidden="true" />

              <Tooltip label={t('voice.leave')} inline side="top">
                <button
                  type="button"
                  class="flex h-10 w-12 items-center justify-center rounded-lg bg-destructive text-[15px] text-white transition-colors hover:bg-destructive/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  aria-label={t('voice.leave')}
                  onClick={() => void leaveVoiceRoom()}
                >
                  <Icon class="fa-solid fa-phone-slash" aria-hidden="true" />
                </button>
              </Tooltip>
            </div>
          </Show>
        </div>
      </Show>
    </div>
  );
};
