import { api } from './client';

/** A message saved for later. Only which message: its content is fetched like any other. */
export interface SavedMessage {
  message_id: string;
  room_id: string;
  saved_at: string;
  remind_at: string | null;
  /** When the reminder went off; set until it is changed or cleared. */
  reminded_at: string | null;
  /** The reminder was still undelivered after seven days. */
  reminder_failed?: boolean;
}

/** Newest first. */
export function listSavedMessages() {
  return api<{ items: SavedMessage[] }>('/users/@me/saved-messages').then((r) => r.items);
}

/** Save a message. `remindAt` sets the reminder (null clears it); left out, it is untouched. */
export function putSavedMessage(roomId: string, messageId: string, remindAt?: Date | null) {
  return api<SavedMessage>(`/users/@me/saved-messages/${roomId}/${messageId}`, {
    method: 'PUT',
    json: remindAt === undefined ? {} : { remind_at: remindAt?.toISOString() ?? null },
  });
}

export function deleteSavedMessage(messageId: string) {
  return api<void>(`/users/@me/saved-messages/${messageId}`, { method: 'DELETE' });
}
