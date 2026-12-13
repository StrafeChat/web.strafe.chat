import {
  OlmMachine,
  RequestType,
  DeviceLists,
  ProcessedToDeviceEventType,
  type DecryptedToDeviceEvent,
} from '@matrix-org/matrix-sdk-crypto-wasm';
import {
  uploadKeys,
  queryKeys,
  claimKeys,
  sendToDevice,
  pollToDevice,
  ackToDevice,
} from '../../api/devices';
import { getCurrentDeviceId } from './machine';
import { toMatrixUserId, fromMatrixUserId } from './constants';

/**
 * A to-device event the OlmMachine successfully decrypted, with the sender taken from
 * the decryption rather than from the (untrusted) payload.
 *
 * Room keys are consumed by the machine itself and need no handler here; this exists for
 * the event types this app defines on top - currently call media keys.
 */
export interface DecryptedToDeviceEventInfo {
  /** The inner event type, e.g. `chat.strafe.call_key`. */
  type: string;
  /** Local user id of the sending device's owner. */
  senderUserId: string;
  /**
   * The same sender as the engine names them (@origin_id:home_domain). The local id above
   * goes through the registry, which falls back to the bare origin id for someone this
   * client has never seen - so a check that has to tell people apart compares this one.
   */
  senderFid: string;
  senderDeviceId?: string;
  /** Whether that device is verified out of band (safety numbers). */
  senderVerified: boolean;
  content: unknown;
}

const decryptedHandlers = new Set<(event: DecryptedToDeviceEventInfo) => void>();

/** Subscribe to decrypted to-device events. Returns a disposer. */
export function onDecryptedToDevice(handler: (event: DecryptedToDeviceEventInfo) => void): () => void {
  decryptedHandlers.add(handler);
  return () => decryptedHandlers.delete(handler);
}

/** Turn the machine's processed events into app-level ones and fan them out. */
function dispatchDecrypted(processed: unknown[]): void {
  if (decryptedHandlers.size === 0) return;
  for (const entry of processed) {
    const event = entry as DecryptedToDeviceEvent;
    if (event?.type !== ProcessedToDeviceEventType.Decrypted) continue;
    let raw: { type?: unknown; content?: unknown };
    try {
      raw = JSON.parse(event.rawEvent) as { type?: unknown; content?: unknown };
    } catch {
      continue;
    }
    if (typeof raw.type !== 'string') continue;
    const info = event.encryptionInfo;
    const senderFid = info.sender.toString();
    const decoded: DecryptedToDeviceEventInfo = {
      type: raw.type,
      senderUserId: fromMatrixUserId(senderFid),
      senderFid,
      senderDeviceId: info.senderDevice?.toString(),
      senderVerified: info.isSenderVerified(),
      content: raw.content ?? {},
    };
    for (const handler of decryptedHandlers) {
      try {
        handler(decoded);
      } catch (err) {
        console.error('[e2ee] decrypted to-device handler failed', decoded.type, err);
      }
    }
  }
}

/**
 * Last known one-time-key counts, keyed by algorithm - receiveSyncChanges treats a
 * *missing* entry as "zero keys of that type on the server", so passing an empty map on
 * every call would make the machine think its key pool is permanently empty and keep
 * trying to replenish. Updated whenever a KeysUpload response gives us a fresh count;
 * empty until the first upload happens, which is correct (there genuinely are zero keys
 * on the server before that).
 */
let lastKnownOtpCounts: Map<string, number> = new Map();

/** Record one-time-key counts learned from a key upload made outside the request loop. */
export function noteOneTimeKeyCounts(counts: Record<string, number>): void {
  lastKnownOtpCounts = new Map(Object.entries(counts));
}

/**
 * Drain OlmMachine.outgoingRequests() and relay each one over our own transport (the
 * machine is a "no network IO" state machine by design - it tells the app what it wants
 * sent, the app sends it however it likes). Every request body/response here is the
 * standard Matrix Client-Server API shape the machine itself produces/expects; equinox's
 * /devices/* endpoints speak that same shape, so this is pure relay, not translation.
 */
let running: Promise<void> | null = null;
let queued: Promise<void> | null = null;

/**
 * Send whatever the engine has queued. One run at a time for every caller: a send, a page
 * load and a live message each used to start their own, so the same keys query went out two
 * or three times at once. A call made while a run is under way waits for one more run after
 * it (so a request queued meanwhile is sent), shared by everyone who asked in between.
 */
export function processOutgoingRequests(machine: OlmMachine): Promise<void> {
  if (!running) {
    running = sendOutgoingRequests(machine).finally(() => {
      running = null;
    });
    return running;
  }
  if (!queued) {
    queued = running.then(
      () => {
        queued = null;
        return processOutgoingRequests(machine);
      },
      () => {
        queued = null;
        return processOutgoingRequests(machine);
      }
    );
  }
  return queued;
}

async function sendOutgoingRequests(machine: OlmMachine): Promise<void> {
  const requests = await machine.outgoingRequests();
  // The union type's `id` is typed optional on some request kinds even though every
  // variant we actually handle always sets it - `any` here matches dispatchRequest's own
  // treatment of the same union rather than fighting TS's discrimination on it.
  for (const req of requests as any[]) {
    try {
      const response = await dispatchRequest(req);
      await machine.markRequestAsSent(req.id, req.type, JSON.stringify(response));
    } catch (e) {
      console.error('[e2ee] outgoing request failed', req.type, e);
      // Leave unsent - it'll be retried on the next processOutgoingRequests() call.
    }
  }
}

