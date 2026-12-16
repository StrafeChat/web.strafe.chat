import { ICON_ALIASES } from './catalog';

/** Accept semantic names and the icon strings already saved in folders and shared stores. */
export function resolveIconName(spec: string): string {
  for (const token of spec.trim().split(/\s+/)) {
    const name = token.replace(/^fa-/, '');
    if (Object.hasOwn(ICON_ALIASES, name)) return ICON_ALIASES[name]!;
  }
  return 'question';
}
