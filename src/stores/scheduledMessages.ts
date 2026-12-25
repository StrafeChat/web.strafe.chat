/**
 * Messages written to be sent later (api/scheduledMessages.ts), the same on every client signed
 * in to the account.
 *
 * In a plaintext room the server has the text and sends it. In an end-to-end encrypted one it
 * must never see it, so what it keeps is encrypted to this account's own devices - like a
 * message in a room nobody else is in - and names no more than the room and the time. When it
 * is due the server tells the devices that are online, and any that comes online later finds it
 * due in the list: the first one opens it, encrypts it for whoever is in the room by then and
 * hands it in. The server takes it from one device only.
 */
import { createEffect, createMemo, createRoot, createSignal, on } from 'solid-js';
import { createStore, produce, reconcile } from 'solid-js/store';
import { ApiError, isApiError } from '../api/ApiError';
import {
  cancelScheduledMessage,
  createScheduledMessage,
  editScheduledMessage,
  listScheduledMessages,
  sendScheduledMessage,
  type ScheduledMessage,
} from '../api/scheduledMessages';
import { t } from '../i18n';
import type { PendingAttachment } from '../lib/attachments/draft';
import { isEncryptedAttachmentMeta, type EncryptedAttachmentMeta } from '../lib/attachments/types';
import { decryptMessage, encryptMessage, ensureDevice } from '../lib/e2ee';
import { getCurrentDeviceId } from '../lib/e2ee/machine';
import { translateCaughtApiError } from '../lib/formatApiError';
import { requestNavigate } from '../lib/notifications';
import { onStargateEvent } from '../services/stargate/client';
import { auth } from './auth';
import { confirmDialog } from './confirmDialog';
import { sealMessage, sendTarget, uploadFiles } from './messages';
import { notificationPrefs, playNotificationSound, showDesktopNotification } from './notificationPrefs';

interface State {
  byId: Record<string, ScheduledMessage>;
  loaded: boolean;
  failed: boolean;
  /** Why this device could not send one that is due; another may still. */
  stuck: Record<string, string>;
  /** Messages being uploaded and handed to the server, by room. */
  saving: Record<string, number>;
}

const empty = (): State => ({ byId: {}, loaded: false, failed: false, stuck: {}, saving: {} });
const [scheduled, setScheduled] = createStore<State>(empty());

export { scheduled as scheduledMessages };

/** What needs a decision first, then soonest first. */
export const scheduledList = createRoot(() =>
  createMemo(() =>
    Object.values(scheduled.byId).sort(
      (a, b) => Number(b.status === 'failed') - Number(a.status === 'failed') || Date.parse(a.send_at) - Date.parse(b.send_at) || a.id.localeCompare(b.id)
    )
  )
);

/** Messages that were not sent and will not be by themselves. */
export const failedScheduledCount = createRoot(() => createMemo(() => Object.values(scheduled.byId).filter((it) => it.status === 'failed').length));

// They hold what the person wrote: gone with the account that is signed in.
createRoot(() =>
  createEffect(
    on(
      () => auth.user?.id,
      (id, was) => {
        if (was && id !== was) setScheduled(reconcile(empty()));
      }
    )
  )
);

const put = (it: ScheduledMessage) => setScheduled('byId', it.id, reconcile(it));
const drop = (id: string) =>
  setScheduled(
    produce((s) => {
      delete s.byId[id];
      delete s.stuck[id];
    })
  );

/** Read the list from the server. Once per connection: events were missed while it was down. */
export async function loadScheduledMessages(): Promise<void> {
  try {
    const items = await listScheduledMessages();
    setScheduled('byId', reconcile(Object.fromEntries(items.map((it) => [it.id, it]))));
    setScheduled({ loaded: true, failed: false });
    for (const it of items) if (it.status === 'due') void sendDue(it.id);
  } catch (err) {
    console.error('Loading scheduled messages failed:', err);
    if (!scheduled.loaded) setScheduled('failed', true);
  }
}

// ---- What the server keeps of a message for an encrypted room ----

