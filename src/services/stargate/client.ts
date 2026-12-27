/**
 * Stargate WebSocket client – connects when authenticated, handles reconnection.
 */

import { batch } from 'solid-js';
import { Op } from '../../types/stargate';
import { setStargateStatus, setStargateReady, setStargateLastEvent } from '../../stores/stargate';
import { apiUrl, requestStargateUrl } from '../../lib/runtimeConfig';
import { activeRegion, checkRegion, onRegionChange, suspendRegion } from '../../lib/regionEndpoint';

type EventHandler = (event: { t: string; space_id?: string; room_id?: string; user_id?: string; d: unknown }) => void;
const eventHandlers = new Set<EventHandler>();

type ReadyHandler = (payload: ReadyPayload) => void;
let readyHandler: ReadyHandler | null = null;
let automaticIdleSource: (() => boolean) | undefined;

/** The current page's inactivity at handshake time, including a reconnect while away. */
export function setAutomaticIdleSource(source: () => boolean): () => void {
  automaticIdleSource = source;
  return () => { if (automaticIdleSource === source) automaticIdleSource = undefined; };
}

export interface ReadyPayload {
  automatic_idle?: boolean;
  user?: { id: string; username: string; discriminator: number | string; display_name: string };
  session_id?: string;
  rooms?: unknown[];
  relationships?: unknown[];
  spaces?: unknown[];
  space_rooms?: Record<string, unknown[]>;
  voice_states?: unknown[];
  calls?: unknown[];
}

export function onStargateReady(handler: ReadyHandler): () => void {
  readyHandler = handler;
  return () => { readyHandler = null; };
}

export function onStargateEvent(handler: EventHandler): () => void {
  eventHandlers.add(handler);
  return () => eventHandlers.delete(handler);
}

let refusedHandler: (() => void) | null = null;

/** Called when the gateway keeps turning this page away. A browser is not told why, and it may be
 * that the session has ended. */
export function setStargateRefusedHandler(handler: (() => void) | null): void {
  refusedHandler = handler;
}

let ws: WebSocket | null = null;
let reconnectAttempts = 0;
let reconnectTimeout: ReturnType<typeof setTimeout> | null = null;
let activeToken: string | null = null;
// Wall-clock of the last inbound frame and of when the tab was last hidden - used by the
// wake handler to tell a live socket from one a backgrounded mobile browser silently killed.
let lastMessageAt = 0;
let hiddenAt = 0;

// Reference-counted: multiple independent callers can each want the same channel
// subscribed (e.g. a room's own page view AND a blanket "every channel in this space"
// effect for sidebar/badge purposes) without one's cleanup silently dropping the other's
// subscription. Only the 0->1 transition sends Subscribe; only 1->0 sends Unsubscribe.
const subRefCounts = new Map<string, number>();

// Outbound Subscribe pacing: older gateways without READY auto-subscribe enforce a
// per-socket token bucket (60 burst, 10/s refill). Sending up to 40 immediately and
// trickling any overflow at 1 per 120ms keeps large accounts under the ceiling instead
// of losing channels 61+ to 4029 errors.
const SUB_BURST = 40;
const SUB_REFILL_MS = 120;
let subBurstTokens = SUB_BURST;
let subBurstRefilledAt = 0;
const pendingSubKeys: string[] = [];
const pendingSubSet = new Set<string>();
let subDrainTimer: ReturnType<typeof setTimeout> | null = null;
let rateLimitRetryTimer: ReturnType<typeof setTimeout> | null = null;
let rateLimitRetries = 0;

function resetSubscribeQueue(): void {
  pendingSubKeys.length = 0;
  pendingSubSet.clear();
  if (subDrainTimer) {
    clearTimeout(subDrainTimer);
    subDrainTimer = null;
  }
  if (rateLimitRetryTimer) {
    clearTimeout(rateLimitRetryTimer);
    rateLimitRetryTimer = null;
  }
  rateLimitRetries = 0;
  subBurstTokens = SUB_BURST;
  subBurstRefilledAt = Date.now();
}

function sendSubscribeKey(key: string): void {
  if (!ws || ws.readyState !== WebSocket.OPEN) return;
  const sep = key.indexOf(SUB_KEY_SEP);
  const spaceId = key.slice(0, sep);
  const userId = key.slice(sep + 1);
  ws.send(
    JSON.stringify({ op: Op.Subscribe, d: { space_id: spaceId || undefined, user_id: userId || undefined } })
  );
}

