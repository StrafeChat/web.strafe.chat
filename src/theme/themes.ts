/**
 * Theme model. A theme is a named set of hex colors for every design token the app's
 * Tailwind utilities read through `var(--color-*)`. Applying one simply sets those custom
 * properties on <html>, so it restyles everything without touching component code.
 */

// The plain t() module rather than the i18n index, which re-exports Solid components.
import { t } from '../i18n/t';
import { checkThemeCss } from './cssSafety';

export type ThemeTokenKey =
  | 'background'
  | 'foreground'
  | 'card'
  | 'cardForeground'
  | 'popover'
  | 'popoverForeground'
  | 'primary'
  | 'primaryForeground'
  | 'primaryHover'
  | 'secondary'
  | 'secondaryForeground'
  | 'muted'
  | 'mutedForeground'
  | 'accent'
  | 'accentForeground'
  | 'destructive'
  | 'destructiveForeground'
  | 'border'
  | 'input'
  | 'ring'
  | 'statusOnline'
  | 'statusIdle'
  | 'statusDnd'
  | 'warning';

export type ThemeTokenGroup = 'Surfaces' | 'Text' | 'Brand' | 'Controls' | 'Feedback' | 'Status';

export interface ThemeTokenDef {
  key: ThemeTokenKey;
  cssVar: string;
  label: string;
  hint: string;
  group: ThemeTokenGroup;
}

export const THEME_TOKENS: ThemeTokenDef[] = [
  { key: 'background', cssVar: '--color-background', label: 'Background', hint: 'Page canvas behind everything', group: 'Surfaces' },
  { key: 'card', cssVar: '--color-card', label: 'Card', hint: 'Sidebars, headers, dialogs', group: 'Surfaces' },
  { key: 'popover', cssVar: '--color-popover', label: 'Popover', hint: 'Menus and profile cards', group: 'Surfaces' },
  { key: 'muted', cssVar: '--color-muted', label: 'Muted', hint: 'Subtle fills (avatars, chips)', group: 'Surfaces' },
  { key: 'secondary', cssVar: '--color-secondary', label: 'Secondary', hint: 'Secondary buttons', group: 'Surfaces' },
  { key: 'accent', cssVar: '--color-accent', label: 'Hover', hint: 'Hover fill on rows and buttons', group: 'Surfaces' },

  { key: 'foreground', cssVar: '--color-foreground', label: 'Text', hint: 'Primary text', group: 'Text' },
  { key: 'mutedForeground', cssVar: '--color-muted-foreground', label: 'Muted text', hint: 'Timestamps, labels, message bodies', group: 'Text' },
  { key: 'cardForeground', cssVar: '--color-card-foreground', label: 'Card text', hint: 'Text on cards', group: 'Text' },
  { key: 'popoverForeground', cssVar: '--color-popover-foreground', label: 'Popover text', hint: 'Text in menus', group: 'Text' },
  { key: 'secondaryForeground', cssVar: '--color-secondary-foreground', label: 'Secondary text', hint: 'Text on secondary buttons', group: 'Text' },
  { key: 'accentForeground', cssVar: '--color-accent-foreground', label: 'Hover text', hint: 'Text on hovered rows', group: 'Text' },

  { key: 'primary', cssVar: '--color-primary', label: 'Brand', hint: 'Buttons, links, mentions, online dot', group: 'Brand' },
  { key: 'primaryHover', cssVar: '--color-primary-hover', label: 'Brand hover', hint: 'Buttons while hovered', group: 'Brand' },
  { key: 'primaryForeground', cssVar: '--color-primary-foreground', label: 'Brand text', hint: 'Text on brand buttons', group: 'Brand' },
  { key: 'ring', cssVar: '--color-ring', label: 'Focus ring', hint: 'Keyboard focus outline', group: 'Brand' },

  { key: 'border', cssVar: '--color-border', label: 'Border', hint: 'Dividers and outlines', group: 'Controls' },
  { key: 'input', cssVar: '--color-input', label: 'Input border', hint: 'Text field outlines', group: 'Controls' },

  { key: 'destructive', cssVar: '--color-destructive', label: 'Danger', hint: 'Delete, errors, mention badge', group: 'Feedback' },
  { key: 'destructiveForeground', cssVar: '--color-destructive-foreground', label: 'Danger text', hint: 'Text on danger buttons', group: 'Feedback' },
  { key: 'warning', cssVar: '--color-warning', label: 'Warning', hint: 'Unencrypted labels and cautions', group: 'Feedback' },

  { key: 'statusOnline', cssVar: '--color-status-online', label: 'Online', hint: 'Online presence dot', group: 'Status' },
  { key: 'statusIdle', cssVar: '--color-status-idle', label: 'Idle', hint: 'Idle presence dot', group: 'Status' },
  { key: 'statusDnd', cssVar: '--color-status-dnd', label: 'Do not disturb', hint: 'Do Not Disturb presence dot', group: 'Status' },
];

