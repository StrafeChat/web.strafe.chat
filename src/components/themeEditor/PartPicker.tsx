import type { Component } from 'solid-js';
import { createEffect, createSignal, For, onCleanup, Show } from 'solid-js';
import { Portal } from 'solid-js/web';
import { elementsOf, inEditorUi, partsAtPoint, type ThemePart } from '../../theme/parts';
import { zLayer } from '../../theme/appChrome';
import { editorVars } from './editorUi';
import { t } from '../../i18n';

interface Box {
  top: number;
  left: number;
  width: number;
  height: number;
  radius: string;
}

/** Everything a press turns into. All of it is held back while picking, so pointing at
 * "Leave call" selects the button instead of leaving the call. */
const HELD = ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click', 'dblclick', 'auxclick', 'contextmenu', 'touchstart', 'touchend', 'dragstart'] as const;

/**
 * Point at something in the app to edit it. While `active`, the part under the pointer is
 * outlined and named and a press selects it. `highlight` outlines a part from elsewhere (a
 * hovered row in the parts list), every copy of it on screen.
 */
export const PartPicker: Component<{
  active: boolean;
  highlight: ThemePart | null;
  onPick: (around: { part: ThemePart; el: Element }[]) => void;
  onCancel: () => void;
}> = (props) => {
  const [under, setUnder] = createSignal<{ part: ThemePart; el: Element } | null>(null);
  const [boxes, setBoxes] = createSignal<Box[]>([]);
  const shown = () => (props.active ? (under()?.part ?? null) : props.highlight);

  createEffect(() => {
    if (!props.active) {
      setUnder(null);
      return;
    }
    let done = false;
    let last: { x: number; y: number } | null = null;
    const look = (x: number, y: number) => {
      last = { x, y };
      const overEditor = document.elementsFromPoint(x, y).some((e) => inEditorUi(e) && getComputedStyle(e).pointerEvents !== 'none');
      const hit = overEditor ? undefined : partsAtPoint(x, y)[0];
      setUnder((was) => (was?.el === hit?.el && was?.part === hit?.part ? was : (hit ?? null)));
    };
    const onMove = (e: PointerEvent) => look(e.clientX, e.clientY);
    const onScroll = () => last && look(last.x, last.y);
    const onHeld = (e: Event) => {
      if (!done && inEditorUi(e.target)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (done || e.type !== 'pointerup') return;
      const { clientX, clientY } = e as PointerEvent;
      const around = partsAtPoint(clientX, clientY);
      if (!around.length) return;
      // The click that ends this press is still to come: keep holding events a moment longer.
      done = true;
      setUnder(null);
      setTimeout(() => props.onPick(around), 0);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopImmediatePropagation();
      props.onCancel();
    };
    window.addEventListener('pointermove', onMove, true);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('keydown', onKey, true);
    for (const type of HELD) window.addEventListener(type, onHeld, { capture: true, passive: false });
    document.documentElement.classList.add('theme-picking');
    onCleanup(() => {
      window.removeEventListener('pointermove', onMove, true);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('keydown', onKey, true);
      document.documentElement.classList.remove('theme-picking');
      const release = () => {
        for (const type of HELD) window.removeEventListener(type, onHeld, true);
      };
      if (done) setTimeout(release, 350);
      else release();
    });
  });

  // Follow the outlined elements: the app keeps moving underneath (scrolling, new messages).
  createEffect(() => {
    const part = shown();
    if (!part) {
      setBoxes([]);
      return;
    }
    const one = under()?.el;
    let raf = 0;
    let key = '';
    const track = () => {
      const els = one ? [one] : elementsOf(part);
      const next = els.map((el) => {
        const r = el.getBoundingClientRect();
        return { top: r.top, left: r.left, width: r.width, height: r.height, radius: getComputedStyle(el).borderRadius };
      });
      const now = JSON.stringify(next);
      if (now !== key) {
        key = now;
        setBoxes(next);
      }
      raf = requestAnimationFrame(track);
    };
    track();
    onCleanup(() => cancelAnimationFrame(raf));
  });

  return (
    <Portal>
      <div class={`pointer-events-none fixed inset-0 ${zLayer.themeHighlight}`} style={editorVars} data-theme-editor-ui="" aria-hidden="true">
        <For each={boxes()}>
          {(b) => (
            <div
              class="absolute"
              style={{
                top: `${b.top}px`,
                left: `${b.left}px`,
                width: `${b.width}px`,
                height: `${b.height}px`,
                'border-radius': b.radius,
                background: 'rgb(94 162 255 / 0.16)',
                'box-shadow': 'inset 0 0 0 2px #5ea2ff, 0 0 0 1px rgb(0 0 0 / 0.55)',
              }}
            />
          )}
        </For>
        <Show when={props.active && shown() && boxes()[0]}>
          {(b) => (
            <span
              class="absolute max-w-64 truncate rounded-md px-2 py-1 text-xs font-semibold shadow-lg"
              style={{
                left: `${Math.max(4, Math.min(b().left, innerWidth - 200))}px`,
                top: `${b().top > 32 ? b().top - 30 : Math.min(b().top + b().height + 4, innerHeight - 32)}px`,
                background: '#5ea2ff',
                color: '#06142b',
              }}
            >
              {t(`themeEditor.parts.${shown()!.id}`)}
            </span>
          )}
        </Show>
      </div>
    </Portal>
  );
};
