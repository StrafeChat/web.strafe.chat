import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

// Serve the fixture as the app shell at a real bookmark, before the router starts.
const server = await createServer({
  logLevel: 'error', server: { host: '127.0.0.1', port: 0 },
  plugins: [{ name: 'space-link-fixture', configureServer(vite) {
    vite.middlewares.use((req, _res, next) => {
      if (req.url === '/spaces/999/rooms/13') req.url = '/scripts/fixtures/space-links.html';
      next();
    });
  } }],
});
let browser, page;
const errors = [];
try {
  await server.listen();
  const executablePath = process.env.BROWSER_PATH ||
    ['/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome'].find(existsSync);
  browser = await chromium.launch({ executablePath });
  page = await browser.newPage();
  const requests = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('console', (m) => {
    if (m.type() === 'error' && !m.location().url.endsWith('/fixture-api/rooms/25/thread')) errors.push(m.text());
  });
  const origin = server.resolvedUrls.local[0];
  let releaseLookup;
  const lookup = new Promise((resolve) => { releaseLookup = resolve; });
  await page.route('**/fixture-api/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    requests.push(path);
    if (path.endsWith('/rooms/25/thread')) {
      await lookup;
      await route.fulfill({ status: 404, json: { error: 'Not found' } });
    } else await route.fulfill({ json: [] });
  });

  await page.goto(new URL('spaces/999/rooms/13', origin).href, { waitUntil: 'commit' });
  page.setDefaultTimeout(15000);
  const title = page.getByRole('heading', { name: "Can't open this link" });
  await page.getByRole('status').waitFor({ timeout: 90000 });
  assert.equal(await title.count(), 0, 'not found must wait for membership hydration');
  await page.getByRole('button', { name: 'Deliver READY' }).click();
  await title.waitFor();
  assert.match(page.url(), /\/spaces\/999\/rooms\/13$/);
  assert.ok(!requests.some((url) => url.includes('/spaces/999/')));
  const unavailable = page.getByText('This destination doesn’t exist, or you don’t have access to it.');
  await unavailable.waitFor();

  await page.getByRole('link', { name: 'Visible bookmark' }).click();
  const visible = page.getByRole('heading', { name: 'Visible links', level: 2 });
  await visible.waitFor();
  await page.getByRole('link', { name: 'Restricted bookmark' }).click();
  await unavailable.waitFor();
  assert.equal(await page.getByText('Secret name').count(), 0);
  assert.ok(!requests.some((url) => url.includes('/rooms/21/')));
  await Promise.all([
    page.waitForRequest((req) => req.url().endsWith('/rooms/25/thread')),
    page.getByRole('link', { name: 'Unlisted bookmark' }).click(),
  ]);
  await page.getByRole('status').waitFor();
  assert.equal(await title.count(), 0, 'wait for an archived thread lookup');
  releaseLookup();
  await unavailable.waitFor();
  await page.getByRole('link', { name: 'Go home' }).click();
  await page.getByRole('heading', { name: 'Home' }).waitFor();
  await page.goBack();
  assert.match(page.url(), /\/spaces\/11\/rooms\/25$/);
  assert.deepEqual(errors, []);
  console.log('Space links: hydration, visible, restricted, missing, home and back passed.');
} catch (error) {
  if (page) console.error(page.url(), (await page.locator('body').innerText()).slice(0, 1000));
  throw error;
} finally {
  if (errors.length) console.error(errors.slice(0, 3));
  await browser?.close();
  await server.close();
}
