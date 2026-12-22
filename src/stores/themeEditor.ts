import { createSignal } from 'solid-js';
import type { ThemeDefinition } from '../theme/themes';

/**
 * The theme editor (components/themeEditor) is mounted once at the root, beside the app
 * rather than over it, so the app stays visible and usable while it is being restyled.
 * This only says whether it is open and which theme it started from.
 */
const [session, setSession] = createSignal<{ base: ThemeDefinition | null } | null>(null);

export const themeEditorSession = session;

/** Edit a custom theme in place, or start a new one from a built-in (or from scratch). */
export function openThemeEditor(base: ThemeDefinition | null) {
  setSession({ base });
}

export function closeThemeEditor() {
  setSession(null);
}
