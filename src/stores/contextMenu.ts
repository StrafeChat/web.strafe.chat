import { createSignal, type JSX } from 'solid-js';

export interface ContextMenuItem {
  label: string;
  icon?: string;
  color?: string;
  /** Receives the click event so handlers can e.g. check shiftKey. */
  onClick: (e?: MouseEvent) => void;
  disabled?: boolean;
  danger?: boolean;
  /** Copies the thing's id: always the last item, under its own divider, with the id icon. */
  kind?: 'copyId';
  submenu?: ContextMenuItem[];
  /** A choice among siblings (notification level, playback speed): a check shows when set. */
  checked?: boolean;
  /** A small heading drawn above the first item of each run that shares it. */
  section?: string;
  /** Leave the menu open after the click (a toggle the person may flip again). */
  keepOpen?: boolean;
}

/** Which block of a menu an item sits in: actions, then destructive ones, then the id. */
export function menuGroup(item: ContextMenuItem): number {
  return item.kind === 'copyId' ? 2 : item.danger ? 1 : 0;
}

/**
 * Every menu in one shape, whoever built it: ordinary actions in the order given, destructive
 * ones after them, and Copy ID last (the renderer draws a divider between the blocks).
 */
export function normalizeMenu(items: ContextMenuItem[]): ContextMenuItem[] {
  return items
    .map((item, i) => ({ item: item.kind === 'copyId' ? { ...item, icon: 'fa-id-card' } : item, i }))
    .sort((a, b) => menuGroup(a.item) - menuGroup(b.item) || a.i - b.i)
    .map((x) => x.item);
}

export interface MenuAnchor {
  el: HTMLElement;
  /** Which edge of the trigger the menu lines up with. */
  align: 'start' | 'end';
  /** At least as wide as the trigger (a header dropdown). */
  matchWidth: boolean;
}

const [state, setState] = createSignal<{
  open: boolean;
  x: number;
  y: number;
  items: ContextMenuItem[];
  anchor?: MenuAnchor;
  label?: string;
  sheet?: MenuSheetExtras;
}>({ open: false, x: 0, y: 0, items: [] });

/**
 * What a menu adds when it opens as a bottom sheet on a phone: a title over the rows and
 * content above them (a message's quick reactions). A desktop menu ignores both.
 */
export interface MenuSheetExtras {
  title?: string;
  header?: () => JSX.Element;
}

export const contextMenuState = state;

export function showContextMenu(e: MouseEvent, items: ContextMenuItem[], sheet?: MenuSheetExtras) {
  e.preventDefault();
  e.stopPropagation();
  // Opened by clicking a button (a "more" button), not by right-clicking: drop down from the
  // button like any other dropdown instead of appearing wherever the cursor was.
  const trigger = e.type === 'click' ? e.currentTarget : null;
  if (trigger instanceof HTMLElement && trigger.matches('button, [role="button"]')) {
    showMenuAt(trigger, items, { align: 'end', sheet });
    return;
  }
  setState({
    open: true,
    x: e.clientX,
    y: e.clientY,
    items: normalizeMenu(items),
    sheet,
  });
}

/**
 * The same menu as a dropdown under a button (space header, notification bell, "more"
 * buttons), so every menu in the app looks and orders alike. Calling it again for the
 * trigger that opened it closes it.
 */
export function showMenuAt(
  el: HTMLElement,
  items: ContextMenuItem[],
  opts: { align?: 'start' | 'end'; matchWidth?: boolean; label?: string; sheet?: MenuSheetExtras } = {},
) {
  if (isMenuOpenFor(el)) {
    closeContextMenu();
    return;
  }
  const r = el.getBoundingClientRect();
  setState({
    open: true,
    x: opts.align === 'end' ? r.right : r.left,
    y: r.bottom,
    items: normalizeMenu(items),
    anchor: { el, align: opts.align ?? 'start', matchWidth: !!opts.matchWidth },
    label: opts.label,
    sheet: opts.sheet,
  });
}

/** Whether the open menu is the dropdown of `el` (for aria-expanded and chevrons). */
export function isMenuOpenFor(el: HTMLElement | undefined): boolean {
  const s = state();
  return !!el && s.open && s.anchor?.el === el;
}

/** Re-render an open dropdown's items in place (a check moved), keeping its position. */
export function updateMenuItems(el: HTMLElement, items: ContextMenuItem[]) {
  if (!isMenuOpenFor(el)) return;
  setState((s) => ({ ...s, items: normalizeMenu(items) }));
}

export function closeContextMenu() {
  setState((s) => ({ ...s, open: false }));
}
