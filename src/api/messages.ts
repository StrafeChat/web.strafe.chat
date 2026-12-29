import { api, getApiUrl, ApiError } from './client';
import type { RoomParticipant } from './rooms';
import type { AutomodWarning } from './automod';

/**
 * A file attached to a message. In E2EE rooms the server-side copy only has id/url/size
 * (`encrypted: true`); the name, type, dimensions and AES key come from the decrypted
 * message body instead - see stores/messages.ts resolveAttachments.
 */
export interface Attachment {
  id: string;
  filename?: string;
  content_type?: string;
  size: number;
  url: string;
  width?: number;
  height?: number;
  encrypted?: boolean;
}

/** An embed's picture (`image`) or its small top-right one (`thumbnail`). `url` is the source
 * the bot gave; `proxy_url` is where this instance serves it from (its own CDN, or its image
 * proxy) and is the only one a client loads. No `proxy_url` means the instance could not
 * proxy it, and loading `url` would show the viewer's IP address to that site. */
export interface EmbedImage {
  url: string;
  proxy_url?: string;
  width?: number;
  height?: number;
}

export interface EmbedAuthor {
  name: string;
  url?: string;
  icon_url?: string;
  proxy_icon_url?: string;
}

export interface EmbedFooter {
  text: string;
  icon_url?: string;
  proxy_icon_url?: string;
}

export interface EmbedField {
  name: string;
  value: string;
  inline?: boolean;
}

/**
 * A rich embed a bot attached to its message (Discord's embed object, `type: "rich"`). Only
 * bots send them, and only in plain rooms - an end-to-end encrypted room never carries one.
 * Every field is optional; the server refuses an embed with nothing to show.
 */
export interface Embed {
  type?: 'rich';
  title?: string;
  description?: string;
  url?: string;
  /** RFC 3339; shown in the footer in the reader's own time zone. */
  timestamp?: string;
  /** 0xRRGGBB, the colour of the card's edge. */
  color?: number;
  footer?: EmbedFooter;
  image?: EmbedImage;
  thumbnail?: EmbedImage;
  author?: EmbedAuthor;
  fields?: EmbedField[];
}

/**
 * One emoji's aggregated state on a message. `emoji` is either a raw unicode emoji or
 * "custom:<id>" for a space's custom emoji - same key the add/remove endpoints take.
 */
export interface MessageReaction {
  emoji: string;
  count: number;
  /** Whether the requesting user is one of the reactors. */
  me: boolean;
}

/** A reactor's profile, as returned by GET .../reactions/:emoji. */
export interface Reactor {
  id: string;
  username: string;
  display_name: string;
  avatar?: string;
  /** The reactor's account was deleted: every name is empty; shown as "Deleted User". */
  deleted?: boolean;
  /** A bridged person who reacted through a bridge (`id` is their puppet id, never a member):
   * labelled with their platform, never looked up in the member list. */
  puppet?: { bridge_id?: string; puppet_id?: string; platform?: string; platform_name?: string | null };
  /** Same, as some payloads name it. */
  bridge?: { id?: string; platform?: string; platform_name?: string | null };
}

