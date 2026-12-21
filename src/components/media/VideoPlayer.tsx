import { Icon } from '../ui/Icon';
import type { Component } from 'solid-js';
import { For, Show, createEffect, createMemo, createSignal, onCleanup, onMount } from 'solid-js';
import { createMediaPlayer } from './createMediaPlayer';
import { SeekBar } from './SeekBar';
import { VolumeControl } from './VolumeControl';
import { formatMediaTime, formatRate } from './format';
import { fitWithin } from '../../lib/attachments/format';
import { t } from '../../i18n';

const MAX_W = 400;
const CONTROLS_H = 84;
const MAX_H = 300;
// A portrait clip gets a taller budget and a floor on its width, so a tall, thin video isn't
// squeezed so narrow that the control bar's buttons collide. Below COMPACT_W the row drops its
// (widest, most expendable) time readout so it still never overflows.
const MAX_H_PORTRAIT = 420;
const MIN_W = 232;
const COMPACT_W = 360;
/** How long the controls stay after the pointer stops moving while playing. */
const HIDE_AFTER_MS = 2500;

/** The on-screen box the player will occupy for a clip of these dimensions - so a caller can
 * reserve the exact same space with a skeleton and avoid a layout jump when the player mounts.
 * Unknown dimensions get the 16:9 default the player itself falls back to. */
export function videoPlayerBox(width?: number, height?: number): { width: number; height: number } {
  const w = width ?? 0;
  const h = height ?? 0;
  if (w <= 0 || h <= 0) return { width: MAX_W, height: Math.round((MAX_W * 9) / 16) + CONTROLS_H };
  const fit = fitWithin(w, h, MAX_W, h > w ? MAX_H_PORTRAIT : MAX_H);
  // Never let the frame get narrower than the controls need; a thinner clip letterboxes within.
  return { width: Math.max(fit.width, MIN_W), height: fit.height + CONTROLS_H };
}

export interface VideoPlayerProps {
  src: string;
  filename: string;
  width?: number;
  height?: number;
  /** Where the download button points (the decrypted object URL for E2EE clips). */
  downloadUrl?: string;
  /** Frame shown before playback - e.g. an unfurled video's thumbnail. */
  poster?: string;
  /** Fired once metadata loads (the source is a real, playable video). */
  onReady?: () => void;
  /** Fired if the source fails to load (e.g. a media-looking URL that is really an HTML page),
   * so an inline link embed can fall back to a preview card. */
  onError?: () => void;
  class?: string;
}

/**
 * Attachment video player: click-to-play surface, themed inline controls
 * (play/pause, timeline with hover time, volume, speed, picture-in-picture, fullscreen,
 * download), keyboard shortcuts on the focused player (space/k, ←/→ 5s, j/l 10s, ↑/↓
 * volume, m, f), and a buffering indicator. Inline it is sized like an image attachment;
 * fullscreen it takes the whole screen and overlays the controls.
 */
