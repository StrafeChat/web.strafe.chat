/**
 * A cache of media (image/video) natural dimensions, keyed by URL. Bare media links in
 * messages carry no width/height, so the first time one loads we record its intrinsic size;
 * every later render of it - re-entering the room, scrolling back through history, opening the
 * app tomorrow - can then reserve the right box up front and not shift the layout when the
 * bytes arrive. Kept in memory and mirrored to localStorage (bounded), because a size learned
 * once is true forever.
 */

const STORAGE_KEY = 'strafe.mediaDims.v1';
const PERSIST_MAX = 600;

type Dims = { width: number; height: number };

function loadPersisted(): Map<string, Dims> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return new Map();
    const parsed = JSON.parse(raw) as Record<string, [number, number]>;
    const out = new Map<string, Dims>();
    for (const [url, v] of Object.entries(parsed)) {
      if (Array.isArray(v) && v[0] > 0 && v[1] > 0) out.set(url, { width: v[0], height: v[1] });
    }
    return out;
  } catch {
    return new Map();
  }
}

const cache = loadPersisted();
let persistTimer: ReturnType<typeof setTimeout> | null = null;

function schedulePersist(): void {
  if (persistTimer) return;
  persistTimer = setTimeout(() => {
    persistTimer = null;
    try {
      // Map iteration is insertion-ordered: dropping from the front keeps the newest.
      const entries = [...cache.entries()].slice(-PERSIST_MAX).map(([url, d]) => [url, [d.width, d.height]] as const);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(entries)));
    } catch {
      // Storage unavailable: the in-memory cache still covers this session.
    }
  }, 500);
}

/**
 * URLs this session has already drawn. Re-entering a room re-creates its rows, and an image the
 * browser still holds should be there at once, not shimmer and fade in as if it were new. Memory
 * only: after a reload the bytes may be gone, and then the shimmer is honest.
 */
const shown = new Set<string>();

/** True when this media URL has loaded before in this session: draw it without a skeleton or fade. */
export function wasMediaShown(url: string | undefined): boolean {
  return !!url && shown.has(url);
}

/** Remember a URL's natural size the first time we see it decoded. */
export function recordMediaDimensions(url: string | undefined, width: number, height: number): void {
  if (!url || !Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return;
  shown.add(url);
  if (cache.has(url)) return;
  cache.set(url, { width, height });
  schedulePersist();
}

/** The remembered natural size for a URL, if we've decoded it before. */
export function getMediaDimensions(url: string | undefined): Dims | undefined {
  return url ? cache.get(url) : undefined;
}

/**
 * Media links that failed to load (an expired upload, a dead host). A bare media link is
 * shown as the image or video first and only turns into a preview card once that fails - a
 * late reflow. Remembering the failure for a while lets every later render skip straight to
 * the card, in the same frame as the message.
 */
const FAILED_KEY = 'strafe.mediaFailed.v1';
const FAILED_TTL_MS = 10 * 60 * 1000;
const FAILED_MAX = 200;

function loadFailed(): Map<string, number> {
  try {
    const raw = localStorage.getItem(FAILED_KEY);
    if (!raw) return new Map();
    const now = Date.now();
    const out = new Map<string, number>();
    for (const [url, ts] of Object.entries(JSON.parse(raw) as Record<string, number>)) {
      if (typeof ts === 'number' && now - ts < FAILED_TTL_MS) out.set(url, ts);
    }
    return out;
  } catch {
    return new Map();
  }
}

const failed = loadFailed();
let failedTimer: ReturnType<typeof setTimeout> | null = null;

export function recordMediaFailure(url: string | undefined): void {
  if (!url) return;
  failed.set(url, Date.now());
  if (failedTimer) return;
  failedTimer = setTimeout(() => {
    failedTimer = null;
    try {
      localStorage.setItem(FAILED_KEY, JSON.stringify(Object.fromEntries([...failed.entries()].slice(-FAILED_MAX))));
    } catch {
      // Storage unavailable: the in-memory record still covers this session.
    }
  }, 500);
}

/** True when this media URL failed to load within the last few minutes. */
export function hasRecentMediaFailure(url: string | undefined): boolean {
  if (!url) return false;
  const ts = failed.get(url);
  if (ts === undefined) return false;
  if (Date.now() - ts >= FAILED_TTL_MS) {
    failed.delete(url);
    return false;
  }
  return true;
}

/**
 * Forget every remembered URL, in memory and on disk. Called on sign-out: the keys are the
 * image, video and attachment URLs from this account's conversations, encrypted rooms
 * included, and they are not for whoever signs in next. The pending writes go too, or one
 * could land after the clear and put the list back.
 */
export function clearMediaDimensions(): void {
  cache.clear();
  failed.clear();
  shown.clear();
  if (persistTimer) {
    clearTimeout(persistTimer);
    persistTimer = null;
  }
  if (failedTimer) {
    clearTimeout(failedTimer);
    failedTimer = null;
  }
  try {
    localStorage.removeItem(STORAGE_KEY);
    localStorage.removeItem(FAILED_KEY);
  } catch {
    // Storage unavailable: the in-memory copies above are gone, which is all we can reach.
  }
}
