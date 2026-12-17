import assert from 'node:assert/strict';
import { existsSync, mkdirSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';
const server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0 } });
const executablePath = process.env.BROWSER_PATH || ['/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome'].find(existsSync);
let browser;
const failures = [];
const errors = [];
let botPublic = true;
try {
  await server.listen();
  browser = await chromium.launch({ executablePath, headless: true });
  const page = await browser.newPage({ viewport: { width: 1100, height: 1000 } });
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  page.on('pageerror', (error) => errors.push(error.message));
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.includes('/v1/emoji/')) return route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg"/>' });
    if (!url.pathname.startsWith('/fixture-api')) return route.continue();
    let data = [];
    if (url.pathname.endsWith('/public')) data = { id: '8', name: 'Helper', has_bot: true, bot_public: botPublic };
    if (url.pathname.includes('/spaces/invites/')) data = { space: { id: 'support', name: 'Helper Support', name_acronym: 'HS', banner: '/avatars/default/0.png', icon: '/avatars/default/0.png', max_members: 100 }, inviter: { display_name: 'Tester' } };
    return route.fulfill({ json: data });
  });
  await page.goto(new URL('scripts/fixtures/profile-bios.html?mode=chrome', server.resolvedUrls.local[0]).href);
  await page.evaluate(async () => {
    const { setInstance } = await import('/src/stores/instance.ts');
    setInstance({ federationEnabled: true, domain: 'identity.example', publicDomain: 'chat.example' });
  });
  await page.locator('#open-bot-profile').click();
  const modal = page.getByRole('dialog');
  await modal.getByText('Helper Support', { exact: true }).waitFor();
  await modal.getByText('@chat.example', { exact: true }).waitFor();
  assert.deepEqual(await page.evaluate(async () => {
    const { profileDomain, setInstance } = await import('/src/stores/instance.ts');
    const { localServer } = await import('/src/stores/federationIds.ts');
    const { publicWebDomain } = await import('/src/lib/instanceDomain.ts');
    const result = [profileDomain(), profileDomain('identity.example'), profileDomain('remote.example'), localServer(), publicWebDomain('https://chat.example/path'), publicWebDomain('javascript:alert(1)')];
    setInstance('publicDomain', '');
    result.push(profileDomain());
    setInstance('publicDomain', 'chat.example');
    return result;
  }), ['chat.example', 'chat.example', 'remote.example', 'identity.example', 'chat.example', '', 'identity.example']);

  assert.equal(await modal.locator('[data-compact-invite] button').evaluate((el) => getComputedStyle(el).textAlign), 'center', 'Invite button labels stay centered independently of profile text alignment');

  const height = await modal.getByRole('heading', { name: 'Helper Support', exact: true }).evaluate((heading) => {
    let node = heading;
    while (node.parentElement && !node.classList.contains('border')) node = node.parentElement;
    return node.getBoundingClientRect().height;
  });
  if (height > 120) failures.push(`About Me invite is ${height}px tall (expected compact, <=120px)`);
  if (await modal.getByRole('button', { name: 'Add to Space', exact: true }).count() !== 1) failures.push('Full bot profile has no Add to Space button');
  assert(await page.locator('#chat-invite').getByRole('heading', { name: 'Helper Support', exact: true }).evaluate((el) => el.closest('.border').getBoundingClientRect().height > 200), 'Chat invite cards keep their full layout');
  if (!failures.length) {
    await modal.getByRole('button', { name: 'Add to Space', exact: true }).click();
    assert.equal(await page.locator('#install-request').textContent(), '8', 'Bot action uses the existing in-app installer');
    assert.equal(await page.getByRole('dialog').count(), 0);
    await page.locator('#open-person-profile').click();
    assert.equal(await page.getByRole('dialog').getByRole('button', { name: 'Add to Space', exact: true }).count(), 0, 'Bot lookup cannot leave an install button on a human profile');
  }
  await page.keyboard.press('Escape');
  const radii = [];
  for (const corner of ['sharp', 'soft', 'round']) {
    await page.locator(`#corner-${corner}`).click();
    await page.locator('#reaction-row button').first().evaluate((el) => Promise.all(el.getAnimations().map((animation) => animation.finished)));
    const buttons = await page.locator('#reaction-row button').evaluateAll((buttons) => buttons.map((el) => getComputedStyle(el).borderTopLeftRadius));
    assert.equal(new Set(buttons).size, 1, 'Existing and add-reaction buttons share their corner style');
    radii.push(buttons[0]);
  }
  if (new Set(radii).size !== 3) failures.push(`Reaction radii ignore corner settings: ${radii.join(', ')}`);
  const shapes = await page.locator('[data-status-sample]').evaluateAll((samples) => samples.slice(0, 4).map((sample) => sample.querySelector('svg')?.innerHTML ?? 'solid color'));
  if (new Set(shapes).size !== 4) failures.push('User statuses use indistinguishable solid-color circles');
  assert.equal(await page.locator('[data-status-sample="offline"] svg').innerHTML(), await page.locator('[data-status-sample="invisible"] svg').innerHTML(), 'Invisible uses the same ring as offline');
  const measureBadges = () => page.locator('[data-badge-avatar]').evaluateAll((hosts) => hosts.map((host) => {
    const avatar = host.firstElementChild.getBoundingClientRect();
    const badge = host.querySelector('.presence-badge').getBoundingClientRect();
    const r = avatar.width / 2;
    const dx = badge.left + badge.width / 2 - (avatar.left + r);
    const dy = badge.top + badge.height / 2 - (avatar.top + r);
    return { px: Number(host.dataset.badgeAvatar), r, dx, dy, size: badge.width, square: Math.abs(badge.width - badge.height), mask: getComputedStyle(host.firstElementChild).maskImage };
  }));
  const badges = await measureBadges();
  assert.equal(badges.length, 16);
  for (const b of badges) {
    // Discord's geometry: the badge centre sits on the avatar's circle, at 45 degrees.
    if (Math.abs(Math.hypot(b.dx, b.dy) - b.r) > 1 || Math.abs(b.dx - b.dy) > 0.5 || b.dx <= 0) failures.push(`${b.px}px avatar: badge is off the avatar's edge (${b.dx.toFixed(1)}, ${b.dy.toFixed(1)}, r ${b.r})`);
    const share = b.size / b.px;
    if (share < 0.18 || share > 0.38 || b.square > 0.5) failures.push(`${b.px}px avatar: badge is ${b.size.toFixed(1)}px (${(share * 100).toFixed(0)}%)`);
    if (!b.mask.includes('radial-gradient')) failures.push(`${b.px}px avatar has no notch around its badge`);
  }
  const sizeOf = (px) => badges.find((b) => b.px === px).size;
  assert(sizeOf(24) < sizeOf(32) && sizeOf(32) < sizeOf(80) && sizeOf(80) < sizeOf(112), 'Badges grow with the avatar');
  await page.evaluate(() => { document.documentElement.dir = 'rtl'; });
  for (const b of await measureBadges()) if (!(b.dx < 0 && Math.abs(Math.hypot(b.dx, b.dy) - b.r) <= 1)) failures.push(`${b.px}px avatar: badge does not mirror in right-to-left layouts`);
  await page.evaluate(() => { document.documentElement.dir = 'ltr'; });
  if (process.env.PROFILE_CHROME_SCREENSHOTS) {
    mkdirSync(process.env.PROFILE_CHROME_SCREENSHOTS, { recursive: true });
    await page.locator('#badge-grid').screenshot({ path: `${process.env.PROFILE_CHROME_SCREENSHOTS}/presence-badges.png` });
  }
  botPublic = false;
  await Promise.all([page.waitForResponse((response) => response.url().endsWith('/applications/8/public')), page.locator('#open-bot-profile').click()]);
  assert.equal(await modal.getByRole('button', { name: 'Add to Space', exact: true }).count(), 0, 'Private bots have no public install action');
  await page.keyboard.press('Escape');
  botPublic = true;
  await page.locator('#corner-soft').click();
  if (process.env.PROFILE_CHROME_SCREENSHOTS) {
    mkdirSync(process.env.PROFILE_CHROME_SCREENSHOTS, { recursive: true });
    await page.screenshot({ path: `${process.env.PROFILE_CHROME_SCREENSHOTS}/profile-status-shapes.png` });
  }
  for (const width of [1100, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    await page.locator('#open-bot-profile').click();
    await modal.getByRole('button', { name: 'Add to Space', exact: true }).waitFor();
    await page.waitForTimeout(250);
    const labelAlignment = await modal.locator('[data-compact-invite] button').evaluate((el) => {
      const box = el.getBoundingClientRect();
      const text = document.createRange(); text.selectNodeContents(el);
      const label = text.getBoundingClientRect();
      return Math.abs((box.left + box.right) / 2 - (label.left + label.right) / 2);
    });
    assert(labelAlignment < 1, 'Compact invite text is horizontally centered');
    assert(await modal.evaluate((el) => el.scrollWidth <= el.clientWidth), 'Bot actions and invite previews fit the profile');
    assert(await modal.locator('[data-compact-invite]').evaluate((el) => el.getBoundingClientRect().height <= 100), 'About Me invites stay small on phones and desktop');
    if (process.env.PROFILE_CHROME_SCREENSHOTS) await page.screenshot({ path: `${process.env.PROFILE_CHROME_SCREENSHOTS}/profile-chrome-${width}.png` });
    await page.keyboard.press('Escape');
  }
  await page.goto(new URL('scripts/fixtures/profile-bios.html?mode=rail', server.resolvedUrls.local[0]).href);
  for (const dir of ['ltr', 'rtl']) {
    await page.evaluate((dir) => { document.documentElement.dir = dir; }, dir);
    const pm = page.locator('a[href="/rooms/rail-1"]');
    await pm.waitFor();
    const masks = await pm.evaluate((el) => [...el.children].map((child) => ({ text: child.textContent, presence: child.classList.contains('presence-badge'), mask: getComputedStyle(child).maskImage })));
    assert(masks[0].mask.includes('radial-gradient'), 'PM avatar keeps its presence notch');
    const unread = masks.find((child) => child.text === '1');
    assert.equal(unread?.mask, 'none', `${dir}: PM unread count must not receive the avatar cutout`);
    const group = page.locator('a[href="/rooms/rail-2"]');
    assert.equal(await group.locator('.presence-badge').count(), 0, 'Group PMs have no individual presence');
    assert.equal(await group.locator('span').last().evaluate((el) => getComputedStyle(el).maskImage), 'none');
    if (process.env.PROFILE_CHROME_SCREENSHOTS) await page.locator('aside').screenshot({ path: `${process.env.PROFILE_CHROME_SCREENSHOTS}/unread-rail-${dir}.png` });
  }
  await page.locator('#clear-rail').click();
  assert.equal(await page.locator('a[href="/rooms/rail-1"]').count(), 0, 'Read PMs leave the unread rail');
  assert.deepEqual(errors, []);
  assert.deepEqual(failures, []);
  console.log('Profile chrome: compact About Me invites, bot install action, reaction corners and status shapes passed.');
} finally {
  await browser?.close();
  await server.close();
}
