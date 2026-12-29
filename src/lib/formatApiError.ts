import { isApiError } from '../api/ApiError';
import { formatDate } from '../i18n';

/** Subset of i18next `t` — avoids branded `TFunction` so wrappers (e.g. `useReactiveTranslate`) type-check. */
export type ErrorTranslateFn = (key: string, options?: Record<string, string>) => string;

/**
 * Maps exact backend / validation strings (English) to i18n keys under errors.api.*
 * Keep in sync with equinox auth handler + zog schema messages.
 */
const SERVER_MESSAGE_TO_KEY: Record<string, string> = {
  // Auth handler
  'invalid email or password': 'errors.api.invalidCredentials',
  'internal error': 'errors.api.internal',
  unauthorized: 'errors.api.unauthorized',
  'invite-only mode enabled': 'errors.api.inviteOnly',
  'an invite code is required to register on this instance': 'errors.api.inviteRequired',
  'that invite code is not valid': 'errors.api.inviteInvalid',
  'account is banned': 'errors.api.banned',
  'email already in use': 'errors.api.emailInUse',
  'enter a valid email address': 'errors.validation.emailInvalid',
  'disposable email addresses cannot be used here - use a permanent address': 'errors.api.disposableEmail',
  'this network is banned from this instance': 'errors.api.ipBanned',
  'username already taken': 'errors.api.usernameTaken',
  'this room already has the maximum of 50 pinned messages': 'errors.api.tooManyPins',
  'this event is full': 'events.errors.full',
  'this event is over': 'events.errors.over',
  'event not found': 'events.errors.gone',
  'this space already has the maximum of 100 upcoming events': 'events.errors.tooMany',
  'the instance hosting this space does not support this operation': 'events.errors.oldOrigin',
  'missing permission to pin messages in this channel': 'errors.api.pinForbidden',
  'missing permission to send messages in this channel': 'space.noSendPermission',
  'this thread is locked': 'errors.api.threadLocked',
  'this thread is archived': 'errors.api.threadArchived',
  'this space already has the maximum number of active threads': 'errors.api.tooManyThreads',
  'password does not meet requirements': 'errors.api.weakPassword',
  'invalid username': 'errors.api.invalidUsername',
  'validation failed': 'errors.api.validationFailed',
  // Two-factor auth
  'mfa session expired or invalid, please log in again': 'errors.api.mfaTokenInvalid',
  'too many attempts, please log in again': 'errors.api.mfaTooManyAttempts',
  'invalid authenticator code': 'errors.api.invalidTotpCode',
  'invalid or already-used recovery code': 'errors.api.invalidRecoveryCode',
  'passkey verification failed': 'errors.api.invalidPasskeyResponse',
  'authenticator app is already enabled': 'errors.api.totpAlreadyEnabled',
  'authenticator app is not enabled': 'errors.api.totpNotEnabled',
  'passkeys are not configured on this instance': 'errors.api.webauthnNotConfigured',
  'passkey not found': 'errors.api.passkeyNotFound',
  // Email verification / password reset
  'email not verified': 'errors.api.emailUnverified',
  'email is not configured on this instance': 'errors.api.emailDisabled',
  'email is already verified': 'errors.api.emailAlreadyVerified',
  'please wait a minute before requesting another email': 'errors.api.emailCooldown',
  'that verification link is not valid or has expired': 'errors.api.emailTokenInvalid',
  'that password reset link is not valid or has expired': 'errors.api.resetTokenInvalid',
  // Changing the account's email (auth/handler_email_change.go)
  'that is already your email address': 'errors.api.emailUnchanged',
  'a code from your authenticator app or a recovery code is required': 'errors.api.mfaRequired',
  'too many failed attempts - try again in an hour': 'errors.api.reauthLocked',
  'too many emails have been sent to that address - try again later': 'errors.api.emailTargetLimited',
  'that email change link is not valid or has expired': 'errors.api.emailChangeTokenInvalid',
  'this link is for a different account': 'errors.api.emailChangeWrongAccount',
  'your email address changed after this link was sent': 'errors.api.emailChangeStale',
  "another change to this account's email is in progress": 'errors.api.emailChangeBusy',
  'there is no email change waiting to be confirmed': 'errors.api.noPendingEmailChange',
  "only a signed-in person can change the account's email": 'errors.api.sessionRequired',
  'email and password are required': 'errors.api.validationFailed',
  'send code or recovery_code, not both': 'errors.api.validationFailed',
  'token is required': 'auth.confirmEmail.missingToken',
  // Friend requests (relationships handler) and the handle lookup behind them
  'user not found': 'errors.api.userNotFound',
  'cannot send request to yourself': 'errors.api.friendRequestSelf',
  'bots cannot be added as friends': 'errors.api.friendRequestBot',
  'already friends': 'errors.api.alreadyFriends',
  'request already sent': 'errors.api.friendRequestExists',
  'you cannot add this user': 'errors.api.cannotAddUser',
  'expected a username': 'errors.api.invalidHandle',
  'invalid handle - expected name@domain': 'errors.api.invalidHandle',
  'this instance does not federate; use a local username': 'errors.api.federationOff',
  'no such user on that instance': 'errors.api.federationUserNotFound',
  'the other instance could not be reached': 'errors.api.federationUnreachable',
  'the other instance refused the request': 'errors.api.federationRefused',
  "that instance is not allowed by this server's federation policy": 'errors.api.federationPeerNotAllowed',
  // Spaces hosted on another instance
  'this space does not let in accounts from that instance': 'errors.api.instanceNotAdmitted',
  'list 1-100 instances by their domains': 'joinPolicy.notDomain',
  'this is for people aged 18 and over': 'ageRestricted.refused',
  'this instance does not show age-restricted rooms or spaces': 'ageRestricted.off',
  'messages can be kept for 1 to 3650 days': 'retention.invalid',
  'earlier versions of messages are not kept in this room': 'editHistory.off',
  'only the author and people who manage messages here can see earlier versions': 'editHistory.forbidden',
  'only someone aged 18 or over can change an age restriction': 'ageRestricted.adultsOnly',
  'this space is hosted on another instance and can only be managed from there': 'errors.api.spaceHostedElsewhere',
  'only official spaces can have a vanity link': 'errors.api.vanityNotOfficial',
  'vanity link must be 2-32 lowercase letters, numbers or hyphens, and start and end with a letter or number': 'errors.api.vanityInvalid',
  'that vanity link is already in use': 'errors.api.vanityTaken',
  'that vanity link is reserved': 'errors.api.vanityReserved',
  'the instance hosting this space could not be reached': 'errors.api.spaceOriginUnreachable',
  'this instance does not federate with other instances': 'errors.api.federationOff',
  // An origin older than the op a mirror forwarded. The only member-facing op new enough to
  // meet one in practice is member.profile (space profiles), hence the wording.
  'unknown action': 'errors.api.spaceProfileUnsupported',
  // Space profiles (spaces/member_profile.go) and the space moderation errors they share.
  // The about_me / bio / pronouns lines are also the global profile's own (users/schema.go).
  'nickname must be at most 32 characters, on one line': 'errors.api.nicknameInvalid',
  'missing permission to change your nickname in this space': 'errors.api.nicknameForbidden',
  "only the space owner can change the owner's nickname": 'errors.api.ownerNicknameForbidden',
  "only the space owner can change the owner's space profile": 'errors.api.ownerSpaceProfileForbidden',
  'only the member can change their own space avatar, banner, pronouns, about me or bio': 'errors.api.spaceProfileNotOwn',
  'avatar and banner must be uploaded, or cleared with null': 'errors.api.spaceProfileImage',
  'about_me must be at most 190 characters': 'errors.api.aboutMeTooLong',
  'bio must be at most 8000 characters': 'errors.api.bioTooLong',
  'bio must be at most 1000 characters': 'errors.api.bioTooLong',
  'pronouns must be at most 40 characters': 'errors.api.pronounsTooLong',
  'member not found': 'errors.api.memberNotFound',
  'cannot manage a role or member at or above your own highest role': 'errors.api.roleHierarchy',
  'missing permission': 'errors.api.missingPermission',
  // Roles (spaces/service_roles.go): the editor, the role order and member roles.
  'this role belongs to a bot and cannot be deleted or assigned': 'errors.api.managedRole',
  'cannot grant permissions you do not have': 'errors.api.permissionEscalation',
  'cannot move @everyone': 'errors.api.cannotMoveEveryone',
  'role not found': 'errors.api.roleNotFound',
  'unknown role id': 'errors.api.roleNotFound',
  // Only an instance from before member roles followed Discord's rule still refuses this.
  'cannot change roles of the space owner': 'errors.api.ownerRolesForbidden',
  // A 409: two writes (normally two uploads at once) raced and this one lost twice.
  'the space profile changed while saving; try again': 'errors.api.spaceProfileChanged',
  // Image uploads judge the type by extension, so an image/* the picker let through (HEIC,
  // BMP) can still be refused here.
  'unsupported image type (use jpg, png, gif, or webp)': 'settings.profile.imageTypeError',
  // The rest of every image upload's refusals (profile, space profile, space icon and banner).
  'invalid file size': 'settings.profile.imageSizeError',
  'could not read file': 'settings.profile.uploadFailed',
  'could not store image': 'settings.profile.uploadFailed',
  // Custom emoji (spaces/service_emoji.go, handler_emoji.go). "emoji images must be under
  // N KB" carries the limit and is handled by lib/emojiBulk's emojiUploadErrorText.
  'emoji names are 2-32 letters, numbers, or underscores': 'spaceEmoji.nameRule',
  'an emoji with that name already exists in this space': 'spaceEmoji.nameTaken',
  'this space has reached its custom emoji limit': 'spaceEmoji.limitReached',
  'unsupported image type (use png, jpg, gif, or webp)': 'spaceEmoji.bulk.problemType',
  'could not store emoji': 'spaceEmoji.uploadFailed',
  // A 1:1 PM (send or call) whose other account an administrator deleted.
  'this account no longer exists': 'errors.api.recipientDeleted',
  // Someone from another instance this one has blocked, and the same from the other side.
  'this instance has blocked that account': 'errors.api.recipientSuspended',
  'this account is blocked on this instance': 'errors.api.blockedOnInstance',
  // Admin account deletion (instance/account_delete_handler.go); the codes below say the same.
  "type the account's username exactly to confirm": 'errors.api.deleteConfirmMismatch',
  'this account is already being deleted': 'errors.api.deleteInProgress',
  'this account owns spaces or applications': 'errors.api.deleteBlocked',
  'that account lives on another instance': 'admin.users.deleteRefused.remote',
  // Zog login
  'email must be valid': 'errors.validation.emailInvalid',
  'email is required': 'errors.validation.emailRequired',
  'password is required': 'errors.validation.passwordRequired',
  // Zog register
  'username must be at least 2 characters': 'errors.validation.usernameMin',
  'username must be at most 32 characters': 'errors.validation.usernameMax',
  'username is required': 'errors.validation.usernameRequired',
  'password must be at least 8 characters': 'errors.validation.passwordMin8',
};