export const VideoPlayer: Component<VideoPlayerProps> = (props) => {
  const player = createMediaPlayer();
  let root: HTMLDivElement | undefined;
  const [controlsVisible, setControlsVisible] = createSignal(true);
  const [fullscreen, setFullscreen] = createSignal(false);
  const [speedOpen, setSpeedOpen] = createSignal(false);
  let hideTimer: ReturnType<typeof setTimeout> | undefined;

  const box = createMemo(() => videoPlayerBox(props.width, props.height));
  // A narrow (portrait) player hides the time readout so the button row keeps its layout instead
  // of the buttons squeezing into each other. Measure the actual box, including on phones.
  const [renderedWidth, setRenderedWidth] = createSignal(MAX_W);
  const compact = () => renderedWidth() < COMPACT_W;
  onMount(() => {
    if (!root) return;
    const observer = new ResizeObserver(([entry]) => setRenderedWidth(entry.contentRect.width));
    observer.observe(root);
    onCleanup(() => observer.disconnect());
  });
  const pipSupported = typeof document !== 'undefined' && 'pictureInPictureEnabled' in document && document.pictureInPictureEnabled;

  function showControls() {
    setControlsVisible(true);
    if (hideTimer) clearTimeout(hideTimer);
    if (fullscreen() && player.playing() && !speedOpen() && window.matchMedia('(hover: hover) and (pointer: fine)').matches) {
      hideTimer = setTimeout(() => setControlsVisible(false), HIDE_AFTER_MS);
    }
  }

  // Paused or finished: controls stay. Playing: they fade after a moment of stillness.
  createEffect(() => {
    if (player.playing()) showControls();
    else {
      if (hideTimer) clearTimeout(hideTimer);
      setControlsVisible(true);
    }
  });

  onCleanup(() => {
    if (hideTimer) clearTimeout(hideTimer);
  });

  // Report load outcome to a caller (e.g. an inline link embed deciding whether the URL was a
  // real video or an HTML page it should unfurl instead).
  createEffect(() => {
    if (player.ready()) props.onReady?.();
  });
  createEffect(() => {
    if (player.failed()) props.onError?.();
  });

  function onFullscreenChange() {
    setFullscreen(document.fullscreenElement === root);
  }
  document.addEventListener('fullscreenchange', onFullscreenChange);
  onCleanup(() => document.removeEventListener('fullscreenchange', onFullscreenChange));

  async function toggleFullscreen() {
    if (!root) return;
    try {
      if (document.fullscreenElement === root) await document.exitFullscreen();
      else await root.requestFullscreen();
    } catch {
      // iPhone Safari uses the video's native fullscreen API rather than element fullscreen.
      const nativeVideo = videoEl as (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | undefined;
      try { nativeVideo?.webkitEnterFullscreen?.(); } catch { /* Not permitted for this stream. */ }
    }
  }

  let videoEl: HTMLVideoElement | undefined;
  async function togglePip() {
    if (!videoEl) return;
    try {
      if (document.pictureInPictureElement === videoEl) await document.exitPictureInPicture();
      else await videoEl.requestPictureInPicture();
    } catch {
      // Unsupported for this stream; ignore.
    }
  }

  function onKeyDown(e: KeyboardEvent) {
    const target = e.target as HTMLElement | null;
    // Native buttons/links and sliders own their keyboard activation.
    if (target !== root && target?.closest('button, a, [role="slider"]')) return;
    switch (e.key) {
      case ' ':
      case 'k':
        player.toggle();
        break;
      case 'ArrowLeft':
        player.seekBy(-5);
        break;
      case 'ArrowRight':
        player.seekBy(5);
        break;
      case 'j':
        player.seekBy(-10);
        break;
      case 'l':
        player.seekBy(10);
        break;
      case 'ArrowUp':
        player.setVolume(player.volume() + 0.1);
        break;
      case 'ArrowDown':
        player.setVolume(player.volume() - 0.1);
        break;
      case 'm':
        player.toggleMute();
        break;
      case 'f':
        void toggleFullscreen();
        break;
      case 'Escape':
        if (speedOpen()) setSpeedOpen(false);
        else return;
        break;
      default:
        return;
    }
    e.preventDefault();
    e.stopPropagation();
    showControls();
  }

  const label = () => (player.playing() ? t('attachments.player.pause') : t('attachments.player.play'));

  return (
    <div
      ref={root}
      data-video-player
      class={`group/video relative flex select-none flex-col overflow-hidden border border-border bg-card text-foreground outline-none ${
        fullscreen() ? 'h-full w-full' : 'rounded-xl shadow-sm'
      } ${controlsVisible() ? '' : 'cursor-none'} ${props.class ?? ''}`}
      style={
        fullscreen()
          ? undefined
          : { width: `${box().width}px`, height: `${box().height}px`, 'max-width': '100%' }
      }
      tabIndex={0}
      aria-label={props.filename}
      onKeyDown={onKeyDown}
      onPointerMove={showControls}
      onPointerLeave={(e) => {
        if (e.pointerType === 'mouse' && fullscreen() && player.playing() && !speedOpen()) setControlsVisible(false);
      }}
    >
      <div class="relative flex min-h-0 flex-1 items-center justify-center bg-black" data-video-stage>
        <video
          ref={(el) => {
            videoEl = el;
            player.attach(el);
          }}
          src={props.src}
          poster={props.poster}
          preload="metadata"
          playsinline
          class="block size-full object-contain"
          onClick={() => player.toggle()}
          onDblClick={() => {
            if (window.matchMedia('(hover: hover) and (pointer: fine)').matches) void toggleFullscreen();
          }}
        />

        {/* Centre state: big play button, buffering spinner, or the error notice. */}
        <Show when={player.failed()}>
          <div class="absolute inset-0 flex items-center justify-center bg-black/70 p-4 text-center text-sm text-white/80">
            {t('attachments.player.unsupported')}
          </div>
        </Show>
        <Show when={!player.failed() && !player.playing()}>
          <button
            type="button"
            data-video-play
            class="absolute left-1/2 top-1/2 flex size-14 -translate-x-1/2 -translate-y-1/2 touch-manipulation items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg transition-colors hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            aria-label={label()}
            title={label()}
            onClick={() => player.toggle()}
          >
            <Icon class={`fa-solid ${player.ended() ? 'fa-rotate-left' : 'fa-play'} ${player.ended() ? 'text-xl' : 'text-2xl'}`} aria-hidden="true" />
          </button>
        </Show>
        <Show when={player.waiting() && player.playing()}>
          <div class="pointer-events-none absolute inset-0 flex items-center justify-center">
            <Icon class="fa-solid fa-circle-notch animate-spin text-3xl text-white/80" aria-hidden="true" />
          </div>
        </Show>

      </div>

      {/* Inline controls never overlap the play surface, including very short clips. */}
      <div
        data-video-controls
        class={`flex h-[84px] shrink-0 flex-col gap-1 border-t border-border/60 bg-card px-3 py-2 transition-opacity duration-200 ${fullscreen() ? 'absolute inset-x-0 bottom-0' : ''} ${
          !fullscreen() || controlsVisible() || speedOpen() ? 'opacity-100' : 'pointer-events-none opacity-0'
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        <SeekBar player={player} tone="card" />
        {/* [&>*]:shrink-0 keeps every button at its natural size - on a narrow (portrait) player
            they must never squeeze into each other; the spacer and hidden time give the room. */}
        <div class="flex items-center gap-1 [&>*]:shrink-0">
          <button
            type="button"
            class="flex h-11 w-9 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            aria-label={label()}
            title={label()}
            onClick={() => player.toggle()}
          >
            <Icon class={`fa-solid ${player.playing() ? 'fa-pause' : 'fa-play'} text-sm`} aria-hidden="true" />
          </button>
          <VolumeControl player={player} tone="card" compact={compact()} />
          <Show when={!compact()}>
            <span class="ms-1 whitespace-nowrap font-mono text-[11px] tabular-nums text-muted-foreground" aria-live="off">
              {formatMediaTime(player.currentTime())}
              <span class="text-muted-foreground/60"> / </span>
              {formatMediaTime(player.duration())}
            </span>
          </Show>
          <div class="flex-1" />
          <div class="relative">
            <button
              type="button"
              class={`flex h-11 min-w-9 items-center justify-center rounded-md px-1.5 font-mono text-[11px] tabular-nums transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                speedOpen() ? 'bg-accent text-foreground' : 'text-muted-foreground'
              }`}
              aria-label={t('attachments.player.speed')}
              title={t('attachments.player.speed')}
              aria-haspopup="menu"
              aria-expanded={speedOpen()}
              onClick={() => setSpeedOpen((v) => !v)}
            >
              {formatRate(player.rate())}
            </button>
            <Show when={speedOpen()}>
              <div
                role="menu"
                class="absolute bottom-full end-0 mb-2 min-w-20 rounded-lg border border-border bg-popover text-popover-foreground p-1 shadow-xl backdrop-blur"
              >
                <For each={[0.5, 0.75, 1, 1.25, 1.5, 2]}>{(r) => (
                  <button
                    type="button"
                    role="menuitemradio"
                    aria-checked={player.rate() === r}
                    class={`flex w-full items-center justify-between gap-3 rounded-md px-2 py-1 text-start font-mono text-[12px] tabular-nums hover:bg-accent ${
                      player.rate() === r ? 'text-primary' : 'text-foreground'
                    }`}
                    onClick={() => {
                      player.setRate(r);
                      setSpeedOpen(false);
                      showControls();
                    }}
                  >
                    {formatRate(r)}
                    <Show when={player.rate() === r}>
                      <Icon class="fa-solid fa-check text-[10px]" aria-hidden="true" />
                    </Show>
                  </button>
                )}</For>
              </div>
            </Show>
          </div>
          <Show when={pipSupported && !compact()}>
            <button
              type="button"
              class="flex h-11 w-9 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              aria-label={t('attachments.player.pip')}
              title={t('attachments.player.pip')}
              onClick={() => void togglePip()}
            >
              <Icon class="fa-solid fa-window-restore text-sm" aria-hidden="true" />
            </button>
          </Show>
          <Show when={props.downloadUrl}>
            <a
              href={props.downloadUrl}
              download={props.filename}
              target="_blank"
              rel="noopener noreferrer"
              class="flex h-11 w-9 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              aria-label={t('attachments.downloadNamed', { name: props.filename })}
              title={t('attachments.download')}
            >
              <Icon class="fa-solid fa-download text-sm" aria-hidden="true" />
            </a>
          </Show>
          <button
            type="button"
            class="flex h-11 w-9 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            aria-label={fullscreen() ? t('attachments.player.exitFullscreen') : t('attachments.player.fullscreen')}
            title={fullscreen() ? t('attachments.player.exitFullscreen') : t('attachments.player.fullscreen')}
            onClick={() => void toggleFullscreen()}
          >
            <Icon class={`fa-solid ${fullscreen() ? 'fa-compress' : 'fa-expand'} text-sm`} aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
};
