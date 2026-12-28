/**
 * Composer-side mention model.
 *
 * The draft the user types stays human-readable - `@username`, `@Role name`, `#channel`,
 * `@everyone` - and is only turned into the wire syntax the server and renderer understand
 * (`<@id>`, `<@&id>`, `<#id>`) at send time. Keeping the draft as plain text is what lets the
 * composer draw a styled overlay on top of a transparent textarea: both layers contain the
 * exact same characters, so they stay pixel-aligned.
 */
import type { RoomParticipant } from '../../api/rooms';
import type { SpaceRole, SpaceRoom } from '../../api/spaces';
import type { CustomEmoji } from '../../api/emojis';
import { spaceRoleColorHex } from '../spacePermissions';
import { resolveProfile } from '../spaceProfile';
import { emojiCatalogIfLoaded } from '../emoji/data';
import { instance, isRemoteUser, profileDomain } from '../../stores/instance';

export interface MentionCatalog {
  /**
   * `displayName` is the name they show with here (a space nickname in a space). `aliases`
   * (nickname, global display name) is ONLY for filtering autocomplete suggestions: the draft
   * tokenizer below matches the exact `username` and nothing else, because handles are unique
   * and nicknames are not - a member could otherwise set their nickname to someone else's
   * username and take over mentions meant for that person.
   *
   * Unique on one instance, that is: `domains` are the names of theirs, for `@name@instance`,
   * and `remote` is set for people of another one.
   */
  users: { id: string; username: string; displayName: string; aliases?: string[]; domains?: string[]; remote?: boolean }[];
  roles: { id: string; name: string; colorHex: string }[];
  channels: { id: string; name: string }[];
  /** Custom emoji the composer may reference as :name: (serialized to <:name:id>). */
  emojis: { id: string; name: string; animated: boolean }[];
}

export const EMPTY_CATALOG: MentionCatalog = { users: [], roles: [], channels: [], emojis: [] };

const EVERYONE_ROLE_NAME = '@everyone';
const ROOM_TYPE_TEXT = 3;

export function buildMentionCatalog(opts: {
  participants?: RoomParticipant[];
  roles?: SpaceRole[];
  channels?: SpaceRoom[];
  emojis?: CustomEmoji[];
}): MentionCatalog {
  return {
    users: (opts.participants ?? [])
      .filter((p) => p.username)
      .map((p) => {
        const r = resolveProfile(p, p, p.username);
        const aliases = [...new Set([r.nick, p.display_name].filter((s): s is string => !!s?.trim()))];
        const remote = isRemoteUser(p);
        const domains = remote ? [p.home_domain!] : [p.home_domain, instance.domain, profileDomain(p.home_domain)].filter((d): d is string => !!d);
        return { id: p.id, username: p.username, displayName: r.name, aliases, domains: [...new Set(domains)], remote };
      }),
    roles: (opts.roles ?? [])
      .filter((r) => r.name && r.name !== EVERYONE_ROLE_NAME)
      .map((r) => ({ id: r.id, name: r.name, colorHex: spaceRoleColorHex(r.color) })),
    channels: (opts.channels ?? [])
      .filter((r) => r.type === ROOM_TYPE_TEXT && r.name)
      .map((r) => ({ id: r.id, name: r.name })),
    emojis: (opts.emojis ?? []).map((e) => ({ id: e.id, name: e.name, animated: e.animated })),
  };
}

export type DraftTokenKind =
  | 'text'
  | 'user'
  | 'role'
  | 'channel'
  | 'everyone'
  | 'emoji'
  | 'marker'
  | 'bold'
  | 'italic'
  | 'code'
  | 'url';

export interface DraftToken {
  kind: DraftTokenKind;
  /** Exact substring of the draft - the overlay must render every character verbatim. */
  text: string;
  /** Resolved entity id for user/role/channel/custom-emoji tokens. */
  id?: string;
  /** Role color for role tokens. */
  colorHex?: string;
  /** `name` = typed as @name/#name/:name: (needs serializing); `literal` = already wire
   * syntax; `shortcode` = a Unicode emoji typed as :shortcode: (becomes the emoji itself). */
  source?: 'name' | 'literal' | 'shortcode';
  /** Custom emoji: canonical name and whether it's animated. */
  name?: string;
  animated?: boolean;
  /** Unicode emoji for `shortcode` tokens. */
  unicode?: string;
}

const BARE_URL = /^(?:https?:\/\/[^\s\])<>"]+|www\.[^\s\])<>"]+)/i;
const SHORTCODE = /^:([A-Za-z0-9_+-]{2,32}):/;
const CUSTOM_EMOJI_LITERAL = /^<(a?):([A-Za-z0-9_]{2,32}):(\d+)>/;

