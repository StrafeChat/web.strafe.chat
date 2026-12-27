import type { SecondFactorProof } from './twoFactor';
import { api, getApiUrl } from './client';

/** A room the person may have written in, as an export names it. */
export interface ExportPlace {
  id: string;
  type: 'pm' | 'group_pm' | 'text' | 'voice' | 'thread';
  space_id?: string;
  space?: string;
  /** Missing for a PM, and for a room the person can no longer see. */
  name?: string;
  people?: { id: string; username?: string; display_name?: string }[];
}

/** One of the person's own encrypted messages, with what decrypting it takes. */
export interface SealedMessage {
  id: string;
  room_id: string;
  sender_id: string;
  sender_device_id: string;
  ciphertext: string;
  reply_to_id?: string;
  created_at: string;
  updated_at: string;
}

export interface SealedPage {
  items: SealedMessage[];
  /** Where the next page starts; null when the rooms asked about are done. */
  next: { room_id: string; before: string } | null;
}

export const EXPORT_ROOMS_PER_PAGE = 50;

/** Re-authenticate and get a one-time address the archive downloads from. */
export async function requestDataExport(input: SecondFactorProof & {
  password: string;
  files: boolean;
}): Promise<{ url: string; expiresAt: string }> {
  const res = await api<{ download: string; expires_at: string }>('/users/@me/export', { method: 'POST', json: input });
  // The server that issued the ticket is the one that knows it, so its own address, region
  // included. The link is opened once, by this person, and never shown.
  return { url: `${getApiUrl()}${res.download}`, expiresAt: res.expires_at };
}

export function listExportRooms(signal?: AbortSignal): Promise<{ rooms: ExportPlace[] }> {
  return api('/users/@me/export/rooms', { signal });
}

export function listSealedMessages(roomIds: string[], before: string, signal?: AbortSignal): Promise<SealedPage> {
  return api(`/users/@me/export/encrypted?rooms=${roomIds.join(',')}&before=${before}`, { signal });
}
