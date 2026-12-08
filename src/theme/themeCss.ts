/**
 * A whole theme as one CSS file - the format people export, share and import.
 *
 *   /*! strafe-theme
 *    name: Night Owl
 *    appearance: dark
 *    author: someone
 *    *\/
 *   :root {
 *     --color-background: #0b1020;
 *     ...every colour token...
 *   }
 *   ...the theme's own CSS...
 *
 * The file is plain CSS: pasted into the Custom CSS box it styles the app as it is. Imported
 * as a theme, the header gives the name and mode, the token declarations in the first
 * `:root` block become its colours, and everything else becomes the theme's CSS (which must
 * pass `checkThemeCss`).
 */
import { t } from '../i18n/t';
import { checkThemeCss, type ThemeCssProblem } from './cssSafety';
import {
  BUILTIN_THEMES,
  THEME_TOKENS,
  isHexColor,
  normalizeHex,
  parseThemeJson,
  type ThemeColors,
  type ThemeDefinition,
} from './themes';

export { checkThemeCss, THEME_CSS_MAX, type ThemeCssProblem } from './cssSafety';

const HEADER_MARK = 'strafe-theme';

/** One header value on one line: nothing that could close the comment or start a new line. */
function headerValue(v: string): string {
  return v.replace(/\*\//g, '* /').replace(/[\r\n]+/g, ' ').trim();
}

export function themeToCss(theme: Pick<ThemeDefinition, 'name' | 'appearance' | 'colors' | 'css' | 'source'>, opts: { author?: string } = {}): string {
  const head = [`/*! ${HEADER_MARK}`, ` name: ${headerValue(theme.name)}`, ` appearance: ${theme.appearance}`];
  const author = opts.author ?? theme.source?.author;
  if (author) head.push(` author: ${headerValue(author)}`);
  head.push('*/');
  const vars = THEME_TOKENS.map((tok) => `  ${tok.cssVar}: ${theme.colors[tok.key]};`);
  let out = `${head.join('\n')}\n:root {\n  color-scheme: ${theme.appearance};\n${vars.join('\n')}\n}\n`;
  const css = theme.css?.trim();
  if (css) out += `\n${css}\n`;
  return out;
}

export function themeCssProblemText(p: ThemeCssProblem): string {
  return t(`themeEditor.cssErrors.${p}`);
}

const BY_VAR = new Map(THEME_TOKENS.map((tok) => [tok.cssVar, tok.key] as const));

/** Index of the `}` closing the block whose `{` is at `open`, skipping strings and comments. */
function closeOf(s: string, open: number): number {
  let depth = 0;
  for (let i = open; i < s.length; i++) {
    const c = s[i];
    if (c === '/' && s[i + 1] === '*') {
      const e = s.indexOf('*/', i + 2);
      if (e < 0) return -1;
      i = e + 1;
    } else if (c === '"' || c === "'") {
      const e = s.indexOf(c, i + 1);
      if (e < 0) return -1;
      i = e;
    } else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return i;
  }
  return -1;
}

export type ParsedTheme = { ok: true; theme: Omit<ThemeDefinition, 'id'>; author?: string } | { ok: false; error: string };

/**
 * Read a theme from a CSS file (or, when the text is JSON, the older JSON export). Colours the
 * file leaves out come from `base`.
 */
export function parseThemeCss(text: string, base: ThemeColors = BUILTIN_THEMES[0]!.colors): ParsedTheme {
  const trimmed = text.trim();
  if (trimmed.startsWith('{')) {
    // parseThemeJson checks a JSON theme's css itself.
    return parseThemeJson(trimmed, base);
  }
  let rest = trimmed;
  let name = '';
  let appearance: 'dark' | 'light' | '' = '';
  let author: string | undefined;
  const header = /^\/\*!?\s*strafe-theme\b([\s\S]*?)\*\//.exec(rest);
  if (header) {
    for (const line of header[1]!.split(/\r?\n/)) {
      const m = /^\s*\*?\s*([a-z]+)\s*:\s*(.*?)\s*$/i.exec(line);
      if (!m) continue;
      const key = m[1]!.toLowerCase();
      if (key === 'name') name = m[2]!.slice(0, 60);
      else if (key === 'appearance') appearance = m[2] === 'light' ? 'light' : 'dark';
      else if (key === 'author') author = m[2]!.slice(0, 60) || undefined;
    }
    rest = rest.slice(header[0].length);
  }
  const colors: ThemeColors = { ...base };
  let found = 0;
  const rootAt = /(^|[\s}])(:root)\s*\{/.exec(rest);
  if (rootAt) {
    const open = rest.indexOf('{', rootAt.index + rootAt[1]!.length);
    const close = closeOf(rest, open);
    if (close > open) {
      const keep: string[] = [];
      for (const decl of rest.slice(open + 1, close).split(';')) {
        const d = decl.trim();
        if (!d) continue;
        const m = /^(--[a-z0-9-]+)\s*:\s*(.+)$/i.exec(d);
        const key = m ? BY_VAR.get(m[1]!.toLowerCase()) : undefined;
        if (key && isHexColor(m![2]!.trim())) {
          colors[key] = normalizeHex(m![2]!.trim());
          found++;
        } else if (/^color-scheme\s*:\s*(dark|light)$/i.test(d)) {
          if (!appearance) appearance = /light$/i.test(d) ? 'light' : 'dark';
        } else {
          keep.push(`  ${d};`);
        }
      }
      const leftover = keep.length ? `:root {\n${keep.join('\n')}\n}\n` : '';
      rest = rest.slice(0, rootAt.index + rootAt[1]!.length) + leftover + rest.slice(close + 1);
    }
  }
  if (!header && found === 0) return { ok: false, error: t('themeEditor.importErrors.notTheme') };
  const css = rest.trim();
  const problem = css ? checkThemeCss(css) : null;
  if (problem) return { ok: false, error: themeCssProblemText(problem) };
  const theme: Omit<ThemeDefinition, 'id'> = {
    name: name || t('themeEditor.importedName'),
    appearance: appearance || 'dark',
    colors,
  };
  if (css) theme.css = css;
  return { ok: true, theme, author };
}

/** A safe file name for a theme's download. */
export function themeFileName(name: string): string {
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
  return `${slug || 'theme'}.theme.css`;
}

export function downloadThemeCss(theme: Pick<ThemeDefinition, 'name' | 'appearance' | 'colors' | 'css' | 'source'>) {
  const blob = new Blob([themeToCss(theme)], { type: 'text/css' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = themeFileName(theme.name);
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** A theme as Discover sends it (colours keyed by token, maybe CSS) as one this client can
 * apply: tokens it does not send come from the built-in of the same mode, unknown keys and
 * CSS that would load something are refused. */
export function themeFromShared(shared: {
  name: string;
  appearance: 'dark' | 'light';
  colors: Record<string, string>;
  css?: string;
}): Omit<ThemeDefinition, 'id'> | null {
  const base = (shared.appearance === 'light' ? BUILTIN_THEMES[1] : BUILTIN_THEMES[0])!.colors;
  const res = parseThemeJson(JSON.stringify({ name: shared.name, appearance: shared.appearance, colors: shared.colors, css: shared.css }), base);
  return res.ok ? res.theme : null;
}
