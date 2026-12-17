/**
 * The instance a browser build was pointed at, when nothing told it which one that is.
 *
 * A page served by an instance gets its addresses from `/config.js`, written by the image
 * that serves it (see runtimeConfig): it only ever talks to that instance, and this file is
 * never consulted. A build dropped on a static host - Vercel, Netlify, Pages, a folder on
 * any web server - is served by nobody in particular, so the sign-in page asks which
 * instance the account lives on and keeps the answer here, per origin, in localStorage.
 *
 * Same record the desktop app keeps (desktop/instanceOverride), deliberately: both shells
 * are "one build for every instance", and an instance saved by one is the same set of
 * addresses. It wins over the build's localhost fallback, but not over a config.js an
 * operator wrote for the page they served.
 */

import type { DesktopInstance } from '../desktop/instanceOverride';

/** The addresses of one instance. Named apart from the desktop app's record so browser
 * code can say what it means; structurally the same object. */
export type InstanceAddress = DesktopInstance;

const KEY = 'strafe.instance';

let cache: InstanceAddress | null | undefined;

function isInstanceAddress(v: unknown): v is InstanceAddress {
  if (!v || typeof v !== 'object') return false;
  const o = v as Record<string, unknown>;
  return typeof o.domain === 'string' && typeof o.apiUrl === 'string' && typeof o.stargateUrl === 'string';
}

export function chosenInstance(): InstanceAddress | null {
  if (cache !== undefined) return cache;
  cache = null;
  try {
    const raw = window.localStorage.getItem(KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as unknown;
      if (isInstanceAddress(parsed)) cache = parsed;
    }
  } catch {
    /* no storage, or an unreadable value: no choice */
  }
  return cache;
}

export function chooseInstance(instance: InstanceAddress | null): void {
  cache = instance;
  try {
    if (instance) window.localStorage.setItem(KEY, JSON.stringify(instance));
    else window.localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}