function normalizeSegment(seg: string): string {
  return seg.trim().replace(/\s+/g, ' ');
}

function translateSegment(seg: string, t: ErrorTranslateFn): string {
  const n = normalizeSegment(seg);
  const lower = n.toLowerCase();
  const key = SERVER_MESSAGE_TO_KEY[lower] ?? SERVER_MESSAGE_TO_KEY[n];
  if (key) return t(key);

  // "field: validation failed" from backend
  const colon = n.indexOf(':');
  if (colon > 0) {
    const rest = normalizeSegment(n.slice(colon + 1)).toLowerCase();
    const k2 = SERVER_MESSAGE_TO_KEY[rest];
    if (k2) return t(k2);
  }

  return n;
}

/**
 * Split combined validation messages ("a; b") into separate user-facing lines.
 */
export function splitErrorMessage(raw: string): string[] {
  return raw
    .split(/;\s*/)
    .map((s) => normalizeSegment(s))
    .filter(Boolean);
}

export function translateApiErrorMessage(raw: string, t: ErrorTranslateFn): string[] {
  const n = normalizeSegment(raw);

  if (/^failed to fetch$/i.test(n) || /networkerror when attempting to fetch resource/i.test(n)) {
    return [t('errors.network')];
  }

  const httpOnly = /^HTTP (\d{3})$/.exec(n);
  if (httpOnly) {
    const code = httpOnly[1];
    return [t('errors.api.httpStatus', { status: code })];
  }

  // The whole message first: a server sentence may itself contain "; " (the space-profile
  // 409, the federation-off hint), and split into halves it would match nothing.
  const whole = SERVER_MESSAGE_TO_KEY[n.toLowerCase()] ?? SERVER_MESSAGE_TO_KEY[n];
  if (whole) return [t(whole)];

  return splitErrorMessage(n).map((seg) => translateSegment(seg, t));
}

