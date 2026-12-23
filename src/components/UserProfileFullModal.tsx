import { Icon } from './ui/Icon';
import type { Component } from 'solid-js';
import { createEffect, createMemo, createResource, createSignal, For, Match, onCleanup, onMount, Show, Switch } from 'solid-js';
import { useNavigate } from '@solidjs/router';
import { MessageAvatar } from './messageList/MessageAvatar';
import { MessageBody } from './messageList/MessageBody';
import { ProfileBio } from './ProfileBio';
import { IconButton } from './ui/IconButton';
import { Button } from './ui/Button';
import { getPublicApplication } from '../api/developers';
import { botClientId, openBotInstall } from '../stores/botInstall';
import { getUserMutuals } from '../api/users';
import { ProfileBanner } from './ProfileBanner';
import { ProfileIdentity } from './ProfileIdentity';
import { ProfileBirthday } from './ProfileBirthday';
import { ProfileConnections } from './ProfileConnections';
import { accountCreatedAt, ProfileMemberSince } from './ProfileMemberSince';
import { RolePill } from './RolePill';
import { MemberRolesEditor } from './MemberRolesEditor';
import { PresenceBadge } from './PresenceDot';
import { ProfileActivity } from './ActivityStatus';
import { ProfileRecentActivity, type RecentActivityState } from './ProfileRecentActivity';
import { getMyRecentActivity, getRecentActivity } from '../api/games';
import { normalizeRecentGames } from '../lib/gameDetails';
import { primeGameDetails } from '../stores/gameDetails';
import { activityOf } from '../stores/presence';
import { formatHandle, instance, isRemoteUser } from '../stores/instance';
import { openUserSettings } from '../stores/userSettingsModal';
import { EmptyState } from './ui/EmptyState';
import { ResponsiveDialog } from './ui/ResponsiveDialog';
import type { Relationship } from '../api/relationships';
import type { Space } from '../api/spaces';
import { memberNameColorHex, rolesForMemberProfile } from '../lib/userProfilePopoverHelpers';
import { profileSubjectFromRelationship } from '../lib/relationshipProfile';
import {
  closeUserProfileFullModal,
  openUserProfileFullModal,
  setUserProfileFullModal,
  userProfileFullModal,
} from '../stores/userProfileFullModal';
import { openSafetyNumberModal } from '../stores/safetyNumberModal';
import { contextMenuState, showContextMenu } from '../stores/contextMenu';
import type { ContextMenuItem } from '../stores/contextMenu';
import { buildUserMenuItems } from '../lib/userContextMenu';
import { spaces } from '../stores/spaces';
import { friendDisplayName, relationships, RelType } from '../stores/relationships';
import { appSectionLabel } from '../theme/appChrome';
import { t } from '../i18n';

const EVERYONE_ROLE_NAME = '@everyone';
// Each list stays reachable regardless of the other one's length, including on phones.
const mutualListClass = 'max-h-[min(22rem,40dvh)] overflow-y-auto overscroll-contain rounded-xl border border-border/70 bg-card/20 divide-y divide-border/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

type ProfileTab = 'profile' | 'activity' | 'member' | 'mutual';

