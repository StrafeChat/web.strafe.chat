import { Icon } from '../components/ui/Icon';
import type { Component, JSX } from 'solid-js';
import { MobileRailsOpenButton } from '../components/layout/MobileRailsOpenButton';
import { createSignal, For, Show } from 'solid-js';
import { useNavigate } from '@solidjs/router';
import {
  relationships,
  RelType,
  friendDisplayName,
  loadRelationships,
  removeRelationshipLocally,
} from '../stores/relationships';
import type { Relationship } from '../api/relationships';
import { presence, isPresentStatus, activityOf, customStatusOf, listeningOf } from '../stores/presence';
import { StatusLine } from '../components/ActivityStatus';
import { PresenceBadge } from '../components/PresenceDot';
import { MessageAvatar } from '../components/messageList/MessageAvatar';
import { sendFriendRequest, putRelationship, removeRelationship, unblockUser, unignoreUser } from '../api/relationships';
import { createPM } from '../api/rooms';
import { addOrUpdateRoom } from '../stores/rooms';
import { instance, formatHandle } from '../stores/instance';
import { auth } from '../stores/auth';
import { translateCaughtApiError } from '../lib/formatApiError';
import { Input } from '../components/ui/Input';
import { Button } from '../components/ui/Button';
import { Tabs } from '../components/ui/Tabs';
import { SearchInput } from '../components/ui/SearchInput';
import { EmptyState } from '../components/ui/EmptyState';
import { showContextMenu } from '../stores/contextMenu';
import { openUserProfileFullModal } from '../stores/userProfileFullModal';
import { profileSubjectFromRelationship } from '../lib/relationshipProfile';
import { ResponsiveDialog } from '../components/ui/ResponsiveDialog';
import { appDialogActions, appPageHeader, appPageTitle, appSectionLabel, appContentBand } from '../theme/appChrome';
import { t } from '../i18n';

type TabId = 'online' | 'all' | 'pending' | 'blocked';

function friendStatusText(rel: Relationship): string | undefined {
  // Hidden unless they're present (online/idle/dnd) - the same rule the space members list
  // uses, so an offline friend never shows a stale custom status.
  const st = presence.byUser[rel.user.id]?.status ?? rel.user.presence?.status;
  if (!isPresentStatus(st)) return undefined;
  // The store's whenever it knows them, never falling back past a cleared one.
  return customStatusOf(rel.user.id, rel.user.presence);
}

/** The username, plus @domain for someone on another instance. */
function userTag(rel: Relationship): string {
  return formatHandle(rel.user);
}

/** The same grammar equinox accepts: a username, optionally @domain[:port]. */
const HANDLE_RE = /^([A-Za-z0-9_.-]{2,32})(?:@([A-Za-z0-9.-]+(?::\d+)?))?$/;

const TAB_IDS: TabId[] = ['online', 'all', 'pending', 'blocked'];

