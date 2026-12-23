import { createSignal } from 'solid-js';
import { apiUrl } from '../lib/runtimeConfig';
import { onRegionChange, regionSuspended, savedRegion, saveRegion, type RegionChoice } from '../lib/regionEndpoint';
import { reconnectNow } from '../services/stargate/client';
import { instance } from './instance';
import { stargate } from './stargate';
import { voice } from './voice';

/** Settings -> Region: the region this device was told to use, and moving between them. */

const [version, setVersion] = createSignal(0);
onRegionChange(() => setVersion((v) => v + 1));

/** The region picked on this device, or null for the instance's own routing. */
export function chosenRegionId(): string | null {
  version();
  return savedRegion(apiUrl())?.id ?? null;
}

/** The picked region stopped answering, so the instance's routing has taken over. */
export function chosenRegionDown(): boolean {
  version();
  return regionSuspended(apiUrl());
}

const [switchingTo, setSwitchingTo] = createSignal<string | null>(null);
/** The region being moved to, while the connection is on its way there. */
export { switchingTo as switchingRegion };

/** A call belongs to the connection it was joined on, so moving would drop it. */
export function regionLocked(): boolean {
  return !!voice.session.roomId;
}

/** Which region answers at this address right now; throws when none does. */
async function regionAt(api: string): Promise<string> {
  const res = await fetch(`${api}/`, { cache: 'no-store', signal: AbortSignal.timeout(6000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const body = (await res.json()) as { strafe?: { region?: string } };
  return body.strafe?.region ?? '';
}

/** Round trip to a region in milliseconds: the best of a few, after one that opens the
 * connection. Null when it does not answer. */
export async function measureRegion(api: string): Promise<number | null> {
  try {
    await regionAt(api);
    let best = Infinity;
    for (let i = 0; i < 3; i++) {
      const started = performance.now();
      await regionAt(api);
      best = Math.min(best, performance.now() - started);
    }
    return Math.max(1, Math.round(best));
  } catch {
    return null;
  }
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function connectedTo(region: string): Promise<boolean> {
  for (let waited = 0; waited < 15_000; waited += 100) {
    if (stargate.ready && (!region || stargate.region === region)) return true;
    await wait(100);
  }
  return false;
}

/**
 * Move to a region, or back to automatic with null. The new place has to answer before
 * anything changes, and a move that does not end in a working connection is undone.
 * Resolves false when it did not happen.
 */
export async function selectRegion(id: string | null): Promise<boolean> {
  if (switchingTo() || regionLocked()) return false;
  if (id === chosenRegionId() && !chosenRegionDown()) return true;
  const base = apiUrl();
  const target = id === null ? null : instance.regions.find((r) => r.id === id);
  if (target === undefined) return false;

  let destination: string;
  try {
    destination = await regionAt(target?.apiUrl ?? base);
  } catch {
    return false;
  }
  if (switchingTo() || regionLocked() || (target && destination !== target.id)) return false;

  const before = savedRegion(base);
  const choice: RegionChoice | null = target && { id: target.id, apiUrl: target.apiUrl, stargateUrl: target.stargateUrl };
  saveRegion(base, choice);
  // Already there: requests change address, the live connection can stay.
  if (stargate.ready && stargate.region === destination) return true;

  setSwitchingTo(destination);
  try {
    reconnectNow();
    // Automatic may route the gateway somewhere other than the address just asked said.
    if (await connectedTo(target ? destination : '')) return true;
    saveRegion(base, before);
    reconnectNow();
    return false;
  } finally {
    setSwitchingTo(null);
  }
}
