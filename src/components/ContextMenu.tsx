import type { Component } from 'solid-js';
import { For, Show, createEffect, createSignal, onCleanup } from 'solid-js';
import { Portal } from 'solid-js/web';
import { contextMenuState, closeContextMenu, menuGroup } from '../stores/contextMenu';
import type { ContextMenuItem } from '../stores/contextMenu';
import {
  appMenuIcon,
  appMenuItemDanger,
  appMenuItemDefault,
  appMenuItemDisabled,
  appMenuLabel,
  appMenuPanel,
  appMenuSeparator,
  zLayer,
} from '../theme/appChrome';

const EDGE = 8;
const SUBMENU_GAP = 4;
const DROPDOWN_GAP = 6;

interface OpenSubmenu {
  label: string;
  items: ContextMenuItem[];
  anchor: DOMRect;
}

/**
 * The one context menu for the whole app, driven by the contextMenu store.
 *
 * Portaled to document.body on purpose: AppShell is a `relative z-10` stacking context, so
 * a menu rendered inside it can never paint above a modal that portals itself to the body
 * at a higher tier - which is why right-clicking a row in space settings put the menu
 * *behind* the settings modal.
 */
export const ContextMenu: Component = () => {
  const state = contextMenuState;
  /** Null until the panel has been measured, so it never flashes at an unclamped spot. */
  const [pos, setPos] = createSignal<{ left: number; top: number } | null>(null);
  const [submenu, setSubmenu] = createSignal<OpenSubmenu | null>(null);
  const [submenuPos, setSubmenuPos] = createSignal<{ left: number; top: number } | null>(null);
  let menuEl: HTMLDivElement | undefined;
  let submenuEl: HTMLDivElement | undefined;
  let hideTimer: ReturnType<typeof setTimeout> | undefined;

  onCleanup(() => clearTimeout(hideTimer));

  function place() {
    const s = state();
    const el = menuEl;
    if (!s.open || !el) return;
    const anchor = s.anchor;
    el.style.minWidth = '';
    if (anchor) {
      // A dropdown: under its trigger, lined up with the chosen edge, above it when there is
      // no room below.
      const r = anchor.el.getBoundingClientRect();
      if (anchor.matchWidth) el.style.minWidth = `${r.width}px`;
      const { width, height } = el.getBoundingClientRect();
      let top = r.bottom + DROPDOWN_GAP;
      if (top + height > window.innerHeight - EDGE && r.top - DROPDOWN_GAP - height >= EDGE) {
        top = r.top - DROPDOWN_GAP - height;
      }
      const left = anchor.align === 'end' ? r.right - width : r.left;
      setPos({
        left: Math.max(EDGE, Math.min(left, window.innerWidth - width - EDGE)),
        top: Math.max(EDGE, Math.min(top, window.innerHeight - height - EDGE)),
      });
      return;
    }
    const { width, height } = el.getBoundingClientRect();
    setPos({
      left: Math.max(EDGE, Math.min(s.x, window.innerWidth - width - EDGE)),
      top: Math.max(EDGE, Math.min(s.y, window.innerHeight - height - EDGE)),
    });
  }

  function placeSubmenu() {
    const current = submenu();
    const el = submenuEl;
    if (!current || !el) return;
    const { width, height } = el.getBoundingClientRect();
    const panel = menuEl?.getBoundingClientRect();
    let left = (panel?.right ?? current.anchor.right) + SUBMENU_GAP;
    if (left + width > window.innerWidth - EDGE) {
      left = (panel?.left ?? current.anchor.left) - width - SUBMENU_GAP;
    }
    const top = current.anchor.top - 6;
    setSubmenuPos({
      left: Math.max(EDGE, Math.min(left, window.innerWidth - width - EDGE)),
      top: Math.max(EDGE, Math.min(top, window.innerHeight - height - EDGE)),
    });
  }

  function cancelHide() {
    clearTimeout(hideTimer);
  }

  function scheduleHide() {
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => setSubmenu(null), 150);
  }

  function openSubmenu(item: ContextMenuItem, el: HTMLElement) {
    if (!item.submenu?.length) {
      setSubmenu(null);
      return;
    }
    cancelHide();
    setSubmenu({ label: item.label, items: item.submenu, anchor: el.getBoundingClientRect() });
  }

  const activate = (item: ContextMenuItem, e: MouseEvent, el: HTMLElement) => {
    if (item.disabled) return;
    if (item.submenu?.length) {
      openSubmenu(item, el);
      return;
    }
    item.onClick(e);
    if (!item.keepOpen) closeContextMenu();
  };

  createEffect(() => {
    if (!state().open) {
      setPos(null);
      setSubmenu(null);
      return;
    }
    // Measure the real panel rather than guessing its size: a two-item menu was being
    // pushed far above the cursor by a hard-coded max height. Clearing first keeps a
    // re-open at a new spot from showing one frame at the old one.
    setPos(null);
    requestAnimationFrame(place);
    const handleClick = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (target && (menuEl?.contains(target) || submenuEl?.contains(target))) return;
      // The trigger of a dropdown toggles it itself.
      if (target && state().anchor?.el.contains(target)) return;
      closeContextMenu();
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      e.preventDefault();
      e.stopPropagation();
      closeContextMenu();
    };
    const handleReflow = () => closeContextMenu();
    document.addEventListener('click', handleClick, true);
    document.addEventListener('keydown', handleKey, true);
    window.addEventListener('resize', handleReflow);
    // onCleanup, not a returned function: createEffect passes a returned value to the next
    // run, it does not treat it as a teardown - so these listeners used to leak on close.
    onCleanup(() => {
      document.removeEventListener('click', handleClick, true);
      document.removeEventListener('keydown', handleKey, true);
      window.removeEventListener('resize', handleReflow);
    });
  });

  createEffect(() => {
    if (!submenu()) {
      setSubmenuPos(null);
      return;
    }
    setSubmenuPos(null);
    requestAnimationFrame(placeSubmenu);
  });

  const itemClass = (item: ContextMenuItem) =>
    item.disabled ? appMenuItemDisabled : item.danger ? appMenuItemDanger : appMenuItemDefault;

  /** The rows of a menu: dividers between its blocks, a heading over each named section. */
  const rows = (items: () => ContextMenuItem[], nested: boolean) => (
    <div class="flex flex-col gap-0.5">
      <For each={items()}>
        {(item, i) => {
          const prev = () => (i() > 0 ? items()[i() - 1] : undefined);
          const newBlock = () => !!prev() && menuGroup(prev()!) !== menuGroup(item);
          const newSection = () => !!item.section && prev()?.section !== item.section;
          const checkable = item.checked !== undefined;
          return (
            <>
              <Show when={newBlock() || (newSection() && !!prev())}>
                <div class={appMenuSeparator} role="separator" />
              </Show>
              <Show when={newSection()}>
                <p class={appMenuLabel} role="presentation">
                  {item.section}
                </p>
              </Show>
              <button
                type="button"
                role={checkable ? 'menuitemradio' : 'menuitem'}
                aria-checked={checkable ? !!item.checked : undefined}
                disabled={item.disabled}
                aria-haspopup={!nested && item.submenu?.length ? 'menu' : undefined}
                aria-expanded={!nested && item.submenu?.length ? submenu()?.items === item.submenu : undefined}
                class={itemClass(item)}
                onPointerEnter={nested ? undefined : (e) => openSubmenu(item, e.currentTarget)}
                onPointerLeave={() => {
                  if (!nested && item.submenu?.length) scheduleHide();
                }}
                onClick={(e) => activate(item, e, e.currentTarget)}
              >
                {item.icon && (
                  <i
                    class={`fa-solid ${item.icon} ${appMenuIcon}`}
                    style={item.color ? { color: item.color } : undefined}
                    aria-hidden="true"
                  />
                )}
                <span class="min-w-0 flex-1 truncate">{item.label}</span>
                <Show when={item.checked}>
                  <i class="fa-solid fa-check text-xs text-primary" aria-hidden="true" />
                </Show>
                <Show when={!nested && item.submenu?.length}>
                  <i class="fa-solid fa-chevron-right text-[10px] text-muted-foreground" aria-hidden="true" />
                </Show>
              </button>
            </>
          );
        }}
      </For>
    </div>
  );

  return (
    <Show when={state().open}>
      <Portal mount={document.body}>
        <div
          ref={(el) => {
            menuEl = el;
            if (state().open) queueMicrotask(place);
          }}
          id="context-menu-portal"
          role="menu"
          aria-label={state().label}
          class={`fixed ${zLayer.menu} min-w-[180px] max-h-[calc(100dvh-1rem)] overflow-y-auto ${appMenuPanel}`}
          style={{
            left: `${pos()?.left ?? state().x}px`,
            top: `${pos()?.top ?? state().y}px`,
            visibility: pos() ? 'visible' : 'hidden',
          }}
          onClick={(e) => e.stopPropagation()}
        >
          {rows(() => state().items, false)}
        </div>
        <Show when={submenu()}>
          {(current) => (
            <div
              ref={(el) => {
                submenuEl = el;
              }}
              id="context-submenu-portal"
              role="menu"
              aria-label={current().label}
              class={`fixed ${zLayer.menu} min-w-[180px] max-h-[calc(100dvh-1rem)] overflow-y-auto ${appMenuPanel}`}
              style={{
                left: `${submenuPos()?.left ?? current().anchor.right + SUBMENU_GAP}px`,
                top: `${submenuPos()?.top ?? current().anchor.top}px`,
                visibility: submenuPos() ? 'visible' : 'hidden',
              }}
              onPointerEnter={cancelHide}
              onPointerLeave={scheduleHide}
              onClick={(e) => e.stopPropagation()}
            >
              {rows(() => current().items, true)}
            </div>
          )}
        </Show>
      </Portal>
    </Show>
  );
};
