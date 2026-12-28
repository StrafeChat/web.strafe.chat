import { Icon } from '../ui/Icon';
import type { Component } from 'solid-js';
import { For, Show, createMemo, createSignal, onCleanup, onMount } from 'solid-js';
import type { RoomParticipant } from '../../api/rooms';
import type { SpaceRole } from '../../api/spaces';
import { PresenceBadge, presenceStatusLabel } from '../PresenceDot';
import { MessageAvatar } from '../messageList/MessageAvatar';
import { activityOf, customStatusOf, listeningOf, presence } from '../../stores/presence';
import { StatusLine } from '../ActivityStatus';
import { showContextMenu } from '../../stores/contextMenu';
import { buildUserMenuItems, buildSpaceModerationItems } from '../../lib/userContextMenu';
import type { SpaceModerationContext } from '../../lib/userContextMenu';
import { appActivityRail, appSectionLabel } from '../../theme/appChrome';
import {
  canEditNicknameOf,
  highestHoistedRole,
  memberHighestRolePosition,
  memberNameColorHex,
} from '../../lib/spacePermissions';
import { resolveProfile } from '../../lib/spaceProfile';
import { openUserProfileFromParticipant } from '../../stores/userProfilePopover';
import { openNicknameDialog } from '../../stores/nicknameDialog';
import { openUserSettings } from '../../stores/userSettingsModal';
import { IconButton } from '../ui/IconButton';
import { t } from '../../i18n';
import { hasSideArea } from '../../stores/mobileShellLayout';
import { TimeoutMark } from '../TimeoutDialog';
import { BotTag } from '../BotTag';

export interface RoomMembersSidebarProps {
  participants: RoomParticipant[];
  currentUserId: string | undefined;
  onMessageUser: (userId: string) => void;
  /** Group creator can remove members. */
  creatorId?: string;
  roomId?: string;
  onRemoveMember?: (userId: string) => void;
  /**
   * Space roles — when defined (including `[]` after load), use Discord-style hoisted sections.
   * When `undefined` (not a space, or roles still loading), use a simple Online / Offline split.
   */
  spaceRoles?: SpaceRole[];
  /** Show the top "Members — N" heading. Group DMs use true; space channel sidebar uses false. Default true. */
  showMembersHeader?: boolean;
  /** Accessible name for the sidebar (e.g. "Space members" vs "Group members"). */
  listAriaLabel?: string;
  /** Space channel: allow role edits from member profile popover when true. */
  spaceId?: string;
  spaceOwnerId?: string;
  canManageMemberRoles?: boolean;
  onSpaceMemberRolesUpdated?: () => void;
  /** Space context: Kick Members / Ban Members permission and the viewer's own highest
   * role position (Number.MAX_SAFE_INTEGER for the owner, who has no ceiling). A row's
   * kick/ban action only shows when the target's highest role is below this. */
  canKickMembers?: boolean;
  canBanMembers?: boolean;
  viewerHighestRolePosition?: number;
  onKickMember?: (userId: string) => void;
  onBanMember?: (userId: string) => void;
  /** Space profiles: memberCanChangeNickname / memberCanManageNicknames for the viewer. With
   * spaceId set, a row's menu and profile card offer Change Nickname (and, on your own row,
   * Edit Space Profile); Manage Nicknames also brings Reset Space Profile. */
  canChangeOwnNickname?: boolean;
  canManageNicknames?: boolean;
  /** Below md the member list is an overlay drawer swiped in from the right edge; this is
   * whether it is currently out. Ignored from md up, where it is a static column. */
  mobileOpen?: boolean;
}

function getMemberRoleIds(p: RoomParticipant): string[] | undefined {
  const m = p as { roles?: string[] };
  if (!m.roles?.length) return undefined;
  return m.roles;
}

/** Online bucket: online, idle, dnd (not offline / invisible / unknown). */
function isMemberOnline(p: RoomParticipant): boolean {
  const st = presence.byUser[p.id]?.status ?? p.presence?.status;
  return st === 'online' || st === 'idle' || st === 'dnd';
}

