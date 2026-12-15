import type { Component } from 'solid-js';
import { createRoot, createSignal, onCleanup } from 'solid-js';
import { t } from '../../i18n';

/**
 * The room list's width (the PM list and a space's rooms bar share it), dragged from the bar's
 * inner edge as on Discord. Kept per device, like the window it fits: the same account on a
 * phone and a wide monitor wants different widths.
 */
export const ROOMS_BAR_DEFAULT = 240;
export const ROOMS_BAR_MIN = 200;
export const ROOMS_BAR_MAX = 420;
const STORAGE_KEY = 'roomsBarWidth';
const KEY_STEP = 16;

function clamp(w: number): number {
  return Math.round(Math.min(ROOMS_BAR_MAX, Math.max(ROOMS_BAR_MIN, w)));
}

function load(): number {
  try {
    const v = Number(window.localStorage.getItem(STORAGE_KEY));
    return Number.isFinite(v) && v > 0 ? clamp(v) : ROOMS_BAR_DEFAULT;
  } catch {
    return ROOMS_BAR_DEFAULT;
  }
}

const [width, setWidthSignal] = createRoot(() => createSignal(typeof window === 'undefined' ? ROOMS_BAR_DEFAULT : load()));

function apply(w: number): void {
  if (typeof document !== 'undefined') document.documentElement.style.setProperty('--rooms-bar-width', `${w}px`);
}
apply(width());

function setWidth(w: number, persist: boolean): void {
  const next = clamp(w);
  setWidthSignal(next);
  apply(next);
  if (!persist) return;
  try {
    window.localStorage.setItem(STORAGE_KEY, String(next));
  } catch {
    /* ignore */
  }
}

export const roomsBarWidth = width;

/** The grip on the room list's inner edge. Render inside the bar (which must be `relative`). */
export const RoomsBarResizeHandle: Component = () => {
  const [dragging, setDragging] = createSignal(false);
  let stop: (() => void) | undefined;
  onCleanup(() => stop?.());

  const rtl = () => document.documentElement.dir === 'rtl' || getComputedStyle(document.documentElement).direction === 'rtl';

  function onPointerDown(e: PointerEvent) {
    if (e.button !== 0) return;
    e.preventDefault();
    const el = e.currentTarget as HTMLElement;
    const startX = e.clientX;
    const startW = width();
    const sign = rtl() ? -1 : 1;
    el.setPointerCapture(e.pointerId);
    setDragging(true);
    const prevCursor = document.body.style.cursor;
    const prevSelect = document.body.style.userSelect;
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    let frame = 0;
    let pending = startW;
    const move = (ev: PointerEvent) => {
      pending = startW + (ev.clientX - startX) * sign;
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        setWidth(pending, false);
      });
    };
    const end = () => {
      if (frame) cancelAnimationFrame(frame);
      setWidth(pending, true);
      stop?.();
    };
    stop = () => {
      stop = undefined;
      setDragging(false);
      document.body.style.cursor = prevCursor;
      document.body.style.userSelect = prevSelect;
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', end);
      el.removeEventListener('pointercancel', end);
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
  }

  function onKeyDown(e: KeyboardEvent) {
    const grow = rtl() ? 'ArrowLeft' : 'ArrowRight';
    const shrink = rtl() ? 'ArrowRight' : 'ArrowLeft';
    if (e.key === grow) setWidth(width() + KEY_STEP, true);
    else if (e.key === shrink) setWidth(width() - KEY_STEP, true);
    else if (e.key === 'Home') setWidth(ROOMS_BAR_MIN, true);
    else if (e.key === 'End') setWidth(ROOMS_BAR_MAX, true);
    else return;
    e.preventDefault();
  }

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={t('nav.resizeRooms')}
      aria-valuemin={ROOMS_BAR_MIN}
      aria-valuemax={ROOMS_BAR_MAX}
      aria-valuenow={width()}
      tabIndex={0}
      data-rooms-bar-resize
      class="group/resize absolute inset-y-0 end-0 z-30 hidden w-1.5 cursor-col-resize touch-none outline-none md:block"
      onPointerDown={onPointerDown}
      onDblClick={() => setWidth(ROOMS_BAR_DEFAULT, true)}
      onKeyDown={onKeyDown}
    >
      <span
        aria-hidden="true"
        class={`absolute inset-y-0 end-0 w-0.5 bg-primary transition-opacity duration-150 ${
          dragging() ? 'opacity-100' : 'opacity-0 group-hover/resize:opacity-60 group-focus-visible/resize:opacity-100'
        }`}
      />
    </div>
  );
};
