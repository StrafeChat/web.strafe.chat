#!/usr/bin/env node
/**
 * Checks the parts the theme editor offers (src/theme/parts.ts):
 *  - every class a part is found by is still put on something in the app, because a class that
 *    quietly disappears breaks everyone's saved and shared themes;
 *  - every part has a name in English (check:i18n keeps the other locales in step) and is listed
 *    in the developer docs;
 *  - part styles survive being written to CSS and read back, stay inside the theme CSS rule,
 *    and leave hand-written CSS alone.
 * Run: npm run check:theme-parts
 */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createServer } from 'vite';

const sources = readdirSync('src', { recursive: true })
  .filter((f) => /\.tsx?$/.test(f) && !/^(i18n|components\/themeEditor)\/|^theme\/(parts|partStyles)\.ts$/.test(f))
  .map((f) => readFileSync(join('src', f), 'utf8'))
  .join('\n');
const docs = readFileSync('docs/pages/09-themes.md', 'utf8');

const server = await createServer({ logLevel: 'error', server: { middlewareMode: true }, appType: 'custom' });
try {
  const { THEME_PARTS, STATE_SUFFIX } = await server.ssrLoadModule('/src/theme/parts.ts');
  const styles = await server.ssrLoadModule('/src/theme/partStyles.ts');
  const { checkThemeCss } = await server.ssrLoadModule('/src/theme/cssSafety.ts');
  const { default: en } = await server.ssrLoadModule('/src/i18n/locales/en.ts').then((m) => ({ default: m.default ?? m.en }));

  const failures = [];
  const uses = (cls) => new RegExp(`(?<![\\w-])${cls}(?![\\w-])`).test(sources);
  assert.equal(new Set(THEME_PARTS.map((p) => p.id)).size, THEME_PARTS.length, 'part ids are unique');
  assert.equal(new Set(THEME_PARTS.map((p) => p.selector)).size, THEME_PARTS.length, 'part selectors are unique');
  for (const part of THEME_PARTS) {
    for (const [, cls] of part.selector.matchAll(/\.([a-z-]+)/g)) {
      if (!uses(cls)) failures.push(`${part.id}: nothing in the app has the class ${cls}`);
    }
    if (!en.themeEditor.parts[part.id]) failures.push(`${part.id}: no name in themeEditor.parts`);
    if (!docs.includes(`\`${part.selector}\``)) failures.push(`${part.id}: ${part.selector} is not in docs/pages/09-themes.md`);
  }
  for (const id of Object.keys(en.themeEditor.parts)) {
    if (!THEME_PARTS.some((p) => p.id === id)) failures.push(`themeEditor.parts.${id}: no such part`);
  }
  for (const state of ['active', 'mention']) {
    if (!uses(STATE_SUFFIX[state].slice(1))) failures.push(`nothing in the app has ${STATE_SUFFIX[state]}`);
  }
  assert.deepEqual(failures, []);

  // Everything at once, every state, through CSS and back.
  const value = {
    background: 'linear-gradient(#00000080, #00000080), url("data:image/webp;base64,AA;BB") center / cover no-repeat',
    'backdrop-filter': 'blur(12px)',
    color: 'color-mix(in srgb, var(--color-primary) 40%, transparent)',
  };
  const all = Object.fromEntries(
    THEME_PARTS.map((p) => [p.id, Object.fromEntries(['base', ...(p.states ?? [])].map((s) => [s, { ...value }]))]),
  );
  const own = '/* mine */\n.x::before { content: "}"; }';
  const css = styles.joinThemeCss(all, own);
  assert.equal(checkThemeCss(css), null, 'the editor writes CSS a theme may carry');
  assert.deepEqual(styles.splitThemeCss(css), { styles: all, own });
  assert.equal(styles.joinThemeCss({}, own), own);
  assert.deepEqual(styles.splitThemeCss(own), { styles: {}, own });

  // A rule in the block that the editor does not know is kept, as the person's own CSS.
  const edited = css.replace(styles.PARTS_END, `.mine > b { color: red; }\n${styles.PARTS_END}`);
  assert.deepEqual(styles.splitThemeCss(edited), { styles: all, own: `.mine > b { color: red; }\n\n${own}` });
  // A half-deleted block loses nothing either.
  const cut = css.replace(styles.PARTS_END, '');
  assert.equal(styles.splitThemeCss(cut).own, cut.trim());

  // A value that would escape its rule never gets in.
  for (const bad of ['red; } body { display: none', 'red }', '"open', 'a /* b', 'calc(1px', '\\7d']) {
    assert.equal(styles.safeValue(bad), false, bad);
    assert.equal(styles.partStylesToCss({ button: { base: { color: bad } } }), '', bad);
  }

  // What the controls write, they read back.
  const paint = { token: '', hex: '#1a2b3c', alpha: 50 };
  const token = { token: '--color-primary', hex: '#000000', alpha: 40 };
  for (const fill of [
    { kind: 'none' },
    { kind: 'color', paint },
    { kind: 'color', paint: token },
    { kind: 'gradient', shape: 'linear', angle: 135, stops: [{ paint, at: 0 }, { paint: token, at: 100 }] },
    { kind: 'gradient', shape: 'radial', angle: 180, stops: [{ paint, at: 10 }, { paint: token, at: 60 }, { paint, at: 90 }] },
    { kind: 'image', url: 'data:image/webp;base64,AAAA', fit: 'tile', position: 'top', dim: paint },
    { kind: 'custom', raw: 'conic-gradient(red, blue)' },
  ]) {
    assert.deepEqual(styles.parseFill(styles.fillCss(fill)), fill);
  }
  const shadow = { x: 0, y: 8, blur: 24, spread: -4, inset: true, paint: token };
  assert.deepEqual(styles.parseShadow(styles.shadowCss(shadow)), shadow);
  assert.deepEqual(styles.parseSides(styles.sidesCss([1, 2, 3, 4])), [1, 2, 3, 4]);

  console.log(`theme parts ok: ${THEME_PARTS.length} parts`);
} finally {
  await server.close();
}
