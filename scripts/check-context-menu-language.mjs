import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';
import en from '../src/i18n/locales/en.ts';
import de from '../src/i18n/locales/de.ts';
import ar from '../src/i18n/locales/ar.ts';

const server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0 } });
let browser;
const errors = [];
try {
  await server.listen();
  const url = new URL('scripts/fixtures/context-menu-language.html', server.resolvedUrls.local[0]);
  browser = await chromium.launch({ executablePath: process.env.BROWSER_PATH ||
    ['/usr/bin/chromium', '/usr/bin/google-chrome'].find(existsSync), headless: true });
  const newPage = async (width) => {
    const page = await browser.newPage({ viewport: { width, height: 830 } });
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error') errors.push(`${m.text()} (${m.location().url})`); });
    await page.route('**/fixture-cdn/**', route => route.fulfill({
      contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>',
    }));
    await page.route('**/fixture-api/**', route => route.fulfill({ json: {} }));
    await page.goto(url.href);
    page.setDefaultTimeout(8000);
    return page;
  };
  const page = await newPage(1100);
  // An English-only resource bundle is mounted initially. No page navigation or reload
  // should be needed to translate the actual sign-in form, or lose what was typed.
  const email = page.locator('input[type=email]');
  await email.pressSequentially('draft@example.test');
  for (const [label, lang, dict, dir] of [
    ['Deutsch', 'de', de, 'ltr'], ['العربية', 'ar', ar, 'rtl'], ['English', 'en', en, 'ltr'],
  ]) {
    await page.locator('button[aria-controls="auth-lang-listbox"]').click();
    await page.getByRole('option', { name: label }).click();
    await page.waitForFunction(([lang, dir]) => document.documentElement.lang === lang &&
      document.documentElement.dir === dir, [lang, dir]);
    await page.getByText(dict.auth.login.subtitle, { exact: true }).waitFor();
    assert.equal(await email.inputValue(), 'draft@example.test');
    assert.equal(await page.evaluate(() => localStorage.getItem('strafe_i18n_language')), lang);
  }
  const focused = async (p, label) => {
    await p.waitForFunction(label => document.activeElement?.textContent?.trim() === label, label);
  };
  for (const p of [page, await newPage(390)]) {
    // Dropdown: navigate with nothing but the keyboard, skipping disabled choices.
    const open = p.locator('#open');
    await open.focus();
    await p.keyboard.press('Enter');
    await focused(p, 'First');
    await p.keyboard.press('ArrowUp');
    await focused(p, 'Last');
    await p.keyboard.press('ArrowDown');
    await focused(p, 'First');
    await p.keyboard.press('ArrowDown');
    await focused(p, 'More');
    await p.keyboard.press('ArrowRight');
    await focused(p, 'Child');
    await p.keyboard.press('End');
    await focused(p, 'Other child');
    await p.keyboard.press('ArrowLeft');
    await focused(p, 'More');
    await p.keyboard.press('Space');
    await focused(p, 'Child');
    await p.keyboard.press('Escape');
    await focused(p, 'More');
    await p.keyboard.press('ArrowDown');
    await focused(p, 'Toggle');
    await p.keyboard.press('Space');
    await focused(p, 'Toggle');
    assert.equal(await p.getByRole('menuitemradio', { name: 'Toggle' }).getAttribute('aria-checked'), 'true');
    await p.keyboard.press('Home');
    await focused(p, 'First');
    await p.keyboard.press('Escape');
    await focused(p, 'Open');
    assert.equal(await p.getByRole('menu').count(), 0);
    for (const [key, next] of [['Tab', 'After'], ['Shift+Tab', 'Before']]) {
      await open.focus();
      await p.keyboard.press('Enter');
      await focused(p, 'First');
      await p.keyboard.press(key);
      await focused(p, next);
      assert.equal(await p.getByRole('menu').count(), 0);
    }
    await p.locator('#empty').focus();
    await p.keyboard.press('Enter');
    await p.waitForFunction(() => document.activeElement?.getAttribute('role') === 'menu');
    await p.keyboard.press('ArrowDown');
    await p.keyboard.press('Escape');
    await focused(p, 'Disabled actions');
    await open.click({ button: 'right' });
    await focused(p, 'First');
    await p.keyboard.press('ArrowDown');
    await p.keyboard.press('Enter');
    await focused(p, 'Child');
    await p.keyboard.press('Enter');
    await focused(p, 'Open');
    assert.equal(await p.locator('output').innerText(), 'Child');
    assert.equal(await p.getByRole('menu').count(), 0);
  }
  await page.locator('#open').click();
  await page.getByRole('menuitem', { name: 'Unavailable submenu' }).hover();
  assert.equal(await page.getByRole('menu').count(), 1);
  await page.getByRole('menuitem', { name: 'More', exact: true }).hover();
  await page.getByRole('menuitem', { name: 'Other child' }).click();
  assert.equal(await page.locator('output').innerText(), 'Other child');
  assert.deepEqual(errors, []);
  console.log('Auth language switching and desktop/sheet keyboard menu checks passed.');
} catch (error) {
  if (errors.length) console.error(errors.join('\n'));
  throw error;
} finally {
  await browser?.close();
  await server.close();
}
