import type { Component } from 'solid-js';
import { createMemo, lazy, Show } from 'solid-js';

const preloaders: Array<() => void> = [];

/**
 * A component whose code stays out of the startup bundle: it is fetched the first time
 * `isOpen` says it is wanted (a modal opening) and stays mounted from then on, so its own
 * open/close animation and state behave exactly as if it had always been there.
 *
 * `prefetchDeferredComponents()` warms every one of them once the app is idle, so the first
 * open does not wait on the network either.
 */
export function deferredComponent<P extends object>(
  load: () => Promise<Component<P>>,
  isOpen: (props: P) => boolean,
): Component<P> {
  const Lazy = lazy(() => load().then((c) => ({ default: c })));
  preloaders.push(() => void Lazy.preload());
  return (props: P) => {
    // A latch: false until the first open, then true for good.
    const wanted = createMemo<boolean>((prev) => prev || isOpen(props), false);
    return (
      <Show when={wanted()}>
        <Lazy {...props} />
      </Show>
    );
  };
}

let prefetched = false;

/** Fetch every deferred component's code in the background, once, when the browser is idle. */
export function prefetchDeferredComponents(): void {
  if (prefetched) return;
  prefetched = true;
  const run = () => preloaders.forEach((p) => p());
  const idle = (window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number })
    .requestIdleCallback;
  if (idle) idle(run, { timeout: 8000 });
  else window.setTimeout(run, 3000);
}
