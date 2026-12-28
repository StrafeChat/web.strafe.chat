import { formatHandle } from '../stores/instance';
import type { ContextMenuItem } from '../stores/contextMenu';
import { RelType, isIgnored, relationshipType, removeRelationshipLocally } from '../stores/relationships';
import { putRelationship, removeRelationship, blockUser, unblockUser, ignoreUser, unignoreUser } from '../api/relationships';
import { botClientId, openBotInstall } from '../stores/botInstall';
import { openReportDialog } from '../components/ReportDialog';
import { confirmDialog } from '../stores/confirmDialog';
import { COMMAND_TYPE } from '../api/commands';
import { commandMenuItems } from '../stores/botCommands';
import { setModNotesRequest } from '../stores/modNotes';
import { canTimeOutIn, setTimeoutRequest, timeoutOf } from '../stores/timeouts';
import { t } from '../i18n';
import { canEditNicknameOf, hasPerm, memberHighestRolePosition, PermAdministrator } from './spacePermissions';
import { patchSpaceMember, type SpaceRole } from '../api/spaces';
import { hasResettableSpaceProfile, resolveProfile, spaceMemberOf, spaceProfileResetPatch } from './spaceProfile';
import { upsertSpaceMember } from '../stores/spaceMembers';
import { translateCaughtApiError } from './formatApiError';

export interface UserMenuContext {
  userId: string;
  username: string;
  displayName: string;
  /** Federation: the user's home instance, so "copy username" yields name@domain for a remote user. */
  homeDomain?: string;
  currentUserId?: string;
  /** A bot account: it cannot be friended; the menu offers adding it to a space instead. */
  bot?: boolean;
  /** Opens a DM with the user. Omitted for self. */
  onMessage?: (userId: string) => void;
  onOpenProfile?: (userId: string) => void;
  showFriendshipActions?: boolean;
  /** Where a report says the user was seen. */
  spaceId?: string;
  roomId?: string;
  /** Context-specific actions (kick / ban / remove from group) appended after the universal ones. */
  extraItems?: ContextMenuItem[];
  /** A deleted account: only its id is left to copy - no message, friend, block, report or
   * moderation, and no username (it is empty, and the name may belong to someone new). */
  deleted?: boolean;
}

/**
 * The one right-click menu for a user, shared by member rows and message authors so both
 * offer the same actions: profile, message, add/accept/decline/remove friend, copy username/id,
 * bots' commands for people, ignore or stop ignoring, block or unblock, report - plus any caller-supplied extras (space moderation). Actions the current
 * relationship makes meaningless (add-friend when already friends/blocked) are omitted, and
 * everything but copy is hidden for your own entry.
 */
