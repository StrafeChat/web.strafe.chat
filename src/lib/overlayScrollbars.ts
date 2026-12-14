/**
 * Overlay scrollbars: the native bars are hidden (they always take width out of the element,
 * which pushes its content off centre), and a thin thumb is drawn on top of the scroller
 * instead, in a fixed layer of its own. A scroller's thumb shows while the pointer is over it
 * or it is being scrolled by its user, fades shortly after, and can be dragged.
 *
 * Only on devices with a fine, hovering pointer: touch devices already have overlay bars.
 * An element opts out with `.scrollbar-none` (no bar at all) or `data-no-overlay-scrollbar`.
 * `data-overlay-scrollbar="slim"` draws a thinner thumb hugging the edge, for narrow
 * scrollers like the space rail where the usual one would crowd the content.
 */

const THUMB = 6;
const THUMB_ACTIVE = 9;
const INSET = 2;
const SLIM = { thumb: 3, active: 5, inset: 1 };
const MIN_THUMB = 24;
const HIDE_AFTER_MS = 900;

type Axis = 'v' | 'h';

interface Bar {
  el: Element;
  axis: Axis;
  thumb: HTMLDivElement;
  hideTimer?: number;
  visible: boolean;
  dragging: boolean;
  hot: boolean;
}

let layer: HTMLDivElement | null = null;
const bars = new Map<string, Bar>();
const ids = new WeakMap<Element, number>();
let nextId = 1;
let hovered: { v: Element | null; h: Element | null } = { v: null, h: null };
let loop = 0;
let lastPointerTarget: EventTarget | null = null;

function key(el: Element, axis: Axis): string {
  let id = ids.get(el);
  if (!id) {
    id = nextId++;
    ids.set(el, id);
  }
  return `${id}:${axis}`;
}

function rootScroller(): Element {
  return document.scrollingElement ?? document.documentElement;
}

function scrolls(el: Element, axis: Axis): boolean {
  if (el.classList.contains('scrollbar-none') || el.hasAttribute('data-no-overlay-scrollbar')) return false;
  if (el === rootScroller()) {
    return axis === 'v' ? el.scrollHeight > window.innerHeight + 1 : el.scrollWidth > window.innerWidth + 1;
  }
  if (axis === 'v' ? el.scrollHeight <= el.clientHeight + 1 : el.scrollWidth <= el.clientWidth + 1) return false;
  const style = getComputedStyle(el);
  const overflow = axis === 'v' ? style.overflowY : style.overflowX;
  return overflow === 'auto' || overflow === 'scroll';
}

/** The innermost scroller of each axis containing `start` (a thumb counts as its scroller). */
function scrollersAt(start: EventTarget | null): { v: Element | null; h: Element | null } {
  const found: { v: Element | null; h: Element | null } = { v: null, h: null };
  let node = start instanceof Element ? start : start instanceof Node ? start.parentElement : null;
  if (node && layer?.contains(node)) {
    for (const bar of bars.values()) if (bar.thumb === node) found[bar.axis] = bar.el;
    return found;
  }
  while (node && (!found.v || !found.h)) {
    if (!found.v && scrolls(node, 'v')) found.v = node;
    if (!found.h && scrolls(node, 'h')) found.h = node;
    node = node.parentElement;
  }
  return found;
}

function ensureLayer(): HTMLDivElement {
  if (layer?.isConnected) return layer;
  layer = document.createElement('div');
  layer.setAttribute('aria-hidden', 'true');
  layer.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483000;overflow:hidden;contain:strict;';
  document.body.appendChild(layer);
  return layer;
}

function barFor(el: Element, axis: Axis): Bar {
  const k = key(el, axis);
  let bar = bars.get(k);
  if (bar) return bar;
  const thumb = document.createElement('div');
  thumb.className = 'overlay-scrollbar-thumb';
  thumb.dataset.axis = axis;
  ensureLayer().appendChild(thumb);
  bar = { el, axis, thumb, visible: false, dragging: false, hot: false };
  bars.set(k, bar);
  bindDrag(bar);
  return bar;
}

function remove(bar: Bar) {
  window.clearTimeout(bar.hideTimer);
  bar.thumb.remove();
  bars.delete(key(bar.el, bar.axis));
}

function isHovered(bar: Bar): boolean {
  return hovered[bar.axis] === bar.el;
}

function show(bar: Bar) {
  window.clearTimeout(bar.hideTimer);
  bar.hideTimer = undefined;
  if (!bar.visible) {
    bar.visible = true;
    bar.thumb.classList.add('is-visible');
  }
  place(bar);
  startLoop();
}

