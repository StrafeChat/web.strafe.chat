import type { Component } from 'solid-js';
import { Show } from 'solid-js';

/**
 * A loaded picture's first frame drawn onto a canvas, at no more than the size it is shown at in
 * device pixels, so holding a large picture still costs no more memory than the picture on
 * screen. Laid over the picture (`absolute inset-0`); the caller hides the picture itself with
 * `visibility: hidden` while this shows, which also stops the browser advancing its animation.
 */
export function drawFirstFrame(img: HTMLImageElement, canvas: HTMLCanvasElement, fit: 'contain' | 'cover') {
  const nw = img.naturalWidth;
  const nh = img.naturalHeight;
  if (!nw || !nh) return;
  const dpr = window.devicePixelRatio || 1;
  const w = Math.max(1, img.clientWidth || canvas.clientWidth) * dpr;
  const h = Math.max(1, img.clientHeight || canvas.clientHeight) * dpr;
  const scale = Math.min(1, fit === 'cover' ? Math.max(w / nw, h / nh) : Math.min(w / nw, h / nh));
  canvas.width = Math.max(1, Math.round(nw * scale));
  canvas.height = Math.max(1, Math.round(nh * scale));
  try {
    canvas.getContext('2d')?.drawImage(img, 0, 0, canvas.width, canvas.height);
  } catch {
    // A cross-origin picture without CORS still draws (the canvas is only tainted); anything
    // else leaves the canvas blank, which is no worse than the picture still loading.
  }
}

export const HeldFrame: Component<{
  /** The picture to hold. */
  img: () => HTMLImageElement | undefined;
  /** Show the still frame (the picture is loaded and should not animate). */
  hold: boolean;
  fit: 'contain' | 'cover';
  class?: string;
}> = (props) => (
  <Show when={props.hold}>
    <canvas
      ref={(el) => {
        const draw = () => {
          const img = props.img();
          if (img) drawFirstFrame(img, el, props.fit);
        };
        draw();
        // Before its first paint the canvas has no layout to size against; again once it has.
        queueMicrotask(draw);
      }}
      aria-hidden="true"
      class={`pointer-events-none absolute inset-0 size-full ${props.fit === 'cover' ? 'object-cover' : 'object-contain'} ${props.class ?? ''}`}
    />
  </Show>
);