export function buildUserMenuItems(ctx: UserMenuContext): ContextMenuItem[] {
  const isSelf = !!ctx.currentUserId && ctx.userId === ctx.currentUserId;
  if (ctx.deleted && !isSelf) {
    return [
      {
        label: t('userArea.copyUserId'), kind: 'copyId' as const,
        icon: 'fa-id-card',
        onClick: () => void navigator.clipboard?.writeText(ctx.userId),
      },
    ];
  }
  const rel = relationshipType(ctx.userId);
  const items: ContextMenuItem[] = [];

  if (!isSelf && ctx.onOpenProfile) {
    items.push({ label: t('profile.viewFull'), icon: 'fa-id-badge', onClick: () => ctx.onOpenProfile!(ctx.userId) });
  }

  if (!isSelf && ctx.onMessage) {
    items.push({ label: t('friends.actions.message'), icon: 'fa-message', onClick: () => ctx.onMessage!(ctx.userId) });
  }

  if (ctx.bot) {
    // A bot's user id is its application's client id, so its install link needs nothing
    // else; the consent page says so if the bot is private.
    items.push({
      label: t('profile.addToSpace'),
      icon: 'fa-robot',
      onClick: () => openBotInstall({ clientId: botClientId(ctx) }),
    });
  } else if (!isSelf && rel !== RelType.Friend && rel !== RelType.OutgoingRequest && rel !== RelType.Blocked) {
    items.push({
      label: rel === RelType.IncomingRequest ? t('userMenu.acceptFriend') : t('friends.addFriend'),
      icon: 'fa-user-plus',
      onClick: () => void putRelationship(ctx.userId).catch(() => {}),
    });
  }

  if (ctx.showFriendshipActions && !isSelf && !ctx.bot && rel === RelType.IncomingRequest) {
    items.push({
      label: t('userMenu.declineFriend'),
      icon: 'fa-user-xmark',
      danger: true,
      onClick: () => {
        void removeRelationship(ctx.userId)
          .then(() => removeRelationshipLocally(ctx.userId))
          .catch(() => {});
      },
    });
  }

  if (ctx.showFriendshipActions && !isSelf && !ctx.bot && (rel === RelType.Friend || rel === RelType.OutgoingRequest)) {
    items.push({
      label: t(rel === RelType.Friend ? 'friends.actions.removeFriend' : 'userMenu.cancelRequest'),
      icon: 'fa-user-minus',
      danger: true,
      onClick: () => {
        void removeRelationship(ctx.userId)
          .then(() => removeRelationshipLocally(ctx.userId))
          .catch(() => {});
      },
    });
  }

  items.push(...commandMenuItems(ctx.roomId, COMMAND_TYPE.user, ctx.userId));

  items.push({
    label: t('userArea.copyUsername'),
    icon: 'fa-copy',
    onClick: () => void navigator.clipboard?.writeText(formatHandle({ username: ctx.username, home_domain: ctx.homeDomain })),
  });
  items.push({
    label: t('userArea.copyUserId'), kind: 'copyId' as const,
    icon: 'fa-id-card',
    onClick: () => void navigator.clipboard?.writeText(ctx.userId),
  });

  if (!isSelf) {
    if (isIgnored(ctx.userId)) {
      items.push({ label: t('userMenu.unignore'), icon: 'fa-eye', onClick: () => void unignoreUser(ctx.userId).catch(() => {}) });
    } else if (rel !== RelType.Blocked) {
      items.push({
        label: t('userMenu.ignore'),
        icon: 'fa-eye-slash',
        onClick: () => {
          void confirmDialog({
            title: t('userMenu.ignoreTitle', { name: ctx.displayName }),
            body: t('userMenu.ignoreBody'),
            confirmLabel: t('userMenu.ignore'),
          }).then((ok) => {
            if (ok) void ignoreUser(ctx.userId).catch(() => {});
          });
        },
      });
    }
    if (rel === RelType.Blocked) {
      items.push({ label: t('userMenu.unblock'), icon: 'fa-user-check', onClick: () => void unblockUser(ctx.userId).catch(() => {}) });
    } else {
      items.push({
        label: t('userMenu.block'),
        icon: 'fa-ban',
        danger: true,
        onClick: () => {
          void confirmDialog({
            title: t('userMenu.blockTitle', { name: ctx.displayName }),
            body: t('userMenu.blockBody'),
            confirmLabel: t('userMenu.block'),
            tone: 'danger',
          }).then((ok) => {
            if (ok) void blockUser(ctx.userId).catch(() => {});
          });
        },
      });
    }
    items.push({
      label: t('profile.report'),
      icon: 'fa-flag',
      danger: true,
      onClick: () =>
        openReportDialog({ targetType: 'user', targetId: ctx.userId, targetName: ctx.displayName, spaceId: ctx.spaceId, roomId: ctx.roomId, bot: ctx.bot, homeDomain: ctx.homeDomain }),
    });
  }

  if (ctx.extraItems?.length) items.push(...ctx.extraItems);
  return items;
}