/** Space automod rules (messages/automod.go) → the line the composer shows. */
const AUTOMOD_RULE_KEY: Record<string, string> = {
  repeated: 'errors.api.automodRepeated',
  invite: 'errors.api.automodInvite',
  mentions: 'errors.api.automodMentions',
  words: 'errors.api.automodWords',
  links: 'errors.api.automodLinks',
};

/** Verification-level requirements the sender does not meet yet → the line the composer shows. */
const VERIFICATION_REQUIREMENT_KEY: Record<string, string> = {
  email: 'errors.api.verificationEmail',
  account_age: 'errors.api.verificationAccountAge',
  member_age: 'errors.api.verificationMemberAge',
};

/**
 * Wire codes that mean one thing whatever the message says (the email change and its
 * step-up). Looked up before the generic 429, since several of these are 429s that mean
 * something the person can act on. `invalid_password` is sent only by step-ups (sign-in
 * sends no code), so it can say "Incorrect password" rather than "Invalid email or password".
 */
const CODE_TO_KEY: Record<string, string> = {
  // Single sign-on (equinox internal/modules/sso, and the auth guards of SSO_MODE=required).
  sso_required: 'sso.errors.required',
  sso_disabled: 'sso.errors.disabled',
  sso_unavailable: 'sso.errors.unavailable',
  sso_state_invalid: 'sso.errors.state',
  sso_ticket_invalid: 'sso.errors.ticket',
  sso_wrong_account: 'sso.errors.wrongAccount',
  sso_provider_error: 'sso.errors.provider',
  sso_email_unverified: 'sso.errors.emailUnverified',
  sso_email_domain: 'sso.errors.emailDomain',
  sso_no_account: 'sso.errors.noAccount',
  sso_identity_blocked: 'sso.errors.blocked',
  sso_identity_taken: 'sso.errors.taken',
  sso_registering: 'sso.errors.registering',
  sso_already_linked: 'sso.errors.alreadyLinked',
  sso_not_linked: 'sso.errors.notLinked',
  sso_identity_mismatch: 'sso.errors.mismatch',
  sso_no_password: 'sso.errors.noPassword',
  invalid_date_of_birth: 'auth.register.errors.dobAge',
  invalid_username: 'errors.api.invalidUsername',
  username_taken: 'errors.api.usernameTaken',
  invalid_password: 'errors.api.wrongPassword',
  password_required: 'errors.validation.passwordRequired',
  totp_not_set_up: 'errors.api.totpSetupExpired',
  mfa_required: 'errors.api.mfaRequired',
  passkey_check_expired: 'errors.api.passkeyCheckExpired',
  reauth_locked: 'errors.api.reauthLocked',
  email_target_limited: 'errors.api.emailTargetLimited',
  email_unchanged: 'errors.api.emailUnchanged',
  invalid_email: 'errors.validation.emailInvalid',
  email_in_use: 'errors.api.emailInUse',
  email_change_token_invalid: 'errors.api.emailChangeTokenInvalid',
  email_change_wrong_account: 'errors.api.emailChangeWrongAccount',
  email_change_stale: 'errors.api.emailChangeStale',
  email_change_busy: 'errors.api.emailChangeBusy',
  no_pending_email_change: 'errors.api.noPendingEmailChange',
  session_required: 'errors.api.sessionRequired',
  // A 1:1 PM whose other account was deleted refuses sends and calls.
  recipient_deleted: 'errors.api.recipientDeleted',
  recipient_suspended: 'errors.api.recipientSuspended',
  // Scheduled messages (scheduled/handler.go).
  scheduled_messages_full: 'scheduled.full',
  scheduled_message_busy: 'scheduled.busy',
  invalid_send_at: 'saved.badTime',
  encryption_changed: 'scheduled.encryptionChanged',
  confirm_mismatch: 'errors.api.deleteConfirmMismatch',
  // Webhooks (spec section 12) and the string permission rule.
  invalid_avatar: 'errors.api.invalidAvatar',
  unknown_permission_bits: 'errors.api.unknownPermissionBits',
  missing_permissions: 'errors.api.missingPermission',
  room_encrypted: 'errors.api.roomEncrypted',
  unknown_webhook: 'errors.api.unknownWebhook',
  invalid_webhook_token: 'errors.api.invalidWebhookToken',
  invalid_allowed_mentions: 'errors.api.invalidAllowedMentions',
  unsupported_field: 'errors.api.unsupportedField',
  empty_message: 'errors.api.emptyMessage',
  thread_not_in_room: 'errors.api.threadNotInRoom',
  thread_locked: 'errors.api.threadLocked',
  unknown_message: 'errors.api.unknownMessage',
  // Bridges (spec sections 5 and 12).
  invalid_platform: 'errors.api.invalidPlatform',
  invalid_bridge_token: 'errors.api.invalidBridgeToken',
  unknown_bridge: 'errors.api.unknownBridge',
  unknown_puppet: 'errors.api.unknownPuppet',
  unknown_external_message: 'errors.api.unknownExternalMessage',
  external_message_conflict: 'errors.api.externalMessageConflict',
  puppet_cannot_send: 'errors.api.puppetCannotSend',
  puppet_blocked: 'errors.api.puppetBlocked',
  invalid_consent: 'errors.api.invalidConsent',
};

