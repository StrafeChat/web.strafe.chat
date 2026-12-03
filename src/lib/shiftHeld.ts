import { createSignal } from 'solid-js';

/**
 * Whether Shift is held right now, app-wide: the message hover bar shows every action while it
 * is (Discord's power-user view). Losing focus clears it, since the key-up goes elsewhere.
 */
const [shiftHeld, setShiftHeld] = createSignal(false);

if (typeof window !== 'undefined') {
  const sync = (e: KeyboardEvent) => setShiftHeld(e.shiftKey);
  window.addEventListener('keydown', sync);
  window.addEventListener('keyup', sync);
  window.addEventListener('blur', () => setShiftHeld(false));
}

export { shiftHeld };
