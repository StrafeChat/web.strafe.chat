import {
  FORUM_LAYOUT_GALLERY,
  FORUM_LAYOUT_LIST,
  FORUM_SORT_ACTIVITY,
  FORUM_SORT_CREATION,
  ROOM_TYPE_FORUM,
  ROOM_TYPE_LINK,
  type ForumEmoji,
  type ForumSettings,
  type ForumTag,
  type PostInfo,
  type SpaceRoom,
} from '../api/spaces';

/**
 * Forum rooms (Discord's forum channels) and link rooms (Fluxer's link channels).
 *
 * A forum (type 7) has posts and no messages of its own: each post is a public thread whose
 * parent is the forum, with the tags it applies and whether it is pinned in `post`. Its body is
 * the thread's first message. A link room (type 8) is only a URL, opened when it is clicked.
 */

export const isForumRoom = (r: Pick<SpaceRoom, 'type'> | null | undefined): boolean => r?.type === ROOM_TYPE_FORUM;
export const isLinkRoom = (r: Pick<SpaceRoom, 'type'> | null | undefined): boolean => r?.type === ROOM_TYPE_LINK;
/** A room whose sidebar row is a channel (what a section holds and the list reorders). */
export const isSpaceChannelType = (t: number): boolean => t === 3 || t === 4 || t === ROOM_TYPE_FORUM || t === ROOM_TYPE_LINK;

export function defaultForumSettings(): ForumSettings {
  return { tags: [], sort_order: FORUM_SORT_ACTIVITY, layout: FORUM_LAYOUT_LIST };
}

function emojiFromPayload(raw: unknown): ForumEmoji | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const e = raw as Record<string, unknown>;
  const id = e.id != null && String(e.id) !== '0' ? String(e.id) : undefined;
  const name = typeof e.name === 'string' && e.name ? e.name : undefined;
  if (!id && !name) return undefined;
  return { ...(id ? { id } : {}), ...(name ? { name } : {}) };
}

/** A forum's settings from any payload, or undefined when absent. */
export function forumFromPayload(raw: unknown): ForumSettings | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const f = raw as Record<string, unknown>;
  const tags: ForumTag[] = [];
  if (Array.isArray(f.tags)) {
    for (const item of f.tags) {
      if (!item || typeof item !== 'object') continue;
      const t = item as Record<string, unknown>;
      if (t.id == null || typeof t.name !== 'string') continue;
      const emoji = emojiFromPayload(t.emoji);
      tags.push({ id: String(t.id), name: t.name, ...(emoji ? { emoji } : {}), ...(t.moderated === true ? { moderated: true } : {}) });
    }
  }
  const reaction = emojiFromPayload(f.default_reaction);
  return {
    tags,
    ...(f.require_tag === true ? { require_tag: true } : {}),
    ...(reaction ? { default_reaction: reaction } : {}),
    sort_order: f.sort_order === FORUM_SORT_CREATION ? FORUM_SORT_CREATION : FORUM_SORT_ACTIVITY,
    layout: f.layout === FORUM_LAYOUT_GALLERY ? FORUM_LAYOUT_GALLERY : FORUM_LAYOUT_LIST,
  };
}

/** A forum post's own data from any payload, or undefined when absent. */
export function postFromPayload(raw: unknown): PostInfo | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const p = raw as Record<string, unknown>;
  return {
    tags: Array.isArray(p.tags) ? p.tags.map((t) => String(t)) : [],
    ...(p.pinned === true ? { pinned: true } : {}),
  };
}

/** The tags a post applies, as its forum defines them (a tag the forum dropped is left out). */
export function postTags(post: SpaceRoom, forum: SpaceRoom | undefined): ForumTag[] {
  const ids = post.post?.tags ?? [];
  const all = forum?.forum?.tags ?? [];
  return ids.map((id) => all.find((t) => t.id === id)).filter((t): t is ForumTag => !!t);
}

/** The reaction key messages use for a forum emoji: the Unicode emoji, or `custom:<id>`. */
export function emojiReactionKey(e: ForumEmoji | undefined): string | null {
  if (!e) return null;
  if (e.id) return `custom:${e.id}`;
  return e.name ?? null;
}

/**
 * A link room's URL, checked the way the server checks it: absolute http(s), a host, no
 * credentials, at most 2048 characters. Returns the normalized URL or null.
 */
export function normalizeLinkUrl(raw: string): string | null {
  const s = raw.trim();
  if (!s || s.length > 2048 || /\s/.test(s)) return null;
  try {
    const u = new URL(s);
    if ((u.protocol !== 'http:' && u.protocol !== 'https:') || !u.host || u.username || u.password) return null;
    return u.toString();
  } catch {
    return null;
  }
}
