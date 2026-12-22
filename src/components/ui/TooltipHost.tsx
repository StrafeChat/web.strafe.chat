import { Icon } from './Icon';
import type { Component, JSX } from 'solid-js';
import { createSignal, For, onCleanup, onMount, Show } from 'solid-js';
import { Portal } from 'solid-js/web';
import { zLayer } from '../../theme/appChrome';
import { Emoji } from '../emoji/Emoji';
import { EMOJI_REGEX, mayContainEmoji } from '../../lib/emoji/regex';

/**
 * A single, app-wide custom tooltip.
 *
 * Every hover hint in the app funnels through this one host instead of the browser's native
 * `title` bubble (which we can't style, can't turn off on touch, and looks out of place). It
 * is driven by a `data-tooltip` attribute on any element - the <Tooltip> wrapper sets it, and
 * anywhere a `data-tooltip="..."` (optionally `data-tooltip-side="top|right|bottom|left"`) is
 * present the host shows the bubble on hover/focus.
 *
 * It also transparently adopts stray native `title` attributes: the first time you hover an
 * element that still has a `title`, its text is moved to `data-tooltip` and the `title` is
 * removed, so the ugly native tooltip never appears and the custom one shows instead. When the
 * element had no other accessible name, the text is preserved as `aria-label` so screen-reader
 * users lose nothing.
 *
 * The whole thing is disabled on devices that can't hover (touch phones/tablets): there, a
 * hover tooltip has no way to appear anyway, and the user asked for no tooltips on mobile. Only
 * one of these is ever mounted, at the app root.
 */

type Side = 'right' | 'left' | 'top' | 'bottom';
type TooltipElement = HTMLElement | SVGElement;

function isTooltipElement(node: unknown): node is TooltipElement {
  return node instanceof HTMLElement || node instanceof SVGElement;
}

const GAP = 10;
const EDGE = 8;
const ARROW_INSET = 14;
/** Small delay so sweeping the pointer across a toolbar doesn't flash a bubble on each icon. */
const OPEN_DELAY_MS = 90;

interface Placement {
  top: number;
  left: number;
  side: Side;
  arrow: number;
}

function clamp(v: number, min: number, max: number) {
  return Math.max(min, Math.min(v, max));
}

/** Reactive "this device can hover" - false on touch phones/tablets, where tooltips are off. */
function createCanHover() {
  const query = '(hover: hover) and (pointer: fine)';
  const [can, setCan] = createSignal(typeof window !== 'undefined' && !!window.matchMedia?.(query).matches);
  onMount(() => {
    const mq = window.matchMedia(query);
    const update = () => setCan(mq.matches);
    update();
    mq.addEventListener('change', update);
    onCleanup(() => mq.removeEventListener('change', update));
  });
  return can;
}

function isSide(v: string | null): v is Side {
  return v === 'top' || v === 'right' || v === 'bottom' || v === 'left';
}

/** True when the element already conveys its name to assistive tech without the title. */
function hasAccessibleName(el: TooltipElement): boolean {
  if (el.getAttribute('aria-label') || el.getAttribute('aria-labelledby')) return true;
  if ((el.textContent ?? '').trim()) return true;
  const img = el.querySelector('img[alt]');
  if (img && (img.getAttribute('alt') ?? '').trim()) return true;
  return false;
}

/** Marks an element whose data-tooltip came from its own `title`, so a later title can replace it. */
const ADOPTED_ATTR = 'data-tooltip-adopted';
/** Marks an aria-label that adoption filled in, so it follows the title too. */
const ARIA_BACKFILLED_ATTR = 'data-tooltip-aria-backfilled';

/** Strip a native `title` so the browser bubble never shows and an explicit data-tooltip can
 * win. A non-empty title is adopted as `data-tooltip` (with an aria-label backfill when the
 * element had no other accessible name); an empty `title=""` - the codebase's "defer to a
 * wrapping <Tooltip>" marker (e.g. the MessageList hover toolbar) - is simply removed, leaving
 * the wrapper's data-tooltip to supply the label. */
function adoptNativeTitle(el: TooltipElement): void {
  // Leave semantic/native-name titles alone (iframe/abbr rely on them).
  const tag = el.tagName;
  if (tag === 'IFRAME' || tag === 'ABBR') return;
  const title = el.getAttribute('title');
  if (title == null) return;
  if (title && el.getAttribute('data-tooltip') == null) {
    if (!hasAccessibleName(el)) {
      el.setAttribute('aria-label', title);
      el.setAttribute(ARIA_BACKFILLED_ATTR, '');
    }
    el.setAttribute('data-tooltip', title);
    el.setAttribute(ADOPTED_ATTR, '');
  } else if (title && el.hasAttribute(ADOPTED_ATTR)) {
    // A reactive title written again after we adopted the first one (Mute -> Unmute, a presence
    // dot going idle, a language switch). The new text replaces ours, or the bubble would keep
    // showing the first label for good. A data-tooltip the app set itself is never touched.
    el.setAttribute('data-tooltip', title);
    if (el.hasAttribute(ARIA_BACKFILLED_ATTR)) el.setAttribute('aria-label', title);
  }
  el.removeAttribute('title');
}

