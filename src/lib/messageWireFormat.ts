/**
 * Turning a message off the wire into something renderable.
 *
 * A message can arrive in several shapes — plaintext, a Megolm/Olm ciphertext, a legacy
 * ciphertext from a retired engine, attachment-only — and history load, realtime create and
 * realtime update all have to agree on how to read each one. That dispatch lives here rather
 * than in the store so the store is about state, and so the placeholder rules (waiting for a
 * key vs. sent before you joined vs. genuinely broken) are stated in one place.
 */

import type { SpaceMember } from '../api/spaces';
import type { Attachment, Embed, MessageComponent, MessageReference, MessageSnapshot } from '../api/messages';
import type { Room, RoomParticipant } from '../api/rooms';
import { decryptMessage, isLegacyCiphertext } from '../lib/e2ee';
import { PLAINTEXT_PREFIX } from '../lib/e2ee/constants';
import { spaceMemberUserIds } from '../lib/e2ee/spaceMembers';
import { isEncryptedAttachmentMeta, viewFromEncryptedMeta, type AttachmentView } from '../lib/attachments/types';
import { forwardFromContent, forwardFromServer, type ForwardView } from './forwardMessages';
import { rooms } from '../stores/rooms';
import { auth } from '../stores/auth';
import { spaces } from '../stores/spaces';
import { spaceMembers } from '../stores/spaceMembers';

/** A 1:1 PM whose other side can hold no keys - the official account or a bot - and which
 * is therefore plaintext (see roomE2EEOff). Ignores the current user's own entry. */
export function pmWithKeylessAccount(room: Pick<Room, 'type' | 'participants'>): boolean {
  if (room.type !== 1) return false;
  const me = auth.user?.id;
  return (room.participants ?? []).some((p) => p.id !== me && (p.system === true || p.bot === true));
}

/** Mirrors equinox's messages.Service.roomE2EEOff: group PMs default to E2EE on (must be
 * explicitly disabled), space channels default to E2EE off (must be explicitly enabled).
 * Keep this truth table in sync with the backend or a send/edit will populate the column
 * the server doesn't expect for that room and get rejected as invalid input. */
export function roomE2EEOff(room: Room, isGroupRoom: boolean, isSpaceTextRoom: boolean): boolean {
  if (isGroupRoom) return room.e2ee_enabled === false;
  if (isSpaceTextRoom) return room.e2ee_enabled !== true;
  // A 1:1 PM is encrypted for life, except with an account that has no keys to read it: the
  // instance's official account, or a bot (bots are never given text-room keys). The server
  // marks those e2ee_enabled=false - and so could a compromised server mark any PM, so the
  // flag alone is not believed: a PM goes out in the clear only when the other side is
  // also the official account or a bot, which the PM shows (BOT tag, "not encrypted"
  // badge and intro). Any other PM flagged plain is still encrypted here, and a server that
  // then refuses the ciphertext produces a failed send rather than a silent downgrade.
  if (room.e2ee_enabled !== false) return false;
  return pmWithKeylessAccount(room);
}

/** Every user whose devices should receive this room's Megolm session key. Always
 * includes the current user, so their own other devices - and this device's later
 * re-reads of its own sent messages - can decrypt too. Space channels have no
 * `room.participants` (the backend fans those out to space membership instead), so their
 * member list is fetched separately. */
export async function resolveMemberUserIds(
  currentUserId: string,
  room: Room,
  participants: RoomParticipant[],
  isSpaceTextRoom: boolean
): Promise<string[]> {
  const ids = new Set<string>();
  if (isSpaceTextRoom && room.space_id) {
    for (const uid of await spaceMemberUserIds(room.space_id)) ids.add(uid);
  } else {
    for (const p of participants) ids.add(p.id);
  }
  ids.add(currentUserId);
  return [...ids];
}

/** Space id for a room, from whichever store has it. */
function spaceIdForRoom(roomId: string): string | undefined {
  const fromRooms = rooms.rooms.find((r) => r.id === roomId)?.space_id;
  if (fromRooms) return fromRooms;
  for (const [sid, list] of Object.entries(spaces.spaceRoomsBySpaceId)) {
    if (list.some((r) => r.id === roomId)) return sid;
  }
  return undefined;
}

