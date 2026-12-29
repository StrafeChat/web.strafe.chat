import { windowFocused } from '../../lib/media/windowFocus';
import { isSpaceChannelType } from '../../lib/forum';
import { RoomsBarResizeHandle } from './RoomsBarResizeHandle';
import type { Component } from 'solid-js';
import { createSignal, createResource, createMemo, createEffect, For, Show, onMount, onCleanup } from 'solid-js';
import { Portal } from 'solid-js/web';
import { A, useLocation, useParams, useMatch, useNavigate } from '@solidjs/router';
import { deleteSpaceRoom, getSpaceRooms, leaveSpace, type SpaceRoom } from '../../api/spaces';
import { openReportDialog } from '../ReportDialog';
import { spaces, setSpaceRooms, removeSpace, spaceRoles, ensureSpaceRoles, refreshSpaceRooms } from '../../stores/spaces';
import { messages } from '../../stores/messages';
import { auth } from '../../stores/auth';
import { readState, getUnreadCountForDisplay, ackRoomOptimistic } from '../../stores/readState';
import { UserArea } from './UserArea';
import { VoiceDock } from '../voice/VoiceDock';
import {
  appChannelRail,
  appCompactRow,
  appCompactRowActive,
  appCompactRowIdle,
  appHeaderBar,
  appSectionLabel,
  zLayer,
} from '../../theme/appChrome';
import { confirmDialog } from '../../stores/confirmDialog';
import { loadSpaceEvents, upcomingEvents } from '../../stores/events';
import { isMdViewport, openMobileContent } from '../../stores/mobileShellLayout';
import { Icon } from '../ui/Icon';
import { IconButton } from '../ui/IconButton';
import { isMenuOpenFor, showContextMenu, showMenuAt, type ContextMenuItem } from '../../stores/contextMenu';
import { isRoomMuted, muteRoom, unmuteRoom } from '../../lib/roomNotify';
import { spaceMembers, loadSpaceMembers } from '../../stores/spaceMembers';
import { consumeSpaceAction } from '../../stores/spaceQuickActions';
import { openUserSettings } from '../../stores/userSettingsModal';
import {
  memberCanCreateInvite,
  memberCanManageEvents,
  memberCanManageRooms,
  memberCanManageRoles,
  memberCanManageSpace,
  memberCanManageNicknames,
  canViewSpaceChannel,
} from '../../lib/spacePermissions';
import { SpaceThreadRow } from './spaceRooms/SpaceThreadRow';
import { SpaceHeaderBanner } from './spaceRooms/SpaceHeaderBanner';
import { joinThread, leaveThread } from '../../api/threads';
import { threadPeopleItem } from '../../lib/threadPeople';
import { InviteSpaceModal } from '../InviteSpaceModal';
import { deferredComponent } from '../../lib/deferredComponent';
import type { SpaceSettingsModal as SpaceSettingsModalType } from '../SpaceSettingsModal';
import type { SpaceRoomSettingsModal as SpaceRoomSettingsModalType } from '../SpaceRoomSettingsModal';

// The space and room settings (roles, permissions, members, audit log...) load on first open.
const SpaceSettingsModal = deferredComponent<Parameters<typeof SpaceSettingsModalType>[0]>(
  () => import('../SpaceSettingsModal').then((m) => m.SpaceSettingsModal),
  (p) => p.open,
);
const SpaceRoomSettingsModal = deferredComponent<Parameters<typeof SpaceRoomSettingsModalType>[0]>(
  () => import('../SpaceRoomSettingsModal').then((m) => m.SpaceRoomSettingsModal),
  (p) => p.open,
);
import { CreateSpaceRoomModal, CreateSpaceSectionModal } from '../CreateSpaceChannelModal';
import { createRoomReorder } from './spaceRooms/createRoomReorder';
import { ChevronDownIcon } from './spaceRooms/RoomTypeIcon';
import { SpaceChannelRow } from './spaceRooms/SpaceChannelRow';
import { t } from '../../i18n';
import { AgeTag } from '../AgeRestricted';
import { OfficialSpaceBadge } from '../OfficialSpaceBadge';
import { publicWebOrigin } from '../../lib/runtimeConfig';
import { canManageWebhooksIn } from '../../lib/roomPerms';
import { openSpaceBridgeConsent } from '../../stores/bridgeConsentDialog';

const ROOM_TYPE_TEXT = 3;
const ROOM_TYPE_VOICE = 4;
const ROOM_TYPE_SECTION = 5;
const ROOM_TYPE_THREAD = 6;