/** The crypto engine's name for a room only this account is in. Its key goes to the account's
 * own devices, and to its key backup, like any other room's. */
const ownRoom = (userId: string) => `scheduled-${userId}`;

async function sealForSelf(userId: string, roomId: string, text: string, files: EncryptedAttachmentMeta[]): Promise<string> {
  await ensureDevice(userId);
  // The room goes inside, so nobody can have it sent anywhere else (openOwn).
  return encryptMessage(userId, ownRoom(userId), [userId], text, { room_id: roomId, attachments: files });
}

export interface ScheduledContent {
  text: string;
  files: EncryptedAttachmentMeta[];
}

/** The message as written. Null when this device has no key to it (a new device without the
 * account's backup). */
export async function openScheduled(it: ScheduledMessage): Promise<ScheduledContent | null> {
  if (!it.encrypted) return { text: it.content, files: [] };
  const userId = auth.user?.id;
  if (!userId) return null;
  await ensureDevice(userId);
  const own = await decryptMessage(userId, ownRoom(userId), it.content, { senderId: userId, eventId: it.id, createdAt: it.created_at });
  if (own.pending) return null;
  if (own.content?.room_id !== it.room_id) throw new Error('scheduled message was written for another room');
  const files = Array.isArray(own.content.attachments) ? own.content.attachments.filter(isEncryptedAttachmentMeta) : [];
  return { text: own.plaintext, files };
}

// ---- Doing things with them ----

/** Schedule what the composer holds; the arguments after `at` are sendMessage's. */
export async function scheduleMessage(
  at: Date,
  roomId: string,
  text: string,
  replyToId?: string,
  files: PendingAttachment[] = [],
  replyMention = false
): Promise<void> {
  const userId = auth.user?.id;
  if (!userId) return;
  const { e2eeOff } = sendTarget(roomId, userId);
  const count = (by: number) => setScheduled('saving', roomId, (n) => (n ?? 0) + by);
  count(1);
  try {
    const uploaded = await uploadFiles(roomId, files, e2eeOff);
    put(
      await createScheduledMessage({
        room_id: roomId,
        send_at: at.toISOString(),
        ...(e2eeOff ? { plaintext: text } : { ciphertext: await sealForSelf(userId, roomId, text, uploaded.metas) }),
        ...(replyToId ? { reply_to_id: replyToId, reply_mention: replyMention } : {}),
        ...(uploaded.ids.length > 0 ? { attachments: uploaded.ids } : {}),
      })
    );
    for (const f of files) if (f.previewUrl) URL.revokeObjectURL(f.previewUrl);
  } finally {
    count(-1);
  }
}

/** Change the text (as openScheduled gave it, edited), the time or both. */
export async function changeScheduled(it: ScheduledMessage, change: { text?: string; at?: Date }): Promise<void> {
  let content = change.text;
  if (content !== undefined && it.encrypted) {
    const own = await openScheduled(it);
    if (!own) throw new Error(t('scheduled.noKey'));
    content = await sealForSelf(auth.user!.id, it.room_id, content, own.files);
  }
  put(await editScheduledMessage(it.id, { ...(content !== undefined ? { content } : {}), ...(change.at ? { send_at: change.at.toISOString() } : {}) }));
}

/** Hand one over to be sent now. The server says how that went on every session (the events). */
async function deliver(it: ScheduledMessage): Promise<void> {
  if (!it.encrypted) return sendScheduledMessage(it.id);
  const own = await openScheduled(it);
  if (!own) throw new Error(t('scheduled.noKey'));
  const userId = auth.user!.id;
  const target = sendTarget(it.room_id, userId);
  // Encrypted whatever the room says now: if its encryption was turned off, the server refuses.
  const sealed = await sealMessage(userId, target, own.text, own.files);
  await sendScheduledMessage(it.id, { ...sealed, sender_device_id: getCurrentDeviceId() ?? '0' });
}