/** Repeating readable text adds noise. Keep extra context and labels for clipped text. */
function repeatsVisibleLabel(el: TooltipElement, label: string): boolean {
  if (['detail', 'badge', 'emoji', 'image', 'emphasis'].some((key) => el.hasAttribute(`data-tooltip-${key}`))) return false;
  const normalize = (value: string) => value.replace(/\s+/g, ' ').trim();
  if (normalize(el instanceof HTMLElement ? el.innerText : (el.textContent ?? '')) !== normalize(label)) return false;
  return ![el, ...el.querySelectorAll('*')].some((node) => node instanceof HTMLElement && node.clientWidth > 0 && node.scrollWidth > node.clientWidth + 1);
}

/** Draws any Unicode emoji inside tooltip prose using the user's chosen emoji set (Twemoji
 * by default) so tooltips match buttons/messages instead of falling back to OS glyphs. */
function renderEmojiText(text: string): JSX.Element {
  if (!text || !mayContainEmoji(text)) return text;
  const parts: JSX.Element[] = [];
  let last = 0;
  EMOJI_REGEX.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = EMOJI_REGEX.exec(text)) !== null) {
    if (m.index > last) parts.push(text.slice(last, m.index));
    parts.push(<Emoji emoji={m[0]} noTitle class="!align-[-0.2em]" />);
    last = m.index + m[0].length;
  }
  if (parts.length === 0) return text;
  if (last < text.length) parts.push(text.slice(last));
  return <>{parts}</>;
}

/** The label with its last occurrence of `part` in the accent colour. */
function emphasized(text: string, part: string | null): JSX.Element {
  const at = part ? text.lastIndexOf(part) : -1;
  if (at < 0 || !part) return renderEmojiText(text);
  return (
    <>
      {renderEmojiText(text.slice(0, at))}
      <span class="text-primary">{renderEmojiText(part)}</span>
      {renderEmojiText(text.slice(at + part.length))}
    </>
  );
}