type MemberCompare = (a: RoomParticipant, b: RoomParticipant) => number;

/** By the name each row shows: in a space, the member's nickname when they have one. The
 * names are resolved once per pass, not per comparison - the list re-sorts on every presence
 * change in the space. */
function byDisplayName(list: RoomParticipant[]): MemberCompare {
  const names = new Map(list.map((p) => [p.id, resolveProfile(p, p).name]));
  return (a, b) =>
    (names.get(a.id) ?? '').localeCompare(names.get(b.id) ?? '', undefined, {
      sensitivity: 'base',
    });
}

/** Discord-style: one section per hoisted role (by position), then "Online" for members with no hoisted role. */
function buildSpaceOnlineSections(
  online: RoomParticipant[],
  roles: SpaceRole[],
  sortByDisplayName: MemberCompare
): OnlineSection[] {
  const groupMap = new Map<string, RoomParticipant[]>();
  for (const p of online) {
    const hr = highestHoistedRole(getMemberRoleIds(p), roles);
    const key = hr ? hr.id : '__none__';
    if (!groupMap.has(key)) groupMap.set(key, []);
    groupMap.get(key)!.push(p);
  }

  const hoistedSorted = [...roles].filter((r) => r.hoist).sort((a, b) => b.position - a.position);
  const sections: OnlineSection[] = [];

  for (const r of hoistedSorted) {
    const members = groupMap.get(r.id);
    if (members?.length) {
      members.sort(sortByDisplayName);
      sections.push({ key: r.id, label: r.name, members });
    }
  }

  const ungrouped = groupMap.get('__none__');
  if (ungrouped?.length) {
    ungrouped.sort(sortByDisplayName);
    sections.push({ key: '__none__', label: t('presence.online'), members: ungrouped });
  }

  return sections;
}

/** `key` is the hoisted role's id (or `__none__`): what the list is keyed by, so a section
 * keeps its rows when the list is rebuilt. */
type OnlineSection = { key: string; label: string; members: RoomParticipant[] };

type Partitioned =
  | {
      kind: 'simple';
      online: RoomParticipant[];
      offline: RoomParticipant[];
    }
  | {
      kind: 'space';
      onlineSections: OnlineSection[];
      offline: RoomParticipant[];
    };

const SectionLabel: Component<{ label: string; count: number }> = (props) => (
  <p class={`px-2 ${appSectionLabel}`}>{t('room.members.section', { label: props.label, count: props.count })}</p>
);

