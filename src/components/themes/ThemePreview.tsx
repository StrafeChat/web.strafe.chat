import type { Component } from 'solid-js';
import { Show } from 'solid-js';
import type { ThemeColors } from '../../theme/themes';

/** Miniature of a theme: canvas, a rail, two text lines, a brand button and a presence dot.
 * `badge` marks a theme that carries its own CSS (the miniature shows only its colours). */
export const ThemePreview: Component<{ colors: ThemeColors; class?: string; badge?: boolean }> = (props) => (
  <div
    class={`relative w-full overflow-hidden rounded-xl border ${props.class ?? 'h-24'}`}
    style={{ 'background-color': props.colors.background, 'border-color': props.colors.border }}
    aria-hidden="true"
  >
    <div class="flex h-full">
      <div class="flex w-9 flex-col items-center gap-1.5 py-2" style={{ 'background-color': props.colors.card }}>
        <span class="size-5 rounded-full" style={{ 'background-color': props.colors.primary }} />
        <span class="relative size-5 rounded-full" style={{ 'background-color': props.colors.muted }}>
          <span
            class="absolute -bottom-0.5 -end-0.5 size-2 rounded-full ring-2"
            style={{ 'background-color': props.colors.statusOnline, '--tw-ring-color': props.colors.card }}
          />
        </span>
      </div>
      <div class="flex-1 space-y-1.5 p-2.5">
        <div class="h-2 w-16 rounded-sm" style={{ 'background-color': props.colors.foreground }} />
        <div class="h-2 w-24 rounded-sm opacity-70" style={{ 'background-color': props.colors.mutedForeground }} />
        <div class="h-2 w-20 rounded-sm opacity-70" style={{ 'background-color': props.colors.mutedForeground }} />
        <div class="mt-2.5 flex gap-1.5">
          <span class="h-5 w-12 rounded-md" style={{ 'background-color': props.colors.primary }} />
          <span class="h-5 w-8 rounded-md border" style={{ 'border-color': props.colors.border, 'background-color': props.colors.card }} />
        </div>
      </div>
    </div>
    <Show when={props.badge}>
      <span
        class="absolute end-1.5 top-1.5 rounded px-1 py-px font-mono text-[9px] font-bold"
        style={{ 'background-color': props.colors.popover, color: props.colors.popoverForeground }}
      >
        CSS
      </span>
    </Show>
  </div>
);
