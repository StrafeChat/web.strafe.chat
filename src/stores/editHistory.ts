import { spaces } from './spaces';

/** How long the server keeps an earlier version (messages/edit_history.go in equinox). */
export const EDIT_HISTORY_DAYS = '30';

/** Whether a space keeps what its messages said before an edit. Its encrypted rooms never do. */
export const keepsEdits = (spaceId: string | undefined, encrypted: boolean) =>
  !encrypted && !!spaceId && spaces.spaces.find((s) => s.id === spaceId)?.edit_history === true;