function scheduleHide(bar: Bar, delay = HIDE_AFTER_MS) {
  if (bar.dragging || isHovered(bar)) return;
  window.clearTimeout(bar.hideTimer);
  bar.hideTimer = window.setTimeout(() => {
    if (bar.dragging || isHovered(bar)) return;
    bar.visible = false;
    bar.thumb.classList.remove('is-visible');
    // Drop it once faded so the map only holds scrollers in use.
    window.setTimeout(() => {
      if (!bar.visible) remove(bar);
    }, 250);
  }, delay);
}

interface Geometry {
  track: number;
  thumb: number;
  max: number;
}

function geometry(bar: Bar): Geometry & { rect: DOMRect; viewport: number; offset: number } {
  const el = bar.el;
  const root = el === rootScroller();
  const rect = root ? new DOMRect(0, 0, window.innerWidth, window.innerHeight) : el.getBoundingClientRect();
  const viewport = bar.axis === 'v' ? (root ? window.innerHeight : el.clientHeight) : root ? window.innerWidth : el.clientWidth;
  const content = bar.axis === 'v' ? el.scrollHeight : el.scrollWidth;
  const max = Math.max(0, content - viewport);
  const track = Math.max(0, viewport - INSET * 2);
  const thumb = Math.min(track, Math.max(MIN_THUMB, (track * viewport) / Math.max(1, content)));
  // scrollLeft is negative in right-to-left scrollers (the modern spec).
  const pos = bar.axis === 'v' ? el.scrollTop : Math.abs(el.scrollLeft);
  const rtlFlip = bar.axis === 'h' && getComputedStyle(el).direction === 'rtl';
  let offset = max > 0 ? ((track - thumb) * pos) / max : 0;
  if (rtlFlip) offset = track - thumb - offset;
  return { rect, viewport, track, thumb, max, offset };
}

function place(bar: Bar) {
  const el = bar.el;
  if (!el.isConnected || !scrolls(el, bar.axis)) {
    remove(bar);
    return;
  }
  const g = geometry(bar);
  const root = el === rootScroller();
  const slim = !root && (el as HTMLElement).dataset?.overlayScrollbar === 'slim';
  const size = bar.hot || bar.dragging ? (slim ? SLIM.active : THUMB_ACTIVE) : slim ? SLIM.thumb : THUMB;
  const edge = slim ? SLIM.inset : INSET;
  const s = bar.thumb.style;
  if (bar.axis === 'v') {
    const top = g.rect.top + (root ? 0 : el.clientTop) + INSET + g.offset;
    const rtl = getComputedStyle(el).direction === 'rtl';
    const left = rtl
      ? g.rect.left + (root ? 0 : el.clientLeft) + edge
      : g.rect.left + (root ? 0 : el.clientLeft) + (root ? window.innerWidth : el.clientWidth) - edge - size;
    s.transform = `translate(${left}px, ${top}px)`;
    s.width = `${size}px`;
    s.height = `${g.thumb}px`;
  } else {
    const left = g.rect.left + (root ? 0 : el.clientLeft) + INSET + g.offset;
    const top = g.rect.top + (root ? 0 : el.clientTop) + (root ? window.innerHeight : el.clientHeight) - edge - size;
    s.transform = `translate(${left}px, ${top}px)`;
    s.height = `${size}px`;
    s.width = `${g.thumb}px`;
  }
  setOccluded(bar, occluded(bar));
}

/** The child of <body> that holds `node`: the app root, or a portal (menu, popover, dialog). */
function topLevel(node: Element): Element | null {
  let cur: Element | null = node;
  while (cur && cur.parentElement && cur.parentElement !== document.body) cur = cur.parentElement;
  return cur;
}

const OVERLAY = '[role="dialog"],[role="alertdialog"],[role="menu"],[role="listbox"],[role="tooltip"],[data-overlay]';

/**
 * Whether something drawn above the scroller covers where its thumb would be: a context menu,
 * popover or dialog. The thumb layer sits above everything, so without this the thumb of a
 * list under a menu would be painted on top of the menu.
 */
function occluded(bar: Bar): boolean {
  const el = bar.el;
  if (el === rootScroller()) return false;
  const r = bar.thumb.getBoundingClientRect();
  if (!r.width || !r.height) return false;
  const x = r.left + r.width / 2;
  const elTop = topLevel(el);
  for (const y of [r.top + 1, r.top + r.height / 2, r.bottom - 1]) {
    const hit = document.elementsFromPoint(x, y).find((n) => !layer?.contains(n));
    if (!hit || el.contains(hit)) continue;
    if (topLevel(hit) !== elTop) return true;
    const overlay = hit.closest(OVERLAY);
    if (overlay && !overlay.contains(el)) return true;
  }
  return false;
}

