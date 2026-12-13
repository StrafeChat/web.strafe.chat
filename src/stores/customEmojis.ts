import { createSignal } from 'solid-js';
import { createStore, produce } from 'solid-js/store';
import { ApiError } from '../api/ApiError';
import { listMyEmojis, lookupEmoji, type CustomEmoji } from '../api/emojis';
import { onStargateEvent } from '../services/stargate/client';
import { stargateEventInnerRecord } from './spaceSync';

/**
 * Custom emoji from every space the user is in (for the picker and `:name:` completion),
 * plus a by-id cache that also holds emoji resolved on demand from spaces the user is
 * *not* in - anyone can use their spaces' emoji anywhere, so a PM can legitimately
 * contain an emoji the reader has never seen.
 */
export interface CustomEmojiState {
  bySpaceId: Record<string, CustomEmoji[]>;
  byId: Record<string, CustomEmoji>;
  /** Ids we asked the server about and that don't exist (deleted) - don't retry. */
  missing: Record<string, true>;
  loaded: boolean;
}

export const [customEmojis, setCustomEmojis] = createStore<CustomEmojiState>({
  bySpaceId: {},
  byId: {},
  missing: {},
  loaded: false,
});

export async function loadCustomEmojis(): Promise<void> {
  try {
    const list = await listMyEmojis();
    const bySpaceId: Record<string, CustomEmoji[]> = {};
    for (const e of list) (bySpaceId[e.space_id] ??= []).push(e);
    for (const l of Object.values(bySpaceId)) l.sort((a, b) => a.name.localeCompare(b.name));
    setCustomEmojis(
      produce((s) => {
        s.bySpaceId = bySpaceId;
        for (const e of list) s.byId[e.id] = e;
        s.loaded = true;
      })
    );
  } catch (e) {
    console.warn('[emoji] failed to load custom emoji', e);
    setCustomEmojis('loaded', true);
  }
}

export function clearCustomEmojis(): void {
  setCustomEmojis(
    produce((s) => {
      s.bySpaceId = {};
      s.byId = {};
      s.missing = {};
      s.loaded = false;
    })
  );
}

/** Every usable custom emoji, alphabetical within each space. */
export function allCustomEmojis(): CustomEmoji[] {
  return Object.values(customEmojis.bySpaceId).flat();
}

const pendingLookups = new Set<string>();

/**
 * Lookups that failed for a reason that says nothing about the emoji - offline, a 5xx, a 429
 * from a PM full of foreign emoji - are asked again after a backoff rather than written off
 * as deleted for the session. Failures per id, and when that id may be asked again.
 */
const LOOKUP_RETRY_BASE_MS = 5_000;
const LOOKUP_RETRY_MAX_MS = 5 * 60_000;
const failedLookups = new Map<string, number>();
const lookupRetryAt = new Map<string, number>();
/** Bumped when a backoff ends, so the renders still waiting on an emoji ask again. */
const [lookupRetryTick, setLookupRetryTick] = createSignal(0);

/** The server's answer for an id that names no emoji: gone (404) or not an id it accepts (400). */
function lookupSaysMissing(err: unknown): boolean {
  return err instanceof ApiError && (err.status === 404 || err.status === 400);
}

/**
 * Reactive resolution of an emoji id. Returns immediately from cache; for an unknown id
 * it kicks off one lookup and returns undefined until the store updates (callers that
 * read this inside a tracking scope re-render when it lands).
 */
export function resolveCustomEmoji(id: string): CustomEmoji | undefined {
  const hit = customEmojis.byId[id];
  if (hit) return hit;
  if (customEmojis.missing[id] || !/^\d+$/.test(id)) return undefined;
  // Tracked, so a caller whose lookup failed re-runs - and asks again - when the backoff ends.
  lookupRetryTick();
  if (pendingLookups.has(id) || Date.now() < (lookupRetryAt.get(id) ?? 0)) return undefined;
  pendingLookups.add(id);
  lookupEmoji(id)
    .then((e) => {
      failedLookups.delete(id);
      lookupRetryAt.delete(id);
      setCustomEmojis('byId', id, e);
    })
    .catch((err) => {
      if (lookupSaysMissing(err)) {
        setCustomEmojis('missing', id, true);
        return;
      }
      const failures = (failedLookups.get(id) ?? 0) + 1;
      failedLookups.set(id, failures);
      const wait = Math.min(LOOKUP_RETRY_MAX_MS, LOOKUP_RETRY_BASE_MS * 2 ** (failures - 1));
      lookupRetryAt.set(id, Date.now() + wait);
      setTimeout(() => setLookupRetryTick((n) => n + 1), wait);
    })
    .finally(() => pendingLookups.delete(id));
  return undefined;
}

function upsert(e: CustomEmoji) {
  setCustomEmojis('byId', e.id, e);
  setCustomEmojis('bySpaceId', e.space_id, (list) => {
    const next = (list ?? []).filter((x) => x.id !== e.id);
    next.push(e);
    next.sort((a, b) => a.name.localeCompare(b.name));
    return next;
  });
}

function emojiFromPayload(d: Record<string, unknown>): CustomEmoji | null {
  const id = d.id != null ? String(d.id) : null;
  const spaceId = d.space_id != null ? String(d.space_id) : null;
  if (!id || !spaceId || typeof d.name !== 'string' || typeof d.url !== 'string') return null;
  return {
    id,
    space_id: spaceId,
    name: d.name,
    url: d.url,
    animated: d.animated === true,
    ...(d.creator_id != null ? { creator_id: String(d.creator_id) } : {}),
    ...(d.created_at != null ? { created_at: String(d.created_at) } : {}),
  };
}

/** SPACE_EMOJI_* keep the cache live; SPACE_LEAVE drops that space's set from the picker. */
export function initCustomEmojiHandlers(): () => void {
  return onStargateEvent((event) => {
    const t = event.t;
    if (
      t !== 'SPACE_EMOJI_CREATE' &&
      t !== 'SPACE_EMOJI_UPDATE' &&
      t !== 'SPACE_EMOJI_DELETE' &&
      t !== 'SPACE_LEAVE' &&
      t !== 'SPACE_DELETE'
    )
      return;
    const d = stargateEventInnerRecord(event);
    if (!d) return;
    const spaceId = d.space_id != null ? String(d.space_id) : null;
    if (!spaceId) return;
    if (t === 'SPACE_LEAVE' || t === 'SPACE_DELETE') {
      // `produce`, not a spread copy: a store setter handed a plain object *merges* it, so
      // "everything except this key" quietly leaves the key in place.
      setCustomEmojis(
        produce((s) => {
          delete s.bySpaceId[spaceId];
        })
      );
      return;
    }
    if (t === 'SPACE_EMOJI_DELETE') {
      const emojiId = d.emoji_id != null ? String(d.emoji_id) : null;
      if (!emojiId) return;
      setCustomEmojis('bySpaceId', spaceId, (list) => (list ?? []).filter((x) => x.id !== emojiId));
      setCustomEmojis(
        produce((s) => {
          delete s.byId[emojiId];
        })
      );
      setCustomEmojis('missing', emojiId, true);
      return;
    }
    const e = emojiFromPayload(d);
    if (e) upsert(e);
  });
}