/** Why a bridge is not running (`bridge_inactive`'s `state_reason`, a summary's `state_reason`). */
const BRIDGE_REASON_KEY: Record<string, string> = {
  paused_by_manager: 'bridges.state.reason.paused_by_manager',
  paused_by_driver: 'bridges.state.reason.paused_by_driver',
  became_private: 'bridges.state.reason.became_private',
  driver_lost_permission: 'bridges.state.reason.driver_lost_permission',
  encrypted: 'bridges.state.reason.encrypted',
};

/** `invalid_name` (webhook names and their per-message overrides) says why in `reason`. */
const WEBHOOK_NAME_REASON_KEY: Record<string, string> = {
  empty: 'errors.api.webhookNameEmpty',
  length: 'errors.api.webhookNameLength',
  reserved: 'errors.api.webhookNameReserved',
  staff: 'errors.api.webhookNameStaff',
  role: 'errors.api.webhookNameRole',
  characters: 'errors.api.webhookNameCharacters',
};

/**
 * The account-deletion endpoints' codes. Kept out of CODE_TO_KEY because several are plain
 * words (`self`, `admin`, `remote`, `blocked`) another endpoint could one day send with a
 * different meaning; only the deletion dialog reads them, through translateAccountDeletionError.
 */
const ACCOUNT_DELETION_CODE_TO_KEY: Record<string, string> = {
  self: 'admin.users.deleteRefused.self',
  system: 'admin.users.deleteRefused.system',
  admin: 'admin.users.deleteRefused.admin',
  remote: 'admin.users.deleteRefused.remote',
  confirm_mismatch: 'errors.api.deleteConfirmMismatch',
  blocked: 'errors.api.deleteBlocked',
  in_progress: 'errors.api.deleteInProgress',
};

