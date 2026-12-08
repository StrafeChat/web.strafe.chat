import { getDiscoverTheme, type DiscoverEntry } from '../api/discover';
import { appearance, saveCustomTheme } from '../stores/appearance';
import { themeFromShared } from '../theme/themeCss';
import type { ThemeDefinition } from '../theme/themes';

/** The local id a theme installed from Discover is kept under, so installing it again
 * updates the copy instead of adding another. */
export const installedThemeId = (discoverId: string) => `discover-${discoverId}`;

export const installedTheme = (discoverId: string): ThemeDefinition | undefined =>
  appearance.customThemes.find((th) => th.id === installedThemeId(discoverId));

/** A listing's theme with its CSS: the directory leaves the CSS out, so fetch it when it has some. */
export async function withThemeCss(entry: DiscoverEntry): Promise<DiscoverEntry> {
  if (!entry.theme || !entry.theme.has_css || entry.theme.css !== undefined) return entry;
  return getDiscoverTheme(entry.id);
}

/** What a listing looks like as a local theme (for previews), or null if it cannot be applied. */
export function themeOfEntry(entry: DiscoverEntry): ThemeDefinition | null {
  const card = entry.theme;
  if (!card) return null;
  const th = themeFromShared(card);
  if (!th) return null;
  return { ...th, id: installedThemeId(entry.id), source: { discoverId: entry.id, author: card.author?.username } };
}

/** Install (or update) a theme from Discover and switch to it. */
export async function installDiscoverTheme(entry: DiscoverEntry): Promise<boolean> {
  const full = await withThemeCss(entry);
  const th = themeOfEntry(full);
  if (!th) return false;
  saveCustomTheme(th);
  return true;
}