export const THEME_TOKEN_GROUPS: ThemeTokenGroup[] = ['Surfaces', 'Text', 'Brand', 'Controls', 'Feedback', 'Status'];

export type ThemeColors = Record<ThemeTokenKey, string>;

export interface ThemeDefinition {
  id: string;
  name: string;
  /** Drives `color-scheme` (native controls, scrollbars) and light-mode CSS hooks. */
  appearance: 'dark' | 'light';
  colors: ThemeColors;
  /** Built-in themes are read-only; users duplicate them to customize. */
  builtin?: boolean;
  /** A built-in theme's blurb, in English. What the person sees is the translation under
   * `settings.appearance.theme.descriptions.<id>` (in all six locale files); this is only
   * the fallback for a built-in that has no key there yet. */
  description?: string;
  /** Advanced styling that rides with the theme, applied after its colours. It may style
   * anything but load nothing (checked by `checkThemeCss` in ./themeCss before it is kept
   * or applied), unlike the personal Custom CSS box, which is the person's own. */
  css?: string;
  /** Set when the theme was installed from Discover: the listing it came from and who made it. */
  source?: { discoverId: string; author?: string };
}

// Neutral surfaces keep the sage brand accent focused on actions and selection.
const STRAFE_DARK: ThemeColors = {
  background: '#24262b',
  foreground: '#f0f1f3',
  card: '#191b20',
  cardForeground: '#f0f1f3',
  popover: '#2b2e35',
  popoverForeground: '#f0f1f3',
  primary: '#92c4a0',
  primaryForeground: '#10251a',
  primaryHover: '#add5b7',
  secondary: '#30333b',
  secondaryForeground: '#e4e7ec',
  muted: '#30333b',
  mutedForeground: '#b3b8c3',
  accent: '#383d46',
  accentForeground: '#f0f1f3',
  destructive: '#c3444d',
  destructiveForeground: '#ffffff',
  border: '#3d424c',
  input: '#505662',
  ring: '#92c4a0',
  statusOnline: '#92c4a0',
  statusIdle: '#dfb965',
  statusDnd: '#ed7c83',
  warning: '#e9bd70',
};

const FOREST: ThemeColors = {
  background: '#202823',
  foreground: '#edf3ed',
  card: '#17211c',
  cardForeground: '#edf3ed',
  popover: '#25332b',
  popoverForeground: '#edf3ed',
  primary: '#92c4a0',
  primaryForeground: '#10251a',
  primaryHover: '#add5b7',
  secondary: '#2b3a31',
  secondaryForeground: '#e3ece4',
  muted: '#2b3a31',
  mutedForeground: '#afbeb3',
  accent: '#34483b',
  accentForeground: '#f0f5ee',
  destructive: '#c3444d',
  destructiveForeground: '#ffffff',
  border: '#3a4b40',
  input: '#4d6354',
  ring: '#92c4a0',
  statusOnline: '#92c4a0',
  statusIdle: '#dfb965',
  statusDnd: '#ed7c83',
  warning: '#e9bd70',
};

const STRAFE_LIGHT: ThemeColors = {
  background: '#f6f9f4',
  foreground: '#1c3023',
  card: '#e7efe5',
  cardForeground: '#1c3023',
  popover: '#ffffff',
  popoverForeground: '#1c3023',
  primary: '#316443',
  primaryForeground: '#ffffff',
  primaryHover: '#254f34',
  secondary: '#dbe7d9',
  secondaryForeground: '#243b2c',
  muted: '#dbe7d9',
  mutedForeground: '#526856',
  accent: '#cedfce',
  accentForeground: '#193322',
  destructive: '#b52d3d',
  destructiveForeground: '#ffffff',
  border: '#c1d1c0',
  input: '#8ba58d',
  ring: '#316443',
  statusOnline: '#316443',
  statusIdle: '#8c620e',
  statusDnd: '#b52d3d',
  warning: '#94600c',
};

const MIDNIGHT: ThemeColors = {
  ...STRAFE_DARK,
  background: '#0a0b0e',
  card: '#111216',
  popover: '#141519',
  muted: '#1d1f24',
  secondary: '#1d1f24',
  accent: '#23262c',
  border: '#24272d',
  input: '#1d1f24',
  mutedForeground: '#a3abb8',
};

const OCEAN: ThemeColors = {
  background: '#0e1420',
  foreground: '#eef2f8',
  card: '#141b29',
  cardForeground: '#eef2f8',
  popover: '#172033',
  popoverForeground: '#eef2f8',
  primary: '#4f8fd6',
  primaryForeground: '#f5f9ff',
  primaryHover: '#3f78b8',
  secondary: '#1c2536',
  secondaryForeground: '#e6ecf5',
  muted: '#1c2536',
  mutedForeground: '#a8b4c8',
  accent: '#223047',
  accentForeground: '#eef2f8',
  destructive: '#b23a3a',
  destructiveForeground: '#fafafa',
  border: '#24304a',
  input: '#1c2536',
  ring: '#5c9be0',
  statusOnline: '#3fae74',
  statusIdle: '#eab308',
  statusDnd: '#ef4444',
  warning: '#f59e0b',
};

