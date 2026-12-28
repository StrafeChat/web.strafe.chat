import type { Component, JSX } from 'solid-js';
import { onCleanup, onMount, Show } from 'solid-js';
import { mobileMessageEdit, closeMobileMessageEdit } from '../../stores/mobileMessageEdit';
import { isMdViewport } from '../../stores/mobileShellLayout';
import type { EditMentions } from './draftCompletion';
import { MobileMessageEditor } from './MobileMessageEditor';
import { ScheduledHint } from './ScheduledHint';
import { appComposerDock } from '../../theme/appChrome';

export interface RoomComposerDockProps {
  children: JSX.Element;
  roomId?: string;
  /** For editing a message in the composer's place, on a phone. */
  editMentions?: EditMentions;
  /**
   * Measured height of the dock in px, reported whenever it changes. The page feeds this
   * back as the `--composer-height` custom property on the shared positioning parent, which
   * is what lets the message list pad itself out from under the bar.
   */
  onHeightChange: (px: number) => void;
}

/**
 * On phones the composer is a normal flex row below the message list, on an opaque
 * background. Growing a draft or opening a reply shrinks the list rather than covering it.
 * Desktop floats it over the list; only that layout needs the measured bottom clearance.
 *
 * The height has to be measured rather than assumed: the box grows with the draft, the
 * attachment tray, the reply strip and the typing row, and the list's bottom padding has to
 * track all of that or the newest message ends up hidden behind the bar.
 */
export const RoomComposerDock: Component<RoomComposerDockProps> = (props) => {
  const editTarget = () => {
    const target = mobileMessageEdit();
    return !isMdViewport() && target?.roomId === props.roomId ? target : null;
  };
  onCleanup(() => {
    const target = mobileMessageEdit();
    if (target && target.roomId === props.roomId) closeMobileMessageEdit(target);
  });
  let el: HTMLDivElement | undefined;
  const report = () => props.onHeightChange(el?.offsetHeight ?? 0);

  onMount(() => {
    // Measure once directly: a ResizeObserver only delivers on a rendered frame, and a tab
    // opened in the background produces none - the list would sit under the bar until the
    // tab was first shown.
    report();
    // Then observe, because the height changes for reasons the page never sees: a wrapped
    // line, the attachment tray, the reply strip, an image thumbnail finishing layout.
    const ro = new ResizeObserver(report);
    if (el) ro.observe(el);
    document.addEventListener('visibilitychange', report);
    onCleanup(() => {
      ro.disconnect();
      document.removeEventListener('visibilitychange', report);
    });
  });

  return (
    <div class={appComposerDock} ref={(node) => (el = node)}>
      <ScheduledHint roomId={props.roomId} />
      <Show when={editTarget()} keyed fallback={props.children}>
        {(target) => <MobileMessageEditor target={target} mentions={props.editMentions} />}
      </Show>
    </div>
  );
};
