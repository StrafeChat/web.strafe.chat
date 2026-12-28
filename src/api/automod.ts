import { api } from './client';

/** A space's own rule on words or links. Only its managers see it. */
export interface AutomodRule {
  id: string;
  name: string;
  enabled: boolean;
  kind: 'words' | 'links';
  entries: string[];
  /** Links: every link but these breaks the rule. */
  allow_only?: boolean;
  action: 'warn' | 'block' | 'timeout';
  /** Seconds, with the `timeout` action. */
  timeout?: number;
  notice?: string;
  exempt_roles?: string[];
  exempt_rooms?: string[];
}

export type AutomodRuleInput = Omit<AutomodRule, 'id'>;

/** On the answer to a send or an edit: it broke a rule and went out all the same. */
export interface AutomodWarning {
  rule: string;
  notice?: string;
}

/** The server's limits (equinox internal/automod). */
export const AUTOMOD_MAX_RULES = 10;
export const AUTOMOD_MAX_ENTRIES = 500;
export const AUTOMOD_MAX_NAME = 60;
export const AUTOMOD_MAX_NOTICE = 300;

const path = (spaceId: string) => `/spaces/${spaceId}/automod/rules`;

/** All of these require Manage Space (or owner). */
export function listAutomodRules(spaceId: string) {
  return api<AutomodRule[]>(path(spaceId));
}

export function createAutomodRule(spaceId: string, rule: AutomodRuleInput) {
  return api<AutomodRule>(path(spaceId), { method: 'POST', json: rule });
}

export function replaceAutomodRule(spaceId: string, id: string, rule: AutomodRuleInput) {
  return api<AutomodRule>(`${path(spaceId)}/${id}`, { method: 'PUT', json: rule });
}

export function deleteAutomodRule(spaceId: string, id: string) {
  return api<void>(`${path(spaceId)}/${id}`, { method: 'DELETE' });
}
