import { Icon } from '../../ui/Icon';
import type { Component, JSX } from 'solid-js';
import { createSignal, For, onMount, Show } from 'solid-js';
import {
  AUTOMOD_DEFAULT_MENTION_LIMIT,
  AUTOMOD_INVITE_LINKS,
  AUTOMOD_MASS_MENTIONS,
  AUTOMOD_MAX_MENTION_LIMIT,
  AUTOMOD_REPEATED_MESSAGES,
  VERIFICATION_LEVELS,
  patchSpace,
  type PatchSpaceInput,
  type Space,
  type SpaceRole,
  type SpaceRoom,
} from '../../../api/spaces';
import { addOrUpdateSpace } from '../../../stores/spaces';
import { setSpaceBridgeConsentMode } from '../../../api/bridges';
import { ensureSpaceBridgeConsent, setSpaceModeLocal, spaceBridgeConsentMode } from '../../../stores/bridges';
import { translateCaughtApiError } from '../../../lib/formatApiError';
import { BRIDGES_LEARN_MORE } from '../../../lib/bridgePlatforms';
import { Input } from '../../ui/Input';
import { Toggle } from '../../ui/Toggle';
import { settingsGroupFrame, settingsRowIcon, settingsRowShell, settingsSectionTitle } from '../settingsChrome';
import { auth } from '../../../stores/auth';
import { t } from '../../../i18n';
import { AutomodRules } from './AutomodRules';
import { JoinPolicy } from './JoinPolicy';
import { instance } from '../../../stores/instance';
import { confirmDialog } from '../../../stores/confirmDialog';
import { EDIT_HISTORY_DAYS } from '../../../stores/editHistory';
import { confirmRetention, retentionOptions } from '../../../stores/retention';
import { MenuSelect } from '../../ui/MenuSelect';

interface Props {
  spaceId: string;
  space: Space | undefined;
  roles: SpaceRole[];
  rooms: SpaceRoom[];
  canManage: boolean;
  canKick: boolean;
  onError: (msg: string) => void;
}

const Row: Component<{ icon: string; title: string; description: string; control: JSX.Element }> = (props) => (
  <div class={settingsRowShell}>
    <div class={settingsRowIcon}>
      <Icon class={`fa-solid ${props.icon} text-sm`} aria-hidden="true" />
    </div>
    <div class="min-w-0 flex-1">
      <p class="text-[15px] font-semibold text-foreground">{props.title}</p>
      <p class="mt-0.5 text-xs leading-snug text-muted-foreground">{props.description}</p>
    </div>
    <div class="shrink-0">{props.control}</div>
  </div>
);

const LEVEL_KEYS = ['none', 'low', 'medium', 'high'] as const;

/**
 * Space settings → Moderation: the verification level (what a member with no role must
 * satisfy before they can talk - raid protection), whose accounts may join, whether it is for adults only, whether earlier versions of messages are kept and old messages deleted, the light automod rules, and whether the
 * space's bridges copy everyone who has not opted out or only those who opted in (spec 5.9).
 * Every control saves on change; the space in the store is replaced with the server's copy.
 */