async function dispatchRequest(req: any): Promise<unknown> {
  switch (req.type) {
    case RequestType.KeysUpload: {
      const body = JSON.parse(req.body);
      const deviceId = getCurrentDeviceId();
      if (!deviceId) throw new Error('no local device id');
      const res = await uploadKeys(deviceId, body);
      lastKnownOtpCounts = new Map(Object.entries(res.one_time_key_counts ?? {}));
      return res;
    }
    case RequestType.KeysQuery: {
      const body = JSON.parse(req.body);
      return queryKeys(body.device_keys ?? {});
    }
    case RequestType.KeysClaim: {
      const body = JSON.parse(req.body);
      return claimKeys(body.one_time_keys ?? {});
    }
    case RequestType.ToDevice: {
      const body = JSON.parse(req.body);
      const deviceId = getCurrentDeviceId();
      if (!deviceId) throw new Error('no local device id');
      await sendToDevice(req.event_type, req.txn_id, deviceId, body.messages ?? {});
      return {};
    }
    default:
      // SignatureUpload / RoomMessage / KeysBackup: not used by this app's flow (no
      // cross-signing, and chat content goes through the existing /rooms/:id/messages
      // endpoint rather than a machine-generated RoomMessageRequest). Mark as sent with
      // an empty response so the machine doesn't keep re-queuing something we'll never
      // service, rather than silently dropping it.
      console.warn('[e2ee] ignoring unsupported outgoing request type', req.type);
      return {};
  }
}

const OLM_ALGORITHM = 'm.olm.v1.curve25519-aes-sha2';

/**
 * An Olm message carries its ciphertext keyed by the recipient's Curve25519 identity key. One
 * on this device's own queue without this device's key in it was encrypted to some other
 * identity under this device's id: the store was recreated under the id at some point, and
 * the sender still trusts the identity from before. It refuses the new one, so every key it
 * shares will keep missing this device.
 */
function encryptedForAnotherIdentity(machine: OlmMachine, content: unknown): boolean {
  if (!content || typeof content !== 'object') return false;
  const { algorithm, ciphertext } = content as { algorithm?: unknown; ciphertext?: unknown };
  if (algorithm !== OLM_ALGORITHM || !ciphertext || typeof ciphertext !== 'object') return false;
  return !Object.prototype.hasOwnProperty.call(ciphertext, machine.identityKeys.curve25519.toBase64());
}

const staleIdentityHandlers = new Set<() => Promise<void>>();

/** Called when peers turn out to know another identity for this device (see above). */
export function onStaleDeviceIdentity(handler: () => Promise<void>): () => void {
  staleIdentityHandlers.add(handler);
  return () => staleIdentityHandlers.delete(handler);
}

/**
 * Feed inbound to-device messages (Olm session setup, Megolm room-key distribution,
 * revocation notices) into the machine, then ack them so they aren't redelivered.
 * Called both on the live gateway push and on reconnect (to drain anything that arrived
 * while offline).
 *
 * `addressedToThisDevice`: the messages are known to be this device's, not its account's
 * other devices' (a poll of its own queue, or a live push naming it). Only then does a message
 * encrypted to another key say anything about this device.
 */
export async function receiveToDeviceMessages(
  machine: OlmMachine,
  deviceId: string,
  messages: Array<{ id: string; type: string; sender_user_id: string; sender_device_id: string; sender_fid?: string; content: unknown }>,
  addressedToThisDevice = false
): Promise<void> {
  if (messages.length === 0) return;
  const staleIdentity = addressedToThisDevice && messages.some((m) => encryptedForAnotherIdentity(machine, m.content));
  const events = messages.map((m) => ({
    type: m.type,
    // Prefer the server-provided federated id (exact for senders on other instances);
    // otherwise derive it from the local id via the identity registry.
    sender: m.sender_fid || toMatrixUserId(m.sender_user_id),
    content: m.content,
  }));
  const processed = await machine.receiveSyncChanges(
    JSON.stringify(events),
    new DeviceLists(),
    lastKnownOtpCounts,
    new Set()
  );
  // Room keys are applied by the machine itself; anything else this app defines (call
  // media keys) is handed to its own handler with the authenticated sender attached.
  dispatchDecrypted(processed as unknown[]);
  await ackToDevice(deviceId, messages.map((m) => m.id));
  if (staleIdentity) {
    console.warn('[e2ee] a to-device message for device', deviceId, 'was encrypted to another identity key - peers know an older identity for this device');
    for (const handler of staleIdentityHandlers) {
      try {
        await handler();
      } catch (err) {
        console.error('[e2ee] replacing the device identity failed', err);
      }
    }
    return; // the machine above is closed now; the next caller gets the new one
  }
  // A room-key (Megolm) to-device message may have just been processed - flush any
  // resulting outgoing requests (e.g. key-claim follow-ups) right away.
  await processOutgoingRequests(machine);
}

/** Poll for any to-device messages that arrived while this device was offline. */
export async function drainPendingToDevice(machine: OlmMachine, deviceId: string): Promise<void> {
  const pending = await pollToDevice(deviceId);
  await receiveToDeviceMessages(machine, deviceId, pending, true);
}

/**
 * Tell the engine how many one-time keys the server still holds for this device. It learns
 * the count nowhere else (there is no sync stream), so after every page load it assumed none
 * and uploaded another fifty, until the server held thousands, older than the engine keeps.
 * Peers handed one of those set up an Olm session this device cannot open, and lost the room
 * key inside it. With the count the engine tops the pool up only when it runs low.
 */
export async function noteServerOneTimeKeyCount(machine: OlmMachine, count: number): Promise<void> {
  lastKnownOtpCounts = new Map([['signed_curve25519', count]]);
  // No fallback-key report here: this is a count update, not a sync, and the engine should
  // not rotate its fallback key on it.
  await machine.receiveSyncChanges('[]', new DeviceLists(), lastKnownOtpCounts);
  await processOutgoingRequests(machine);
}
