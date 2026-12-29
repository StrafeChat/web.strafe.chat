import { Icon } from '../ui/Icon';
import type { Component } from 'solid-js';
import { For, Show, createEffect, createMemo, createSignal, on, onCleanup } from 'solid-js';
import { FORUM_LAYOUT_GALLERY, FORUM_LAYOUT_LIST, FORUM_SORT_CREATION, type SpaceRoom } from '../../api/spaces';
import { listPosts, ROOM_TYPE_THREAD, type ForumPost } from '../../api/threads';
import { spaces } from '../../stores/spaces';
import { toggleReaction } from '../../stores/messages';
import { resolveSpaceUser } from '../../lib/spaceProfile';
import { formatMessageTimestamp } from '../../lib/utils/datetime';
import { emojiReactionKey } from '../../lib/forum';
import { Button } from '../ui/Button';
import { SearchInput } from '../ui/SearchInput';
import { Select } from '../ui/Select';
import { MessageAvatar } from '../messageList/MessageAvatar';
import { MessageBody } from '../messageList/MessageBody';
import { CreatePostModal } from './CreatePostModal';
import { ForumEmojiGlyph, ForumTagChip } from './ForumTagChip';
import { CoveredMedia } from '../AgeRestricted';
import { t } from '../../i18n';

const PAGE = 25;

/**
 * A forum room (Discord's forum channel): its guidelines, then its posts - each a thread with a
 * title, tags and a first message - searchable by title, filterable by tag, in the forum's
 * default order and layout (which the viewer can switch for themselves). The pinned post leads.
 * "New Post" opens the composer when the viewer may post (Send Messages in the forum).
 *
 * The list comes from GET /rooms/:id/posts, which carries each post's first message. Posts
 * already live in the spaces store (READY, THREAD_*); when theirs change - a new post, a reply,
 * a tag, a pin - the first page is fetched again, so the list stays current without its own
 * gateway handling.
 */
