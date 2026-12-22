/**
 * What the theme editor stores for the parts a person changed, and its CSS form.
 *
 * There is no separate field for this in a theme: the changes are a marked block of ordinary
 * rules at the top of the theme's CSS. That way every instance, older client and the Discover
 * check already understand them, and hand-written CSS after the block can still build on them.
 * Reading a theme back splits the block off; a rule in it that the editor does not recognise
 * (someone edited the file) moves to the hand-written CSS rather than being lost.
 */
import { STATE_SUFFIX, THEME_PARTS, type PartState } from './parts';

export type Declarations = Record<string, string>;
export type PartStyle = Partial<Record<PartState, Declarations>>;
export type PartStyles = Record<string, PartStyle>;

export const PARTS_START = '/*! strafe-parts */';
export const PARTS_END = '/*! /strafe-parts */';

/** Later states win over earlier ones on the same element. */
const STATE_ORDER: PartState[] = ['base', 'mention', 'hover', 'focus', 'active'];

/** `:root` lifts a rule above the app's own class rules without needing !important. */
const selectorFor = (selector: string, state: PartState) => `:root ${selector}${STATE_SUFFIX[state]}`;

const BY_SELECTOR = new Map<string, { id: string; state: PartState }>();
for (const p of THEME_PARTS) {
  for (const state of STATE_ORDER) BY_SELECTOR.set(selectorFor(p.selector, state), { id: p.id, state });
}

/** Split at top level on `sep`, leaving quotes, brackets and comments alone. */
export function splitTop(s: string, sep: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!;
    if (c === '"' || c === "'") {
      const end = s.indexOf(c, i + 1);
      if (end < 0) break;
      i = end;
    } else if (c === '(') depth++;
    else if (c === ')') depth--;
    else if (c === sep && depth === 0) {
      out.push(s.slice(start, i));
      start = i + 1;
    }
  }
  out.push(s.slice(start));
  return out.map((x) => x.trim()).filter(Boolean);
}

/**
 * Whether a value can go in a rule without changing anything outside it: one stray brace or
 * an open quote would swallow every rule after it.
 */
