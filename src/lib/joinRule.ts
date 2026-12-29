import { FEDERATION_ANYONE, FEDERATION_LISTED, type SpaceJoinPolicy } from '../api/spaces';
import { currentLanguage, t } from '../i18n';

/** Domains named before the rest are only counted. */
const NAMED = 3;

/** Which instances' accounts a space lets in, as a line of text. Empty when anyone may join, or
 * when `host`, the instance hosting it, does not federate. */
export function joinRule(space: SpaceJoinPolicy, host: string): string {
  if (!host || (space.federation_policy ?? FEDERATION_ANYONE) === FEDERATION_ANYONE) return '';
  const all = [host, ...(space.federation_policy === FEDERATION_LISTED ? (space.federation_instances ?? []) : [])];
  // Counting one is longer than naming it.
  const names = all.length > NAMED + 1 ? [...all.slice(0, NAMED), t('joinPolicy.others', { count: all.length - NAMED })] : all;
  return t('joinPolicy.rule', { instances: new Intl.ListFormat(currentLanguage(), { type: 'conjunction' }).format(names) });
}

/** Whether the space lets in accounts of `domain`, as the server decides it. */
export function letsIn(space: SpaceJoinPolicy, host: string, domain: string): boolean {
  if (domain === host || (space.federation_policy ?? FEDERATION_ANYONE) === FEDERATION_ANYONE) return true;
  return space.federation_policy === FEDERATION_LISTED && !!space.federation_instances?.includes(domain);
}
