import { createEffect, onCleanup, on } from 'solid-js';
import { auth } from '../stores/auth';
import { stargate } from '../stores/stargate';
import { settings } from '../stores/settings';
import { sendAutomaticIdle, setAutomaticIdleSource } from '../services/stargate/client';

export const AUTOMATIC_IDLE_AFTER_MS = 5 * 60 * 1000;

/** App interaction only: no global input monitoring, input contents or activity timestamps
 * leave this device. The gateway combines sockets and applies the saved status separately,
 * so neither an inactive tab nor the automatic return can overwrite a manual status. */
export function createAutomaticIdle(): void {
  let lastInput = Date.now();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let sent: boolean | undefined;
  const stopInitial = setAutomaticIdleSource(() => !!auth.user?.id && settings.automaticIdle && Date.now() - lastInput >= AUTOMATIC_IDLE_AFTER_MS);
  const attentive = () => document.visibilityState === 'visible' && document.hasFocus();

  function report() {
    if (timer) clearTimeout(timer);
    timer = undefined;
    if (!auth.user?.id || !stargate.ready || !stargate.automaticIdle) return;
    const remaining = AUTOMATIC_IDLE_AFTER_MS - (Date.now() - lastInput);
    const idle = settings.automaticIdle && remaining <= 0;
    if (sent !== idle && sendAutomaticIdle(idle)) sent = idle;
    // Timers may be throttled or suspended in a background tab: always compare wall time
    // on wake instead of counting ticks. Returning to the app records fresh input below.
    if (settings.automaticIdle && !idle) timer = setTimeout(report, Math.max(1, remaining));
  }
  function active() {
    if (!attentive()) return;
    lastInput = Date.now();
    if (sent === true || !timer) report();
  }
  function input(event: Event) {
    // Message rendering and scripts can dispatch input/scroll events. Only human input
    // keeps this connection active, and a background window cannot reset the timer.
    if (event.isTrusted) active();
  }
  function visibility() {
    if (attentive()) active();
    else report();
  }
  const inputs = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'input'] as const;
  for (const event of inputs) document.addEventListener(event, input, { passive: true, capture: true });
  document.addEventListener('visibilitychange', visibility);
  window.addEventListener('focus', visibility);
  window.addEventListener('blur', visibility);
  window.addEventListener('pageshow', visibility);

  createEffect(on(() => [auth.user?.id, stargate.ready, stargate.automaticIdle] as const, ([id], previous) => {
    if (id !== previous?.[0]) lastInput = Date.now();
    sent = undefined;
    report();
  }));
  createEffect(on(() => settings.automaticIdle, report));
  onCleanup(() => {
    stopInitial();
    if (timer) clearTimeout(timer);
    for (const event of inputs) document.removeEventListener(event, input, true);
    document.removeEventListener('visibilitychange', visibility);
    window.removeEventListener('focus', visibility);
    window.removeEventListener('blur', visibility);
    window.removeEventListener('pageshow', visibility);
  });
}