export const RoomMembersSidebar: Component<RoomMembersSidebarProps> = (props) => {
  const isCreator = () => props.creatorId != null && props.currentUserId === props.creatorId;
  const showHeader = () => props.showMembersHeader !== false;
  const listAriaLabel = () => props.listAriaLabel ?? t('room.members.groupAria');

  const partitioned = createMemo((): Partitioned => {
    const list = props.participants;
    const roles = props.spaceRoles;
    const online: RoomParticipant[] = [];
    const offline: RoomParticipant[] = [];
    for (const p of list) {
      if (isMemberOnline(p)) online.push(p);
      else offline.push(p);
    }
    const sortByDisplayName = byDisplayName(list);
    offline.sort(sortByDisplayName);

    if (roles === undefined) {
      online.sort(sortByDisplayName);
      return { kind: 'simple', online, offline };
    }

    return {
      kind: 'space',
      onlineSections: buildSpaceOnlineSections(online, roles, sortByDisplayName),
      offline,
    };
  });

  // Solid's <Show> doesn't narrow unions for TS, so keep explicit helpers
  // to satisfy the linter and avoid accidental property access on the wrong branch.
  const spaceOnlineSections = createMemo(() => {
    const p = partitioned();
    return p.kind === 'space' ? p.onlineSections : ([] as OnlineSection[]);
  });
  // <For> matches items by identity, and the sections are new objects on every pass (each
  // presence change in the space makes one). Iterating them directly rebuilt every row and
  // blanked every avatar; iterating their keys keeps each section, and its rows, in place.
  const sectionKeys = createMemo(() => spaceOnlineSections().map((s) => s.key));
  const sectionByKey = createMemo(() => new Map(spaceOnlineSections().map((s) => [s.key, s])));

  // Group DMs (no space roles) show one flat "Members" list, online first then offline
  // (dimmed) - the Online / Offline sub-headers read as clutter for a handful of people.
  const simpleMembers = createMemo(() => {
    const p = partitioned();
    return p.kind === 'simple' ? [...p.online, ...p.offline] : ([] as RoomParticipant[]);
  });

  const rowProps = () => ({
    currentUserId: props.currentUserId,
    creatorId: props.creatorId,
    onMessageUser: props.onMessageUser,
    onRemoveMember: props.onRemoveMember,
    isCreator: isCreator(),
    spaceRoles: props.spaceRoles,
    spaceId: props.spaceId,
    roomId: props.roomId,
    spaceOwnerId: props.spaceOwnerId,
    canManageMemberRoles: props.canManageMemberRoles,
    onSpaceMemberRolesUpdated: props.onSpaceMemberRolesUpdated,
    canKickMembers: props.canKickMembers,
    canBanMembers: props.canBanMembers,
    viewerHighestRolePosition: props.viewerHighestRolePosition,
    onKickMember: props.onKickMember,
    onBanMember: props.onBanMember,
    canChangeOwnNickname: props.canChangeOwnNickname,
    canManageNicknames: props.canManageNicknames,
  });

  // Virtualize space member lists once a space exceeds 120 members so 1,000-5,000+ member
  // spaces mount only ~30 visible DOM rows instead of freezing the main thread.
  type VirtualItem =
    | { kind: 'header'; key: string; label: string; count: number; top: number; height: number }
    | { kind: 'member'; key: string; p: RoomParticipant; dim: boolean; top: number; height: number };

  const VIRTUALIZE_THRESHOLD = 120;
  const HEADER_H = 30;
  const ROW_H = 44;
  const OVERSCAN = 8;

  const isVirtualized = () => partitioned().kind === 'space' && props.participants.length > VIRTUALIZE_THRESHOLD;

  const virtualLayout = createMemo(() => {
    if (!isVirtualized()) return { items: [] as VirtualItem[], totalHeight: 0 };
    const p = partitioned();
    if (p.kind !== 'space') return { items: [] as VirtualItem[], totalHeight: 0 };
    const items: VirtualItem[] = [];
    let y = 0;
    for (const sec of p.onlineSections) {
      if (y > 0) y += 10;
      items.push({ kind: 'header', key: `h:${sec.key}`, label: sec.label, count: sec.members.length, top: y, height: HEADER_H });
      y += HEADER_H;
      for (const m of sec.members) {
        items.push({ kind: 'member', key: m.id, p: m, dim: false, top: y, height: ROW_H });
        y += ROW_H;
      }
    }
    if (p.offline.length > 0) {
      if (y > 0) y += 10;
      items.push({ kind: 'header', key: 'h:__offline', label: t('presence.offline'), count: p.offline.length, top: y, height: HEADER_H });
      y += HEADER_H;
      for (const m of p.offline) {
        items.push({ kind: 'member', key: m.id, p: m, dim: true, top: y, height: ROW_H });
        y += ROW_H;
      }
    }
    return { items, totalHeight: y };
  });

  let scrollEl: HTMLDivElement | undefined;
  const [scrollTop, setScrollTop] = createSignal(0);
  const [viewportH, setViewportH] = createSignal(600);
  onMount(() => {
    const el = scrollEl;
    if (!el) return;
    setViewportH(el.clientHeight || 600);
    const ro = new ResizeObserver((entries) => {
      const h = entries[0]?.contentRect.height;
      if (h) setViewportH(h);
    });
    ro.observe(el);
    onCleanup(() => ro.disconnect());
  });

  const visibleVirtualItems = createMemo(() => {
    const { items } = virtualLayout();
    if (items.length === 0) return [] as VirtualItem[];
    const topBound = Math.max(0, scrollTop() - OVERSCAN * ROW_H);
    const bottomBound = scrollTop() + viewportH() + OVERSCAN * ROW_H;
    // Binary search for first item whose bottom >= topBound.
    let lo = 0;
    let hi = items.length - 1;
    let start = items.length;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (items[mid].top + items[mid].height >= topBound) {
        start = mid;
        hi = mid - 1;
      } else {
        lo = mid + 1;
      }
    }
    const out: VirtualItem[] = [];
    for (let i = start; i < items.length; i++) {
      if (items[i].top > bottomBound) break;
      out.push(items[i]);
    }
    return out;
  });

  return (
    <aside
      class={`absolute inset-y-0 end-0 z-30 flex w-[78vw] max-w-xs flex-col overflow-hidden shadow-2xl shadow-black/40 transition-transform duration-[280ms] ease-out md:w-64 lg:static lg:z-auto lg:w-60 lg:max-w-none lg:shrink-0 lg:translate-x-0 lg:shadow-none rtl:lg:translate-x-0 ${
        props.mobileOpen ? 'translate-x-0' : 'translate-x-full rtl:-translate-x-full'
      } ${appActivityRail}`}
      aria-label={listAriaLabel()}
      // Off screen, the closed drawer must not take focus from the keyboard.
      inert={!hasSideArea() && !props.mobileOpen}
    >
      <Show when={showHeader()}>
        <div class="shrink-0 px-4 pt-4">
          <h2 class={appSectionLabel}>{t('room.members.section', { label: t('room.members.title'), count: props.participants.length })}</h2>
        </div>
      </Show>
      <div
        ref={(el) => {
          scrollEl = el;
        }}
        onScroll={(e) => {
          if (isVirtualized()) setScrollTop(e.currentTarget.scrollTop);
        }}
        class={`min-h-0 flex-1 space-y-4 overflow-y-auto p-2 ${showHeader() ? 'pt-3' : 'pt-3'}`}
      >
        <Show when={partitioned().kind === 'simple'}>
          <div class="space-y-0.5">
            <For each={simpleMembers()}>{(p) => <MemberRow p={p} {...rowProps()} dim={!isMemberOnline(p)} />}</For>
          </div>
        </Show>

        <Show when={partitioned().kind === 'space' && !isVirtualized()}>
          <For each={sectionKeys()}>
            {(key) => {
              const members = () => sectionByKey().get(key)?.members ?? [];
              return (
                <div class="space-y-0.5">
                  <SectionLabel label={sectionByKey().get(key)?.label ?? ''} count={members().length} />
                  <For each={members()}>{(p) => <MemberRow p={p} {...rowProps()} />}</For>
                </div>
              );
            }}
          </For>
          <Show when={partitioned().offline.length > 0}>
            <div class="space-y-0.5">
              <SectionLabel label={t('presence.offline')} count={partitioned().offline.length} />
              <For each={partitioned().offline}>{(p) => <MemberRow p={p} {...rowProps()} dim />}</For>
            </div>
          </Show>
        </Show>

        <Show when={isVirtualized()}>
          <div class="relative w-full" style={{ height: `${virtualLayout().totalHeight}px` }}>
            <For each={visibleVirtualItems()}>
              {(item) => (
                <div class="absolute inset-x-0" style={{ top: `${item.top}px` }}>
                  <Show
                    when={item.kind === 'member'}
                    fallback={
                      <SectionLabel
                        label={(item as Extract<VirtualItem, { kind: 'header' }>).label}
                        count={(item as Extract<VirtualItem, { kind: 'header' }>).count}
                      />
                    }
                  >
                    <MemberRow
                      p={(item as Extract<VirtualItem, { kind: 'member' }>).p}
                      {...rowProps()}
                      dim={(item as Extract<VirtualItem, { kind: 'member' }>).dim}
                    />
                  </Show>
                </div>
              )}
            </For>
          </div>
        </Show>
      </div>
    </aside>
  );
};

