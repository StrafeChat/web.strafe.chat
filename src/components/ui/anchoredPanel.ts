import { createEffect, createSignal, onCleanup } from 'solid-js';
import type { JSX } from 'solid-js';

const MARGIN = 8;
const GAP = 6;

/**
 * Where a portaled panel under (or over) its trigger goes, and what closes it: a click
 * elsewhere, or Escape. It follows the trigger while anything scrolls or the window changes.
 */
export function createAnchoredPanel(opts: {
  open: () => boolean;
  trigger: () => HTMLElement | undefined;
  panel: () => HTMLElement | undefined;
  onClose: (returnFocus: boolean) => void;
  /** Runs once the panel is in place. */
  onPlaced?: () => void;
}): () => JSX.CSSProperties {
  const [pos, setPos] = createSignal<{ left: number; width: number; maxHeight: number; top?: number; bottom?: number } | null>(null);

  function place() {
    const rect = opts.trigger()?.getBoundingClientRect();
    if (!rect) return;
    const width = Math.min(rect.width, window.innerWidth - MARGIN * 2);
    const left = Math.min(Math.max(MARGIN, rect.left), Math.max(MARGIN, window.innerWidth - width - MARGIN));
    const spaceBelow = window.innerHeight - rect.bottom - GAP - MARGIN;
    const spaceAbove = rect.top - GAP - MARGIN;
    const openUp = spaceBelow < 220 && spaceAbove > spaceBelow;
    const maxHeight = Math.max(160, openUp ? spaceAbove : spaceBelow);
    setPos(
      openUp
        ? { left, width, maxHeight, bottom: window.innerHeight - rect.top + GAP }
        : { left, width, maxHeight, top: rect.bottom + GAP }
    );
  }

  createEffect(() => {
    if (!opts.open()) {
      setPos(null);
      return;
    }
    place();
    const raf = requestAnimationFrame(() => {
      place();
      opts.onPlaced?.();
    });
    const onOutside = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (target && (opts.trigger()?.contains(target) || opts.panel()?.contains(target))) return;
      opts.onClose(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      e.preventDefault();
      e.stopPropagation();
      opts.onClose(true);
    };
    const onReflow = (e: Event) => {
      if (e.type === 'scroll' && opts.panel()?.contains(e.target as Node | null)) return;
      place();
    };
    document.addEventListener('mousedown', onOutside, true);
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('scroll', onReflow, true);
    window.addEventListener('resize', onReflow);
    onCleanup(() => {
      cancelAnimationFrame(raf);
      document.removeEventListener('mousedown', onOutside, true);
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('scroll', onReflow, true);
      window.removeEventListener('resize', onReflow);
    });
  });

  const px = (n: number | undefined) => (n === undefined ? undefined : `${n}px`);
  return () => {
    const p = pos();
    return {
      left: px(p?.left ?? 0),
      top: px(p?.top),
      bottom: px(p?.bottom),
      width: px(p?.width ?? 0),
      'max-height': px(p?.maxHeight ?? 0),
      visibility: p ? 'visible' : 'hidden',
    };
  };
}
