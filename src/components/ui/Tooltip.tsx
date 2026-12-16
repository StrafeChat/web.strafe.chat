import type { Component } from 'solid-js';

type Side = 'right' | 'left' | 'top' | 'bottom';

interface TooltipProps {
  label: string;
  children: import('solid-js').JSX.Element;
  /** Preferred side. The host flips to the opposite side when that one doesn't fit. */
  side?: Side;
  /** When true, wrapper does not take full width (e.g. for icon rows). */
  inline?: boolean;
  /** Muted lines under the label, one per entry. */
  detail?: string[];
  /** A mark after the label: `official` is the verified badge. */
  badge?: 'official';
  /** A large picture beside the label (a reaction's tooltip): a Unicode emoji, or an image
   * URL such as a custom emoji's. */
  emoji?: string;
  image?: string;
  /** A part of the label drawn in the accent colour ("22 others"). */
  emphasis?: string;
}

/**
 * Hover label. This is a thin wrapper that just tags its trigger with `data-tooltip` (and a
 * preferred side); the single app-wide <TooltipHost> renders and positions the actual bubble,
 * so every tooltip looks identical, none use the native browser bubble, and all of them are
 * automatically disabled on touch devices. See components/ui/TooltipHost.tsx.
 *
 * The side defaults to `right` to match the original component's behaviour.
 */
export const Tooltip: Component<TooltipProps> = (props) => {
  return (
    <div
      data-tooltip={props.label}
      data-tooltip-side={props.side ?? 'right'}
      data-tooltip-detail={props.detail?.length ? props.detail.join('\n') : undefined}
      data-tooltip-badge={props.badge}
      data-tooltip-emoji={props.emoji}
      data-tooltip-image={props.image}
      data-tooltip-emphasis={props.emphasis}
      class={props.inline ? 'inline-flex' : 'w-full flex justify-center'}
    >
      {props.children}
    </div>
  );
};
