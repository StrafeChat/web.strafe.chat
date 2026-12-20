import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

const server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0 } });
const executablePath =
  process.env.BROWSER_PATH ||
  ['/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome'].find(existsSync);
let browser;
const errors = [];

try {
  await server.listen();
  browser = await chromium.launch({ executablePath, headless: true });
  const page = await browser.newPage();
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  page.on('pageerror', (error) => errors.push(error.message));

  await page.goto(new URL('scripts/fixtures/event-merge.html', server.resolvedUrls.local[0]).href);
  const text = await page.locator('#result').textContent({ timeout: 15000 });
  const parsed = JSON.parse(text || '{}');
  assert.deepEqual(errors, [], `Browser errors: ${errors.join('; ')}`);
  assert.equal(parsed.ok, true, `Event merge failures: ${(parsed.failures || []).join('; ')}`);
  console.log('Event merge checks passed: monotonic previews, partial/stale ACKs, stale edits, delete tombstones, and READY reconciliation.');
} finally {
  await browser?.close();
  await server.close();
}
