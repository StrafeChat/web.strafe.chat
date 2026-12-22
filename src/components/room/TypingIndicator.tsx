import type { Component } from 'solid-js';
import { For, Show } from 'solid-js';
import { MessageAvatar } from '../messageList/MessageAvatar';
import { t } from '../../i18n';
import { appearance } from '../../stores/appearance';

export interface TypingPerson {
  id: string;
  /** Federation: their home instance's id for them, which picks their default avatar. */
  origin_id?: string;
  name: string;
  avatar?: string | null;
}

export interface TypingIndicatorProps {
  /** Who is typing, oldest first. Empty renders nothing, but the row keeps its height so
   * the composer doesn't jump every time someone starts or stops. */
  people: TypingPerson[];
}

/** Beyond this the row reads "several people" rather than listing names, like Discord. */
const MAX_NAMED = 3;
/** Faces shown before the stack turns into a "+N" chip. */
const MAX_FACES = 3;

function message(people: TypingPerson[]): string {
  const names = people.map((p) => p.name);
  if (names.length === 1) return t('room.typingOne', { name: names[0] });
  if (names.length === 2) return t('room.typingPair', { a: names[0], b: names[1] });
  if (names.length === 3) return t('room.typingTrio', { a: names[0], b: names[1], c: names[2] });
  return t('room.typingMany');
}

export const TypingFaces: Component<{ people: TypingPerson[] }> = (props) => {
  const faces = () => props.people.slice(0, MAX_FACES);
  const overflow = () => Math.max(0, props.people.length - MAX_FACES);

  return (
    <span class="isolate flex shrink-0 items-center" aria-hidden="true">
      <For each={faces()}>
        {(person, i) => (
          <span
            class={`relative rounded-full ring-2 ring-background ${i() > 0 ? '-ms-1.5' : ''}`}
            style={{ 'z-index': MAX_FACES + 1 - i() }}
          >
            <MessageAvatar name={person.name} avatar={person.avatar} user={person} class="size-4.5 text-[8px]" />
          </span>
        )}
      </For>
      <Show when={overflow() > 0}>
        <span
          class="relative -ms-1.5 flex size-4.5 items-center justify-center rounded-full bg-muted text-[8px] font-semibold text-muted-foreground ring-2 ring-background"
          style={{ 'z-index': 1 }}
        >
          +{overflow()}
        </span>
      </Show>
    </span>
  );
};

export const TypingDots: Component = () => (
  <span class="inline-flex shrink-0 gap-0.5" aria-hidden="true">
    <span class="size-1 animate-bounce rounded-full bg-muted-foreground [animation-delay:-0.3s]" />
    <span class="size-1 animate-bounce rounded-full bg-muted-foreground [animation-delay:-0.15s]" />
    <span class="size-1 animate-bounce rounded-full bg-muted-foreground" />
  </span>
);

/**
 * A slim row right above the composer: the faces of everyone currently typing, overlapping
 * into one stack, then the animated dots and the usual "X is typing…" line. It is a row of
 * the composer dock (not floated over the list), so the dock's measured height - and with it
 * the message list's bottom padding - always includes it and it never covers the newest
 * message. The row's height is kept while nobody types so the list does not jump each time
 * someone starts. Appearance → "Typing indicator under the message box" moves it below.
 *
 * Each face is explicitly stacked (`relative` + a descending z-index) rather than left to
 * paint order, so the first person - the one the sentence names first - sits on top and the
 * rest tuck underneath. `isolate` keeps those z-indexes from competing with anything else
 * on the page, and the ring in the page background colour is what cuts the notch that makes
 * the avatars look clipped into each other.
 */
export const TypingIndicator: Component<TypingIndicatorProps> = (props) => {
  return (
    <div
      class={
        appearance.typingBelowComposer
          ? 'pointer-events-none flex h-6 shrink-0 items-center px-4'
          : 'pointer-events-none flex h-5 shrink-0 items-center px-5 max-md:px-3'
      }
    >
      <Show when={props.people.length > 0}>
        <p class="app-typing flex min-w-0 items-center gap-1.5 text-xs leading-none text-muted-foreground" aria-live="polite" aria-atomic="true">
          <TypingFaces people={props.people} />
          <TypingDots />
          <span class="truncate">{message(props.people.slice(0, MAX_NAMED + 1))}</span>
        </p>
      </Show>
    </div>
  );
};