/** A round action button on a friend row (Discord's): icon only, named by its tooltip. */
const RowAction: Component<{
  icon: string;
  label: string;
  onClick: () => void;
  tone?: 'default' | 'accept' | 'danger';
  busy?: boolean;
}> = (props) => (
  <button
    type="button"
    aria-label={props.label}
    data-tooltip={props.label}
    disabled={props.busy}
    onClick={(e) => {
      e.stopPropagation();
      props.onClick();
    }}
    class={`flex size-9 items-center justify-center rounded-full bg-muted/70 text-sm text-muted-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60 group-hover/friend:bg-background/70 ${
      props.tone === 'accept'
        ? 'hover:!bg-success/15 hover:text-success'
        : props.tone === 'danger'
          ? 'hover:!bg-destructive/15 hover:text-destructive'
          : 'hover:text-foreground'
    }`}
  >
    <Show when={!props.busy} fallback={<span class="size-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />}>
      <Icon class={`fa-solid ${props.icon}`} aria-hidden="true" />
    </Show>
  </button>
);

/** One person row - the same shape in every tab, only the trailing actions differ. */
const FriendRow: Component<{
  rel: Relationship;
  showPresence?: boolean;
  /** Dim the avatar (blocked / outgoing). */
  muted?: boolean;
  /** A line under the name in place of their status (pending, blocked). */
  note?: string;
  actions: JSX.Element;
  onOpenProfile: () => void;
  onContextMenu?: (e: MouseEvent) => void;
}> = (props) => (
  <div
    role="button"
    tabIndex={0}
    data-avatar-hover
    data-friend-row={props.rel.user.id}
    class="group/friend relative flex cursor-pointer items-center gap-3 rounded-lg border-t border-border/40 px-3 py-2.5 transition-colors first:border-t-transparent hover:border-transparent hover:bg-accent/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring [&:hover+*]:border-t-transparent"
    onClick={() => props.onOpenProfile()}
    onKeyDown={(e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        props.onOpenProfile();
      }
    }}
    onContextMenu={(e) => props.onContextMenu?.(e)}
  >
    <div class={`presence-host shrink-0 ${props.muted ? 'opacity-60' : ''}`}>
      <MessageAvatar name={friendDisplayName(props.rel)} avatar={props.rel.user.avatar} user={props.rel.user} class="size-9 text-sm" />
      <Show when={props.showPresence}>
        <PresenceBadge userId={props.rel.user.id} />
      </Show>
    </div>
    <div class="min-w-0 flex-1">
      <div class="flex min-w-0 items-baseline gap-1.5">
        <span class="truncate text-[15px] font-semibold leading-5 text-foreground">{friendDisplayName(props.rel)}</span>
        <span class="hidden truncate text-xs text-muted-foreground group-hover/friend:inline">{userTag(props.rel)}</span>
      </div>
      {/* A note (pending, blocked) first; else their custom status and what they are playing
          (both share the line, StatusLine), then their presence. */}
      <Show
        when={props.note}
        fallback={
          <StatusLine
            activity={props.showPresence ? activityOf(props.rel.user.id) : undefined}
            listening={props.showPresence ? listeningOf(props.rel.user.id) : undefined}
            customStatus={friendStatusText(props.rel)}
            fallback={props.showPresence ? statusLabel(props.rel) : userTag(props.rel)}
            class="block truncate text-[13px] leading-5 text-muted-foreground"
          />
        }
      >
        <div class="truncate text-[13px] leading-5 text-muted-foreground">{props.note}</div>
      </Show>
    </div>
    <div class="flex shrink-0 items-center gap-2">{props.actions}</div>
  </div>
);

/** A friend's live status, with the stored one only until the gateway says otherwise. */
function friendStatus(rel: Relationship): string | undefined {
  return presence.byUser[rel.user.id]?.status ?? rel.user.presence?.status;
}

function statusLabel(rel: Relationship): string {
  const st = friendStatus(rel);
  return isPresentStatus(st) ? t(`presence.${st}`) : t('presence.offline');
}

/** A titled list of rows; says so when the search leaves nobody in it. */
const FriendSection: Component<{ title: string; empty: boolean; children: JSX.Element }> = (props) => (
  <section>
    <h3 class={`mb-2 px-3 ${appSectionLabel}`}>{props.title}</h3>
    <Show when={!props.empty} fallback={<p class="px-3 py-6 text-sm text-muted-foreground">{t('friends.noMatch')}</p>}>
      <div class="flex flex-col">{props.children}</div>
    </Show>
  </section>
);

const byName = (a: Relationship, b: Relationship) =>
  friendDisplayName(a).localeCompare(friendDisplayName(b), undefined, { sensitivity: 'base' });