function refillSubTokens(): void {
  const now = Date.now();
  if (!subBurstRefilledAt) {
    subBurstRefilledAt = now;
    subBurstTokens = SUB_BURST;
    return;
  }
  const gained = Math.floor((now - subBurstRefilledAt) / SUB_REFILL_MS);
  if (gained > 0) {
    subBurstTokens = Math.min(SUB_BURST, subBurstTokens + gained);
    subBurstRefilledAt = now;
  }
}

function drainSubscribeQueue(): void {
  subDrainTimer = null;
  if (!ws || ws.readyState !== WebSocket.OPEN) {
    pendingSubKeys.length = 0;
    pendingSubSet.clear();
    return;
  }
  refillSubTokens();
  while (pendingSubKeys.length > 0 && subBurstTokens > 0) {
    const key = pendingSubKeys.shift()!;
    pendingSubSet.delete(key);
    if (!subRefCounts.has(key)) continue; // unsubscribed while waiting
    subBurstTokens -= 1;
    sendSubscribeKey(key);
  }
  if (pendingSubKeys.length > 0) {
    subDrainTimer = setTimeout(drainSubscribeQueue, SUB_REFILL_MS);
  }
}

function enqueueSubscribeKey(key: string): void {
  if (!ws || ws.readyState !== WebSocket.OPEN) return;
  if (pendingSubSet.has(key)) return;
  refillSubTokens();
  if (pendingSubKeys.length === 0 && subBurstTokens > 0) {
    subBurstTokens -= 1;
    sendSubscribeKey(key);
    return;
  }
  pendingSubKeys.push(key);
  pendingSubSet.add(key);
  if (!subDrainTimer) {
    subDrainTimer = setTimeout(drainSubscribeQueue, SUB_REFILL_MS);
  }
}

function scheduleRateLimitRecovery(): void {
  if (rateLimitRetryTimer || rateLimitRetries >= 5) return;
  const delay = Math.min(8000, 1000 * 2 ** rateLimitRetries);
  rateLimitRetries += 1;
  // Assume the server bucket is empty so queued retries trickle out cleanly.
  subBurstTokens = 0;
  subBurstRefilledAt = Date.now();
  rateLimitRetryTimer = setTimeout(() => {
    rateLimitRetryTimer = null;
    resubscribeAll();
  }, delay);
}

/** Between the two ids in a key: neither id can contain it. resubscribeAll splits on it too. */
const SUB_KEY_SEP = '\u0000';

function subKey(spaceId?: string, userId?: string): string {
  return `${spaceId ?? ''}${SUB_KEY_SEP}${userId ?? ''}`;
}

function getUrl(token: string): string {
  const base = requestStargateUrl();
  const url = new URL(base.replace(/^ws/, 'http'));
  if (automaticIdleSource?.()) url.searchParams.set('idle', '1');
  // A base URL with no path at all (e.g. "ws://localhost:4001") would silently hit
  // the server's root instead of /events and never connect - default the path only
  // when the configured base didn't specify one; custom deployment paths are left as-is.
  if (url.pathname === '' || url.pathname === '/') {
    url.pathname = '/events';
  }
  url.searchParams.set('token', token);
  return url.toString().replace(/^http/, 'ws');
}

/** Detach handlers from a superseded socket so its delayed close/error events can't
 * mutate state for the connection that replaced it (e.g. null out a live `ws`). */
function detachSocket(sock: WebSocket | null): void {
  if (!sock) return;
  sock.onopen = null;
  sock.onmessage = null;
  sock.onclose = null;
  sock.onerror = null;
}

