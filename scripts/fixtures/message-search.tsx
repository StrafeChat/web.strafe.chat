import { MemoryRouter, Route } from '@solidjs/router';
import { TransProvider } from '@mbarzda/solid-i18next';
import en from '../../src/i18n/locales/en';
import { createSignal } from 'solid-js';
import { render } from 'solid-js/web';
import { MessageSearchBox } from '../../src/components/room/MessageSearchBox';
import { RoomSearchPanel } from '../../src/components/room/RoomSearchPanel';
import { setMessages } from '../../src/stores/messages';

const people = [{ id: '7', username: 'reader', display_name: 'The Reader' }];
const rooms = [
  { id: '10', name: 'Team updates' },
  { id: '11', name: 'planning', parentName: 'Design' },
  { id: '12', name: 'planning', parentName: 'Support' },
  { id: '13', name: 'Local' },
];
setMessages('byRoom', '13', Array.from({ length: 32 }, (_, i) => ({
  id: String(101 + 2 * i), room_id: '13', sender_id: '7', plaintext: `match ${101 + 2 * i} sparse`,
  created_at: new Date(i * 1000).toISOString(),
})));
setMessages('hasMoreOlder', '13', false);

function SearchFixture() {
  const [draft, setDraft] = createSignal('');
  const [query, setQuery] = createSignal('');
  return (
    <>
      <MessageSearchBox fill value={draft()} onValueChange={setDraft} onSubmit={setQuery} people={people} channels={rooms} />
      <RoomSearchPanel spaceId="99" roomId="13" roomE2EE query={query()} participants={people} channels={rooms}
        onClose={() => {}} onSelectMessage={() => {}} />
    </>
  );
}
render(() => (
  <TransProvider lng="en" options={{ resources: { en: { translation: en } }, interpolation: { escapeValue: false } }}>
    <MemoryRouter><Route path="/" component={SearchFixture} /></MemoryRouter>
  </TransProvider>
), document.getElementById('root')!);
