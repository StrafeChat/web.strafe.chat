import { Icon } from '../ui/Icon';
import type { Component } from 'solid-js';
import { createEffect, createMemo, onCleanup, Show } from 'solid-js';
import type { VoiceState } from '../../api/voice';
import { hasStreamAudio, setStreamMuted, setStreamWatching, trackFor, voice } from '../../stores/voice';
import { voiceSettings } from '../../stores/voiceSettings';
import { MessageAvatar } from '../messageList/MessageAvatar';
import { Tooltip } from '../ui/Tooltip';
import { t } from '../../i18n';
import { BotTag } from '../BotTag';
import { Button } from '../ui/Button';

export interface VoiceTileProps {
  state: VoiceState;
  name: string;
  avatar?: string;
  /** A participant's own tile (camera or avatar) or their shared screen. */
  kind: 'user' | 'screen';
  isLocal: boolean;
  /** Spotlighted: fills the stage, others move to the strip. */
  focused?: boolean;
  /** Rendered in the small strip beside the spotlight. */
  compact?: boolean;
  /** Exact size from the stage's layout (see VoiceStage); the strip sizes itself. */
  width?: number;
  height?: number;
  onClick?: () => void;
  onContextMenu?: (e: MouseEvent) => void;
}

/**
 * One tile on the voice stage. Video tracks are attached straight to the element by
 * LiveKit; everything else (name, mute / deafen / camera badges, the speaking ring)
 * comes from the server's voice state.
 */
