import type { Component } from 'solid-js';
import { createSignal, on, createEffect } from 'solid-js';
import { HeldFrame } from '../../media/HeldFrame';
import { maybeAnimatedUrl } from '../../../lib/media/windowFocus';

/**
 * The banner at the top of a space's room list. An animated one (GIF, WebP, APNG) holds on its
 * first frame and plays only while `playing` (the header is hovered or has focus), the way
 * Discord treats an animated space banner, so it is not looping beside the chat all day.
 */
export const SpaceHeaderBanner: Component<{ src: string; playing: boolean }> = (props) => {
  let imgEl: HTMLImageElement | undefined;
  const [loaded, setLoaded] = createSignal(false);
  createEffect(on(() => props.src, () => setLoaded(false), { defer: true }));
  const held = () => loaded() && maybeAnimatedUrl(props.src) && !props.playing;
  return (
    <div class="pointer-events-none relative">
      <img
        ref={(el) => (imgEl = el)}
        src={props.src}
        alt=""
        onLoad={() => setLoaded(true)}
        class={`block h-auto max-h-48 w-full object-contain ${held() ? 'invisible' : ''}`}
      />
      <HeldFrame img={() => imgEl} hold={held()} fit="contain" />
    </div>
  );
};
