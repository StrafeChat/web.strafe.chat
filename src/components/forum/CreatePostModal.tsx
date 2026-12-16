import { Icon } from '../ui/Icon';
import type { Component } from 'solid-js';
import { For, Show, createMemo, createSignal } from 'solid-js';
import { MAX_POST_TAGS, type ForumTag, type SpaceRoom } from '../../api/spaces';
import { createPost, MAX_THREAD_NAME_LENGTH } from '../../api/threads';
import { upsertSpaceRoomFromPayload } from '../../stores/spaces';
import { sendMessage } from '../../stores/messages';
import { createAttachmentDraft } from '../../lib/attachments/draft';
import { translateCaughtApiError } from '../../lib/formatApiError';
import { Button } from '../ui/Button';
import { Input } from '../ui/Input';
import { Textarea } from '../ui/Textarea';
import { ResponsiveDialog } from '../ui/ResponsiveDialog';
import { MessageBody } from '../messageList/MessageBody';
import { ForumTagChip } from './ForumTagChip';
import { appDialogActions, zLayer } from '../../theme/appChrome';
import { t } from '../../i18n';

/** The most a post's first message may say (the message limit). */
const MAX_BODY = 4000;

/**
 * Discord's "New Post": a title, the forum's tags (at most five; moderated ones only for
 * people with Manage Threads; at least one when the forum asks), and the first message, with
 * files if the person may attach them. The post is created, then its body sent as the thread's
 * first message through the ordinary send path - mentions, uploads and automod as anywhere.
 * The forum's guidelines are shown above, as Discord shows them on every new post.
 */