const FriendsPage: Component = () => {
  const navigate = useNavigate();
  const [tab, setTab] = createSignal<TabId>('all');
  const [showAddModal, setShowAddModal] = createSignal(false);
  const [addHandle, setAddHandle] = createSignal('');
  const [addError, setAddError] = createSignal('');
  const [addLoading, setAddLoading] = createSignal(false);
  const [copiedHandle, setCopiedHandle] = createSignal(false);
  const [actionLoading, setActionLoading] = createSignal<string | null>(null);
  const [messageLoading, setMessageLoading] = createSignal<string | null>(null);

  /** This field is the local username, not the account's federation address. */
  const myHandle = () => auth.user?.username ?? '';

  let copiedTimer: ReturnType<typeof setTimeout> | undefined;
  function copyMyHandle() {
    void navigator.clipboard?.writeText(myHandle());
    setCopiedHandle(true);
    clearTimeout(copiedTimer);
    copiedTimer = setTimeout(() => setCopiedHandle(false), 1500);
  }

  function closeAddModal() {
    setShowAddModal(false);
    setAddError('');
    setAddHandle('');
  }

  async function handleAddFriend(e: Event) {
    e.preventDefault();
    const handle = addHandle().trim().replace(/^@/, '');
    setAddError('');
    if (!HANDLE_RE.test(handle)) {
      setAddError(t(instance.federationEnabled ? 'friends.errors.handleFormatFederated' : 'friends.errors.handleFormat'));
      return;
    }
    setAddLoading(true);
    try {
      await sendFriendRequest(handle);
      await loadRelationships();
      closeAddModal();
    } catch (err) {
      setAddError(translateCaughtApiError(err, t).join(' ') || t('friends.errors.sendFailed'));
    } finally {
      setAddLoading(false);
    }
  }

  async function handleAccept(rel: Relationship) {
    const id = rel.user.id;
    setActionLoading(id);
    try {
      await putRelationship(id);
      // RELATIONSHIP_ADD event will update the list
    } finally {
      setActionLoading(null);
    }
  }

  async function handleRemove(rel: Relationship) {
    const id = rel.user.id;
    setActionLoading(id);
    try {
      await removeRelationship(id);
      removeRelationshipLocally(id);
    } finally {
      setActionLoading(null);
    }
  }

  /** Unblock or stop ignoring; the RELATIONSHIP_* event that follows updates the list. */
  async function runAction(rel: Relationship, action: (userId: string) => Promise<void>) {
    setActionLoading(rel.user.id);
    try {
      await action(rel.user.id);
    } catch (err) {
      console.error('Relationship change failed:', err);
    } finally {
      setActionLoading(null);
    }
  }

  async function handleMessageForUser(userId: string) {
    setMessageLoading(userId);
    try {
      const room = await createPM(userId);
      addOrUpdateRoom(room);
      navigate(`/rooms/${room.id}`);
    } catch (err) {
      console.error('Open PM failed:', err);
    } finally {
      setMessageLoading(null);
    }
  }

  function handleMessage(rel: Relationship) {
    return handleMessageForUser(rel.user.id);
  }

  function openProfile(rel: Relationship) {
    openUserProfileFullModal(profileSubjectFromRelationship(rel), {
      currentUserId: auth.user?.id,
      onMessageUser: rel.type === RelType.Friend ? (userId) => void handleMessageForUser(userId) : undefined,
    });
  }

  const friends = () => relationships.relationships.filter((r) => r.type === RelType.Friend);
  const incoming = () => relationships.relationships.filter((r) => r.type === RelType.IncomingRequest);
  const outgoing = () => relationships.relationships.filter((r) => r.type === RelType.OutgoingRequest);
  const blocked = () => relationships.relationships.filter((r) => r.type === RelType.Blocked);
  // Someone both blocked and ignored is listed once, as blocked.
  const ignored = () => relationships.relationships.filter((r) => r.user_ignored && r.type !== RelType.Blocked);
  // Anyone who is not offline: online, idle and do-not-disturb alike (Discord's Online tab).
  const onlineFriends = () => friends().filter((r) => isPresentStatus(friendStatus(r)));

  const hasAny = () =>
    friends().length > 0 || incoming().length > 0 || outgoing().length > 0 || blocked().length > 0 || ignored().length > 0;

  const hasTabContent = () => {
    switch (tab()) {
      case 'online':
        return onlineFriends().length > 0;
      case 'all':
        return friends().length > 0;
      case 'pending':
        return incoming().length > 0 || outgoing().length > 0;
      case 'blocked':
        return blocked().length > 0 || ignored().length > 0;
      default:
        return false;
    }
  };

  const showEmptyState = () => !relationships.loading && !hasTabContent();

  const pendingCount = () => incoming().filter((r) => !r.user_ignored).length;

  const tabItems = () =>
    TAB_IDS.map((id) => ({
      id,
      label: id === 'pending' && pendingCount() > 0 ? t('friends.tabs.pendingCount', { count: pendingCount() }) : t(`friends.tabs.${id}`),
    }));

  function friendMenu(rel: Relationship) {
    return (e: MouseEvent) =>
      showContextMenu(e, [
        { label: t('profile.viewFull'), icon: 'fa-id-badge', onClick: () => openProfile(rel) },
        { label: t('friends.actions.message'), icon: 'fa-message', onClick: () => handleMessage(rel) },
        { label: t('userArea.copyUsername'), icon: 'fa-copy', onClick: () => navigator.clipboard.writeText(userTag(rel)) },
        {
          label: t('friends.actions.removeFriend'),
          icon: 'fa-user-minus',
          danger: true,
          onClick: () => handleRemove(rel).catch(() => {}),
        },
      ]);
  }

  function incomingMenu(rel: Relationship) {
    return (e: MouseEvent) =>
      showContextMenu(e, [
        { label: t('profile.viewFull'), icon: 'fa-id-badge', onClick: () => openProfile(rel) },
        { label: t('friends.actions.accept'), icon: 'fa-user-plus', onClick: () => void handleAccept(rel) },
        {
          label: t('friends.actions.decline'),
          icon: 'fa-user-xmark',
          danger: true,
          onClick: () => void handleRemove(rel),
        },
      ]);
  }

  function outgoingMenu(rel: Relationship) {
    return (e: MouseEvent) =>
      showContextMenu(e, [
        { label: t('profile.viewFull'), icon: 'fa-id-badge', onClick: () => openProfile(rel) },
        { label: t('common.cancel'), icon: 'fa-xmark', onClick: () => void handleRemove(rel) },
      ]);
  }

  const [query, setQuery] = createSignal('');
  /** The tab's people matching the search, by name. */
  const matching = (list: Relationship[]) => {
    const q = query().trim().toLowerCase();
    const out = q
      ? list.filter((r) => friendDisplayName(r).toLowerCase().includes(q) || r.user.username.toLowerCase().includes(q))
      : list;
    return [...out].sort(byName);
  };

  const friendActions = (rel: Relationship) => (
    <>
      <RowAction icon="fa-message" label={t('friends.actions.message')} busy={messageLoading() === rel.user.id} onClick={() => void handleMessage(rel)} />
      <RowAction
        icon="fa-ellipsis-vertical"
        label={t('friends.actions.more')}
        onClick={() => {
          const row = document.querySelector(`[data-friend-row="${rel.user.id}"]`);
          const r = row?.getBoundingClientRect();
          friendMenu(rel)(new MouseEvent('contextmenu', { clientX: r ? r.right - 40 : 0, clientY: r ? r.bottom - 8 : 0 }));
        }}
      />
    </>
  );

  const addFriendButton = (size: 'sm' | 'md' = 'md') => (
    <Button size={size} class="shrink-0 whitespace-nowrap" onClick={() => setShowAddModal(true)}>
      <Icon class="fa-solid fa-user-plus text-xs" aria-hidden="true" />
      {t('friends.addFriend')}
    </Button>
  );

  return (
    <div class="flex min-h-0 flex-1 flex-col bg-transparent">
      <Show when={showAddModal()}>
          <ResponsiveDialog
            size="sm"
            onClose={closeAddModal}
            dismissible={!addLoading()}
            title={t('friends.addFriend')}
            description={t(instance.federationEnabled ? 'friends.addHelpFederated' : 'friends.addHelp')}
          >
            <form onSubmit={handleAddFriend} class="space-y-4">
              <Input
                type="text"
                label={t('friends.username')}
                placeholder={instance.federationEnabled ? 'turtle@their.instance' : 'turtle'}
                value={addHandle()}
                onInput={(e) => {
                  setAddHandle(e.currentTarget.value);
                  setAddError('');
                }}
                disabled={addLoading()}
                autocomplete="off"
                autocapitalize="off"
                spellcheck={false}
                autofocus
                error={addError() || undefined}
                class="font-mono"
              />
              <Show when={myHandle()}>
                <p class="flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
                  <span>{t('friends.yourHandle')}</span>
                  <button
                    type="button"
                    class="inline-flex items-center gap-1.5 rounded font-mono text-foreground hover:underline"
                    data-tooltip={t('userArea.copyUsername')}
                    onClick={copyMyHandle}
                  >
                    {myHandle()}
                    <Icon class={`text-[0.7rem] ${copiedHandle() ? 'fa-solid fa-check text-primary' : 'fa-regular fa-copy'}`} aria-hidden="true" />
                  </button>
                  <span class="sr-only" aria-live="polite">{copiedHandle() ? t('friends.copied') : ''}</span>
                </p>
              </Show>
              <div class={appDialogActions}>
                <Button type="button" variant="outline" onClick={closeAddModal} disabled={addLoading()}>
                  {t('common.cancel')}
                </Button>
                <Button type="submit" loading={addLoading()} disabled={!addHandle().trim()}>
                  {t('friends.sendRequest')}
                </Button>
              </div>
            </form>
          </ResponsiveDialog>
      </Show>
      <div class={`${appPageHeader} gap-3`}>
        <MobileRailsOpenButton />
        <div class="flex min-w-0 items-center gap-2">
          <Icon class="fa-solid fa-user-group shrink-0 text-muted-foreground" aria-hidden="true" />
          <h1 class={appPageTitle}>{t('nav.friends')}</h1>
        </div>
        {/* Four tabs, a title and a button do not fit in 375px: on a phone the tabs get
            a row of their own under the header. Same signal either way. */}
        <Tabs<TabId>
          size="sm"
          aria-label={t('friends.listAria')}
          value={tab()}
          onChange={(v) => setTab(v)}
          items={tabItems()}
          class="ms-1 max-md:hidden"
        />
        <div class="ms-auto shrink-0">{addFriendButton('sm')}</div>
      </div>
      <div class={`${appContentBand} shrink-0 px-3 py-2 md:hidden`}>
        <Tabs<TabId>
          size="sm"
          aria-label={t('friends.listAria')}
          value={tab()}
          onChange={(v) => setTab(v)}
          items={tabItems()}
          class="w-full"
        />
      </div>
      <div class="flex min-h-0 flex-1 flex-col overflow-y-auto bg-transparent">
        <Show when={relationships.loading}>
          <div class="flex flex-1 items-center justify-center p-8">
            <span class="size-6 animate-spin rounded-full border-2 border-primary border-t-transparent" />
          </div>
        </Show>
        <Show when={!relationships.loading && !hasAny()}>
          <EmptyState
            size="page"
            align="start"
            icon="fa-solid fa-user-group"
            title={t('friends.empty.noneTitle')}
            body={t('friends.empty.noneBody')}
            action={addFriendButton()}
          />
        </Show>
        <Show when={!relationships.loading && hasAny() && showEmptyState()}>
          <EmptyState
            size="page"
            align="start"
            icon={
              tab() === 'blocked'
                ? 'fa-solid fa-ban'
                : tab() === 'pending'
                  ? 'fa-solid fa-envelope-open'
                  : 'fa-solid fa-user-group'
            }
            title={t(`friends.empty.${tab()}Title`)}
            body={t(`friends.empty.${tab()}Body`)}
            action={tab() !== 'online' && tab() !== 'blocked' ? addFriendButton() : undefined}
          />
        </Show>
        <Show when={!relationships.loading && hasAny() && !showEmptyState()}>
          <div class="mx-auto w-full max-w-5xl px-3 pb-6 pt-4 md:px-5">
            <SearchInput
              value={query()}
              onValueChange={setQuery}
              placeholder={t('friends.search')}
              aria-label={t('friends.search')}
              wrapperClass="mb-5"
            />
            <Show when={tab() === 'online'}>
              <FriendSection title={t('friends.sections.online', { count: matching(onlineFriends()).length })} empty={matching(onlineFriends()).length === 0}>
                <For each={matching(onlineFriends())}>
                  {(rel) => <FriendRow rel={rel} showPresence actions={friendActions(rel)} onOpenProfile={() => openProfile(rel)} onContextMenu={friendMenu(rel)} />}
                </For>
              </FriendSection>
            </Show>
            <Show when={tab() === 'all'}>
              <FriendSection title={t('friends.sections.all', { count: matching(friends()).length })} empty={matching(friends()).length === 0}>
                <For each={matching(friends())}>
                  {(rel) => <FriendRow rel={rel} showPresence actions={friendActions(rel)} onOpenProfile={() => openProfile(rel)} onContextMenu={friendMenu(rel)} />}
                </For>
              </FriendSection>
            </Show>
            <Show when={tab() === 'pending'}>
              <div class="space-y-6">
                <Show when={incoming().length > 0}>
                  <FriendSection title={t('friends.sections.incoming', { count: matching(incoming()).length })} empty={matching(incoming()).length === 0}>
                    <For each={matching(incoming())}>
                      {(rel) => (
                        <FriendRow
                          rel={rel}
                          note={t('friends.incomingRequest')}
                          actions={
                            <>
                              <RowAction icon="fa-check" tone="accept" label={t('friends.actions.accept')} busy={actionLoading() === rel.user.id} onClick={() => void handleAccept(rel)} />
                              <RowAction icon="fa-xmark" tone="danger" label={t('friends.actions.decline')} onClick={() => void handleRemove(rel)} />
                            </>
                          }
                          onOpenProfile={() => openProfile(rel)}
                          onContextMenu={incomingMenu(rel)}
                        />
                      )}
                    </For>
                  </FriendSection>
                </Show>
                <Show when={outgoing().length > 0}>
                  <FriendSection title={t('friends.sections.sent', { count: matching(outgoing()).length })} empty={matching(outgoing()).length === 0}>
                    <For each={matching(outgoing())}>
                      {(rel) => (
                        <FriendRow
                          rel={rel}
                          muted
                          note={t('friends.outgoingRequest')}
                          actions={<RowAction icon="fa-xmark" tone="danger" label={t('common.cancel')} busy={actionLoading() === rel.user.id} onClick={() => void handleRemove(rel)} />}
                          onOpenProfile={() => openProfile(rel)}
                          onContextMenu={outgoingMenu(rel)}
                        />
                      )}
                    </For>
                  </FriendSection>
                </Show>
              </div>
            </Show>
            <Show when={tab() === 'blocked'}>
              <div class="space-y-6">
                <Show when={blocked().length > 0}>
                  <FriendSection title={t('friends.sections.blocked', { count: matching(blocked()).length })} empty={matching(blocked()).length === 0}>
                    <For each={matching(blocked())}>
                      {(rel) => (
                        <FriendRow
                          rel={rel}
                          muted
                          note={t('friends.blockedNote')}
                          actions={<RowAction icon="fa-user-check" label={t('friends.actions.unblock')} busy={actionLoading() === rel.user.id} onClick={() => void runAction(rel, unblockUser)} />}
                          onOpenProfile={() => openProfile(rel)}
                        />
                      )}
                    </For>
                  </FriendSection>
                </Show>
                <Show when={ignored().length > 0}>
                  <FriendSection title={t('friends.sections.ignored', { count: matching(ignored()).length })} empty={matching(ignored()).length === 0}>
                    <For each={matching(ignored())}>
                      {(rel) => (
                        <FriendRow
                          rel={rel}
                          muted
                          note={t('friends.ignoredNote')}
                          actions={<RowAction icon="fa-eye" label={t('userMenu.unignore')} busy={actionLoading() === rel.user.id} onClick={() => void runAction(rel, unignoreUser)} />}
                          onOpenProfile={() => openProfile(rel)}
                        />
                      )}
                    </For>
                  </FriendSection>
                </Show>
              </div>
            </Show>
          </div>
        </Show>
      </div>
    </div>
  );
};

export default FriendsPage;
