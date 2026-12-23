import { createStore } from 'solid-js/store';
import { notificationPrefs, playNotificationSound } from './notificationPrefs';
import { listRelationships, type Relationship, type RelationshipUser, type RelationshipType } from '../api/relationships';
import { dropActivitiesOutsideAudience, setUserPresence, notificationsSuppressedByStatus, type UserPresence } from './presence';
import { onStargateEvent } from '../services/stargate/client';
import { t } from '../i18n';

export const RelType = {
  None: 0,
  Friend: 1,
  Blocked: 2,
  IncomingRequest: 3,
  OutgoingRequest: 4,
  Implicit: 5,
  Suggestion: 6,
} as const;

export interface RelationshipsState {
  relationships: Relationship[];
  loading: boolean;
  hydrated: boolean;
}

export const [relationships, setRelationships] = createStore<RelationshipsState>({
  relationships: [],
  loading: false,
  hydrated: false,
});

export async function loadRelationships(): Promise<void> {
  setRelationships({ loading: true });
  try {
    const list = await listRelationships();
    for (const r of list) {
      if (r.user.presence?.status) {
        setUserPresence(r.user.id, r.user.presence, { activities: r.type === RelType.Friend });
      }
    }
    setRelationships({ relationships: dedupeByUserId(list), loading: false, hydrated: true });
  } catch {
    setRelationships({ loading: false, hydrated: true });
  }
}

/** The relationship type between the current user and `userId` (RelType.None if none). Reactive. */
export function relationshipType(userId: string): number {
  return relationships.relationships.find((r) => r.id === userId || r.user.id === userId)?.type ?? RelType.None;
}

/** Whether the current user has blocked `userId`. Reactive. */
export function isBlocked(userId: string): boolean {
  return relationshipType(userId) === RelType.Blocked;
}

/**
 * Whether the current user ignores `userId`: their messages collapse in shared rooms, and they
 * neither notify nor badge. Reactive.
 */
export function isIgnored(userId: string): boolean {
  return relationships.relationships.some((r) => r.user_ignored === true && (r.id === userId || r.user.id === userId));
}

export function clearRelationships() {
  setRelationships({ relationships: [], loading: false, hydrated: false });
}

/** Hydrate relationships from READY payload (avoids REST round-trip). */
export function hydrateRelationshipsFromReady(relsData: unknown[]): void {
  const list = dedupeByUserId(relsData as Relationship[]);
  for (const r of list) {
    if (r.user.presence?.status) {
      // Only a friend's entry carries their activity; a request or a block never does, and
      // must not wipe one known from a shared space.
      setUserPresence(r.user.id, r.user.presence, { activities: r.type === RelType.Friend });
    }
  }
  setRelationships({ relationships: list, loading: false, hydrated: true });
}

/** Update a user's presence from a PRESENCE_UPDATE WebSocket event. */
export function updatePresence(userId: string, p: UserPresence): void {
  const idx = relationships.relationships.findIndex((r) => r.user.id === userId);
  if (idx === -1) return;
  setRelationships('relationships', idx, 'user', 'presence', p);
}

export function friendDisplayName(rel: Relationship): string {
  return rel.user.display_name || rel.user.username || t('common.unknown');
}

/** Normalize to string id (backend may send number in JSON). */
function normId(v: unknown): string | null {
  if (v == null) return null;
  if (typeof v === 'string') return v;
  if (typeof v === 'number') return String(v);
  return null;
}

const VALID_RELATIONSHIP_TYPES = new Set<number>([0, 1, 2, 3, 4, 5, 6]);
/** Normalize relationship type from a WS payload; falls back to Friend for out-of-range values. */
function relType(v: unknown): RelationshipType {
  return typeof v === 'number' && VALID_RELATIONSHIP_TYPES.has(v)
    ? (v as RelationshipType)
    : RelType.Friend;
}

/** Build RelationshipUser from partial user payload (from RELATIONSHIP_ADD or RELATIONSHIP_REQUEST). */
function userFromPayload(u: unknown): RelationshipUser | null {
  if (!u || typeof u !== 'object') return null;
  const o = u as Record<string, unknown>;
  const id = normId(o.id);
  if (!id) return null;
  const username = typeof o.username === 'string' ? o.username : '';
  return {
    id,
    username,
    display_name: (typeof o.display_name === 'string' ? o.display_name : '') || username,
    avatar: typeof o.avatar === 'string' ? o.avatar : undefined,
    banner: typeof o.banner === 'string' ? o.banner : undefined,
    bio: typeof o.bio === 'string' ? o.bio : undefined,
    about_me: typeof o.about_me === 'string' ? o.about_me : undefined,
    presence: (o.presence as UserPresence) ?? undefined,
    home_domain: typeof o.home_domain === 'string' && o.home_domain ? o.home_domain : undefined,
  };
}