export interface Message {
  room_id: string;
  id: string;
  sender_id: string;
  sender_device_id: string;
  ciphertext: string;
  /** Set when room has E2EE disabled (server-stored plaintext). */
  plaintext?: string;
  reply_to_id?: string;
  /** Only on the answer to your own send or edit: automod let it through with a warning. */
  automod_warning?: AutomodWarning;
  /** Direct user mentions. Non-E2EE rooms: server-parsed and authoritative. E2EE rooms: as
   * declared by the client that sent or last edited it. */
  mentions?: string[];
  mention_everyone?: boolean;
  /** The `mention_everyone` is an @here: it notified those online when it was sent. */
  mention_here?: boolean;
  mention_roles?: string[];
  /** Full author user object, embedded Discord-style so a sender the client never cached
   * (left the space, a bot, an uncached member in a large space) still resolves to a name
   * and avatar instead of "Unknown". Supplements `sender_id`, which stays. */
  author?: RoomParticipant;
  /** Full user objects for the ids in `mentions`, so an @mention of an uncached user renders. */
  mention_users?: RoomParticipant[];
  /** The message this one replies to, embedded (Discord's `referenced_message`) so the reply
   * preview renders even when the original isn't in the loaded history. */
  referenced_message?: Message;
  system_type?: string;
  system_payload?: string;
  attachments?: Attachment[];
  /** A bot's rich embeds (plain rooms only; always an array, empty when there are none). */
  embeds?: Embed[];
  /** What a bot lets people press on it: rows of buttons or menus. Always an array too. */
  components?: MessageComponent[];
  /** On a bot's answer only its reader sees: names it when something on it is pressed. */
  component_token?: string;
  /** Only present when non-empty - omitted (not populated on MESSAGE_CREATE/UPDATE events,
   * which can't yet/don't change reactions) rather than sent as an empty array. */
  reactions?: MessageReaction[];
  /** Pinned in its room, for everyone (see listPins). Present only while pinned. */
  pinned?: boolean;
  pinned_at?: string;
  pinned_by?: string;
  /** The thread started from this message (its own id), when there is one. */
  thread_id?: string;
  /** Set when a webhook (or a bridge) posted it. Then `sender_id` is the webhook id (or, for a
   * bot-driven bridge, the bot's), never a person: render from `masquerade`, and keep `author`
   * (a compatibility copy with `bot: true`) out of every user cache. See lib/webhookMessages. */
  webhook_id?: string;
  /** The command this bot's message answers, and who used it (`type` as in api/commands). */
  interaction?: { id: string; type: number; name: string; user_id: string; user?: RoomParticipant };
  /** Who the message shows as, snapshotted when it was posted (renaming the webhook later
   * does not rewrite history). */
  masquerade?: MessageMasquerade;
  /** Discord's message flags: MESSAGE_FLAGS.PUBLISHED (an announcement room's message that was
   * published), IS_CROSSPOST (a published copy, posted here by a follow), HAS_SNAPSHOT (a
   * forward). */
  flags?: number;
  /** A published copy's original (type 0), or a forward's source (type 1). */
  message_reference?: MessageReference;
  /** A forward's copy of its source (one, never more): no author, by design. */
  message_snapshots?: MessageSnapshot[];
  created_at: string;
  updated_at: string;
  deleted_at?: string;
}

/** Message flags Strafe uses (Discord's numbering). */
export const MESSAGE_FLAGS = {
  PUBLISHED: 1 << 0,
  IS_CROSSPOST: 1 << 1,
  /** A webhook posted it without notifying anyone. */
  SILENT: 1 << 12,
  HAS_SNAPSHOT: 1 << 14,
  /** From a bot this instance blocks: the message keeps its place in the history, without its content. */
  WITHHELD: 1 << 20,
} as const;

export function hasMessageFlag(msg: { flags?: number } | null | undefined, flag: number): boolean {
  return ((msg?.flags ?? 0) & flag) !== 0;
}

/** A webhook's message that notifies nobody, whomever it mentions. */
export function isSilentMessage(msg: { flags?: number; webhook_id?: string } | null | undefined): boolean {
  return !!msg?.webhook_id && hasMessageFlag(msg, MESSAGE_FLAGS.SILENT);
}

/** What a published copy or a forward points at. `domain` is set when the ids are another
 * instance's (the original lives there and this one does not hold it). */
export interface MessageReference {
  type: number;
  space_id?: string;
  room_id?: string;
  message_id?: string;
  domain?: string;
}

export const COMPONENT_TYPE = {
  row: 1,
  button: 2,
  stringSelect: 3,
  textInput: 4,
  userSelect: 5,
  roleSelect: 6,
  mentionableSelect: 7,
  roomSelect: 8,
} as const;

export interface SelectOption {
  label: string;
  value: string;
  description?: string;
  emoji?: string;
  default?: boolean;
}