function isWordChar(c: string | undefined): boolean {
  return c != null && /[\p{L}\p{N}_]/u.test(c);
}

function boundaryBefore(text: string, i: number): boolean {
  return i === 0 || !isWordChar(text[i - 1]);
}

function boundaryAfter(text: string, end: number): boolean {
  return end >= text.length || !isWordChar(text[end]);
}

/** Longest-first so "@Space Mods" wins over a role literally named "Space". */
function byLengthDesc<T extends { name: string }>(list: T[]): T[] {
  return [...list].sort((a, b) => b.name.length - a.name.length);
}

/** The entry whose name the text continues with at `from`, exact case first, then ignoring
 * case: `@Bob` reaches `bob` and `@mods` reaches "Mods", as Discord's do (handles are unique
 * on an instance whatever their case, and personAt sorts out the instances; for roles, whose
 * names need not be unique, an exact match still wins). Callers take the token's text from the draft itself,
 * so the overlay keeps the characters the user typed. */
function matchNamed<T extends { name: string }>(text: string, from: number, list: T[]): T | null {
  for (const item of list) {
    const end = from + item.name.length;
    if (text.startsWith(item.name, from) && boundaryAfter(text, end)) return item;
  }
  const lower = text.toLowerCase();
  for (const item of list) {
    const end = from + item.name.length;
    if (lower.startsWith(item.name.toLowerCase(), from) && boundaryAfter(text, end)) return item;
  }
  return null;
}

