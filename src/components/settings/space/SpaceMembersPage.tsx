import { Icon } from '../../ui/Icon';
import type { Component } from 'solid-js';
import { createEffect, createMemo, createSignal, For, onMount, Show } from 'solid-js';
import { kickSpaceMember, type Space, type SpaceMember, type SpaceRole } from '../../../api/spaces';
import {
  memberCanEditNickname,
  memberCanManageNicknames,
  memberCanResetSpaceProfile,
  memberHighestRolePosition,
  spaceRoleColorHex,
} from '../../../lib/spacePermissions';
import { compareRolesHighestFirst, customRolesHighestFirst } from '../../../lib/roleOrder';
import { hasResettableSpaceProfile, resolveProfile } from '../../../lib/spaceProfile';
import { canBeTimedOut, confirmResetSpaceProfile, timeoutItem } from '../../../lib/userContextMenu';
import { openNicknameDialog } from '../../../stores/nicknameDialog';
import { presence, isVisibleStatus } from '../../../stores/presence';
import { confirmDialog } from '../../../stores/confirmDialog';
import { loadModNoteCounts, modNoteCount, setModNotesRequest } from '../../../stores/modNotes';
import { canTimeOutIn, loadTimeouts } from '../../../stores/timeouts';
import { ModNotesButton } from '../../ModNotesDialog';
import { TimeoutMark } from '../../TimeoutDialog';
import { showContextMenu, type ContextMenuItem } from '../../../stores/contextMenu';
import { IconButton } from '../../ui/IconButton';
import { SearchInput } from '../../ui/SearchInput';
import { MenuSelect } from '../../ui/MenuSelect';
import { UserCell } from '../../ui/UserCell';
import { EmptyState } from '../../ui/EmptyState';
import { BanMemberDialog } from './BanMemberDialog';
import { EditMemberRolesDialog } from './EditMemberRolesDialog';
import { appTable, appTableCell, appTableFrame, appTableHeadCell, appTableRow } from '../../../theme/appChrome';
import { formatDate, t } from '../../../i18n';

type SortKey = 'joined_desc' | 'joined_asc' | 'name';

interface Props {
  spaceId: string;
  space: Space | undefined;
  members: SpaceMember[];
  roles: SpaceRole[];
  viewerId: string | undefined;
  canKick: boolean;
  canBan: boolean;
  canManageRoles: boolean;
  onMembersUpdated: () => void;
  onError: (msg: string) => void;
}

const EVERYONE = '@everyone';