export const CreatePostModal: Component<{
  forum: SpaceRoom;
  spaceId: string;
  canManageThreads: boolean;
  canAttachFiles: boolean;
  onClose: () => void;
  onCreated: (postId: string) => void;
}> = (props) => {
  const [title, setTitle] = createSignal('');
  const [body, setBody] = createSignal('');
  const [tags, setTags] = createSignal<string[]>([]);
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal('');
  const draft = createAttachmentDraft();
  let fileInput: HTMLInputElement | undefined;

  const forum = () => props.forum.forum;
  const offered = createMemo<ForumTag[]>(() => forum()?.tags ?? []);
  const requireTag = () => forum()?.require_tag === true && offered().length > 0;
  const tagLocked = (tag: ForumTag) => tag.moderated === true && !props.canManageThreads;
  const full = () => tags().length >= MAX_POST_TAGS;

  function toggleTag(id: string) {
    setError('');
    setTags((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : prev.length >= MAX_POST_TAGS ? prev : [...prev, id]));
  }

  const ready = () =>
    !!title().trim() && (!!body().trim() || draft.items().length > 0) && (!requireTag() || tags().length > 0) && !busy();

  async function submit(e: Event) {
    e.preventDefault();
    if (!ready()) {
      if (requireTag() && tags().length === 0) setError(t('forum.errors.tagRequired'));
      return;
    }
    setBusy(true);
    setError('');
    try {
      const raw = await createPost(props.forum.id, { name: title().trim().slice(0, MAX_THREAD_NAME_LENGTH), applied_tags: tags() });
      const post = upsertSpaceRoomFromPayload(props.spaceId, raw);
      const postId = post?.id ?? String(raw.id ?? '');
      const files = draft.take();
      try {
        await sendMessage(postId, body().trim(), undefined, files);
      } catch (err) {
        // The post exists; its body can be written in it. Say so rather than losing the text.
        console.error('Sending the post body failed:', err);
      }
      props.onCreated(postId);
    } catch (err) {
      setError(translateCaughtApiError(err, t).join(' ') || t('forum.errors.createFailed'));
      setBusy(false);
    }
  }

  return (
    <ResponsiveDialog
      size="md"
      zClass={zLayer.modalStacked}
      onClose={props.onClose}
      dismissible={!busy()}
      closeButton
      title={t('forum.newPost')}
      icon="fa-solid fa-comments"
    >
      <form class="space-y-3" onSubmit={submit} novalidate data-create-post>
        <Show when={props.forum.topic?.trim()}>
          <details class="rounded-lg border border-border/70 bg-muted/20 px-3 py-2 text-sm" open>
            <summary class="cursor-pointer select-none text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              {t('forum.guidelines')}
            </summary>
            <div class="mt-1.5 max-h-40 overflow-y-auto break-words text-sm text-foreground/90">
              <MessageBody text={props.forum.topic!} embedded />
            </div>
          </details>
        </Show>
        <Input
          label={t('forum.postTitle')}
          placeholder={t('forum.postTitlePlaceholder')}
          value={title()}
          maxlength={MAX_THREAD_NAME_LENGTH}
          onInput={(e) => {
            setError('');
            setTitle(e.currentTarget.value);
          }}
          disabled={busy()}
          autofocus
        />
        <Show when={offered().length > 0}>
          <div class="space-y-1.5">
            <div class="flex items-baseline justify-between gap-2">
              <span class="text-sm font-medium text-foreground">
                {t('forum.tags')}
                <Show when={requireTag()}>
                  <span class="ms-1 text-destructive" aria-hidden="true">*</span>
                </Show>
              </span>
              <span class="text-xs text-muted-foreground">{t('forum.tagLimit', { max: MAX_POST_TAGS })}</span>
            </div>
            <div class="flex flex-wrap gap-1.5" role="group" aria-label={t('forum.tags')}>
              <For each={offered()}>
                {(tag) => (
                  <ForumTagChip
                    tag={tag}
                    size="md"
                    selected={tags().includes(tag.id)}
                    disabled={busy() || tagLocked(tag) || (full() && !tags().includes(tag.id))}
                    onToggle={() => toggleTag(tag.id)}
                  />
                )}
              </For>
            </div>
          </div>
        </Show>
        <Textarea
          label={t('forum.postBody')}
          placeholder={t('forum.postBodyPlaceholder')}
          value={body()}
          maxlength={MAX_BODY}
          rows={6}
          onInput={(e) => {
            setError('');
            setBody(e.currentTarget.value);
          }}
          disabled={busy()}
        />
        <Show when={props.canAttachFiles}>
          <div class="space-y-1.5">
            <input
              ref={fileInput}
              type="file"
              multiple
              class="hidden"
              onChange={(e) => {
                const files = e.currentTarget.files;
                if (files) void draft.addFiles(Array.from(files));
                e.currentTarget.value = '';
              }}
            />
            <div class="flex flex-wrap items-center gap-2">
              <Button type="button" size="sm" variant="outline" disabled={busy()} onClick={() => fileInput?.click()}>
                <Icon class="fa-solid fa-paperclip me-1.5" aria-hidden="true" />
                {t('forum.addFiles')}
              </Button>
              <For each={draft.items()}>
                {(item) => (
                  <span class="inline-flex max-w-[12rem] items-center gap-1 rounded-md border border-border/70 bg-muted/30 px-2 py-0.5 text-xs">
                    <span class="truncate">{item.file.name}</span>
                    <button
                      type="button"
                      class="text-muted-foreground hover:text-foreground"
                      aria-label={t('forum.removeFile', { name: item.file.name })}
                      onClick={() => draft.remove(item.localId)}
                    >
                      <Icon class="fa-solid fa-xmark" aria-hidden="true" />
                    </button>
                  </span>
                )}
              </For>
            </div>
            <Show when={draft.error()}>
              <p class="text-xs text-destructive">{draft.error()}</p>
            </Show>
          </div>
        </Show>
        <Show when={error()}>
          <p class="text-xs text-destructive" role="alert">{error()}</p>
        </Show>
        <div class={appDialogActions}>
          <Button type="button" variant="ghost" disabled={busy()} onClick={props.onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" loading={busy()} disabled={!ready()}>
            {t('forum.post')}
          </Button>
        </div>
      </form>
    </ResponsiveDialog>
  );
};