/** The `@instance` after a name: a host name with a dot in it, or with a port. */
const INSTANCE_SUFFIX = /^@([a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+)(:\d+)?|^@([a-z0-9-]+:\d+)/i;

/**
 * Who `name` or `name@instance` at `from` means, and how much of the text says so.
 *
 * A name alone is the one person here who has it, or of several the one on this instance, whose
 * handle it is. Two people from elsewhere, or an instance nobody here is from, is `null`: a
 * mention that reaches the wrong person is worse than none.
 */
function personAt<T extends MentionCatalog['users'][number] & { name: string }>(
  text: string,
  from: number,
  users: T[]
): { user: T; length: number } | null | undefined {
  const hit = matchNamed(text, from, users);
  if (!hit) return undefined;
  const length = hit.name.length;
  const name = hit.name.toLowerCase();
  const same = users.filter((u) => u.name.length === length && u.name.toLowerCase() === name);
  const suffix = text.slice(from + length).match(INSTANCE_SUFFIX);
  if (suffix) {
    // "@sam@a.example:30" may be a port or the start of "30 people".
    for (const domain of new Set([suffix[0].slice(1), suffix[1] ?? ''])) {
      const user = domain && same.find((u) => u.domains?.some((d) => d.toLowerCase() === domain.toLowerCase()));
      if (user) return { user, length: length + 1 + domain.length };
    }
    return null;
  }
  const people = same.every((u) => u.id === hit.id) ? [hit] : same.filter((u) => !u.remote);
  return people.length > 0 && people.every((u) => u.id === people[0]!.id) ? { user: people[0]!, length } : null;
}

/**
 * Scan a draft into styled tokens. Concatenating `token.text` over the result always
 * reproduces the input exactly.
 */
export function tokenizeDraft(text: string, catalog: MentionCatalog = EMPTY_CATALOG): DraftToken[] {
  const out: DraftToken[] = [];
  const len = text.length;
  // The exact username only - never displayName or aliases (see MentionCatalog.users).
  const users = [...catalog.users]
    .map((u) => ({ ...u, name: u.username }))
    .sort((a, b) => b.name.length - a.name.length);
  const roles = byLengthDesc(catalog.roles);
  const channels = byLengthDesc(catalog.channels);
  let i = 0;
  let plainStart = 0;

  const flushPlain = (upTo: number) => {
    if (upTo > plainStart) out.push({ kind: 'text', text: text.slice(plainStart, upTo) });
  };
  const push = (tok: DraftToken) => {
    flushPlain(i);
    out.push(tok);
    i += tok.text.length;
    plainStart = i;
  };

  while (i < len) {
    const c = text[i]!;
    const rest = text.slice(i);

    if (c === '`') {
      const block = rest.match(/^```[\s\S]*?```/);
      if (block) {
        push({ kind: 'code', text: block[0] });
        continue;
      }
      const inline = rest.match(/^`[^`\n]+`/);
      if (inline) {
        push({ kind: 'code', text: inline[0] });
        continue;
      }
    }

    if (c === '<') {
      const custom = rest.match(CUSTOM_EMOJI_LITERAL);
      if (custom) {
        push({ kind: 'emoji', text: custom[0], id: custom[3], name: custom[2], animated: custom[1] === 'a', source: 'literal' });
        continue;
      }
      const role = rest.match(/^<@&(\d+)>/);
      if (role) {
        push({ kind: 'role', text: role[0], id: role[1], source: 'literal' });
        continue;
      }
      const user = rest.match(/^<@!?(\d+)>/);
      if (user) {
        push({ kind: 'user', text: user[0], id: user[1], source: 'literal' });
        continue;
      }
      const channel = rest.match(/^<#(\d+)>/);
      if (channel) {
        push({ kind: 'channel', text: channel[0], id: channel[1], source: 'literal' });
        continue;
      }
    }

    if (c === '@' && boundaryBefore(text, i)) {
      const everyone = rest.match(/^@(everyone|here)(?![\p{L}\p{N}_])/u);
      if (everyone) {
        push({ kind: 'everyone', text: everyone[0] });
        continue;
      }
      const person = personAt(text, i + 1, users);
      if (person) {
        push({ kind: 'user', text: text.slice(i, i + 1 + person.length), id: person.user.id, source: 'name' });
        continue;
      }
      const r = person === undefined ? matchNamed(text, i + 1, roles) : null;
      if (r) {
        push({ kind: 'role', text: text.slice(i, i + 1 + r.name.length), id: r.id, colorHex: r.colorHex, source: 'name' });
        continue;
      }
    }

    if (c === '#' && boundaryBefore(text, i)) {
      const ch = matchNamed(text, i + 1, channels);
      if (ch) {
        push({ kind: 'channel', text: text.slice(i, i + 1 + ch.name.length), id: ch.id, source: 'name' });
        continue;
      }
    }

    // :name: - a custom emoji from one of the user's spaces, or a Unicode shortcode.
    // Only *known* names become tokens, so "10:30:45" stays plain text.
    if (c === ':') {
      const sc = rest.match(SHORTCODE);
      if (sc) {
        const typed = sc[1]!;
        const custom = catalog.emojis.find((e) => e.name === typed) ?? catalog.emojis.find((e) => e.name.toLowerCase() === typed.toLowerCase());
        if (custom) {
          push({ kind: 'emoji', text: sc[0], id: custom.id, name: custom.name, animated: custom.animated, source: 'name' });
          continue;
        }
        const entry = emojiCatalogIfLoaded()?.byShortcode.get(typed.toLowerCase());
        if (entry) {
          push({ kind: 'emoji', text: sc[0], unicode: entry.unicode, source: 'shortcode' });
          continue;
        }
      }
    }

    if ((c === 'h' || c === 'H' || c === 'w' || c === 'W') && boundaryBefore(text, i)) {
      const url = rest.match(BARE_URL);
      if (url) {
        push({ kind: 'url', text: url[0] });
        continue;
      }
    }

    if (c === '*' || c === '_') {
      const bold = rest.match(/^\*\*([^*\n]+)\*\*/) ?? rest.match(/^__([^_\n]+)__/);
      if (bold) {
        const mark = bold[0].slice(0, 2);
        flushPlain(i);
        out.push({ kind: 'marker', text: mark });
        out.push({ kind: 'bold', text: bold[1]! });
        out.push({ kind: 'marker', text: mark });
        i += bold[0].length;
        plainStart = i;
        continue;
      }
      const italic = rest.match(/^\*([^*\n]+)\*/) ?? rest.match(/^_([^_\n]+)_/);
      if (italic) {
        const mark = italic[0].slice(0, 1);
        flushPlain(i);
        out.push({ kind: 'marker', text: mark });
        out.push({ kind: 'italic', text: italic[1]! });
        out.push({ kind: 'marker', text: mark });
        i += italic[0].length;
        plainStart = i;
        continue;
      }
    }

    i += 1;
  }
  flushPlain(len);
  return out;
}

/** Turn a human-readable draft into wire syntax. Code spans are left untouched. */
export function serializeDraft(text: string, catalog: MentionCatalog = EMPTY_CATALOG): string {
  return tokenizeDraft(text, catalog)
    .map((t) => {
      if (t.kind === 'emoji') {
        if (t.source === 'shortcode' && t.unicode) return t.unicode;
        if (t.source === 'name' && t.id) return `<${t.animated ? 'a' : ''}:${t.name ?? t.text.slice(1, -1)}:${t.id}>`;
        return t.text;
      }
      // A mention inside **bold** or *italics* is still a mention: the styled run is one
      // token here, so its words go through the same pass.
      if (t.kind === 'bold' || t.kind === 'italic') return serializeDraft(t.text, catalog);
      if (t.source !== 'name' || !t.id) return t.text;
      if (t.kind === 'user') return `<@${t.id}>`;
      if (t.kind === 'role') return `<@&${t.id}>`;
      if (t.kind === 'channel') return `<#${t.id}>`;
      return t.text;
    })
    .join('');
}

/** The ways to write a person: their name, and with their instance where that is not enough. */
export function personNames(u: MentionCatalog['users'][number]): string[] {
  return [`@${u.username}`, ...(u.domains ?? []).map((d) => `@${u.username}@${d}`)];
}

/** What to write in a draft for `wire` to come out of it: the first of `names` that does, or
 * `wire` itself where every one of them would reach something else of the same name. */
export function draftNameFor(wire: string, names: string[], catalog: MentionCatalog): string {
  return names.find((name) => serializeDraft(name, catalog) === wire) ?? wire;
}

/** What a stored message names: its people, roles, rooms and emoji, as far as `known` has them.
 * For editing it, where the room's own catalog falls short: a member who cannot see this room, or
 * an emoji from a space you are not in, may still be in the message. */
export function catalogOfMessage(
  wire: string,
  known: { participants?: RoomParticipant[]; rooms?: SpaceRoom[]; roles?: MentionCatalog['roles'] }
): MentionCatalog {
  const own: MentionCatalog = { users: [], roles: [], channels: [], emojis: [] };
  for (const [, sigil, id] of wire.matchAll(/<(@!?|@&|#)(\d+)>/g)) {
    if (sigil === '#') {
      const room = known.rooms?.find((r) => r.id === id);
      if (room?.name) own.channels.push({ id: room.id, name: room.name });
    } else if (sigil === '@&') {
      const role = known.roles?.find((r) => r.id === id);
      if (role) own.roles.push(role);
    } else {
      const person = known.participants?.find((p) => p.id === id);
      if (person) own.users.push(...buildMentionCatalog({ participants: [person] }).users);
    }
  }
  for (const [, animated, name, id] of wire.matchAll(/<(a?):([A-Za-z0-9_]{2,32}):(\d+)>/g)) {
    own.emojis.push({ id: id!, name: name!, animated: animated === 'a' });
  }
  return own;
}

/** Both, the first one's entries winning where two share a name. */
export function mergeCatalogs(first: MentionCatalog, then: MentionCatalog): MentionCatalog {
  return {
    users: [...first.users, ...then.users],
    roles: [...first.roles, ...then.roles],
    channels: [...first.channels, ...then.channels],
    emojis: [...first.emojis, ...then.emojis],
  };
}

function readableToken(tok: DraftToken, catalog: MentionCatalog): string | null {
  if (tok.kind === 'bold' || tok.kind === 'italic') return draftFromWire(tok.text, catalog);
  if (tok.source !== 'literal' || !tok.id) return null;
  const named = <T extends { id: string }>(list: T[]) => list.find((x) => x.id === tok.id);
  switch (tok.kind) {
    case 'user': {
      const user = named(catalog.users);
      return user ? draftNameFor(`<@${user.id}>`, personNames(user), catalog) : null;
    }
    case 'role': {
      const role = named(catalog.roles);
      return role ? `@${role.name}` : null;
    }
    case 'channel': {
      const room = named(catalog.channels);
      return room ? `#${room.name}` : null;
    }
    case 'emoji': {
      const emoji = named(catalog.emojis);
      return emoji ? `:${emoji.name}:` : null;
    }
    default:
      return null;
  }
}

/**
 * The other way: a stored message as the draft someone would have typed, for editing it.
 *
 * serializeDraft must turn the result back into the same message, so anything whose readable
 * form would become something else - an unknown id, a second person of the same name, a mention
 * glued to the next word - stays in wire syntax.
 */
export function draftFromWire(wire: string, catalog: MentionCatalog = EMPTY_CATALOG): string {
  if (!wire.includes('<')) return wire;
  const tokens = tokenizeDraft(wire, catalog);
  const readable = tokens.map((tok) => readableToken(tok, catalog));
  // <@!id> is an old way to write <@id>.
  const saved = (text: string) => serializeDraft(text, catalog).replace(/<@!(\d+)>/g, '<@$1>');
  const target = saved(wire);
  const survives = (parts: string[]) => saved(parts.join('')) === target;

  const all = tokens.map((tok, i) => readable[i] ?? tok.text);
  if (survives(all)) return all.join('');
  // Something in there does not survive: find out which, one at a time.
  const parts = tokens.map((tok) => tok.text);
  for (let i = 0; i < parts.length; i++) {
    if (readable[i] == null || readable[i] === parts[i]) continue;
    const before = parts[i]!;
    parts[i] = readable[i]!;
    if (!survives(parts)) parts[i] = before;
  }
  return parts.join('');
}
