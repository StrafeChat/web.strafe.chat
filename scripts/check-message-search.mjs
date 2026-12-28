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

  const requests = [];
  await page.route('**/spaces/99/messages/search?*', async (route) => {
    const params = new URL(route.request().url()).searchParams;
    requests.push(params);
    if (params.get('q') === 'absent') {
      await route.fulfill({ json: { messages: [], encrypted_rooms: 1, rooms_searched: 1 } });
      return;
    }
    if (params.get('q') === 'sparse') {
      await route.fulfill({ json: {
        messages: [], encrypted_rooms: 1, rooms_searched: 1,
        next_before_id: params.has('before') ? undefined : '150',
      } });
      return;
    }
    const rows = Array.from({ length: 32 }, (_, i) => 164 - i * 2)
      .filter((id) => !params.has('before') || id < Number(params.get('before')));
    const ids = params.has('in') ? [] : rows.slice(0, 25);
    await route.fulfill({ json: {
      messages: ids.map((id) => ({
        id: String(id), room_id: '10', sender_id: '7', plaintext: `match ${id}`,
        created_at: new Date(id * 1000).toISOString(),
      })),
      encrypted_rooms: 1, rooms_searched: 1,
      next_before_id: ids.length === 25 ? String(ids.at(-1)) : undefined,
    } });
  });
  await page.goto(new URL('scripts/fixtures/message-search.html', server.resolvedUrls.local[0]).href);
  page.setDefaultTimeout(8000);
  const input = page.locator('#room-message-search');
  await input.fill('match');
  await input.press('Enter');
  const hits = page.locator('section [role="button"]');
  await hits.first().waitFor({ timeout: 15000 });
  const more = page.getByRole('button', { name: 'Load more results' });
  const resultIds = async () => (await hits.allTextContents()).map((text) => Number(/match (\d+)/.exec(text)?.[1]));
  async function submit() {
    await Promise.all([
      page.waitForResponse((res) => res.url().includes('/spaces/99/messages/search?'), { timeout: 5000 }),
      input.press('Enter'),
    ]);
    return requests.at(-1);
  }

  // Server hits are even, locally decrypted hits odd. Neither side may skip
  // results displaced by the other side when the merged page fills.
  await more.click();
  await hits.nth(49).waitFor();
  await more.click();
  await hits.nth(63).waitFor();
  assert.deepEqual(await resultIds(), Array.from({ length: 64 }, (_, i) => 164 - i));
  assert.deepEqual(requests.map((p) => p.get('before')), [null, '140', '115']);
  assert.equal(await more.count(), 0);

  for (const [prefix, label, id] of [['Team', 'Team updates', '10'], ['planning', 'Support', '12']]) {
    await input.fill('in:' + prefix);
    await page.getByRole('option').filter({ hasText: label }).click();
    await page.mouse.move(0, 0);
    const params = await submit();
    assert.equal(params.get('in'), id);
    assert.equal(params.has('q'), false);
  }
  await input.fill('in:Team updates release');
  const typed = await submit();
  assert.equal(typed.get('in'), '10');
  assert.equal(typed.get('q'), 'release');

  // Typing does not implicitly select the first suggestion. One Enter submits all
  // completed operators and dismisses the dropdown, even with no trailing space.
  await input.fill('release ');
  await input.pressSequentially('from: rea');
  await page.getByRole('option', { name: /The Reader/ }).waitFor();
  await input.pressSequentially('der has:link');
  const filtered = await submit();
  assert.equal(filtered.get('q'), 'release');
  assert.equal(filtered.get('from'), '7');
  assert.equal(filtered.get('has'), 'link');
  assert.equal(await page.getByRole('listbox').count(), 0);

  // Deliberate keyboard completion still works; after accepting, Enter searches.
  await input.fill('mentions: rea');
  await input.press('ArrowDown');
  await input.press('Enter');
  assert.equal(await input.inputValue(), 'mentions:reader ');
  assert.equal((await submit()).get('mentions'), '7');

  // A completion in the middle must replace the entire value without joining or
  // consuming the following filter, even with spacing after the colon.
  await input.fill('has:  imagx in:Team updates');
  await input.press('Home');
  for (let i = 0; i < 'has:  im'.length; i++) await input.press('ArrowRight');
  await page.getByRole('option', { name: 'image', exact: true }).click();
  assert.equal(await input.inputValue(), 'has:image in:Team updates');
  const combined = await submit();
  assert.equal(combined.get('has'), 'image');
  assert.equal(combined.get('in'), '10');

  await input.fill('has:link other');
  await page.getByRole('option', { name: /Add search filters/i }).click();
  await page.getByRole('option', { name: /Includes a specific type of data/i }).click();
  assert.equal(await input.inputValue(), 'other has:');
  await page.getByRole('option', { name: 'file', exact: true }).click();
  assert.equal((await submit()).get('has'), 'file');

  await input.fill('absent');
  await submit();
  await page.getByText('0 Results', { exact: true }).waitFor();
  assert.equal(await more.count(), 0);

  const n = requests.length;
  await input.fill('in:planning release');
  await input.press('Enter');
  await page.getByText(/Several rooms have this name/).waitFor({ timeout: 5000 });
  assert.equal(requests.length, n);

  // A server response without a cursor must not truncate a local-only search.
  await input.fill('in:Local match');
  await submit();
  await more.click();
  await hits.nth(31).waitFor();
  assert.deepEqual(await resultIds(), Array.from({ length: 32 }, (_, i) => 163 - i * 2));
  assert.equal(await more.count(), 0);
  // A scan boundary newer than some local hits holds them for the next page.
  await input.fill('sparse');
  await page.mouse.move(0, 0);
  await submit();
  await hits.nth(6).waitFor();
  await page.getByRole('heading', { name: 'Local' }).waitFor();
  assert.deepEqual(await resultIds(), [163, 161, 159, 157, 155, 153, 151]);
  await more.click();
  await hits.nth(31).waitFor();
  assert.equal(requests.at(-1).get('before'), '150');
  assert.deepEqual(await resultIds(), Array.from({ length: 32 }, (_, i) => 163 - i * 2));
  assert.deepEqual(errors, []);
  console.log('Message search checks passed.');
} finally {
  if (errors.length) console.error(errors.slice(0, 3));
  await browser?.close();
  await server.close();
}
