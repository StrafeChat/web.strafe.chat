import { Icon } from './ui/Icon';
import type { Component } from 'solid-js';
import { For, Show, createEffect, createMemo, createSignal, on, onCleanup } from 'solid-js';
import { Portal } from 'solid-js/web';
import { contextMenuState, closeContextMenu, menuGroup, normalizeMenu } from '../stores/contextMenu';
import { isMdViewport } from '../stores/mobileShellLayout';
import { isRtl, t } from '../i18n';
import type { ContextMenuItem } from '../stores/contextMenu';
import {
  appMenuIcon, appMenuIndicator, appMenuItemDanger, appMenuItemDefault, appMenuItemDisabled,
  appMenuLabel, appMenuPanel, appMenuRange, appMenuSeparator, appModalBackdrop, zLayer,
} from '../theme/appChrome';

const EDGE = 8;
const GAP = 4;
const DROPDOWN_GAP = 6;
const SHEET_DISMISS_PX = 80;
const focusClass = 'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring';
const rowClass = (item: ContextMenuItem) =>
  `${item.disabled ? appMenuItemDisabled : item.danger ? appMenuItemDanger : appMenuItemDefault} ${focusClass}`;

type Point = { left: number; top: number };
interface Frame {
  item: ContextMenuItem;
  trigger: HTMLElement;
  parentIndex: number;
}
const clamp = (n: number, size: number, visible: number) => Math.max(EDGE, Math.min(n, visible - size - EDGE));

/**
 * All context menus and action dropdowns share one session. Desktop submenus are a stack of
 * positioned panels; touch/narrow screens traverse exactly the same stack in a bottom sheet.
 * Range controls, choices and actions all use the same keyboard focus and grouping.
 */
