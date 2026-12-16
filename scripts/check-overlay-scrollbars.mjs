/** Run against actual app CSS, menus, dialogs and the installed scrollbar controller. */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

const executablePath = process.env.BROWSER_PATH || [
  '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome',
].find(existsSync);
const server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0 } });
let browser;
const errors = [];
async function fixture() {
  const page = await browser.newPage({ viewport: { width: 1000, height: 800 } });
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(new URL('scripts/fixtures/overlay-scrollbars.html', server.resolvedUrls.local[0]).href);
  return page;
}
async function thumbAt(page, scroller, axis = 'v') {
  const rect = await page.locator(scroller).evaluate((el) => {
    const r = el.getBoundingClientRect();
    return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
  });
  await page.waitForFunction(({ rect, axis }) => [...document.querySelectorAll(`.overlay-scrollbar-thumb.is-visible[data-axis=${axis}]`)].some((t) => {
    const r = t.getBoundingClientRect();
    return axis === 'v' ? Math.abs(r.right - rect.right) < 4 : Math.abs(r.bottom - rect.bottom) < 4;
  }), { rect, axis });
  return page.locator(`.overlay-scrollbar-thumb.is-visible[data-axis=${axis}]`).evaluateAll((thumbs, { rect, axis }) => {
    const r = thumbs.map(t => t.getBoundingClientRect()).find(r => axis === 'v' ? Math.abs(r.right - rect.right) < 4 : Math.abs(r.bottom - rect.bottom) < 4);
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, top: r.top, bottom: r.bottom };
  }, { rect, axis });
}
async function menuCoversThumb(page, point) {
  return page.evaluate(({ x, y }) => document.querySelector('#context-menu-portal')?.contains(document.elementFromPoint(x, y)), point);
}
try {
  await server.listen();
  browser = await chromium.launch({ executablePath, headless: true });
  {
    const page = await fixture();
    await page.mouse.move(100, 100);
    const thumb = await thumbAt(page, '#source-scroll');
    await page.evaluate(() => document.querySelector('#menu-trigger').click());
    await page.locator('#context-menu-portal').waitFor();
    await page.waitForTimeout(100);
    // The popup falls strictly between the old thumb's three hit-test samples.
    assert(await menuCoversThumb(page, { x: thumb.x, y: 100 }), 'A scrollbar must not cover/intercept a menu');
    await page.keyboard.press('Escape');
    await page.mouse.move(100, 100);
    await page.evaluate(() => document.querySelector('#modal-trigger').click());
    await page.getByRole('dialog').waitFor();
    assert(await page.evaluate(p => !document.elementFromPoint(p.x, p.y)?.classList.contains('overlay-scrollbar-thumb'), thumb), 'Dialog backdrop must cover app scrollbars');
    await page.mouse.move(500, 400);
    const own = await thumbAt(page, '[role=dialog] > .overflow-y-auto');
    assert(await page.evaluate(p => document.elementFromPoint(p.x, p.y)?.classList.contains('overlay-scrollbar-thumb'), own), 'Dialog scrollbar remains usable');
    await page.mouse.move(own.x, own.y);
    await page.mouse.down();
    await page.mouse.move(own.x, own.y + 60, { steps: 4 });
    assert(await page.locator('#dialog-content').evaluate(e => e.parentElement.scrollTop) > 30, 'Dragging must scroll the dialog');
    assert.equal(await page.locator('#source-scroll').evaluate(e => e.scrollTop), 0, 'Dragging must not scroll the background');
    // Even a captured thumb stays below a popup opened while dragging.
    await page.evaluate(p => {
      const trigger = document.querySelector('#menu-trigger');
      trigger.style.left = `${p.x - 40}px`;
      trigger.style.top = `${p.y - 10}px`;
      trigger.click();
    }, own);
    await page.locator('#context-menu-portal').waitFor();
    const moving = await thumbAt(page, '[role=dialog] > .overflow-y-auto');
    assert(await menuCoversThumb(page, { x: moving.x, y: own.y + 35 }), 'Dragging must not lift a thumb over a menu');
    await page.mouse.up();
    await page.close();
  }
  {
    const page = await fixture();
    await page.evaluate(() => {
      document.querySelector('#app').style.height = '1600px';
      for (const id of ['source-scroll','clipped-viewport','transformed-scroll','rtl-scroll']) document.getElementById(id).style.display = 'none';
    });
    await page.mouse.move(400, 100);
    await page.locator('.overlay-scrollbar-thumb.is-visible').waitFor();
    const point = await page.locator('.overlay-scrollbar-thumb.is-visible').evaluate(el => { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + 10 }; });
    await page.evaluate(() => document.querySelector('#modal-trigger').click());
    await page.getByRole('dialog').waitFor();
    assert(await page.evaluate(p => !document.elementFromPoint(p.x, p.y)?.classList.contains('overlay-scrollbar-thumb'), point), 'Root scrollbar must stay below dialogs too');
    await page.close();
  }
  {
    const page = await fixture();
    await page.mouse.move(450, 220);
    const thumb = await thumbAt(page, '#clipped-scroll');
    assert(thumb.bottom > 300, 'Fixture must extend beyond its clipped parent');
    assert(await page.evaluate(p => !document.elementFromPoint(p.x, 330)?.classList.contains('overlay-scrollbar-thumb'), thumb), 'Thumb must not escape its parent viewport');
    await page.mouse.move(750, 100);
    const transformed = await thumbAt(page, '#transformed-scroll');
    await page.mouse.move(transformed.x, transformed.y);
    await page.mouse.down();
    await page.mouse.move(transformed.x, transformed.y + 50, { steps: 4 });
    await page.mouse.up();
    const drag = await page.locator('#transformed-scroll').evaluate(el => {
      const viewport = el.clientHeight, content = el.scrollHeight, track = viewport - 4;
      const size = Math.min(track, Math.max(24, track * viewport / content));
      const scale = el.getBoundingClientRect().height / el.offsetHeight;
      return { actual: el.scrollTop, expected: 50 / scale * (content - viewport) / (track - size) };
    });
    assert(Math.abs(drag.actual - drag.expected) < 4, 'Dragging must follow transformed/scaled scrollers');
    await page.mouse.move(100, 700);
    const horizontal = await thumbAt(page, '#rtl-scroll', 'h');
    await page.mouse.move(horizontal.x, horizontal.y);
    await page.mouse.down();
    await page.mouse.move(horizontal.x - 30, horizontal.y, { steps: 4 });
    await page.mouse.up();
    assert(await page.locator('#rtl-scroll').evaluate(e => e.scrollLeft) < -20, 'RTL horizontal dragging must move left');
    await page.evaluate(() => {
      document.querySelector('#transformed-scroll').remove();
      document.querySelector('#clipped-viewport').remove();
      document.querySelector('#rtl-scroll').remove();
    });
    await page.waitForFunction(() => !document.querySelector('[data-overlay-scrollbar-layer]'));
    await page.close();
  }
  {
    const page = await fixture();
    await page.mouse.move(100, 100);
    const background = await thumbAt(page, '#source-scroll');
    await page.evaluate(() => document.querySelector('#profile-role-add-btn').click());
    await page.locator('#profile-role-add-menu').waitFor();
    assert(await page.evaluate(p => document.querySelector('#profile-role-add-menu').contains(document.elementFromPoint(p.x, 100)), background), 'Actual role picker must cover the background thumb');
    const list = '#profile-role-add-menu > .overflow-y-auto';
    const rect = await page.locator(list).boundingBox();
    await page.mouse.move(rect.x + 30, rect.y + 50);
    await page.waitForTimeout(200);
    const own = await thumbAt(page, list);
    assert(await page.evaluate(p => document.elementFromPoint(p.x, p.y)?.classList.contains('overlay-scrollbar-thumb'), own), 'Role list keeps its own scrollbar');
    await page.mouse.wheel(0, 100);
    await page.waitForFunction(() => document.querySelector('#profile-role-add-menu > .overflow-y-auto').scrollTop > 0);
    await page.close();
  }
  {
    const page = await browser.newPage({ viewport: { width: 390, height: 800 }, isMobile: true, hasTouch: true });
    await page.goto(new URL('scripts/fixtures/overlay-scrollbars.html', server.resolvedUrls.local[0]).href);
    assert(await page.evaluate(() => !document.documentElement.classList.contains('overlay-scrollbars')), 'Touch devices keep native scrollbars');
    await page.close();
  }
  assert.deepEqual(errors, [], 'No browser errors');
  console.log('Overlay scrollbars: menu/dialog stacking, root, dragging, clipping, transforms, RTL, role picker, touch and cleanup passed.');
} finally {
  await browser?.close();
  await server.close();
}