export interface SpaceModerationContext {
  /** The space the target is being moderated in. Without it, only the group-DM remove applies. */
  spaceId?: string;
  targetUserId: string;
  /** The target's role ids, for the outranks check. */
  targetRoleIds?: string[];
  currentUserId?: string;
  spaceOwnerId?: string;
  spaceRoles?: SpaceRole[];
  /** Viewer's highest role position; kick/ban is offered only against a lower-ranked member. */
  viewerHighestRolePosition?: number;
  canKickMembers?: boolean;
  canBanMembers?: boolean;
  onKick?: (userId: string) => void;
  onBan?: (userId: string) => void;
  /** Group-DM creator removing a member (no space involved). */
  canRemoveFromGroup?: boolean;
  onRemoveFromGroup?: (userId: string) => void;
  /** memberCanChangeNickname(viewer): may set their own nickname here. */
  canChangeOwnNickname?: boolean;
  /** memberCanManageNicknames(viewer): may change lower-ranked members' nicknames and reset
   * their space profiles. */
  canManageNicknames?: boolean;
  /** Opens the Change Nickname dialog: `(uid) => openNicknameDialog({ spaceId, userId: uid })`. */
  onEditNickname?: (userId: string) => void;
  /** Self only: `() => openUserSettings('spaceProfiles', { spaceId })`. */
  onEditSpaceProfile?: () => void;
}

/**
 * Space moderation items for a member, shared by member rows and message authors so both menus
 * offer the same actions. The hierarchy rules mirror the server: never the space owner, and
 * only a member whose highest role sits below yours.
 *
 * Your own entry gets the space-profile actions only (Edit Space Profile, and Change Nickname
 * when the space lets you). For others: Moderator notes (Kick or Ban Members), Change Nickname and Reset Space Profile (Manage
 * Nicknames), then timing out, kick and ban.
 */
export function buildSpaceModerationItems(ctx: SpaceModerationContext): ContextMenuItem[] {
  const items: ContextMenuItem[] = [];
  const isSelf = !!ctx.currentUserId && ctx.targetUserId === ctx.currentUserId;

  if (ctx.canRemoveFromGroup && !isSelf && ctx.onRemoveFromGroup) {
    items.push({
      label: t('room.members.removeFromGroup'),
      icon: 'fa-user-minus',
      danger: true,
      onClick: () => ctx.onRemoveFromGroup!(ctx.targetUserId),
    });
  }

  if (ctx.spaceId == null) return items;
  const spaceId = ctx.spaceId;
  const targetHighest = memberHighestRolePosition(undefined, ctx.spaceRoles, { roles: ctx.targetRoleIds });

  if (isSelf) {
    if (ctx.onEditSpaceProfile) {
      items.push({ label: t('spaceProfile.edit'), icon: 'fa-id-badge', onClick: () => ctx.onEditSpaceProfile!() });
    }
    const canEditOwn = canEditNicknameOf({
      viewerId: ctx.currentUserId,
      targetId: ctx.targetUserId,
      spaceOwnerId: ctx.spaceOwnerId,
      canChangeOwnNickname: ctx.canChangeOwnNickname,
      canManageNicknames: ctx.canManageNicknames,
      viewerHighestRolePosition: ctx.viewerHighestRolePosition,
      targetHighestRolePosition: targetHighest,
    });
    if (canEditOwn && ctx.onEditNickname) {
      items.push({ label: t('spaceProfile.changeNickname'), icon: 'fa-pen', onClick: () => ctx.onEditNickname!(ctx.targetUserId) });
    }
    return items;
  }

  if (ctx.spaceOwnerId != null && ctx.targetUserId === ctx.spaceOwnerId) return items;
  if (targetHighest >= (ctx.viewerHighestRolePosition ?? -1)) return items;

  // For whoever can kick or ban, on someone they outrank - also when that person has left.
  if (ctx.canKickMembers || ctx.canBanMembers) {
    items.push({ label: t('modNotes.title'), icon: 'fa-note-sticky', onClick: () => setModNotesRequest({ spaceId, userId: ctx.targetUserId }) });
  }
  if (ctx.canManageNicknames && ctx.onEditNickname) {
    items.push({ label: t('spaceProfile.changeNickname'), icon: 'fa-pen', onClick: () => ctx.onEditNickname!(ctx.targetUserId) });
  }
  // Offered only when there is something to clear; read from the member list, which every
  // surface with a member menu has loaded. Needs no caller wiring beyond canManageNicknames.
  if (ctx.canManageNicknames && hasResettableSpaceProfile(spaceMemberOf(spaceId, ctx.targetUserId), { ignoreNick: true })) {
    items.push({
      label: t('contextMenu.resetSpaceProfile'),
      icon: 'fa-eraser',
      danger: true,
      onClick: () => void confirmResetSpaceProfile(spaceId, ctx.targetUserId),
    });
  }
  if (canTimeOutIn(spaceId) && canBeTimedOut(ctx.targetRoleIds, ctx.spaceRoles)) {
    items.push(timeoutItem(spaceId, ctx.targetUserId));
  }
  if (ctx.canKickMembers && ctx.onKick) {
    items.push({ label: t('room.members.kick'), icon: 'fa-user-minus', danger: true, onClick: () => ctx.onKick!(ctx.targetUserId) });
  }
  if (ctx.canBanMembers && ctx.onBan) {
    items.push({ label: t('room.members.ban'), icon: 'fa-gavel', danger: true, onClick: () => ctx.onBan!(ctx.targetUserId) });
  }
  return items;
}

