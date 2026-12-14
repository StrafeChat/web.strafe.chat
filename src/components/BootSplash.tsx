import type { Component } from 'solid-js';
import { createSignal, onCleanup, onMount, Show } from 'solid-js';
import { t } from '../i18n';

/** After this long the splash admits it is slow and offers a reload. */
const SLOW_AFTER_MS = 12_000;

export interface BootSplashProps {
  /** Drawn over the app shell (signing in) instead of in place of it (starting up). */
  overlay?: boolean;
  /** Fade out; the caller unmounts it once the fade is over. */
  leaving?: boolean;
}

/**
 * What the app shows while it starts: the mark and a thin progress line,
 * centred on the theme background. index.html paints the same thing before any script has
 * loaded (#boot-splash), so the page goes from that, to this, to the app without a flash
 * of an empty shell in between. Keep the two looking alike.
 */
export const BootSplash: Component<BootSplashProps> = (props) => {
  const [slow, setSlow] = createSignal(false);
  onMount(() => {
    const timer = window.setTimeout(() => setSlow(true), SLOW_AFTER_MS);
    onCleanup(() => window.clearTimeout(timer));
  });

  return (
    <div
      class={`flex items-center justify-center bg-background text-foreground transition-opacity duration-300 ${
        props.overlay ? 'fixed inset-x-0 bottom-0 top-[var(--desktop-titlebar-height,0px)] z-[90]' : 'min-h-dvh'
      } ${props.leaving ? 'pointer-events-none opacity-0' : 'opacity-100'}`}
      role="status"
      aria-live="polite"
      aria-busy={!props.leaving}
    >
      <div class="flex flex-col items-center">
        <img src="/icons/strafe-mark.png" alt="" width="64" height="62" class="boot-splash-mark size-16 select-none" draggable={false} />
        <div class="boot-splash-track mt-6 h-1 w-32 overflow-hidden rounded-full bg-muted">
          <div class="boot-splash-bar h-full w-1/3 rounded-full bg-primary" />
        </div>
        <span class="sr-only">{t('common.loading')}</span>
        <Show when={slow()}>
          <div class="mt-6 flex max-w-xs flex-col items-center gap-3 text-center">
            <p class="text-sm text-muted-foreground">{t('boot.slow')}</p>
            <button
              type="button"
              class="inline-flex h-9 items-center justify-center rounded-lg border border-border bg-card px-4 text-sm font-medium text-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              onClick={() => window.location.reload()}
            >
              {t('common.retry')}
            </button>
          </div>
        </Show>
      </div>
    </div>
  );
};
