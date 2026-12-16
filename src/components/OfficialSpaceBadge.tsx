import { Icon } from './ui/Icon';
import type { Component } from 'solid-js';
import { t } from '../i18n';

/**
 * The verified mark after an official space's name (Space.official, set by an instance
 * administrator): the space header, invites, Discover and the rail tooltip all show it.
 */
export const OfficialSpaceBadge: Component<{ class?: string }> = (props) => (
  <Icon
    class={`fa-solid fa-circle-check shrink-0 text-primary ${props.class ?? 'text-sm'}`}
    role="img"
    data-tooltip={t('space.official')}
    aria-label={t('space.official')}
  />
);
