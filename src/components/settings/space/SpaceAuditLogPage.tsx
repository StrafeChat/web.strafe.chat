import { Icon } from '../../ui/Icon';
import type { Component } from 'solid-js';
import { createMemo, createSignal, For, onMount, Show } from 'solid-js';
import {
  AUDIT_ACTION_TYPES,
  listSpaceAuditLog,
  type AuditLogEntry,
  type SpaceMember,
  type SpaceRole,
  type SpaceRoom,
  type UserSummary,
} from '../../../api/spaces';
import { Button } from '../../ui/Button';
import { MenuSelect } from '../../ui/MenuSelect';
import { EmptyState } from '../../ui/EmptyState';
import { MessageAvatar } from '../../messageList/MessageAvatar';
import { formatDate, t } from '../../../i18n';

interface Props {
  spaceId: string;
  roles: SpaceRole[];
  rooms: SpaceRoom[];
  members: SpaceMember[];
  onError: (msg: string) => void;
}

const PAGE = 50;

const ACTION_ICON: Record<string, string> = {
  space_update: 'fa-sliders',
  room_create: 'fa-hashtag',
  room_update: 'fa-hashtag',
  room_delete: 'fa-hashtag',
  role_create: 'fa-shield-halved',
  role_update: 'fa-shield-halved',
  role_delete: 'fa-shield-halved',
  member_kick: 'fa-user-minus',
  member_ban_add: 'fa-ban',
  member_ban_remove: 'fa-user-check',
  member_ban_appeal_deny: 'fa-gavel',
  automod_rule_create: 'fa-shield-halved',
  automod_rule_update: 'fa-shield-halved',
  automod_rule_delete: 'fa-shield-halved',
  automod_warn: 'fa-triangle-exclamation',
  automod_block: 'fa-message',
  automod_timeout: 'fa-clock',
  member_note_add: 'fa-note-sticky',
  member_note_delete: 'fa-note-sticky',
  event_create: 'fa-calendar-days',
  event_update: 'fa-calendar-days',
  event_delete: 'fa-calendar-days',
  member_roles_update: 'fa-user-tag',
  member_nick_update: 'fa-signature',
  member_profile_reset: 'fa-eraser',
  bot_add: 'fa-robot',
  command_settings_update: 'fa-robot',
  bot_reports_dismiss: 'fa-flag',
  bot_blocked: 'fa-ban',
  member_blocked: 'fa-ban',
  invite_create: 'fa-link',
  invite_delete: 'fa-link-slash',
  vanity_update: 'fa-signature',
  emoji_create: 'fa-face-smile',
  emoji_update: 'fa-face-smile',
  emoji_delete: 'fa-face-smile',
  override_update: 'fa-lock',
  override_delete: 'fa-lock-open',
  member_timeout: 'fa-clock',
  member_timeout_end: 'fa-clock',
  member_voice_mute: 'fa-microphone-slash',
  member_voice_deafen: 'fa-volume-xmark',
  member_voice_move: 'fa-arrow-right-arrow-left',
  member_voice_disconnect: 'fa-phone-slash',
  member_stage: 'fa-microphone-stage',
  webhook_create: 'fa-plug',
  webhook_update: 'fa-plug',
  webhook_delete: 'fa-plug-circle-xmark',
  webhook_token_reset: 'fa-key',
  bridge_create: 'fa-bridge',
  bridge_update: 'fa-bridge',
  bridge_delete: 'fa-bridge-circle-xmark',
  bridge_puppet_block: 'fa-user-slash',
  bridge_puppet_unblock: 'fa-user-check',
  bridge_consent_update: 'fa-user-shield',
};

const DESTRUCTIVE = new Set([
  'room_delete',
  'event_delete',
  'role_delete',
  'member_kick',
  'member_ban_add',
  'member_timeout',
  'automod_rule_delete',
  'automod_block',
  'automod_timeout',
  'bot_blocked',
  'member_blocked',
  'member_profile_reset',
  'invite_delete',
  'emoji_delete',
  'override_delete',
  'member_voice_disconnect',
  'webhook_delete',
  'bridge_delete',
  'bridge_puppet_block',
]);

/** Most changes are an {old, new} pair; a space-profile reset's is just the list of fields it
 * cleared (`{"fields": ["avatar", "bio"]}`). */