/**
 * translateCaughtApiError for GET .../deletion-preview and DELETE /instance/users/:id. A 500
 * that names a `stage` means a must-succeed step failed part-way; every step is idempotent,
 * so it is worded as "try again" rather than as an internal error.
 */
export function translateAccountDeletionError(err: unknown, t: ErrorTranslateFn): string[] {
  if (isApiError(err)) {
    if (err.code && Object.prototype.hasOwnProperty.call(ACCOUNT_DELETION_CODE_TO_KEY, err.code)) {
      return [t(ACCOUNT_DELETION_CODE_TO_KEY[err.code])];
    }
    if (err.status >= 500 && typeof err.body?.stage === 'string') return [t('admin.users.delete.failed')];
  }
  return translateCaughtApiError(err, t);
}

/** The server's one hierarchy refusal, worded for roles and members alike. */
const ROLE_HIERARCHY_MESSAGE = 'cannot manage a role or member at or above your own highest role';

/**
 * translateCaughtApiError for the role surfaces: the role editor and list, and giving members
 * roles. There the hierarchy refusal is about a role - giving or taking a role depends on the
 * role alone, as on Discord - so it is worded that way first. An instance from before that rule
 * sends the same message when the member outranks you, so the wording covers that too.
 */
export function translateRoleApiError(err: unknown, t: ErrorTranslateFn): string[] {
  if (err instanceof Error && normalizeSegment(err.message).toLowerCase() === ROLE_HIERARCHY_MESSAGE) {
    return [t('errors.api.roleHierarchyRole')];
  }
  return translateCaughtApiError(err, t);
}

