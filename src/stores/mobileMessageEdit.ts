import { createSignal } from 'solid-js';

export interface MobileMessageEdit {
  roomId: string;
  messageId: string;
  /** As it is stored, `<@id>` and all. */
  text: string;
  /** The space keeps what it said before (stores/editHistory). */
  kept?: boolean;
}

// The normal room draft stays untouched while the bottom composer edits a message.
export const [mobileMessageEdit, setMobileMessageEdit] = createSignal<MobileMessageEdit | null>(null);
export function closeMobileMessageEdit(target: MobileMessageEdit): void {
  if (mobileMessageEdit() === target) setMobileMessageEdit(null);
}
