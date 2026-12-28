/**
 * Message search: Discord-style `from:` / `in:` / `has:` / `mentions:` operators.
 *
 * Space channels are searched server-side across the whole space
 * (GET /spaces/:id/messages/search); a single conversation is searched with
 * GET /rooms/:id/messages/search. Either endpoint can decline: an E2EE room reports
 * `searchable: false` and a space's E2EE channels are simply skipped, because the server
 * only ever holds their ciphertext. For those we fall back to scanning the history this
 * device has already decrypted, and the panel says so.
 */

import {
  searchMessages as searchMessagesApi,
  searchSpaceMessages as searchSpaceMessagesApi,
  type Attachment,
  type Message,
} from '../api/messages';
import { messages, loadOlderMessages, viewFromServerAttachment, type DecryptedMessage } from '../stores/messages';
import { compareMessageIds, isSnowflake } from '../stores/readState';
import { getMessageBodyText } from '../components/messageList/utils';

export type SearchHasFilter = 'link' | 'image' | 'video' | 'audio' | 'file';

export const HAS_VALUES: SearchHasFilter[] = ['link', 'image', 'video', 'audio', 'file'];

export interface ParsedSearchQuery {
  /** Free text remaining after operator tokens are stripped out. */
  text: string;
  /** Resolved user id for `from:`, if the token matched a known participant/member. */
  from?: string;
  mentions?: string;
  has?: SearchHasFilter;
  /** Resolved room id for `in:` (space search only). */
  in?: string;
  ambiguousRoom?: boolean;
}

export interface SearchIdentity {
  id: string;
  username: string;
  display_name?: string;
  bot?: boolean;
}

export interface SearchChannel {
  id: string;
  name?: string;
  parentName?: string;
}

/** Everything the operators can resolve names against. */
export interface SearchCatalog {
  people?: SearchIdentity[];
  channels?: SearchChannel[];
}

export type SearchFilterKey = 'from' | 'in' | 'has' | 'mentions';
const FILTER_PREFIX = /(?:^|\s)(from|in|has|mentions):/gi;
const NEXT_FILTER = /^(?:from|in|has|mentions):/i;

interface FilterSpan {
  key: SearchFilterKey;
  start: number;
  valueStart: number;
  end: number;
}

/** One scanner for submitting, completing and editing a filter. In particular a space
 * after the colon belongs to the filter, but the next operator never becomes its value. */
