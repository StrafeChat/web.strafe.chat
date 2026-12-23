import { ApiError } from './ApiError';
import { api, getApiUrl } from './client';
import { getSessionToken, type UserSummary } from './spaces';

export type RsvpStatus = 'going' | 'interested' | 'declined';

export interface Rsvp {
  status: RsvpStatus;
  /** How long before the start to be reminded; null for not at all. */
  remind_minutes: number | null;
}

/** An event in a space. Of a weekly one, the start and end are the current or next week's. */
export interface SpaceEvent {
  id: string;
  space_id: string;
  creator_id: string;
  title: string;
  description: string;
  start_at: string;
  end_at: string;
  /** IANA name; a weekly event keeps its hour in it when the clocks change. */
  timezone: string;
  recurrence: 'weekly' | null;
  /** Where it is: a room of the space, or a link or place in words. */
  room_id: string | null;
  location: string | null;
  cover: string | null;
  capacity: number | null;
  on_discover: boolean;
  going_count: number;
  interested_count: number;
  declined_count: number;
  /** The person's own answer; gateway events about the event leave it out. */
  rsvp?: Rsvp | null;
}

export interface EventInput {
  title?: string;
  description?: string;
  start_at?: string;
  end_at?: string;
  timezone?: string;
  /** '' for no repeat. */
  recurrence?: 'weekly' | '';
  room_id?: string;
  location?: string;
  /** 0 for no limit. */
  capacity?: number;
  on_discover?: boolean;
}

/** How long before the start a reminder can be, in minutes. */
export const REMINDERS = [0, 10, 60, 1440];

const base = (spaceId: string) => `/spaces/${spaceId}/events`;

/** What is coming up and what ended in the last two weeks. */
export const listSpaceEvents = (spaceId: string) => api<SpaceEvent[]>(base(spaceId));

/** What the person is going to or interested in, in every space. */
export const listMyEvents = () => api<SpaceEvent[]>('/users/@me/events');

export const createEvent = (spaceId: string, input: EventInput) => api<SpaceEvent>(base(spaceId), { method: 'POST', json: input });

export const updateEvent = (spaceId: string, id: string, input: EventInput) =>
  api<SpaceEvent>(`${base(spaceId)}/${id}`, { method: 'PATCH', json: input });

export const deleteEvent = (spaceId: string, id: string) => api<void>(`${base(spaceId)}/${id}`, { method: 'DELETE' });

export const answerEvent = (spaceId: string, id: string, rsvp: Rsvp | null) =>
  api<SpaceEvent>(`${base(spaceId)}/${id}/rsvp`, rsvp ? { method: 'PUT', json: rsvp } : { method: 'DELETE' });

export const listEventPeople = (spaceId: string, id: string, status: RsvpStatus, after: string | null) =>
  api<{ people: UserSummary[]; next: string | null }>(`${base(spaceId)}/${id}/people?status=${status}${after ? `&after=${after}` : ''}`);

export const deleteEventCover = (spaceId: string, id: string) => api<SpaceEvent>(`${base(spaceId)}/${id}/cover`, { method: 'DELETE' });

export async function uploadEventCover(spaceId: string, id: string, file: File): Promise<SpaceEvent> {
  const form = new FormData();
  form.append('file', file);
  const token = getSessionToken();
  const res = await fetch(`${getApiUrl()}${base(spaceId)}/${id}/cover`, {
    method: 'POST',
    body: form,
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  const body = (await res.json().catch(() => ({}))) as SpaceEvent & { error?: string; code?: string };
  if (!res.ok) throw new ApiError(body.error ?? `HTTP ${res.status}`, res.status, undefined, body.code);
  return body;
}
