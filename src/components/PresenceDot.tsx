import { Match, Switch } from 'solid-js';
import type { Component } from 'solid-js';
import { presence } from '../stores/presence';
import { t } from '../i18n';

const STATUS_COLORS: Record<string, string> = {
  online: 'text-status-online',
  idle: 'text-status-idle',
  dnd: 'text-status-dnd',
  offline: 'text-muted-foreground',
  invisible: 'text-muted-foreground',
};

const KNOWN_STATUSES = new Set(['online', 'idle', 'dnd', 'offline', 'invisible']);

/** Localized label for a presence status (unknown values read as offline). */
export function presenceStatusLabel(status: string | undefined): string {
  return t(`presence.${status && KNOWN_STATUSES.has(status) ? status : 'offline'}`);
}

/** Color and silhouette both identify a status, including in the status picker. Every glyph
 * fills the whole 16x16 box so the four read the same size: a dot, a crescent, a dot with a
 * bar, and a ring. */
export const PresenceIcon: Component<{ status?: string; class?: string }> = (props) => (
  <svg viewBox="0 0 16 16" fill="currentColor" class={`app-presence block shrink-0 ${STATUS_COLORS[props.status ?? 'offline'] ?? 'text-muted-foreground'} ${props.class ?? 'size-3.5'}`} aria-hidden="true" data-presence-status={KNOWN_STATUSES.has(props.status ?? '') ? props.status : 'offline'}>
    <Switch fallback={<path fill-rule="evenodd" d="M8 0a8 8 0 1 0 0 16A8 8 0 0 0 8 0Zm0 4a4 4 0 1 0 0 8a4 4 0 0 0 0-8Z" />}>
      <Match when={props.status === 'online'}><circle cx="8" cy="8" r="8" /></Match>
      <Match when={props.status === 'idle'}><path d="M8.486 0.014A8 8 0 1 1 0.014 8.486A6 6 0 0 0 8.486 0.014Z" /></Match>
      <Match when={props.status === 'dnd'}><path fill-rule="evenodd" d="M8 0a8 8 0 1 0 0 16A8 8 0 0 0 8 0ZM4 6a2 2 0 0 0 0 4h8a2 2 0 0 0 0-4H4Z" /></Match>
    </Switch>
  </svg>
);

interface PresenceProps {
  userId: string;
  class?: string;
  title?: string;
}

/** A status glyph inline with text (beside a PM's name in the room header). */
export const PresenceDot: Component<PresenceProps> = (props) => {
  const status = () => presence.byUser[props.userId]?.status;
  return (
    <span class={`inline-flex shrink-0 ${props.class ?? 'size-3'}`} title={props.title ?? presenceStatusLabel(status())} aria-hidden="true">
      <PresenceIcon status={status()} class="size-full" />
    </span>
  );
};

/**
 * The status badge on an avatar. Put it as the last child of an element with the
 * `presence-host` class that wraps the avatar: the stylesheet sizes the badge from the
 * avatar (about a third of a small one, a fifth of a large one), sits it on the avatar's
 * edge at the bottom end corner and cuts a round notch out of the avatar around it, so it
 * reads the same on any surface - a hovered row, a banner, a theme - with no ring colour to
 * keep in step.
 */
export const PresenceBadge: Component<PresenceProps> = (props) => {
  const status = () => presence.byUser[props.userId]?.status;
  return (
    <span class={`presence-badge ${props.class ?? ''}`} title={props.title ?? presenceStatusLabel(status())} aria-hidden="true">
      <PresenceIcon status={status()} class="size-full" />
    </span>
  );
};