export const VoiceTile: Component<VoiceTileProps> = (props) => {
  let videoEl: HTMLVideoElement | undefined;
  let tileEl: HTMLDivElement | undefined;
  const media = () => voice.media[props.state.user_id];
  const sid = () => (props.kind === 'screen' ? media()?.screen : media()?.camera);
  // A memo, so the attach effect below only re-runs when the Track object itself
  // changes: any other store write would detach and re-attach the element, and under
  // adaptive stream that pauses and restarts the subscription on the server.
  const track = createMemo(() => trackFor(sid()));
  const speaking = () => props.kind === 'user' && !!voice.speaking[props.state.user_id];
  const mirrored = () => props.kind === 'user' && props.isLocal && voiceSettings.mirrorCamera;

  createEffect(() => {
    const tr = track();
    const el = videoEl;
    if (!tr || !el) return;
    tr.attach(el);
    onCleanup(() => {
      tr.detach(el);
    });
  });

  const muted = () => props.state.self_mute || props.state.mute;
  const streamMuted = () => !!voice.streamMuted[props.state.user_id];
  const unwatched = () => props.kind === 'screen' && !props.isLocal && !!voice.unwatched[props.state.user_id];
  const showStreamMute = () => props.kind === 'screen' && !props.isLocal && hasStreamAudio(props.state.user_id);
  function toggleFullscreen(e: MouseEvent) {
    e.stopPropagation();
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    else void tileEl?.requestFullscreen?.().catch(() => undefined);
  }
  const deafened = () => props.state.self_deaf || props.state.deaf;

  /** Small square badges in a tile's corners; dark so they read over video too. */
  const badge = 'flex size-6 items-center justify-center rounded-md bg-black/60 text-white';
  const badgeAlert = 'flex size-6 items-center justify-center rounded-md bg-destructive text-white';
  const streamButton = 'flex size-7 items-center justify-center rounded-md text-white/90 transition-colors hover:bg-white/15';

  return (
    <div
      ref={(el) => {
        tileEl = el;
      }}
      role={props.onClick ? 'button' : undefined}
      tabIndex={props.onClick ? 0 : undefined}
      class={`app-voice-tile group relative flex shrink-0 items-center justify-center overflow-hidden rounded-xl bg-card ring-inset transition-shadow duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
        speaking() ? 'app-active ring-2 ring-status-online' : 'ring-1 ring-border/60 hover:ring-border'
      } ${props.compact ? 'h-24 w-40' : ''} ${props.onClick ? 'cursor-pointer' : ''}`}
      style={props.compact ? undefined : { width: `${props.width ?? 0}px`, height: `${props.height ?? 0}px` }}
      onClick={() => props.onClick?.()}
      onKeyDown={(e) => {
        if ((e.key === 'Enter' || e.key === ' ') && props.onClick) {
          e.preventDefault();
          props.onClick();
        }
      }}
      onContextMenu={(e) => props.onContextMenu?.(e)}
      data-voice-tile={`${props.state.user_id}${props.kind === 'screen' ? ':screen' : ''}`}
      data-speaking={speaking() ? 'true' : undefined}
    >
      <video
        ref={(el) => {
          videoEl = el;
        }}
        class={`size-full bg-black ${props.kind === 'screen' ? 'object-contain' : 'object-cover'} ${track() ? '' : 'hidden'} ${
          mirrored() ? '[transform:scaleX(-1)]' : ''
        }`}
        autoplay
        playsinline
        muted
      />
      <Show when={!track()}>
        <Show
          when={props.kind === 'user'}
          fallback={
            <Show
              when={unwatched()}
              fallback={
                <div class="flex flex-col items-center gap-2 text-muted-foreground">
                  <Icon class="fa-solid fa-display text-xl" aria-hidden="true" />
                  <span class="text-xs font-medium">{t('voice.streamLoading')}</span>
                </div>
              }
            >
              {/* Stopped watching: nothing is downloaded, and one click brings it back. */}
              <div class="flex flex-col items-center gap-2 px-4 text-center text-muted-foreground" data-stream-unwatched>
                <Icon class="fa-solid fa-eye-slash text-xl" aria-hidden="true" />
                <Show when={!props.compact}>
                  <span class="max-w-[16rem] text-xs leading-snug">{t('voice.notWatching', { name: props.name })}</span>
                </Show>
                <Button
                  size="sm"
                  onClick={(e: MouseEvent) => {
                    e.stopPropagation();
                    setStreamWatching(props.state.user_id, true);
                  }}
                >
                  {t('voice.watchStream')}
                </Button>
              </div>
            </Show>
          }
        >
          <MessageAvatar
            name={props.name}
            avatar={props.avatar}
            user={props.state.user ?? props.state.user_id}
            class={`ring-offset-2 ring-offset-card transition-shadow duration-150 ${
              props.compact ? 'size-12 text-lg' : props.focused ? 'size-28 text-4xl' : 'size-20 text-2xl'
            } ${speaking() ? 'ring-2 ring-status-online' : ''}`}
          />
        </Show>
      </Show>

      {/* A scrim under the name, only where there is a picture to read it against. */}
      <Show when={track()}>
        <div class="pointer-events-none absolute inset-x-0 bottom-0 h-12 bg-gradient-to-t from-black/60 to-transparent" aria-hidden="true" />
      </Show>

      <Show when={props.kind === 'screen' && !unwatched()}>
        <span class="pointer-events-none absolute start-2 top-2 rounded bg-destructive px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-white">
          {t('voice.liveBadge')}
        </span>
      </Show>

      {/* Name */}
      <div class="pointer-events-none absolute bottom-2 start-2 flex max-w-[calc(100%-5.5rem)] items-center gap-1.5 rounded-md bg-black/60 px-2 py-0.5 text-xs font-medium text-white">
        <Show when={props.kind === 'screen'}>
          <Icon class="fa-solid fa-display text-[10px] text-white/80" aria-hidden="true" />
        </Show>
        <span class="truncate">{props.kind === 'screen' ? t('voice.screenOf', { name: props.name }) : props.name}</span>
        <Show when={props.kind === 'user'}>
          <BotTag bot={props.state.user?.bot} size="xs" />
        </Show>
        <Show when={props.isLocal && props.kind === 'user'}>
          <span class="text-white/60">· {t('voice.you')}</span>
        </Show>
      </div>

      {/* Status badges. Priority speaker only shows while it is doing something - while
          they talk and everyone else is turned down - not as a permanent label on whoever
          holds the permission (every space owner). */}
      <Show when={props.kind === 'user' && (muted() || deafened() || props.state.self_stream || (props.state.priority_speaker && speaking()))}>
        <div class="pointer-events-none absolute bottom-2 end-2 flex items-center gap-1">
          <Show when={props.state.priority_speaker && speaking()}>
            <span class={badge} title={t('voice.status.priority')}>
              <Icon class="fa-solid fa-bullhorn text-[10px]" aria-hidden="true" />
            </span>
          </Show>
          <Show when={props.state.self_stream}>
            <span class={badge} title={t('voice.status.streaming')}>
              <Icon class="fa-solid fa-display text-[10px]" aria-hidden="true" />
            </span>
          </Show>
          <Show when={muted()}>
            <span
              class={props.state.mute ? badgeAlert : badge}
              title={props.state.mute ? t('voice.status.serverMuted') : t('voice.status.muted')}
            >
              <Icon class="fa-solid fa-microphone-slash text-[10px]" aria-hidden="true" />
            </span>
          </Show>
          <Show when={deafened()}>
            <span
              class={props.state.deaf ? badgeAlert : badge}
              title={props.state.deaf ? t('voice.status.serverDeafened') : t('voice.status.deafened')}
            >
              <Icon class="fa-solid fa-volume-xmark text-[10px]" aria-hidden="true" />
            </span>
          </Show>
        </div>
      </Show>

      {/* A stream's own controls: mute its sound (the sharer's voice keeps playing) and
          fullscreen. On hover, and the mute stays up while it is on so it is never forgotten. */}
      <Show when={props.kind === 'screen' && track() && !props.compact}>
        <div class="absolute end-2 top-2 flex items-center gap-0.5 rounded-lg bg-black/60 p-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100 data-[pinned=true]:opacity-100" data-pinned={streamMuted() ? 'true' : undefined}>
          <Show when={showStreamMute()}>
            <Tooltip label={streamMuted() ? t('voice.menu.unmuteStream') : t('voice.menu.muteStream')} inline side="bottom">
              <button
                type="button"
                class={streamMuted() ? 'flex size-7 items-center justify-center rounded-md bg-destructive text-white' : streamButton}
                aria-label={streamMuted() ? t('voice.menu.unmuteStream') : t('voice.menu.muteStream')}
                aria-pressed={streamMuted()}
                data-stream-mute
                onClick={(e) => {
                  e.stopPropagation();
                  setStreamMuted(props.state.user_id, !streamMuted());
                }}
              >
                <Icon class={`fa-solid ${streamMuted() ? 'fa-volume-xmark' : 'fa-volume-high'} text-xs`} aria-hidden="true" />
              </button>
            </Tooltip>
          </Show>
          <Show when={!props.isLocal}>
            <Tooltip label={t('voice.stopWatching')} inline side="bottom">
              <button
                type="button"
                class={streamButton}
                aria-label={t('voice.stopWatching')}
                data-stream-stop-watching
                onClick={(e) => {
                  e.stopPropagation();
                  if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
                  setStreamWatching(props.state.user_id, false);
                }}
              >
                <Icon class="fa-solid fa-eye-slash text-xs" aria-hidden="true" />
              </button>
            </Tooltip>
          </Show>
          <Tooltip label={t('voice.fullscreen')} inline side="bottom">
            <button type="button" class={streamButton} aria-label={t('voice.fullscreen')} onClick={toggleFullscreen}>
              <Icon class="fa-solid fa-expand text-xs" aria-hidden="true" />
            </button>
          </Tooltip>
        </div>
      </Show>

      <Show when={props.kind === 'user' && !props.state.connected}>
        <Tooltip label={t('voice.connecting')} inline side="top">
          <span class={`absolute end-2 top-2 ${badge}`}>
            <span class="size-3 animate-spin rounded-full border-2 border-white/75 border-t-transparent" />
          </span>
        </Tooltip>
      </Show>
    </div>
  );
};
