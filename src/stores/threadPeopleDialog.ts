import { createSignal } from 'solid-js';

/** Which thread's people the dialog (components/ThreadPeopleDialog, mounted once in the app
 * shell) is showing, opened from the thread's menus, its intro, or by making a private one. */
export interface ThreadPeopleRequest {
  spaceId: string;
  threadId: string;
}

const [request, setRequest] = createSignal<ThreadPeopleRequest | null>(null);

/** The open request, or null when the dialog is closed (a signal getter). */
export const threadPeopleRequest = request;

export function openThreadPeople(req: ThreadPeopleRequest): void {
  setRequest({ spaceId: req.spaceId, threadId: req.threadId });
}

export function closeThreadPeople(): void {
  setRequest(null);
}