export const ContextMenu: Component = () => {
  const state = contextMenuState;
  const openSession = createMemo(() => state().open ? state().session : 0);
  const asSheet = () => !isMdViewport();
  const [stack, setStack] = createSignal<Frame[]>([]);
  const [drag, setDrag] = createSignal(0);
  let dragStart: number | null = null;
  let invoker: HTMLElement | undefined;
  let hideTimer: ReturnType<typeof setTimeout> | undefined;
  let layoutFrame = 0;
  let focusFrame = 0;
  let lastDepth = 0;
  let lastIndex = 0;
  const panels = new Map<number, HTMLDivElement>();
  const positions = new Map<number, (p: Point) => void>();

  const controls = (panel?: HTMLElement) =>
    Array.from(panel?.querySelectorAll<HTMLElement>('[data-menu-control]:not(:disabled)') ?? []);
  const panelFor = (depth: number) => panels.get(asSheet() ? 0 : depth);
  function focusRow(depth: number, index = 0) {
    const panel = panelFor(depth);
    if (!panel?.isConnected) return;
    const items = controls(panel);
    (items[Math.max(0, Math.min(index, items.length - 1))] ?? panel).focus();
  }
  function restoreFocus() {
    if (invoker?.isConnected) invoker.focus({ preventScroll: true });
  }
  function place() {
    if (!state().open || asSheet()) return;
    const s = state();
    for (let depth = 0; depth <= stack().length; depth++) {
      const el = panels.get(depth);
      if (!el?.isConnected) continue;
      const limit = Math.max(0, window.innerWidth - 2 * EDGE);
      const anchorRect = s.anchor?.el.getBoundingClientRect();
      el.style.minWidth = `${Math.min(limit, Math.max(s.minWidth ?? 180, depth === 0 && s.anchor?.matchWidth ? anchorRect?.width ?? 0 : 0))}px`;
      const { width, height } = el.getBoundingClientRect();
      const rtl = isRtl();
      let left = s.x, top = s.y;
      if (depth > 0) {
        const frame = stack()[depth - 1];
        const parent = panels.get(depth - 1);
        if (!frame.trigger.isConnected || !parent) continue;
        const r = parent.getBoundingClientRect();
        // Once a cascade flips at an edge, carry that side to the next level. Otherwise a
        // third panel could cover the root even when there is plenty of room on the same side.
        const grandparent = panels.get(depth - 2)?.getBoundingClientRect();
        const openLeft = grandparent ? r.left < grandparent.left : rtl;
        const preferred = openLeft ? r.left - width - GAP : r.right + GAP;
        const opposite = openLeft ? r.right + GAP : r.left - width - GAP;
        left = preferred < EDGE || preferred + width > window.innerWidth - EDGE ? opposite : preferred;
        top = frame.trigger.getBoundingClientRect().top - 6;
      } else if (s.anchor && anchorRect) {
        const start = rtl ? anchorRect.right - width : anchorRect.left;
        const end = rtl ? anchorRect.left : anchorRect.right - width;
        left = s.anchor.align === 'end' ? end : start;
        top = anchorRect.bottom + DROPDOWN_GAP;
        if (top + height > window.innerHeight - EDGE && anchorRect.top - DROPDOWN_GAP - height >= EDGE)
          top = anchorRect.top - DROPDOWN_GAP - height;
      }
      positions.get(depth)?.({ left: clamp(left, width, window.innerWidth), top: clamp(top, height, window.innerHeight) });
    }
  }
  function scheduleLayout() {
    cancelAnimationFrame(layoutFrame);
    layoutFrame = requestAnimationFrame(place);
  }
  function scheduleFocus(depth: number, index = 0) {
    cancelAnimationFrame(focusFrame);
    const session = state().session;
    focusFrame = requestAnimationFrame(() => {
      if (!state().open || state().session !== session) return;
      place();
      focusRow(depth, index);
    });
  }
  function cancelHide() { clearTimeout(hideTimer); }
  function trim(depth: number) {
    setStack(frames => frames.length > depth ? frames.slice(0, depth) : frames);
  }
  function scheduleHide(depth: number) {
    cancelHide();
    hideTimer = setTimeout(() => {
      const active = document.activeElement;
      if ([...panels.entries()].some(([i, panel]) => i > depth && panel.contains(active))) return;
      trim(depth);
    }, 180);
  }

  function showSubmenu(item: ContextMenuItem, el: HTMLElement, depth: number, enter: boolean) {
    cancelHide();
    if (item.disabled || !item.submenu?.length) {
      trim(depth);
      return;
    }
    const current = stack()[depth];
    if (current?.item !== item || current.trigger !== el) {
      const parentIndex = controls(panelFor(depth)).indexOf(el);
      setStack(frames => [...frames.slice(0, depth), { item, trigger: el, parentIndex }]);
    }
    if (enter) scheduleFocus(depth + 1, asSheet() ? 1 : 0);
  }

  function back(depth: number) {
    const parent = stack()[depth - 1];
    if (!parent) return;
    cancelHide();
    trim(depth - 1);
    // In a sheet the parent row has been remounted. On desktop keep its exact focus.
    if (!asSheet() && parent.trigger.isConnected) parent.trigger.focus();
    else scheduleFocus(depth - 1, parent.parentIndex);
  }

  function activate(item: ContextMenuItem, e: MouseEvent, depth: number) {
    if (item.disabled) return;
    if (item.submenu?.length) {
      showSubmenu(item, e.currentTarget as HTMLElement, depth, true);
      return;
    }
    const session = state().session;
    const row = e.currentTarget as HTMLElement;
    const index = controls(panelFor(depth)).indexOf(row);
    if (!item.keepOpen) restoreFocus();
    else {
      lastDepth = depth;
      lastIndex = index;
    }
    item.onClick(e);
    if (!item.keepOpen) closeContextMenu(session);
    else if (state().open && state().session === session && !row.isConnected) {
      // The action synchronously replaced the choices. Keep the clicked choice focused,
      // not a previously focused row from the sheet's just-dismissed submenu.
      scheduleFocus(depth, index);
    }
  }

  const registerPanel = (depth: number, el: HTMLDivElement, setPosition?: (p: Point) => void) => {
    panels.set(depth, el);
    if (setPosition) positions.set(depth, setPosition);
    const observer = new ResizeObserver(scheduleLayout);
    observer.observe(el);
    if (depth === 0 && state().anchor?.el) observer.observe(state().anchor!.el);
    scheduleLayout();
    onCleanup(() => {
      observer.disconnect();
      if (panels.get(depth) === el) {
        panels.delete(depth);
        positions.delete(depth);
      }
    });
  };

  function recoverFocus() {
    // Removing a focused DOM node can drop focus to body *after* effects run, without
    // dispatching focusout. Check the settled DOM, never steal focus from an outside control.
    const session = state().session;
    const depth = lastDepth;
    const index = lastIndex;
    requestAnimationFrame(() => {
      if (state().open && state().session === session && document.activeElement === document.body) {
        place();
        focusRow(Math.min(depth, stack().length), index);
      }
    });
  }

  function onFocus(e: FocusEvent, depth: number) {
    const rowIndex = controls(panelFor(depth)).indexOf(e.target as HTMLElement);
    if (rowIndex < 0) return;
    lastDepth = depth;
    lastIndex = rowIndex;
    if (!asSheet() && stack()[depth]?.trigger !== e.target) trim(depth);
  }

  // Reset a submenu if its parent disappears or is disabled while it is open, including
  // a room list or moderation permission changing through the gateway.
  createEffect(() => {
    const root = state();
    if (!root.open) return;
    const frames = stack();
    let items = root.items;
    for (let depth = 0; depth < frames.length; depth++) {
      const frame = frames[depth];
      if (!items.includes(frame.item) || frame.item.visible === false || frame.item.disabled || !frame.item.submenu?.length) {
        trim(depth);
        scheduleFocus(depth, frame.parentIndex);
        break;
      }
      items = frame.item.submenu;
    }
  });

  createEffect(() => {
    const s = state();
    if (s.open && s.valid && !s.valid()) closeContextMenu(s.session);
  });

  createEffect(on(openSession, (session, previous) => {
    cancelHide();
    cancelAnimationFrame(focusFrame);
    cancelAnimationFrame(layoutFrame);
    setStack([]);
    setDrag(0);
    dragStart = null;
    if (!session) {
      if (previous && document.activeElement === document.body) restoreFocus();
      invoker = undefined;
      return;
    }
    invoker = state().opener ?? invoker;
    lastDepth = 0;
    lastIndex = 0;
    scheduleFocus(0);
    const inside = (target: Node | null) => !!target && [...panels.values()].some(p => p.contains(target));
    function outside(e: MouseEvent) {
      const target = e.target as Node | null;
      if (!inside(target) && !state().anchor?.el.contains(target)) closeContextMenu(session);
    }
    function key(e: KeyboardEvent) {
      if (e.defaultPrevented || e.isComposing || e.ctrlKey || e.altKey || e.metaKey) return;
      const active = document.activeElement;
      const depth = asSheet() ? stack().length : [...panels].find(([_, p]) => p.contains(active))?.[0] ?? 0;
      const panel = panelFor(depth);
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (depth > 0) back(depth);
        else { restoreFocus(); closeContextMenu(session); }
        return;
      }
      if (!panel?.contains(active)) return;
      if (e.key === 'Tab') {
        restoreFocus();
        closeContextMenu(session);
        return;
      }
      const rows = controls(panel);
      const i = rows.indexOf(active as HTMLElement);
      if (i < 0 && active !== panel) return; // A sheet header can have its own controls.
      const range = active instanceof HTMLInputElement && active.type === 'range';
      if (range && ['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return; // native slider
      const forward = isRtl() ? 'ArrowLeft' : 'ArrowRight';
      const backward = isRtl() ? 'ArrowRight' : 'ArrowLeft';
      switch (e.key) {
        case 'Home': focusRow(depth); break;
        case 'End': focusRow(depth, rows.length - 1); break;
        case 'ArrowDown': focusRow(depth, i + 1 >= rows.length ? 0 : i + 1); break;
        case 'ArrowUp': focusRow(depth, i <= 0 ? rows.length - 1 : i - 1); break;
        case forward:
          if (rows[i]?.getAttribute('aria-haspopup') === 'menu') rows[i].click();
          break;
        case backward:
          if (depth) back(depth);
          break;
        default: return; // Native button handles Space and Enter.
      }
      e.preventDefault();
      e.stopPropagation();
    }
    const reflow = () => {
      if (state().anchor && !state().anchor!.el.isConnected) closeContextMenu(session);
      else scheduleLayout();
    };
    document.addEventListener('click', outside, true);
    document.addEventListener('keydown', key, true);
    window.addEventListener('resize', reflow);
    window.addEventListener('scroll', reflow, true);
    onCleanup(() => {
      document.removeEventListener('click', outside, true);
      document.removeEventListener('keydown', key, true);
      window.removeEventListener('resize', reflow);
      window.removeEventListener('scroll', reflow, true);
    });
  }));

  // Retain focus after a reactive menu row is replaced/removed, without moving it during a
  // live slider drag or inside a sheet's header. Changing viewport layout keeps the menu usable.
  createEffect(on(asSheet, () => {
    if (state().open) {
      trim(0);
      scheduleFocus(0);
    }
  }, { defer: true }));
  createEffect(on(() => state().items, () => {
    if (state().open) {
      scheduleLayout();
      recoverFocus();
    }
  }, { defer: true }));
  onCleanup(() => { cancelHide(); cancelAnimationFrame(layoutFrame); cancelAnimationFrame(focusFrame); });

  const Rows: Component<{ items: ContextMenuItem[]; depth: number }> = (props) => {
    const ordered = createMemo(() => normalizeMenu(props.items));
    createEffect(on(ordered, () => {
      scheduleLayout();
      if (props.depth === lastDepth) recoverFocus();
    }, { defer: true }));
    return (
      <div class="flex flex-col gap-0.5">
        <For each={ordered()}>
          {(item, i) => {
            const prev = () => i() > 0 ? ordered()[i() - 1] : undefined;
            const newBlock = () => !!prev() && (menuGroup(prev()!) !== menuGroup(item) || prev()?.group !== item.group);
            const newSection = () => !!item.section && prev()?.section !== item.section;
            const hover = (e: PointerEvent) => {
              if (asSheet() || e.pointerType === 'touch') return;
              showSubmenu(item, e.currentTarget as HTMLElement, props.depth, false);
            };
            const leave = () => {
              if (!asSheet() && item.submenu?.length) scheduleHide(props.depth);
            };
            return <>
              <Show when={newBlock() || (newSection() && !!prev())}><div class={appMenuSeparator} role="separator" /></Show>
              <Show when={newSection()}><p class={appMenuLabel} role="presentation">{item.section}</p></Show>
              <Show when={item.range} fallback={
                <button type="button" data-menu-control tabIndex={-1}
                  role={item.checked === undefined ? 'menuitem' : item.checkType === 'checkbox' ? 'menuitemcheckbox' : 'menuitemradio'}
                  aria-checked={item.checked}
                  disabled={item.disabled}
                  aria-haspopup={item.submenu?.length ? 'menu' : undefined}
                  aria-expanded={item.submenu?.length ? stack()[props.depth]?.item === item : undefined}
                  class={rowClass(item)}
                  onPointerEnter={hover} onPointerLeave={leave}
                  onClick={e => activate(item, e, props.depth)}>
                  <Show when={item.kind === 'copyId' || item.icon}>
                    <Icon class={`fa-solid ${item.kind === 'copyId' ? 'fa-id-card' : item.icon} ${appMenuIcon}`} style={item.color ? { color: item.color } : undefined} aria-hidden="true" />
                  </Show>
                  <span class="min-w-0 flex-1 truncate">{item.label}</span>
                  <Show when={item.checked}><Icon class={`fa-solid fa-check ${appMenuIndicator} text-primary`} aria-hidden="true" /></Show>
                  <Show when={item.submenu?.length}><Icon class={`fa-solid ${isRtl() ? 'fa-chevron-left' : 'fa-chevron-right'} ${appMenuIndicator} text-muted-foreground`} aria-hidden="true" /></Show>
                </button>
              }>
                {range => (
                  <div class="px-3 py-1.5" role="group" aria-label={item.label} onPointerEnter={hover}>
                    <label class="block">
                      <span class={`flex items-center justify-between gap-2 !px-0 !pt-0 ${appMenuLabel}`}>
                        <span class="min-w-0 truncate">{item.label}</span>
                        <span class="shrink-0 font-mono text-[11px] normal-case tracking-normal">{range().displayValue ?? range().value}</span>
                      </span>
                      <input data-menu-control type="range" tabIndex={-1} aria-label={item.label}
                        aria-valuetext={range().displayValue}
                        min={range().min} max={range().max} step={range().step ?? 1}
                        value={range().value} disabled={item.disabled}
                        class={appMenuRange}
                        onInput={e => range().onInput(Number(e.currentTarget.value))} />
                    </label>
                  </div>
                )}
              </Show>
            </>;
          }}
        </For>
      </div>
    );
  };

  const Floating: Component<{ depth: number; frame?: Frame }> = (props) => {
    const [position, setPosition] = createSignal<Point | undefined>();
    const items = () => props.frame?.item.submenu ?? state().items;
    return (
      <div ref={el => registerPanel(props.depth, el, setPosition)} role="menu" tabIndex={-1}
        id={props.depth === 0 ? 'context-menu-portal' : props.depth === 1 ? 'context-submenu-portal' : `context-submenu-portal-${props.depth}`}
        aria-label={props.frame?.item.label ?? state().title ?? state().label}
        class={`fixed ${zLayer.menu} min-w-[180px] max-w-[calc(100vw-1rem)] max-h-[calc(100dvh-1rem)] overflow-y-auto ${appMenuPanel}`}
        style={{ left: `${position()?.left ?? 0}px`, top: `${position()?.top ?? 0}px`, visibility: position() ? 'visible' : 'hidden' }}
        onFocusIn={e => onFocus(e, props.depth)} onFocusOut={recoverFocus}
        onPointerEnter={cancelHide} onPointerLeave={() => { if (props.depth) scheduleHide(props.depth - 1); }}
        onClick={e => e.stopPropagation()}>
        <Show when={!props.depth && state().title}><p class={appMenuLabel}>{state().title}</p></Show>
        <Rows items={items()} depth={props.depth} />
      </div>
    );
  };

  const Sheet: Component = () => {
    const depth = () => stack().length;
    const current = () => stack()[depth() - 1]?.item;
    const title = () => current()?.label ?? state().sheet?.title ?? state().title;
    return <>
      <div class={`fixed inset-0 ${zLayer.menu} dialog-overlay-in ${appModalBackdrop}`} aria-hidden="true" />
      <div ref={el => registerPanel(0, el)} id="context-menu-portal" role="menu" tabIndex={-1}
        aria-label={title() ?? state().label}
        class={`app-menu dialog-panel-in dialog-sheet fixed inset-x-0 bottom-0 ${zLayer.menu} flex max-h-[85dvh] flex-col overflow-hidden rounded-t-3xl border-x border-t border-border bg-popover shadow-2xl shadow-black/50`}
        style={{ transform: drag() ? `translateY(${drag()}px)` : undefined, transition: drag() ? 'none' : 'transform 0.2s ease-out' }}
        onFocusIn={e => onFocus(e, depth())} onFocusOut={recoverFocus} onClick={e => e.stopPropagation()}>
        <div class="flex shrink-0 touch-none flex-col items-center pb-1 pt-2.5"
          onPointerDown={e => { dragStart = e.clientY; e.currentTarget.setPointerCapture(e.pointerId); }}
          onPointerMove={e => { if (dragStart !== null) setDrag(Math.max(0, e.clientY - dragStart)); }}
          onPointerUp={() => { if (drag() > SHEET_DISMISS_PX) closeContextMenu(); dragStart = null; setDrag(0); }}
          onPointerCancel={() => { dragStart = null; setDrag(0); }}>
          <span class="h-1 w-10 rounded-full bg-muted-foreground/40" aria-hidden="true" />
          <Show when={title()}><p class="mt-2.5 max-w-full truncate px-5 text-sm font-semibold text-muted-foreground">{title()}</p></Show>
        </div>
        <Show when={!depth() && state().sheet?.header}>{header => <div class="shrink-0 px-3 pb-1.5 pt-1">{header()()}</div>}</Show>
        <div class="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-1 [&_[role^=menuitem]]:min-h-12 [&_[role^=menuitem]]:gap-3.5 [&_[role^=menuitem]]:rounded-xl [&_[role^=menuitem]]:text-[15px]">
          <Show when={depth()}>
            <button type="button" data-menu-control tabIndex={-1} role="menuitem" class={`${appMenuItemDefault} ${focusClass}`} onClick={() => back(depth())}>
              <Icon class={`fa-solid ${isRtl() ? 'fa-arrow-right' : 'fa-arrow-left'} ${appMenuIcon}`} aria-hidden="true" />
              <span class="min-w-0 flex-1 truncate">{t('common.back')}</span>
            </button>
            <div class={appMenuSeparator} role="separator" />
          </Show>
          <Rows items={current()?.submenu ?? state().items} depth={depth()} />
        </div>
      </div>
    </>;
  };

  return (
    <Show when={openSession()} keyed>
      {(_session) => <Portal mount={document.body}>
        <Show when={!asSheet()} fallback={<Sheet />}>
          <Floating depth={0} />
          <For each={stack()}>{(frame, index) => <Floating depth={index() + 1} frame={frame} />}</For>
        </Show>
      </Portal>}
    </Show>
  );
};