function setOccluded(bar: Bar, value: boolean) {
  bar.thumb.classList.toggle('is-occluded', value);
}

/** While any thumb shows, follow its scroller every frame (content grows, layouts move). */
function startLoop() {
  if (loop) return;
  const tick = () => {
    let any = false;
    for (const bar of [...bars.values()]) {
      if (!bar.visible) continue;
      any = true;
      place(bar);
    }
    loop = any ? requestAnimationFrame(tick) : 0;
  };
  loop = requestAnimationFrame(tick);
}

function setHovered(next: { v: Element | null; h: Element | null }) {
  const prev = hovered;
  hovered = next;
  for (const axis of ['v', 'h'] as const) {
    if (prev[axis] && prev[axis] !== next[axis]) {
      const bar = bars.get(key(prev[axis]!, axis));
      if (bar) scheduleHide(bar, 400);
    }
    if (next[axis]) show(barFor(next[axis]!, axis));
  }
}

function bindDrag(bar: Bar) {
  const thumb = bar.thumb;
  thumb.addEventListener('pointerenter', () => {
    bar.hot = true;
    place(bar);
  });
  thumb.addEventListener('pointerleave', () => {
    bar.hot = false;
    place(bar);
  });
  thumb.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const g = geometry(bar);
    const start = bar.axis === 'v' ? e.clientY : e.clientX;
    const from = bar.axis === 'v' ? bar.el.scrollTop : bar.el.scrollLeft;
    const ratio = g.track - g.thumb > 0 ? g.max / (g.track - g.thumb) : 0;
    const rtl = bar.axis === 'h' && getComputedStyle(bar.el).direction === 'rtl';
    bar.dragging = true;
    thumb.classList.add('is-dragging');
    thumb.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => {
      const delta = ((bar.axis === 'v' ? ev.clientY : ev.clientX) - start) * ratio;
      if (bar.axis === 'v') bar.el.scrollTop = from + delta;
      else bar.el.scrollLeft = from + (rtl ? -delta : delta);
    };
    const end = (ev: PointerEvent) => {
      bar.dragging = false;
      thumb.classList.remove('is-dragging');
      thumb.releasePointerCapture(ev.pointerId);
      thumb.removeEventListener('pointermove', move);
      thumb.removeEventListener('pointerup', end);
      thumb.removeEventListener('pointercancel', end);
      setHovered(scrollersAt(document.elementFromPoint(ev.clientX, ev.clientY)));
      scheduleHide(bar);
    };
    thumb.addEventListener('pointermove', move);
    thumb.addEventListener('pointerup', end);
    thumb.addEventListener('pointercancel', end);
  });
}

let installed = false;

export function installOverlayScrollbars() {
  if (installed || typeof window === 'undefined') return;
  if (!window.matchMedia?.('(hover: hover) and (pointer: fine)').matches) return;
  installed = true;
  document.documentElement.classList.add('overlay-scrollbars');

  let pending = false;
  document.addEventListener(
    'pointermove',
    (e) => {
      if (e.pointerType === 'touch') return;
      lastPointerTarget = e.target;
      if (pending) return;
      pending = true;
      requestAnimationFrame(() => {
        pending = false;
        if ([...bars.values()].some((b) => b.dragging)) return;
        setHovered(scrollersAt(lastPointerTarget));
      });
    },
    { capture: true, passive: true },
  );

  document.documentElement.addEventListener('pointerleave', () => {
    lastPointerTarget = null;
    setHovered({ v: null, h: null });
  });

  document.addEventListener(
    'scroll',
    (e) => {
      const el = e.target === document ? rootScroller() : (e.target as Element);
      if (!(el instanceof Element)) return;
      // Show for a scroll the person is doing: the scroller is under the pointer, or holds
      // focus (keyboard). A scroll the app makes behind a dialog must not draw over it.
      const under = lastPointerTarget instanceof Node && el.contains(lastPointerTarget);
      const focused = document.activeElement && el.contains(document.activeElement);
      for (const axis of ['v', 'h'] as const) {
        const existing = bars.get(key(el, axis));
        if (existing?.visible) {
          place(existing);
          if (!isHovered(existing)) scheduleHide(existing);
          continue;
        }
        if ((under || focused) && scrolls(el, axis)) {
          const bar = barFor(el, axis);
          show(bar);
          scheduleHide(bar);
        }
      }
    },
    { capture: true, passive: true },
  );
}
