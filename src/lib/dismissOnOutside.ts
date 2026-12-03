import { createEffect, onCleanup, type Accessor } from 'solid-js';

/**
 * Close a floating panel (the room's threads or pinned messages) when the pointer goes down
 * outside it, or on Escape. Ignored: the button that toggles it (`data-panel-toggle`, which
 * does its own toggling), and dialogs and menus opened from inside it - they are portalled out
 * of the panel but still belong to what it is doing.
 */
export function createDismissOnOutside(open: Accessor<boolean>, panel: Accessor<HTMLElement | undefined>, onClose: () => void): void {
  createEffect(() => {
    if (!open()) return;
    const onPointer = (e: PointerEvent) => {
      const target = e.target as Element | null;
      const el = panel();
      if (!target || !el || el.contains(target)) return;
      if (target.closest('[data-panel-toggle], [role="dialog"], [role="menu"], [data-context-menu]')) return;
      onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) onClose();
    };
    document.addEventListener('pointerdown', onPointer, true);
    document.addEventListener('keydown', onKey);
    onCleanup(() => {
      document.removeEventListener('pointerdown', onPointer, true);
      document.removeEventListener('keydown', onKey);
    });
  });
}
