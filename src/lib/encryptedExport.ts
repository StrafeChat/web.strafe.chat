import { isApiError } from '../api/ApiError';
import { EXPORT_ROOMS_PER_PAGE, listExportRooms, listSealedMessages, type ExportPlace, type SealedMessage, type SealedPage } from '../api/dataExport';
import { auth } from '../stores/auth';
import { t } from '../i18n';
import { decryptAttachment } from './attachments/crypto';
import type { AttachmentView } from './attachments/types';
import { ensureDevice } from './e2ee';
import { resolvePlaintext } from './messageWireFormat';
import { safeEntryName, ZipWriter } from './zipWriter';

/**
 * The half of a data export the server cannot make: the person's own end-to-end encrypted
 * messages, decrypted here with this device's keys and saved from here. The server only hands
 * out ciphertexts it already has; no text, file or key is sent anywhere. What comes out is a
 * plain file on the person's disk, which the dialog and the read-me in it both say.
 */

export interface EncryptedExportResult {
  zip: Blob;
  fileName: string;
  /** Messages in the file with their text. */
  messages: number;
  /** Messages this device has no key for. They are listed, without their text. */
  unreadable: number;
  /** Files that could not be fetched or decrypted, or no longer fit. */
  filesMissing: number;
}

interface FileRow {
  id: string;
  name: string;
  content_type: string;
  size: number;
  /** Where it is in the archive. */
  path?: string;
}

interface Row {
  id: string;
  sent_at: string;
  updated_at?: string;
  text?: string;
  reply_to_id?: string;
  forwarded_from?: { room_id?: string; message_id?: string };
  files?: FileRow[];
  unreadable?: true;
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** A page, waiting out the rate limit: a long history takes more requests than a minute allows. */
async function page(ids: string[], before: string, signal: AbortSignal): Promise<SealedPage> {
  for (let tries = 0; ; tries++) {
    try {
      return await listSealedMessages(ids, before, signal);
    } catch (err) {
      if (!isApiError(err) || err.status !== 429 || tries >= 20) throw err;
      await pause(5000);
      signal.throwIfAborted();
    }
  }
}

export async function exportEncryptedMessages(opts: {
  files: boolean;
  signal: AbortSignal;
  onProgress: (messages: number) => void;
}): Promise<EncryptedExportResult> {
  const me = auth.user;
  if (!me) throw new Error('signed out');
  await ensureDevice(me.id);
  const now = new Date();
  const zip = new ZipWriter();
  const { rooms } = await listExportRooms(opts.signal);
  const byRoom = new Map<string, Row[]>();
  const stored = new Set<string>();
  let messages = 0;
  let unreadable = 0;
  let filesMissing = 0;

  const saveFile = async (att: AttachmentView): Promise<FileRow> => {
    const row: FileRow = { id: att.id, name: att.filename, content_type: att.contentType, size: att.size };
    if (!opts.files) return row;
    const path = `files/${safeEntryName(`${att.id}-${att.filename}`)}`;
    if (stored.has(path)) return { ...row, path };
    try {
      if (!att.encryption || !zip.fits(att.size)) throw new Error('left out');
      const res = await fetch(att.url, { signal: opts.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      await zip.add(path, await decryptAttachment(await res.arrayBuffer(), att.encryption, att.contentType), now);
      stored.add(path);
      return { ...row, path };
    } catch (err) {
      opts.signal.throwIfAborted();
      console.warn('[export] file left out', att.id, err);
      filesMissing++;
      return row;
    }
  };

  const open = async (m: SealedMessage): Promise<Row> => {
    const row: Row = { id: m.id, sent_at: m.created_at };
    if (Date.parse(m.updated_at) > Date.parse(m.created_at)) row.updated_at = m.updated_at;
    if (m.reply_to_id) row.reply_to_id = m.reply_to_id;
    const got = await resolvePlaintext(me.id, m);
    if (got.decryptPending || got.decryptError || got.legacyUndecryptable) {
      unreadable++;
      return { ...row, unreadable: true };
    }
    row.text = got.plaintext;
    if (got.forward?.source) row.forwarded_from = { room_id: got.forward.source.roomId, message_id: got.forward.source.messageId };
    // One at a time: each is held in memory whole while it is decrypted.
    for (const att of got.attachments) (row.files ??= []).push(await saveFile(att));
    return row;
  };

  for (let at = 0; at < rooms.length; at += EXPORT_ROOMS_PER_PAGE) {
    let ids = rooms.slice(at, at + EXPORT_ROOMS_PER_PAGE).map((r) => r.id);
    let before = '0';
    while (ids.length > 0) {
      const { items, next } = await page(ids, before, opts.signal);
      for (const m of items) {
        opts.signal.throwIfAborted();
        const row = await open(m);
        const list = byRoom.get(m.room_id);
        if (list) list.push(row);
        else byRoom.set(m.room_id, [row]);
        opts.onProgress(++messages);
      }
      if (!next) break;
      ids = ids.slice(Math.max(0, ids.indexOf(next.room_id)));
      before = next.before;
    }
  }

  const out: { room: ExportPlace; messages: Row[] }[] = [];
  for (const room of rooms) {
    const list = byRoom.get(room.id);
    if (list) out.push({ room, messages: list });
  }
  await zip.add(
    'encrypted-messages.json',
    JSON.stringify({ format: 'strafechat.encrypted-messages', version: 1, account_id: me.id, username: me.username, created_at: now.toISOString(), unreadable, rooms: out }, null, 2),
    now
  );
  await zip.add('read-me.txt', `${t('settings.security.export.local.readMe', { username: me.username, date: now.toISOString().slice(0, 10) })}\n`, now);
  opts.signal.throwIfAborted();
  return {
    zip: zip.finish(),
    fileName: `strafechat-encrypted-${safeEntryName(me.username)}-${now.toISOString().slice(0, 10)}.zip`,
    messages: messages - unreadable,
    unreadable,
    filesMissing,
  };
}
