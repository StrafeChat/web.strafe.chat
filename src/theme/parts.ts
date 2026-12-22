/**
 * The parts of the app a theme can restyle one at a time.
 *
 * Each part is a stable `app-*` class on the real element (put there by theme/appChrome.ts
 * and the components). The theme editor lists them, finds the one under the pointer, and
 * writes plain CSS against the class (theme/partStyles.ts), so a theme made here exports,
 * imports and travels through Discover like any other. The ids and classes end up in
 * people's saved themes and in the developer docs: add freely, never rename or reuse one.
 * `npm run check:theme-parts` fails when a class here is no longer used by the app.
 */

export type PartGroup = 'app' | 'navigation' | 'conversation' | 'messages' | 'composer' | 'panels' | 'controls' | 'voice';

/** `active` is the selected / switched-on / speaking look, `mention` a message that mentions you. */
export type PartState = 'base' | 'hover' | 'focus' | 'active' | 'mention';

/** Which sets of controls make sense for a part. */
export type PartControls = 'fill' | 'text' | 'border' | 'spacing' | 'effects';

export interface ThemePart {
  id: string;
  group: PartGroup;
  selector: string;
  states?: Exclude<PartState, 'base'>[];
  controls: PartControls[];
  /** Offer "hide". Left out for anything a person would need to find their way back. */
  hide?: boolean;
}

export const PART_GROUPS: PartGroup[] = ['app', 'navigation', 'conversation', 'messages', 'composer', 'panels', 'controls', 'voice'];

export const STATE_SUFFIX: Record<PartState, string> = {
  base: '',
  hover: ':hover',
  focus: ':focus-within',
  active: '.app-active',
  mention: '.app-mentioned',
};

const ALL: PartControls[] = ['fill', 'text', 'border', 'spacing', 'effects'];
const BOX: PartControls[] = ['fill', 'border', 'spacing', 'effects'];
const SURFACE: PartControls[] = ['fill', 'border', 'effects'];
const TEXT: PartControls[] = ['text', 'spacing', 'effects'];

/**
 * Order matters twice: it is the order rules are written in, and when one element is several
 * parts the picker takes the last. So the general part comes before the specific one.
 */
