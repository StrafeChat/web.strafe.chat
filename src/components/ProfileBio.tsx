import type { Component, JSX } from 'solid-js';
import { createEffect, createMemo, createSignal, Show } from 'solid-js';
import { markdownAndHtmlToSanitizedBioHtml } from '../lib/profileRichText';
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
  createEffect(() => {
    if (/\$|\\[([]|\\begin\{|```(?:math|latex|tex)/.test(props.bio ?? '')) {
      void loadKatex().then(() => setMathReady(true)).catch(() => { /* Keep readable source if loading fails. */ });
    }
  });
  const html = createMemo(() => {
    mathReady();
    return markdownAndHtmlToSanitizedBioHtml(props.bio ?? '');
  });
  return (
    <Show when={html()} fallback={props.fallback}>
      <div class={`${props.preview ? 'rounded-xl border border-border/60 bg-background/30 p-4' : ''} ${props.class ?? ''}`} data-bio-preview={props.preview ? '' : undefined}>
        <Show when={props.preview}>
          <p class="mb-3 text-xs font-semibold text-muted-foreground">{t('common.preview')}</p>
        </Show>
        <div
          class="profile-bio min-w-0 text-sm leading-relaxed text-foreground/95"
          // eslint-disable-next-line solid/no-innerhtml -- DOMPurify-sanitised in lib/profileRichText.ts
          innerHTML={html()}
        />
      </div>
    </Show>
  );
};