/** Say why it did not work: these run from buttons and menus. */
async function attempt(action: () => Promise<unknown>): Promise<void> {
  try {
    await action();
  } catch (err) {
    void confirmDialog({
      title: t('saved.failedTitle'),
      body: scheduledErrorText(err),
      acknowledgeOnly: true,
      confirmLabel: t('common.close'),
      icon: 'fa-solid fa-clock',
    });
  }
}

export const sendScheduledNow = (it: ScheduledMessage) => attempt(() => deliver(it));

export const rescheduleMessage = (it: ScheduledMessage, at: Date) => attempt(() => changeScheduled(it, { at }));

export const cancelScheduled = (it: ScheduledMessage) =>
  attempt(async () => {
    await cancelScheduledMessage(it.id);
    drop(it.id);
  });

const RETRY_MS = 60_000;
const sending = new Set<string>();

/** Send one that is due from this device, if it can. */
async function sendDue(id: string): Promise<void> {
  const it = scheduled.byId[id];
  if (it?.status !== 'due' || sending.has(id)) return;
  sending.add(id);
  try {
    await deliver(it);
  } catch (err) {
    // A refusal is the server's last word and it tells every session; 409 and 404 mean another
    // device was first. Anything else (offline, no key here yet) may pass.
    if (!isApiError(err) || err.status >= 500) {
      if (scheduled.byId[id]) setScheduled('stuck', id, scheduledErrorText(err));
      setTimeout(() => void sendDue(id), RETRY_MS);
    }
  } finally {
    sending.delete(id);
  }
}

/** An error from this module or the server in the reader's language. */
export function scheduledErrorText(err: unknown): string {
  if (isApiError(err)) {
    if (err.code === 'schedule_missed') return t('scheduled.missed');
    if (err.code === 'interrupted') return t('scheduled.interrupted');
    if (err.status === 404 || err.message === 'not a participant') return t('scheduled.roomGone');
  }
  return translateCaughtApiError(err, t).join(' ') || t('saved.failedBody');
}

/** Why one was not sent. */
export function scheduledFailure(it: ScheduledMessage): string {
  const e = it.error;
  return e ? scheduledErrorText(new ApiError(e.error, e.status, undefined, e.code, e)) : '';
}

/** The person expects it to have gone out, so nothing holds this back. */
function notifyFailure(it: ScheduledMessage): void {
  if (notificationPrefs.sounds) playNotificationSound(notificationPrefs.volume);
  if (!notificationPrefs.desktop) return;
  showDesktopNotification({
    title: t('scheduled.notSentTitle'),
    body: scheduledFailure(it),
    tag: `scheduled:${it.id}`,
    onClick: () => requestNavigate('/scheduled'),
  });
}

/** The dialog mounted in AppShell: picking a time for what the composer holds, or editing one. */
export type ScheduleRequest = { kind: 'pick'; encrypted: boolean; onPick: (at: Date) => void } | { kind: 'edit'; item: ScheduledMessage; text: string };
export const [scheduleRequest, setScheduleRequest] = createSignal<ScheduleRequest | null>(null);

export const editScheduled = (it: ScheduledMessage) =>
  attempt(async () => {
    const own = await openScheduled(it);
    if (!own) throw new Error(t('scheduled.noKey'));
    setScheduleRequest({ kind: 'edit', item: it, text: own.text });
  });

export function initScheduledMessagesHandler(): () => void {
  return onStargateEvent((evt) => {
    if (evt.t !== 'SCHEDULED_MESSAGE_UPDATE' && evt.t !== 'SCHEDULED_MESSAGE_REMOVE' && evt.t !== 'SCHEDULED_MESSAGE_DUE') return;
    const it = ((evt.d as { d?: unknown } | undefined)?.d ?? evt.d) as ScheduledMessage | undefined;
    if (!it?.id) return;
    if (evt.t === 'SCHEDULED_MESSAGE_REMOVE') return drop(it.id);
    const failedBefore = scheduled.byId[it.id]?.status === 'failed';
    put(it);
    if (it.status === 'failed' && !failedBefore) notifyFailure(it);
    if (evt.t === 'SCHEDULED_MESSAGE_DUE') void sendDue(it.id);
  });
}
