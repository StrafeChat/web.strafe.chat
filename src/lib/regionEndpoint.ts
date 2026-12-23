/**
 * Which region of the instance this device talks to, when the person picked one.
 *
 * An instance can run in several places behind one address, and its own routing decides who
 * goes where. A choice made in Settings -> Region replaces only the transport - the API and
 * gateway addresses requests go to. The page's origin, the session, the encryption store and
 * every link stay the instance's own, which is why `apiUrl()` in runtimeConfig never changes.
 *
 * Going straight to a region skips the routing that would move people off one that is down,
 * so the choice can be suspended: requests go back to the instance's own address until the
 * page reloads or a region is picked again.
 *
 * Kept in localStorage per instance (the desktop app has several) because the API client
 * needs it synchronously. No imports: nearly everything reads this.
 */
export interface RegionChoice {
  id: string;
  apiUrl: string;
  stargateUrl: string;
}

const KEY = 'strafe_region_choice';

let suspendedFor: string | null = null;
const listeners = new Set<() => void>();

function readAll(): Record<string, RegionChoice> {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '{}') as unknown;
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, RegionChoice>) : {};
  } catch {
    return {};
  }
}

/** The saved choice for the instance at `base` (its API address), in use or not. */
export function savedRegion(base: string): RegionChoice | null {
  const c = readAll()[base];
  if (!c || typeof c.id !== 'string' || typeof c.apiUrl !== 'string' || typeof c.stargateUrl !== 'string') return null;
  return c;
}

export function regionSuspended(base: string): boolean {
  return suspendedFor === base;
}

/** The choice requests should follow right now. */
export function activeRegion(base: string): RegionChoice | null {
  return suspendedFor === base ? null : savedRegion(base);
}

export function saveRegion(base: string, choice: RegionChoice | null): void {
  const all = readAll();
  if (choice) all[base] = choice;
  else delete all[base];
  try {
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    /* storage full or blocked: the instance's own routing still works */
  }
  suspendedFor = null;
  listeners.forEach((l) => l());
}

export function suspendRegion(base: string): void {
  if (suspendedFor === base || !savedRegion(base)) return;
  suspendedFor = base;
  listeners.forEach((l) => l());
}

export function onRegionChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

async function answers(api: string): Promise<boolean> {
  try {
    const res = await fetch(`${api}/`, { cache: 'no-store', signal: AbortSignal.timeout(4000) });
    return res.ok;
  } catch {
    return false;
  }
}

let checking: Promise<boolean> | null = null;

/**
 * Something sent to the chosen region failed: is the region down, or is it this device's
 * network? Only when the region is silent and the instance still answers is the choice
 * suspended. Resolves true if requests should now go to the instance's own address.
 */
export function checkRegion(base: string): Promise<boolean> {
  const region = activeRegion(base);
  if (!region) return Promise.resolve(suspendedFor === base);
  checking ??= (async () => {
    if (await answers(region.apiUrl)) return false;
    if (!(await answers(base))) return false;
    // The person may have picked another one while this was asking.
    if (activeRegion(base)?.id === region.id) suspendRegion(base);
    return true;
  })().finally(() => {
    checking = null;
  });
  return checking;
}

/** Answers a proxy gives for a region whose server is gone, as opposed to the API's own. */
export function isRegionGone(status: number): boolean {
  return status === 502 || status === 503 || status === 504 || (status >= 520 && status <= 526) || status === 530;
}
