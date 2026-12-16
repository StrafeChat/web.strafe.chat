import assert from 'node:assert/strict';
import { existsSync, mkdirSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

const executablePath = process.env.BROWSER_PATH || ['/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome'].find(existsSync);
const server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0 } });
let browser;
const errors = [];
const leaks = [];
const writes = [];
const rich = '# Hello\n\nFirst line\nSecond line\n\n**Bold** and *italic* with <mark>highlight</mark>, H<sub>2</sub>O and x<sup>2</sup>.\n\n- One\n- Two\n\n| Feature | Status |\n| --- | --- |\n| Markdown | Ready |\n\n<details><summary>More about me</summary>\n\nMore text\n</details>\n\nInline $x^2$ and \\(y^2\\).\n\n$$\\frac{a}{b} = c$$\n\n```math\nE=mc^2\n```\n\n```js\nconst price = "$5";\n```';
const user = { id: '7', username: 'tester', display_name: 'Tester', bio: '' };
const bot = { id: '8', username: 'helper', display_name: 'Helper', bot: true, bio: '' };
const application = { id: '8', client_id: '8', owner_id: '7', name: 'Bio test app', description: '', icon: '', redirect_uris: [], has_bot: true, bot_user_id: '8', bot_public: true, bot };
async function fixture(mode, width = 1100, manyMutuals = false) {
  const page = await browser.newPage({ viewport: { width, height: 1000 } });
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  page.on('pageerror', (err) => { errors.push(err.message); console.error(err.message); });
  await page.route('**/*', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.hostname === 'tracker.invalid') { leaks.push(req.url()); return route.abort(); }
    if (url.pathname.includes('/v1/emoji/') || url.pathname.startsWith('/fixture-cdn/')) return route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"><circle cx="12" cy="12" r="10" fill="#fac440"/></svg>' });
    if (!url.pathname.startsWith('/fixture-api')) return route.continue();
    let data = [];
    if (manyMutuals && url.pathname.endsWith('/mutuals')) data = { friends: Array.from({ length: 200 }, (_, i) => `friend-${i}`), spaces: Array.from({ length: 30 }, (_, i) => `space-${i}`) };
    if (url.pathname.endsWith('/users/@me')) data = user;
    if (url.pathname.endsWith('/applications')) data = [application];
    if (url.pathname.endsWith('/applications/8')) data = application;
    if (req.method() === 'PATCH') {
      const body = req.postDataJSON(); writes.push({ path: url.pathname, body });
      data = { ...(url.pathname.endsWith('/bot') ? bot : user), ...body };
    }
    return route.fulfill({ json: data });
  });
  await page.goto(new URL(`scripts/fixtures/profile-bios.html?mode=${mode}${manyMutuals ? '&many-mutuals=1' : ''}`, server.resolvedUrls.local[0]).href);
  return page;
}
try {
  await server.listen();
  browser = await chromium.launch({ executablePath, headless: true });
  const page = await fixture('editor');
  const editor = page.locator('[data-bio-editor] textarea');
  await editor.fill(rich);
  await page.waitForFunction(() => document.querySelectorAll('[data-bio-preview] .katex').length === 4);
  const preview = page.locator('[data-bio-preview]');
  assert.equal(await preview.locator('h1').textContent(), 'Hello');
  assert.equal(await preview.locator('table').count(), 1);
  assert.equal(await preview.locator('br').count(), 1);
  assert.equal(await preview.locator('pre code').textContent(), 'const price = "$5";\n');
  await preview.locator('summary').click();
  assert.equal(await preview.locator('details').getAttribute('open'), '');
  // Emoji use the same provider/components as messages, without allowing author images.
  const emojiBio = 'Hello 🫪 😀 👩🏽‍💻 :grinning: <:party_blob:123> <a:dance:124> <:gone:999> :not_a_real_short_code: <mark>🥳</mark> `😀 :grinning: <:party_blob:123>`';
  await editor.fill(emojiBio);
  await page.waitForFunction(() => document.querySelectorAll('[data-bio-preview] img.emoji').length === 7);
  assert.equal(await preview.locator('img[alt="😀"]').count(), 2);
  assert.equal(await preview.locator('img[alt="🫪"]').count(), 1, 'New Unicode 17 emoji render in bios');
  assert.equal(await preview.locator('img[alt="👩🏽‍💻"]').count(), 1);
  assert.equal(await preview.locator('img[alt=":party_blob:"]').count(), 1);
  assert.equal(await preview.locator('img[alt=":dance:"]').count(), 1);
  assert((await preview.textContent()).includes(':gone:'));
  assert((await preview.textContent()).includes(':not_a_real_short_code:'));
  assert.equal(await preview.locator('code img').count(), 0);
  assert.equal(await preview.locator('code').textContent(), '😀 :grinning: <:party_blob:123>');
  await preview.locator('img[alt="👩🏽‍💻"]').dispatchEvent('error');
  assert.equal(await preview.locator('.emoji-native').textContent(), '👩🏽‍💻', 'Missing provider artwork falls back to the native glyph');
  await page.locator('#openmoji-emoji').click();
  assert((await preview.locator('img[alt="😀"]').first().getAttribute('src')).includes('/openmoji/'));
  await page.locator('#noto-emoji').click();
  assert((await preview.locator('img[alt="😀"]').first().getAttribute('src')).includes('/noto/'));
  await page.locator('#native-emoji').click();
  assert.equal(await preview.locator('.emoji-native').count(), 5);
  assert.equal(await preview.locator('img.emoji').count(), 2, 'Custom emoji remain images with the native provider');
  await page.locator('#twemoji-emoji').click();
  assert((await preview.locator('img[alt="😀"]').first().getAttribute('src')).includes('/twemoji/'));
  await editor.fill('');
  await page.getByRole('button', { name: 'Emoji', exact: true }).click();
  const search = page.getByPlaceholder('Search emoji');
  await search.fill('party_blob');
  await search.press('Escape');
  assert.equal(await page.getByPlaceholder('Search emoji').count(), 0);
  await page.getByRole('button', { name: 'Emoji', exact: true }).click();
  await search.fill('party_blob');
  await page.getByRole('button', { name: ':party_blob:', exact: true }).click();
  assert.equal(await editor.inputValue(), '<:party_blob:123>');
  assert.equal(await preview.locator('img[alt=":party_blob:"]').count(), 1);
  await page.locator('#open-profile').click();
  await page.getByRole('dialog').waitFor();
  assert.equal(await page.getByRole('dialog').locator('.profile-bio img[alt=":party_blob:"]').count(), 1, 'Full profiles and previews render the same custom emoji');
  await page.keyboard.press('Escape');
  await editor.fill('Text <span data-bio-emoji="123">fake</span> [https://example.com/:grinning:](https://example.com/:grinning:)');
  assert.equal(await preview.locator('img').count(), 0);
  assert.equal(await preview.locator('[data-bio-emoji]').count(), 0);
  assert.equal(await preview.locator('a').textContent(), 'https://example.com/:grinning:');
  await editor.fill('Selected');
  await editor.selectText();
  await page.getByRole('button', { name: 'Bold', exact: true }).click();
  assert.equal(await editor.inputValue(), '**Selected**');
  await editor.fill('🦊'.repeat(8000));
  assert(await page.getByText('8000 / 8000', { exact: true }).isVisible());
  assert.equal(await editor.getAttribute('maxlength'), '16000');
  await editor.fill('x'.repeat(8001));
  assert(await page.getByText('Bio can be at most 8000 characters.', { exact: true }).isVisible());
  await editor.fill('<img src="https://tracker.invalid/pixel"><svg onload="window.pwned=1"></svg><script>window.pwned=1</script><iframe src="https://tracker.invalid/frame"></iframe><a href="javascript:alert(1)" style="position:fixed" class="fixed" id="evil">unsafe</a> $\\href{https://tracker.invalid/math}{bad}$ $\\htmlStyle{position:fixed}{bad}$ <span data-bio-math="0">fake</span>');
  await page.waitForTimeout(200);
  assert.equal(await preview.locator('img,iframe,script,style').count(), 0);
  assert.equal(await preview.locator('[id="evil"],a[href^="javascript:"],a[style],a[class], [data-bio-math]').count(), 0);
  assert.equal(await page.evaluate(() => window.pwned), undefined);
  assert.equal(leaks.length, 0);
  await editor.fill(rich + '\n\n' + 'A longer biography. '.repeat(100));
  await page.locator('#open-profile').click();
  const dialog = page.getByRole('dialog');
  await dialog.waitFor();
  await page.waitForTimeout(350);
  const card = dialog.locator('section').filter({ has: page.locator('.profile-bio') });
  assert(await card.evaluate((el) => el.clientWidth > 570), 'Desktop bio should span the modal');
  assert(await dialog.locator('.profile-bio .katex').count() === 4);
  assert.deepEqual(await dialog.getByRole('tab').allTextContents(), ['Profile', 'Member', 'Mutual']);
  assert.equal(await dialog.getByText('Member role', { exact: true }).count(), 0);
  await dialog.getByRole('tab', { name: 'Member', exact: true }).click();
  assert(await dialog.getByText('Member role', { exact: true }).isVisible());
  assert((await dialog.locator('[data-profile-member-since]').textContent()).includes('January 1, 2026'));
  assert.equal(await dialog.locator('.profile-bio').count(), 0);
  await dialog.getByRole('tab', { name: 'Member', exact: true }).press('ArrowRight');
  assert.equal(await dialog.getByRole('tab', { name: 'Mutual', exact: true }).getAttribute('aria-selected'), 'true');
  assert.equal(await dialog.getByRole('heading', { name: 'Mutual Friends (0)', exact: true }).count(), 1);
  assert.equal(await dialog.getByRole('heading', { name: 'Mutual Spaces (0)', exact: true }).count(), 1);
  await dialog.getByRole('tab', { name: 'Profile', exact: true }).click();
  if (process.env.BIO_SCREENSHOTS) { mkdirSync(process.env.BIO_SCREENSHOTS, { recursive: true }); await page.screenshot({ path: `${process.env.BIO_SCREENSHOTS}/bio-full-desktop.png` }); }
  await page.close();
  const phone = await fixture('editor', 390);
  await phone.locator('[data-bio-editor] textarea').fill(rich);
  await phone.waitForFunction(() => document.querySelectorAll('.katex').length === 4);
  assert(await phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Editor must fit mobile');
  if (process.env.BIO_SCREENSHOTS) await phone.screenshot({ path: `${process.env.BIO_SCREENSHOTS}/bio-editor-mobile.png`, fullPage: true });
  await phone.locator('#open-profile').click();
  await phone.getByRole('dialog').waitFor();
  await phone.waitForTimeout(350);
  assert(await phone.getByRole('dialog').evaluate((el) => el.scrollWidth <= el.clientWidth), 'Profile must fit mobile');
  if (process.env.BIO_SCREENSHOTS) await phone.screenshot({ path: `${process.env.BIO_SCREENSHOTS}/bio-full-mobile.png` });
  await phone.close();
  // Hundreds of friends must not put shared spaces at the bottom of the dialog.
  for (const width of [1100, 390]) {
    const many = await fixture('editor', width, true);
    await many.locator('#open-profile').click();
    const modal = many.getByRole('dialog');
    await modal.getByRole('tab', { name: 'Mutual', exact: true }).click();
    const shared = modal.getByRole('region', { name: 'Mutual Spaces (30)', exact: true });
    const friends = modal.getByRole('region', { name: 'Mutual Friends (200)', exact: true });
    await shared.waitFor();
    await shared.scrollIntoViewIfNeeded();
    assert(await shared.getByRole('button', { name: 'Open Shared space 0', exact: true }).isVisible());
    assert.equal(await friends.evaluate((el) => el.scrollTop), 0, 'Spaces are reachable without scrolling friends');
    for (const list of [shared, friends]) {
      assert(await list.evaluate((el) => el.scrollHeight > el.clientHeight && el.clientHeight <= Math.min(352, innerHeight * 0.4) + 2), 'Mutual lists must have bounded, independent scrolling');
    }
    const a = await shared.boundingBox();
    const b = await friends.boundingBox();
    assert(width >= 768 ? Math.abs(a.y - b.y) < 2 : a.y < b.y, 'Spaces are beside friends on desktop and above them on mobile');
    await shared.evaluate((el) => { el.scrollTop = el.scrollHeight; });
    assert.equal(await friends.evaluate((el) => el.scrollTop), 0, 'Scrolling spaces must not move friends');
    if (process.env.BIO_SCREENSHOTS) await many.screenshot({ path: `${process.env.BIO_SCREENSHOTS}/mutual-${width >= 768 ? 'desktop' : 'mobile'}.png` });
    await friends.getByRole('button').last().scrollIntoViewIfNeeded();
    assert(await friends.getByRole('button').last().isVisible(), 'The complete friend list remains available');
    await shared.getByRole('button', { name: 'Open Shared space 29', exact: true }).click();
    await many.waitForURL('**/spaces/space-29');
    assert.equal(await many.getByRole('dialog').count(), 0, 'Space navigation still closes the profile');
    await many.close();
  }
  for (const mode of ['user', 'bot']) {
    const form = await fixture(mode);
    if (mode === 'bot') await form.getByText('Bio test app', { exact: true }).click();
    const field = form.locator('[data-bio-editor] textarea');
    await field.waitFor();
    await field.fill(rich + '\n\n' + '🦊'.repeat(1100));
    if (mode === 'user') await form.locator('#save-profile').click();
    else await form.getByRole('button', { name: 'Save Changes', exact: true }).last().click();
    await form.waitForTimeout(100);
    assert.equal(writes.at(-1)?.body.bio, rich + '\n\n' + '🦊'.repeat(1100), `${mode} must save the whole multiline bio`);
    await field.fill('x'.repeat(8001));
    const before = writes.length;
    if (mode === 'user') await form.locator('#save-profile').click();
    else assert(await form.getByRole('button', { name: 'Save Changes', exact: true }).last().isDisabled());
    assert.equal(writes.length, before, `${mode} must refuse over-limit drafts`);
    await form.close();
  }
  assert.deepEqual(errors, []);
  console.log('Bio browser checks passed: saves, limits, emoji/picker/providers, formatting, math, sanitization, long mutual lists and mobile/full profiles.');
} finally {
  await browser?.close();
  await server.close();
}
