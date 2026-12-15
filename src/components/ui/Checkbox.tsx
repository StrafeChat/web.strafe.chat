import type { Component, JSX } from 'solid-js';
import { Show } from 'solid-js';

interface CheckboxProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  /** Primary text next to the box. */
  label?: JSX.Element;
  /** Secondary line under the label. */
  description?: JSX.Element;
  class?: string;
  /** Visually hide the label (still announced). */
  srOnlyLabel?: boolean;
}

/** The box alone, drawn in the app's style; `CheckboxBox` lets a custom row reuse it. */
export const CheckboxBox: Component<{ checked: boolean; disabled?: boolean; class?: string }> = (props) => (
  <span
    aria-hidden="true"
    class={`flex size-[18px] shrink-0 items-center justify-center rounded-[5px] border-[1.5px] transition-[background-color,border-color,box-shadow] duration-150 peer-focus-visible:ring-2 peer-focus-visible:ring-ring peer-focus-visible:ring-offset-2 peer-focus-visible:ring-offset-background ${
      props.checked
        ? 'border-primary bg-primary text-primary-foreground shadow-sm shadow-primary/25'
        : `border-muted-foreground/45 bg-background/40 ${props.disabled ? '' : 'group-hover/checkbox:border-primary/70 group-hover/checkbox:bg-primary/10'}`
    } ${props.class ?? ''}`}
  >
    <svg
      viewBox="0 0 16 16"
      class={`size-3 transition-[opacity,transform] duration-150 ${props.checked ? 'scale-100 opacity-100' : 'scale-50 opacity-0'}`}
      fill="none"
      stroke="currentColor"
      stroke-width="2.4"
      stroke-linecap="round"
      stroke-linejoin="round"
    >
      <path d="M3.5 8.5l3 3 6-6.5" />
    </svg>
  </span>
);

/**
 * The app's checkbox: a rounded box in the theme's colours with a drawn check, a hover tint and
 * a focus ring. The native input stays underneath (visually hidden) for the keyboard, screen
 * readers and forms; the box only mirrors it.
 */
export const Checkbox: Component<CheckboxProps> = (props) => (
  <label
    class={`group/checkbox flex items-start gap-3 ${props.disabled ? 'cursor-not-allowed opacity-55' : 'cursor-pointer'} ${props.class ?? ''}`}
  >
    <span class="relative mt-px flex shrink-0">
      <input
        type="checkbox"
        checked={props.checked}
        disabled={props.disabled}
        onChange={(e) => props.onChange(e.currentTarget.checked)}
        class="peer absolute inset-0 m-0 size-full cursor-[inherit] opacity-0"
      />
      <CheckboxBox checked={props.checked} disabled={props.disabled} />
    </span>
    <Show when={props.label}>
      <span class={`min-w-0 ${props.srOnlyLabel ? 'sr-only' : ''}`}>
        <span class="block text-sm leading-[18px] text-foreground">{props.label}</span>
        <Show when={props.description}>
          <span class="mt-1 block text-xs leading-snug text-muted-foreground">{props.description}</span>
        </Show>
      </span>
    </Show>
  </label>
);
