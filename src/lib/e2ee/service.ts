import type { OlmMachine } from '@matrix-org/matrix-sdk-crypto-wasm';
import { getMachine, getCurrentDeviceId, getCurrentUserId, replaceDeviceIdentity } from './machine';
import { processOutgoingRequests, receiveToDeviceMessages, drainPendingToDevice, noteServerOneTimeKeyCount, onStaleDeviceIdentity } from './transport';
import { ensureRoomKeyShared, encryptForRoom, decryptForRoom, invalidateRoomSession, type RoomEventMeta, SenderMismatchError } from './rooms';
import { listOwnDevices, uploadKeys, type DeviceInfo } from '../../api/devices';
import { ApiError } from '../../api/ApiError';
import {
  PLAINTEXT_PREFIX,
  MEGOLM_CIPHERTEXT_PREFIX,
  OLM_CIPHERTEXT_PREFIX,
  LEGACY_DUAL_CIPHERTEXT_PREFIX,
  LEGACY_GROUP_CIPHERTEXT_PREFIX,
  toMatrixUserId,
} from './constants';

export { getOwnFingerprint, getPeerDevices, markDeviceVerified, clearDeviceVerification } from './safety';
export type { DeviceSafetyInfo } from './safety';

// Key backup: asymmetric, opened by the user's recovery code (or their passphrase, if they
// set one). See keyBackup.ts and passphrase.ts.
export {
  prepareKeyBackup,
  commitKeyBackup,
  syncKeyBackup,
  restoreKeyBackup,
  resetKeyBackup,
  getBackupStatus,
  startBackupSync,
  scheduleBackupSync,
  stopBackupSync,
  NoBackupError,
  RecoveryCodeMismatchError,
  NoPassphraseError,
  setKeyBackupPassphrase,
  removeKeyBackupPassphrase,
  verifyBackupSecret,
} from './keyBackup';
export type { BackupSecret, BackupStatus, PreparedKeyBackup } from './keyBackup';
export {
  hasLegacyPinBackup,
  importLegacyPinBackup,
  deleteLegacyPinBackup,
  LegacyPinMismatchError,
  LegacyBackupUnreadableError,
  NoLegacyBackupError,
} from './legacyBackup';

/**
 * How often ensureDevice re-checks the server's copy of this device and polls for
 * to-device messages that arrived while offline. Live traffic reaches the engine through
 * TO_DEVICE gateway events, so these two requests only matter after a gap - they used to
 * run on every channel open, two extra round trips per navigation for nothing.
 */
const DEVICE_SYNC_INTERVAL_MS = 60_000;
let lastDeviceSyncAt = 0;

/**
 * Ensure this user's device/OlmMachine exists and has flushed any pending outgoing
 * requests (initial key upload on a brand-new device, replenishment on an existing one).
 * Cheap to call before every send or decrypt: the server-side checks are throttled.
 */
export async function ensureDevice(userId: string): Promise<OlmMachine> {
  const machine = await getMachine(userId);
  await processOutgoingRequests(machine);
  const deviceId = getCurrentDeviceId();
  if (deviceId && Date.now() - lastDeviceSyncAt > DEVICE_SYNC_INTERVAL_MS) {
    lastDeviceSyncAt = Date.now();
    await ensureServerHasDeviceKeys(machine, userId, deviceId);
    if (getCurrentDeviceId() !== deviceId) return getMachine(userId); // became a new device
    await drainPendingToDevice(machine, deviceId);
  }
  return machine;
}

/** Force the next ensureDevice to sync with the server again - called when the gateway
 * (re)connects, since anything sent to this device while it was offline has not been seen. */
export async function resyncDevice(userId: string): Promise<void> {
  lastDeviceSyncAt = 0;
  await ensureDevice(userId);
}

