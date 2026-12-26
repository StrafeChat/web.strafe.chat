/**
 * Overlay scrollbars: the native bars are hidden (they always take width out of the element,
 * which pushes its content off centre), and a thin thumb is drawn on top of the scroller
 * instead, inside the scroller's own stacking context. A thumb shows while the pointer is over it
 * or it is being scrolled by its user, fades shortly after, and can be dragged.
 *
 * Only on devices with a fine, hovering pointer: touch devices already have overlay bars.
 * An element opts out with `.scrollbar-none` (no bar at all) or `data-no-overlay-scrollbar`.
 * `data-overlay-scrollbar="slim"` draws a thinner thumb hugging the edge, for narrow
 * scrollers like the space rail where the usual one would crowd the content.
 */

import { zLayer } from '../theme/appChrome';

const THUMB = 6;
const THUMB_ACTIVE = 9;
const INSET = 2;
const SLIM = { thumb: 3, active: 5, inset: 1 };
const MIN_THUMB = 24;
const HIDE_AFTER_MS = 900;
/** Frames in which nothing moved before the thumbs are looked at only every REST_MS. */
const STILL_FRAMES = 30;
const REST_MS = 200;

type Axis = 'v' | 'h';

interface Bar {
  el: Element;
  axis: Axis;
  thumb: HTMLDivElement;
  layer: HTMLElement;
  hideTimer?: number;
  visible: boolean;
  dragging: boolean;
  hot: boolean;
}

