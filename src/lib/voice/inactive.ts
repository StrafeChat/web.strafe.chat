import { createEffect, createMemo, on, onCleanup, untrack } from 'solid-js';
import { auth } from '../../stores/auth';
import { spaces } from '../../stores/spaces';
import { moveToInactiveRoom, voice, voiceStatesForRoom } from '../../stores/voice';
import { onAppInput } from '../appInput';
import { voicePermsFor } from './perms';

/** A space that never picked a timeout stores 0; its settings page shows this one. */
export const DEFAULT_INACTIVE_SECONDS = 300;
/** How soon to look again when the move has to wait (reconnecting, or the room is full). */
const RETRY_MS = 15_000;

/**
 * Moves this device's own call to the space's inactive voice room (Space settings) after the
 * space's timeout without speaking or using the app. Each client decides it for itself: the
 * media server cannot tell the API who is speaking, and telling the API from here would hand it
 * a record of when everyone talks. All it ever sees is someone joining another room.
 *
 * A camera or a screen share counts as being there, and a stage's audience is meant to be silent.
 */
export function createInactiveMove(): void {
  let lastActive = Date.now();
  let timer: number | undefined;
  /** Inactive rooms that turned us away: asking again would drop the call every time. */
  const refused = new Set<string>();
  const active = () => {
    lastActive = Date.now();
  };

  const plan = createMemo(
    () => {
      const { roomId, spaceId, stage, status } = voice.session;
      if (!roomId || !spaceId || stage || status === 'idle') return null;
      const space = spaces.spaces.find((s) => s.id === spaceId);
      const to = space?.afk_room_id;
      if (!to || to === roomId) return null;
      return { spaceId, from: roomId, to, after: (space.afk_timeout || DEFAULT_INACTIVE_SECONDS) * 1000 };
    },
    null,
    { equals: (a, b) => a?.from === b?.from && a?.to === b?.to && a?.after === b?.after }
  );

  /** Speaking, or showing a camera or a screen. */
  const present = createMemo(() => voice.speaking[auth.user?.id ?? ''] === true || voice.session.camera || voice.session.screen);
  createEffect(on(present, active));

  function mayEnter(spaceId: string, to: string): boolean {
    const room = spaces.spaceRoomsBySpaceId[spaceId]?.find((r) => r.id === to);
    if (!room || refused.has(to)) return false;
    const perms = voicePermsFor(auth.user?.id, spaceId, to);
    const limit = room.user_limit ?? 0;
    return perms.connect && (limit === 0 || perms.moveMembers || voiceStatesForRoom(to).length < limit);
  }

  function check() {
    const p = plan();
    if (!p) return;
    if (present()) active();
    // Wall time, not ticks: a background tab's timers are throttled or suspended.
    const remaining = p.after - (Date.now() - lastActive);
    if (remaining > 0) return wait(remaining);
    if (voice.session.status !== 'connected' || !mayEnter(p.spaceId, p.to)) return wait(RETRY_MS);
    void moveToInactiveRoom(p.to)
      .then((moved) => {
        if (!moved) refused.add(p.to);
      })
      .catch((err) => console.warn('[voice] moving to the inactive room failed', err));
  }
  function wait(ms: number) {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => untrack(check), ms);
  }

  createEffect(
    on(plan, (p) => {
      window.clearTimeout(timer);
      active();
      if (p) wait(p.after);
    })
  );
  const stopInput = onAppInput(active);
  onCleanup(() => {
    window.clearTimeout(timer);
    stopInput();
  });
}
