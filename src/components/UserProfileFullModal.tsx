import { Icon } from './ui/Icon';
import type { Component } from 'solid-js';
import { createEffect, createMemo, createSignal, For, Match, onCleanup, onMount, Show, Switch } from 'solid-js';
import { useNavigate } from '@solidjs/router';
import { MessageAvatar } from './messageList/MessageAvatar';
import { MessageBody } from './messageList/MessageBody';
import { ProfileBio } from './ProfileBio';
import { IconButton } from './ui/IconButton';
import { Button } from './ui/Button';
import { getUserMutuals } from '../api/users';
import { ProfileBanner } from './ProfileBanner';
import { ProfileIdentity } from './ProfileIdentity';
import { ProfileBirthday } from './ProfileBirthday';
import { ProfileConnections } from './ProfileConnections';
import { accountCreatedAt, ProfileMemberSince } from './ProfileMemberSince';
import { RolePill } from './RolePill';
import { MemberRolesEditor } from './MemberRolesEditor';
import { PresenceDot } from './PresenceDot';
import { ProfileActivity } from './ActivityStatus';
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
import { formatHandle } from '../stores/instance';

const EVERYONE_ROLE_NAME = '@everyone';

type ProfileTab = 'profile' | 'friends' | 'spaces';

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
              class={`relative shrink-0 whitespace-nowrap pb-3 pt-1 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                props.value === item.id
                  ? 'text-primary'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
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
    <div class="relative shrink-0">
      <MessageAvatar
        name={friendDisplayName(props.rel)}
        avatar={props.rel.user.avatar}
        user={props.rel.user}
        class="size-9 text-[13px]"
      />
      <span class="absolute -bottom-px -end-px">
        <PresenceDot userId={props.rel.user.id} class="size-3.5" borderClass="border-card" />
      </span>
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
  const [tab, setTab] = createSignal<ProfileTab>('profile');
  const activeTab = (): ProfileTab =>
    isSelf() || (subject()?.bot && tab() === 'friends') ? 'profile' : tab();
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
    const loaded = mutualLoadedFor() === subject()?.userId;
    const items: { id: ProfileTab; label: string }[] = [
      { id: 'profile', label: t('profile.tabs.profile') },
    ];
    // Bots cannot be friends, so a bot's profile has no mutual-friends tab.
    if (!subject()?.bot) {
      items.push({
        id: 'friends',
        label: loaded
          ? `${t('profile.tabs.mutualFriends')} (${mutualFriends().length})`
          : t('profile.tabs.mutualFriends'),
      });
    }
    items.push({
      id: 'spaces',
      label: loaded
        ? `${t('profile.tabs.mutualSpaces')} (${sharedSpaces().length})`
        : t('profile.tabs.mutualSpaces'),
    });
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
  });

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

  const showFacts = () => showRolesSection() || !!subject()?.birthday || (
    !subject()?.deleted && (!!subject()?.joinedAtLabel || !!accountCreatedAt(subject()?.originId || subject()?.userId))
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
            <div class="relative inline-block">
              <MessageAvatar
                name={subject()!.displayName}
                avatar={subject()!.avatar}
                user={subject()}
                animate
                class="size-24 border-[5px] border-popover text-2xl font-semibold shadow-lg shadow-black/20 md:size-28"
              />
              <span class="absolute bottom-1 end-1">
                <PresenceDot userId={subject()!.userId} class="size-5" borderClass="border-popover" />
              </span>
            </div>
            <Show when={!isSelf() && !subject()?.deleted && userProfileFullModal.onMessageUser}>
              <Button onClick={messageUser} class="mb-1 gap-2">
                <Icon name="pm" class="size-[18px]" aria-hidden="true" />
                {t('friends.actions.message')}
              </Button>
            </Show>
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
                <MessageBody text={subject()!.aboutMe!.trim()} class="max-w-prose break-words text-sm leading-relaxed text-foreground/80" />
              </Show>
            </div>

            <ProfileActivity userId={subject()?.userId} />

            <Show when={!isSelf()}>
              <div class="pt-1">
                <ProfileTabBar value={tab()} onChange={(next) => setTab(next)} items={tabItems()} />
              </div>
            </Show>

            {/* One scroller for the whole modal (the dialog's body): a tab keeps a minimum height so
                switching tabs does not make the modal jump, but never scrolls on its own. */}
            <div
              role={!isSelf() ? 'tabpanel' : undefined}
              id={!isSelf() ? `profile-full-panel-${activeTab()}` : undefined}
              aria-labelledby={!isSelf() ? `profile-full-tab-${activeTab()}` : undefined}
              class={isSelf() ? '' : 'min-h-[clamp(12rem,28dvh,16rem)]'}
            >
              <Switch>
                <Match when={activeTab() === 'profile'}>
                  <div class={`grid items-start gap-4 ${showFacts() ? 'md:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]' : ''}`}>
                    <div class="min-w-0 space-y-4">
                      <section class="rounded-2xl border border-border/60 bg-background/30 p-4">
                        <p class={`mb-3 ${appSectionLabel}`}>{t('settings.profile.bio')}</p>
                        <ProfileBio
                          bio={subject()?.bio}
                          fallback={<p class="text-sm leading-relaxed text-muted-foreground">{t('profile.noBio')}</p>}
                        />
                      </section>
                      <ProfileConnections userId={subject()?.userId} class="rounded-2xl border border-border/60 bg-background/30 p-4" />
                    </div>
                    <Show when={showFacts()}>
                      <aside class="min-w-0 space-y-4 rounded-2xl border border-border/60 bg-background/30 p-4 [&>div+div]:border-t [&>div+div]:border-border/60 [&>div+div]:pt-4">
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

                        <Show when={!subject()?.deleted}>
                          <ProfileMemberSince
                            userId={subject()?.userId}
                            originId={subject()?.originId}
                            homeDomain={subject()?.homeDomain}
                            joinedSpaceLabel={subject()?.joinedAtLabel}
                            spaceId={subject()?.spaceId}
                          />
                        </Show>
                        <ProfileBirthday birthday={subject()?.birthday} />
                      </aside>
                    </Show>
                  </div>
                </Match>

                <Match when={activeTab() === 'friends'}>
                <Show when={mutualLoading()} fallback={
                  <div class="flex flex-col gap-3">
                    <Show when={mutualFailures() > 0}>
                      <MutualLoadWarning onRetry={retryMutualData} />
                    </Show>
                    <Show
                      when={mutualFriends().length > 0}
                      fallback={
                        <EmptyState
                          icon="fa-solid fa-user-group"
                          title={t('profile.mutual.friendsEmptyTitle')}
                          body={t('profile.mutual.friendsEmptyBody', { name: subject()!.displayName })}
                        />
                      }
                    >
                      <div class="overflow-hidden rounded-xl border border-border/70 bg-card/20">
                        <div class="divide-y divide-border/40">
                          <For each={mutualFriends()}>
                            {(rel) => (
                              <MutualFriendRow rel={rel} onOpen={() => openMutualFriend(rel)} />
                            )}
                          </For>
                        </div>
                      </div>
                    </Show>
                  </div>
                }>
                  <MutualLoadingPanel />
                </Show>
              </Match>

                <Match when={activeTab() === 'spaces'}>
                <Show when={mutualLoading()} fallback={
                  <div class="flex flex-col gap-3">
                    <Show when={mutualFailures() > 0}>
                      <MutualLoadWarning onRetry={retryMutualData} />
                    </Show>
                    <Show
                      when={sharedSpaces().length > 0}
                      fallback={
                        <EmptyState
                          icon="fa-solid fa-layer-group"
                          title={t('profile.mutual.spacesEmptyTitle')}
                          body={t('profile.mutual.spacesEmptyBody', { name: subject()!.displayName })}
                        />
                      }
                    >
                      <div class="overflow-hidden rounded-xl border border-border/70 bg-card/20">
                        <div class="divide-y divide-border/40">
                          <For each={sharedSpaces()}>
                            {(space) => (
                              <MutualSpaceRow space={space} onOpen={() => openMutualSpace(space.id)} />
                            )}
                          </For>
                        </div>
                      </div>
                    </Show>
                  </div>
                }>
                  <MutualLoadingPanel />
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