/** Apply RELATIONSHIP_ADD: add or update relationship. Key by payload user.id (the other party), not payload id (backend sends recipient id). */
function applyRelationshipAdd(payload: unknown): void {
  const d = payload as Record<string, unknown>;
  const type = relType(d.type);
  const user = userFromPayload(d.user);
  if (!user) return;
  const otherUserId = user.id;
  if (user.presence?.status) setUserPresence(otherUserId, user.presence, { activities: type === RelType.Friend });
  const nickname = typeof d.nickname === 'string' && d.nickname ? d.nickname : undefined;
  setRelationships('relationships', (rels: Relationship[]) => {
    const old = rels.find((r) => (normId(r.user.id) ?? r.user.id) === otherUserId);
    const filtered = rels.filter((r) => r !== old);
    // The event carries no `since`; an entry re-sent for something else (an ignore) keeps it.
    const since = old?.type === type ? old.since : undefined;
    const next = [...filtered, { id: otherUserId, type, user, nickname, is_spam_request: undefined, stranger_request: undefined, user_ignored: d.user_ignored === true, since }];
    return dedupeByUserId(next);
  });
  // No longer a friend (blocked, or back to a request): their game stays shown only if we
  // still share a space with them.
  if (type !== RelType.Friend) dropActivitiesOutsideAudience([otherUserId]);
}

/** Ensure at most one relationship per user id (keeps last occurrence). */
function dedupeByUserId(rels: Relationship[]): Relationship[] {
  const byUserId = new Map<string, Relationship>();
  for (const r of rels) {
    const uid = normId(r.user.id) ?? r.user.id;
    byUserId.set(uid, r);
  }
  return [...byUserId.values()];
}

/** Apply RELATIONSHIP_REMOVE: remove relationship by other user id. Backend may send id as recipient; we also accept user_id from payload. */
function applyRelationshipRemove(payload: unknown): void {
  const d = payload as Record<string, unknown>;
  const id = normId(d.id) ?? normId((d as { user_id?: unknown }).user_id);
  if (!id) return;
  dropRelationship(id);
}

function dropRelationship(uid: string): void {
  setRelationships('relationships', (rels: Relationship[]) => rels.filter((r) => (normId(r.user.id) ?? r.user.id) !== uid));
  // An unfriend: their game stays shown only if we still share a space with them.
  dropActivitiesOutsideAudience([uid]);
}

/** Remove a relationship from local state (e.g. after decline/cancel when server doesn't push to us).
 * Someone ignored stays listed, with no relationship: the ignore is not part of the tie. */
export function removeRelationshipLocally(userId: string): void {
  const uid = normId(userId) ?? userId;
  if (!isIgnored(uid)) {
    dropRelationship(uid);
    return;
  }
  setRelationships('relationships', (rels: Relationship[]) =>
    rels.map((r) =>
      (normId(r.user.id) ?? r.user.id) === uid ? { ...r, type: RelType.None, nickname: undefined, since: undefined } : r,
    ),
  );
  dropActivitiesOutsideAudience([uid]);
}

/** Apply RELATIONSHIP_REQUEST: add incoming request (from user sent us a request). */
function applyRelationshipRequest(payload: unknown): void {
  const d = payload as Record<string, unknown>;
  const from = d.from as Record<string, unknown> | undefined;
  const user = userFromPayload(from);
  if (!user) return;
  const otherUserId = user.id;
  const created = d.created_at;
  const since = typeof created === 'string' ? created : undefined;
  setRelationships('relationships', (rels: Relationship[]) => {
    const existing = rels.find((r) => (normId(r.user.id) ?? r.user.id) === otherUserId);
    if (existing && existing.type !== RelType.None) return rels;
    const ignored = d.user_ignored === true || existing?.user_ignored === true;
    // A real, new request just arrived - the same cue a new message gets. Silenced under
    // Do Not Disturb, like message notifications, and from someone ignored.
    if (!ignored && notificationPrefs.sounds && !notificationsSuppressedByStatus()) playNotificationSound(notificationPrefs.volume);
    const others = rels.filter((r) => r !== existing);
    const next = [...others, { id: otherUserId, type: RelType.IncomingRequest, user, nickname: undefined, is_spam_request: undefined, stranger_request: undefined, user_ignored: ignored, since }];
    return dedupeByUserId(next);
  });
}

/** Register Stargate handlers for RELATIONSHIP_ADD, RELATIONSHIP_REMOVE, RELATIONSHIP_REQUEST. Call once on app init. */
export function initRelationshipHandlers(): () => void {
  return onStargateEvent((event) => {
    const t = event.t;
    const payload = (event.d as { d?: unknown })?.d ?? event.d;
    if (t === 'RELATIONSHIP_ADD') {
      applyRelationshipAdd(payload);
      return;
    }
    if (t === 'RELATIONSHIP_REMOVE') {
      applyRelationshipRemove(payload);
      return;
    }
    if (t === 'RELATIONSHIP_REQUEST') {
      applyRelationshipRequest(payload);
      return;
    }
  });
}