export const THEME_PARTS: ThemePart[] = [
  // The page itself: text only, because the backdrop and the shell paint over its fill.
  { id: 'app', group: 'app', selector: 'body', controls: ['text'] },
  { id: 'backdrop', group: 'app', selector: '.app-backdrop', controls: ['fill'] },
  // Behind the rails and the conversation: a picture here shows through whichever of them is see-through.
  { id: 'shell', group: 'app', selector: '.app-shell', controls: ['fill'] },
  { id: 'titleBar', group: 'app', selector: '.app-title-bar', controls: SURFACE },
  { id: 'scrollbar', group: 'app', selector: '.overlay-scrollbar-thumb', states: ['hover'], controls: ['fill', 'border'] },
  { id: 'avatar', group: 'app', selector: '.app-avatar', states: ['hover'], controls: ['fill', 'border', 'effects'] },
  { id: 'badge', group: 'app', selector: '.app-badge', controls: ALL, hide: true },
  { id: 'tag', group: 'app', selector: '.app-tag', controls: ALL },
  { id: 'sectionLabel', group: 'app', selector: '.app-section-label', controls: TEXT },

  { id: 'spaceRail', group: 'navigation', selector: '.app-space-rail', controls: BOX },
  { id: 'railButton', group: 'navigation', selector: '.app-rail-button', states: ['hover', 'active'], controls: ALL },
  { id: 'spaceIcon', group: 'navigation', selector: '.app-space-icon', states: ['hover', 'active'], controls: ALL },
  { id: 'spaceFolder', group: 'navigation', selector: '.app-space-folder', states: ['hover'], controls: SURFACE },
  { id: 'spaceIndicator', group: 'navigation', selector: '.app-space-indicator', controls: SURFACE },
  { id: 'roomRail', group: 'navigation', selector: '.app-room-rail', controls: BOX },
  { id: 'listRow', group: 'navigation', selector: '.app-list-row', states: ['hover', 'active'], controls: ALL },
  { id: 'roomRow', group: 'navigation', selector: '.app-room-row', states: ['hover', 'active'], controls: ALL },
  { id: 'unreadDot', group: 'navigation', selector: '.app-unread-dot', controls: SURFACE, hide: true },
  { id: 'userDock', group: 'navigation', selector: '.app-user-dock', controls: BOX },

  { id: 'conversation', group: 'conversation', selector: '.app-conversation', controls: BOX },
  { id: 'header', group: 'conversation', selector: '.app-header-bar', controls: BOX },
  { id: 'spaceHeader', group: 'navigation', selector: '.app-space-header', controls: BOX },
  { id: 'tabBar', group: 'navigation', selector: '.app-tab-bar', controls: SURFACE },
  { id: 'pageTitle', group: 'conversation', selector: '.app-page-title', controls: TEXT },
  { id: 'roomTopic', group: 'conversation', selector: '.app-room-topic', controls: TEXT, hide: true },
  { id: 'unreadBanner', group: 'conversation', selector: '.app-unread-banner', controls: ALL },
  { id: 'typing', group: 'conversation', selector: '.app-typing', controls: TEXT, hide: true },

  { id: 'messageList', group: 'messages', selector: '.app-message-list', controls: ['fill', 'border', 'effects'] },
  { id: 'dateDivider', group: 'messages', selector: '.app-date-divider', controls: ['spacing', 'effects'], hide: true },
  { id: 'dateDividerLine', group: 'messages', selector: '.app-date-divider > div', controls: ['fill', 'effects'] },
  { id: 'dateDividerText', group: 'messages', selector: '.app-date-divider > span', controls: ALL },
  { id: 'newDividerLine', group: 'messages', selector: '.app-new-divider > div', controls: ['fill', 'effects'] },
  { id: 'newDividerText', group: 'messages', selector: '.app-new-divider > span', controls: ALL },
  { id: 'message', group: 'messages', selector: '.app-message', states: ['hover', 'mention'], controls: BOX },
  { id: 'systemMessage', group: 'messages', selector: '.app-system-message', states: ['hover'], controls: BOX },
  { id: 'messageAuthor', group: 'messages', selector: '.app-message-author', states: ['hover'], controls: ['text', 'effects'] },
  { id: 'messageTime', group: 'messages', selector: '.app-message-time', controls: ['text', 'effects'], hide: true },
  { id: 'messageText', group: 'messages', selector: '.app-message-text', controls: ALL },
  { id: 'messageReply', group: 'messages', selector: '.app-message-reply', states: ['hover'], controls: ALL },
  { id: 'mention', group: 'messages', selector: '.app-mention', states: ['hover'], controls: ALL },
  { id: 'inlineCode', group: 'messages', selector: '.app-inline-code', controls: ALL },
  { id: 'codeBlock', group: 'messages', selector: '.app-code-block', controls: BOX },
  { id: 'media', group: 'messages', selector: '.app-media', states: ['hover'], controls: ['border', 'effects'] },
  { id: 'fileCard', group: 'messages', selector: '.app-file-card', states: ['hover'], controls: BOX },
  { id: 'linkPreview', group: 'messages', selector: '.app-link-preview', states: ['hover'], controls: BOX },
  { id: 'threadCard', group: 'messages', selector: '.app-thread-card', states: ['hover'], controls: BOX },
  { id: 'reaction', group: 'messages', selector: '.app-reaction', states: ['hover', 'active'], controls: ALL },
  { id: 'messageToolbar', group: 'messages', selector: '.app-message-toolbar', controls: BOX },

  { id: 'composer', group: 'composer', selector: '.app-composer', controls: ['fill', 'border', 'effects'] },
  { id: 'composerStrip', group: 'composer', selector: '.app-composer-strip', controls: SURFACE },

  { id: 'sidePanel', group: 'panels', selector: '.app-side-panel', controls: BOX },
  { id: 'memberRow', group: 'panels', selector: '.app-member-row', states: ['hover'], controls: BOX },
  { id: 'memberStatus', group: 'panels', selector: '.app-member-status', controls: ['text', 'effects'], hide: true },
  { id: 'floatPanel', group: 'panels', selector: '.app-float-panel', controls: BOX },
  { id: 'popover', group: 'panels', selector: '.app-popover', controls: SURFACE },
  { id: 'menu', group: 'panels', selector: '.app-menu', controls: BOX },
  { id: 'menuItem', group: 'panels', selector: '.app-menu-item', states: ['hover'], controls: ALL },
  { id: 'tooltip', group: 'panels', selector: '.app-tooltip', controls: ALL },
  { id: 'dialogBackdrop', group: 'panels', selector: '.app-dialog-backdrop', controls: ['fill', 'effects'] },
  { id: 'dialog', group: 'panels', selector: '.app-dialog', controls: SURFACE },
  { id: 'settingsWindow', group: 'panels', selector: '.app-settings-window', controls: SURFACE },
  { id: 'settingsNav', group: 'panels', selector: '.app-settings-nav', controls: SURFACE },
  { id: 'settingsNavItem', group: 'panels', selector: '.app-settings-nav-item', states: ['hover', 'active'], controls: ALL },
  { id: 'settingsCard', group: 'panels', selector: '.app-settings-card', states: ['hover'], controls: BOX },

  { id: 'button', group: 'controls', selector: '.app-button', states: ['hover'], controls: ['text', 'border', 'spacing', 'effects'] },
  { id: 'buttonPrimary', group: 'controls', selector: '.app-button-primary', states: ['hover'], controls: ALL },
  { id: 'buttonSecondary', group: 'controls', selector: '.app-button-secondary', states: ['hover'], controls: ALL },
  { id: 'buttonOutline', group: 'controls', selector: '.app-button-outline', states: ['hover'], controls: ALL },
  { id: 'buttonGhost', group: 'controls', selector: '.app-button-ghost', states: ['hover'], controls: ALL },
  { id: 'buttonDanger', group: 'controls', selector: '.app-button-destructive', states: ['hover'], controls: ALL },
  { id: 'iconButton', group: 'controls', selector: '.app-icon-button', states: ['hover', 'active'], controls: ALL },
  { id: 'composerButton', group: 'composer', selector: '.app-composer-box .app-icon-button', states: ['hover', 'active'], controls: ALL },
  { id: 'input', group: 'controls', selector: '.app-input', states: ['hover', 'focus'], controls: ALL },
  { id: 'toggle', group: 'controls', selector: '.app-toggle', states: ['hover', 'active'], controls: SURFACE },
  { id: 'tabs', group: 'controls', selector: '.app-tabs', controls: BOX },
  { id: 'tab', group: 'controls', selector: '.app-tab', states: ['hover', 'active'], controls: ALL },

  { id: 'voiceDock', group: 'voice', selector: '.app-voice-dock', controls: BOX },
  { id: 'voiceStage', group: 'voice', selector: '.app-voice-stage', controls: ['fill', 'border'] },
  { id: 'voiceTile', group: 'voice', selector: '.app-voice-tile', states: ['hover', 'active'], controls: SURFACE },
  { id: 'voiceUser', group: 'voice', selector: '.app-voice-user', states: ['hover'], controls: ALL },
];