const DUSK: ThemeColors = {
  background: '#14101c',
  foreground: '#f4f0fa',
  card: '#1b1626',
  cardForeground: '#f4f0fa',
  popover: '#1f1a2c',
  popoverForeground: '#f4f0fa',
  primary: '#a273d6',
  primaryForeground: '#fbf8ff',
  primaryHover: '#8c5fc0',
  secondary: '#251f33',
  secondaryForeground: '#ede7f5',
  muted: '#251f33',
  mutedForeground: '#b8aecb',
  accent: '#2c2540',
  accentForeground: '#f4f0fa',
  destructive: '#b23a4a',
  destructiveForeground: '#fafafa',
  border: '#2e2740',
  input: '#251f33',
  ring: '#b088e0',
  statusOnline: '#4fae78',
  statusIdle: '#eab308',
  statusDnd: '#ef4444',
  warning: '#f59e0b',
};

export const BUILTIN_THEMES: ThemeDefinition[] = [
  { id: 'strafe-dark', name: 'Strafe Dark', appearance: 'dark', colors: STRAFE_DARK, builtin: true, description: 'The default look.' },
  { id: 'strafe-light', name: 'Strafe Light', appearance: 'light', colors: STRAFE_LIGHT, builtin: true, description: 'Same sage accent on a bright canvas.' },
  { id: 'forest', name: 'Forest', appearance: 'dark', colors: FOREST, builtin: true, description: 'Forest surfaces with sage accents.' },
  { id: 'midnight', name: 'Midnight', appearance: 'dark', colors: MIDNIGHT, builtin: true, description: 'Deeper blacks for OLED.' },
  { id: 'ocean', name: 'Ocean', appearance: 'dark', colors: OCEAN, builtin: true, description: 'Cool blues.' },
  { id: 'dusk', name: 'Dusk', appearance: 'dark', colors: DUSK, builtin: true, description: 'Warm purples.' },
];

export const DEFAULT_THEME_ID = 'strafe-dark';

const HEX_RE = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

export function isHexColor(v: unknown): v is string {
  return typeof v === 'string' && HEX_RE.test(v.trim());
}

/** Expand #abc to #aabbcc, lowercase. */
export function normalizeHex(v: string): string {
  const s = v.trim().toLowerCase();
  if (/^#[0-9a-f]{3}$/.test(s)) {
    return `#${s[1]}${s[1]}${s[2]}${s[2]}${s[3]}${s[3]}`;
  }
  return s;
}

/** Portable JSON shape for sharing themes (the CSS file in ./themeCss is the other one). */
export interface ThemeExport {
  name: string;
  appearance: 'dark' | 'light';
  colors: Partial<ThemeColors>;
  css?: string;
}

export function exportTheme(theme: ThemeDefinition): string {
  const out: ThemeExport = { name: theme.name, appearance: theme.appearance, colors: theme.colors };
  if (theme.css) out.css = theme.css;
  return JSON.stringify(out, null, 2);
}

/**
 * Parse a pasted theme. Missing colors fall back to `base` so a partial theme (just a few
 * overrides) still produces something usable; anything that isn't a hex color is rejected.
 * The error and the name an unnamed theme gets are translated here rather than by the caller,
 * so the signature stays the one the mobile app's theme editor already calls.
 */
export function parseThemeJson(
  json: string,
  base: ThemeColors = STRAFE_DARK
): { ok: true; theme: Omit<ThemeDefinition, 'id'> } | { ok: false; error: string } {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return { ok: false, error: t('themeEditor.importErrors.invalidJson') };
  }
  if (!raw || typeof raw !== 'object') return { ok: false, error: t('themeEditor.importErrors.notObject') };
  const d = raw as Record<string, unknown>;
  const name =
    typeof d.name === 'string' && d.name.trim() ? d.name.trim().slice(0, 60) : t('themeEditor.importedName');
  const appearance = d.appearance === 'light' ? 'light' : 'dark';
  const colorsIn = (d.colors && typeof d.colors === 'object' ? d.colors : {}) as Record<string, unknown>;
  const colors: ThemeColors = { ...base };
  for (const tok of THEME_TOKENS) {
    const v = colorsIn[tok.key];
    if (v === undefined) continue;
    if (!isHexColor(v)) return { ok: false, error: t('themeEditor.importErrors.badColor', { key: tok.key }) };
    colors[tok.key] = normalizeHex(v);
  }
  const theme: Omit<ThemeDefinition, 'id'> = { name, appearance, colors };
  if (typeof d.css === 'string' && d.css.trim()) {
    if (checkThemeCss(d.css)) return { ok: false, error: t('themeEditor.cssErrors.forbidden') };
    theme.css = d.css.trim();
  }
  return { ok: true, theme };
}
