import { createSignal } from 'solid-js';

const [passed, setPassed] = createSignal(0);
const armed = new Map<number, ReturnType<typeof setTimeout>>();

/** Whether a time is still ahead. Read in a computation, it runs again when the time comes:
 * a timeout or a temporary ban ends by itself, and nobody announces it. */
export function pending(until: string | undefined | null): boolean {
  if (!until) return false;
  passed();
  const at = Date.parse(until);
  const left = at - Date.now();
  if (!(left > 0)) return false;
  if (!armed.has(at)) {
    // A longer wait than setTimeout can hold is simply armed again.
    const wait = Math.min(left + 100, 2 ** 31 - 1);
    armed.set(at, setTimeout(() => (armed.delete(at), setPassed((n) => n + 1)), wait));
  }
  return true;
}
