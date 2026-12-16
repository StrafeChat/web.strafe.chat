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

  return (
    <div
      ref={(el) => {
        tileEl = el;
      }}
      role={props.onClick ? 'button' : undefined}
      tabIndex={props.onClick ? 0 : undefined}
      class={`group relative flex shrink-0 items-center justify-center overflow-hidden rounded-2xl border bg-gradient-to-b from-card/90 via-card/75 to-background/95 shadow-lg shadow-black/30 ring-2 transition-[box-shadow,ring-color,border-color,transform] duration-200 ${
        speaking()
          ? 'border-status-online/40 ring-status-online shadow-[0_0_24px_-4px_color-mix(in_srgb,var(--color-status-online)_55%,transparent)]'
          : props.focused
            ? 'border-primary/40 ring-primary/60'
            : 'border-white/[0.08] ring-transparent hover:border-white/[0.16]'
      } ${props.compact ? 'h-24 w-40 rounded-xl' : ''} ${props.onClick ? 'cursor-pointer' : ''}`}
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
        {/* Subtle ambient radial glow behind avatar / placeholder */}
        <div
          class={`pointer-events-none absolute inset-0 transition-opacity duration-300 ${
            speaking()
              ? 'bg-[radial-gradient(circle_at_50%_46%,color-mix(in_srgb,var(--color-status-online)_22%,transparent),transparent_68%)] opacity-100'
              : 'bg-[radial-gradient(circle_at_50%_46%,color-mix(in_srgb,var(--color-primary)_10%,transparent),transparent_65%)] opacity-70'
          }`}
          aria-hidden="true"
        />
        <Show
          when={props.kind === 'user'}
          fallback={
            <Show
              when={unwatched()}
              fallback={
                <div class="relative flex flex-col items-center gap-2.5 text-muted-foreground">
                  <div class="flex size-12 items-center justify-center rounded-2xl border border-white/10 bg-black/35 backdrop-blur-sm">
                    <Icon class="fa-solid fa-display text-lg text-foreground/75" aria-hidden="true" />
                  </div>
                  <span class="text-xs font-medium">{t('voice.streamLoading')}</span>
                </div>
              }
            >
              {/* Stopped watching: nothing is downloaded, and one click brings it back. */}
              <div class="relative flex flex-col items-center gap-2.5 px-4 text-center text-muted-foreground" data-stream-unwatched>
                <div class="flex size-11 items-center justify-center rounded-2xl border border-white/10 bg-black/35">
                  <Icon class="fa-solid fa-eye-slash text-base text-muted-foreground" aria-hidden="true" />
                </div>
                <Show when={!props.compact}>
                  <span class="max-w-[16rem] text-xs leading-snug">{t('voice.notWatching', { name: props.name })}</span>
                </Show>
                <button
                  type="button"
                  class="rounded-full bg-primary px-3.5 py-1.5 text-xs font-semibold text-primary-foreground shadow-sm transition-all hover:bg-primary-hover active:scale-95"
                  onClick={(e) => {
                    e.stopPropagation();
                    setStreamWatching(props.state.user_id, true);
                  }}
                >
                  {t('voice.watchStream')}
                </button>
              </div>
            </Show>
          }
        >
          <div class="relative flex items-center justify-center">
            <Show when={speaking()}>
              <span
                class="pointer-events-none absolute -inset-2 rounded-full border-2 border-status-online/50 motion-safe:animate-ping"
                style={{ 'animation-duration': '1.8s' }}
                aria-hidden="true"
              />
            </Show>
            <MessageAvatar
              name={props.name}
              avatar={props.avatar}
              user={props.state.user ?? props.state.user_id}
              class={`relative shadow-xl shadow-black/40 transition-transform duration-200 ${
                props.compact ? 'size-12 text-lg' : props.focused ? 'size-32 text-4xl' : 'size-20 text-2xl'
              } ${speaking() ? 'scale-[1.03] ring-2 ring-status-online' : 'ring-2 ring-white/10'}`}
            />
          </div>
        </Show>
      </Show>

      {/* Bottom scrim so name + status pills stay legible over bright video */}
      <div
        class="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/75 via-black/30 to-transparent"
        aria-hidden="true"
      />

      {/* Top-left LIVE pill on shared screens */}
      <Show when={props.kind === 'screen' && !unwatched()}>
        <div class="pointer-events-none absolute start-2.5 top-2.5 flex items-center gap-1.5 rounded-full bg-destructive/90 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white shadow-md backdrop-blur-md">
          <span class="size-1.5 rounded-full bg-white motion-safe:animate-pulse" aria-hidden="true" />
          <span>{t('voice.liveBadge')}</span>
        </div>
      </Show>

      {/* Name pill */}
      <div class="pointer-events-none absolute bottom-2.5 start-2.5 flex max-w-[calc(100%-5.5rem)] items-center gap-1.5 rounded-full border border-white/10 bg-black/60 px-2.5 py-1 text-xs font-medium text-white shadow-sm backdrop-blur-md">
        <Show when={speaking()}>
          <span class="flex h-3 items-end gap-[2px]" aria-hidden="true">
            <span class="voice-eq-bar h-full w-[2px] rounded-full bg-status-online" style={{ 'animation-delay': '0ms' }} />
            <span class="voice-eq-bar h-full w-[2px] rounded-full bg-status-online" style={{ 'animation-delay': '180ms' }} />
            <span class="voice-eq-bar h-full w-[2px] rounded-full bg-status-online" style={{ 'animation-delay': '340ms' }} />
          </span>
        </Show>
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

      {/* Status badges */}
      <Show when={props.kind === 'user' && (muted() || deafened() || props.state.self_stream || props.state.priority_speaker)}>
        <div class="pointer-events-none absolute bottom-2.5 end-2.5 flex items-center gap-1">
          <Show when={props.state.priority_speaker}>
            <span
              class="flex size-6 items-center justify-center rounded-full border border-amber-400/30 bg-black/65 text-amber-300 backdrop-blur-md"
              title={t('voice.status.priority')}
            >
              <Icon class="fa-solid fa-bullhorn text-[10px]" aria-hidden="true" />
            </span>
          </Show>
          <Show when={props.state.self_stream}>
            <span
              class="flex size-6 items-center justify-center rounded-full border border-white/15 bg-black/65 text-white backdrop-blur-md"
              title={t('voice.status.streaming')}
            >
              <Icon class="fa-solid fa-display text-[10px]" aria-hidden="true" />
            </span>
          </Show>
          <Show when={muted()}>
            <span
              class={`flex size-6 items-center justify-center rounded-full border backdrop-blur-md ${
                props.state.mute
                  ? 'border-destructive/50 bg-destructive/85 text-white'
                  : 'border-white/15 bg-black/65 text-white'
              }`}
              title={props.state.mute ? t('voice.status.serverMuted') : t('voice.status.muted')}
            >
              <Icon class="fa-solid fa-microphone-slash text-[10px]" aria-hidden="true" />
            </span>
          </Show>
          <Show when={deafened()}>
            <span
              class={`flex size-6 items-center justify-center rounded-full border backdrop-blur-md ${
                props.state.deaf
                  ? 'border-destructive/50 bg-destructive/85 text-white'
                  : 'border-white/15 bg-black/65 text-white'
              }`}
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
        <div class="absolute end-2.5 top-2.5 flex items-center gap-1 rounded-full border border-white/10 bg-black/60 p-1 opacity-0 shadow-lg backdrop-blur-md transition-opacity group-hover:opacity-100 focus-within:opacity-100 data-[pinned=true]:opacity-100" data-pinned={streamMuted() ? 'true' : undefined}>
          <Show when={showStreamMute()}>
            <Tooltip label={streamMuted() ? t('voice.menu.unmuteStream') : t('voice.menu.muteStream')} inline side="bottom">
              <button
                type="button"
                class={`flex size-7 items-center justify-center rounded-full transition-colors ${
                  streamMuted() ? 'bg-destructive/85 text-white' : 'text-white/90 hover:bg-white/15'
                }`}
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
                class="flex size-7 items-center justify-center rounded-full text-white/90 transition-colors hover:bg-white/15"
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
            <button
              type="button"
              class="flex size-7 items-center justify-center rounded-full text-white/90 transition-colors hover:bg-white/15"
              aria-label={t('voice.fullscreen')}
              onClick={toggleFullscreen}
            >
              <Icon class="fa-solid fa-expand text-xs" aria-hidden="true" />
            </button>
          </Tooltip>
        </div>
      </Show>

      <Show when={props.kind === 'user' && !props.state.connected}>
        <Tooltip label={t('voice.connecting')} inline side="top">
          <span class="absolute end-2.5 top-2.5 flex size-7 items-center justify-center rounded-full border border-white/10 bg-black/65 text-white/80 backdrop-blur-md">
            <span class="size-3 animate-spin rounded-full border-2 border-white/75 border-t-transparent" />
          </span>
        </Tooltip>
      </Show>
    </div>
  );
};