export function translateCaughtApiError(err: unknown, t: ErrorTranslateFn): string[] {
  // A burned pending login is a 429 too, but it means "log in again", not "slow down" -
  // branch on the wire code before the status collapses it into the generic rate limit.
  if (isApiError(err) && err.code === 'mfa_too_many_attempts') {
    return [t('errors.api.mfaTooManyAttempts')];
  }
  // A space's automod / verification level refused the message: the code names the rule or
  // requirement, which is what the person can act on.
  if (isApiError(err) && err.code === 'automod_blocked') {
    const key = AUTOMOD_RULE_KEY[String(err.body?.rule ?? '')];
    const { until, notice } = err.body ?? {};
    if (key) {
      return [
        t(key),
        // One of the space's own rules may also time the sender out, and have something to say.
        ...(typeof until === 'string' ? [t('timeouts.notice', { date: formatDate(until, { dateStyle: 'medium', timeStyle: 'short' }) })] : []),
        ...(typeof notice === 'string' && notice ? [t('errors.api.automodNotice', { notice })] : []),
      ];
    }
  }
  if (isApiError(err) && err.code === 'verification_level') {
    const key = VERIFICATION_REQUIREMENT_KEY[String(err.body?.requirement ?? '')];
    if (key) return [t(key)];
  }
  if (isApiError(err) && err.code === 'ip_banned') {
    return [t('errors.api.ipBanned')];
  }
  // A moderator sent a value (not a clear) for someone else's space avatar, banner, pronouns,
  // About Me or bio: only the member sets those.
  if (isApiError(err) && err.code === 'cannot_edit_member_profile') {
    return [t('errors.api.spaceProfileNotOwn')];
  }
  if (isApiError(err) && err.code === 'invalid_name') {
    return [t(WEBHOOK_NAME_REASON_KEY[String(err.body?.reason ?? '')] ?? 'errors.api.webhookNameInvalid')];
  }
  // The room (15) or the space (200) is full; `max` says which limit was hit.
  if (isApiError(err) && err.code === 'webhook_limit') {
    const max = err.body?.max;
    return [typeof max === 'number' || typeof max === 'string' ? t('errors.api.webhookLimit', { max: String(max) }) : t('errors.api.webhookLimitNoMax')];
  }
  // A bridge that is paused or off: `state_reason` says why (a manager, the room became
  // private, the bot lost its permissions, the room is encrypted).
  if (isApiError(err) && err.code === 'bridge_inactive') {
    const reason = String(err.body?.state_reason ?? '');
    const key = BRIDGE_REASON_KEY[reason];
    return [key ? t(key) : err.body?.state === 'disabled' ? t('errors.api.bridgeDisabled') : t('errors.api.bridgePaused')];
  }
  // The room (3) or the space (20) has as many bridges as it may.
  if (isApiError(err) && err.code === 'bridge_limit') {
    const max = err.body?.max;
    return [typeof max === 'number' || typeof max === 'string' ? t('errors.api.bridgeLimit', { max: String(max) }) : t('errors.api.bridgeLimitNoMax')];
  }
  // Bridging (or resuming a bridge in) a room not everyone can see needs the acknowledgement;
  // `audience` is how many people can.
  if (isApiError(err) && err.code === 'private_room_ack_required') {
    const n = Number(err.body?.audience);
    return [Number.isFinite(n) && n > 0 ? t('errors.api.privateRoomAck', { audience: String(n) }) : t('errors.api.privateRoomAckNoCount')];
  }
  // Likewise a 429 that means "one was just sent", not "slow down".
  if (isApiError(err) && err.code === 'email_cooldown') {
    return [t('errors.api.emailCooldown')];
  }
  if (isApiError(err) && err.code && Object.prototype.hasOwnProperty.call(CODE_TO_KEY, err.code)) {
    return [t(CODE_TO_KEY[err.code])];
  }
  if (isApiError(err) && err.status === 429) {
    return [t('errors.api.rateLimited')];
  }
  if (isApiError(err)) {
    return translateApiErrorMessage(err.message, t);
  }
  if (err instanceof Error) {
    return translateApiErrorMessage(err.message, t);
  }
  return [t('errors.unknown')];
}