/** Matrix canonical JSON: sorted keys, no whitespace - what signatures are computed over. */
function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  const obj = value as Record<string, unknown>;
  return `{${Object.keys(obj)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${canonicalJson(obj[k])}`)
    .join(',')}}`;
}

/**
 * Rebuild this device's signed device-keys claim (the `device_keys` object of a Matrix
 * /keys/upload) from the account the engine holds. The engine only produces this once, at
 * account creation, and then treats the keys as uploaded for good.
 */
async function buildDeviceKeys(machine: OlmMachine, userId: string, deviceId: string): Promise<Record<string, unknown>> {
  const claim: Record<string, unknown> = {
    algorithms: ['m.olm.v1.curve25519-aes-sha2', 'm.megolm.v1.aes-sha2'],
    device_id: deviceId,
    keys: {
      [`curve25519:${deviceId}`]: machine.identityKeys.curve25519.toBase64(),
      [`ed25519:${deviceId}`]: machine.identityKeys.ed25519.toBase64(),
    },
    user_id: toMatrixUserId(userId),
  };
  const signatures = await machine.sign(canonicalJson(claim));
  return { ...claim, signatures: JSON.parse(signatures.asJSON()) };
}

/** Unconditionally (re-)upload this device's signed key claim, whatever the server thinks it
 * already has. The engine produces the claim once at account creation and then treats the
 * keys as uploaded for good, so re-publishing has to be driven from here.
 *
 * A device somebody removed from the account does not get its old identity back, even after
 * signing in again: whoever had it meanwhile may have copied its keys. It becomes a new device,
 * with the room keys it holds, and people verify it anew. */
export async function republishDeviceKeys(machine: OlmMachine, userId: string, deviceId: string): Promise<void> {
  const keys = await buildDeviceKeys(machine, userId, deviceId);
  let res: Awaited<ReturnType<typeof uploadKeys>>;
  try {
    res = await uploadKeys(deviceId, { device_keys: keys, if_not_revoked: true });
  } catch (e) {
    if (!(e instanceof ApiError) || e.code !== 'device_revoked') throw e;
    console.warn('[e2ee] device', deviceId, 'was removed from the account - setting up a new one');
    await becomeNewDevice();
    return;
  }
  // The pool of one-time keys may be gone too (the server removes a long-unused device with
  // everything it held). The engine still counts the ones it uploaded back then, so tell it
  // what is left: without any, no peer can send this device a key.
  await noteServerOneTimeKeyCount(machine, res.one_time_key_counts?.signed_curve25519 ?? 0);
}

/**
 * The server keeps this device's signed key claim so peers can encrypt to it. If the server
 * lost it (a table restored from backup, a dropped table) nobody can reach this device and
 * the engine would never notice - it considers the keys uploaded. Re-publish; the existing
 * Olm/Megolm sessions in the local store stay valid because the identity keys are unchanged.
 */
export async function ensureServerHasDeviceKeys(machine: OlmMachine, userId: string, deviceId: string): Promise<void> {
  let devices: DeviceInfo[];
  try {
    devices = await listOwnDevices();
  } catch (e) {
    console.warn('[e2ee] could not verify server-side device keys', e);
    return;
  }
  const mine = devices.find((d) => d.device_id === deviceId);
  if (!mine?.has_keys) {
    console.warn('[e2ee] server has no keys for device', deviceId, mine ? '(row present)' : '(row missing)', '- re-uploading');
    await republishDeviceKeys(machine, userId, deviceId);
    return;
  }
  // Having keys is not enough: they have to be this device's. A row holding some other claim
  // (one written over by the query-sharing bug fixed on 2026-12-03, say) is one peers reject,
  // and this device would never receive another key. Older servers don't report the key.
  if (mine.ed25519 && mine.ed25519 !== machine.identityKeys.ed25519.toBase64()) {
    console.warn('[e2ee] the server holds another identity for device', deviceId, '- re-publishing this one');
    await republishDeviceKeys(machine, userId, deviceId);
    return;
  }
  if (typeof mine.one_time_key_count === 'number') {
    await noteServerOneTimeKeyCount(machine, mine.one_time_key_count);
  }
}

/** Move to a fresh device id, keeping the room keys, and sync straight away so the new device's
 * keys are published (see replaceDeviceIdentity). */
async function becomeNewDevice(): Promise<void> {
  const userId = getCurrentUserId();
  if (!userId) return;
  await replaceDeviceIdentity(userId);
  lastDeviceSyncAt = 0;
  await ensureDevice(userId);
}

// Peers know another identity for this device.
onStaleDeviceIdentity(becomeNewDevice);

/**
 * Encrypt plaintext for a room (PM, group PM, or an E2EE-enabled space channel - all the
 * same Megolm path; a PM is just a 2-member room). memberUserIds must include the
 * current user themselves, so the app's own other devices - and this device's own later
 * re-reads of its sent messages - can decrypt too, replacing the old design's separate
 * "encrypt once for the recipient, once for myself" duplication.
 */
export async function encryptMessage(
  userId: string,
  roomId: string,
  memberUserIds: string[],
  plaintext: string,
  extra?: Record<string, unknown>
): Promise<string> {
  const machine = await getMachine(userId);
  await ensureRoomKeyShared(machine, roomId, memberUserIds);
  return encryptForRoom(machine, roomId, plaintext, extra);
}

/** Get a room's key to its members ahead of a message, so the send itself has little to wait for. */
export async function prepareRoomKey(userId: string, roomId: string, memberUserIds: string[]): Promise<void> {
  const machine = await getMachine(userId);
  await ensureRoomKeyShared(machine, roomId, memberUserIds);
}

export interface DecryptedResult {
  plaintext: string;
  /** True if this used the old (pre-ratchet) scheme - never produced going forward, kept only for reading history. */
  legacy: boolean;
  /** True if we don't have the room key yet (e.g. the to-device share hasn't arrived) - caller should show a placeholder, not an error. */
  pending: boolean;
  /** Everything else that was inside the encrypted content (e.g. `attachments`). */
  content?: Record<string, unknown>;
}

/** Decrypt a message, dispatching on its wire-format prefix. `meta` supplies the sender/
 * event-id/timestamp decryptForRoom needs to rebuild the Matrix event envelope Megolm
 * decryption expects - see rooms.ts. Legacy (pre-rewrite) ciphertext formats are handled
 * by the caller via isLegacyCiphertext(); this function only understands the current
 * Megolm format (and the plaintext passthrough prefix). */
export async function decryptMessage(userId: string, roomId: string, ciphertext: string, meta: RoomEventMeta): Promise<DecryptedResult> {
  if (ciphertext.startsWith(PLAINTEXT_PREFIX)) {
    return { plaintext: ciphertext.slice(PLAINTEXT_PREFIX.length), legacy: false, pending: false };
  }
  if (ciphertext.startsWith(MEGOLM_CIPHERTEXT_PREFIX)) {
    const machine = await getMachine(userId);
    const inner = ciphertext.slice(MEGOLM_CIPHERTEXT_PREFIX.length);
    try {
      const result = await decryptForRoom(machine, roomId, inner, meta);
      return { plaintext: result.plaintext, legacy: false, pending: false, content: result.content };
    } catch (e) {
      // Not a missing key: the message is readable but not the claimed sender's. "Waiting
      // for keys" would be wrong; the caller shows it as unreadable instead.
      if (e instanceof SenderMismatchError) throw e;
      console.warn('[e2ee] decrypt pending/failed for event', meta.eventId, e);
      return { plaintext: '', legacy: false, pending: true };
    }
  }
  throw new Error('unrecognized ciphertext format');
}

/** Force the next send in this room to establish a fresh Megolm session, shared only
 * with its current members. Call when a SESSION_ROTATE gateway event arrives. */
export async function rotateRoomSession(userId: string, roomId: string): Promise<void> {
  const machine = await getMachine(userId);
  await invalidateRoomSession(machine, roomId);
}

export function isLegacyCiphertext(ciphertext: string): boolean {
  return (
    ciphertext.startsWith(LEGACY_DUAL_CIPHERTEXT_PREFIX) ||
    ciphertext.startsWith(LEGACY_GROUP_CIPHERTEXT_PREFIX) ||
    // Very old messages predate any prefix at all and are raw base64 ciphertext from the
    // original static-ECDH scheme - anything that doesn't match a known current prefix
    // and isn't valid JSON-after-prefix falls back to the legacy decrypt path too.
    (!ciphertext.startsWith(PLAINTEXT_PREFIX) &&
      !ciphertext.startsWith(MEGOLM_CIPHERTEXT_PREFIX) &&
      !ciphertext.startsWith(OLM_CIPHERTEXT_PREFIX))
  );
}

/** Feed a live to-device push (from the gateway) into the machine. `recipient_device_id` is
 * set by servers that name the device a push is for; older ones send every device's. */
export async function handleIncomingToDevice(
  userId: string,
  message: { id: string; type: string; sender_user_id: string; sender_device_id: string; sender_fid?: string; recipient_device_id?: string; content: unknown }
): Promise<void> {
  const machine = await getMachine(userId);
  const deviceId = getCurrentDeviceId();
  if (!deviceId) return;
  await receiveToDeviceMessages(machine, deviceId, [message], message.recipient_device_id === deviceId);
}
