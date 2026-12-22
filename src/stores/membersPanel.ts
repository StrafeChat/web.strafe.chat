import { settings, setMembersPanelOpen } from './settings';
import { hasSideArea, mobileMembersOpen, setMobileMembersOpen } from './mobileShellLayout';

/**
 * The member list is two things: a column beside the chat, remembered as a setting, where
 * there is room for one (`hasSideArea`), and a drawer over the chat everywhere else, which
 * always starts closed. The header button, the shortcut and the pages all ask here so they
 * agree on which one is meant.
 */
export const membersShown = () => (hasSideArea() ? settings.membersPanelOpen : mobileMembersOpen());

export function toggleMembersShown() {
  if (hasSideArea()) setMembersPanelOpen(!settings.membersPanelOpen);
  else setMobileMembersOpen(!mobileMembersOpen());
}
