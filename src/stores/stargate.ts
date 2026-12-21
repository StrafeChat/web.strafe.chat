/**
 * Stargate WebSocket connection store
 */

import type { ConnectionStatus } from '../types/stargate';
import { createStore } from 'solid-js/store';

export interface StargateState {
  status: ConnectionStatus;
  ready: boolean;
  automaticIdle: boolean;
  region: string | null;
  lastEventAt: number | null;
  error: string | null;
}

export const [stargate, setStargate] = createStore<StargateState>({
  status: 'idle',
  ready: false,
  automaticIdle: false,
  region: null,
  lastEventAt: null,
  error: null,
});

export function setStargateStatus(status: ConnectionStatus, error?: string) {
  setStargate({ status, error: error ?? null });
}

/** Ready payload from server (user, rooms, relationships). */
export let lastReadyPayload: unknown = null;

export function setStargateReady(ready: boolean, payload?: unknown) {
  if (payload != null) lastReadyPayload = payload;
  const p = payload as { automatic_idle?: boolean; region?: string } | undefined;
  const rawRegion = typeof p?.region === 'string' ? p.region.trim() : '';
  setStargate({
    ready,
    automaticIdle: ready && p?.automatic_idle === true,
    region: ready ? (rawRegion && rawRegion !== 'default' ? rawRegion : null) : null,
  });
}

export function setStargateLastEvent() {
  setStargate('lastEventAt', Date.now());
}
