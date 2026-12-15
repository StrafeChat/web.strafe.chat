import type { SpaceRoom } from '../api/spaces';
import { botInstallFromUrl, openBotInstall } from '../stores/botInstall';
import { isExternalLink, requestOpenExternalLink } from '../stores/externalLink';
import { requestNavigate } from './notifications';
import { openRoomLink } from './openRoomLink';
import { roomLinkFromUrl } from './roomLinks';

/**
 * Open a link room's URL (Fluxer's link channels): a link to a room or message opens it in
 * the app, any other link on this instance (an invite, a page) navigates to it, and anything
 * else goes through the usual "you are leaving" prompt for external links.
 */
export function openLinkRoom(room: Pick<SpaceRoom, 'link_url'>): void {
  const url = room.link_url;
  if (!url) return;
  const roomLink = roomLinkFromUrl(url);
  if (roomLink) {
    void openRoomLink(roomLink);
    return;
  }
  const install = botInstallFromUrl(url);
  if (install) {
    openBotInstall(install);
    return;
  }
  if (!isExternalLink(url)) {
    try {
      const u = new URL(url, window.location.href);
      requestNavigate(`${u.pathname}${u.search}${u.hash}`);
      return;
    } catch {
      /* fall through to the external prompt */
    }
  }
  requestOpenExternalLink(url);
}