/** Administrators cannot be timed out. */
export function canBeTimedOut(roleIds: string[] | undefined, roles: SpaceRole[] | undefined): boolean {
  return !roles?.some((r) => roleIds?.includes(r.id) && hasPerm(r.permissions, PermAdministrator));
}

export function timeoutItem(spaceId: string, userId: string): ContextMenuItem {
  return {
    label: t(timeoutOf(spaceId, userId) ? 'timeouts.change' : 'timeouts.action'),
    icon: 'fa-clock',
    danger: true,
    onClick: () => setTimeoutRequest({ spaceId, userId }),
  };
}

/**
 * A moderator's "Reset Space Profile" on someone else: confirm, then clear their space avatar,
 * banner, pronouns, About Me and bio, so each falls back to their main profile. The nickname
 * stays - it has its own action, and the server accepts only clears of these five on another
 * member. Exported so surfaces with their own member menu (Space Settings > Members) run the
 * same flow. Resolves true when the reset went through.
 *
 * A failure (an origin too old for space profiles, a 403 because their roles changed, a 429)
 * is always reported: to `onError` when the caller has an error area of its own, otherwise in
 * a one-button notice - never only to the console, which would leave the moderator thinking
 * it worked.
 */
export async function confirmResetSpaceProfile(
  spaceId: string,
  userId: string,
  onError?: (message: string) => void,
): Promise<boolean> {
  const member = spaceMemberOf(spaceId, userId);
  const ok = await confirmDialog({
    title: t('contextMenu.resetSpaceProfile'),
    body: t('contextMenu.resetSpaceProfileConfirm', { name: resolveProfile(member, member).name }),
    confirmLabel: t('contextMenu.resetSpaceProfile'),
    tone: 'danger',
    icon: 'fa-solid fa-eraser',
  });
  if (!ok) return false;
  try {
    const updated = await patchSpaceMember(spaceId, userId, spaceProfileResetPatch({ includeNick: false }));
    // The API helpers never touch stores; the SPACE_MEMBER_UPDATE that follows would catch
    // up anyway, but this makes the cleared profile show at once.
    upsertSpaceMember(spaceId, updated);
    return true;
  } catch (err) {
    console.error('Failed to reset space profile:', err);
    const message = translateCaughtApiError(err, t).join(' ') || t('errors.unknown');
    if (onError) {
      onError(message);
    } else {
      void confirmDialog({
        title: t('contextMenu.resetSpaceProfile'),
        body: message,
        confirmLabel: t('common.close'),
        icon: 'fa-solid fa-circle-exclamation',
        acknowledgeOnly: true,
      });
    }
    return false;
  }
}
