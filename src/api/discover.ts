import type { SpaceJoinPolicy } from './spaces';
import { api } from './client';
import type { BotAbout } from './developers';

/**
 * Discover: the instance's directory of spaces and bots. A space's manager or a bot's
 * owner applies with a tagline and tags, an instance administrator approves or declines,
 * and approved listings are what the Discover page shows.
 */

export type DiscoverKind = 'space' | 'bot' | 'theme';
export type DiscoverStatus = 'pending' | 'approved' | 'denied';

export interface DiscoverListing {
  kind: DiscoverKind;
  id: string;
  status: DiscoverStatus;
  tagline: string;
  tags: string[];
  requested_by?: string;
  requested_at: string;
  reviewed_by?: string;
  reviewed_at?: string;
  /** The administrator's word to the applicant (why it was declined or removed). */
  note?: string;
  /** Whether this listing is also shown on the Discover page of instances that federate
   * with this one. On by default; the space's managers decide. */
  federate?: boolean;
}

export interface DiscoverUser {
  id: string;
  username: string;
  display_name: string;
  avatar?: string;
  bot?: boolean;
}

export interface DiscoverSpaceCard extends SpaceJoinPolicy {
  /** Set when another instance hosts and lists this space; `id` is then that instance's
   * id for it, which is only meaningful together with this domain. */
  origin_domain?: string;
  id: string;
  name: string;
  name_acronym: string;
  icon?: string;
  banner?: string;
  description?: string;
  member_count: number;
  online_count: number;
  /** What the space has coming up, soonest first. */
  events?: { title: string; start_at: string; end_at: string; recurrence?: string }[];
}

export interface DiscoverBotCard {
  /** Set when another instance lists this bot; the ids are then that instance's, and it is
   * added as `application_id@origin_domain`. */
  origin_domain?: string;
  application_id: string;
  name: string;
  description?: string;
  icon?: string;
  bot?: DiscoverUser;
  about?: BotAbout;
}

/** A theme someone made. The directory leaves `css` out (only `has_css`); fetching the one
 * theme, the author's own list and the review queue include it. */
export interface DiscoverThemeCard {
  id: string;
  name: string;
  appearance: 'dark' | 'light';
  colors: Record<string, string>;
  has_css: boolean;
  css?: string;
  author?: DiscoverUser;
  updated_at: string;
}

export interface DiscoverEntry extends DiscoverListing {
  space?: DiscoverSpaceCard;
  bot?: DiscoverBotCard;
  theme?: DiscoverThemeCard;
  /** Who applied; present in the review queue only. */
  requested_by_user?: DiscoverUser;
}

export interface ListingInput {
  tagline: string;
  tags: string[];
  /** Left out, the listing keeps whatever it said (a new one is shared). */
  federate?: boolean;
}

export const DISCOVER_TAGLINE_MAX = 140;
export const DISCOVER_TAGS_MAX = 5;

const withQuery = (path: string, q: string) => (q.trim() ? `${path}?q=${encodeURIComponent(q.trim())}` : path);

/** Age-restricted spaces are left out unless asked for, and never given to somebody under 18. */
export function listDiscoverSpaces(ageRestricted = false) {
  return api<DiscoverEntry[]>(`/discover/spaces${ageRestricted ? '?age_restricted=true' : ''}`);
}

export function listDiscoverBots(q = '') {
  return api<DiscoverEntry[]>(withQuery('/discover/bots', q));
}

/** Join a listed space without an invite. A space listed by another instance is addressed
 * as `id@domain`, the same shape an invite code takes when it crosses instances; the reply
 * carries this instance's own id for the space it mirrored. */
export function joinDiscoverSpace(spaceId: string, originDomain?: string) {
  const ref = originDomain ? `${spaceId}@${originDomain}` : spaceId;
  return api<{ id: string; name: string }>(`/discover/spaces/${encodeURIComponent(ref)}/join`, { method: 'POST' });
}

// ---- themes ----

export interface ThemeSubmission {
  name: string;
  appearance: 'dark' | 'light';
  colors: Record<string, string>;
  css: string;
  description: string;
  tags: string[];
}

export function listDiscoverThemes(q = '') {
  return api<DiscoverEntry[]>(withQuery('/discover/themes', q));
}

export function getDiscoverTheme(id: string) {
  return api<DiscoverEntry>(`/discover/themes/${encodeURIComponent(id)}`);
}

export function listMyThemes() {
  return api<DiscoverEntry[]>('/discover/themes/mine');
}

export function submitTheme(input: ThemeSubmission) {
  return api<DiscoverEntry>('/discover/themes', { method: 'POST', json: input });
}

/** Changing the name, colours or CSS sends an approved theme back for review. */
export function updateTheme(id: string, input: ThemeSubmission) {
  return api<DiscoverEntry>(`/discover/themes/${encodeURIComponent(id)}`, { method: 'PUT', json: input });
}

export function deleteTheme(id: string) {
  return api<void>(`/discover/themes/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

// ---- the applicant's side (Manage Space, or the application's owner) ----

export function getSpaceListing(spaceId: string) {
  return api<{ listing: DiscoverListing | null }>(`/spaces/${encodeURIComponent(spaceId)}/discover`).then((r) => r.listing);
}

export function applySpaceListing(spaceId: string, input: ListingInput) {
  return api<DiscoverListing>(`/spaces/${encodeURIComponent(spaceId)}/discover`, { method: 'PUT', json: input });
}

export function withdrawSpaceListing(spaceId: string) {
  return api<void>(`/spaces/${encodeURIComponent(spaceId)}/discover`, { method: 'DELETE' });
}

export function getBotListing(appId: string) {
  return api<{ listing: DiscoverListing | null }>(`/applications/${encodeURIComponent(appId)}/discover`).then((r) => r.listing);
}

export function applyBotListing(appId: string, input: ListingInput) {
  return api<DiscoverListing>(`/applications/${encodeURIComponent(appId)}/discover`, { method: 'PUT', json: input });
}

export function withdrawBotListing(appId: string) {
  return api<void>(`/applications/${encodeURIComponent(appId)}/discover`, { method: 'DELETE' });
}

// ---- instance administrators ----

export function listDiscoverQueue(status: DiscoverStatus) {
  return api<DiscoverEntry[]>(`/instance/discover?status=${status}`);
}

export function reviewDiscoverListing(kind: DiscoverKind, id: string, decision: 'approve' | 'deny', note = '') {
  return api<DiscoverListing>(`/instance/discover/${kind}/${encodeURIComponent(id)}/review`, { method: 'POST', json: { decision, note } });
}

/** Split a comma-separated tag line the way the server stores it. */
export function parseTags(raw: string): string[] {
  const out: string[] = [];
  for (const part of raw.split(',')) {
    const tag = part.trim().replace(/\s+/g, ' ').toLowerCase();
    if (tag && !out.includes(tag)) out.push(tag);
  }
  return out;
}