export const SpaceRoomsBar: Component = () => {
  const params = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const spaceId = () => params.spaceId;
  const roomMatch = useMatch(() => '/spaces/:spaceId/rooms/:roomId');
  const activeRoomId = () => roomMatch()?.params?.roomId;

  // Sections are open by default; we only remember the ones the user explicitly collapsed,
  // persisted per device so the state survives navigating between spaces, remounts and
  // reloads. (The previous approach tracked "open" ids in a fresh-every-mount signal seeded
  // once, so switching spaces left the new space's sections out of the set - all collapsed.)
  const COLLAPSED_SECTIONS_KEY = 'strafe:collapsedSectionIds';
  const loadCollapsedSections = (): Set<string> => {
    try {
      const raw = localStorage.getItem(COLLAPSED_SECTIONS_KEY);
      if (raw) return new Set(JSON.parse(raw) as string[]);
    } catch {
      /* private mode / bad json */
    }
    return new Set();
  };
  const [collapsedSectionIds, setCollapsedSectionIds] = createSignal<Set<string>>(loadCollapsedSections());

  const space = () => spaces.spaces.find((s) => s.id === spaceId());
  /** The header is hovered or focused: an animated banner plays only then. */
  const [headerHovered, setHeaderHovered] = createSignal(false);
  const [editingRoom, setEditingRoom] = createSignal<SpaceRoom | null>(null);
  const [inviteOpen, setInviteOpen] = createSignal(false);
  const [spaceSettingsOpen, setSpaceSettingsOpen] = createSignal(false);
  const [leaveBusy, setLeaveBusy] = createSignal(false);
  const isSpaceOwner = createMemo(() => {
    const me = auth.user?.id;
    return me != null && space()?.owner_id === me;
  });

  async function handleLeaveSpace() {
    const sid = spaceId();
    if (!sid || leaveBusy()) return;
    const ok = await confirmDialog({
      title: t('space.leave'),
      body: t('space.leaveConfirm', { name: space()?.name ?? t('space.thisSpace') }),
      confirmLabel: t('space.leave'),
      tone: 'danger',
      icon: 'fa-solid fa-right-from-bracket',
    });
    if (!ok) return;
    setLeaveBusy(true);
    try {
      await leaveSpace(sid);
      removeSpace(sid);
      navigate('/', { replace: true });
    } catch (err) {
      console.error('Failed to leave space:', err);
    } finally {
      setLeaveBusy(false);
    }
  }
  const [createRoomOpen, setCreateRoomOpen] = createSignal(false);
  /** Section id to parent new text room under, or null for default / menu create */
  const [createRoomParentSectionId, setCreateRoomParentSectionId] = createSignal<string | null>(null);
  const [createSectionOpen, setCreateSectionOpen] = createSignal(false);

  // The server rail's right-click menu can ask to open this space's Invite or Settings modal;
  // once this bar is the mounted space, honour the request (navigating here first if needed).
  createEffect(() => {
    const sid = spaceId();
    if (!sid) return;
    const action = consumeSpaceAction(sid);
    if (action === 'invite') setInviteOpen(true);
    else if (action === 'settings') setSpaceSettingsOpen(true);
  });

  let spaceMenuTriggerEl: HTMLButtonElement | undefined;
  let roomsScrollEl: HTMLDivElement | undefined;
  const [roomsRes] = createResource(spaceId, async (id) => {
    if (!id) return [];
    const fromStore = spaces.spaceRoomsBySpaceId[id];
    if (fromStore?.length) return fromStore;
    const list = await getSpaceRooms(id);
    setSpaceRooms(id, list);
    return list;
  });
  const spaceRooms = createMemo(() => {
    const id = spaceId();
    if (!id) return [];
    const fromStore = spaces.spaceRoomsBySpaceId[id];
    if (fromStore) return fromStore; // emptied: every room was taken away
    return roomsRes() ?? [];
  });
  // Roles come with the space (READY / GET /spaces) and are kept current by
  // SPACE_ROLE_* events; ensureSpaceRoles only fetches for a space that lacks them.
  createEffect(() => {
    const sid = spaceId();
    if (sid) void ensureSpaceRoles(sid);
  });
  const rolesRes = createMemo(() => {
    const sid = spaceId();
    return sid ? spaceRoles(sid) : undefined;
  });
  const currentMember = createMemo(() => {
    const sid = spaceId();
    const me = auth.user?.id;
    if (!sid || !me) return undefined;
    return spaceMembers.bySpaceId[sid]?.find((m) => m.id === me) as
      | ({ roles?: string[] } & { id: string })
      | undefined;
  });
  // Was hand-rolled here and missed the Administrator bypass the server grants, so an
  // admin role without an explicit Manage rooms bit couldn't create or edit rooms.
  const canManageRooms = createMemo(() =>
    memberCanManageRooms(space(), rolesRes(), currentMember(), auth.user?.id)
  );
  /** Hide private channels and private categories (Discord-style). Only the owner and
   * Administrators see everything (effectiveChannelPermissionsForMember gives them every bit);
   * a Manage Rooms member without View on a room does not, exactly as the server's
   * VisibleSpaceRooms decides. A synced channel inherits its category's View grant, so a
   * private category hides all its synced channels. */
  const canViewRoom = (room: SpaceRoom): boolean => {
    return canViewSpaceChannel({
      room,
      allRooms: spaceRooms(),
      memberUserId: auth.user?.id,
      ownerId: space()?.owner_id,
      everyoneRoleId: space()?.everyone_role_id,
      memberRoleIds: (currentMember() as { roles?: string[] } | undefined)?.roles,
      roles: rolesRes(),
    });
  };
  const canCreateInvite = createMemo(() =>
    memberCanCreateInvite(space(), rolesRes(), currentMember(), auth.user?.id)
  );
  const canManageSpace = createMemo(() =>
    memberCanManageSpace(space(), rolesRes(), currentMember(), auth.user?.id)
  );
  const canManageRoles = createMemo(() =>
    memberCanManageRoles(space(), rolesRes(), currentMember(), auth.user?.id)
  );
  const canManageEvents = createMemo(() => memberCanManageEvents(space(), rolesRes(), currentMember(), auth.user?.id));
  createEffect(() => {
    const sid = spaceId();
    if (sid) void loadSpaceEvents(sid);
  });
  const upcoming = createMemo(() => upcomingEvents(spaceId() ?? ''));
  const onEventsPage = () => /^\/spaces\/\d+\/events$/.test(location.pathname);
  // Manage Nicknames opens Space Settings too: its Members page is where that moderator
  // changes nicknames and resets space profiles, and the modal shows only the pages allowed.
  const canManageNicknames = createMemo(() =>
    memberCanManageNicknames(space(), rolesRes(), currentMember(), auth.user?.id)
  );
  const showSpaceSettings = createMemo(() => canManageSpace() || canManageRoles() || canManageNicknames());
  const sections = () =>
    spaceRooms()
      .filter((r) => r.type === ROOM_TYPE_SECTION)
      .sort((a, b) => a.position - b.position);

  const sectionIds = createMemo(() => new Set(sections().map((s) => s.id)));

  const topLevelRooms = createMemo(() =>
    spaceRooms()
      .filter(
        (r) =>
          isSpaceChannelType(r.type) &&
          (!r.parent_id || !sectionIds().has(r.parent_id)) &&
          canViewRoom(r)
      )
      .sort((a, b) => a.position - b.position)
  );

  function toggleSection(sectionId: string) {
    setCollapsedSectionIds((prev) => {
      const next = new Set(prev);
      if (next.has(sectionId)) next.delete(sectionId);
      else next.add(sectionId);
      try {
        localStorage.setItem(COLLAPSED_SECTIONS_KEY, JSON.stringify([...next]));
      } catch {
        /* private mode */
      }
      return next;
    });
  }

  /** Active threads shown nested under a channel: the ones the viewer joined, and the one
   * they are looking at (Discord lists joined threads under the channel; the rest live in
   * the channel's thread browser). */
  function threadsUnder(channel: SpaceRoom): SpaceRoom[] {
    return spaceRooms()
      .filter(
        (r) =>
          r.type === ROOM_TYPE_THREAD &&
          r.parent_id === channel.id &&
          !r.thread?.archived &&
          (r.thread?.joined || r.id === activeRoomId())
      )
      .sort((a, b) => (b.thread?.last_active_at ?? b.created_at).localeCompare(a.thread?.last_active_at ?? a.created_at));
  }

  function openThreadMenu(e: MouseEvent, thread: SpaceRoom) {
    const sid = spaceId();
    if (!sid) return;
    const msgId = latestMessageID(thread);
    const uid = auth.user?.id ?? '';
    const unread =
      (readState.byRoom[thread.id]?.mentionCount ?? 0) > 0 ||
      (!!uid && getUnreadCountForDisplay(thread.id, { ...thread, space_id: thread.space_id ?? sid }, messages.byRoom[thread.id] ?? [], uid) > 0);
    showContextMenu(e, [
      threadPeopleItem(sid, thread),
      {
        label: thread.thread?.joined ? t('threads.leave') : t('threads.join'),
        icon: thread.thread?.joined ? 'fa-right-from-bracket' : 'fa-right-to-bracket',
        onClick: () =>
          void (thread.thread?.joined ? leaveThread(thread.id) : joinThread(thread.id)).catch((err) =>
            console.error('Thread membership change failed:', err)
          ),
      },
      ...(msgId && unread
        ? [{ label: t('contextMenu.markAsRead'), icon: 'fa-check-double', onClick: () => ackRoomOptimistic(thread.id, msgId) }]
        : []),
      {
        label: isRoomMuted(thread) ? t('contextMenu.unmute') : t('contextMenu.mute'),
        icon: isRoomMuted(thread) ? 'fa-bell' : 'fa-bell-slash',
        onClick: () =>
          void (isRoomMuted(thread) ? unmuteRoom(thread.id) : muteRoom(thread.id, null)).catch((err) =>
            console.error('Toggle mute failed:', err)
          ),
      },
      { label: t('contextMenu.copyRoomId'), kind: 'copyId' as const, icon: 'fa-copy', onClick: () => navigator.clipboard.writeText(thread.id) },
    ]);
  }

  function childrenOf(section: SpaceRoom) {
    return spaceRooms()
      .filter((r) => r.parent_id === section.id && canViewRoom(r))
      .sort((a, b) => a.position - b.position);
  }

  /** Ids in display order for a reorder scope — the one thing the drag layer needs to
   * know about how this list is built. */
  function orderedIdsForScope(scopeKey: string): string[] {
    if (scopeKey === 'sections') return sections().map((s) => s.id);
    if (scopeKey === 'top') return topLevelRooms().map((r) => r.id);
    if (scopeKey.startsWith('sec:')) {
      const secId = scopeKey.slice(4);
      const sec = spaceRooms().find((r) => r.id === secId && r.type === ROOM_TYPE_SECTION);
      return sec ? childrenOf(sec).map((r) => r.id) : [];
    }
    return [];
  }

  const reorder = createRoomReorder({
    spaceId,
    canManageRooms,
    orderedIdsForScope,
    scrollEl: () => roomsScrollEl,
  });
  const activeReorderDrag = reorder.activeReorderDrag;
  const reorderLineRect = reorder.reorderLineRect;

  function latestMessageID(room: SpaceRoom): string | null {
    const list = messages.byRoom[room.id] ?? [];
    const snowflakes = list.filter((m) => /^\d+$/.test(m.id));
    if (snowflakes.length === 0) {
      return room.last_message_id ?? null;
    }
    const latest = snowflakes.reduce((a, b) => (BigInt(b.id) > BigInt(a.id) ? b : a));
    return latest.id;
  }

  /** Say that a delete from a context menu failed and offer to try again. The menu does not
   * await its items, so without this the error would vanish with nobody told. */
  function retryAfterDeleteFailed(err: unknown): Promise<boolean> {
    console.error('Delete failed:', err);
    return confirmDialog({
      title: t('common.deleteFailed'),
      body: err instanceof Error ? err.message : undefined,
      cancelLabel: t('common.close'),
      confirmLabel: t('common.retry'),
      tone: 'danger',
    });
  }

  function openRoomMenu(e: MouseEvent, room: SpaceRoom) {
    const sid = spaceId();
    if (!sid) return;
    const msgId = latestMessageID(room);
    const uid = auth.user?.id ?? '';
    // Same rule SpaceChannelRow's badge uses (getUnreadCountForDisplay + the real mention
    // counter) - this used to be a separate, looser check that could disagree with the badge.
    const mentionCount = readState.byRoom[room.id]?.mentionCount ?? 0;
    const unread =
      mentionCount > 0 ||
      (!!uid &&
        getUnreadCountForDisplay(
          room.id,
          { ...room, space_id: room.space_id ?? sid },
          messages.byRoom[room.id] ?? [],
          uid
        ) > 0);
    // Actions you have no permission for are left out rather than shown greyed out.
    // Manage Roles opens settings too: room permission overrides live there (Discord's rule).
    // So does Manage Webhooks in this room, for its Integrations page.
    const canOpenSettings = canManageRooms() || canManageRoles() || canManageWebhooksIn(sid, room.id);
    showContextMenu(e, [
      ...(canOpenSettings
        ? [{ label: t('space.roomSettings'), icon: 'fa-gear', onClick: () => setEditingRoom(room) }]
        : []),
      ...(msgId && unread
        ? [{
            label: t('contextMenu.markAsRead'),
            icon: 'fa-check-double',
            onClick: () => ackRoomOptimistic(room.id, msgId),
          }]
        : []),
      {
        label: isRoomMuted(room) ? t('contextMenu.unmute') : t('contextMenu.mute'),
        icon: isRoomMuted(room) ? 'fa-bell' : 'fa-bell-slash',
        onClick: () =>
          void (isRoomMuted(room) ? unmuteRoom(room.id) : muteRoom(room.id, null)).catch((err) =>
            console.error('Toggle mute failed:', err)
          ),
      },
      {
        label: t('contextMenu.copyRoomLink'),
        icon: 'fa-link',
        // The instance's address, not the desktop app's tauri://localhost page.
        onClick: () => navigator.clipboard.writeText(`${publicWebOrigin()}/spaces/${sid}/rooms/${room.id}`),
      },
      {
        label: t('contextMenu.copyRoomId'), kind: 'copyId' as const,
        icon: 'fa-copy',
        onClick: () => navigator.clipboard.writeText(room.id),
      },
      ...(canManageRooms() ? [{
        label: t('space.deleteRoom'),
        icon: 'fa-trash',
        danger: true,
        onClick: async () => {
          if (!canManageRooms()) return;
          // The room and its whole history go, so ask first - it sits right under "Copy room ID".
          const ok = await confirmDialog({
            title: t('space.deleteRoom'),
            body: t('space.deleteRoomConfirm', { name: room.name || t('space.unnamed') }),
            confirmLabel: t('space.deleteRoom'),
            tone: 'danger',
            icon: 'fa-solid fa-trash',
          });
          if (!ok) return;
          for (;;) {
            try {
              await deleteSpaceRoom(sid, room.id);
              break;
            } catch (err) {
              if (!(await retryAfterDeleteFailed(err))) return;
            }
          }
          setSpaceRooms(sid, (spaceRooms().filter((r) => r.id !== room.id)));
          if (activeRoomId() === room.id) {
            const fallback = spaceRooms().find((r) => r.type === ROOM_TYPE_TEXT || r.type === ROOM_TYPE_VOICE);
            // Client-side: a full reload here threw away every store and re-ran the
            // whole READY hydration just to move one room over.
            navigate(fallback ? `/spaces/${sid}/rooms/${fallback.id}` : `/spaces/${sid}`, { replace: true });
          }
        },
      }] : []),
    ]);
  }

  /** Right-click a category header: create a channel in it, mark it read, mute it, edit its
   * settings/permissions, copy its id, or delete it (Discord-style). */
  function openSectionMenu(e: MouseEvent, section: SpaceRoom) {
    e.preventDefault();
    const sid = spaceId();
    if (!sid) return;
    const uid = auth.user?.id ?? '';
    const kids = spaceRooms().filter((r) => r.parent_id === section.id);
    const textKids = kids.filter((r) => r.type === ROOM_TYPE_TEXT);
    const hasUnread = textKids.some(
      (r) =>
        (!windowFocused() || r.id !== activeRoomId()) &&
        ((readState.byRoom[r.id]?.mentionCount ?? 0) > 0 ||
          getUnreadCountForDisplay(r.id, { ...r, space_id: r.space_id ?? sid }, messages.byRoom[r.id] ?? [], uid) > 0)
    );
    const anyUnmuted = kids.some((r) => !isRoomMuted(r));
    const items = [];
    if (canManageRooms()) {
      items.push({
        label: t('space.createRoomIn', { name: section.name || t('space.section') }),
        icon: 'fa-plus',
        onClick: () => {
          setCreateRoomParentSectionId(section.id);
          setCreateRoomOpen(true);
        },
      });
    }
    if (hasUnread) {
      items.push({
        label: t('contextMenu.markAsRead'),
        icon: 'fa-check-double',
        onClick: () => {
          for (const r of textKids) {
            if (r.last_message_id) ackRoomOptimistic(r.id, r.last_message_id);
          }
        },
      });
    }
    items.push({
      label: anyUnmuted ? t('contextMenu.muteSection') : t('contextMenu.unmuteSection'),
      icon: anyUnmuted ? 'fa-bell-slash' : 'fa-bell',
      onClick: () => {
        for (const r of kids) {
          void (anyUnmuted ? muteRoom(r.id, null) : unmuteRoom(r.id)).catch((err) =>
            console.error('Toggle category mute failed:', err)
          );
        }
      },
    });
    if (canManageRooms() || canManageRoles()) {
      items.push({ label: t('space.sectionSettings'), icon: 'fa-gear', onClick: () => setEditingRoom(section) });
    }
    items.push({
      label: t('contextMenu.copySectionId'), kind: 'copyId' as const,
      icon: 'fa-copy',
      onClick: () => navigator.clipboard.writeText(section.id),
    });
    if (canManageRooms()) {
      items.push({
        label: t('space.deleteSection'),
        icon: 'fa-trash',
        danger: true,
        onClick: async () => {
          const ok = await confirmDialog({
            title: t('space.deleteSection'),
            body: t('space.deleteSectionConfirm', { name: section.name || t('space.section') }),
            confirmLabel: t('space.deleteSection'),
            tone: 'danger',
            icon: 'fa-solid fa-trash',
          });
          if (!ok) return;
          for (;;) {
            try {
              await deleteSpaceRoom(sid, section.id);
              break;
            } catch (err) {
              if (!(await retryAfterDeleteFailed(err))) return;
            }
          }
          // The channels inside move to the top level - the server sends their parent-cleared
          // updates; drop just the section here so it disappears immediately.
          setSpaceRooms(sid, spaceRooms().filter((r) => r.id !== section.id));
        },
      });
    }
    showContextMenu(e, items);
  }

  /** The space header dropdown: the shared menu, so it reads like every other menu. */
  function openSpaceMenu() {
    const el = spaceMenuTriggerEl;
    const sid = spaceId();
    if (!el || !sid) return;
    const sp = space();
    const items: ContextMenuItem[] = [];
    // Gated like every other entry: the server requires Create invite / Administrator /
    // owner, so offering it to everyone just produced a 403.
    if (canCreateInvite()) {
      items.push({ label: t('space.inviteMembers'), icon: 'fa-user-plus', onClick: () => setInviteOpen(true) });
    }
    // Every member has a space profile; only the nickname inside it is permission-gated,
    // and the page itself says so.
    items.push({ label: t('spaceProfile.edit'), icon: 'fa-id-badge', onClick: () => openUserSettings('spaceProfiles', { spaceId: sid }) });
    // Every member decides whether bridges here copy their messages to other platforms
    // (spec 5.9), bridged rooms or not yet.
    items.push({ label: t('bridges.consent.menuItem'), icon: 'fa-bridge', onClick: () => openSpaceBridgeConsent(sid) });
    if (showSpaceSettings()) {
      items.push({ label: t('space.settings'), icon: 'fa-sliders', onClick: () => setSpaceSettingsOpen(true) });
    }
    if (canManageRooms()) {
      items.push({
        label: t('createRoom.submit'),
        icon: 'fa-hashtag',
        onClick: () => {
          setCreateRoomParentSectionId(null);
          setCreateRoomOpen(true);
        },
      });
      items.push({ label: t('createSection.submit'), icon: 'fa-folder', onClick: () => setCreateSectionOpen(true) });
    }
    if (!isSpaceOwner()) {
      items.push({
        label: t('space.report'),
        icon: 'fa-flag',
        danger: true,
        onClick: () => {
          if (sp) openReportDialog({ targetType: 'space', targetId: sp.id, targetName: sp.name, spaceId: sp.id });
        },
      });
      items.push({
        label: t('space.leave'),
        icon: 'fa-right-from-bracket',
        danger: true,
        disabled: leaveBusy(),
        onClick: () => void handleLeaveSpace(),
      });
    }
    items.push({ label: t('contextMenu.copySpaceId'), kind: 'copyId', onClick: () => void navigator.clipboard.writeText(sid).catch(() => {}) });
    showMenuAt(el, items, { matchWidth: true, label: sp?.name });
  }

  onMount(() => {
    const clearReorderUi = () => reorder.setReorderDragActive(null);
    document.addEventListener('dragend', clearReorderUi);
    onCleanup(() => document.removeEventListener('dragend', clearReorderUi));
  });

  function afterChannelCreated() {
    const sid = spaceId();
    if (!sid) return;
    void refreshSpaceRooms(sid).catch(() => {});
  }


  createEffect(() => {
    const sid = spaceId();
    if (sid && !spaceMembers.bySpaceId[sid]) {
      loadSpaceMembers(sid).catch(() => {});
    }
  });


  return (
    <aside
      class={`relative flex w-[calc(100vw-72px)] shrink-0 flex-col overflow-hidden pb-[calc(4.5rem+env(safe-area-inset-bottom))] md:w-[var(--rooms-bar-width,240px)] md:pb-0 ${appChannelRail}`}
    >
      <div class="flex-1 flex flex-col min-h-0 overflow-hidden w-full">
        <div
          class={`app-space-header relative shrink-0 gap-2 px-2.5 ${appHeaderBar} ${
            space()?.banner
              ? 'block min-h-20 !px-0'
              : 'flex h-12 items-center max-md:h-[calc(3.5rem+env(safe-area-inset-top))] max-md:pt-[env(safe-area-inset-top)]'
          }`}
          onMouseEnter={() => setHeaderHovered(true)}
          onMouseLeave={() => setHeaderHovered(false)}
          onFocusIn={() => setHeaderHovered(true)}
          onFocusOut={() => setHeaderHovered(false)}
        >
          <Show when={space()?.banner}>
            {(banner) => <SpaceHeaderBanner src={banner()} playing={headerHovered()} />}
          </Show>
          <button
            type="button"
            ref={(el) => {
              spaceMenuTriggerEl = el;
            }}
            id="space-header-menu-trigger"
            aria-haspopup="menu"
            aria-expanded={isMenuOpenFor(spaceMenuTriggerEl)}
            class={`relative flex min-w-0 flex-1 items-center gap-2 rounded-lg px-2 py-1.5 text-left transition-colors active:scale-[0.99] ${
              space()?.banner ? 'mx-2.5 my-1.5 w-[calc(100%-1.25rem)] hover:bg-accent/50' : 'hover:bg-accent/50'
            }`}
            onClick={(e) => {
              e.stopPropagation();
              openSpaceMenu();
            }}
          >
            <span class="flex size-7 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-border/80 bg-muted/40">
              <Show
                when={space()?.icon}
                fallback={
                  <span class="text-[11px] font-semibold text-foreground">
                    {(space()?.name_acronym || space()?.name || '?').slice(0, 2).toUpperCase()}
                  </span>
                }
              >
                <img src={space()!.icon} alt="" class="size-full object-cover" />
              </Show>
            </span>
            <span class="min-w-0 flex-1 flex flex-col">
              <span class="flex min-w-0 items-center gap-1.5">
                <span class="truncate text-[15px] font-semibold tracking-tight text-foreground">
                  {space()?.name || t('emoji.picker.space')}
                </span>
                <Show when={space()?.official}>
                  <OfficialSpaceBadge />
                </Show>
                <Show when={space()?.age_restricted}>
                  <AgeTag />
                </Show>
              </span>
              <Show when={space()?.federation?.origin_domain}>
                {(domain) => (
                  <span class="text-[11px] leading-tight text-muted-foreground truncate" data-space-hosted-on>
                    {t('space.hostedOn', { domain: domain() })}
                  </span>
                )}
              </Show>
            </span>
            <ChevronDownIcon
              class={`size-4 shrink-0 text-muted-foreground transition-transform duration-200 ${
                isMenuOpenFor(spaceMenuTriggerEl) ? 'rotate-180' : ''
              }`}
            />
          </button>
        </div>

        {/* No Members row here: the member list is toggled from the channel header, the
            same single entry point Discord uses. */}

        <div
          ref={(el) => {
            roomsScrollEl = el;
          }}
          class="flex-1 flex flex-col min-h-0 overflow-y-auto py-2 px-3"
        >
          <Show when={canManageEvents() || upcoming().length > 0 || onEventsPage()}>
            <A
              href={`/spaces/${spaceId()}/events`}
              class={`mb-2 ${appCompactRow} ${onEventsPage() ? appCompactRowActive : appCompactRowIdle}`}
              onClick={() => {
                if (!isMdViewport()) openMobileContent();
              }}
              data-space-events
            >
              <Icon class="fa-solid fa-calendar-days size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              <span class="min-w-0 flex-1 truncate">{t('events.title')}</span>
              <Show when={upcoming().length > 0}>
                <span class="shrink-0 text-xs tabular-nums text-muted-foreground">{upcoming().length}</span>
              </Show>
            </A>
          </Show>
          <Show when={roomsRes.loading}>
            <div class="px-2 py-1.5 text-xs text-muted-foreground">{t('common.loading')}</div>
          </Show>
          {/* `when` takes the value itself: a function there is an object, always truthy. */}
          <Show
            when={
              !roomsRes.loading &&
              (topLevelRooms().length > 0 || (canManageRooms() && activeReorderDrag()?.kind === 'channel'))
            }
          >
            <div class="mb-2 space-y-0.5">
              <For each={topLevelRooms()}>
                {(room) => (
                  <div data-reorder-anchor="top" data-reorder-id={room.id}>
                    <SpaceChannelRow
                      room={room}
                      spaceId={spaceId()!}
                      activeRoomId={activeRoomId()}
                      onContextMenu={openRoomMenu}
                      onEditRoom={canManageRooms() ? setEditingRoom : undefined}
                      onInvite={canCreateInvite() ? () => setInviteOpen(true) : undefined}
                      reorderScopeKey="top"
                      reorderEnabled={canManageRooms()}
                      reorderDragSource={() =>
                        activeReorderDrag()?.kind === 'channel' &&
                        activeReorderDrag()?.scopeKey === 'top' &&
                        activeReorderDrag()?.id === room.id
                      }
                      onStartPointerReorder={reorder.startPointerReorder}
                      onReorderDragOverTarget={(e, id) => reorder.updateDropIndicatorForRow('top', id, e)}
                      onReorderDrop={(e, id) => reorder.commitReorderFromDropEvent(e, 'top', id)}
                    />
                    <For each={threadsUnder(room)}>
                      {(th) => <SpaceThreadRow room={th} spaceId={spaceId()!} activeRoomId={activeRoomId()} onContextMenu={openThreadMenu} />}
                    </For>
                  </div>
                )}
              </For>
              <Show when={canManageRooms() && activeReorderDrag()?.kind === 'channel'}>
                <div
                  data-reorder-end="top"
                  class="relative h-2 shrink-0 -mt-0.5 rounded-sm"
                  onDragOver={(e) => reorder.handleEndStripDragOver(e, 'top')}
                  onDrop={(e) => reorder.handleReorderStripDrop(e, 'top')}
                />
              </Show>
            </div>
          </Show>
          <For each={sections()}>
            {(section) => {
              const isOpen = () => !collapsedSectionIds().has(section.id);
              const children = () => childrenOf(section);
              const secScope = `sec:${section.id}`;
              // Collapsing a section otherwise hides its children's unread/mention state
              // entirely - roll it up onto the header itself while collapsed.
              const collapsedHasUnread = () => {
                if (isOpen()) return false;
                const uid = auth.user?.id ?? '';
                if (!uid) return false;
                return children().some((c) => {
                  if (c.type !== ROOM_TYPE_TEXT || (windowFocused() && c.id === activeRoomId())) return false;
                  if ((readState.byRoom[c.id]?.mentionCount ?? 0) > 0) return true;
                  return (
                    getUnreadCountForDisplay(
                      c.id,
                      { ...c, space_id: c.space_id ?? spaceId() },
                      messages.byRoom[c.id] ?? [],
                      uid
                    ) > 0
                  );
                });
              };
              return (
                <Show when={canViewRoom(section)}>
                <div class="mb-2">
                  <div
                    data-section-header={section.id}
                    data-reorder-anchor="sections"
                    data-reorder-id={section.id}
                    onContextMenu={(e) => openSectionMenu(e, section)}
                    class={`relative flex w-full items-center gap-0.5 rounded-md px-1 ${
                      activeReorderDrag()?.kind === 'section' &&
                      activeReorderDrag()?.scopeKey === 'sections' &&
                      activeReorderDrag()?.id === section.id
                        ? 'bg-muted/60 ring-1 ring-inset ring-dashed ring-primary/35'
                        : ''
                    }`}
                    onDragOver={(e) => {
                      reorder.handleSectionHeaderDragOver(e, section.id, isOpen());
                    }}
                    onDrop={(e) => reorder.handleSectionHeaderDrop(e, section.id, isOpen())}
                  >
                    <button
                      type="button"
                      class={`flex min-w-0 flex-1 items-center gap-1 rounded-md px-1 py-1 text-left transition-colors hover:text-foreground ${appSectionLabel}`}
                      aria-expanded={isOpen()}
                      onPointerDown={(e) => {
                        if (!canManageRooms()) return;
                        const header = (e.currentTarget as HTMLElement).closest('[data-section-header]') as HTMLElement | null;
                        reorder.startPointerReorder(
                          e,
                          { kind: 'section', scopeKey: 'sections', id: section.id },
                          header ?? (e.currentTarget as HTMLElement)
                        );
                      }}
                      onClick={() => toggleSection(section.id)}
                    >
                      <ChevronDownIcon
                        class={`size-3.5 shrink-0 transition-transform ${isOpen() ? '' : '-rotate-90'}`}
                      />
                      <span class="truncate">{section.name || t('space.unnamed')}</span>
                      <Show when={collapsedHasUnread()}>
                        <span class="size-1.5 shrink-0 rounded-full bg-primary" />
                      </Show>
                    </button>
                    <Show when={canManageRooms()}>
                      <IconButton
                        size="sm"
                        icon="fa-solid fa-plus"
                        label={t('space.createRoomIn', { name: section.name || t('space.section') })}
                        onClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          setCreateRoomParentSectionId(section.id);
                          setCreateRoomOpen(true);
                        }}
                      />
                    </Show>
                  </div>
                  <Show when={isOpen()}>
                    <div class="mt-0.5 space-y-0.5">
                      <For each={children()}>
                        {(room) => (
                          <div data-reorder-anchor={secScope} data-reorder-id={room.id}>
                            <SpaceChannelRow
                              room={room}
                              spaceId={spaceId()!}
                              activeRoomId={activeRoomId()}
                              onContextMenu={openRoomMenu}
                              onEditRoom={canManageRooms() ? setEditingRoom : undefined}
                              onInvite={canCreateInvite() ? () => setInviteOpen(true) : undefined}
                              reorderScopeKey={secScope}
                              reorderEnabled={canManageRooms()}
                              reorderDragSource={() =>
                                activeReorderDrag()?.kind === 'channel' &&
                                activeReorderDrag()?.scopeKey === secScope &&
                                activeReorderDrag()?.id === room.id
                              }
                              onStartPointerReorder={reorder.startPointerReorder}
                              onReorderDragOverTarget={(e, id) => reorder.updateDropIndicatorForRow(secScope, id, e)}
                              onReorderDrop={(e, id) => reorder.commitReorderFromDropEvent(e, secScope, id)}
                            />
                            <For each={threadsUnder(room)}>
                              {(th) => <SpaceThreadRow room={th} spaceId={spaceId()!} activeRoomId={activeRoomId()} onContextMenu={openThreadMenu} />}
                            </For>
                          </div>
                        )}
                      </For>
                      <Show when={canManageRooms() && activeReorderDrag()?.kind === 'channel'}>
                        <div
                          data-reorder-end={secScope}
                          class="relative h-2 shrink-0 -mt-0.5 rounded-sm"
                          onDragOver={(e) => reorder.handleEndStripDragOver(e, secScope)}
                          onDrop={(e) => reorder.handleReorderStripDrop(e, secScope)}
                        />
                      </Show>
                    </div>
                  </Show>
                </div>
                </Show>
              );
            }}
          </For>
          <Show when={canManageRooms() && sections().length > 0 && activeReorderDrag()?.kind === 'section'}>
            <div
              data-reorder-end="sections"
              class="relative h-2 shrink-0 rounded-sm"
              onDragOver={(e) => reorder.handleEndStripDragOver(e, 'sections', 'section')}
              onDrop={(e) => reorder.handleReorderStripDrop(e, 'sections')}
            />
          </Show>
        </div>
      </div>
      <Show when={reorderLineRect()}>
        {(rect) => (
          <Portal mount={document.body}>
            <div
              class={`pointer-events-none fixed ${zLayer.popover} h-0.5 rounded-sm bg-primary shadow-[0_0_0_1px_color-mix(in_srgb,var(--color-background)_65%,transparent)]`}
              style={{
                top: `${rect().top}px`,
                left: `${rect().left}px`,
                width: `${rect().width}px`,
              }}
              aria-hidden
            />
          </Portal>
        )}
      </Show>
      {/* The mobile You tab replaces this dock, so it is desktop-only below md. */}
      <Show when={isMdViewport()}>
        <VoiceDock variant="rail" />
        <UserArea />
      </Show>
      <SpaceRoomSettingsModal
        open={!!editingRoom()}
        room={editingRoom()}
        spaceId={spaceId()!}
        members={spaceMembers.bySpaceId[spaceId()!] ?? []}
        canManageRooms={canManageRooms()}
        canManageRoles={canManageRoles()}
        onClose={() => setEditingRoom(null)}
        onSaved={() => {
          const sid = spaceId();
          if (!sid) return;
          void refreshSpaceRooms(sid).catch(() => {});
        }}
      />
      <InviteSpaceModal
        open={inviteOpen()}
        spaceId={spaceId()!}
        onClose={() => setInviteOpen(false)}
      />
      <SpaceSettingsModal
        open={spaceSettingsOpen()}
        onClose={() => setSpaceSettingsOpen(false)}
        space={space()}
        spaceId={spaceId()!}
        roomId={activeRoomId() ?? null}
        members={spaceMembers.bySpaceId[spaceId()!] ?? []}
        canManageRoles={canManageRoles()}
        canManageSpace={canManageSpace()}
        ownerId={space()?.owner_id ?? ''}
        onMembersUpdated={() => {
          const sid = spaceId();
          if (sid) loadSpaceMembers(sid).catch(() => {});
        }}
      />
      <CreateSpaceRoomModal
        open={createRoomOpen()}
        onClose={() => {
          setCreateRoomOpen(false);
          setCreateRoomParentSectionId(null);
        }}
        spaceId={spaceId()!}
        spaceRooms={spaceRooms()}
        parentSectionId={createRoomParentSectionId()}
        onCreated={afterChannelCreated}
      />
      <CreateSpaceSectionModal
        open={createSectionOpen()}
        onClose={() => setCreateSectionOpen(false)}
        spaceId={spaceId()!}
        onCreated={afterChannelCreated}
      />
      <RoomsBarResizeHandle />
    </aside>
  );
};
