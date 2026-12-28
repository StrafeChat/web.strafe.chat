import { createSignal, type JSX } from 'solid-js';

export interface MenuRange {
  min: number;
  max: number;
  step?: number;
  value: number;
  /** A translated/formatted value for the person, and for assistive technology. */
  displayValue?: string;
  onInput: (value: number) => void;
}

export interface ContextMenuItem {
  label: string;
  icon?: string;
  color?: string;
  /** Receives the click event so handlers can e.g. check shiftKey. */
  onClick: (e?: MouseEvent) => void;
  disabled?: boolean;
  /** Reactive items can disappear when the relevant state or permission changes. */
  visible?: boolean;
  danger?: boolean;
  /** Copies the thing's id: always the last item, under its own divider, with the id icon. */
  kind?: 'copyId';
  submenu?: ContextMenuItem[];
  /** A choice among siblings or an independent toggle; keepOpen leaves the choice visible. */
  checked?: boolean;
  checkType?: 'radio' | 'checkbox';
  section?: string;
  /** Separate related items without drawing a section heading. */
  group?: string;
  keepOpen?: boolean;
  /** A live range control. It never dismisses the menu when adjusted. */
  range?: MenuRange;
}

/** Which block of a menu an item sits in: actions, then destructive ones, then the id. */
export function menuGroup(item: ContextMenuItem): number {
  return item.kind === 'copyId' ? 2 : item.danger ? 1 : 0;
}

/** Order every level without cloning reactive items (which would freeze their getters). */
export function normalizeMenu(items: ContextMenuItem[]): ContextMenuItem[] {
  return items.filter(item => item.visible !== false).sort((a, b) => menuGroup(a) - menuGroup(b));
}

export interface MenuAnchor {
  el: HTMLElement;
  align: 'start' | 'end';
  matchWidth: boolean;
}

export interface MenuOptions {
  label?: string;
  /** A title on desktop as well as a sheet (e.g. the participant's name). */
  title?: string;
  /** Minimum panel width, clamped to the viewport. */
  minWidth?: number;
  /** Follow state such as a participant leaving, even without another click. */
  valid?: () => boolean;
  sheet?: MenuSheetExtras;
}

/** What a menu adds as a bottom sheet: a title and content (e.g. quick reactions). */
export interface MenuSheetExtras {
  title?: string;
  header?: () => JSX.Element;
}

interface MenuState extends MenuOptions {
  session: number;
  open: boolean;
  x: number;
  y: number;
  items: ContextMenuItem[];
  anchor?: MenuAnchor;
  opener?: HTMLElement;
}

let nextSession = 0;
const [state, setState] = createSignal<MenuState>({ session: 0, open: false, x: 0, y: 0, items: [] });
export const contextMenuState = state;

function focusedElement(): HTMLElement | undefined {
  return document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
}

export function showContextMenu(e: MouseEvent, items: ContextMenuItem[], sheet?: MenuSheetExtras, options: MenuOptions = {}): number {
  e.preventDefault();
  e.stopPropagation();
  const target = e.currentTarget instanceof HTMLElement ? e.currentTarget : undefined;
  // Clicking a button opens a dropdown; keyboard context-menu / Shift+F10 anchors
  // to the focused control instead of the browser's (0,0) pointer fallback.
  if (target && e.type === 'click' && target.matches('button, [role="button"]')) {
    return showMenuAt(target, items, { ...options, align: 'end', sheet });
  }
  const active = focusedElement();
  const opener = target && (target.tabIndex >= 0 || target.hasAttribute('tabindex')) ? target : active;
  const fromKeyboard = e.clientX === 0 && e.clientY === 0 && e.button !== 2;
  const rect = fromKeyboard ? opener?.getBoundingClientRect() : undefined;
  const session = ++nextSession;
  setState({
    ...options,
    session,
    open: true,
    x: rect?.left ?? e.clientX,
    y: rect?.bottom ?? e.clientY,
    items,
    opener,
    sheet: sheet ?? options.sheet,
  });
  return session;
}

export function showMenuAt(
  el: HTMLElement,
  items: ContextMenuItem[],
  opts: MenuOptions & { align?: 'start' | 'end'; matchWidth?: boolean } = {},
): number {
  if (isMenuOpenFor(el)) {
    closeContextMenu();
    return 0;
  }
  const r = el.getBoundingClientRect();
  const session = ++nextSession;
  setState({
    ...opts,
    session,
    open: true,
    x: opts.align === 'end' ? r.right : r.left,
    y: r.bottom,
    items,
    opener: el,
    anchor: { el, align: opts.align ?? 'start', matchWidth: !!opts.matchWidth },
  });
  return session;
}

export function isMenuOpenFor(el: HTMLElement | undefined): boolean {
  const s = state();
  return !!el && s.open && s.anchor?.el === el;
}

/** Re-render an open dropdown's items in place, keeping its position and focus. */
export function updateMenuItems(el: HTMLElement, items: ContextMenuItem[]) {
  if (!isMenuOpenFor(el)) return;
  setState((s) => ({ ...s, items }));
}

/** An asynchronous action must not dismiss a different menu opened while it was waiting. */
export function closeContextMenu(session?: number) {
  setState((s) => s.open && (session === undefined || s.session === session)
    ? { session: s.session, open: false, x: 0, y: 0, items: [] }
    : s);
}
