import { Icon } from '../ui/Icon';
import type { Component } from 'solid-js';
import { createMemo } from 'solid-js';
import type { MediaPlayer } from './createMediaPlayer';
import { createScrubber } from './createScrubber';
import { isRtl, t } from '../../i18n';

/** Mute toggle plus a slider that slides open on hover/focus (video) or stays open (audio). */
export const VolumeControl: Component<{ player: MediaPlayer; alwaysOpen?: boolean; tone?: 'overlay' | 'card'; compact?: boolean }> = (props) => {
  const level = createMemo(() => (props.player.muted() ? 0 : props.player.volume()));
  const icon = createMemo(() => {
    const v = level();
    if (v === 0) return 'fa-volume-xmark';
    if (v < 0.5) return 'fa-volume-low';
    return 'fa-volume-high';
  });
  const scrubber = createScrubber({
    value: level,
    step: 0.1,
    rtl: isRtl,
    onScrub: (f) => props.player.setVolume(f),
    onCommit: (f) => props.player.setVolume(f),
  });
  const tone = () => props.tone ?? 'overlay';
  const buttonClass = () =>
    tone() === 'overlay'
      ? 'text-white/90 hover:text-white'
      : 'text-muted-foreground hover:text-foreground';
  const trackClass = () => (tone() === 'overlay' ? 'bg-white/30' : 'bg-muted-foreground/30');
  const fillClass = () => (tone() === 'overlay' ? 'bg-white' : 'bg-primary');

  return (
    <div class={`group/vol relative flex items-center ${props.alwaysOpen ? 'gap-2' : ''}`}>
      <button
        type="button"
        class={`flex h-11 w-9 shrink-0 items-center justify-center rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${buttonClass()}`}
        aria-label={props.player.muted() ? t('attachments.player.unmute') : t('attachments.player.mute')}
        title={props.player.muted() ? t('attachments.player.unmute') : t('attachments.player.mute')}
        onClick={() => props.player.toggleMute()}
      >
        <Icon class={`fa-solid ${icon()} text-sm`} aria-hidden="true" />
      </button>
      <div
        class={`flex items-center ${
          props.alwaysOpen ? 'h-8 w-16' : props.compact ? 'hidden' : 'absolute bottom-full left-1/2 z-10 h-11 w-24 -translate-x-1/2 rounded-lg border border-border bg-popover px-3 text-popover-foreground opacity-0 pointer-events-none transition-opacity [@media(hover:hover)]:group-hover/vol:opacity-100 [@media(hover:hover)]:group-hover/vol:pointer-events-auto group-focus-within/vol:opacity-100 group-focus-within/vol:pointer-events-auto'
        }`}
      >
        <div
          role="slider"
          tabIndex={0}
          aria-label={t('attachments.player.volume')}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(level() * 100)}
          class="relative flex h-8 w-16 cursor-pointer touch-none items-center focus-visible:outline-none"
          onPointerDown={scrubber.onPointerDown}
          onPointerMove={scrubber.onPointerMove}
          onPointerUp={scrubber.onPointerUp}
          onPointerLeave={scrubber.onPointerLeave}
          onKeyDown={scrubber.onKeyDown}
        >
          <div class={`relative h-1 w-full overflow-hidden rounded-full ${trackClass()}`}>
            <div class={`absolute inset-y-0 start-0 rounded-full ${fillClass()}`} style={{ width: `${level() * 100}%` }} />
          </div>
          <div
            class={`pointer-events-none absolute top-1/2 size-3 -translate-y-1/2 rounded-full shadow ${fillClass()}`}
            // Inside the track at both ends: centred on the level, the knob at full volume
            // hung half past the edge and the slider's clipping box cut it flat.
            style={{ 'inset-inline-start': `calc((100% - 12px) * ${level()})` }}
          />
        </div>
      </div>
    </div>
  );
};
