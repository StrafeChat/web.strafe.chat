import { createSignal } from 'solid-js';
import { authorizeUrl, type AuthorizeUrlOptions } from '../api/developers';
import { openAppWindow } from '../lib/openWindow';
import { isThisInstanceUrl } from '../lib/roomLinks';
import { toWire } from '../lib/permBits';
import { homeUserId } from './federationIds';
import { isRemoteUser } from './instance';

/**
 * Adding a bot to a space, inside the app (Discord's in-client "Add App"): a dialog over
 * whatever is open, instead of the consent page in a new tab or a window of its own. The
 * profile's "Add to Space", the user menu, Discover, Settings → Developers and every bot install
 * link clicked in the app open it. The consent page (`/oauth2/authorize`) stays for links
 * followed from outside the app and for applications that sign people in (a redirect, other
 * scopes), which have to leave for the application's own site anyway.
 */
export interface BotInstallRequest {
  /** The application's client id (also its bot's user id), `id@domain` for one that lives on
   * another instance. */
  clientId: string;
  /** The permissions the link asks for, as the wire's decimal string. */
  permissions?: string;
  /** A space the link names, picked first. */
  spaceId?: string;
  /** The link pins that space (`disable_space_select=true`). */
  lockSpace?: boolean;
  /** Space settings going over what a bot already there may do. */
  review?: boolean;
  /** After it was added, or its permissions were saved. */
  onDone?: () => void;
}

/**
 * The client id to add a bot by, from its account as this client shows it. A bot's user id is
 * its application's client id on its own instance; here a bot from elsewhere has a local id,
 * so it is named by the id its home knows and that home.
 */
export function botClientId(bot: { userId: string; originId?: string; homeDomain?: string }): string {
  if (!isRemoteUser({ home_domain: bot.homeDomain })) return bot.userId;
  return `${bot.originId || homeUserId(bot.userId) || bot.userId}@${bot.homeDomain}`;
}

const [request, setRequest] = createSignal<BotInstallRequest | null>(null);

/** The install the dialog is showing, if any. */
export const botInstallRequest = request;

export function openBotInstall(r: BotInstallRequest): void {
  setRequest({ ...r });
}

export function closeBotInstall(): void {
  setRequest(null);
}

/** Only the bot scope and nowhere to send the person afterwards: an install the dialog can do. */
function isPlainInstall(scopes: string[], redirectUri: string | null | undefined): boolean {
  return !redirectUri && scopes.length === 1 && scopes[0] === 'bot';
}

/** Open the consent flow for these options: the in-app dialog for a plain bot install, the
 * consent page (a tab, or the desktop app's popup) for anything that signs the person in. */
export function openAuthorize(opts: AuthorizeUrlOptions): void {
  if (isPlainInstall(opts.scopes, opts.redirectUri)) {
    openBotInstall({ clientId: opts.clientId, permissions: opts.permissions !== undefined ? toWire(opts.permissions) : undefined, spaceId: opts.spaceId });
    return;
  }
  openAppWindow(authorizeUrl(opts));
}

/**
 * A link to this instance's consent page that only installs a bot, as the dialog's request.
 * Null for anything else - another instance's page (its bots are added there), or an
 * application that signs people in.
 */
export function botInstallFromUrl(href: string): BotInstallRequest | null {
  let u: URL;
  try {
    u = new URL(href.trim(), typeof window !== 'undefined' ? window.location.href : undefined);
  } catch {
    return null;
  }
  if (u.pathname.replace(/\/+$/, '') !== '/oauth2/authorize' || !isThisInstanceUrl(u)) return null;
  const q = u.searchParams;
  const clientId = q.get('client_id')?.trim() ?? '';
  if (!/^\d{1,20}(@[A-Za-z0-9.-]+(:\d{1,5})?)?$/.test(clientId)) return null;
  const scopes = (q.get('scope') ?? '').split(/[\s+]+/).filter(Boolean);
  if (!isPlainInstall(scopes, q.get('redirect_uri'))) return null;
  const permissions = q.get('permissions')?.trim();
  const spaceId = q.get('space_id')?.trim();
  return {
    clientId,
    permissions: permissions && /^\d{1,20}$/.test(permissions) ? permissions : undefined,
    spaceId: spaceId && /^\d{1,20}$/.test(spaceId) ? spaceId : undefined,
    lockSpace: q.get('disable_space_select') === 'true' || undefined,
  };
}