export function safeValue(v: string): boolean {
  if (/[{}\\]|\/\*|\*\//.test(v)) return false;
  let depth = 0;
  for (let i = 0; i < v.length; i++) {
    const c = v[i]!;
    if (c === '"' || c === "'") {
      const end = v.indexOf(c, i + 1);
      if (end < 0) return false;
      i = end;
    } else if (c === '(') depth++;
    else if (c === ')' && --depth < 0) return false;
    else if (c === ';' && depth === 0) return false;
  }
  return depth === 0;
}

const PROP_RE = /^-{0,2}[a-z][a-z0-9-]*$/i;

/** Read `prop: value; …`. `ok` is false when any piece is not a declaration that can be kept. */
export function parseDeclarations(body: string): { ok: boolean; decls: Declarations } {
  const decls: Declarations = {};
  let ok = true;
  for (const piece of splitTop(body, ';')) {
    const at = piece.indexOf(':');
    const prop = at > 0 ? piece.slice(0, at).trim() : '';
    const value = at > 0 ? piece.slice(at + 1).trim() : '';
    if (!PROP_RE.test(prop) || !value || !safeValue(value)) ok = false;
    else decls[prop.startsWith('--') ? prop : prop.toLowerCase()] = value;
  }
  return { ok, decls };
}

export const declarationsText = (d: Declarations): string =>
  Object.entries(d)
    .map(([k, v]) => `${k}: ${v};`)
    .join('\n');

/** Safari still wants the prefix; it is written out but never stored. */
const PREFIXED = 'backdrop-filter';

export const hasPartStyle = (s: PartStyle | undefined): boolean =>
  !!s && Object.values(s).some((d) => d && Object.keys(d).length > 0);

export function partStylesToCss(styles: PartStyles): string {
  const rules: string[] = [];
  for (const part of THEME_PARTS) {
    const style = styles[part.id];
    if (!style) continue;
    for (const state of STATE_ORDER) {
      const decls = Object.entries(style[state] ?? {}).filter(([, v]) => v && safeValue(v));
      if (!decls.length) continue;
      const lines = decls.flatMap(([k, v]) => (k === PREFIXED ? [`  -webkit-${k}: ${v};`, `  ${k}: ${v};`] : [`  ${k}: ${v};`]));
      rules.push(`${selectorFor(part.selector, state)} {\n${lines.join('\n')}\n}`);
    }
  }
  return rules.length ? `${PARTS_START}\n${rules.join('\n')}\n${PARTS_END}` : '';
}

/** A theme's whole CSS: the parts block, then what was written by hand. */
export function joinThemeCss(styles: PartStyles, own: string): string {
  return [partStylesToCss(styles), own.trim()].filter(Boolean).join('\n\n');
}

/** Where the `}` closing the `{` at `open` is, or -1. */
function closeAt(s: string, open: number): number {
  let depth = 0;
  for (let i = open; i < s.length; i++) {
    const c = s[i];
    if (c === '"' || c === "'") {
      const end = s.indexOf(c, i + 1);
      if (end < 0) return -1;
      i = end;
    } else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return i;
  }
  return -1;
}

/** The reverse of `joinThemeCss`. CSS with no block comes back whole as `own`. */
export function splitThemeCss(css: string | undefined): { styles: PartStyles; own: string } {
  const text = css ?? '';
  const from = text.indexOf(PARTS_START);
  const to = from < 0 ? -1 : text.indexOf(PARTS_END, from);
  if (to < 0) return { styles: {}, own: text.trim() };
  const block = text.slice(from + PARTS_START.length, to);
  const styles: PartStyles = {};
  const kept: string[] = [];
  for (let i = 0; i < block.length; ) {
    const open = block.indexOf('{', i);
    const close = open < 0 ? -1 : closeAt(block, open);
    if (close < 0) {
      if (block.slice(i).trim()) kept.push(block.slice(i).trim());
      break;
    }
    const selector = block.slice(i, open).trim().replace(/\s+/g, ' ');
    const known = BY_SELECTOR.get(selector);
    const body = block.slice(open + 1, close);
    const { ok, decls } = parseDeclarations(body);
    if (known && ok) {
      delete decls[`-webkit-${PREFIXED}`];
      const part = (styles[known.id] ??= {});
      part[known.state] = { ...part[known.state], ...decls };
    } else {
      kept.push(block.slice(i, close + 1).trim());
    }
    i = close + 1;
  }
  const own = [text.slice(0, from).trim(), ...kept, text.slice(to + PARTS_END.length).trim()].filter(Boolean).join('\n\n');
  return { styles, own };
}

/* ------------------------------------------------------------------ values the controls edit */

/** A colour: one of the theme's own (it follows when the theme's colours change) or a fixed one. */
export interface Paint {
  /** `--color-…`, or '' for a fixed colour. */
  token: string;
  hex: string;
  /** 0-100 */
  alpha: number;
}

const HEX = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i;

export function parsePaint(v: string | undefined): Paint | null {
  const s = (v ?? '').trim();
  if (s === 'transparent') return { token: '', hex: '#000000', alpha: 0 };
  const hex = HEX.exec(s);
  if (hex) return { token: '', hex: `#${hex[1]!.toLowerCase()}`, alpha: hex[2] ? Math.round((parseInt(hex[2], 16) / 255) * 100) : 100 };
  const token = /^var\((--color-[a-z-]+)\)$/.exec(s);
  if (token) return { token: token[1]!, hex: '#000000', alpha: 100 };
  const mix = /^color-mix\(in srgb, var\((--color-[a-z-]+)\) (\d{1,3})%, transparent\)$/.exec(s);
  if (mix) return { token: mix[1]!, hex: '#000000', alpha: Math.min(100, Number(mix[2])) };
  return null;
}

export function paintCss(p: Paint): string {
  const alpha = Math.max(0, Math.min(100, Math.round(p.alpha)));
  if (p.token) return alpha === 100 ? `var(${p.token})` : `color-mix(in srgb, var(${p.token}) ${alpha}%, transparent)`;
  return alpha === 100 ? p.hex : `${p.hex}${Math.round((alpha / 100) * 255).toString(16).padStart(2, '0')}`;
}

export type Fill =
  | { kind: 'none' }
  | { kind: 'color'; paint: Paint }
  | { kind: 'gradient'; shape: 'linear' | 'radial'; angle: number; stops: { paint: Paint; at: number }[] }
  | { kind: 'image'; url: string; fit: 'cover' | 'contain' | 'tile'; position: string; dim: Paint }
  | { kind: 'custom'; raw: string };

export const IMAGE_POSITIONS = ['center', 'top', 'bottom', 'left', 'right'] as const;
const TILE = '320px';

export function fillCss(f: Fill): string {
  switch (f.kind) {
    case 'none':
      return '';
    case 'color':
      return paintCss(f.paint);
    case 'gradient': {
      const stops = f.stops.map((s) => `${paintCss(s.paint)} ${Math.round(s.at)}%`).join(', ');
      return f.shape === 'radial' ? `radial-gradient(circle at top, ${stops})` : `linear-gradient(${Math.round(f.angle)}deg, ${stops})`;
    }
    case 'image': {
      const dim = paintCss(f.dim);
      const size = f.fit === 'tile' ? `${f.position} / ${TILE} repeat` : `${f.position} / ${f.fit} no-repeat`;
      return `linear-gradient(${dim}, ${dim}), url("${f.url}") ${size}`;
    }
    case 'custom':
      return f.raw;
  }
}

export function parseFill(v: string | undefined): Fill {
  const s = (v ?? '').trim();
  if (!s) return { kind: 'none' };
  const paint = parsePaint(s);
  if (paint) return { kind: 'color', paint };
  const layers = splitTop(s, ',');
  const inner = (layer: string, fn: string) => (layer.startsWith(`${fn}(`) && layer.endsWith(')') ? layer.slice(fn.length + 1, -1) : null);
  if (layers.length === 2) {
    const dim = parsePaint(splitTop(inner(layers[0]!, 'linear-gradient') ?? '', ',')[0]);
    const image = /^url\("(data:image\/[^"]+)"\) (\w+) \/ (cover|contain|320px) (no-repeat|repeat)$/.exec(layers[1]!);
    if (dim && image) {
      return { kind: 'image', url: image[1]!, position: image[2]!, fit: image[3] === TILE ? 'tile' : (image[3] as 'cover' | 'contain'), dim };
    }
  }
  if (layers.length === 1) {
    const linear = inner(s, 'linear-gradient');
    const radial = inner(s, 'radial-gradient');
    const args = splitTop(linear ?? radial ?? '', ',');
    const head = args.shift() ?? '';
    const angle = /^(-?\d+)deg$/.exec(head);
    const stops = args.map((a) => {
      const m = /^(.*) (\d{1,3})%$/.exec(a);
      const p = parsePaint(m?.[1]);
      return p ? { paint: p, at: Number(m![2]) } : null;
    });
    if ((linear && angle) || (radial && head === 'circle at top')) {
      if (stops.length >= 2 && stops.every((x) => x !== null)) {
        return { kind: 'gradient', shape: linear ? 'linear' : 'radial', angle: angle ? Number(angle[1]) : 180, stops };
      }
    }
  }
  return { kind: 'custom', raw: s };
}