/**
 * Megolm only lets a member read from the point the session was shared with them, so
 * anything sent to an E2EE space room before the current user joined the space can never
 * be decrypted on purpose - that's the point, not a delay. Distinguish it from the "key
 * still in flight" case so the placeholder doesn't promise something that won't happen.
 */
function sentBeforeSpaceJoin(roomId: string, createdAt: string, currentUserId: string): boolean {
  const spaceId = spaceIdForRoom(roomId);
  if (!spaceId) return false;
  const me = (spaceMembers.bySpaceId[spaceId] ?? []).find((m) => m.id === currentUserId) as SpaceMember | undefined;
  if (!me?.joined_at) return false;
  const joined = new Date(me.joined_at).getTime();
  const created = new Date(createdAt).getTime();
  return Number.isFinite(joined) && Number.isFinite(created) && created < joined;
}

export interface EncryptedMessageLike {
  id: string;
  room_id: string;
  sender_id: string;
  ciphertext: string;
  created_at: string;
  plaintext?: string;
  attachments?: Attachment[];
  embeds?: Embed[];
  components?: MessageComponent[];
  message_snapshots?: MessageSnapshot[];
  message_reference?: MessageReference;
}

/** Display form of a server-recorded (plaintext-room) attachment. */
export function viewFromServerAttachment(a: Attachment): AttachmentView {
  return {
    id: a.id,
    url: a.url,
    filename: a.filename || 'file',
    contentType: a.content_type || 'application/octet-stream',
    size: a.size,
    width: a.width,
    height: a.height,
  };
}

/** Attachments carried inside a decrypted E2EE body (with their keys). */
function attachmentsFromContent(content: Record<string, unknown> | undefined): AttachmentView[] {
  const raw = content?.attachments;
  if (!Array.isArray(raw)) return [];
  return raw.filter(isEncryptedAttachmentMeta).map(viewFromEncryptedMeta);
}

/** The fields a wire message resolves to; the store spreads these onto its own record. */
export interface ResolvedFields {
  plaintext?: string;
  decryptError?: boolean;
  /** Waiting for the room key (see DecryptedMessage.decryptPending). */
  decryptPending?: boolean;
  /** With decryptPending: sent before the reader joined the space, so the key never comes. */
  sentBeforeJoin?: boolean;
  notEncrypted?: boolean;
  legacyUndecryptable?: boolean;
  attachments: AttachmentView[];
  /** A bot's embeds - always an array, so an edit that dropped them clears the stored ones
   * when the result is spread over the message. Only a plaintext message has any: the server
   * never stores embeds for an encrypted room, and a message that arrived encrypted never
   * shows server-supplied ones, whatever the wire says. */
  embeds: Embed[];
  /** A bot's buttons and menus, under the same rule as its embeds. */
  components: MessageComponent[];
  /** A forward's copy (lib/forwardMessages): the server's snapshot in a plaintext room, the
   * decrypted body's in an encrypted one. Always present as a key, so a spread clears it. */
  forward: ForwardView | undefined;
}

/**
 * Every state flag, off. Each result spells all of them out, so spreading a fresh result over
 * a stored message also clears the state it has left - a key that arrived, an edit replacing a
 * body that couldn't be read. Left out, a key would keep its old value through the spread and
 * a message that had just been decrypted still said it was waiting for its key.
 */
const NO_STATE = {
  decryptError: false,
  decryptPending: false,
  sentBeforeJoin: false,
  notEncrypted: false,
  legacyUndecryptable: false,
} as const;

/** The server's embeds, for a message read in the clear. */
function serverEmbeds(m: EncryptedMessageLike): Embed[] {
  return Array.isArray(m.embeds) ? m.embeds.filter((e): e is Embed => !!e && typeof e === 'object') : [];
}

/** The server's buttons and menus, for a message read in the clear. */
function serverComponents(m: EncryptedMessageLike): MessageComponent[] {
  return Array.isArray(m.components) ? m.components.filter((c): c is MessageComponent => !!c && typeof c === 'object') : [];
}

