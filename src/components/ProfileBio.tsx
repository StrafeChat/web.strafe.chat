import type { Component, JSX } from 'solid-js';
import { createEffect, createMemo, createSignal, onCleanup, Show } from 'solid-js';
import { parseProfileBio } from '../lib/profileRichText';
import { render } from 'solid-js/web';
import { Emoji } from './emoji/Emoji';
import { CustomEmoji } from './emoji/CustomEmoji';
import { loadEmojiCatalog } from '../lib/emoji/data';
import { loadKatex } from '../lib/latex';
import { t } from '../i18n';

/** The same sanitized, multiline bio in profiles and every profile editor's live preview. */
export const ProfileBio: Component<{
  bio?: string;
  preview?: boolean;
  fallback?: JSX.Element;
  class?: string;
}> = (props) => {
  const [mathReady, setMathReady] = createSignal(false);
  const [emojiReady, setEmojiReady] = createSignal(false);
  const [body, setBody] = createSignal<HTMLDivElement>();
  createEffect(() => {
    if (/:[A-Za-z0-9_+-]{2,32}:/.test(props.bio ?? '')) {
      void loadEmojiCatalog().then(() => setEmojiReady(true)).catch(() => { /* Unknown shortcodes stay readable text. */ });
    }
  });
  createEffect(() => {
    if (/\$|\\[([]|\\begin\{|```(?:math|latex|tex)/.test(props.bio ?? '')) {
      void loadKatex().then(() => setMathReady(true)).catch(() => { /* Keep readable source if loading fails. */ });
    }
  });
  const content = createMemo(() => {
    mathReady();
    emojiReady();
    return parseProfileBio(props.bio ?? '');
  });
  createEffect(() => {
    const element = body();
    const parsed = content();
    if (!element) return;
    const emojiByKey = new Map(parsed.emojis.map((emoji) => [emoji.key, emoji]));
    const disposers: Array<() => void> = [];
    for (const slot of element.querySelectorAll<HTMLElement>('[data-bio-emoji]')) {
      const emoji = emojiByKey.get(slot.getAttribute('data-bio-emoji') ?? '');
      if (!emoji) continue;
      disposers.push(render(() => emoji.kind === 'unicode'
        ? <Emoji emoji={emoji.unicode} />
        : <CustomEmoji id={emoji.id} name={emoji.name} />, slot));
    }
    onCleanup(() => disposers.forEach((dispose) => dispose()));
  });
  return (
    <Show when={content().html} fallback={props.fallback}>
      <div class={`${props.preview ? 'rounded-xl border border-border/60 bg-background/30 p-4' : ''} ${props.class ?? ''}`} data-bio-preview={props.preview ? '' : undefined}>
        <Show when={props.preview}>
          <p class="mb-3 text-xs font-semibold text-muted-foreground">{t('common.preview')}</p>
        </Show>
        <div
          ref={setBody}
          class="profile-bio min-w-0 text-sm leading-relaxed text-foreground/95"
          // eslint-disable-next-line solid/no-innerhtml -- DOMPurify-sanitised in lib/profileRichText.ts
          innerHTML={content().html}
        />
      </div>
    </Show>
  );
};