function isChangePair(c: unknown): c is { old?: unknown; new?: unknown } {
  return !!c && typeof c === 'object' && !Array.isArray(c);
}

function fmtValue(v: unknown): string {
  if (v == null || v === '') return '—';
  if (Array.isArray(v)) return v.length ? v.join(', ') : '—';
  if (typeof v === 'boolean') return v ? t('common.enabled') : t('common.disabled');
  return String(v);
}

/** Space settings → Audit log: who changed what, newest first, filterable by action. */
export const SpaceAuditLogPage: Component<Props> = (props) => {
  const [entries, setEntries] = createSignal<AuditLogEntry[]>([]);
  const [users, setUsers] = createSignal<Record<string, UserSummary>>({});
  const [loading, setLoading] = createSignal(true);
  const [more, setMore] = createSignal(false);
  const [action, setAction] = createSignal('');
  const [expanded, setExpanded] = createSignal<Set<string>>(new Set());

  let run = 0;

  async function load(reset: boolean) {
    // Another filter may be picked while a page is on its way: only the last answer counts.
    const mine = ++run;
    setLoading(true);
    props.onError('');
    try {
      const before = reset ? undefined : entries()[entries().length - 1]?.id;
      const page = await listSpaceAuditLog(props.spaceId, { before, limit: PAGE, action: action() || undefined });
      if (mine !== run) return;
      setUsers((prev) => ({ ...prev, ...page.users }));
      setEntries((prev) => (reset ? page.entries : [...prev, ...page.entries]));
      setMore(page.entries.length >= PAGE);
    } catch (e) {
      if (mine === run) props.onError(e instanceof Error ? e.message : t('spaceSettings.audit.loadFailed'));
    } finally {
      if (mine === run) setLoading(false);
    }
  }
  onMount(() => void load(true));

  const rolesById = createMemo(() => new Map(props.roles.map((r) => [r.id, r])));
  const roomsById = createMemo(() => new Map(props.rooms.map((r) => [r.id, r])));
  const membersById = createMemo(() => new Map(props.members.map((m) => [m.id, m])));

  function actorName(e: AuditLogEntry): string {
    return e.user_id === '0' && e.action_type.startsWith('automod_') ? t('spaceSettings.moderation.automodTitle') : userName(e.user_id);
  }

  function userName(id: string): string {
    // What the people who run the instance did names none of them.
    if (id === '0') return t('spaceSettings.audit.instanceAdmins');
    const u = users()[id];
    if (u) return u.display_name || u.username;
    const m = membersById().get(id);
    if (m) return m.display_name || m.username;
    return t('common.someone');
  }

  /** Human label for the entry's target; falls back to names recorded in the change set. */
  function targetLabel(e: AuditLogEntry): string {
    const nameFromChanges = () => {
      const n = e.changes?.name;
      return (n?.new ?? n?.old) as string | undefined;
    };
    switch (e.action_type) {
      // A bridged person has no account here, only the name they went by.
      case 'automod_warn':
      case 'automod_block':
      case 'automod_timeout':
        return (e.changes?.puppet?.new as string | undefined) ?? userName(e.target_id);
      case 'member_kick':
      case 'member_ban_add':
      case 'member_ban_remove':
      case 'member_ban_appeal_deny':
      case 'member_timeout':
      case 'member_timeout_end':
      case 'member_note_add':
      case 'member_note_delete':
      case 'member_roles_update':
      case 'member_nick_update':
      case 'member_profile_reset':
      case 'bot_add':
      case 'command_settings_update':
      case 'bot_reports_dismiss':
      case 'bot_blocked':
      case 'member_blocked':
      case 'member_voice_mute':
      case 'member_voice_deafen':
      case 'member_voice_move':
      case 'member_voice_disconnect':
      case 'member_stage':
        return userName(e.target_id);
      case 'role_create':
      case 'role_update':
      case 'role_delete':
        return rolesById().get(e.target_id)?.name ?? nameFromChanges() ?? e.target_id;
      case 'room_create':
      case 'room_update':
      case 'room_delete': {
        const r = roomsById().get(e.target_id);
        const n = r?.name ?? nameFromChanges();
        return n ? (r?.type === 5 ? n : `#${n}`) : e.target_id;
      }
      case 'emoji_create':
      case 'emoji_update':
      case 'emoji_delete':
        return nameFromChanges() ? `:${nameFromChanges()}:` : e.target_id;
      case 'override_update':
      case 'override_delete': {
        const [roomId, kind, subject] = e.target_id.split(':');
        const room = roomsById().get(roomId ?? '');
        const who = kind === 'role' ? rolesById().get(subject ?? '')?.name ?? subject : userName(subject ?? '');
        return `${who} · #${room?.name ?? roomId}`;
      }
      case 'space_update':
      case 'vanity_update':
      case 'bridge_consent_update':
        return t('space.thisSpace');
      // A webhook's or bridge's name is in the change set (they may be gone by now).
      case 'webhook_create':
      case 'webhook_update':
      case 'webhook_delete':
      case 'webhook_token_reset':
      case 'automod_rule_create':
      case 'automod_rule_update':
      case 'automod_rule_delete':
      case 'bridge_create':
      case 'bridge_update':
      case 'bridge_delete':
        return nameFromChanges() ?? e.target_id;
      // An event's title is always in the change set.
      case 'event_create':
      case 'event_update':
      case 'event_delete': {
        const title = e.changes?.title;
        return ((title?.new ?? title?.old) as string | undefined) ?? e.target_id;
      }
      // The bridged person, by the name the block recorded (never their id on the platform).
      case 'bridge_puppet_block':
      case 'bridge_puppet_unblock':
        return nameFromChanges() ?? t('bridges.audit.bridgedUser');
      default:
        return e.target_id;
    }
  }

  function sentence(e: AuditLogEntry): string {
    const until = e.changes?.until?.new;
    const names = { actor: actorName(e), target: targetLabel(e), until: prettyChange('until', until) };
    if (e.action_type === 'member_ban_add' && until) return t('spaceSettings.audit.tempBan', names);
    // The reset's sentence also exists as spaceSettings.audit.memberProfileReset (the key
    // mobile reads too); either one beats showing the raw action id.
    const fallback =
      e.action_type === 'member_profile_reset'
        ? t('spaceSettings.audit.memberProfileReset', { ...names, defaultValue: e.action_type })
        : e.action_type;
    return t(`spaceSettings.audit.actions.${e.action_type}`, { ...names, defaultValue: fallback });
  }

  function changeLabel(key: string): string {
    return t(`spaceSettings.audit.fields.${key}`, { defaultValue: key.replace(/_/g, ' ') });
  }

  function prettyChange(key: string, v: unknown): string {
    if (key === 'roles' && Array.isArray(v)) return v.map((rid) => rolesById().get(String(rid))?.name ?? String(rid)).join(', ') || '—';
    // A profile reset names the fields it cleared (avatar, about_me...): show them as fields.
    if (key === 'fields' && Array.isArray(v)) return v.map((f) => changeLabel(String(f))).join(', ') || '—';
    if ((key === 'system_room_id' || key === 'afk_room_id' || key === 'widget_room_id' || key === 'room_id') && typeof v === 'string' && v) {
      return `#${roomsById().get(v)?.name ?? v}`;
    }
    if ((key === 'start_at' || key === 'end_at' || key === 'until') && typeof v === 'string' && v) return formatDate(v, { dateStyle: 'medium', timeStyle: 'short' });
    if (key === 'recurrence') return t(v ? 'events.weekly' : 'events.once');
    if (key === 'appeal' && (v === 'open' || v === 'accepted')) return t(`spaceSettings.bans.appealState.${v}`);
    if (key === 'default_message_notifications') return v === 1 ? t('spaceSettings.system.notifMentions') : t('spaceSettings.system.notifAll');
    if (key === 'federation_policy' && typeof v === 'number') return t(`joinPolicy.short.${['anyone', 'localOnly', 'listed'][v] ?? 'localOnly'}`);
    if (key === 'retention_days' && typeof v === 'number') return v > 0 ? t('retention.days', { count: v }) : t(v < 0 ? 'retention.never' : 'retention.notSet');
    if (key === 'afk_timeout' && typeof v === 'number') return t('spaceSettings.system.minutes', { count: v / 60 });
    return fmtValue(v);
  }

  function toggle(id: string) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  return (
    <div class="space-y-4">
      <div class="flex flex-col gap-3 sm:flex-row sm:items-end">
        <div class="sm:w-72">
          <MenuSelect
            label={t('spaceSettings.audit.filter')}
            value={action()}
            options={[
              { value: '', label: t('spaceSettings.audit.allActions') },
              ...AUDIT_ACTION_TYPES.map((a) => ({ value: a, label: t(`spaceSettings.audit.names.${a}`) })),
            ]}
            onValueChange={(v) => {
              setAction(v);
              void load(true);
            }}
          />
        </div>
        <Button size="sm" variant="ghost" class="sm:ms-auto" onClick={() => void load(true)} disabled={loading()}>
          <Icon class="fa-solid fa-rotate text-xs" aria-hidden="true" />
          {t('common.retry')}
        </Button>
      </div>

      <Show when={entries().length > 0} fallback={loading() ? <p class="text-sm text-muted-foreground">{t('common.loading')}</p> : <EmptyState icon="fa-solid fa-clipboard-list" body={t('spaceSettings.audit.none')} />}>
        <ol class="divide-y divide-border/50 rounded-xl border border-border/70 bg-card/10">
          <For each={entries()}>
            {(e) => {
              const actor = () => users()[e.user_id];
              const hasChanges = () => !!e.changes && Object.keys(e.changes).length > 0;
              const open = () => expanded().has(e.id);
              return (
                <li>
                  <div class="flex items-start gap-3 px-3 py-2.5">
                    <div class="relative shrink-0">
                      <MessageAvatar name={actorName(e)} avatar={actor()?.avatar} user={actor() ?? e.user_id} class="size-9 text-[13px]" />
                      <span
                        class={`absolute -bottom-1 -end-1 flex size-5 items-center justify-center rounded-full border border-background text-[9px] ${
                          DESTRUCTIVE.has(e.action_type) ? 'bg-destructive text-white' : 'bg-muted text-foreground'
                        }`}
                        aria-hidden="true"
                      >
                        <Icon class={`fa-solid ${ACTION_ICON[e.action_type] ?? 'fa-pen'}`} />
                      </span>
                    </div>
                    <div class="min-w-0 flex-1">
                      <p class="text-sm text-foreground">{sentence(e)}</p>
                      <p class="mt-0.5 text-xs text-muted-foreground">
                        {formatDate(e.created_at, { dateStyle: 'medium', timeStyle: 'short' })}
                        <Show when={e.reason}>
                          {' '}
                          · {t('spaceSettings.audit.reason')}: <span class="text-foreground/90">{e.reason}</span>
                        </Show>
                      </p>
                      <Show when={open() && hasChanges()}>
                        <dl class="mt-2 space-y-1 rounded-lg border border-border/60 bg-background/40 px-3 py-2 text-xs">
                          <For each={Object.entries(e.changes!)}>
                            {([key, c]) => (
                              <div class="flex flex-wrap items-baseline gap-x-2">
                                <dt class="font-medium text-muted-foreground">{changeLabel(key)}</dt>
                                <dd class="text-foreground">
                                  <Show when={isChangePair(c) ? c : undefined} fallback={prettyChange(key, c)}>
                                    {(pair) => (
                                      <>
                                        <Show when={pair().old !== undefined}>
                                          <span class="line-through opacity-60">{prettyChange(key, pair().old)}</span>
                                          <span class="mx-1.5 text-muted-foreground">→</span>
                                        </Show>
                                        {prettyChange(key, pair().new)}
                                      </>
                                    )}
                                  </Show>
                                </dd>
                              </div>
                            )}
                          </For>
                        </dl>
                      </Show>
                    </div>
                    <Show when={hasChanges()}>
                      <button
                        type="button"
                        class="shrink-0 rounded-md p-1.5 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        aria-expanded={open()}
                        aria-label={t('spaceSettings.audit.toggleDetails')}
                        onClick={() => toggle(e.id)}
                      >
                        <Icon class={`fa-solid fa-chevron-${open() ? 'up' : 'down'}`} aria-hidden="true" />
                      </button>
                    </Show>
                  </div>
                </li>
              );
            }}
          </For>
        </ol>
        <Show when={more()}>
          <div class="flex justify-center">
            <Button variant="outline" size="sm" onClick={() => void load(false)} loading={loading()}>
              {t('spaceSettings.audit.loadMore')}
            </Button>
          </div>
        </Show>
      </Show>
    </div>
  );
};
