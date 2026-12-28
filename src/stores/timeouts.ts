/**
 * Who is timed out in the spaces whose moderators we are among: only they are told. One's own
 * timeouts are on the space itself (`timed_out_until`).
 */
import { createSignal } from 'solid-js';
import { createStore, produce } from 'solid-js/store';
import { listTimeouts, type MemberTimeout } from '../api/timeouts';
import { pending } from '../lib/deadline';
import { hasPerm, memberCanTimeOut, PermAdministrator } from '../lib/spacePermissions';
import { onStargateEvent } from '../services/stargate/client';
import { auth } from './auth';
import { spaceMembers } from './spaceMembers';
import { setOwnTimeout, spaces } from './spaces';

/** Whose timeout the dialog (mounted once in AppShell) is for. */
export const [timeoutRequest, setTimeoutRequest] = createSignal<{ spaceId: string; userId: string } | null>(null);

const [state, setState] = createStore<{ bySpace: Record<string, Record<string, MemberTimeout>> }>({ bySpace: {} });

/** Counts connections: changes are missed while the socket is down. */
const [connection, setConnection] = createSignal(0);

/** Someone's timeout, as far as we may know, while it lasts. */
export function timeoutOf(spaceId: string | undefined, userId: string): MemberTimeout | undefined {
  const found = spaceId ? state.bySpace[spaceId]?.[userId] : undefined;
  return found && pending(found.until) ? found : undefined;
}

/** Whether the signed-in member may time others out in a space. */
export function canTimeOutIn(spaceId: string | undefined): boolean {
  const me = auth.user?.id;
  const space = spaces.spaces.find((s) => s.id === spaceId);
  const member = spaceId ? spaceMembers.bySpaceId[spaceId]?.find((m) => m.id === me) : undefined;
  return memberCanTimeOut(space, space?.roles, member, me);
}

/** Until when the signed-in member is held to reading in a space. The owner and administrators
 * never are, whatever was there before they became it. */
export function ownTimeoutIn(spaceId: string | undefined): string | undefined {
  const me = auth.user?.id;
  const space = spaceId ? spaces.spaces.find((s) => s.id === spaceId) : undefined;
  if (!space || !pending(space.timed_out_until) || space.owner_id === me) return undefined;
  const mine = spaceMembers.bySpaceId[space.id]?.find((m) => m.id === me)?.roles;
  const admin = space.roles?.some((r) => (r.id === space.everyone_role_id || mine?.includes(r.id)) && hasPerm(r.permissions, PermAdministrator));
  return admin ? undefined : space.timed_out_until;
}

export function putTimeout(spaceId: string, userId: string, timeout: MemberTimeout | null): void {
  setState(
    produce((s) => {
      const list = (s.bySpace[spaceId] ??= {});
      if (timeout) list[userId] = timeout;
      else delete list[userId];
    })
  );
}

/** Tracks the connection, so an effect calling it reads the list again after a reconnect. */
export function loadTimeouts(spaceId: string): void {
  connection();
  const account = auth.user?.id;
  void listTimeouts(spaceId)
    .then((list) => {
      if (auth.user?.id !== account) return;
      setState(produce((s) => void (s.bySpace[spaceId] = Object.fromEntries(list.map((x) => [x.user_id, x])))));
    })
    // Only a mark beside names is missing then; the server still knows.
    .catch((err) => console.error('Loading timeouts failed:', err));
}

export const timeoutsReconnected = () => void setConnection((n) => n + 1);

export function initTimeoutsHandler(): () => void {
  return onStargateEvent((evt) => {
    if (evt.t !== 'SPACE_TIMEOUT_UPDATE') return;
    const d = ((evt.d as { d?: unknown } | undefined)?.d ?? evt.d) as (Omit<MemberTimeout, 'until'> & { space_id?: string; until: string | null }) | undefined;
    if (!d?.space_id || !d.user_id) return;
    if (d.user_id === auth.user?.id) setOwnTimeout(d.space_id, d.until ?? undefined);
    else putTimeout(d.space_id, d.user_id, d.until ? { ...d, until: d.until } : null);
  });
}