/** Resolve a message's displayable plaintext (and attachments), dispatching on its wire
 * format. Shared by history load, realtime create, and realtime update so all three paths
 * stay in sync. A message that can't be read yet - or ever - gets an empty plaintext and a
 * flag saying why; the reader's language is the renderer's business (getMessageBodyText). */
export async function resolvePlaintext(currentUserId: string, m: EncryptedMessageLike): Promise<ResolvedFields> {
  // Server-readable attachments (plaintext rooms). Encrypted ones are skipped here: their
  // real metadata and key only exist inside the ciphertext.
  const serverAttachments = (m.attachments ?? []).filter((a) => !a.encrypted).map(viewFromServerAttachment);
  if (m.plaintext != null && m.plaintext !== '') {
    return { ...NO_STATE, plaintext: m.plaintext, notEncrypted: true, attachments: serverAttachments, embeds: serverEmbeds(m), components: serverComponents(m), forward: forwardFromServer(m) };
  }
  const ctext = m.ciphertext ?? '';
  if (!ctext) {
    // Attachment- or embed-only message in a plaintext room (no text, so no plaintext column
    // either).
    return { ...NO_STATE, plaintext: '', notEncrypted: true, attachments: serverAttachments, embeds: serverEmbeds(m), components: serverComponents(m), forward: forwardFromServer(m) };
  }
  if (isLegacyCiphertext(ctext)) {
    return { ...NO_STATE, plaintext: '', legacyUndecryptable: true, attachments: [], embeds: [], components: [], forward: undefined };
  }
  const notEncrypted = ctext.startsWith(PLAINTEXT_PREFIX);
  try {
    const result = await decryptMessage(currentUserId, m.room_id, ctext, {
      senderId: m.sender_id,
      eventId: m.id,
      createdAt: m.created_at,
    });
    if (result.pending) {
      return {
        ...NO_STATE,
        plaintext: '',
        decryptPending: true,
        sentBeforeJoin: sentBeforeSpaceJoin(m.room_id, m.created_at, currentUserId),
        attachments: [],
        embeds: [],
        components: [],
        forward: undefined,
      };
    }
    return {
      ...NO_STATE,
      plaintext: result.plaintext,
      notEncrypted,
      attachments: notEncrypted ? serverAttachments : attachmentsFromContent(result.content),
      embeds: notEncrypted ? serverEmbeds(m) : [],
      components: notEncrypted ? serverComponents(m) : [],
      forward: notEncrypted ? forwardFromServer(m) : forwardFromContent(result.content),
    };
  } catch (e) {
    console.error('[E2EE] Decrypt failed for message', m.id, 'from', m.sender_id, e);
    return { ...NO_STATE, plaintext: '', decryptError: true, attachments: [], embeds: [], components: [], forward: undefined };
  }
}

/** A realtime MESSAGE_CREATE/UPDATE echo resolves its own plaintext independently of
 * whatever's already in the store, and can race a message we already decrypted (our own
 * optimistic send, or an earlier load) - if that race loses (e.g. the room key hadn't
 * finished propagating to *this* decrypt attempt yet), don't let a "waiting for keys"
 * placeholder clobber a plaintext we already resolved correctly. Only take the fresh
 * result when it's at least as good as what's already shown. */
export function preferResolved(existing: Readonly<Partial<ResolvedFields>>, incoming: ResolvedFields): ResolvedFields {
  const incomingWorse = (incoming.decryptPending || incoming.decryptError) && !existing.decryptPending && !existing.decryptError && !existing.legacyUndecryptable;
  return incomingWorse
    ? {
        plaintext: existing.plaintext,
        decryptError: existing.decryptError,
        decryptPending: existing.decryptPending,
        sentBeforeJoin: existing.sentBeforeJoin,
        notEncrypted: existing.notEncrypted,
        legacyUndecryptable: existing.legacyUndecryptable,
        attachments: existing.attachments ?? [],
        embeds: existing.embeds ?? [],
        components: existing.components ?? [],
        forward: existing.forward,
      }
    : incoming;
}