const ProfileTabBar: Component<{
  value: ProfileTab;
  onChange: (next: ProfileTab) => void;
  items: { id: ProfileTab; label: string }[];
}> = (props) => {
  let list: HTMLDivElement | undefined;
  let frame = 0;
  const buttons: Partial<Record<ProfileTab, HTMLButtonElement>> = {};
  const [indicator, setIndicator] = createSignal({ left: 0, width: 0 });

  const measure = () => {
    const active = buttons[props.value];
    if (!active) return;
    setIndicator({ left: active.offsetLeft, width: active.offsetWidth });
  };

  const scheduleMeasure = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(measure);
  };

  createEffect(() => {
    const active = buttons[props.value];
    if (!active) return;
    setIndicator({ left: active.offsetLeft, width: active.offsetWidth });
  });

  onMount(() => {
    scheduleMeasure();
    const observer = new ResizeObserver(scheduleMeasure);
    if (list) observer.observe(list);
    for (const button of Object.values(buttons)) {
      if (button) observer.observe(button);
    }
    window.addEventListener('resize', scheduleMeasure);
    onCleanup(() => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener('resize', scheduleMeasure);
    });
  });

  return (
    <div class="relative">
      <div
        ref={list}
        role="tablist"
        aria-label={t('profile.tabs.aria')}
        class="scrollbar-none relative flex gap-5 overflow-x-auto overflow-y-hidden border-b border-border md:gap-6"
      >
        <For each={props.items}>
          {(item) => (
            <button
              ref={(el) => {
                buttons[item.id] = el;
              }}
              type="button"
              role="tab"
              id={`profile-full-tab-${item.id}`}
              aria-controls={`profile-full-panel-${item.id}`}
              aria-selected={props.value === item.id}
              tabIndex={props.value === item.id ? 0 : -1}
              class={`relative shrink-0 whitespace-nowrap pb-3 pt-1 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                props.value === item.id
                  ? 'text-primary'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
              onKeyDown={(event) => {
                const index = props.items.findIndex((candidate) => candidate.id === item.id);
                const rtl = list && getComputedStyle(list).direction === 'rtl';
                let next = index;
                if (event.key === 'Home') next = 0;
                else if (event.key === 'End') next = props.items.length - 1;
                else if (event.key === 'ArrowRight') next += rtl ? -1 : 1;
                else if (event.key === 'ArrowLeft') next += rtl ? 1 : -1;
                else return;
                event.preventDefault();
                const target = props.items[(next + props.items.length) % props.items.length].id;
                props.onChange(target);
                buttons[target]?.focus();
              }}
              onClick={() => props.onChange(item.id)}
            >
              {item.label}
            </button>
          )}
        </For>
        <span
          class="pointer-events-none absolute bottom-0 h-0.5 rounded-full bg-primary transition-[left,width] duration-300 ease-out"
          style={{ left: `${indicator().left}px`, width: `${indicator().width}px` }}
          aria-hidden="true"
        />
      </div>
    </div>
  );
};

const MutualLoadingPanel: Component = () => (
  <div class="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border px-4 py-8">
    <span class="size-5 animate-spin rounded-full border-2 border-primary border-t-transparent" aria-hidden="true" />
    <p class="text-xs text-muted-foreground">{t('profile.mutual.loading')}</p>
  </div>
);

const MutualLoadWarning: Component<{ onRetry: () => void }> = (props) => (
  <div class="flex items-center justify-between gap-3 rounded-lg border border-warning/30 bg-warning/10 px-3 py-2">
    <p class="min-w-0 text-xs text-warning">{t('profile.mutual.loadFailed')}</p>
    <button
      type="button"
      class="shrink-0 text-xs font-medium text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      onClick={() => props.onRetry()}
    >
      {t('profile.mutual.retry')}
    </button>
  </div>
);

const MutualFriendRow: Component<{ rel: Relationship; onOpen: () => void }> = (props) => (
  <button
    type="button"
    class="flex w-full cursor-pointer items-center gap-3 px-3.5 py-3 text-start transition-colors hover:bg-muted/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
    onClick={() => props.onOpen()}
  >
    <div class="presence-host shrink-0">
      <MessageAvatar
        name={friendDisplayName(props.rel)}
        avatar={props.rel.user.avatar}
        user={props.rel.user}
        class="size-9 text-[13px]"
      />
      <PresenceBadge userId={props.rel.user.id} />
    </div>
    <div class="min-w-0 flex-1">
      <p class="truncate text-sm font-medium text-foreground">{friendDisplayName(props.rel)}</p>
      <p class="truncate text-xs text-muted-foreground" dir="ltr">
        {formatHandle(props.rel.user)}
      </p>
    </div>
    <Icon class="fa-solid fa-chevron-right size-4 text-muted-foreground" aria-hidden="true" />
  </button>
);

const MutualSpaceRow: Component<{ space: Space; onOpen: () => void }> = (props) => {
  const name = () => props.space.name || t('space.unnamed');
  return (
    <button
      type="button"
      class="flex w-full items-center gap-3 px-3.5 py-3 text-start transition-colors hover:bg-muted/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      aria-label={t('profile.mutual.openSpace', { name: name() })}
      onClick={() => props.onOpen()}
    >
      <MessageAvatar name={name()} avatar={props.space.icon} initial class="size-9 text-xs" />
      <span class="min-w-0 flex-1">
        <span class="block truncate text-sm font-medium text-foreground">{name()}</span>
        <span class="block truncate text-xs text-muted-foreground">
          {props.space.description?.trim() || t('profile.mutual.sharedSpace')}
        </span>
      </span>
      <Icon class="fa-solid fa-chevron-right size-4 text-muted-foreground" aria-hidden="true" />
    </button>
  );
};

export const UserProfileFullModal: Component = () => {
  const navigate = useNavigate();
  const subject = () => userProfileFullModal.subject;
  const isSelf = () => subject()?.userId === userProfileFullModal.currentUserId;
  const roleEditCtx = () => userProfileFullModal.spaceRoleContext;
  // As on the popover: only a bot of this instance has an application to look up here.
  const remoteBot = () => !!subject()?.bot && !subject()?.deleted && isRemoteUser({ home_domain: subject()?.homeDomain });
  const canAddBot = () => remoteBot() || !!(readyBotApp()?.has_bot && readyBotApp()?.bot_public);
  const [botApp] = createResource(
    () => userProfileFullModal.open && subject()?.bot && !subject()?.deleted && !remoteBot() ? subject()!.userId : null,
    (id) => getPublicApplication(id).catch(() => null),
  );
  // Read only once ready, so the lookup never suspends the whole app.
  const readyBotApp = () => subject()?.bot && !subject()?.deleted && botApp.state === 'ready' ? botApp() : null;
  function addBotToSpace() {
    const current = subject();
    if (!current || !canAddBot()) return;
    openBotInstall({ clientId: botClientId(current) });
    closeUserProfileFullModal();
  }
  const [tab, setTab] = createSignal<ProfileTab>('profile');
  const memberSpaceId = () => subject()?.spaceId || roleEditCtx()?.spaceId;
  // Recent activity (GET /users/:id/recent-activity, or @me for oneself, which also says
  // whether it is on), loaded once per subject like the mutuals.
  const [recent, setRecent] = createSignal<RecentActivityState | null>(null);
  let recentLoadToken = 0;
  const recentApplies = () => instance.recentActivity && !subject()?.bot && !subject()?.system && !subject()?.deleted;
  /** The Activity tab: someone playing now, or with recent games, and always one's own. */
  const showActivityTab = () =>
    !subject()?.bot &&
    !subject()?.deleted &&
    (!!activityOf(subject()?.userId) || (recent()?.games.length ?? 0) > 0 || (isSelf() && recentApplies()));
  const showTabs = () => !isSelf() || !!memberSpaceId() || showActivityTab();
  const activeTab = (): ProfileTab =>
    (tab() === 'mutual' && isSelf()) || (tab() === 'member' && !memberSpaceId()) || (tab() === 'activity' && !showActivityTab())
      ? 'profile'
      : tab();
  const [mutualLoading, setMutualLoading] = createSignal(false);
  const [mutualLoadedFor, setMutualLoadedFor] = createSignal<string | null>(null);
  const [mutualFailures, setMutualFailures] = createSignal(0);
  /** The server's answer for the subject: friends of both, spaces both are in (ids). */
  const [mutualIds, setMutualIds] = createSignal<{ friends: Set<string>; spaces: Set<string> }>({ friends: new Set(), spaces: new Set() });
  let mutualLoadToken = 0;

  const canEditMemberRoles = createMemo(() => {
    const ctx = roleEditCtx();
    if (!ctx?.canManageMemberRoles || !subject()) return false;
    return ctx.spaceRoles.some((r) => r.name !== EVERYONE_ROLE_NAME);
  });
  const emptyRolesLabel = createMemo(() => {
    const ctx = roleEditCtx();
    if (!ctx || rolesForMemberProfile(ctx.subjectRoleIds, ctx.spaceRoles)?.length) return '';
    return canEditMemberRoles() ? t('profile.noRolesYetEditable') : t('profile.noRolesAssigned');
  });
  const showRolesSection = createMemo(
    () => !!roleEditCtx() || !!subject()?.spaceRoles?.length,
  );

  // The server knows both accounts' friends and spaces (GET /users/:id/mutuals); the client
  // only names them, from its own friend list and spaces.
  const sharedSpaces = createMemo(() => {
    const ids = mutualIds().spaces;
    return spaces.spaces.filter((space) => ids.has(space.id));
  });

  const mutualFriends = createMemo(() => {
    const ids = mutualIds().friends;
    return relationships.relationships.filter((rel) => rel.type === RelType.Friend && ids.has(rel.user.id));
  });

  const tabItems = (): { id: ProfileTab; label: string }[] => {
    const items: { id: ProfileTab; label: string }[] = [{ id: 'profile', label: t('profile.tabs.profile') }];
    if (showActivityTab()) items.push({ id: 'activity', label: t('profile.tabs.activity') });
    if (memberSpaceId()) items.push({ id: 'member', label: t('profile.tabs.member') });
    if (!isSelf()) items.push({ id: 'mutual', label: t('profile.tabs.mutual') });
    return items;
  };

  // A new subject starts on the profile tab with no stale shared-space result.
  let lastSubjectId: string | null = null;
  createEffect(() => {
    const id = subject()?.userId ?? null;
    if (id === lastSubjectId) return;
    lastSubjectId = id;
    mutualLoadToken++;
    setTab('profile');
    setMutualLoadedFor(null);
    setMutualFailures(0);
    setMutualLoading(false);
    setMutualIds({ friends: new Set(), spaces: new Set() });
    recentLoadToken++;
    setRecent(null);
  });

  createEffect(() => {
    const current = subject();
    if (!userProfileFullModal.open || !current || !recentApplies()) return;
    if (recent()?.userId === current.userId) return;
    void loadRecent(current.userId, isSelf());
  });

  async function loadRecent(userId: string, self: boolean): Promise<void> {
    const token = ++recentLoadToken;
    setRecent({ userId, loading: true, failed: false, games: [] });
    try {
      const res = self ? await getMyRecentActivity() : await getRecentActivity(userId);
      if (token !== recentLoadToken) return;
      const games = normalizeRecentGames(res?.games);
      for (const g of games) primeGameDetails(g.name, g.game);
      const enabled = self ? (res as { enabled?: boolean }).enabled === true : undefined;
      setRecent({ userId, loading: false, failed: false, enabled, games });
    } catch {
      if (token !== recentLoadToken) return;
      setRecent({ userId, loading: false, failed: true, games: [] });
    }
  }

  function openActivitySettings() {
    closeUserProfileFullModal();
    openUserSettings('activity');
  }

  // Asked of the server when another profile opens, so the tab counts can appear.
  createEffect(() => {
    const current = subject();
    if (!userProfileFullModal.open || !current || isSelf()) return;
    if (mutualLoading() || mutualLoadedFor() === current.userId) return;
    void loadMutualData(current.userId);
  });

  async function loadMutualData(userId: string): Promise<void> {
    const token = ++mutualLoadToken;
    setMutualLoading(true);
    setMutualFailures(0);
    try {
      const m = await getUserMutuals(userId);
      if (token !== mutualLoadToken) return;
      setMutualIds({ friends: new Set(m.friends ?? []), spaces: new Set(m.spaces ?? []) });
    } catch {
      if (token !== mutualLoadToken) return;
      setMutualFailures(1);
    }
    setMutualLoadedFor(userId);
    setMutualLoading(false);
  }

  function retryMutualData() {
    setMutualFailures(0);
    setMutualLoadedFor(null);
  }

  function openMutualSpace(spaceId: string) {
    closeUserProfileFullModal();
    navigate(`/spaces/${spaceId}`);
  }

  function openMutualFriend(rel: Relationship) {
    openUserProfileFullModal(profileSubjectFromRelationship(rel), {
      currentUserId: userProfileFullModal.currentUserId,
      onMessageUser: userProfileFullModal.onMessageUser,
    });
  }

  function handleRolesSaved(roleIds: string[]) {
    const ctx = roleEditCtx();
    if (!ctx) return;
    setUserProfileFullModal('spaceRoleContext', 'subjectRoleIds', roleIds);
    setUserProfileFullModal('subject', 'spaceRoles', rolesForMemberProfile(roleIds, ctx.spaceRoles));
    setUserProfileFullModal('subject', 'nameColor', memberNameColorHex(roleIds, ctx.spaceRoles));
    ctx.onMemberRolesUpdated?.();
  }

  const showFacts = () => !!subject()?.birthday || (
    !subject()?.deleted && !!accountCreatedAt(subject()?.originId || subject()?.userId)
  );

  function messageUser() {
    const current = subject();
    const send = userProfileFullModal.onMessageUser;
    if (!current || current.deleted || isSelf() || !send) return;
    closeUserProfileFullModal();
    send(current.userId);
  }

  function copyTag() {
    const s = subject();
    if (!s) return;
    void navigator.clipboard.writeText(formatHandle({ username: s.username, home_domain: s.homeDomain }));
  }

  function openActionsMenu(e: MouseEvent) {
    const s = subject();
    if (!s) return;
    const extraItems: ContextMenuItem[] = [];
    if (!isSelf()) {
      extraItems.push({
        label: t('safety.title'),
        icon: 'fa-shield-halved',
        onClick: () => {
          openSafetyNumberModal({ userId: s.userId, displayName: s.displayName });
          closeUserProfileFullModal();
        },
      });
    }
    extraItems.push({ label: t('common.close'), icon: 'fa-xmark', onClick: () => closeUserProfileFullModal() });

    showContextMenu(
      e,
      buildUserMenuItems({
        userId: s.userId,
        deleted: s.deleted,
        username: s.username,
        displayName: s.displayName,
        homeDomain: s.homeDomain,
        currentUserId: userProfileFullModal.currentUserId,
        bot: s.bot,
        spaceId: s.spaceId,
        onMessage:
          !isSelf() && userProfileFullModal.onMessageUser
            ? (id) => {
                const fn = userProfileFullModal.onMessageUser;
                closeUserProfileFullModal();
                fn?.(id);
              }
            : undefined,
        extraItems,
      }),
    );
  }

  return (
    <Show when={userProfileFullModal.open && subject()}>
      <ResponsiveDialog
        size="xl"
        onClose={closeUserProfileFullModal}
        labelledBy="user-profile-full-title"
        unpadded
        closeButton
        panelClass="!bg-popover text-foreground overflow-hidden md:!max-h-[min(90dvh,760px)]"
        bodyClass="overflow-x-hidden"
      >
        <div class="relative shrink-0">
          <ProfileBanner banner={subject()?.banner} class="h-36 w-full md:h-44" />
          <div class="pointer-events-none absolute inset-x-0 top-0 h-36 bg-gradient-to-b from-black/15 to-transparent md:h-44" />
          <div class="absolute end-14 top-4 z-10">
            <IconButton
              tone="overlay"
              icon="fa-solid fa-ellipsis"
              label={t('profile.moreActions')}
              aria-haspopup="menu"
              aria-expanded={contextMenuState().open}
              onClick={openActionsMenu}
            />
          </div>
          <div class="relative -mt-12 flex items-end justify-between gap-4 px-5 md:-mt-14 md:px-7">
            <div class="presence-host inline-block">
              <MessageAvatar
                name={subject()!.displayName}
                avatar={subject()!.avatar}
                user={subject()}
                animate
                class="size-24 border-[5px] border-popover text-2xl font-semibold md:size-28"
              />
              <PresenceBadge userId={subject()!.userId} />
            </div>
            <div class="mb-1 flex flex-wrap justify-end gap-2">
              <Show when={canAddBot()}>
                <Button onClick={addBotToSpace} class="gap-2"><Icon class="fa-solid fa-plus size-4" aria-hidden="true" />{t('profile.addToSpace')}</Button>
              </Show>
              <Show when={!isSelf() && !subject()?.deleted && userProfileFullModal.onMessageUser}>
                <Button onClick={messageUser} class="gap-2">
                  <Icon name="pm" class="size-[18px]" aria-hidden="true" />
                  {t('friends.actions.message')}
                </Button>
              </Show>
            </div>
          </div>
        </div>

        <div class="px-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-4 md:px-7 md:pb-7">
          <div class="flex flex-col gap-5">
            <div class="space-y-3">
              <div class="[&_h2]:text-2xl [&_h2]:tracking-tight md:[&_h2]:text-[28px]">
                <ProfileIdentity
                  headingLevel="h2"
                  id="user-profile-full-title"
                  displayName={subject()!.displayName}
                  secondaryName={subject()!.globalName}
                  username={subject()!.username}
                  homeDomain={subject()!.homeDomain}
                  alwaysShowDomain
                  bot={subject()!.bot}
                  system={subject()!.system}
                  publicFlags={subject()!.publicFlags}
                  pronouns={subject()!.pronouns}
                  isBirthday={subject()!.birthdayToday}
                  nameColor={subject()!.nameColor}
                  onCopyTag={copyTag}
                />
              </div>
              <Show when={subject()?.aboutMe?.trim()}>
                <MessageBody compactInvites text={subject()!.aboutMe!.trim()} class="max-w-prose break-words text-sm leading-relaxed text-foreground/80" />
              </Show>
            </div>

            <Show when={activeTab() !== 'activity'}>
              <ProfileActivity userId={subject()?.userId} />
            </Show>

            <Show when={showTabs()}>
              <div class="pt-1">
                <ProfileTabBar value={activeTab()} onChange={(next) => setTab(next)} items={tabItems()} />
              </div>
            </Show>

            {/* One scroller for the whole modal (the dialog's body): a tab keeps a minimum height so
                switching tabs does not make the modal jump, but never scrolls on its own. */}
            <div
              role={showTabs() ? 'tabpanel' : undefined}
              id={showTabs() ? `profile-full-panel-${activeTab()}` : undefined}
              aria-labelledby={showTabs() ? `profile-full-tab-${activeTab()}` : undefined}
              class={showTabs() ? 'min-h-[clamp(12rem,28dvh,16rem)]' : ''}
            >
              <Switch>
                <Match when={activeTab() === 'profile'}>
                  <div class="min-w-0 space-y-4">
                    <section class="rounded-2xl border border-border/60 bg-background/30 p-4 sm:p-5">
                      <p class={`mb-3 ${appSectionLabel}`}>{t('settings.profile.bio')}</p>
                      <ProfileBio bio={subject()?.bio} fallback={<p class="text-sm leading-relaxed text-muted-foreground">{t('profile.noBio')}</p>} />
                    </section>
                    <ProfileConnections userId={subject()?.userId} class="rounded-2xl border border-border/60 bg-background/30 p-4" />
                    <Show when={showFacts()}>
                      <div class="flex flex-wrap gap-x-8 gap-y-4 px-1">
                        <Show when={!subject()?.deleted}>
                          <ProfileMemberSince userId={subject()?.userId} originId={subject()?.originId} homeDomain={subject()?.homeDomain} />
                        </Show>
                        <ProfileBirthday birthday={subject()?.birthday} />
                      </div>
                    </Show>
                  </div>
                </Match>
                <Match when={activeTab() === 'activity'}>
                  <ProfileRecentActivity
                    userId={subject()!.userId}
                    isSelf={isSelf()}
                    state={recent()}
                    onRetry={() => {
                      const id = subject()?.userId;
                      if (id) void loadRecent(id, isSelf());
                    }}
                    onOpenSettings={isSelf() ? openActivitySettings : undefined}
                  />
                </Match>
                <Match when={activeTab() === 'member'}>
                  <section class="min-w-0 space-y-5 rounded-2xl border border-border/60 bg-background/30 p-4 sm:p-5">
                    <div>
                      <p class={appSectionLabel}>{t('profile.tabs.member')}</p>
                      <p class="mt-1 text-base font-semibold">{spaces.spaces.find((space) => space.id === memberSpaceId())?.name || t('profile.spaceDetails')}</p>
                      <p class="mt-1 break-words text-sm text-muted-foreground">{subject()?.displayName}</p>
                    </div>
                    <Show when={showRolesSection()}>
                      <div class="min-w-0">
                        <div class="mb-2 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                          <p class={appSectionLabel}>{t('profile.roles')}</p>
                          <Show when={emptyRolesLabel()}>
                            {(label) => <p class="text-xs text-muted-foreground">{label()}</p>}
                          </Show>
                        </div>
                        <Show
                          when={roleEditCtx()}
                          fallback={
                            <Show
                              when={subject()?.spaceRoles?.length}
                              fallback={<p class="text-xs text-muted-foreground">{t('profile.noRolesAssigned')}</p>}
                            >
                              <div class="flex flex-wrap gap-1.5">
                                <For each={subject()!.spaceRoles!}>{(role) => <RolePill role={role} />}</For>
                              </div>
                            </Show>
                          }
                        >
                          {(ctx) => (
                            <MemberRolesEditor
                              spaceId={ctx().spaceId}
                              userId={subject()!.userId}
                              spaceRoles={ctx().spaceRoles}
                              roleIds={ctx().subjectRoleIds}
                              canManage={canEditMemberRoles()}
                              viewerHighestPosition={ctx().viewerHighestPosition}
                              onSaved={handleRolesSaved}
                            />
                          )}
                        </Show>
                      </div>
                    </Show>
                    <ProfileMemberSince joinedSpaceLabel={subject()?.joinedAtLabel} spaceId={memberSpaceId()} />
                  </section>
                </Match>
                <Match when={activeTab() === 'mutual'}>
                  <Show when={!mutualLoading()} fallback={<MutualLoadingPanel />}>
                    <div class="grid min-w-0 items-start gap-5 md:grid-cols-2">
                      <Show when={mutualFailures() > 0}><div class="md:col-span-2"><MutualLoadWarning onRetry={retryMutualData} /></div></Show>
                      <section class={`min-w-0 space-y-3 ${subject()?.bot ? 'md:col-span-2' : ''}`}>
                        <h3 id="profile-mutual-spaces-heading" class={appSectionLabel}>{t('profile.tabs.mutualSpaces')} ({sharedSpaces().length})</h3>
                        <Show when={sharedSpaces().length > 0} fallback={<EmptyState icon="fa-solid fa-layer-group" title={t('profile.mutual.spacesEmptyTitle')} body={t('profile.mutual.spacesEmptyBody', { name: subject()!.displayName })} />}>
                          <div class={mutualListClass} role="region" aria-labelledby="profile-mutual-spaces-heading" tabIndex={0}>
                            <For each={sharedSpaces()}>{(space) => <MutualSpaceRow space={space} onOpen={() => openMutualSpace(space.id)} />}</For>
                          </div>
                        </Show>
                      </section>
                      <Show when={!subject()?.bot}>
                        <section class="min-w-0 space-y-3">
                          <h3 id="profile-mutual-friends-heading" class={appSectionLabel}>{t('profile.tabs.mutualFriends')} ({mutualFriends().length})</h3>
                          <Show when={mutualFriends().length > 0} fallback={<EmptyState icon="fa-solid fa-user-group" title={t('profile.mutual.friendsEmptyTitle')} body={t('profile.mutual.friendsEmptyBody', { name: subject()!.displayName })} />}>
                            <div class={mutualListClass} role="region" aria-labelledby="profile-mutual-friends-heading" tabIndex={0}>
                              <For each={mutualFriends()}>{(rel) => <MutualFriendRow rel={rel} onOpen={() => openMutualFriend(rel)} />}</For>
                            </div>
                          </Show>
                        </section>
                      </Show>
                    </div>
                  </Show>
                </Match>
              </Switch>
            </div>
          </div>
        </div>
      </ResponsiveDialog>
    </Show>
  );
};