/**
 * Events of the spaces the person is in (api/events.ts): the ones of each space whose page or
 * sidebar was opened, and everywhere the ones they said they are going to or interested in.
 */
import { batch, createEffect, createMemo, createRoot, createSignal, on } from 'solid-js';
import { createStore, produce, reconcile } from 'solid-js/store';
import { answerEvent, listMyEvents, listSpaceEvents, type Rsvp, type SpaceEvent } from '../api/events';
import { t } from '../i18n';
import { translateCaughtApiError } from '../lib/formatApiError';
import { canViewSpaceRoom } from '../lib/spaceRoomsNav';
import { onStargateEvent } from '../services/stargate/client';
import { auth } from './auth';
import { confirmDialog } from './confirmDialog';
import { spaceMembers } from './spaceMembers';
import { spaces } from './spaces';

interface State {
  byId: Record<string, SpaceEvent>;
  /** Lists read since the page loaded, by space id ('mine' for the personal one). */
  lists: Record<string, 'loaded' | 'failed'>;
}

const empty = (): State => ({ byId: {}, lists: {} });
const [events, setEvents] = createStore<State>(empty());

export { events };

/** The time, to the minute: events start and end while they are on screen. */
const [now, setNow] = createSignal(Date.now());
export { now as eventsNow };

/** Counts connections. Events are missed while the socket is down, so lists are read again. */
const [connection, setConnection] = createSignal(0);

const MINE = 'mine';

export const isOver = (e: SpaceEvent) => Date.parse(e.end_at) <= now();
export const isOn = (e: SpaceEvent) => Date.parse(e.start_at) <= now() && !isOver(e);
const byStart = (a: SpaceEvent, b: SpaceEvent) => Date.parse(a.start_at) - Date.parse(b.start_at) || a.id.localeCompare(b.id);

/** Whether the event may still be shown: access to its room or space can go without a word. */
function visible(e: SpaceEvent): boolean {
  if (!spaces.spaces.some((s) => s.id === e.space_id)) return false;
  const known = spaces.spaceRoomsBySpaceId[e.space_id];
  if (!e.room_id || !known?.length) return true;
  const room = known.find((r) => r.id === e.room_id);
  // One's own roles come with the member list; until then the server's word stands.
  const me = spaceMembers.bySpaceId[e.space_id]?.some((m) => m.id === auth.user?.id);
  return !!room && (!me || canViewSpaceRoom(room, e.space_id));
}

export const upcomingEvents = (spaceId: string) =>
  Object.values(events.byId)
    .filter((e) => e.space_id === spaceId && !isOver(e) && visible(e))
    .sort(byStart);

/** Most recent first. */
export const pastEvents = (spaceId: string) =>
  Object.values(events.byId)
    .filter((e) => e.space_id === spaceId && isOver(e) && visible(e))
    .sort((a, b) => byStart(b, a));

export const myEvents = createRoot(() =>
  createMemo(() =>
    Object.values(events.byId)
      .filter((e) => e.rsvp && e.rsvp.status !== 'declined' && !isOver(e) && visible(e))
      .sort(byStart)
  )
);

createRoot(() =>
  createEffect(
    on(
      () => auth.user?.id,
      (id, was) => {
        if (was && id !== was) setEvents(reconcile(empty()));
      }
    )
  )
);

/** Put an event in place, keeping the own answer where the news does not carry it. */
export function putEvent(e: SpaceEvent): void {
  setEvents('byId', e.id, (was) => ({ ...e, rsvp: e.rsvp === undefined ? (was?.rsvp ?? null) : e.rsvp }));
}

export function dropEvent(id: string): void {
  setEvents(produce((s) => void delete s.byId[id]));
}

async function load(key: string, read: () => Promise<SpaceEvent[]>, covers: (e: SpaceEvent) => boolean): Promise<void> {
  const account = auth.user?.id;
  try {
    const list = await read();
    if (auth.user?.id !== account) return;
    const have = new Set(list.map((e) => e.id));
    batch(() => {
      for (const e of Object.values(events.byId)) if (covers(e) && !have.has(e.id)) dropEvent(e.id);
      // Into the same objects: an open dialog belongs to a card on the list.
      for (const e of list) setEvents('byId', e.id, reconcile(e));
      setEvents('lists', key, 'loaded');
    });
  } catch (err) {
    console.error('Loading events failed:', err);
    if (events.lists[key] !== 'loaded') setEvents('lists', key, 'failed');
  }
}

/** Read a space's events. Tracks the connection, so an effect calling it reads them again. */
export function loadSpaceEvents(spaceId: string): Promise<void> {
  connection();
  return load(spaceId, () => listSpaceEvents(spaceId), (e) => e.space_id === spaceId);
}

export function loadMyEvents(): Promise<void> {
  return load(MINE, listMyEvents, () => false);
}

export const myEventsState = () => events.lists[MINE];

/** Say what went wrong: these run from buttons and menus with no place of their own for it. */
export async function attemptEvent(action: () => Promise<unknown>): Promise<boolean> {
  try {
    await action();
    return true;
  } catch (err) {
    void confirmDialog({
      title: t('saved.failedTitle'),
      body: translateCaughtApiError(err, t).join(' ') || t('saved.failedBody'),
      acknowledgeOnly: true,
      confirmLabel: t('common.close'),
    });
    return false;
  }
}

/** Answer an event, or with null take the answer back. */
export const setRsvp = (e: SpaceEvent, rsvp: Rsvp | null) => attemptEvent(async () => putEvent(await answerEvent(e.space_id, e.id, rsvp)));

export function initEventsHandler(): () => void {
  const tick = setInterval(() => setNow(Date.now()), 30_000);
  const off = onStargateEvent((evt) => {
    if (!evt.t?.startsWith('SPACE_EVENT_')) return;
    const d = ((evt.d as { d?: unknown } | undefined)?.d ?? evt.d) as
      | { event_id?: string; event?: SpaceEvent; rsvp?: Rsvp | null }
      | undefined;
    if (!d?.event_id) return;
    const known = events.byId[d.event_id];
    switch (evt.t) {
      case 'SPACE_EVENT_CREATE':
      case 'SPACE_EVENT_UPDATE':
        // One in a space whose list was never read comes with the list when it is.
        if (d.event && (known || events.lists[d.event.space_id] === 'loaded')) putEvent(d.event);
        return;
      case 'SPACE_EVENT_DELETE':
        return dropEvent(d.event_id);
      case 'SPACE_EVENT_RSVP':
        if (known) setEvents('byId', d.event_id, 'rsvp', d.rsvp ?? null);
        else if (d.rsvp) void loadMyEvents();
    }
  });
  return () => {
    clearInterval(tick);
    off();
  };
}

/** A new connection: what is on screen is read again, the personal list always. */
export function eventsReconnected(): void {
  setConnection((n) => n + 1);
  void loadMyEvents();
}
