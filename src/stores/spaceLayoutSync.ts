/**
 * Keeps the spaces list - rail order, space order and folders - the same on every client the
 * person is signed in to. The three stores (spaceRailOrder, spaceOrder, spaceFolders) stay
 * the local source the rail reads; this module mirrors them to GET/PUT
 * /users/@me/space-layout and applies USER_SPACE_LAYOUT_UPDATE from the account's other
 * sessions.
 *
 * Nothing is pushed until the server's copy has been read on this connection: a device that
 * starts with an old local arrangement must take the account's, not overwrite it. A device
 * whose account has no saved layout yet uploads its own, so the first client to sync seeds
 * the rest. Folder collapse stays per device (spaceFolders.replaceAll).
 */

import { createEffect, createRoot, on } from 'solid-js';
import { getSpaceLayout, putSpaceLayout, type SpaceLayout, type SpaceLayoutReply } from '../api/users';
import { onStargateEvent } from '../services/stargate/client';
import { spaceFolders, type SpaceFolder } from './spaceFolders';
import { spaceOrder } from './spaceOrder';
import { spaceRailOrder } from './spaceRailOrder';

/** Wait this long after the last change before saving: a drag can fire several. */
const PUSH_DELAY_MS = 600;

/** Whether this connection has read the server's copy (pushes wait for it). */
let loaded = false;
/** The layout last read from or written to the server, serialised: equal means in sync. */
let lastSynced = '';
/** Newest server timestamp applied, so a late event never rolls the list back. */
let lastAppliedAt = 0;
let pushTimer: number | undefined;
let pushing = false;

function currentLayout(): SpaceLayout {
  return {
    rail: spaceRailOrder.ids(),
    order: spaceOrder.ids(),
    folders: spaceFolders.all().map((f) => ({
      id: f.id,
      name: f.name,
      ...(f.color ? { color: f.color } : {}),
      ...(f.icon ? { icon: f.icon } : {}),
      ...(f.useSpaceIcons ? { use_space_icons: true } : {}),
      space_ids: [...f.spaceIds],
      order: f.order,
    })),
  };
}

/**
 * One fixed shape and key order, so a layout read back from the server (whose JSON orders
 * keys its own way) compares equal to the same layout built here. Comparing raw JSON made an
 * applied update look like a local change, which was saved again - and two clients bounced
 * it between them.
 */
function canonical(l: SpaceLayout): SpaceLayout {
  return {
    rail: [...(l.rail ?? [])],
    order: [...(l.order ?? [])],
    folders: (l.folders ?? []).map((f) => ({
      id: f.id,
      name: f.name,
      ...(f.color ? { color: f.color } : {}),
      ...(f.icon ? { icon: f.icon } : {}),
      ...(f.use_space_icons ? { use_space_icons: true } : {}),
      space_ids: [...(f.space_ids ?? [])],
      order: f.order,
    })),
  };
}

const serialise = (l: SpaceLayout) => JSON.stringify(canonical(l));

function isEmpty(l: SpaceLayout): boolean {
  return l.rail.length === 0 && l.order.length === 0 && l.folders.length === 0;
}

function apply(reply: SpaceLayoutReply): void {
  const l = reply.layout;
  if (!l) return;
  const at = reply.updated_at ? Date.parse(reply.updated_at) : 0;
  if (at && at < lastAppliedAt) return;
  if (at) lastAppliedAt = at;
  const normalised = canonical(l);
  lastSynced = serialise(normalised);
  if (serialise(currentLayout()) === lastSynced) return;
  const folders: SpaceFolder[] = normalised.folders.map((f) => ({
    id: f.id,
    name: f.name,
    color: f.color,
    icon: f.icon,
    useSpaceIcons: f.use_space_icons === true,
    collapsed: false,
    spaceIds: [...(f.space_ids ?? [])],
    order: f.order,
  }));
  spaceFolders.replaceAll(folders);
  spaceRailOrder.set(normalised.rail);
  spaceOrder.set(normalised.order);
  // What the stores now hold (they drop duplicate ids, say) is what counts as in sync.
  lastSynced = serialise(currentLayout());
}

async function push(): Promise<void> {
  pushTimer = undefined;
  if (!loaded || pushing) return;
  const layout = currentLayout();
  const encoded = serialise(layout);
  if (encoded === lastSynced) return;
  pushing = true;
  try {
    const reply = await putSpaceLayout(layout);
    lastSynced = encoded;
    if (reply.updated_at) lastAppliedAt = Math.max(lastAppliedAt, Date.parse(reply.updated_at));
  } catch (err) {
    console.warn('[space-layout] save failed', err);
  } finally {
    pushing = false;
  }
  // Something changed while the save was in flight: save again.
  if (serialise(currentLayout()) !== lastSynced) schedulePush();
}

function schedulePush(): void {
  window.clearTimeout(pushTimer);
  pushTimer = window.setTimeout(() => void push(), PUSH_DELAY_MS);
}

/** Read the account's layout (on every READY: events missed while offline are caught up). */
export async function loadSpaceLayout(): Promise<void> {
  // A local change still waiting to be saved wins: save it rather than lose it.
  if (loaded && (pushTimer !== undefined || pushing)) return;
  try {
    const reply = await getSpaceLayout();
    if (reply.layout) {
      apply(reply);
    } else {
      lastSynced = serialise({ rail: [], order: [], folders: [] });
    }
    loaded = true;
    // No saved layout yet: this device's arrangement seeds the account.
    if (!reply.layout && !isEmpty(currentLayout())) schedulePush();
  } catch (err) {
    console.warn('[space-layout] load failed', err);
  }
}

/** Sign-out: forget the session's sync state before the stores are cleared, so the clear is
 * not mistaken for the person emptying their list. */
export function resetSpaceLayoutSync(): void {
  loaded = false;
  lastSynced = '';
  lastAppliedAt = 0;
  window.clearTimeout(pushTimer);
  pushTimer = undefined;
}

/** Start syncing: push local changes, apply other sessions' saves. Call once at app init. */
export function initSpaceLayoutSync(): () => void {
  const dispose = createRoot((disposeRoot) => {
    createEffect(
      on(
        () => serialise(currentLayout()),
        (encoded) => {
          if (loaded && encoded !== lastSynced) schedulePush();
        },
        { defer: true },
      ),
    );
    return disposeRoot;
  });
  const unsub = onStargateEvent((event) => {
    if (event.t !== 'USER_SPACE_LAYOUT_UPDATE') return;
    const payload = ((event.d as { d?: unknown })?.d ?? event.d) as SpaceLayoutReply | undefined;
    if (!payload?.layout) return;
    // Our own save echoing back, or one older than a change still being saved here.
    if (pushTimer !== undefined || pushing) return;
    apply(payload);
  });
  return () => {
    unsub();
    dispose();
    window.clearTimeout(pushTimer);
  };
}
