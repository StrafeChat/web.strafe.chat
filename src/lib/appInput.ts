/** Whether this window is the one being looked at and typed into. */
export const appAttentive = () => document.visibilityState === 'visible' && document.hasFocus();

const EVENTS = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'input'] as const;

/** Calls back whenever a person uses this window. Nothing outside the app is watched, what was
 * typed or clicked is not passed on, and nothing leaves this device from here. */
export function onAppInput(used: () => void): () => void {
  function input(event: Event) {
    // Message rendering and scripts can dispatch input/scroll events. Only human input counts,
    // and a background window cannot count as used.
    if (event.isTrusted && appAttentive()) used();
  }
  for (const event of EVENTS) document.addEventListener(event, input, { passive: true, capture: true });
  return () => {
    for (const event of EVENTS) document.removeEventListener(event, input, true);
  };
}
