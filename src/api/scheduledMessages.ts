import { api } from './client';
import type { Attachment, CreateMessageInput } from './messages';

/** A message of this account's own, to be sent later. */
export interface ScheduledMessage {
  id: string;
  room_id: string;
  /** For an end-to-end encrypted room: `content` is encrypted to the account's own devices,
   * and one of them sends the message. Otherwise it is the text, and the server does. */
  encrypted: boolean;
  content: string;
  reply_to_id: string | null;
  reply_mention: boolean;
  attachments: Attachment[];
  send_at: string;
  created_at: string;
  /** `due`: its time has come and a device of the account has to send it (encrypted only). */
  status: 'scheduled' | 'due' | 'sending' | 'failed';
  /** Why it failed: a refused send's answer, with its HTTP status. */
  error: ({ status: number; error: string; code?: string } & Record<string, unknown>) | null;
}

const base = '/users/@me/scheduled-messages';

/** Soonest first. */
export function listScheduledMessages() {
  return api<{ items: ScheduledMessage[] }>(base).then((r) => r.items);
}

export function createScheduledMessage(
  input: Pick<CreateMessageInput, 'plaintext' | 'ciphertext' | 'reply_to_id' | 'reply_mention' | 'attachments'> & { room_id: string; send_at: string }
) {
  return api<ScheduledMessage>(base, { method: 'POST', json: input });
}

export function editScheduledMessage(id: string, change: { content?: string; send_at?: string }) {
  return api<ScheduledMessage>(`${base}/${id}`, { method: 'PATCH', json: change });
}

export function cancelScheduledMessage(id: string) {
  return api<void>(`${base}/${id}`, { method: 'DELETE' });
}

/** Send one now. For an encrypted room `sealed` is the message encrypted for its members. */
export function sendScheduledMessage(id: string, sealed?: CreateMessageInput) {
  return api<void>(`${base}/${id}/send`, { method: 'POST', json: sealed ?? {} });
}
