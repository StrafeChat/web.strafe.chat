/**
 * Touch-device input rules for the web client on phones and tablets (iOS Safari, Android
 * Chrome): what Return does in a message field, and iOS Safari's zoom-on-focus.
 */

/** A phone or tablet's on-screen keyboard: no hovering pointer, only a finger. */
export function isTouchKeyboard(): boolean {
  return typeof window !== 'undefined' && !!window.matchMedia?.('(hover: none) and (pointer: coarse)').matches;
}

/**
 * Whether Return should send (or save) rather than start a new line. On a touch keyboard it
 * starts a new line, as in Discord's apps, and the send button sends; Ctrl/Cmd+Return still
 * sends from a hardware keyboard attached to a tablet. Shift+Return never sends.
 */
export function returnSends(e: KeyboardEvent): boolean {
  if (e.key !== 'Enter' || e.shiftKey) return false;
  if (e.ctrlKey || e.metaKey) return true;
  return !isTouchKeyboard();
}

function isIOS(): boolean {
  if (typeof navigator === 'undefined') return false;
  // iPadOS reports itself as a Mac; its touch points give it away.
  return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

/**
 * iOS Safari zooms the page in whenever a field with text smaller than 16px is focused, and
 * never zooms back out. `maximum-scale=1` stops that automatic zoom; iOS still lets people
 * pinch-zoom (it ignores the limit for gestures), so nothing is taken from accessibility.
 * Only on iOS: on Android the same value would also block pinch-zoom.
 */
export function preventIOSFocusZoom(): void {
  if (!isIOS()) return;
  const meta = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
  if (!meta || /maximum-scale/.test(meta.content)) return;
  meta.content = `${meta.content}, maximum-scale=1`;
}

const LONG_PRESS_MS = 500;
const MOVE_TOLERANCE_PX = 10;

/**
 * iOS Safari never fires `contextmenu` on a long press, so every right-click menu (messages,
 * rooms, members, spaces) was unreachable there. This turns a still, half-second press into
 * the same `contextmenu` event at the finger, so the existing handlers open their menus. The
 * click the lifted finger would then produce is swallowed, and Safari's own callout and text
 * selection are turned off outside text fields (`html.long-press-menus`) so they don't fight
 * the menu - its Copy text item covers copying. Android browsers fire `contextmenu`
 * themselves and are left alone.
 */
export function installLongPressContextMenu(): void {
  if (!isIOS()) return;
  document.documentElement.classList.add('long-press-menus');
  let timer: number | undefined;
  let start: { x: number; y: number; target: EventTarget | null } | null = null;
  let swallowClickUntil = 0;

  const cancel = () => {
    window.clearTimeout(timer);
    timer = undefined;
    start = null;
  };

  document.addEventListener(
    'touchstart',
    (e) => {
      cancel();
      if (e.touches.length !== 1) return;
      const target = e.target as Element | null;
      // Text fields keep Safari's own long press (caret, paste).
      if (target?.closest?.('input, textarea, [contenteditable="true"]')) return;
      const t = e.touches[0]!;
      start = { x: t.clientX, y: t.clientY, target: e.target };
      timer = window.setTimeout(() => {
        if (!start) return;
        const { x, y, target: at } = start;
        cancel();
        const ev = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 2 });
        (at ?? document.elementFromPoint(x, y))?.dispatchEvent(ev);
        if (ev.defaultPrevented) {
          swallowClickUntil = Date.now() + 700;
          window.getSelection()?.removeAllRanges();
        }
      }, LONG_PRESS_MS);
    },
    { passive: true, capture: true },
  );
  document.addEventListener(
    'touchmove',
    (e) => {
      if (!start) return;
      const t = e.touches[0];
      if (!t || Math.hypot(t.clientX - start.x, t.clientY - start.y) > MOVE_TOLERANCE_PX) cancel();
    },
    { passive: true, capture: true },
  );
  document.addEventListener('touchend', cancel, { passive: true, capture: true });
  document.addEventListener('touchcancel', cancel, { passive: true, capture: true });
  document.addEventListener(
    'click',
    (e) => {
      if (Date.now() < swallowClickUntil) {
        swallowClickUntil = 0;
        e.preventDefault();
        e.stopPropagation();
      }
    },
    true,
  );
}