/** A row, or something in one; which fields it has depends on its type (COMPONENT_TYPE).
 * See /docs/commands/. */
export interface MessageComponent {
  type: number;
  /** A row's. */
  components?: MessageComponent[];
  custom_id?: string;
  disabled?: boolean;
  /** A button's: 1 primary, 2 secondary, 3 success, 4 danger, 5 link. A text input's: 1 for one
   * line, 2 for several. */
  style?: number;
  label?: string;
  /** As in a reaction: the emoji, or `custom:<id>`. */
  emoji?: string;
  url?: string;
  placeholder?: string;
  min_values?: number;
  max_values?: number;
  options?: SelectOption[];
  room_types?: number[];
  min_length?: number;
  max_length?: number;
  required?: boolean;
  value?: string;
}

/** A forward's snapshot of its source. */
export interface MessageSnapshot {
  message: {
    content: string;
    attachments?: Attachment[];
    embeds?: Embed[];
    timestamp: string;
    edited_timestamp?: string | null;
    flags?: number;
  };
}

/** A webhook message's (or a bridged message's) identity. The avatar is already an absolute
 * URL served by this instance (its media proxy for anything from elsewhere). */
export interface MessageMasquerade {
  kind: 'webhook' | 'bridge' | (string & {});
  name?: string;
  avatar?: string | null;
  /** 0xRRGGBB, bridges only, when the bridge allows colours. */
  colour?: number | null;
  /** Bridges (P2): which bridge and which bridged person. */
  bridge?: {
    id: string;
    name?: string;
    platform?: string;
    platform_name?: string | null;
    puppet_id?: string;
    external_bot?: boolean;
    profile_url?: string | null;
  };
  /** Bridges: the member of this space whose name the bridged person's matches, worked out by
   * the server when it was posted. The card says "Not the Strafe account @username". */
  lookalike?: { id: string; username: string } | null;
  /** The real sender: a bot's public user object, or `{ webhook: { id, name, avatar } }`. */
  via?: Record<string, unknown>;
}

export interface CreateMessageInput {
  /** Snowflake string - never a JS number, which would round it. */
  sender_device_id: string;
  ciphertext?: string;
  plaintext?: string;
  /** Snowflake as a string - as a JS number it exceeds 2^53 and gets rounded in transit. */
  reply_to_id?: string;
  /** Also mention the author of the message `reply_to_id` names (any room, encrypted or not). */
  reply_mention?: boolean;
  /** E2EE rooms only - the server can't read ciphertext, so the client declares who it's pinging. Ignored for non-E2EE rooms (server derives from plaintext instead). */
  mentions?: string[];
  mention_everyone?: boolean;
  /** The `mention_everyone` is an @here: it notified those online when it was sent. */
  mention_here?: boolean;
  mention_roles?: string[];
  /** Ids from uploadAttachment, by this user, into this room, not yet used. */
  attachments?: string[];
  /** A forward (type 1) of the message named: nothing else may be set. Plaintext rooms only -
   * into an encrypted room the forward travels inside the ciphertext. */
  message_reference?: { type: 1; room_id: string; message_id: string };
}

export interface UploadAttachmentOptions {
  /** Name to record (ignored for encrypted uploads, which are stored nameless). */
  filename?: string;
  width?: number;
  height?: number;
  /** The body is a client-encrypted blob - the server stores it as an opaque octet stream. */
  encrypted?: boolean;
  onProgress?: (fraction: number) => void;
  signal?: AbortSignal;
}

/**
 * Upload one file into a room ahead of sending the message that references it. Uses
 * XMLHttpRequest rather than fetch purely for upload progress events.
 */
