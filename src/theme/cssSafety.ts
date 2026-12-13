/**
 * The rule a theme's CSS must pass: it may style anything but load nothing.
 *
 * A theme from Discover runs in the browser of everyone who installs it. A `url()` on a
 * selector that only matches when an input has some value turns CSS into a key-logger, and
 * an `@import` or a web font tells a third party who is looking - Strafe makes no
 * third-party requests, and a theme is not a way to add one. So: no `@import`,
 * `@font-face`, `image-set()` or `src()`, no `url()` other than an inline `data:` image or a
 * same-document `#fragment`, and none of the old script-in-CSS hooks. Checked on decoded
 * text (CSS escapes and comments undone), so a different spelling does not get through.
 *
 * This mirrors the server's check bit for bit (equinox internal/themecss); keep them in
 * step. It is not applied to the personal Custom CSS box, which is the person's own.
 */

export const THEME_CSS_MAX = 200_000;

export type ThemeCssProblem = 'too_long' | 'forbidden' | 'invalid';

const FORBIDDEN = [
  '@import', '@font-face', '@namespace', '@document', '@-moz-document',
  'image-set(', 'src(', 'expression(', 'javascript:', 'vbscript:',
  '-moz-binding', 'behavior:', 'behaviour:',
];

const URL_RE = /url\(\s*['"]?([^'")\s]{0,32})/g;
const ALLOWED_URL = /^(?:#|data:image\/(?:png|jpe?g|gif|webp|avif)[;,])/;

function stripComments(s: string): string {
  let out = '';
  for (;;) {
    const i = s.indexOf('/*');
    if (i < 0) return out + s;
    out += s.slice(0, i);
    const j = s.indexOf('*/', i + 2);
    if (j < 0) return out;
    out += ' ';
    s = s.slice(j + 2);
  }
}

const isHex = (c: string) => /^[0-9a-fA-F]$/.test(c);

function decode(s: string): string {
  if (!s.includes('\\')) return s;
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!;
    if (c !== '\\' || i + 1 >= s.length) {
      out += c;
      continue;
    }
    let j = i + 1;
    while (j < s.length && j - (i + 1) < 6 && isHex(s[j]!)) j++;
    if (j > i + 1) {
      let cp = parseInt(s.slice(i + 1, j), 16);
      if (cp === 0 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) cp = 0xfffd;
      out += String.fromCodePoint(cp);
      if (j < s.length && (s[j] === ' ' || s[j] === '\t' || s[j] === '\n')) j++;
      i = j - 1;
      continue;
    }
    if (s[j] === '\n') {
      i = j;
      continue;
    }
    const cp = s.codePointAt(j)!;
    const ch = String.fromCodePoint(cp);
    out += ch;
    i = j + ch.length - 1;
  }
  return out;
}

export function normalizeThemeCss(css: string): string {
  // CSS Syntax Level 3 §3.3 preprocessing: browsers normalize \r\n, \r, and \f to \n
  // before tokenizing, so hex-escape terminators and line continuations consume them too.
  const pre = css.replace(/\r\n|\r|\f/g, '\n');
  return stripComments(decode(stripComments(pre))).toLowerCase();
}

/** Null when the CSS may ship in a theme, otherwise what is wrong with it. */
export function checkThemeCss(css: string): ThemeCssProblem | null {
  // The server counts bytes; a string's UTF-8 length is at least its UTF-16 length.
  if (new TextEncoder().encode(css).length > THEME_CSS_MAX) return 'too_long';
  if (css.includes('\0') || /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/.test(css)) return 'invalid';
  const s = normalizeThemeCss(css);
  const squashed = s.replace(/[ \t\n]\(/g, '(');
  for (const f of FORBIDDEN) {
    if (s.includes(f) || squashed.includes(f)) return 'forbidden';
  }
  for (const m of squashed.matchAll(URL_RE)) {
    if (!ALLOWED_URL.test(m[1] ?? '')) return 'forbidden';
  }
  return null;
}
