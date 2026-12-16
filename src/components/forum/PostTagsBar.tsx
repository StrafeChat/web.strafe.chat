import { Icon } from '../ui/Icon';
import type { Component } from 'solid-js';
import { For, Show, createSignal, untrack } from 'solid-js';
import { MAX_POST_TAGS, type SpaceRoom } from '../../api/spaces';
import { updateThread } from '../../api/threads';
import { postTags } from '../../lib/forum';
import { translateCaughtApiError } from '../../lib/formatApiError';
import { Button } from '../ui/Button';
import { ResponsiveDialog } from '../ui/ResponsiveDialog';
import { ForumTagChip } from './ForumTagChip';
import { appDialogActions, zLayer } from '../../theme/appChrome';
import { t } from '../../i18n';

/**
 * Above a forum post's messages: its tags, whether it is pinned, and - for its creator or
 * anyone with Manage Threads - a way to change its tags (moderated ones only with Manage
 * Threads, as the server checks too).
 */
export const PostTagsBar: Component<{
  post: SpaceRoom;
  forum: SpaceRoom | undefined;
  canEdit: boolean;
  canManageThreads: boolean;
}> = (props) => {
  const [editing, setEditing] = createSignal(false);
  const tags = () => postTags(props.post, props.forum);
  const offered = () => props.forum?.forum?.tags ?? [];

  return (
    <Show when={tags().length > 0 || props.post.post?.pinned || (props.canEdit && offered().length > 0)}>
      <div class="flex flex-wrap items-center gap-1.5 border-b border-border/60 px-4 py-2" data-post-tags>
        <Show when={props.post.post?.pinned}>
          <span class="inline-flex h-5 items-center gap-1 rounded-full bg-primary/15 px-1.5 text-[11px] font-medium text-primary">
            <Icon class="fa-solid fa-thumbtack text-[9px]" aria-hidden="true" />
            {t('forum.pinned')}
          </span>
        </Show>
        <For each={tags()}>{(tag) => <ForumTagChip tag={tag} />}</For>
        <Show when={props.canEdit && offered().length > 0}>
          <button
            type="button"
            class="inline-flex h-5 items-center gap-1 rounded-full px-1.5 text-[11px] text-muted-foreground hover:bg-muted/60 hover:text-foreground"
            onClick={() => setEditing(true)}
          >
            <Icon class="fa-solid fa-tag text-[9px]" aria-hidden="true" />
            {t('forum.editTags')}
          </button>
        </Show>
      </div>
      <Show when={editing()}>
        <EditPostTagsDialog
          post={props.post}
          forum={props.forum}
          canManageThreads={props.canManageThreads}
          onClose={() => setEditing(false)}
        />
      </Show>
    </Show>
  );
};

const EditPostTagsDialog: Component<{
  post: SpaceRoom;
  forum: SpaceRoom | undefined;
  canManageThreads: boolean;
  onClose: () => void;
}> = (props) => {
  const [selected, setSelected] = createSignal<string[]>(untrack(() => [...(props.post.post?.tags ?? [])]));
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal('');
  const offered = () => props.forum?.forum?.tags ?? [];
  const required = () => props.forum?.forum?.require_tag === true;
  const original = untrack(() => new Set(props.post.post?.tags ?? []));

  function toggle(id: string) {
    setError('');
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : prev.length >= MAX_POST_TAGS ? prev : [...prev, id]));
  }

  async function save() {
    if (required() && selected().length === 0) {
      setError(t('forum.errors.tagRequired'));
      return;
    }
    setBusy(true);
    try {
      // The THREAD_UPDATE that follows puts the new tags in the store.
      await updateThread(props.post.id, { applied_tags: selected() });
      props.onClose();
    } catch (err) {
      setError(translateCaughtApiError(err, t).join(' ') || t('forum.errors.tagsFailed'));
      setBusy(false);
    }
  }

  return (
    <ResponsiveDialog
      size="sm"
      zClass={zLayer.modalStacked}
      onClose={props.onClose}
      dismissible={!busy()}
      closeButton
      title={t('forum.editTags')}
      description={t('forum.tagLimit', { max: MAX_POST_TAGS })}
      icon="fa-solid fa-tag"
    >
      <div class="space-y-3">
        <div class="flex flex-wrap gap-1.5">
          <For each={offered()}>
            {(tag) => {
              const on = () => selected().includes(tag.id);
              // A moderated tag is a moderator's to add or remove; a member keeps what is there.
              const locked = () => tag.moderated === true && !props.canManageThreads;
              return (
                <ForumTagChip
                  tag={tag}
                  size="md"
                  selected={on()}
                  disabled={busy() || locked() || (!on() && selected().length >= MAX_POST_TAGS && !original.has(tag.id))}
                  onToggle={() => toggle(tag.id)}
                />
              );
            }}
          </For>
        </div>
        <Show when={error()}>
          <p class="text-xs text-destructive" role="alert">{error()}</p>
        </Show>
        <div class={appDialogActions}>
          <Button type="button" variant="ghost" disabled={busy()} onClick={props.onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="button" loading={busy()} onClick={() => void save()}>
            {t('common.save')}
          </Button>
        </div>
      </div>
    </ResponsiveDialog>
  );
};
