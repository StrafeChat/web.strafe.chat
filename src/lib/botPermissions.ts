import type { InstallTarget } from '../api/developers';
import { andPerms, hasAnyPerm, hasPerm, orPerms, parsePerm, PermAdministrator, SPACE_ROLE_PERM_ROWS, type PermRow } from './spacePermissions';
import type { PermWire } from './permBits';

/** The permissions offered when a bot is added to a space, or when one there is reviewed. */
export interface BotPermissionPlan {
  /** What it asks for, and what it already holds. */
  rows: PermRow[];
  /** What is ticked to begin with: what it holds, where it is in the space already - more than
   * that only when someone ticks it. Otherwise what it asks for, as far as this person can. */
  start: number;
  /** Whether this person may tick a permission. One the bot holds can also be left as it is. */
  offers: (bit: number) => boolean;
  /** Asked for, and not held by the bot that is there. */
  missing: (bit: number) => boolean;
}

export function botPermissionPlan(asked: PermWire | undefined, target: InstallTarget | undefined): BotPermissionPlan {
  const wants = parsePerm(asked);
  const grantable = parsePerm(target?.grantable_permissions);
  const there = target?.current_permissions !== undefined;
  const held = parsePerm(target?.current_permissions);
  const admin = hasPerm(grantable, PermAdministrator);
  const all = orPerms(wants, held);
  return {
    rows: SPACE_ROLE_PERM_ROWS.filter((r) => hasPerm(all, r.bit)),
    start: there ? held : admin ? wants : andPerms(wants, grantable),
    offers: (bit) => admin || hasAnyPerm(orPerms(grantable, held), bit),
    missing: (bit) => there && !hasPerm(held, bit),
  };
}