const BY_ID = new Map(THEME_PARTS.map((p) => [p.id, p]));

export const partById = (id: string): ThemePart | undefined => BY_ID.get(id);

/** Marks the editor's own UI, which is never a part. */
export const EDITOR_UI_ATTR = 'data-theme-editor-ui';

export const inEditorUi = (el: EventTarget | null): boolean =>
  el instanceof Element && !!el.closest(`[${EDITOR_UI_ATTR}]`);

/** The part an element is, the most specific one when it is several. */
export function partOf(el: Element): ThemePart | undefined {
  for (let i = THEME_PARTS.length - 1; i >= 0; i--) {
    if (el.matches(THEME_PARTS[i]!.selector)) return THEME_PARTS[i];
  }
  return undefined;
}

/**
 * The parts containing an element, innermost first, each once. The page itself is always last.
 * `behind` is everything under the same point: a part that is a background layer beside the
 * element rather than around it (the message box's fill) counts as containing it.
 */
export function partsAround(el: Element | null, behind: Element[] = []): { part: ThemePart; el: Element }[] {
  const out: { part: ThemePart; el: Element }[] = [];
  const add = (e: Element) => {
    const part = partOf(e);
    if (part && !out.some((o) => o.part.id === part.id)) out.push({ part, el: e });
  };
  for (let cur = el; cur && cur !== document.documentElement; cur = cur.parentElement) {
    if (cur !== el) for (const b of behind) if (b.parentElement === cur && !b.contains(el)) add(b);
    add(cur);
  }
  return out;
}

/** What is at a point on screen, looking past the editor's own overlays. */
export function partsAtPoint(x: number, y: number): { part: ThemePart; el: Element }[] {
  const stack = document.elementsFromPoint(x, y).filter((e) => !inEditorUi(e));
  return partsAround(stack[0] ?? null, stack);
}

/** The elements on screen that are this part right now. */
export function elementsOf(part: ThemePart, limit = 60): Element[] {
  const out: Element[] = [];
  for (const el of document.querySelectorAll(part.selector)) {
    if (inEditorUi(el)) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) continue;
    if (r.bottom <= 0 || r.right <= 0 || r.top >= innerHeight || r.left >= innerWidth) continue;
    out.push(el);
    if (out.length >= limit) break;
  }
  return out;
}
