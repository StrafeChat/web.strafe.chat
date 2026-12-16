import { Icon } from '../components/ui/Icon';
import type { Component } from 'solid-js';
import { createSignal, createEffect, onMount, Show } from 'solid-js';
import { useNavigate } from '@solidjs/router';
import { getNotesRoom } from '../api/rooms';
import { rooms, setRooms, isNotesRoom } from '../stores/rooms';
import { auth } from '../stores/auth';
import { appPageHeader, appPageTitle } from '../theme/appChrome';
import { MobileRailsOpenButton } from '../components/layout/MobileRailsOpenButton';
import { t } from '../i18n';

/** Notes room from store (loadRooms includes it once it exists). */
function findNotesRoom(): (typeof rooms.rooms)[number] | undefined {
  const uid = auth.user?.id;
  if (!uid) return undefined;
  return rooms.rooms.find((r) => isNotesRoom(r, uid));
}

const NotesIcon = () => (
  <Icon name="note" class="size-24 text-muted-foreground/40 mb-6" />
);

const NotesPage: Component = () => {
  const navigate = useNavigate();
  const [loading, setLoading] = createSignal(true);
  const [error, setError] = createSignal<string | null>(null);

  // Redirect when notes room appears in store (e.g. from loadRooms)
  createEffect(() => {
    const room = findNotesRoom();
    if (room) {
      setLoading(false);
      navigate(`/rooms/${room.id}`, { replace: true });
    }
  });

  onMount(() => {
    const cached = findNotesRoom();
    if (cached) {
      setLoading(false);
      navigate(`/rooms/${cached.id}`, { replace: true });
      return;
    }
    setError(null);
    setLoading(true);
    getNotesRoom()
      .then((room) => {
        // No presence seeding: the notes room's only participant is us, and a participant's
        // presence is the view others get (invisible reads offline). Ours comes from READY
        // and PRESENCE_UPDATE on our own channel.
        // Ensure room is in store
        const existing = rooms.rooms.find((r) => r.id === room.id);
        if (!existing) {
          setRooms('rooms', (list) => [...list, room]);
        }
        navigate(`/rooms/${room.id}`, { replace: true });
      })
      .catch((err) => {
        console.error('Failed to get notes room:', err);
        setError(err?.message ?? t('notes.loadFailed'));
      })
      .finally(() => setLoading(false));
  });

  return (
    <div class="flex-1 flex flex-col">
      <div class={`${appPageHeader} gap-2`}>
        <MobileRailsOpenButton />
        <Icon class="fa-solid fa-note-sticky text-muted-foreground shrink-0" />
        <h1 class={appPageTitle}>{t('nav.notes')}</h1>
      </div>
      <div class="flex-1 flex flex-col p-8 text-start">
        <Show when={loading()} fallback={
          <Show when={error()}>
            <p class="text-destructive">{error()}</p>
          </Show>
        }>
          <NotesIcon />
          <p class="text-muted-foreground mt-4">{t('notes.loading')}</p>
          <span class="size-6 animate-spin rounded-full border-2 border-primary border-t-transparent mt-4" />
        </Show>
      </div>
    </div>
  );
};

export default NotesPage;