export const TooltipHost: Component = () => {
  const canHover = createCanHover();
  const [label, setLabel] = createSignal('');
  // Optional extras on the target: `data-tooltip-badge="official"` puts a verified mark after
  // the label, and `data-tooltip-detail` adds muted lines under it (one per "\n").
  const [badge, setBadge] = createSignal<string | null>(null);
  const [detail, setDetail] = createSignal<string[]>([]);
  // `data-tooltip-emoji` / `data-tooltip-image` put a large picture beside the label (a
  // reaction's tooltip, as in Discord), and `data-tooltip-emphasis` colours part of it.
  const [media, setMedia] = createSignal<{ emoji?: string; image?: string } | null>(null);
  const [emphasis, setEmphasis] = createSignal<string | null>(null);
  const readExtras = (el: TooltipElement) => {
    const emoji = el.getAttribute('data-tooltip-emoji') || undefined;
    const image = el.getAttribute('data-tooltip-image') || undefined;
    setMedia(emoji || image ? { emoji, image } : null);
    setEmphasis(el.getAttribute('data-tooltip-emphasis'));
    setBadge(el.getAttribute('data-tooltip-badge'));
    const d = el.getAttribute('data-tooltip-detail');
    setDetail(d ? d.split('\n').filter(Boolean) : []);
  };
  const [placement, setPlacement] = createSignal<Placement | null>(null);
  let bubbleEl: HTMLDivElement | undefined;
  let target: TooltipElement | null = null;
  let openTimer: number | undefined;
  // Watches the open target's `data-tooltip` so a reactive label (e.g. a reaction pill whose
  // "who reacted" list resolves after the bubble already opened) updates in place.
  let labelObserver: MutationObserver | undefined;

  function place() {
    if (!target || !bubbleEl || !target.isConnected) return;
    const r = target.getBoundingClientRect();
    const w = bubbleEl.offsetWidth;
    const h = bubbleEl.offsetHeight;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const attr = target.getAttribute('data-tooltip-side');
    let side: Side = isSide(attr) ? attr : 'top';

    if (side === 'top' || side === 'bottom') {
      const fitsAbove = r.top - h - GAP >= EDGE;
      const fitsBelow = r.bottom + h + GAP <= vh - EDGE;
      if (side === 'top' && !fitsAbove && fitsBelow) side = 'bottom';
      else if (side === 'bottom' && !fitsBelow && fitsAbove) side = 'top';
      const top = side === 'top' ? r.top - h - GAP : r.bottom + GAP;
      const left = clamp(r.left + r.width / 2 - w / 2, EDGE, Math.max(EDGE, vw - w - EDGE));
      const arrow = clamp(r.left + r.width / 2 - left, ARROW_INSET, Math.max(ARROW_INSET, w - ARROW_INSET));
      setPlacement({ top: clamp(top, EDGE, Math.max(EDGE, vh - h - EDGE)), left, side, arrow });
      return;
    }

    const fitsRight = r.right + w + GAP <= vw - EDGE;
    const fitsLeft = r.left - w - GAP >= EDGE;
    if (side === 'right' && !fitsRight && fitsLeft) side = 'left';
    else if (side === 'left' && !fitsLeft && fitsRight) side = 'right';
    const left = side === 'right' ? r.right + GAP : r.left - w - GAP;
    const top = clamp(r.top + r.height / 2 - h / 2, EDGE, Math.max(EDGE, vh - h - EDGE));
    const arrow = clamp(r.top + r.height / 2 - top, ARROW_INSET, Math.max(ARROW_INSET, h - ARROW_INSET));
    setPlacement({ top, left: clamp(left, EDGE, Math.max(EDGE, vw - w - EDGE)), side, arrow });
  }

  function stopObserving() {
    labelObserver?.disconnect();
    labelObserver = undefined;
  }

  function hide() {
    if (openTimer) {
      clearTimeout(openTimer);
      openTimer = undefined;
    }
    stopObserving();
    target = null;
    setLabel('');
    setBadge(null);
    setDetail([]);
    setPlacement(null);
  }

  function openFor(el: TooltipElement) {
    const text = el.getAttribute('data-tooltip') ?? '';
    if (!text || repeatsVisibleLabel(el, text)) {
      hide();
      return;
    }
    if (openTimer) clearTimeout(openTimer);
    stopObserving();
    target = el;
    openTimer = window.setTimeout(() => {
      openTimer = undefined;
      if (!target || !target.isConnected) return;
      setPlacement(null);
      setLabel(target.getAttribute('data-tooltip') || text);
      readExtras(target);
      // Bubble must exist before it can be measured; one frame lets layout settle.
      requestAnimationFrame(place);
      // A reactive label can change while the bubble is open (reaction pills fetch who
      // reacted lazily); mirror it and re-measure so the text and its position stay right.
      labelObserver = new MutationObserver(() => {
        if (!target) return;
        const next = target.getAttribute('data-tooltip') ?? '';
        if (!next || repeatsVisibleLabel(target, next)) {
          hide();
          return;
        }
        setLabel(next);
        readExtras(target);
        requestAnimationFrame(place);
      });
      labelObserver.observe(target, {
        attributes: true,
        attributeFilter: [
          'data-tooltip',
          'data-tooltip-detail',
          'data-tooltip-badge',
          'data-tooltip-emoji',
          'data-tooltip-image',
          'data-tooltip-emphasis',
        ],
      });
    }, OPEN_DELAY_MS);
  }

  /** The element whose tooltip should show for a pointer over `node`, or null. First strips the
   * nearest native title in the path (so it can't show a browser bubble or override a wrapper),
   * then returns the nearest explicit `data-tooltip` - a <Tooltip> wrapper, or a title just
   * adopted into one. This is what lets an outer <Tooltip label> win over an inner control that
   * carries only `title=""`. */
  function hostFrom(node: EventTarget | null): TooltipElement | null {
    if (!(node instanceof Element)) return null;
    // A subtree can opt out of tooltips entirely by carrying `data-no-tooltip` (the emoji/GIF
    // picker does): still strip any native title so no browser bubble shows - preserving it as an
    // aria-label - but never open a custom bubble either.
    const suppressed = !!node.closest('[data-no-tooltip]');
    const titled = node.closest('[title]');
    if (isTooltipElement(titled)) {
      if (suppressed) {
        const tag = titled.tagName;
        const title = titled.getAttribute('title');
        if (tag !== 'IFRAME' && tag !== 'ABBR' && title != null) {
          if (title && !hasAccessibleName(titled)) titled.setAttribute('aria-label', title);
          titled.removeAttribute('title');
        }
      } else {
        adoptNativeTitle(titled);
      }
    }
    if (suppressed) return null;
    const host = node.closest('[data-tooltip]');
    return isTooltipElement(host) ? host : null;
  }

  onMount(() => {
    const onOver = (e: PointerEvent) => {
      if (!canHover()) return;
      const host = hostFrom(e.target);
      if (host === target) return;
      if (host) openFor(host);
      else hide();
    };
    const onOut = (e: PointerEvent) => {
      if (!target) return;
      const to = e.relatedTarget as Node | null;
      if (to && target.contains(to)) return;
      hide();
    };
    const onFocusIn = (e: FocusEvent) => {
      if (!canHover()) return;
      const host = hostFrom(e.target);
      if (host) openFor(host);
      else hide();
    };
    const onScroll = () => (target ? place() : undefined);
    const onDown = () => hide();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') hide();
    };

    // Solid writes a reactive `title` straight back onto the element when its value changes.
    // Re-adopt it at once on elements we already adopted: the open bubble updates (the label
    // observer sees the new data-tooltip) and no native bubble shows in the meantime.
    const titleObserver = new MutationObserver((records) => {
      for (const r of records) {
        const el = r.target;
        if (isTooltipElement(el) && el.hasAttribute(ADOPTED_ATTR) && el.hasAttribute('title')) {
          adoptNativeTitle(el);
        }
      }
    });
    titleObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['title'], subtree: true });

    document.addEventListener('pointerover', onOver);
    document.addEventListener('pointerout', onOut);
    document.addEventListener('focusin', onFocusIn);
    document.addEventListener('focusout', hide);
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onScroll);
    onCleanup(() => {
      titleObserver.disconnect();
      document.removeEventListener('pointerover', onOver);
      document.removeEventListener('pointerout', onOut);
      document.removeEventListener('focusin', onFocusIn);
      document.removeEventListener('focusout', hide);
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('keydown', onKey, true);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onScroll);
      if (openTimer) clearTimeout(openTimer);
      stopObserving();
    });
  });

  return (
    <Show when={canHover() && label()}>
      <Portal>
        <div
          ref={(el) => (bubbleEl = el)}
          role="tooltip"
          class={`pointer-events-none fixed ${zLayer.popover}`}
          style={{
            top: `${placement()?.top ?? 0}px`,
            left: `${placement()?.left ?? 0}px`,
            visibility: placement() ? 'visible' : 'hidden',
          }}
        >
          <div class="app-tooltip relative flex items-center whitespace-nowrap rounded-md border border-border bg-popover/95 px-3 py-2 text-sm font-medium text-popover-foreground shadow-2xl shadow-black/40 backdrop-blur-xl">
            <Show when={placement()}>
              {(p) => (
                <Show
                  when={p().side === 'top' || p().side === 'bottom'}
                  fallback={
                    <div
                      class={`absolute h-0 w-0 -translate-y-1/2 border-y-[6px] border-y-transparent ${
                        p().side === 'left'
                          ? 'left-full border-l-[6px] border-l-popover'
                          : 'right-full border-r-[6px] border-r-popover'
                      }`}
                      style={{ top: `${p().arrow}px` }}
                    />
                  }
                >
                  <div
                    class={`absolute h-0 w-0 -translate-x-1/2 border-x-[6px] border-x-transparent ${
                      p().side === 'top'
                        ? 'top-full -mt-px border-t-[6px] border-t-popover'
                        : 'bottom-full -mb-px border-b-[6px] border-b-popover'
                    }`}
                    style={{ left: `${p().arrow}px` }}
                  />
                </Show>
              )}
            </Show>
            <Show
              when={media()}
              fallback={
            <Show when={detail().length > 0 || badge()} fallback={<span>{renderEmojiText(label())}</span>}>
              <div class="flex flex-col gap-1">
                <span class="flex items-center gap-1.5">
                  <span>{renderEmojiText(label())}</span>
                  <Show when={badge() === 'official'}>
                    <Icon class="fa-solid fa-circle-check text-xs text-primary" aria-hidden="true" />
                  </Show>
                </span>
                <For each={detail()}>
                  {(line) => <span class="text-xs font-normal text-muted-foreground">{renderEmojiText(line)}</span>}
                </For>
              </div>
            </Show>
              }
            >
              {(m) => (
                <div class="flex max-w-[18rem] items-center gap-3 whitespace-normal py-0.5">
                  <Show
                    when={m().image}
                    fallback={<Emoji emoji={m().emoji!} noTitle class="!m-0 !size-11 shrink-0" />}
                  >
                    <img src={m().image} alt="" class="size-11 shrink-0 object-contain" draggable={false} />
                  </Show>
                  <span class="min-w-0 leading-snug">{emphasized(label(), emphasis())}</span>
                </div>
              )}
            </Show>
          </div>
        </div>
      </Portal>
    </Show>
  );
};