function* filterSpans(raw: string, channels: SearchChannel[] = []): Generator<FilterSpan> {
  const re = new RegExp(FILTER_PREFIX);
  let m: RegExpExecArray | null;
  while ((m = re.exec(raw))) {
    const key = m[1]!.toLowerCase() as SearchFilterKey;
    const start = re.lastIndex - key.length - 1;
    const rest = raw.slice(re.lastIndex);
    const gap = /^\s*/.exec(rest)![0].length;
    const tail = rest.slice(gap);
    const valueStart = re.lastIndex + gap;
    const value = NEXT_FILTER.test(tail) ? '' : /^("[^"]*"|\S+)/.exec(tail)?.[0] ?? '';
    let end = valueStart + value.length;
    if (key === 'in' && value && !value.startsWith('"')) {
      // Also accept an unquoted multi-word room. A selected id or exact single-word
      // name always wins; otherwise take the longest name ending at a word boundary.
      const name = value.replace(/^#/, '');
      const suffix = tail.slice(value.length - name.length).toLowerCase();
      if (!isSnowflake(name) && !roomsNamed(name, channels).length) {
        for (const room of channels) {
          const candidate = room.name;
          if (!candidate || candidate.length <= name.length || !suffix.startsWith(candidate.toLowerCase())) continue;
          if (!suffix[candidate.length] || /\s/.test(suffix[candidate.length]!)) {
            end = Math.max(end, valueStart + value.length - name.length + candidate.length);
          }
        }
      }
    }
    yield { key, start, valueStart, end };
    // With no value leave the separating whitespace for the next prefix match.
    if (value) re.lastIndex = end;
  }
}

function resolveUser(token: string, people: SearchIdentity[]): string {
  const clean = token.replace(/^@/, '');
  const hit = people.find((p) => p.id === clean || p.username.toLowerCase() === clean.toLowerCase());
  return hit?.id ?? clean;
}

function roomsNamed(name: string, rooms: SearchChannel[]) {
  const key = name.toLowerCase();
  return rooms.filter((room) => room.name?.toLowerCase() === key);
}

/** Keep unique names readable. When a name is ambiguous or looks like an id,
 * the suggestion must carry the selected room's own id through submission. */
export function roomFilterValue(room: SearchChannel, rooms: SearchChannel[]): string {
  const name = room.name;
  if (!name || name.includes('"') || name.startsWith('#') || isSnowflake(name) || roomsNamed(name, rooms).length > 1) {
    return room.id;
  }
  return /\s/.test(name) ? `"${name}"` : name;
}

/** Pulls the operator tokens out of the raw search box text. Unknown `has:` values are
 * ignored (left as plain text) rather than silently dropped. */
export function parseSearchQuery(raw: string, catalog: SearchCatalog = {}): ParsedSearchQuery {
  const people = catalog.people ?? [];
  const channels = catalog.channels ?? [];
  const out: ParsedSearchQuery = { text: raw };
  let text = '';
  let cursor = 0;
  for (const { key, start, valueStart, end } of filterSpans(raw, channels)) {
    const value = raw.slice(valueStart, end);
    if (!value) continue;
    if (key === 'has') {
      if (!(HAS_VALUES as string[]).includes(value.toLowerCase())) continue;
      out.has = value.toLowerCase() as SearchHasFilter;
    } else if (key === 'in') {
      const name = value.replace(/^#/, '').replace(/^"([^"]+)"$/, '$1');
      const hits = isSnowflake(name) ? [] : roomsNamed(name, channels);
      out.ambiguousRoom = hits.length > 1;
      out.in = hits.length === 1 ? hits[0].id : name;
    } else {
      out[key] = resolveUser(value, people);
    }
    text += raw.slice(cursor, start) + ' ';
    cursor = end;
  }
  text += raw.slice(cursor);
  out.text = text.replace(/\s+/g, ' ').trim();
  return out;
}

export function isEmptyQuery(q: ParsedSearchQuery): boolean {
  return !q.text && !q.from && !q.mentions && !q.has && !q.in;
}

/** The filter containing the caret, including its whole replacement range. */
export interface ActiveFilterToken {
  key: SearchFilterKey;
  value: string;
  start: number;
  end: number;
}

export function activeFilterToken(raw: string, caret: number, channels?: SearchChannel[]): ActiveFilterToken | null {
  for (const { key, start, end, valueStart } of filterSpans(raw, channels)) {
    if (caret >= start + key.length + 1 && caret <= end) {
      return { key, start, end, value: raw.slice(valueStart, caret).replace(/^"|"$/g, '') };
    }
  }
  return null;
}

/** The API has one value per key. Editing an existing operator replaces it instead
 * of appending a second copy, without consuming neighboring terms. */
export function applyFilterToken(raw: string, token: ActiveFilterToken | null, key: SearchFilterKey, value: string, channels?: SearchChannel[]): string {
  const existing = token ?? [...filterSpans(raw, channels)].find((span) => span.key === key);
  // Starting a filter puts its empty prefix at the caret (the end of the field).
  if (!value) {
    if (existing) raw = (raw.slice(0, existing.start).trimEnd() + ' ' + raw.slice(existing.end).trimStart()).trim();
    return (raw.trimEnd() ? raw.trimEnd() + ' ' : '') + key + ':';
  }
  const insert = `${key}:${value} `;
  if (existing) return raw.slice(0, existing.start) + insert + raw.slice(existing.end).trimStart();
  return (raw.trimEnd() ? raw.trimEnd() + ' ' : '') + insert;
}

export interface SearchMatch {
  /** Which room this hit is in - a space search spans every readable channel. */
  roomId: string;
  /** Ready to render with the same components the message list uses. */
  message: DecryptedMessage;
}

export interface SearchOutcome {
  matches: SearchMatch[];
  hasMore: boolean;
  /** Pass as `before` to continue when hasMore is true. */
  nextBefore?: string;
  /** True when results came from locally decrypted history (E2EE room, or the server
   * request failed) rather than a full server-side scan. */
  localOnly: boolean;
  /** Space search: how many channels were skipped for being E2EE. */
  encryptedRooms?: number;
}

export const SEARCH_PAGE_SIZE = 25;
// Local (E2EE) search pages history backward looking for matches - bounded so a query with
// no hits in a huge room can't page forever. 25 rounds * ~30/page ≈ 750 messages scanned.
const LOCAL_SEARCH_MAX_ROUNDS = 25;

function decryptedFromServer(m: Message): DecryptedMessage {
  return {
    ...m,
    plaintext: m.plaintext ?? '',
    notEncrypted: true,
    attachments: ((m.attachments ?? []) as Attachment[]).filter((a) => !a.encrypted).map(viewFromServerAttachment),
    // Server search covers plain rooms only, so its hits are read in the clear.
    embeds: m.embeds ?? [],
  };
}

function toMatches(list: Message[], fallbackRoomId: string): SearchMatch[] {
  return list.map((m) => ({ roomId: m.room_id || fallbackRoomId, message: decryptedFromServer(m) }));
}

function localPredicate(query: ParsedSearchQuery, q: string) {
  return (m: DecryptedMessage): boolean => {
    if (m.system_type || m.id.startsWith('temp-')) return false;
    if (query.from && m.sender_id !== query.from) return false;
    if (query.mentions && !(m.mentions ?? []).includes(query.mentions)) return false;
    if (query.has) {
      const atts = m.attachments ?? [];
      if (query.has === 'file') {
        if (atts.length === 0) return false;
      } else if (query.has === 'link') {
        if (!/https?:\/\//.test(getMessageBodyText(m))) return false;
      } else if (!atts.some((a) => a.contentType?.startsWith(`${query.has}/`))) {
        return false;
      }
    }
    if (q && !getMessageBodyText(m).toLowerCase().includes(q)) return false;
    return true;
  };
}

async function searchLocalHistory(roomId: string, query: ParsedSearchQuery, before?: string): Promise<SearchOutcome> {
  const predicate = localPredicate(query, query.text.toLowerCase());
  const eligible = (m: DecryptedMessage) =>
    isSnowflake(m.id) && (!before || compareMessageIds(m.id, before) < 0);
  let list = messages.byRoom[roomId] ?? [];
  let match = list.filter((m) => eligible(m) && predicate(m));
  for (let round = 0; round < LOCAL_SEARCH_MAX_ROUNDS && match.length < SEARCH_PAGE_SIZE; round++) {
    if (messages.hasMoreOlder[roomId] === false || !(await loadOlderMessages(roomId))) break;
    list = messages.byRoom[roomId] ?? [];
    match = list.filter((m) => eligible(m) && predicate(m));
  }
  match.sort((a, b) => compareMessageIds(b.id, a.id));
  const page = match.slice(0, SEARCH_PAGE_SIZE);
  // An empty scan can still have older pages. Only advance over rows we examined.
  let nextBefore: string | undefined;
  if (match.length > SEARCH_PAGE_SIZE) {
    nextBefore = page.at(-1)?.id;
  } else if (messages.hasMoreOlder[roomId] !== false) {
    nextBefore = list.find(eligible)?.id;
  }
  return {
    matches: page.map((m) => ({ roomId, message: m })),
    hasMore: !!nextBefore,
    nextBefore,
    localOnly: true,
  };
}

/** Both the local and remote searches resume strictly before the supplied message id. */
export async function searchRoomMessages(
  roomId: string,
  query: ParsedSearchQuery,
  before?: string
): Promise<SearchOutcome> {
  try {
    const res = await searchMessagesApi(roomId, {
      q: query.text || undefined,
      from: query.from,
      mentions: query.mentions,
      has: query.has,
      before,
      limit: SEARCH_PAGE_SIZE,
    });
    if (res.searchable) {
      return {
        matches: toMatches(res.messages, roomId),
        hasMore: !!res.next_before_id,
        nextBefore: res.next_before_id,
        localOnly: false,
      };
    }
  } catch (err) {
    console.warn('[search] server search failed, falling back to local history:', err);
  }
  return searchLocalHistory(roomId, query, before);
}

/**
 * Searches every text channel of a space the caller can read; `in:` narrows it to one.
 *
 * `localRoomId` is the channel the user is currently looking at when that channel is
 * E2EE: the server skipped it, so its locally decrypted history is searched here and
 * merged in, rather than the user getting zero hits for the very channel they are reading.
 * Both sources use the same cursor so the next page can recover displaced matches.
 */
export async function searchSpaceMessages(
  spaceId: string,
  query: ParsedSearchQuery,
  before?: string,
  localRoomId?: string
): Promise<SearchOutcome> {
  const res = await searchSpaceMessagesApi(spaceId, {
    q: query.text || undefined,
    from: query.from,
    mentions: query.mentions,
    has: query.has,
    in: query.in,
    before,
    limit: SEARCH_PAGE_SIZE,
  });
  const remote = toMatches(res.messages, query.in ?? '');
  let nextBefore = res.next_before_id;
  if (!localRoomId || (query.in && query.in !== localRoomId)) {
    return { matches: remote, hasMore: !!nextBefore, nextBefore, localOnly: false, encryptedRooms: res.encrypted_rooms };
  }

  const local = await searchLocalHistory(localRoomId, query, before);
  // Below the newer scan boundary either source may still have unseen hits.
  // This matters even when a bounded scan found no matches at all.
  if (local.nextBefore && (!nextBefore || compareMessageIds(local.nextBefore, nextBefore) > 0)) {
    nextBefore = local.nextBefore;
  }
  const seen = new Set(remote.map((m) => m.message.id));
  const matches = remote
    .concat(local.matches.filter((m) => !seen.has(m.message.id)))
    .filter((m) => !nextBefore || compareMessageIds(m.message.id, nextBefore) >= 0)
    .sort((a, b) => compareMessageIds(b.message.id, a.message.id));
  if (matches.length > SEARCH_PAGE_SIZE) {
    matches.length = SEARCH_PAGE_SIZE;
    nextBefore = matches.at(-1)!.message.id;
  }
  return {
    matches,
    hasMore: !!nextBefore,
    nextBefore,
    localOnly: true,
    encryptedRooms: Math.max(0, res.encrypted_rooms - 1),
  };
}
