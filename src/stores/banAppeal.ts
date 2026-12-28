/**
 * The dialog a banned person sees: that they are banned, and their one appeal. Opened when a
 * ban lands while they are here (SPACE_LEAVE), and when joining is refused because of one.
 */
import { createSignal } from 'solid-js';
import { isApiError } from '../api/ApiError';
import { getOwnBan, type OwnBan } from '../api/banAppeals';

export interface BanNotice {
  /** The space as the ban endpoints name it: its id, or id@domain when hosted elsewhere. */
  ref: string;
  name: string;
  ban: OwnBan;
}

export const [banNotice, setBanNotice] = createSignal<BanNotice | null>(null);

/**
 * After a refused join: opens the dialog when a ban is the reason. False means it was
 * something else (or the hosting instance cannot say), and the caller shows the error.
 */
export async function explainBannedJoin(err: unknown, ref: string, name: string): Promise<boolean> {
  if (!isApiError(err) || err.status !== 403) return false;
  try {
    const ban = await getOwnBan(ref);
    if (!ban.banned) return false;
    setBanNotice({ ref, name, ban });
    return true;
  } catch {
    return false;
  }
}

/**
 * A ban that landed while they are here. The event does not say until when, so the dialog
 * opens at once and the ban's end, if it has one, is filled in when the server answers.
 */
export function announceBan(ref: string, name: string) {
  setBanNotice({ ref, name, ban: { banned: true } });
  void getOwnBan(ref)
    .then((ban) => {
      const open = banNotice();
      if (ban.banned && open?.ref === ref && !open.ban.appeal) setBanNotice({ ...open, ban });
    })
    .catch(() => {});
}