const MemberRow: Component<{
  p: RoomParticipant;
  currentUserId: string | undefined;
  creatorId?: string;
  onMessageUser: (userId: string) => void;
  onRemoveMember?: (userId: string) => void;
  isCreator: boolean;
  /** With spaceRoles, the display name takes its highest hoisted role's colour. Always on:
   *  a role is a property of the membership, so an offline member's name is coloured too. */
  spaceRoles?: SpaceRole[];
  /** Offline rows render slightly faded, like Discord. */
  dim?: boolean;
  spaceId?: string;
  /** Where the report dialog says the member was seen, when opened from a room. */
  roomId?: string;
  spaceOwnerId?: string;
  canManageMemberRoles?: boolean;
  onSpaceMemberRolesUpdated?: () => void;
  canKickMembers?: boolean;
  canBanMembers?: boolean;
  viewerHighestRolePosition?: number;
  onKickMember?: (userId: string) => void;
  onBanMember?: (userId: string) => void;
  canChangeOwnNickname?: boolean;
  canManageNicknames?: boolean;
}> = (props) => {
  // In a space the row is the member's, so it carries their space profile; in a group PM
  // there is none and this is the global name and avatar.
  const profile = createMemo(() => resolveProfile(props.p, props.p));
  const displayName = () => profile().name;
  const isSelf = () => props.p.id === props.currentUserId;

  /** The menu's and the card's shared answer: may the viewer change this member's nickname. */
  const canEditNickname = () =>
    props.spaceId != null &&
    canEditNicknameOf({
      viewerId: props.currentUserId,
      targetId: props.p.id,
      spaceOwnerId: props.spaceOwnerId,
      canChangeOwnNickname: props.canChangeOwnNickname,
      canManageNicknames: props.canManageNicknames,
      viewerHighestRolePosition: props.viewerHighestRolePosition,
      targetHighestRolePosition: memberHighestRolePosition(undefined, props.spaceRoles, { roles: getMemberRoleIds(props.p) }),
    });

  const nameColorHex = createMemo(() =>
    memberNameColorHex(getMemberRoleIds(props.p), props.spaceRoles)
  );

  // The line under the name: a custom status and what they are playing share it (a gamepad
  // naming the game, then the status - StatusLine), either alone gets it, otherwise the status
  // label ("Online" / "Idle" / …). Nothing when offline - a status line reads wrong there (and
  // for others invisible is already reported as offline). The activity comes from the presence
  // store only, never the row's snapshot.
  const present = () => {
    const st = presence.byUser[props.p.id]?.status ?? props.p.presence?.status;
    return st === 'online' || st === 'idle' || st === 'dnd' ? st : undefined;
  };
  // The store's custom status whenever it knows the member: a status cleared since the list
  // was fetched must not come back from the row's snapshot (and hide what they are playing).
  const customStatus = () => (present() ? customStatusOf(props.p.id, props.p.presence) : undefined);
  const activity = () => (present() ? activityOf(props.p.id) : undefined);
  const listening = () => (present() ? listeningOf(props.p.id) : undefined);
  const statusFallback = () => {
    const st = present();
    return st ? presenceStatusLabel(st) : undefined;
  };

  function moderationContext(): SpaceModerationContext {
    const sid = props.spaceId;
    return {
      spaceId: props.spaceId,
      targetUserId: props.p.id,
      targetRoleIds: getMemberRoleIds(props.p),
      currentUserId: props.currentUserId,
      spaceOwnerId: props.spaceOwnerId,
      spaceRoles: props.spaceRoles,
      viewerHighestRolePosition: props.viewerHighestRolePosition,
      canKickMembers: props.canKickMembers,
      canBanMembers: props.canBanMembers,
      onKick: props.onKickMember,
      onBan: props.onBanMember,
      canRemoveFromGroup: props.isCreator && !isSelf(),
      onRemoveFromGroup: props.onRemoveMember,
      canChangeOwnNickname: props.canChangeOwnNickname,
      canManageNicknames: props.canManageNicknames,
      ...(sid
        ? {
            onEditNickname: (uid: string) => openNicknameDialog({ spaceId: sid, userId: uid }),
            onEditSpaceProfile: () => openUserSettings('spaceProfiles', { spaceId: sid }),
          }
        : {}),
    };
  }

  function openProfile(e: MouseEvent) {
    e.stopPropagation();
    const roles = props.spaceRoles;
    const sid = props.spaceId;
    const spaceRoleContext =
      sid != null && roles != null && roles.length > 0
        ? {
            spaceId: sid,
            spaceOwnerId: props.spaceOwnerId ?? '',
            subjectRoleIds: [...(getMemberRoleIds(props.p) ?? [])],
            spaceRoles: roles,
            canManageMemberRoles: props.canManageMemberRoles === true,
            viewerHighestPosition: props.viewerHighestRolePosition,
            onMemberRolesUpdated: props.onSpaceMemberRolesUpdated,
            canEditNickname: canEditNickname(),
          }
        : null;
    openUserProfileFromParticipant({
      participant: props.p,
      anchor: e.currentTarget as HTMLElement,
      currentUserId: props.currentUserId,
      onMessageUser: props.onMessageUser,
      spaceRoles: props.spaceRoles,
      spaceRoleContext,
      spaceModerationContext: moderationContext(),
      spaceId: sid,
    });
  }

  return (
    <div
      data-avatar-hover
      class={`app-member-row group/member flex items-center gap-1 rounded-lg px-2 py-[var(--density-member-py)] transition-colors hover:bg-accent/50`}
      onContextMenu={(e) => {
        const extraItems = buildSpaceModerationItems(moderationContext());
        const items = buildUserMenuItems({
          userId: props.p.id,
          deleted: props.p.deleted,
          bot: props.p.bot,
          username: props.p.username,
          displayName: displayName(),
          homeDomain: props.p.home_domain,
          currentUserId: props.currentUserId,
          onMessage: props.onMessageUser,
          spaceId: props.spaceId,
          roomId: props.roomId,
          extraItems,
        });
        if (items.length) showContextMenu(e, items);
      }}
    >
      <button
        type="button"
        class="flex min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-md border-0 bg-transparent p-0 text-start outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
        onClick={openProfile}
      >
        <div class="presence-host shrink-0">
          <MessageAvatar
            name={displayName()}
            avatar={profile().avatar}
            user={props.p}
            class={`size-8 text-[13px] ${props.dim ? 'opacity-60 transition-opacity group-hover/member:opacity-100' : ''}`}
          />
          <PresenceBadge userId={props.p.id} />
        </div>
        <div class={`min-w-0 flex-1 ${props.dim ? 'opacity-60 transition-opacity group-hover/member:opacity-100' : ''}`}>
          <p class="flex items-center gap-1.5 truncate text-sm font-medium leading-tight">
            <span
              class="truncate"
              style={nameColorHex() ? { color: nameColorHex()! } : undefined}
              classList={{ 'text-foreground': !nameColorHex() }}
            >
              {displayName()}
            </span>
            <BotTag bot={props.p.bot} size="xs" class="ms-0" />
            <TimeoutMark spaceId={props.spaceId} userId={props.p.id} />
            {props.creatorId != null && props.p.id === props.creatorId && (
              <Icon class="fa-solid fa-crown shrink-0 text-[10px] text-amber-400" title={t('room.members.owner')} aria-hidden="true" />
            )}
          </p>
          <StatusLine
            activity={activity()}
            listening={listening()}
            customStatus={customStatus()}
            fallback={statusFallback()}
            class="app-member-status mt-0.5 block truncate text-xs leading-snug text-muted-foreground"
          />
        </div>
      </button>
      {props.isCreator && !isSelf() && props.onRemoveMember && (
        <IconButton
          size="sm"
          tone="danger"
          icon="fa-solid fa-user-minus"
          label={t('room.members.removeNamed', { name: displayName() })}
          title={t('room.members.removeFromGroup')}
          class="opacity-0 transition-opacity focus-visible:opacity-100 group-hover/member:opacity-100"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            props.onRemoveMember?.(props.p.id);
          }}
        />
      )}
    </div>
  );
};