export const ForumView: Component<{
  forum: SpaceRoom;
  spaceId: string;
  canCreatePost: boolean;
  canManageThreads: boolean;
  canAttachFiles: boolean;
  canReact: boolean;
  onOpenPost: (postId: string) => void;
}> = (props) => {
  const settings = () => props.forum.forum;
  const [query, setQuery] = createSignal('');
  const [sort, setSort] = createSignal<'activity' | 'creation'>(
    settings()?.sort_order === FORUM_SORT_CREATION ? 'creation' : 'activity'
  );
  const [layout, setLayout] = createSignal(settings()?.layout ?? FORUM_LAYOUT_LIST);
  const [tagFilter, setTagFilter] = createSignal<string[]>([]);
  const [posts, setPosts] = createSignal<ForumPost[]>([]);
  const [hasMore, setHasMore] = createSignal(false);
  const [loading, setLoading] = createSignal(true);
  const [error, setError] = createSignal(false);
  const [showArchived, setShowArchived] = createSignal(false);
  const [archived, setArchived] = createSignal<ForumPost[] | null>(null);
  const [archivedMore, setArchivedMore] = createSignal(false);
  const [composing, setComposing] = createSignal(false);
  const [guidelinesOpen, setGuidelinesOpen] = createSignal(true);

  let seq = 0;
  let archivedSeq = 0;
  let nextBefore: string | undefined;
  let archivedBefore: string | undefined;

  // A different forum (switching rooms reuses the component) starts from its own defaults.
  createEffect(
    on(
      () => props.forum.id,
      () => {
        setSort(settings()?.sort_order === FORUM_SORT_CREATION ? 'creation' : 'activity');
        setLayout(settings()?.layout ?? FORUM_LAYOUT_LIST);
        setQuery('');
        setTagFilter([]);
        setShowArchived(false);
        archivedSeq++;
        setArchived(null);
      }
    )
  );

  async function load(more = false) {
    const mine = ++seq;
    if (!more) setLoading(true);
    try {
      const before = more ? nextBefore ?? posts().at(-1)?.id : undefined;
      const res = await listPosts(props.forum.id, {
        sort: sort(),
        tags: tagFilter(),
        q: query().trim() || undefined,
        before: before ? String(before) : undefined,
        limit: PAGE,
      });
      if (mine !== seq) return;
      nextBefore = res.next_before;
      setPosts((prev) => (more ? [...prev, ...res.posts] : res.posts));
      setHasMore(res.has_more);
      setError(false);
    } catch (err) {
      if (mine !== seq) return;
      console.error('Loading forum posts failed:', err);
      setError(true);
    } finally {
      if (mine === seq) setLoading(false);
    }
  }

  async function loadArchived(more = false) {
    const mine = ++archivedSeq;
    try {
      const before = more ? archivedBefore ?? archived()?.at(-1)?.id : undefined;
      const res = await listPosts(props.forum.id, {
        archived: true,
        tags: tagFilter(),
        q: query().trim() || undefined,
        before: before ? String(before) : undefined,
        limit: PAGE,
      });
      if (mine !== archivedSeq) return;
      archivedBefore = res.next_before;
      setArchived((prev) => (more ? [...(prev ?? []), ...res.posts] : res.posts));
      setArchivedMore(res.has_more);
    } catch (err) {
      if (mine !== archivedSeq) return;
      console.error('Loading archived posts failed:', err);
      setArchived([]);
    }
  }

  // Filters: fetch again (the search box waits for typing to settle).
  let searchTimer: ReturnType<typeof setTimeout> | undefined;
  createEffect(
    on([() => props.forum.id, sort, tagFilter], () => {
      void load();
      if (showArchived()) void loadArchived();
    })
  );
  createEffect(
    on(
      query,
      () => {
        clearTimeout(searchTimer);
        searchTimer = setTimeout(() => {
          void load();
          if (showArchived()) void loadArchived();
        }, 300);
      },
      { defer: true }
    )
  );

  // The store's view of this forum's posts: when it changes, so has the list.
  const storeSignature = createMemo(() =>
    (spaces.spaceRoomsBySpaceId[props.spaceId] ?? [])
      .filter((r) => r.type === ROOM_TYPE_THREAD && r.parent_id === props.forum.id)
      .map(
        (r) =>
          `${r.id}:${r.name}:${r.thread?.message_count ?? 0}:${r.thread?.archived ? 1 : 0}:${(r.post?.tags ?? []).join('.')}:${r.post?.pinned ? 1 : 0}`
      )
      .sort()
      .join('|')
  );
  let refreshTimer: ReturnType<typeof setTimeout> | undefined;
  createEffect(
    on(
      storeSignature,
      () => {
        clearTimeout(refreshTimer);
        refreshTimer = setTimeout(() => {
          void load();
          if (showArchived()) void loadArchived();
        }, 400);
      },
      { defer: true }
    )
  );
  onCleanup(() => {
    clearTimeout(searchTimer);
    clearTimeout(refreshTimer);
  });

  function toggleTagFilter(id: string) {
    setTagFilter((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  function toggleArchived() {
    const next = !showArchived();
    setShowArchived(next);
    if (next && archived() === null) void loadArchived();
  }

  const reactionKey = () => emojiReactionKey(settings()?.default_reaction);

  /** Toggle the forum's default reaction on a post's first message, optimistically. */
  function react(post: ForumPost) {
    const key = reactionKey();
    const msg = post.message;
    if (!key || !msg || !props.canReact) return;
    const current = msg.reactions.find((r) => r.emoji === key);
    const mine = current?.me ?? false;
    const update = (list: ForumPost[]) =>
      list.map((p) => {
        if (p.id !== post.id || !p.message) return p;
        const others = p.message.reactions.filter((r) => r.emoji !== key);
        const count = (current?.count ?? 0) + (mine ? -1 : 1);
        return {
          ...p,
          message: { ...p.message, reactions: count > 0 ? [...others, { emoji: key, count, me: !mine }] : others },
        };
      });
    setPosts(update);
    setArchived((prev) => (prev ? update(prev) : prev));
    void toggleReaction(String(post.id), msg.id, key, mine).catch((err) => console.error('Reacting failed:', err));
  }

  const tagsOf = (post: ForumPost) => {
    const ids = ((post.post as { tags?: unknown[] } | undefined)?.tags ?? []).map(String);
    return (settings()?.tags ?? []).filter((tag) => ids.includes(tag.id));
  };
  const imageOf = (post: ForumPost) => post.message?.attachments?.find((a) => a.content_type?.startsWith('image/'));
  const replies = (post: ForumPost) => Math.max(0, (((post.thread as { message_count?: number } | undefined)?.message_count) ?? 1) - 1);
  const lastActive = (post: ForumPost) =>
    String((post.thread as { last_active_at?: string } | undefined)?.last_active_at ?? post.created_at ?? '');
  const isPinned = (post: ForumPost) => (post.post as { pinned?: boolean } | undefined)?.pinned === true;
  const isLocked = (post: ForumPost) => (post.thread as { locked?: boolean } | undefined)?.locked === true;

  const ReactionPill: Component<{ post: ForumPost }> = (p) => {
    const r = () => p.post.message?.reactions.find((x) => x.emoji === reactionKey());
    return (
      <Show when={settings()?.default_reaction && p.post.message}>
        <button
          type="button"
          disabled={!props.canReact}
          class={`flex h-6 shrink-0 items-center gap-1 rounded-full border px-1.5 text-xs transition-colors ${
            r()?.me ? 'border-primary/60 bg-primary/15 text-primary' : 'border-border/70 bg-card/40 text-foreground hover:bg-accent/60'
          }`}
          aria-pressed={r()?.me === true}
          aria-label={t('forum.react')}
          onClick={(e) => {
            e.stopPropagation();
            react(p.post);
          }}
        >
          <ForumEmojiGlyph emoji={settings()?.default_reaction} />
          <span class="tabular-nums leading-none">{r()?.count ?? 0}</span>
        </button>
      </Show>
    );
  };

  const Meta: Component<{ post: ForumPost }> = (p) => (
    <div class="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
      <span class="flex items-center gap-1" title={t('forum.replies', { count: replies(p.post) })}>
        <Icon class="fa-regular fa-message text-[11px]" aria-hidden="true" />
        <span class="tabular-nums">{replies(p.post)}</span>
      </span>
      <Show when={lastActive(p.post)}>
        <span>{formatMessageTimestamp(new Date(lastActive(p.post)))}</span>
      </Show>
      <ReactionPill post={p.post} />
    </div>
  );

  const Author: Component<{ post: ForumPost }> = (p) => {
    const who = () => {
      const id = p.post.message?.sender_id ?? String((p.post.thread as { owner_id?: string } | undefined)?.owner_id ?? '');
      return { id, ...resolveSpaceUser(props.spaceId, id, null, t('common.unknown')) };
    };
    return (
      <span class="flex min-w-0 items-center gap-1.5">
        <MessageAvatar user={who().id} name={who().name} avatar={who().avatar} class="size-4 shrink-0" />
        <span class="truncate font-medium text-foreground/90">{who().name}</span>
      </span>
    );
  };

  const ListCard: Component<{ post: ForumPost }> = (p) => (
    <div
      role="link"
      tabIndex={0}
      class="flex w-full cursor-pointer gap-3 rounded-xl border border-border/80 bg-card/50 px-3.5 py-3 text-start transition-colors hover:bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      onClick={() => props.onOpenPost(String(p.post.id))}
      onKeyDown={(e) => {
        if (e.key === 'Enter') props.onOpenPost(String(p.post.id));
      }}
      data-forum-post={String(p.post.id)}
    >
      <div class="min-w-0 flex-1 space-y-1.5">
        <div class="flex min-w-0 items-center gap-1.5">
          <Show when={isPinned(p.post)}>
            <Icon class="fa-solid fa-thumbtack shrink-0 text-xs text-primary" aria-label={t('forum.pinned')} />
          </Show>
          <Show when={isLocked(p.post)}>
            <Icon class="fa-solid fa-lock shrink-0 text-xs text-muted-foreground" aria-label={t('forum.locked')} />
          </Show>
          <span class="truncate text-[15px] font-semibold text-foreground">{String(p.post.name ?? '')}</span>
        </div>
        <Show when={tagsOf(p.post).length > 0}>
          <div class="flex flex-wrap gap-1">
            <For each={tagsOf(p.post)}>{(tag) => <ForumTagChip tag={tag} />}</For>
          </div>
        </Show>
        <div class="flex min-w-0 items-start gap-1 text-sm text-muted-foreground">
          <Author post={p.post} />
          <Show when={p.post.message?.plaintext} fallback={<span class="italic">{t('forum.noBody')}</span>}>
            <span aria-hidden="true">:</span>
            <span class="line-clamp-2 min-w-0 break-words">{p.post.message!.plaintext}</span>
          </Show>
        </div>
        <Meta post={p.post} />
      </div>
      <Show when={imageOf(p.post)}>
        {(img) => (
          <CoveredMedia id={img().url} still class="size-20 shrink-0">
            <img src={img().url} alt="" class="size-20 shrink-0 rounded-lg object-cover" loading="lazy" draggable={false} />
          </CoveredMedia>
        )}
      </Show>
    </div>
  );

  const GalleryCard: Component<{ post: ForumPost }> = (p) => (
    <div
      role="link"
      tabIndex={0}
      class="flex cursor-pointer flex-col overflow-hidden rounded-xl border border-border/80 bg-card/50 text-start transition-colors hover:bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      onClick={() => props.onOpenPost(String(p.post.id))}
      onKeyDown={(e) => {
        if (e.key === 'Enter') props.onOpenPost(String(p.post.id));
      }}
      data-forum-post={String(p.post.id)}
    >
      <Show
        when={imageOf(p.post)}
        fallback={
          <div class="flex aspect-video items-center justify-center bg-muted/40 text-muted-foreground/60">
            <Icon class="fa-solid fa-comments text-2xl" aria-hidden="true" />
          </div>
        }
      >
        {(img) => (
          <CoveredMedia id={img().url} still class="rounded-none">
            <img src={img().url} alt="" class="aspect-video w-full object-cover" loading="lazy" draggable={false} />
          </CoveredMedia>
        )}
      </Show>
      <div class="flex min-w-0 flex-1 flex-col gap-1.5 p-3">
        <div class="flex min-w-0 items-center gap-1.5">
          <Show when={isPinned(p.post)}>
            <Icon class="fa-solid fa-thumbtack shrink-0 text-xs text-primary" aria-label={t('forum.pinned')} />
          </Show>
          <span class="truncate text-sm font-semibold text-foreground">{String(p.post.name ?? '')}</span>
        </div>
        <Show when={tagsOf(p.post).length > 0}>
          <div class="flex flex-wrap gap-1">
            <For each={tagsOf(p.post)}>{(tag) => <ForumTagChip tag={tag} />}</For>
          </div>
        </Show>
        <div class="text-xs text-muted-foreground">
          <Author post={p.post} />
        </div>
        <div class="mt-auto">
          <Meta post={p.post} />
        </div>
      </div>
    </div>
  );

  const PostList: Component<{ list: ForumPost[] }> = (p) => (
    <Show
      when={layout() === FORUM_LAYOUT_GALLERY}
      fallback={
        <div class="space-y-2">
          <For each={p.list}>{(post) => <ListCard post={post} />}</For>
        </div>
      }
    >
      <div class="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <For each={p.list}>{(post) => <GalleryCard post={post} />}</For>
      </div>
    </Show>
  );

  return (
    <div class="min-h-0 flex-1 overflow-y-auto" data-forum-view={props.forum.id}>
      <div class="mx-auto flex w-full max-w-5xl flex-col gap-4 px-4 py-4">
        <Show when={props.forum.topic?.trim()}>
          <section class="rounded-xl border border-border/70 bg-muted/20 px-4 py-3">
            <button
              type="button"
              class="flex w-full items-center justify-between gap-2 text-start"
              aria-expanded={guidelinesOpen()}
              onClick={() => setGuidelinesOpen(!guidelinesOpen())}
            >
              <span class="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t('forum.guidelines')}</span>
              <Icon class={`fa-solid ${guidelinesOpen() ? 'fa-chevron-up' : 'fa-chevron-down'} text-[11px] text-muted-foreground`} aria-hidden="true" />
            </button>
            <Show when={guidelinesOpen()}>
              <div class="mt-2 break-words text-sm text-foreground/90">
                <MessageBody text={props.forum.topic!} embedded />
              </div>
            </Show>
          </section>
        </Show>

        <div class="flex flex-wrap items-center gap-2">
          <div class="min-w-[12rem] flex-1">
            <SearchInput value={query()} onValueChange={setQuery} placeholder={t('forum.search')} aria-label={t('forum.search')} />
          </div>
          <div class="w-44">
            <Select
              value={sort()}
              onValueChange={(v) => setSort(v === 'creation' ? 'creation' : 'activity')}
              aria-label={t('forum.sort')}
            >
              <option value="activity">{t('forum.sortActivity')}</option>
              <option value="creation">{t('forum.sortCreation')}</option>
            </Select>
          </div>
          <div class="flex rounded-lg border border-border/70 p-0.5" role="group" aria-label={t('forum.layout')}>
            <button
              type="button"
              class={`flex size-8 items-center justify-center rounded-md ${layout() === FORUM_LAYOUT_LIST ? 'bg-muted text-foreground' : 'text-muted-foreground hover:text-foreground'}`}
              aria-pressed={layout() === FORUM_LAYOUT_LIST}
              aria-label={t('forum.layoutList')}
              data-tooltip={t('forum.layoutList')}
              onClick={() => setLayout(FORUM_LAYOUT_LIST)}
            >
              <Icon class="fa-solid fa-list text-xs" aria-hidden="true" />
            </button>
            <button
              type="button"
              class={`flex size-8 items-center justify-center rounded-md ${layout() === FORUM_LAYOUT_GALLERY ? 'bg-muted text-foreground' : 'text-muted-foreground hover:text-foreground'}`}
              aria-pressed={layout() === FORUM_LAYOUT_GALLERY}
              aria-label={t('forum.layoutGallery')}
              data-tooltip={t('forum.layoutGallery')}
              onClick={() => setLayout(FORUM_LAYOUT_GALLERY)}
            >
              <Icon class="fa-solid fa-table-cells-large text-xs" aria-hidden="true" />
            </button>
          </div>
          <Show when={props.canCreatePost}>
            <Button type="button" onClick={() => setComposing(true)} data-new-post>
              <Icon class="fa-solid fa-plus me-1.5" aria-hidden="true" />
              {t('forum.newPost')}
            </Button>
          </Show>
        </div>

        <Show when={(settings()?.tags ?? []).length > 0}>
          <div class="flex flex-wrap gap-1.5" role="group" aria-label={t('forum.filterByTag')}>
            <For each={settings()?.tags ?? []}>
              {(tag) => (
                <ForumTagChip tag={tag} size="md" selected={tagFilter().includes(tag.id)} onToggle={() => toggleTagFilter(tag.id)} />
              )}
            </For>
          </div>
        </Show>

        <Show
          when={!loading() || posts().length > 0}
          fallback={
            <p class="py-10 text-center text-sm text-muted-foreground">
              <Icon class="fa-solid fa-spinner fa-spin me-2" aria-hidden="true" />
              {t('common.loading')}
            </p>
          }
        >
          <Show
            when={posts().length > 0}
            fallback={
              <div class="flex flex-col items-center gap-3 py-12 text-center">
                <span class="flex size-12 items-center justify-center rounded-full bg-muted/50 text-muted-foreground">
                  <Icon class="fa-solid fa-comments text-lg" aria-hidden="true" />
                </span>
                <p class="text-sm text-muted-foreground">
                  {error() ? t('forum.loadFailed') : query() || tagFilter().length ? t('forum.noMatches') : t('forum.empty')}
                </p>
                <Show when={!error() && !query() && !tagFilter().length && props.canCreatePost}>
                  <Button type="button" variant="outline" onClick={() => setComposing(true)}>
                    {t('forum.startFirst')}
                  </Button>
                </Show>
              </div>
            }
          >
            <PostList list={posts()} />
            <Show when={hasMore()}>
              <div class="flex justify-center">
                <Button type="button" variant="ghost" onClick={() => void load(true)}>
                  {t('forum.loadMore')}
                </Button>
              </div>
            </Show>
          </Show>
        </Show>

        <div class="border-t border-border/60 pt-3">
          <button
            type="button"
            class="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
            aria-expanded={showArchived()}
            onClick={toggleArchived}
          >
            <Icon class={`fa-solid ${showArchived() ? 'fa-chevron-down' : 'fa-chevron-right'} text-[11px]`} aria-hidden="true" />
            {t('forum.archived')}
          </button>
          <Show when={showArchived()}>
            <div class="mt-3">
              <Show when={archived() !== null} fallback={<p class="text-sm text-muted-foreground">{t('common.loading')}</p>}>
                <Show when={(archived() ?? []).length > 0} fallback={<p class="text-sm text-muted-foreground">{t('forum.noArchived')}</p>}>
                  <PostList list={archived() ?? []} />
                  <Show when={archivedMore()}>
                    <div class="flex justify-center">
                      <Button type="button" variant="ghost" onClick={() => void loadArchived(true)}>
                        {t('forum.loadMore')}
                      </Button>
                    </div>
                  </Show>
                </Show>
              </Show>
            </div>
          </Show>
        </div>
      </div>

      <Show when={composing()}>
        <CreatePostModal
          forum={props.forum}
          spaceId={props.spaceId}
          canManageThreads={props.canManageThreads}
          canAttachFiles={props.canAttachFiles}
          onClose={() => setComposing(false)}
          onCreated={(postId) => {
            setComposing(false);
            props.onOpenPost(postId);
          }}
        />
      </Show>
    </div>
  );
};
