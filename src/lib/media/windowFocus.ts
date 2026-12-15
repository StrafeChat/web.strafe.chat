import { createRoot, createSignal } from 'solid-js';
import { appearance } from '../../stores/appearance';

/**
 * Whether the app has the person's attention: its window focused and its page visible. While it
 * does not, animated pictures in messages hold on a still frame (Discord does the same), so a
 * chat left open in the background is not decoding GIFs nobody is looking at.
 */
const [focused, setFocused] = createRoot(() =>
  createSignal(typeof document === 'undefined' ? true : document.visibilityState === 'visible' && document.hasFocus()),
);

if (typeof window !== 'undefined') {
  const update = () => setFocused(document.visibilityState === 'visible' && document.hasFocus());
  window.addEventListener('focus', update);
  window.addEventListener('blur', update);
  document.addEventListener('visibilitychange', update);
}

export const windowFocused = focused;

/** Whether animated pictures play on their own: the window has focus and reduced motion is off. */
export function animationsPlay(): boolean {
  return focused() && !appearance.reduceMotion;
}

/** Whether a URL (or file name) names a format that can animate: GIF, WebP, APNG. */
export function maybeAnimatedUrl(raw: string | undefined | null): boolean {
  if (!raw) return false;
  const bare = raw.split(/[?#]/, 1)[0];
  return /\.(gif|webp|apng)$/i.test(bare);
}