const layers = new Map<HTMLElement, HTMLElement>();
const bars = new Map<string, Bar>();
const ids = new WeakMap<Element, number>();
let nextId = 1;
let hovered: { v: Element | null; h: Element | null } = { v: null, h: null };
let loop = 0;
let still = 0;
let rest: number | undefined;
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
  if (node?.classList.contains('overlay-scrollbar-thumb')) {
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

/** Keep a thumb inside the same paint hierarchy as its content, below unrelated overlays. */
function stackingHost(el: Element): HTMLElement {
  for (let node: Element | null = el; node && node !== document.body && node !== document.documentElement; node = node.parentElement) {
    if (!(node instanceof HTMLElement)) continue;
    const s = getComputedStyle(node);
    const parentDisplay = node.parentElement ? getComputedStyle(node.parentElement).display : '';
    if (
      (s.zIndex !== 'auto' && (s.position !== 'static' || /flex|grid/.test(parentDisplay))) ||
      s.position === 'fixed' || s.position === 'sticky' ||
      s.transform !== 'none' || s.perspective !== 'none' || s.filter !== 'none' ||
      (s.backdropFilter && s.backdropFilter !== 'none') || Number(s.opacity) < 1 ||
      s.isolation === 'isolate' || s.mixBlendMode !== 'normal' ||
      /layout|paint|strict|content/.test(s.contain) || /transform|opacity|filter/.test(s.willChange)
    ) return node;
  }
  return document.body;
}

function ensureLayer(host: HTMLElement): HTMLElement {
  const existing = layers.get(host);
  if (existing?.isConnected) return existing;
  const layer = document.createElement('strafe-scrollbar-layer');
  layer.setAttribute('aria-hidden', 'true');
  layer.dataset.overlayScrollbarLayer = '';
  layer.className = host === document.body ? zLayer.scrollbar : 'z-[1]';
  // No paint containment: a transformed scrolling host can move this coordinate frame.
  layer.style.cssText = 'display:block;position:fixed;inset:0;pointer-events:none;';
  host.appendChild(layer);
  layers.set(host, layer);
  return layer;
}

function pruneLayer(layer: HTMLElement) {
  if (layer.childElementCount) return;
  for (const [host, candidate] of layers) if (candidate === layer) layers.delete(host);
  layer.remove();
}

function barFor(el: Element, axis: Axis): Bar {
  const k = key(el, axis);
  let bar = bars.get(k);
  if (bar) return bar;
  const thumb = document.createElement('div');
  thumb.className = 'overlay-scrollbar-thumb';
  thumb.dataset.axis = axis;
  const layer = ensureLayer(stackingHost(el));
  layer.appendChild(thumb);
  bar = { el, axis, thumb, layer, visible: false, dragging: false, hot: false };
  bars.set(k, bar);
  bindDrag(bar);
  return bar;
}

function remove(bar: Bar) {
  window.clearTimeout(bar.hideTimer);
  bar.thumb.remove();
  pruneLayer(bar.layer);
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
  const host = stackingHost(el);
  if (!bar.dragging && bar.layer.parentElement !== host) {
    const previous = bar.layer;
    bar.layer = ensureLayer(host);
    bar.layer.appendChild(bar.thumb);
    pruneLayer(previous);
  }
  const frame = bar.layer.getBoundingClientRect();
  const frameX = frame.width / bar.layer.clientWidth || 1;
  const frameY = frame.height / bar.layer.clientHeight || 1;
  const scaleX = root ? 1 : g.rect.width / ((el as HTMLElement).offsetWidth || g.rect.width) || 1;
  const scaleY = root ? 1 : g.rect.height / ((el as HTMLElement).offsetHeight || g.rect.height) || 1;
  const slim = !root && (el as HTMLElement).dataset?.overlayScrollbar === 'slim';
  const size = bar.hot || bar.dragging ? (slim ? SLIM.active : THUMB_ACTIVE) : slim ? SLIM.thumb : THUMB;
  const edge = slim ? SLIM.inset : INSET;
  const s = bar.thumb.style;
  let top: number, left: number, width: number, height: number;
  if (bar.axis === 'v') {
    top = g.rect.top + ((root ? 0 : el.clientTop) + INSET + g.offset) * scaleY;
    const rtl = getComputedStyle(el).direction === 'rtl';
    left = g.rect.left + ((root ? 0 : el.clientLeft) + (rtl ? edge : (root ? window.innerWidth : el.clientWidth) - edge - size)) * scaleX;
    width = size * scaleX;
    height = g.thumb * scaleY;
  } else {
    left = g.rect.left + ((root ? 0 : el.clientLeft) + INSET + g.offset) * scaleX;
    top = g.rect.top + ((root ? 0 : el.clientTop) + (root ? window.innerHeight : el.clientHeight) - edge - size) * scaleY;
    width = g.thumb * scaleX;
    height = size * scaleY;
  }
  s.transform = `translate(${(left - frame.left) / frameX}px, ${(top - frame.top) / frameY}px)`;
  s.width = `${width / frameX}px`;
  s.height = `${height / frameY}px`;
  clipToViewport(bar, { left, top, right: left + width, bottom: top + height }, frameX, frameY);
}

/** A fixed thumb must also respect clipping between its scroller and its stacking host. */
function clipToViewport(bar: Bar, r: { left: number; top: number; right: number; bottom: number }, scaleX: number, scaleY: number) {
  const clip = { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight };
  for (let node = bar.el.parentElement; node && node !== document.body; node = node.parentElement) {
    const style = getComputedStyle(node);
    const bounds = node.getBoundingClientRect();
    const sx = bounds.width / (node.offsetWidth || bounds.width) || 1;
    const sy = bounds.height / (node.offsetHeight || bounds.height) || 1;
    if (style.overflowX !== 'visible') {
      clip.left = Math.max(clip.left, bounds.left + node.clientLeft * sx);
      clip.right = Math.min(clip.right, bounds.left + (node.clientLeft + node.clientWidth) * sx);
    }
    if (style.overflowY !== 'visible') {
      clip.top = Math.max(clip.top, bounds.top + node.clientTop * sy);
      clip.bottom = Math.min(clip.bottom, bounds.top + (node.clientTop + node.clientHeight) * sy);
    }
  }
  bar.thumb.style.clipPath = `inset(${Math.max(0, clip.top - r.top) / scaleY}px ${Math.max(0, r.right - clip.right) / scaleX}px ${Math.max(0, r.bottom - clip.bottom) / scaleY}px ${Math.max(0, clip.left - r.left) / scaleX}px)`;
}

function drawn(bar: Bar): string {
  const s = bar.thumb.style;
  return `${s.transform}${s.width}${s.height}${s.clipPath}`;
}

/**
 * While any thumb shows, follow its scroller (content grows, layouts move): every frame while
 * something moves, a few times a second once nothing has for a while. A pointer resting on a list
 * keeps its thumb showing for as long as it rests, and measuring that every frame never let the
 * page go idle.
 */
function startLoop() {
  still = 0;
  window.clearTimeout(rest);
  rest = undefined;
  if (loop) return;
  const tick = () => {
    loop = 0;
    rest = undefined;
    let any = false;
    let moved = false;
    for (const bar of [...bars.values()]) {
      if (!bar.visible) continue;
      any = true;
      const before = drawn(bar);
      place(bar);
      if (bar.dragging || drawn(bar) !== before) moved = true;
    }
    if (!any) return;
    still = moved ? 0 : still + 1;
    if (still < STILL_FRAMES) loop = requestAnimationFrame(tick);
    else rest = window.setTimeout(tick, REST_MS);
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
    const extent = bar.axis === 'v' ? (bar.el as HTMLElement).offsetHeight : (bar.el as HTMLElement).offsetWidth;
    const scale = bar.el === rootScroller() ? 1 : (bar.axis === 'v' ? g.rect.height : g.rect.width) / extent || 1;
    bar.dragging = true;
    thumb.classList.add('is-dragging');
    thumb.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => {
      const delta = ((bar.axis === 'v' ? ev.clientY : ev.clientX) - start) * ratio / scale;
      if (bar.axis === 'v') bar.el.scrollTop = from + delta;
      // Modern RTL scrollLeft is negative: moving the thumb left already gives that sign.
      else bar.el.scrollLeft = from + delta;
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
          startLoop();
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