export const SpaceModerationPage: Component<Props> = (props) => {
  const [busy, setBusy] = createSignal(false);
  const flags = () => props.space?.automod_flags ?? 0;
  const level = () => props.space?.verification_level ?? 0;
  const mentionLimit = () => props.space?.automod_mention_limit || AUTOMOD_DEFAULT_MENTION_LIMIT;
  const [limitDraft, setLimitDraft] = createSignal<string | null>(null);

  async function patch(body: PatchSpaceInput) {
    if (!props.canManage || busy()) return;
    setBusy(true);
    props.onError('');
    try {
      addOrUpdateSpace(await patchSpace(props.spaceId, body));
    } catch (e) {
      props.onError(translateCaughtApiError(e, t).join(' ') || t('common.saveFailed'));
    } finally {
      setBusy(false);
    }
  }

  // Turning it off deletes what was kept, which nothing brings back.
  async function setEditHistory(on: boolean) {
    if (!on && !(await confirmDialog({ title: t('editHistory.offTitle'), body: t('editHistory.offBody'), confirmLabel: t('editHistory.offConfirm'), tone: 'danger' }))) return;
    await patch({ edit_history: on });
  }

  const retention = () => props.space?.retention_days ?? 0;
  async function setRetention(days: number) {
    if (days !== retention() && (await confirmRetention(retention(), days))) await patch({ retention_days: days });
  }

  function setFlag(bit: number, on: boolean) {
    void patch({ automod_flags: on ? flags() | bit : flags() & ~bit });
  }

  // The space object may not say its bridge mode; the member's consent read does.
  onMount(() => void ensureSpaceBridgeConsent(props.spaceId));
  const optIn = () => spaceBridgeConsentMode(props.spaceId) === 'optin';

  async function setOptIn(on: boolean) {
    if (!props.canManage || busy()) return;
    setBusy(true);
    props.onError('');
    try {
      const mode = on ? 'optin' : 'optout';
      await setSpaceBridgeConsentMode(props.spaceId, mode);
      setSpaceModeLocal(props.spaceId, mode);
    } catch (e) {
      props.onError(translateCaughtApiError(e, t).join(' ') || t('common.saveFailed'));
    } finally {
      setBusy(false);
    }
  }

  function commitLimit() {
    const raw = limitDraft();
    setLimitDraft(null);
    if (raw === null) return;
    const n = Number.parseInt(raw, 10);
    if (!Number.isFinite(n) || n < 1 || n > AUTOMOD_MAX_MENTION_LIMIT || n === mentionLimit()) return;
    void patch({ automod_mention_limit: n });
  }

  return (
    <div class="max-w-2xl space-y-8">
      <section class="space-y-3">
        <h3 class={settingsSectionTitle}>{t('spaceSettings.moderation.verificationTitle')}</h3>
        <p class="text-xs text-muted-foreground">{t('spaceSettings.moderation.verificationHint')}</p>
        <div class="space-y-1.5" role="radiogroup" aria-label={t('spaceSettings.moderation.verificationTitle')}>
          <For each={VERIFICATION_LEVELS}>
            {(lvl) => {
              const on = () => level() === lvl;
              return (
                <button
                  type="button"
                  role="radio"
                  aria-checked={on()}
                  disabled={!props.canManage || busy()}
                  class={`${settingsRowShell} w-full text-start transition-colors ${on() ? 'ring-1 ring-inset ring-primary/50' : ''} disabled:opacity-60`}
                  onClick={() => {
                    if (!on()) void patch({ verification_level: lvl });
                  }}
                >
                  <div class={`${settingsRowIcon} ${on() ? 'text-primary' : ''}`}>
                    <Icon class={`fa-solid ${on() ? 'fa-circle-dot' : 'fa-circle'} text-sm`} aria-hidden="true" />
                  </div>
                  <div class="min-w-0 flex-1">
                    <p class="text-[15px] font-semibold text-foreground">{t(`spaceSettings.moderation.levels.${LEVEL_KEYS[lvl]}.title`)}</p>
                    <p class="mt-0.5 text-xs leading-snug text-muted-foreground">
                      {t(`spaceSettings.moderation.levels.${LEVEL_KEYS[lvl]}.description`)}
                    </p>
                  </div>
                </button>
              );
            }}
          </For>
        </div>
      </section>

      <Show when={props.space?.federation?.origin_domain || instance.domain}>
        {(host) => <JoinPolicy spaceId={props.spaceId} space={props.space} host={host()} canManage={props.canManage} canKick={props.canKick} onError={props.onError} />}
      </Show>

      <Show when={instance.ageRestricted || props.space?.age_restricted}>
        <section class="space-y-3" data-space-age>
          <h3 class={settingsSectionTitle}>{t('ageRestricted.title')}</h3>
          <div class={settingsGroupFrame}>
            <Row
              icon="fa-shield-halved"
              title={t('ageRestricted.spaceTitle')}
              description={auth.user?.underage ? t('ageRestricted.adultsOnly') : t('ageRestricted.spaceHint')}
              control={
                <Toggle
                  checked={props.space?.age_restricted === true}
                  disabled={!props.canManage || busy() || auth.user?.underage === true}
                  label={t('ageRestricted.spaceTitle')}
                  onChange={(on) => void patch({ age_restricted: on })}
                />
              }
            />
          </div>
        </section>
      </Show>

      <section class="space-y-3" data-space-edit-history>
        <h3 class={settingsSectionTitle}>{t('editHistory.settingTitle')}</h3>
        <div class={settingsGroupFrame}>
          <Row
            icon="fa-clock-rotate-left"
            title={t('editHistory.setting')}
            description={t('editHistory.settingHint', { days: EDIT_HISTORY_DAYS })}
            control={
              <Toggle
                checked={props.space?.edit_history === true}
                disabled={!props.canManage || busy()}
                label={t('editHistory.setting')}
                onChange={(on) => void setEditHistory(on)}
              />
            }
          />
        </div>
      </section>

      <section class="space-y-3" data-space-retention>
        <h3 class={settingsSectionTitle}>{t('retention.settingTitle')}</h3>
        <div class={settingsGroupFrame}>
          <Row
            icon="fa-hourglass-half"
            title={t('retention.setting')}
            description={t('retention.spaceHint')}
            control={
              <div class="w-32">
                <MenuSelect
                  ariaLabel={t('retention.setting')}
                  value={String(retention())}
                  options={[{ value: '0', label: t('retention.never') }, ...retentionOptions(retention())]}
                  onValueChange={(v) => void setRetention(Number(v))}
                  disabled={!props.canManage || busy()}
                />
              </div>
            }
          />
        </div>
      </section>

      <section class="space-y-3">
        <h3 class={settingsSectionTitle}>{t('spaceSettings.moderation.automodTitle')}</h3>
        <p class="text-xs text-muted-foreground">{t('spaceSettings.moderation.automodHint')}</p>
        <div class={`${settingsGroupFrame} space-y-1.5`}>
          <Row
            icon="fa-repeat"
            title={t('spaceSettings.moderation.repeated.title')}
            description={t('spaceSettings.moderation.repeated.description')}
            control={
              <Toggle
                checked={(flags() & AUTOMOD_REPEATED_MESSAGES) !== 0}
                disabled={!props.canManage || busy()}
                label={t('spaceSettings.moderation.repeated.title')}
                onChange={(on) => setFlag(AUTOMOD_REPEATED_MESSAGES, on)}
              />
            }
          />
          <Row
            icon="fa-link-slash"
            title={t('spaceSettings.moderation.invites.title')}
            description={t('spaceSettings.moderation.invites.description')}
            control={
              <Toggle
                checked={(flags() & AUTOMOD_INVITE_LINKS) !== 0}
                disabled={!props.canManage || busy()}
                label={t('spaceSettings.moderation.invites.title')}
                onChange={(on) => setFlag(AUTOMOD_INVITE_LINKS, on)}
              />
            }
          />
          <Row
            icon="fa-at"
            title={t('spaceSettings.moderation.mentions.title')}
            description={t('spaceSettings.moderation.mentions.description')}
            control={
              <Toggle
                checked={(flags() & AUTOMOD_MASS_MENTIONS) !== 0}
                disabled={!props.canManage || busy()}
                label={t('spaceSettings.moderation.mentions.title')}
                onChange={(on) => setFlag(AUTOMOD_MASS_MENTIONS, on)}
              />
            }
          />
          <Show when={(flags() & AUTOMOD_MASS_MENTIONS) !== 0}>
            <div class="px-3 pb-2 pt-1">
              <Input
                type="number"
                inputMode="numeric"
                min={1}
                max={AUTOMOD_MAX_MENTION_LIMIT}
                label={t('spaceSettings.moderation.mentions.limit')}
                value={limitDraft() ?? String(mentionLimit())}
                disabled={!props.canManage || busy()}
                onInput={(e) => setLimitDraft(e.currentTarget.value)}
                onBlur={commitLimit}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    commitLimit();
                  }
                }}
              />
              <p class="mt-1 text-xs text-muted-foreground">{t('spaceSettings.moderation.mentions.limitHint', { max: String(AUTOMOD_MAX_MENTION_LIMIT) })}</p>
            </div>
          </Show>
        </div>
      </section>

      <Show when={props.canManage}>
        <AutomodRules spaceId={props.spaceId} roles={props.roles} rooms={props.rooms} onError={props.onError} />
      </Show>

      <section class="space-y-3" data-space-bridge-mode>
        <h3 class={settingsSectionTitle}>{t('spaceSettings.moderation.bridges.title')}</h3>
        <p class="text-xs text-muted-foreground">
          {t('spaceSettings.moderation.bridges.hint')}{' '}
          <a href={BRIDGES_LEARN_MORE} target="_blank" rel="noopener" class="font-medium text-primary hover:underline">
            {t('bridges.learnMore')}
          </a>
        </p>
        <div class={settingsGroupFrame}>
          <Row
            icon="fa-bridge"
            title={t('spaceSettings.moderation.bridges.optIn')}
            description={optIn() ? t('spaceSettings.moderation.bridges.optInOn') : t('spaceSettings.moderation.bridges.optInOff')}
            control={
              <Toggle
                checked={optIn()}
                disabled={!props.canManage || busy()}
                label={t('spaceSettings.moderation.bridges.optIn')}
                onChange={(on) => void setOptIn(on)}
              />
            }
          />
        </div>
      </section>
    </div>
  );
};
