import assert from 'node:assert/strict';
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

// Use a real room URL, but no real instance, account or data. Mount the actual menus
// via the actual room/space/member/message components, not a surrogate item list.
const server = await createServer({
  logLevel: 'error', cacheDir: 'node_modules/.vite-menu-entry-points', server: { host: '127.0.0.1', port: 0, hmr: false },
  plugins: [{ name: 'menu-entry-fixture', configureServer(vite) {
    vite.middlewares.use((req, _res, next) => {
      if (req.url?.startsWith('/spaces/99/rooms/10')) req.url = '/scripts/fixtures/menu-entry-points.html';
      next();
    });
  } }],
});
const executablePath = process.env.BROWSER_PATH ||
  ['/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome'].find(existsSync);
const screenshotDir = process.env.MENU_SCREENSHOT_DIR;
if (screenshotDir) mkdirSync(screenshotDir, { recursive: true });
let browser;
const errors = [];

async function setup(viewport, { mobile = false, restricted = false } = {}) {
  const page = await browser.newPage({ viewport, hasTouch: mobile, isMobile: mobile, deviceScaleFactor: 1 });
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(`${m.text()} (${m.location().url})`); });
  await page.route('**/fixture-api/**', async route => {
    const path = new URL(route.request().url()).pathname;
    await route.fulfill({ json: path.endsWith('/commands') ? { bots: [] } : [] });
  });
  const url = new URL('spaces/99/rooms/10', server.resolvedUrls.local[0]);
  if (restricted) url.searchParams.set('restricted', '1');
  await page.goto(url.href, { waitUntil: 'domcontentloaded', timeout: 90000 });
  page.setDefaultTimeout(15000);
  await page.locator('[data-msg-id="1004"]').waitFor({ timeout: 90000 });
  return page;
}
const menu = page => page.locator('#context-menu-portal');
const menuItems = page => menu(page).locator('button[role^="menuitem"]');
const screenshot = async (page, file) => {
  if (screenshotDir) await page.screenshot({ path: join(screenshotDir, file), animations: 'disabled' });
};
async function assertMenu(page, last) {
  await menu(page).waitFor();
  assert.match((await menuItems(page).last().innerText()).trim(), last);
  assert.ok(await menuItems(page).count() > 0);
  // A single shared action menu, not two overlapping portals.
  assert.equal(await menu(page).count(), 1);
}
async function dismiss(page) {
  await page.keyboard.press('Escape');
  await menu(page).waitFor({ state: 'hidden' });
}
try {
  await server.listen();
  browser = await chromium.launch({ executablePath });
  const page = await setup({ width: 1440, height: 900 });
  const ownMessage = page.locator('[data-msg-id="1005"]');
  const message = page.locator('[data-msg-id="1004"]');
  await message.getByText('Looks great. Let’s keep the discussion in #design so we can find everything.', { exact: true }).click({ button: 'right' });
  await assertMenu(page, /Copy message ID/i);
  assert.equal(await menu(page).getByRole('menuitem', { name: 'Reply', exact: true }).count(), 1);
  assert.equal(await menu(page).getByRole('menuitem', { name: 'Edit message', exact: true }).count(), 0);
  assert.equal(await menu(page).getByRole('menuitem', { name: 'Delete message', exact: true }).count(), 1);
  await screenshot(page, 'entry-message-desktop.png');
  await menu(page).getByRole('menuitem', { name: 'Reply', exact: true }).click();
  assert.equal(await page.getByRole('status').innerText(), 'Replying to 1004');
  await menu(page).waitFor({ state: 'hidden' });
  await ownMessage.getByText('Agreed. Thanks, everyone!', { exact: true }).click({ button: 'right' });
  await menu(page).getByRole('menuitem', { name: 'Edit message', exact: true }).waitFor();
  await dismiss(page);

  const member = page.locator('#fixture-members .app-member-row').filter({ hasText: 'Leo' });
  await member.click({ button: 'right' });
  await assertMenu(page, /Copy User ID/i);
  assert.equal(await menu(page).getByRole('menuitem', { name: 'Kick member', exact: true }).count(), 1);
  assert.equal(await menu(page).getByRole('menuitem', { name: 'Ban member', exact: true }).count(), 1);
  await screenshot(page, 'entry-member-desktop.png');
  await dismiss(page);
  await page.locator('#fixture-members .app-member-row').filter({ hasText: 'Maya Chen' }).click({ button: 'right' });
  await assertMenu(page, /Copy User ID/i);
  assert.equal(await menu(page).getByRole('menuitem', { name: /Kick member|Ban member/ }).count(), 0);
  await dismiss(page);

  const room = page.locator('a[href="/spaces/99/rooms/10"]');
  const roomLink = room.locator('span').filter({ hasText: /^general$/ }).first();
  // Right-click the label (not its separate invite/settings hover controls).
  await roomLink.click({ button: 'right' });
  await assertMenu(page, /Copy room ID/i);
  assert.equal(await menu(page).getByRole('menuitem', { name: 'Delete room', exact: true }).count(), 1);
  await screenshot(page, 'entry-room-desktop.png');
  await dismiss(page);
  const spaceHeader = page.locator('#space-header-menu-trigger');
  await spaceHeader.click();
  await assertMenu(page, /Copy space ID/i);
  await screenshot(page, 'entry-space-dropdown.png');
  const rect = await menu(page).boundingBox();
  assert.ok(rect && rect.x >= 0 && rect.x + rect.width <= 1440 && rect.y >= 0 && rect.y + rect.height <= 900);
  await dismiss(page);
  assert.equal(await spaceHeader.evaluate(el => el === document.activeElement), true);
  await page.locator('[data-space-drop-id="99"]').click({ button: 'right' });
  await assertMenu(page, /Copy space ID/i);
  await screenshot(page, 'entry-space-rail.png');
  await dismiss(page);

  await page.getByRole('button', { name: 'Notification settings' }).click();
  const mode = menu(page).getByRole('menuitemradio', { name: 'Only @mentions', exact: true });
  await mode.click();
  await menu(page).locator('[role=menuitemradio][aria-checked=true]').filter({ hasText: 'Only @mentions' }).waitFor();
  await screenshot(page, 'entry-room-notify.png');
  await dismiss(page);
  await page.close();

  const limited = await setup({ width: 1440, height: 900 }, { restricted: true });
  await limited.locator('[data-msg-id="1004"]').getByText('Looks great. Let’s keep the discussion in #design so we can find everything.', { exact: true }).click({ button: 'right' });
  await assertMenu(limited, /Copy message ID/i);
  assert.equal(await menu(limited).getByRole('menuitem', { name: /Delete message|Pin message|Add reaction/ }).count(), 0);
  await dismiss(limited);
  await limited.locator('a[href="/spaces/99/rooms/10"] span').filter({ hasText: /^general$/ }).first().click({ button: 'right' });
  await assertMenu(limited, /Copy room ID/i);
  assert.equal(await menu(limited).getByRole('menuitem', { name: 'Delete room', exact: true }).count(), 0);
  await limited.close();

  const mobile = await setup({ width: 390, height: 844 }, { mobile: true });
  await mobile.locator('[data-msg-id="1004"]').getByText('Looks great. Let’s keep the discussion in #design so we can find everything.', { exact: true }).click({ button: 'right' });
  await assertMenu(mobile, /Copy message ID/i);
  assert.ok(await menu(mobile).getByRole('button', { name: /^React with / }).count() > 0, 'Phone message sheet retains quick reactions');
  const sheet = await menu(mobile).boundingBox();
  assert.ok(sheet && sheet.x >= 0 && sheet.x + sheet.width <= 391 && sheet.y > 0);
  await screenshot(mobile, 'entry-message-mobile.png');
  await dismiss(mobile);
  await mobile.getByRole('button', { name: /general/ }).first().click();
  const notify = menu(mobile).getByRole('menuitem', { name: 'Notification settings', exact: true });
  await notify.click();
  await menu(mobile).getByRole('menuitemradio', { name: 'All messages', exact: true }).waitFor();
  await screenshot(mobile, 'entry-room-submenu-mobile.png');
  await menu(mobile).getByRole('menuitem', { name: 'Back', exact: true }).click();
  await notify.waitFor();
  await dismiss(mobile);
  await mobile.close();
  assert.deepEqual(errors, []);
  console.log('Menu entry points: real messages, members, room, space, notifications, permissions and mobile submenu passed.');
} finally {
  if (errors.length) console.error(errors.slice(0, 5));
  await browser?.close();
  await server.close();
}
