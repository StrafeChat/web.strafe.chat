import { createStore } from 'solid-js/store';
import type { ProfileRole, SpaceMemberRoleEditContext } from './userProfilePopover';

export type UserProfileFullSubject = {
  userId: string;
  /** Space nickname when opened inside a space, else the display name. */
  displayName: string;
  /** Global display name, only when it differs from `displayName`; shown under it. */
  globalName?: string;
  /** The space whose profile this shows, if any. */
  spaceId?: string;
  username: string;
  /** Federation: the user's home instance, shown after the tag when it isn't this one. */
  homeDomain?: string;
  /** Their id on their home instance (someone from elsewhere): when they joined it. */
  originId?: string;
  avatar?: string;
  banner?: string;
  bio?: string;
  aboutMe?: string;
  /** Shown under the name. */
  pronouns?: string;
  /** "MM-DD" (no year); present only when the person opted in to birthday announcements. */
  birthday?: string;
  /** Whether today is their birthday - drives the 🎂 next to the name. */
  birthdayToday?: boolean;
  /** Assignable roles (never @everyone), highest position first. */
  spaceRoles?: ProfileRole[];
  /** The member's highest hoisted role colour, or undefined if they have none. */
  nameColor?: string;
  joinedAtLabel?: string;
  publicFlags?: number;
  bot?: boolean;
  system?: boolean;
  /** A deleted account (only Copy ID is offered). */
  deleted?: boolean;
};

type State = {
  open: boolean;
  subject: UserProfileFullSubject | null;
  currentUserId: string | undefined;
  onMessageUser: ((userId: string) => void) | undefined;
  spaceRoleContext: SpaceMemberRoleEditContext | null;
};

export const [userProfileFullModal, setUserProfileFullModal] = createStore<State>({
  open: false,
  subject: null,
  currentUserId: undefined,
  onMessageUser: undefined,
  spaceRoleContext: null,
});

export function openUserProfileFullModal(
  subject: UserProfileFullSubject,
  opts?: {
    currentUserId?: string;
    onMessageUser?: (userId: string) => void;
    spaceRoleContext?: SpaceMemberRoleEditContext | null;
  }
): void {
  setUserProfileFullModal({
    open: true,
    subject,
    currentUserId: opts?.currentUserId,
    onMessageUser: opts?.onMessageUser,
    spaceRoleContext: opts?.spaceRoleContext ?? null,
  });
}

export function closeUserProfileFullModal(): void {
  setUserProfileFullModal({
    open: false,
    subject: null,
    onMessageUser: undefined,
    spaceRoleContext: null,
  });
}