export function uploadAttachment(roomId: string, file: Blob, opts: UploadAttachmentOptions = {}): Promise<Attachment> {
  return new Promise((resolve, reject) => {
    const form = new FormData();
    const name = opts.filename ?? (file instanceof File ? file.name : 'file');
    form.append('file', file, opts.encrypted ? 'blob' : name);
    if (opts.width && opts.height) {
      form.append('width', String(opts.width));
      form.append('height', String(opts.height));
    }
    if (opts.encrypted) form.append('encrypted', '1');

    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${getApiUrl()}/rooms/${roomId}/attachments`);
    const token = localStorage.getItem('session_token');
    if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) opts.onProgress?.(e.loaded / e.total);
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          resolve(JSON.parse(xhr.responseText) as Attachment);
        } catch {
          reject(new ApiError('Invalid upload response', xhr.status));
        }
        return;
      }
      let message = `HTTP ${xhr.status}`;
      try {
        message = (JSON.parse(xhr.responseText) as { error?: string }).error ?? message;
      } catch {
        // keep the status text
      }
      reject(new ApiError(message, xhr.status));
    };
    xhr.onerror = () => reject(new ApiError('Network error during upload', 0));
    xhr.onabort = () => reject(new DOMException('Upload cancelled', 'AbortError'));
    opts.signal?.addEventListener('abort', () => xhr.abort(), { once: true });
    xhr.send(form);
  });
}

export function listMessages(
  roomId: string,
  params?: { before?: string; after?: string; around?: string; limit?: number }
) {
  const search = new URLSearchParams();
  // Mutually exclusive cursors (Discord-style): before = older, after = newer (oldest-first),
  // around = a window centred on a message id (jump to an unloaded reply target / search hit).
  if (params?.around) search.set('around', params.around);
  else if (params?.after) search.set('after', params.after);
  else if (params?.before) search.set('before', params.before);
  if (params?.limit != null) search.set('limit', String(params.limit));
  const q = search.toString();
  return api<Message[]>(`/rooms/${roomId}/messages${q ? `?${q}` : ''}`);
}

/** What a message said before each edit, newest first: for its author and for people with Manage
 * Messages, in a space that keeps it (Space.edit_history). */
export function getEditHistory(roomId: string, msgId: string) {
  return api<{ items: { content: string; written_at: string }[]; kept_days: number }>(`/rooms/${roomId}/messages/${msgId}/edits`);
}

export function getMessage(roomId: string, msgId: string) {
  return api<Message>(`/rooms/${roomId}/messages/${msgId}`);
}

export interface SearchMessagesParams {
  q?: string;
  from?: string;
  mentions?: string;
  has?: 'link' | 'image' | 'video' | 'audio' | 'file';
  before?: string;
  limit?: number;
}

export interface SearchMessagesResult {
  /** False for E2EE rooms - the server never sees their content, so it didn't scan at all. */
  searchable: boolean;
  messages: Message[];
  /** Present when there may be more matches further back; pass as `before` to continue. */
  next_before_id?: string;
}

/** Server-side message search - plaintext (non-E2EE) rooms only. E2EE rooms return
 * `{ searchable: false }`; search their history locally instead (already-decrypted
 * messages in the store, loading more with loadOlderMessages as needed). */
export function searchMessages(roomId: string, params: SearchMessagesParams) {
  const search = new URLSearchParams();
  if (params.q) search.set('q', params.q);
  if (params.from) search.set('from', params.from);
  if (params.mentions) search.set('mentions', params.mentions);
  if (params.has) search.set('has', params.has);
  if (params.before) search.set('before', params.before);
  if (params.limit != null) search.set('limit', String(params.limit));
  return api<SearchMessagesResult>(`/rooms/${roomId}/messages/search?${search.toString()}`);
}

export interface SearchSpaceMessagesParams extends SearchMessagesParams {
  /** Discord's `in:` - restrict to one channel of the space. */
  in?: string;
}

export interface SearchSpaceMessagesResult {
  messages: Message[];
  next_before_id?: string;
  /** How many channels were actually scanned, and how many were skipped for being E2EE. */
  rooms_searched: number;
  encrypted_rooms: number;
}

/** Server-side search across every text channel of a space the caller can read. E2EE
 * channels are never scanned (the server holds only ciphertext) and are reported in
 * `encrypted_rooms` so the UI can say the results are incomplete. */
export function searchSpaceMessages(spaceId: string, params: SearchSpaceMessagesParams) {
  const search = new URLSearchParams();
  if (params.q) search.set('q', params.q);
  if (params.from) search.set('from', params.from);
  if (params.mentions) search.set('mentions', params.mentions);
  if (params.has) search.set('has', params.has);
  if (params.in) search.set('in', params.in);
  if (params.before) search.set('before', params.before);
  if (params.limit != null) search.set('limit', String(params.limit));
  return api<SearchSpaceMessagesResult>(`/spaces/${spaceId}/messages/search?${search.toString()}`);
}

export function createMessage(roomId: string, input: CreateMessageInput) {
  return api<Message>(`/rooms/${roomId}/messages`, {
    method: 'POST',
    json: input,
  });
}

/** Who an end-to-end encrypted message mentions, said by the client: the server cannot read it.
 * On an edit, leaving `mentions` out leaves the message's mentions as they are. */
export type DeclaredMentions = Pick<CreateMessageInput, 'mentions' | 'mention_roles' | 'mention_everyone' | 'mention_here'>;

export function editMessage(roomId: string, msgId: string, content: ({ ciphertext: string } & DeclaredMentions) | { plaintext: string }) {
  return api<Message>(`/rooms/${roomId}/messages/${msgId}`, {
    method: 'PATCH',
    json: content,
  });
}

export function deleteMessage(roomId: string, msgId: string) {
  return api<void>(`/rooms/${roomId}/messages/${msgId}`, { method: 'DELETE' });
}

/** Adds the caller's own reaction; idempotent if they already reacted with this emoji. */
export function addReaction(roomId: string, msgId: string, emoji: string) {
  return api<{ reactions: MessageReaction[] }>(
    `/rooms/${roomId}/messages/${msgId}/reactions/${encodeURIComponent(emoji)}`,
    { method: 'PUT' }
  );
}

/** Removes the caller's own reaction. There is no endpoint to remove someone else's. */
export function removeReaction(roomId: string, msgId: string, emoji: string) {
  return api<{ reactions: MessageReaction[] }>(
    `/rooms/${roomId}/messages/${msgId}/reactions/${encodeURIComponent(emoji)}`,
    { method: 'DELETE' }
  );
}

/** Who reacted with a specific emoji - the hover tooltip's "X, Y and Z reacted" list. */
export function listReactors(roomId: string, msgId: string, emoji: string) {
  return api<Reactor[]>(`/rooms/${roomId}/messages/${msgId}/reactions/${encodeURIComponent(emoji)}`);
}

/** One entry of a room's pin list: when and by whom, plus the message itself. */
export interface PinnedItem {
  pinned_at: string;
  pinned_by?: string;
  message: Message;
}

/** The room's pinned messages, newest pin first (Discord's GET .../messages/pins). */
export function listPins(roomId: string) {
  return api<{ items: PinnedItem[]; has_more: boolean }>(`/rooms/${roomId}/pins`);
}

/** Pin for everyone in the room: Manage Messages in a space channel, anyone in a PM or group. */
/** Publish an announcement room's message to every room following it. */
export function crosspostMessage(roomId: string, msgId: string) {
  return api<Message>(`/rooms/${roomId}/messages/${msgId}/crosspost`, { method: 'POST' });
}

/** Follow an announcement room into one of your rooms (Manage Webhooks there). */
export function followAnnouncementRoom(roomId: string, targetRoomId: string) {
  return api<{ room_id: string; webhook_id: string }>(`/rooms/${roomId}/followers`, {
    method: 'POST',
    json: { webhook_room_id: targetRoomId },
  });
}

export function pinMessageRequest(roomId: string, msgId: string) {
  return api<void>(`/rooms/${roomId}/messages/${msgId}/pin`, { method: 'PUT' });
}

export function unpinMessageRequest(roomId: string, msgId: string) {
  return api<void>(`/rooms/${roomId}/messages/${msgId}/pin`, { method: 'DELETE' });
}
