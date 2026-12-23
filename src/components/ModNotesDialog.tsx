import type { Component } from 'solid-js';
import { createSignal, For, onMount, Show } from 'solid-js';
import { addModNote, deleteModNote, listModNotes, MAX_MOD_NOTE, type ModNote } from '../api/modNotes';
import { confirmDialog } from '../stores/confirmDialog';
import { modNoteCount, modNotesRequest, setModNoteCount, setModNotesRequest, type ModNotesRequest } from '../stores/modNotes';
import { resolveSpaceUser, spaceMemberOf } from '../lib/spaceProfile';
import { appDialogActions, zLayer } from '../theme/appChrome';
import { formatDate, t } from '../i18n';
import { Button } from './ui/Button';
import { Icon } from './ui/Icon';
import { IconButton } from './ui/IconButton';
import { ResponsiveDialog } from './ui/ResponsiveDialog';
import { Textarea } from './ui/Textarea';
import { UserCell } from './ui/UserCell';

/** Moderators' private notes on a person in a space. Opened through stores/modNotes. */
export const ModNotesDialog: Component = () => (
  <Show when={modNotesRequest()} keyed>
    {(req) => <ModNotesBody req={req} />}
  </Show>
);

/** Opens someone's notes, saying how many there are. */
export const ModNotesButton: Component<ModNotesRequest> = (props) => {
  const count = () => modNoteCount(props.spaceId, props.userId);
  return (
    <button
      type="button"
      class="inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-1 text-xs text-muted-foreground outline-none hover:bg-muted/50 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
      aria-label={t('modNotes.title')}
      title={t('modNotes.title')}
      onClick={() => setModNotesRequest({ spaceId: props.spaceId, userId: props.userId, name: props.name })}
    >
      <Icon class="fa-solid fa-note-sticky" aria-hidden="true" />
      <Show when={count()}>
        <span class="tabular-nums">{count()}</span>
      </Show>
    </button>
  );
};

const ModNotesBody: Component<{ req: ModNotesRequest }> = (props) => {
  const { spaceId, userId } = props.req;
  const [notes, setNotes] = createSignal<ModNote[]>([]);
  const [state, setState] = createSignal<'loading' | 'ready' | 'failed'>('loading');
  const [text, setText] = createSignal('');
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal('');

  const name = () => (spaceMemberOf(spaceId, userId) ? resolveSpaceUser(spaceId, userId).name : props.req.name) || t('common.someone');

  onMount(async () => {
    try {
      update(await listModNotes(spaceId, userId));
      setState('ready');
    } catch (err) {
      setError(err instanceof Error ? err.message : t('modNotes.loadFailed'));
      setState('failed');
    }
  });

  function update(list: ModNote[]) {
    setNotes(list);
    setModNoteCount(spaceId, userId, list.length);
  }

  async function run(action: () => Promise<ModNote[]>, failed: string) {
    if (busy()) return;
    setBusy(true);
    setError('');
    try {
      update(await action());
    } catch (err) {
      setError(err instanceof Error ? err.message : failed);
    } finally {
      setBusy(false);
    }
  }

  function add(e: Event) {
    e.preventDefault();
    const body = text().trim();
    if (!body) return;
    void run(async () => {
      const note = await addModNote(spaceId, userId, body);
      setText('');
      return [...notes(), note];
    }, t('modNotes.addFailed'));
  }

  async function remove(note: ModNote) {
    const ok = await confirmDialog({ title: t('modNotes.deleteTitle'), body: t('modNotes.deleteBody'), confirmLabel: t('common.delete'), tone: 'danger' });
    if (!ok) return;
    void run(async () => {
      await deleteModNote(spaceId, userId, note.id);
      return notes().filter((n) => n.id !== note.id);
    }, t('modNotes.deleteFailed'));
  }

  return (
    <ResponsiveDialog
      size="md"
      zClass={zLayer.modalStacked}
      onClose={() => !busy() && setModNotesRequest(null)}
      dismissible={!busy()}
      title={t('modNotes.title')}
      description={t('modNotes.body', { name: name() })}
      icon="fa-solid fa-note-sticky"
    >
      <div class="space-y-4" data-mod-notes>
        <Show when={state() === 'loading'}>
          <p class="text-sm text-muted-foreground">{t('common.loading')}</p>
        </Show>
        <Show when={state() === 'failed'}>
          <p class="text-sm text-destructive" role="alert">{error()}</p>
        </Show>
        <Show when={state() === 'ready'}>
          <Show when={notes().length > 0} fallback={<p class="text-sm text-muted-foreground">{t('modNotes.none')}</p>}>
            <ul class="max-h-72 space-y-2 overflow-y-auto overscroll-contain">
              <For each={notes()}>
                {(n) => (
                  <li class="space-y-2 rounded-lg border border-border bg-muted/20 p-3">
                    <div class="flex items-center justify-between gap-2">
                      <UserCell
                        size="sm"
                        name={n.author?.display_name || n.author?.username || t('common.someone')}
                        username={n.author?.username}
                        avatar={n.author?.avatar}
                        user={n.author ?? n.author_id}
                      />
                      <div class="flex shrink-0 items-center gap-1">
                        <span class="text-xs text-muted-foreground">{formatDate(n.created_at, { dateStyle: 'medium', timeStyle: 'short' })}</span>
                        <Show when={n.deletable}>
                          <IconButton size="sm" icon="fa-solid fa-trash" label={t('modNotes.deleteTitle')} disabled={busy()} onClick={() => void remove(n)} />
                        </Show>
                      </div>
                    </div>
                    <p class="whitespace-pre-wrap break-words text-sm text-foreground" dir="auto">{n.text}</p>
                  </li>
                )}
              </For>
            </ul>
          </Show>
          <form onSubmit={add} class="space-y-3">
            <Textarea
              label={t('modNotes.label')}
              placeholder={t('modNotes.placeholder')}
              rows={3}
              maxLength={MAX_MOD_NOTE}
              value={text()}
              disabled={busy()}
              error={error() || undefined}
              onInput={(e) => setText(e.currentTarget.value)}
            />
            <div class={appDialogActions}>
              <Button type="submit" disabled={!text().trim()} loading={busy()}>
                {t('modNotes.add')}
              </Button>
            </div>
          </form>
        </Show>
      </div>
    </ResponsiveDialog>
  );
};