/** Space settings → Members: every member in a sortable, searchable table with moderation actions. */
export const SpaceMembersPage: Component<Props> = (props) => {
  const [query, setQuery] = createSignal('');
  const [roleFilter, setRoleFilter] = createSignal('');
  const [sort, setSort] = createSignal<SortKey>('joined_desc');
  const [banTarget, setBanTarget] = createSignal<{ id: string; name: string } | null>(null);
  const [rolesTarget, setRolesTarget] = createSignal<SpaceMember | null>(null);
  const [busyId, setBusyId] = createSignal('');

  onMount(() => {
    if (props.canKick || props.canBan) loadModNoteCounts(props.spaceId);
  });
  const canTimeOut = createMemo(() => canTimeOutIn(props.spaceId));
  createEffect(() => {
    if (canTimeOut()) loadTimeouts(props.spaceId);
  });

  const rolesById = createMemo(() => new Map(props.roles.map((r) => [r.id, r])));
  const everyoneId = () => props.space?.everyone_role_id ?? props.roles.find((r) => r.name === EVERYONE)?.id;
  const isOwner = (id: string) => props.space?.owner_id === id;
  const viewerHighest = createMemo(() => {
    const me = props.viewerId;
    if (!me) return -1;
    if (isOwner(me)) return Number.POSITIVE_INFINITY;
    const mine = props.members.find((m) => m.id === me);
    return memberHighestRolePosition(everyoneId(), props.roles, mine);
  });

  // Names here are the members' names in this space: a nickname when one is set, with the
  // handle (and, under a nickname, the global name) beside it so a moderator always knows who.
  const memberName = (m: SpaceMember) => resolveProfile(m, m, m.username).name;
  const viewerRow = createMemo(() => {
    const me = props.viewerId;
    return me ? (props.members.find((m) => m.id === me) ?? { id: me }) : undefined;
  });
  const canManageNicknames = createMemo(() =>
    memberCanManageNicknames(props.space, props.roles, viewerRow(), props.viewerId)
  );
  /** Change Nickname is offered on your own row when the space lets you change yours, and on
   * others' when you hold Manage Nicknames; memberCanEditNickname then decides whether it is
   * enabled (the hierarchy and owner rules, as the server applies them). */
  const offersNickname = (m: SpaceMember) =>
    m.id === props.viewerId ? memberCanEditNickname(props.space, props.roles, viewerRow(), m) : canManageNicknames();
  const canResetProfile = (m: SpaceMember) =>
    memberCanResetSpaceProfile(props.space, props.roles, viewerRow(), m) && hasResettableSpaceProfile(m, { ignoreNick: true });
  const customRolesOf = (m: SpaceMember) =>
    (m.roles ?? [])
      .filter((rid) => rid !== everyoneId())
      .map((rid) => rolesById().get(rid))
      .filter((r): r is SpaceRole => !!r)
      .sort(compareRolesHighestFirst);
  /** The role filter lists roles as the hierarchy runs, highest first. */
  const filterRoles = createMemo(() => customRolesHighestFirst(props.roles, everyoneId()));

  const filtered = createMemo(() => {
    const q = query().trim().toLowerCase();
    const rf = roleFilter();
    let list = props.members.filter((m) => {
      if (rf && !(m.roles ?? []).includes(rf)) return false;
      if (!q) return true;
      return (
        memberName(m).toLowerCase().includes(q) ||
        (m.display_name ?? '').toLowerCase().includes(q) ||
        m.username.toLowerCase().includes(q) ||
        m.id === q
      );
    });
    const joined = (m: SpaceMember) => (m.joined_at ? new Date(m.joined_at).getTime() : 0);
    switch (sort()) {
      case 'joined_asc':
        list = [...list].sort((a, b) => joined(a) - joined(b));
        break;
      case 'name': {
        const names = new Map(list.map((m) => [m.id, memberName(m)]));
        list = [...list].sort((a, b) =>
          (names.get(a.id) ?? '').localeCompare(names.get(b.id) ?? '', undefined, { sensitivity: 'base' })
        );
        break;
      }
      default:
        list = [...list].sort((a, b) => joined(b) - joined(a));
    }
    return list;
  });

  /** Kick / ban: never yourself, never the owner, and the target must rank below you. */
  function canModerate(m: SpaceMember): boolean {
    if (isOwner(m.id) || m.id === props.viewerId) return false;
    if (props.viewerId && isOwner(props.viewerId)) return true;
    return memberHighestRolePosition(everyoneId(), props.roles, m) < viewerHighest();
  }

  /**
   * Role editing is a separate question from moderation, and Discord's answer: Manage Roles is
   * enough on anyone - yourself, the owner, a member ranked above you - because what decides is
   * each role's position, not the member's rank. The dialog locks the roles at or above your own
   * highest (and bot roles), which you can neither hand out nor take away.
   */
  const canEditRoles = () => props.canManageRoles;

  async function kick(m: SpaceMember) {
    const ok = await confirmDialog({
      title: t('room.members.kick'),
      body: t('spaceSettings.members.kickBody', { name: memberName(m) }),
      confirmLabel: t('room.members.kick'),
      tone: 'danger',
      icon: 'fa-solid fa-user-minus',
    });
    if (!ok) return;
    setBusyId(m.id);
    props.onError('');
    try {
      await kickSpaceMember(props.spaceId, m.id);
      props.onMembersUpdated();
    } catch (e) {
      props.onError(e instanceof Error ? e.message : t('spaceSettings.members.kickFailed'));
    } finally {
      setBusyId('');
    }
  }

  function openMenu(e: MouseEvent, m: SpaceMember) {
    const items: ContextMenuItem[] = [];
    const mod = canModerate(m);
    if (canEditRoles()) {
      items.push({
        label: t('spaceSettings.members.editRoles'),
        icon: 'fa-solid fa-shield-halved',
        onClick: () => setRolesTarget(m),
      });
    }
    if (offersNickname(m)) {
      items.push({
        label: t('spaceProfile.changeNickname'),
        icon: 'fa-solid fa-pen',
        disabled: !memberCanEditNickname(props.space, props.roles, viewerRow(), m),
        onClick: () => openNicknameDialog({ spaceId: props.spaceId, userId: m.id }),
      });
    }
    // Only when there is something to clear and you may clear it (Manage Nicknames, ranked
    // above them); the nickname is left alone, it has its own action.
    if (canResetProfile(m)) {
      items.push({
        label: t('contextMenu.resetSpaceProfile'),
        icon: 'fa-solid fa-eraser',
        danger: true,
        onClick: () => {
          props.onError('');
          void confirmResetSpaceProfile(props.spaceId, m.id, props.onError);
        },
      });
    }
    if (props.canKick || props.canBan) {
      items.push({ label: t('modNotes.title'), icon: 'fa-solid fa-note-sticky', disabled: !mod, onClick: () => setModNotesRequest({ spaceId: props.spaceId, userId: m.id }) });
    }
    if (canTimeOut() && canBeTimedOut(m.roles, props.roles)) items.push({ ...timeoutItem(props.spaceId, m.id), disabled: !mod });
    if (props.canKick) items.push({ label: t('room.members.kick'), icon: 'fa-solid fa-user-minus', danger: true, disabled: !mod, onClick: () => void kick(m) });
    if (props.canBan) items.push({ label: t('room.members.ban'), icon: 'fa-solid fa-ban', danger: true, disabled: !mod, onClick: () => setBanTarget({ id: m.id, name: memberName(m) }) });
    if (items.length === 0) return;
    showContextMenu(e, items);
  }

  const hasActions = () =>
    canTimeOut() ||
    props.canKick ||
    props.canBan ||
    props.canManageRoles ||
    canManageNicknames() ||
    memberCanEditNickname(props.space, props.roles, viewerRow(), viewerRow());
  /** Whether this row's menu would hold anything at all. */
  const hasMenu = (m: SpaceMember) =>
    canTimeOut() ||
    canEditRoles() ||
    props.canKick ||
    props.canBan ||
    offersNickname(m) ||
    canResetProfile(m);

  return (
    <div class="space-y-4">
      <div class="flex flex-col gap-3 md:flex-row md:items-end">
        <SearchInput
          size="md"
          value={query()}
          onValueChange={setQuery}
          placeholder={t('spaceSettings.members.search')}
          aria-label={t('spaceSettings.members.search')}
          wrapperClass="flex-1"
        />
        <div class="grid grid-cols-2 gap-3 md:w-[26rem]">
          <MenuSelect
            value={roleFilter()}
            options={[
              { value: '', label: t('spaceSettings.members.allRoles') },
              ...filterRoles().map((r) => ({ value: r.id, label: r.name })),
            ]}
            onValueChange={setRoleFilter}
            ariaLabel={t('spaceSettings.members.filterRole')}
          />
          <MenuSelect
            value={sort()}
            options={[
              { value: 'joined_desc', label: t('spaceSettings.members.sortNewest') },
              { value: 'joined_asc', label: t('spaceSettings.members.sortOldest') },
              { value: 'name', label: t('spaceSettings.members.sortName') },
            ]}
            onValueChange={(v) => setSort(v as SortKey)}
            ariaLabel={t('spaceSettings.members.sort')}
          />
        </div>
      </div>
      <p class="text-xs text-muted-foreground">{t('spaceSettings.members.showing', { shown: filtered().length, total: props.members.length })}</p>

      <Show when={filtered().length > 0} fallback={<EmptyState icon="fa-solid fa-user-group" body={t('spaceSettings.members.none')} />}>
        <div class={appTableFrame}>
          <table class={appTable}>
            <thead>
              <tr>
                <th class={appTableHeadCell}>{t('spaceSettings.members.colMember')}</th>
                <th class={appTableHeadCell}>{t('spaceSettings.members.colRoles')}</th>
                <th class={appTableHeadCell}>{t('spaceSettings.members.colJoined')}</th>
                <Show when={hasActions()}>
                  <th class={`${appTableHeadCell} w-12`}>
                    <span class="sr-only">{t('spaceSettings.members.colActions')}</span>
                  </th>
                </Show>
              </tr>
            </thead>
            <tbody>
              <For each={filtered()}>
                {(m) => {
                  const status = () => presence.byUser[m.id]?.status ?? m.presence?.status;
                  const online = () => isVisibleStatus(status());
                  const roles = () => customRolesOf(m);
                  const profile = () => resolveProfile(m, m, m.username);
                  /** Under a nickname, who they are everywhere else - unless that is just
                   * their handle again, already on the line. */
                  const globalHint = () => {
                    const r = profile();
                    return r.nick && r.globalName !== m.username ? r.globalName : undefined;
                  };
                  return (
                    <tr class={appTableRow} onContextMenu={(e) => hasActions() && openMenu(e, m)}>
                      <td class={appTableCell}>
                        <div class="flex items-center gap-2">
                          <UserCell
                            name={profile().name}
                            bot={m.bot}
                            username={m.username}
                            avatar={profile().avatar}
                            user={m}
                            subline={globalHint()}
                          />
                          <Show when={isOwner(m.id)}>
                            <Icon class="fa-solid fa-crown text-[11px] text-amber-400" title={t('room.members.owner')} aria-hidden="true" />
                          </Show>
                          <TimeoutMark spaceId={props.spaceId} userId={m.id} />
                          <Show when={modNoteCount(props.spaceId, m.id) > 0}>
                            <ModNotesButton spaceId={props.spaceId} userId={m.id} />
                          </Show>
                          <span class={`ms-auto size-2 shrink-0 rounded-full ${online() ? 'bg-status-online' : 'bg-muted-foreground/40'}`} title={status() ?? 'offline'} />
                        </div>
                      </td>
                      <td class={appTableCell}>
                        <div class="flex flex-wrap gap-1">
                          <For each={roles().slice(0, 4)}>
                            {(r) => (
                              <span class="inline-flex items-center gap-1.5 rounded-full border border-border/60 bg-muted/30 px-2 py-0.5 text-xs text-foreground">
                                <span class="size-2 rounded-full" style={{ 'background-color': spaceRoleColorHex(r.color ?? 0) }} />
                                {r.name}
                              </span>
                            )}
                          </For>
                          <Show when={roles().length > 4}>
                            <span class="rounded-full bg-muted/40 px-2 py-0.5 text-xs text-muted-foreground">+{roles().length - 4}</span>
                          </Show>
                          <Show when={roles().length === 0}>
                            <span class="text-xs text-muted-foreground">—</span>
                          </Show>
                        </div>
                      </td>
                      <td class={`${appTableCell} whitespace-nowrap text-muted-foreground`}>
                        {m.joined_at ? formatDate(m.joined_at, { dateStyle: 'medium' }) : '—'}
                      </td>
                      <Show when={hasActions()}>
                        <td class={`${appTableCell} text-end`}>
                          <IconButton
                            size="sm"
                            icon="fa-solid fa-ellipsis"
                            label={t('spaceSettings.members.actionsFor', { name: memberName(m) })}
                            disabled={busyId() === m.id || !hasMenu(m)}
                            onClick={(e) => openMenu(e, m)}
                          />
                        </td>
                      </Show>
                    </tr>
                  );
                }}
              </For>
            </tbody>
          </table>
        </div>
      </Show>

      <Show when={props.canKick || props.canBan || canTimeOut()}>
        <p class="text-xs text-muted-foreground">{t('spaceSettings.members.hierarchyHint')}</p>
      </Show>

      <BanMemberDialog
        spaceId={props.spaceId}
        target={banTarget()}
        onClose={() => setBanTarget(null)}
        onBanned={() => props.onMembersUpdated()}
      />
      <EditMemberRolesDialog
        spaceId={props.spaceId}
        member={rolesTarget()}
        roles={props.roles}
        viewerHighestPosition={viewerHighest()}
        onClose={() => setRolesTarget(null)}
        onSaved={() => props.onMembersUpdated()}
      />
    </div>
  );
};
