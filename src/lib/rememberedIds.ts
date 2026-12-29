import { createStore, reconcile } from 'solid-js/store';

/** A set of ids kept on this device, that a component re-renders on. */
export function rememberedIds(key: string) {
  let stored: Record<string, true> = {};
  try {
    const ids = JSON.parse(localStorage.getItem(key) ?? '[]') as unknown;
    if (Array.isArray(ids)) stored = Object.fromEntries(ids.map((id) => [String(id), true as const]));
  } catch {
    // Starts empty.
  }
  const [ids, setIds] = createStore(stored);
  return {
    has: (id: string) => ids[id] === true,
    add(id: string) {
      setIds(id, true);
      try {
        localStorage.setItem(key, JSON.stringify(Object.keys(ids)));
      } catch {
        // Forgotten with the page.
      }
    },
    clear() {
      setIds(reconcile({}));
      try {
        localStorage.removeItem(key);
      } catch {
        // ignore
      }
    },
  };
}
