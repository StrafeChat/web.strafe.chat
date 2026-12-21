import type { Component } from 'solid-js';
import { createRoot, createSignal, onCleanup } from 'solid-js';

interface PanelWidthOptions { key: string; cssProperty: string; default: number; min: number; max: number }

/** Per-device panel sizing shared by the room list and the voice room's text chat. */
export function createPanelWidth(options: PanelWidthOptions) {
  const clamp = (value: number) => Math.round(Math.min(options.max, Math.max(options.min, value)));
  let initial = options.default;
  try {
    const saved = Number(window.localStorage.getItem(options.key));
    if (Number.isFinite(saved) && saved > 0) initial = clamp(saved);
  } catch { /* Storage may be unavailable. */ }
  const { width, setWidth } = createRoot(() => {
    const [width, setWidth] = createSignal(initial);
    return { width, setWidth };
  });
  const apply = (value: number) => document.documentElement.style.setProperty(options.cssProperty, `${value}px`);
  if (typeof document !== 'undefined') apply(initial);
  return {
    ...options, width,
    set(value: number, persist = true) {
      const next = clamp(value);
      setWidth(next);
      apply(next);
      if (persist) {
        try { window.localStorage.setItem(options.key, String(next)); } catch { /* Storage may be unavailable. */ }
      }
    },
  };
}

export const PanelResizeHandle: Component<{
  panel: ReturnType<typeof createPanelWidth>; label: string; side: 'start' | 'end'; roomsBar?: boolean;
}> = (props) => {
  const [dragging, setDragging] = createSignal(false);
  let stop: (() => void) | undefined;
  onCleanup(() => stop?.());
  const sign = () => (getComputedStyle(document.documentElement).direction === 'rtl' ? -1 : 1) * (props.side === 'start' ? -1 : 1);

  function onPointerDown(e: PointerEvent) {
    if (e.button !== 0) return;
    stop?.();
    e.preventDefault();
    const el = e.currentTarget as HTMLElement;
    const panel = props.panel;
    const startX = e.clientX;
    const startWidth = panel.width();
    const direction = sign();
    const prevCursor = document.body.style.cursor;
    const prevSelect = document.body.style.userSelect;
    el.setPointerCapture(e.pointerId);
    setDragging(true);
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    let frame = 0;
    let pending = startWidth;
    const move = (ev: PointerEvent) => {
      pending = startWidth + (ev.clientX - startX) * direction;
      if (!frame) frame = requestAnimationFrame(() => { frame = 0; panel.set(pending, false); });
    };
    const end = () => { panel.set(pending); stop?.(); };
    stop = () => {
      stop = undefined;
      if (frame) cancelAnimationFrame(frame);
      setDragging(false);
      document.body.style.cursor = prevCursor;
      document.body.style.userSelect = prevSelect;
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', end);
      el.removeEventListener('pointercancel', end);
      el.removeEventListener('lostpointercapture', end);
      if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId);
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    el.addEventListener('lostpointercapture', end);
  }

  return <div
    role="separator" aria-orientation="vertical" aria-label={props.label}
    aria-valuemin={props.panel.min} aria-valuemax={props.panel.max} aria-valuenow={props.panel.width()}
    tabIndex={0} data-panel-resize={props.side} data-rooms-bar-resize={props.roomsBar ? true : undefined}
    class={`group/resize absolute inset-y-0 z-30 hidden w-1.5 cursor-col-resize touch-none outline-none md:block ${props.side === 'start' ? 'start-0' : 'end-0'}`}
    onPointerDown={onPointerDown}
    onDblClick={() => props.panel.set(props.panel.default)}
    onKeyDown={(e) => {
      if (e.key === 'ArrowRight') props.panel.set(props.panel.width() + 16 * sign());
      else if (e.key === 'ArrowLeft') props.panel.set(props.panel.width() - 16 * sign());
      else if (e.key === 'Home') props.panel.set(props.panel.min);
      else if (e.key === 'End') props.panel.set(props.panel.max);
      else return;
      e.preventDefault();
    }}
  >
    <span aria-hidden="true" class={`absolute inset-y-0 w-0.5 bg-primary transition-opacity duration-150 ${props.side === 'start' ? 'start-0' : 'end-0'} ${dragging() ? 'opacity-100' : 'opacity-0 group-hover/resize:opacity-60 group-focus-visible/resize:opacity-100'}`} />
  </div>;
};
