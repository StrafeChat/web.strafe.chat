import { createSignal } from 'solid-js';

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

const [state, setState] = createSignal<{
  open: boolean;
  x: number;
  y: number;
  items: ContextMenuItem[];
}>({ open: false, x: 0, y: 0, items: [] });

export const contextMenuState = state;

export function showContextMenu(e: MouseEvent, items: ContextMenuItem[]) {
  e.preventDefault();
  e.stopPropagation();
  setState({
    open: true,
    x: e.clientX,
    y: e.clientY,
    items: normalizeMenu(items),
  });
}

export function closeContextMenu() {
  setState((s) => ({ ...s, open: false }));
}