export function connectStargate(token: string): void {
  activeToken = token;
  if (ws?.readyState === WebSocket.OPEN) return;
  if (ws) {
    detachSocket(ws);
    ws.close();
  }
  ws = null;
  // A new connection starts with zero subscriptions server-side, regardless of what this
  // client previously thought it had subscribed to - clear so the next round of
  // subscribe() calls (effects re-running as `ready` flips back true) actually re-sends
  // Subscribe instead of treating it as an already-satisfied duplicate.
  subRefCounts.clear();
  resetSubscribeQueue();

  const url = getUrl(token);
  setStargateStatus('connecting');

  try {
    ws = new WebSocket(url);
  } catch (err) {
    setStargateStatus('failed', err instanceof Error ? err.message : 'Failed to connect');
    scheduleReconnect(token);
    return;
  }

  ws.onopen = () => {
    reconnectAttempts = 0;
    setStargateStatus('connected');
  };

  ws.onmessage = (event) => {
    lastMessageAt = Date.now();
    try {
      const msg = JSON.parse(event.data) as { op: number; d?: unknown; t?: string };
      switch (msg.op) {
        case Op.Ready: {
          const ready = msg.d as ReadyPayload;
          batch(() => {
            setStargateReady(true, ready);
            try {
              readyHandler?.(ready);
            } catch (e) {
              console.error('Stargate ready handler error:', e);
            }
          });
          break;
        }
        case Op.Event: {
          const evt = msg.d as { t?: string; space_id?: string; room_id?: string; user_id?: string; d?: unknown };
          const eventType = evt?.t ?? (msg as { t?: string }).t;
          batch(() => {
            setStargateLastEvent();
            if (eventType) {
              const payload = {
                t: typeof eventType === 'string' ? eventType : 'UNKNOWN',
                space_id: evt?.space_id,
                room_id: evt?.room_id,
                user_id: evt?.user_id,
                d: evt,
              };
              for (const h of eventHandlers) {
                try {
                  h(payload);
                } catch (e) {
                  console.error('Stargate event handler error:', e);
                }
              }
            }
          });
          break;
        }
        case Op.Pong:
          break;
        case Op.Error: {
          // A per-request error frame (e.g. 4403 when a subscribe is refused for a
          // channel this account may not view) is NOT a connection failure - the socket
          // is still open and every other channel keeps working. Setting the status to
          // 'failed' here was what flashed a false "reconnecting" banner over a healthy
          // connection; just log it and carry on. Fatal problems (bad token) arrive as a
          // close frame, handled by onclose.
          const err = msg.d as { code?: number; message?: string };
          console.warn('Stargate error frame:', err?.code, err?.message);
          if (err?.code === 4029) {
            scheduleRateLimitRecovery();
          }
          break;
        }
      }
    } catch {
      // ignore parse errors
    }
  };

  ws.onclose = () => {
    ws = null;
    setStargateReady(false);
    if (activeToken === token) {
      setStargateStatus('reconnecting');
      scheduleReconnect(token);
    }
  };

  ws.onerror = () => {
    // onclose will run after onerror
  };
}

/** Failed attempts in a row after which a chosen region's gateway is given up on even though
 * its API still answers. */
const REGION_GATEWAY_TRIES = 3;

function scheduleReconnect(token: string) {
  const base = apiUrl();
  if (activeRegion(base)) {
    if (reconnectAttempts >= REGION_GATEWAY_TRIES) suspendRegion(base);
    else void checkRegion(base);
  }
  // The first attempt that failed, then every fifth: an outage must not cost a request each time.
  if (reconnectAttempts % 5 === 1) refusedHandler?.();
  if (reconnectTimeout) clearTimeout(reconnectTimeout);
  reconnectAttempts += 1;
  const delay = Math.min(1000 * 2 ** reconnectAttempts, 30000);
  reconnectTimeout = setTimeout(() => {
    reconnectTimeout = null;
    if (activeToken === token) connectStargate(token);
  }, delay);
}

function socketOpen(): boolean {
  return !!ws && ws.readyState === WebSocket.OPEN;
}

// Losing the chosen region while disconnected: go to the instance's own address now rather
// than after the backoff. A live socket is left alone - picking a region reconnects it.
onRegionChange(() => {
  if (activeToken && !socketOpen() && !activeRegion(apiUrl())) reconnectNow();
});

/** Tear the current socket down and connect again immediately, bypassing the backoff.
 * Used when we come back to a dead/zombie connection - the fresh READY re-pulls state. */
export function reconnectNow(): void {
  const token = activeToken;
  if (!token) return;
  if (reconnectTimeout) {
    clearTimeout(reconnectTimeout);
    reconnectTimeout = null;
  }
  reconnectAttempts = 0;
  if (ws) {
    detachSocket(ws);
    try {
      ws.close();
    } catch {
      /* already closing */
    }
    ws = null;
  }
  setStargateReady(false);
  connectStargate(token);
}

/**
 * Called when the tab becomes visible again, regains focus, or the network returns. Mobile
 * browsers suspend or silently kill the WebSocket when the app is backgrounded, and the
 * `onclose` may never fire, so the page keeps rendering stale data. If the socket is gone we
 * reconnect at once (no 30s backoff wait); if it still claims OPEN we ping and, when the tab
 * had been hidden a while with no reply, force a fresh connection so state re-syncs via READY.
 */