export interface Shadow {
  x: number;
  y: number;
  blur: number;
  spread: number;
  inset: boolean;
  paint: Paint;
}

export const shadowCss = (s: Shadow): string =>
  `${s.inset ? 'inset ' : ''}${s.x}px ${s.y}px ${s.blur}px ${s.spread}px ${paintCss(s.paint)}`;

export function parseShadow(v: string | undefined): Shadow | null {
  const m = /^(inset )?(-?\d+)px (-?\d+)px (\d+)px (-?\d+)px (.+)$/.exec((v ?? '').trim());
  const paint = parsePaint(m?.[6]);
  if (!m || !paint) return null;
  return { inset: !!m[1], x: Number(m[2]), y: Number(m[3]), blur: Number(m[4]), spread: Number(m[5]), paint };
}

/** `4px` / `4px 8px` … as [top, right, bottom, left]; null for anything else. */
export function parseSides(v: string | undefined): [number, number, number, number] | null {
  const parts = (v ?? '').trim().split(/\s+/);
  if (parts.length > 4) return null;
  const n = parts.map((p) => (/^-?\d+(\.\d+)?px$/.test(p) || p === '0' ? parseFloat(p) : NaN));
  if (!n.length || n.some(Number.isNaN)) return null;
  const [a, b = a, c = a, d = b] = n as [number, number?, number?, number?];
  return [a, b!, c!, d!];
}

export const sidesCss = (s: readonly number[]): string =>
  s.every((x) => x === s[0]) ? `${s[0]}px` : s.map((x) => `${x}px`).join(' ');

/** One function's number out of a filter list: `blur(12px)`, `brightness(110%)`. */
export function filterArg(v: string | undefined, fn: string): number | null {
  const m = new RegExp(`(?:^|\\s)${fn}\\((-?\\d+(?:\\.\\d+)?)(?:px|%|deg)?\\)`).exec(v ?? '');
  return m ? Number(m[1]) : null;
}

const FILTER_UNITS: Record<string, string> = { blur: 'px', brightness: '%', saturate: '%', 'hue-rotate': 'deg' };

/** A filter list with one function set, or removed with null. */
export function withFilterArg(v: string | undefined, fn: string, n: number | null): string {
  const rest = splitTop((v ?? '').replace(/\)\s+/g, ')|'), '|').filter((p) => !p.startsWith(`${fn}(`));
  if (n !== null) rest.push(`${fn}(${n}${FILTER_UNITS[fn] ?? ''})`);
  return rest.join(' ');
}
