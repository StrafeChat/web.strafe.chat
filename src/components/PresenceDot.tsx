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

interface PresenceDotProps {
  userId: string;
  class?: string;
  title?: string;
  /** Ring and cutout background matching the avatar’s surface. */
  surfaceClass?: string;
}

/** Color and silhouette both identify a status, including in the status picker. */
export const PresenceIcon: Component<{ status?: string; class?: string }> = (props) => (
  <svg viewBox="0 0 16 16" fill="currentColor" class={`shrink-0 ${STATUS_COLORS[props.status ?? 'offline'] ?? 'text-muted-foreground'} ${props.class ?? 'size-3.5'}`} aria-hidden="true" data-presence-status={KNOWN_STATUSES.has(props.status ?? '') ? props.status : 'offline'}>
    <Switch fallback={<circle cx="8" cy="8" r="5.25" fill="none" stroke="currentColor" stroke-width="3.5" />}>
      <Match when={props.status === 'online'}><circle cx="8" cy="8" r="7" /></Match>
      <Match when={props.status === 'idle'}><path d="M14.8 9.7A6.5 6.5 0 0 1 6.3 1.2 7 7 0 1 0 14.8 9.7Z" /></Match>
      <Match when={props.status === 'dnd'}><path fill-rule="evenodd" d="M8 1a7 7 0 1 0 0 14A7 7 0 0 0 8 1ZM5 7a1 1 0 0 0 0 2h6a1 1 0 0 0 0-2H5Z" /></Match>
    </Switch>
  </svg>
);

/** Consistent avatar badge: the ring matches the surface, while the glyph scales with it. */
export const PresenceDot: Component<PresenceDotProps> = (props) => {
  const p = () => presence.byUser[props.userId];
  const titleText = () => props.title ?? presenceStatusLabel(p()?.status);
  return (
    <span class={`inline-flex shrink-0 rounded-full border-2 ${props.surfaceClass ?? 'border-background bg-background'} ${props.class ?? 'size-3.5'}`} title={titleText()} aria-hidden="true">
      <PresenceIcon status={p()?.status} class="size-full" />
    </span>
  );
};
