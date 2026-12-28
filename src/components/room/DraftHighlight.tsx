import type { Component } from 'solid-js';
import { createMemo, For, Show } from 'solid-js';
import { EMPTY_CATALOG, tokenizeDraft, type MentionCatalog } from '../../lib/utils/mentions';

const tokenClass = (kind: string): string => {
  switch (kind) {
    case 'user':
    case 'channel':
    case 'everyone':
      return 'rounded bg-primary/25 text-primary';
    case 'emoji':
      return 'rounded bg-primary/15 text-primary';
    case 'role':
      return 'rounded';
    case 'url':
      return 'text-primary underline underline-offset-2';
    case 'code':
      return 'rounded bg-muted text-foreground';
    case 'marker':
      return 'text-muted-foreground/60';
    case 'bold':
    case 'italic':
      return 'text-foreground';
    default:
      return '';
  }
};

/** A draft's text with its mentions, links and markup coloured, for the layer drawn behind a
 * transparent textarea: every character is the draft's own, so the two stay aligned. */
export const DraftHighlight: Component<{ text: string; catalog?: MentionCatalog }> = (props) => {
  const tokens = createMemo(() => tokenizeDraft(props.text, props.catalog ?? EMPTY_CATALOG));
  return (
    <>
      <For each={tokens()}>
        {(tok) => (
          <span
            class={tokenClass(tok.kind)}
            style={tok.kind === 'role' && tok.colorHex ? { 'background-color': `${tok.colorHex}33`, color: tok.colorHex } : undefined}
          >
            {tok.text}
          </span>
        )}
      </For>
      {/* A trailing newline needs something after it to take up a line, like the textarea's caret does. */}
      <Show when={props.text.endsWith('\n')}>{'\u200b'}</Show>
    </>
  );
};
