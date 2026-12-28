import { Icon } from './ui/Icon';
import type { Component } from 'solid-js';
import { For, Show, createEffect, createSignal, on, onCleanup } from 'solid-js';
import { Portal } from 'solid-js/web';
import { contextMenuState, closeContextMenu, menuGroup } from '../stores/contextMenu';
import { isMdViewport } from '../stores/mobileShellLayout';
import { t } from '../i18n';
import type { ContextMenuItem } from '../stores/contextMenu';
import {
  appMenuIcon,
  appMenuIndicator,
  appMenuItemDanger,
  appMenuItemDefault,
  appMenuItemDisabled,
  appMenuLabel,
  appMenuPanel,
  appMenuSeparator,
  appModalBackdrop,
  zLayer,
} from '../theme/appChrome';

const EDGE = 8;
const SUBMENU_GAP = 4;
const DROPDOWN_GAP = 6;

interface OpenSubmenu {
  label: string;
  items: ContextMenuItem[];
  trigger: HTMLElement;
}

/** How far a sheet must be dragged down before letting go closes it. */
const SHEET_DISMISS_PX = 80;

/**
 * The one context menu for the whole app, driven by the contextMenu store.
 *
 * On a phone it is a bottom sheet instead of a floating panel: a long press anywhere opens
 * the same items full-width at the bottom of the screen, within reach of a thumb, over a
 * dimmed page (the way native chat apps present message actions). A submenu replaces the
 * rows in place with a back row, since there is no room beside the sheet for it.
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

  const asSheet = () => !isMdViewport();
  /** Submenus the sheet has drilled into, innermost last. */
  const [sheetStack, setSheetStack] = createSignal<{ items: ContextMenuItem[]; parentIndex: number }[]>([]);
  const [sheetDrag, setSheetDrag] = createSignal(0);
  let dragStartY: number | null = null;
  let invoker: HTMLElement | null = null;
  let rootIndex = 0;

  const buttons = (panel?: HTMLElement) =>
    Array.from(panel?.querySelectorAll<HTMLButtonElement>('button[role^="menuitem"]:not(:disabled)') ?? []);
  function focusRow(panel: HTMLElement | undefined, index = 0) {
    if (!panel?.isConnected) return;
    const items = buttons(panel);
    (items[Math.min(index, items.length - 1)] ?? panel).focus();
  }
  function rememberRow(e: FocusEvent) {
    rootIndex = Math.max(0, buttons(menuEl).indexOf(e.target as HTMLButtonElement));
    if (submenu() && submenu()?.trigger !== e.target) setSubmenu(null);
  }
  function restoreFocus() {
    if (invoker?.isConnected) invoker.focus({ preventScroll: true });
  }
  function back() {
    if (asSheet() && sheetStack().length) {
      const index = sheetStack()[sheetStack().length - 1].parentIndex;
      setSheetStack((stack) => stack.slice(0, -1));
      focusRow(menuEl, index);
    } else {
      const trigger = submenu()?.trigger;
      setSubmenu(null);
      trigger?.focus();
    }
  }

  const onGrabStart = (e: PointerEvent) => {
    dragStartY = e.clientY;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };
  const onGrabMove = (e: PointerEvent) => {
    if (dragStartY === null) return;
    setSheetDrag(Math.max(0, e.clientY - dragStartY));
  };
  const onGrabEnd = () => {
    if (dragStartY === null) return;
    dragStartY = null;
    if (sheetDrag() > SHEET_DISMISS_PX) closeContextMenu();
    setSheetDrag(0);
  };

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
    const anchor = current.trigger.getBoundingClientRect();
    let left = (panel?.right ?? anchor.right) + SUBMENU_GAP;
    if (left + width > window.innerWidth - EDGE) {
      left = (panel?.left ?? anchor.left) - width - SUBMENU_GAP;
    }
    const top = anchor.top - 6;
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
    hideTimer = setTimeout(() => {
      if (!submenuEl?.contains(document.activeElement)) setSubmenu(null);
    }, 150);
  }

  function openSubmenu(item: ContextMenuItem, el: HTMLElement) {
    // A sheet drills into a submenu on tap (activate); hovering must not float one beside it.
    if (asSheet()) return;
    if (item.disabled || !item.submenu?.length) {
      setSubmenu(null);
      return;
    }
    cancelHide();
    setSubmenu({ label: item.label, items: item.submenu, trigger: el });
  }

  const activate = (item: ContextMenuItem, e: MouseEvent, el: HTMLElement) => {
    if (item.disabled) return;
    if (item.submenu?.length && asSheet()) {
      const parentIndex = buttons(menuEl).indexOf(el as HTMLButtonElement);
      setSheetStack((stack) => [...stack, { items: item.submenu!, parentIndex }]);
      // Back is the first row: enter the choices, but keep Back reachable with Home.
      focusRow(menuEl, 1);
      return;
    }
    if (item.submenu?.length) {
      openSubmenu(item, el);
      if (e.detail === 0) {
        placeSubmenu();
        focusRow(submenuEl);
      }
      return;
    }
    // An action can open a dialog. Restore before it runs, not after it has set focus.
    if (!item.keepOpen) restoreFocus();
    item.onClick(e);
    if (!item.keepOpen) closeContextMenu();
  };

  createEffect(on(state, (s, previous) => {
    if (!s.open) {
      // A resize or external dismissal may remove the focused row. Never steal focus
      // from an outside control the person clicked, or from a newly opened dialog.
      if (previous?.open && document.activeElement === document.body) restoreFocus();
      invoker = null;
      setPos(null);
      setSubmenu(null);
      setSheetStack([]);
      setSheetDrag(0);
      return;
    }
    // Measure the real panel rather than guessing its size: a two-item menu was being
    // pushed far above the cursor by a hard-coded max height. Clearing first keeps a
    // re-open at a new spot from showing one frame at the old one.
    if (!previous?.open || !s.anchor || previous.anchor !== s.anchor) {
      const active = document.activeElement;
      invoker = s.anchor?.el ?? (active instanceof HTMLElement && !menuEl?.contains(active) && !submenuEl?.contains(active)
        ? active : invoker);
      rootIndex = 0;
      cancelHide();
      setSubmenu(null);
      setSheetStack([]);
    }
    setPos(null);
    const frame = requestAnimationFrame(() => {
      place();
      if (!menuEl?.contains(document.activeElement) && !submenuEl?.contains(document.activeElement)) {
        focusRow(menuEl, rootIndex);
      }
    });
    const handleClick = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (target && (menuEl?.contains(target) || submenuEl?.contains(target))) return;
      // The trigger of a dropdown toggles it itself.
      if (target && state().anchor?.el.contains(target)) return;
      closeContextMenu();
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || e.ctrlKey || e.altKey || e.metaKey) return;
      const active = document.activeElement;
      const inSub = !!submenu() && !!submenuEl?.contains(active);
      const panel = inSub ? submenuEl : menuEl;
      const inPanel = !!panel?.contains(active);
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (inSub || sheetStack().length) back();
        else {
          restoreFocus();
          closeContextMenu();
        }
        return;
      }
      if (!inPanel) return;
      if (e.key === 'Tab') {
        // Let native Tab / Shift+Tab continue from the opener, not the end of the portal.
        restoreFocus();
        closeContextMenu();
        return;
      }
      const items = buttons(panel);
      const i = items.indexOf(active as HTMLButtonElement);
      // A sheet header can embed its own controls. Only menu rows own the arrow keys.
      if (i < 0 && active !== panel) return;
      switch (e.key) {
        case 'Home': focusRow(panel); break;
        case 'End': focusRow(panel, items.length - 1); break;
        case 'ArrowDown': focusRow(panel, i + 1 >= items.length ? 0 : i + 1); break;
        case 'ArrowUp': focusRow(panel, i <= 0 ? items.length - 1 : i - 1); break;
        case 'ArrowRight':
          if (!inSub && items[i]?.getAttribute('aria-haspopup') === 'menu') items[i].click();
          break;
        case 'ArrowLeft':
          if (inSub || sheetStack().length) back();
          break;
        // A native button handles Enter and Space (including keepOpen and checkable rows).
        default: return;
      }
      e.preventDefault();
      e.stopPropagation();
    };
    // A floating menu is pinned to a point that a resize moves; a sheet is not, and on a
    // phone the keyboard or the browser's toolbar resizes the window all the time.
    const handleReflow = () => {
      if (!asSheet()) closeContextMenu();
    };
    document.addEventListener('click', handleClick, true);
    document.addEventListener('keydown', handleKey, true);
    window.addEventListener('resize', handleReflow);
    // onCleanup, not a returned function: createEffect passes a returned value to the next
    // run, it does not treat it as a teardown - so these listeners used to leak on close.
    onCleanup(() => {
      cancelAnimationFrame(frame);
      document.removeEventListener('click', handleClick, true);
      document.removeEventListener('keydown', handleKey, true);
      window.removeEventListener('resize', handleReflow);
    });
  }));

  createEffect(() => {
    if (!submenu()) {
      setSubmenuPos(null);
      return;
    }
    setSubmenuPos(null);
    const frame = requestAnimationFrame(placeSubmenu);
    onCleanup(() => cancelAnimationFrame(frame));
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
                tabIndex={-1}
                aria-haspopup={!nested && item.submenu?.length ? 'menu' : undefined}
                aria-expanded={!nested && item.submenu?.length ? submenu()?.items === item.submenu : undefined}
                class={`${itemClass(item)} focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring`}
                onPointerEnter={nested ? undefined : (e) => openSubmenu(item, e.currentTarget)}
                onPointerLeave={() => {
                  if (!nested && item.submenu?.length) scheduleHide();
                }}
                onClick={(e) => activate(item, e, e.currentTarget)}
              >
                {item.icon && (
                  <Icon
                    class={`fa-solid ${item.icon} ${appMenuIcon}`}
                    style={item.color ? { color: item.color } : undefined}
                    aria-hidden="true"
                  />
                )}
                <span class="min-w-0 flex-1 truncate">{item.label}</span>
                <Show when={item.checked}>
                  <Icon class={`fa-solid fa-check ${appMenuIndicator} text-primary`} aria-hidden="true" />
                </Show>
                <Show when={!nested && item.submenu?.length}>
                  <Icon class={`fa-solid fa-chevron-right ${appMenuIndicator} text-muted-foreground`} aria-hidden="true" />
                </Show>
              </button>
            </>
          );
        }}
      </For>
    </div>
  );

  const sheetItems = () => {
    const stack = sheetStack();
    return stack.length ? stack[stack.length - 1].items : state().items;
  };

  const sheet = () => (
    <Portal mount={document.body}>
      <div class={`fixed inset-0 ${zLayer.menu} dialog-overlay-in ${appModalBackdrop}`} aria-hidden="true" />
      <div
        ref={(el) => {
          menuEl = el;
        }}
        id="context-menu-portal"
        tabIndex={-1}
        onFocusIn={rememberRow}
        role="menu"
        aria-label={state().sheet?.title ?? state().label}
        class={`dialog-panel-in dialog-sheet fixed inset-x-0 bottom-0 ${zLayer.menu} flex max-h-[85dvh] flex-col overflow-hidden rounded-t-3xl border-x border-t border-border bg-popover shadow-2xl shadow-black/50`}
        style={{
          transform: sheetDrag() ? `translateY(${sheetDrag()}px)` : undefined,
          transition: sheetDrag() ? 'none' : 'transform 0.2s ease-out',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          class="flex shrink-0 touch-none flex-col items-center pb-1 pt-2.5"
          onPointerDown={onGrabStart}
          onPointerMove={onGrabMove}
          onPointerUp={onGrabEnd}
          onPointerCancel={() => {
            dragStartY = null;
            setSheetDrag(0);
          }}
        >
          <span class="h-1 w-10 rounded-full bg-muted-foreground/40" aria-hidden="true" />
          <Show when={state().sheet?.title}>
            {(title) => <p class="mt-2.5 max-w-full truncate px-5 text-sm font-semibold text-muted-foreground">{title()}</p>}
          </Show>
        </div>
        <Show when={!sheetStack().length && state().sheet?.header}>
          {(header) => <div class="shrink-0 px-3 pb-1.5 pt-1">{header()()}</div>}
        </Show>
        <div class="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-1 [&_[role^=menuitem]]:min-h-12 [&_[role^=menuitem]]:gap-3.5 [&_[role^=menuitem]]:rounded-xl [&_[role^=menuitem]]:text-[15px]">
          <Show when={sheetStack().length}>
            <button
              type="button"
              role="menuitem"
              class={appMenuItemDefault}
              tabIndex={-1}
              onClick={back}
            >
              <Icon class={`fa-solid fa-arrow-left ${appMenuIcon}`} aria-hidden="true" />
              <span class="min-w-0 flex-1 truncate">{t('common.back')}</span>
            </button>
            <div class={appMenuSeparator} role="separator" />
          </Show>
          {rows(sheetItems, false)}
        </div>
      </div>
    </Portal>
  );

  return (
    <Show when={state().open}>
      <Show when={!asSheet()} fallback={sheet()}>
      <Portal mount={document.body}>
        <div
          ref={(el) => {
            menuEl = el;
            if (state().open) queueMicrotask(place);
          }}
          id="context-menu-portal"
          tabIndex={-1}
          onFocusIn={rememberRow}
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
              tabIndex={-1}
              role="menu"
              aria-label={current().label}
              class={`fixed ${zLayer.menu} min-w-[180px] max-h-[calc(100dvh-1rem)] overflow-y-auto ${appMenuPanel}`}
              style={{
                left: `${submenuPos()?.left ?? 0}px`,
                top: `${submenuPos()?.top ?? 0}px`,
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
    </Show>
  );
};