function wakeSync(hiddenMs: number): void {
  if (!activeToken) return;
  if (!socketOpen()) {
    if (ws?.readyState === WebSocket.CONNECTING) return;
    reconnectNow();
    return;
  }
  const before = lastMessageAt;
  try {
    ws!.send(JSON.stringify({ op: Op.Ping }));
  } catch {
    reconnectNow();
    return;
  }
  // A brief desktop tab-switch shouldn't churn the connection; only verify (and force a
  // reconnect on silence) after a longer background, which is the case that goes stale.
  if (hiddenMs < 8000) return;
  setTimeout(() => {
    if (activeToken && socketOpen() && lastMessageAt <= before) reconnectNow();
  }, 4000);
}

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      hiddenAt = Date.now();
      return;
    }
    wakeSync(hiddenAt ? Date.now() - hiddenAt : 0);
    hiddenAt = 0;
  });
}
if (typeof window !== 'undefined') {
  window.addEventListener('online', () => wakeSync(Infinity));
  window.addEventListener('focus', () => wakeSync(0));
}

export function disconnectStargate(): void {
  activeToken = null;
  if (reconnectTimeout) {
    clearTimeout(reconnectTimeout);
    reconnectTimeout = null;
  }
  reconnectAttempts = 0;
  if (ws) {
    detachSocket(ws);
    ws.close();
    ws = null;
  }
  resetSubscribeQueue();
  setStargateStatus('idle');
  setStargateReady(false);
}

export function subscribe(spaceId?: string, userId?: string): void {
  const key = subKey(spaceId, userId);
  const next = (subRefCounts.get(key) ?? 0) + 1;
  subRefCounts.set(key, next);
  if (next > 1) return; // already subscribed on the server for some other caller
  enqueueSubscribeKey(key);
}

/** One entry of `op 9`: the game, or the song, this connection reports (at most one of each).
 * A song goes only to an instance with `features.listening`. */
export type ActivityReport =
  | {
      type: 'playing';
      name: string;
      /** Unix ms the game started; 0 or absent means now. */
      started_at?: number;
    }
  | {
      type: 'listening';
      /** The track's title. */
      name: string;
      artist?: string;
      album?: string;
      player?: string;
      /** The cover's own https address; the instance proxies it, or drops it. */
      art?: string;
      started_at?: number;
      ends_at?: number;
    };

/**
 * Report what the user is playing on this connection (`op 9`); null clears it. The report
 * belongs to the socket: the server forgets it when the connection goes, and a new socket
 * starts with none, so the caller sends it again after every READY. False when there is no
 * open socket to send it on. The server takes at most one entry, a burst of five reports and
 * then one every 12 s (it applies the latest when a token frees, without an error), and
 * answers a malformed one with error 4007.
 */
export function sendActivity(activities: ActivityReport[] | null): boolean {
  if (!ws || ws.readyState !== WebSocket.OPEN) return false;
  try {
    ws.send(JSON.stringify({ op: Op.Activity, d: { activities: activities ?? [] } }));
    return true;
  } catch {
    return false;
  }
}

export function unsubscribe(spaceId?: string, userId?: string): void {
  const key = subKey(spaceId, userId);
  const current = subRefCounts.get(key) ?? 0;
  const next = Math.max(0, current - 1);
  if (next > 0) {
    subRefCounts.set(key, next);
    return; // still wanted by another caller
  }
  subRefCounts.delete(key);
  if (pendingSubSet.has(key)) {
    pendingSubSet.delete(key);
    const idx = pendingSubKeys.indexOf(key);
    if (idx >= 0) pendingSubKeys.splice(idx, 1);
    return;
  }
  if (!ws || ws.readyState !== WebSocket.OPEN) return;
  ws.send(JSON.stringify({ op: Op.Unsubscribe, d: { space_id: spaceId, user_id: userId } }));
}

/**
 * Re-send a Subscribe frame for every channel this client currently wants (the whole
 * ref-counted set), without touching the counts. The gateway skips (dedupes) any it already
 * has, so this is cheap - its purpose is to re-assert the ones it does NOT have, which happens
 * right after joining a space: the gateway can briefly reject those subscribes because the new
 * membership isn't visible to its authorization read yet, and a rejected subscribe is otherwise
 * never retried (the account only recovered on a full reconnect). Called a couple of times after
 * a join to ride out that window. Safe to call anytime; a no-op when the socket is closed.
 */
export function resubscribeAll(): void {
  if (!ws || ws.readyState !== WebSocket.OPEN) return;
  for (const key of subRefCounts.keys()) {
    enqueueSubscribeKey(key);
  }
}

/** Connection-scoped inactivity. Only send when READY advertised op 10 support. */
export function sendAutomaticIdle(idle: boolean): boolean {
  if (!ws || ws.readyState !== WebSocket.OPEN) return false;
  try { ws.send(JSON.stringify({ op: Op.AutomaticIdle, d: { idle } })); return true; }
  catch { return false; }
}
