import { render } from 'solid-js/web';
import { Router, Route } from '@solidjs/router';
import { SpaceChannelRow } from '../../src/components/layout/spaceRooms/SpaceChannelRow';
import { SpaceThreadRow } from '../../src/components/layout/spaceRooms/SpaceThreadRow';
import { SpaceBar } from '../../src/components/layout/SpaceBar';
import { hydrateFromReady, setAuth } from '../../src/stores/auth';
import { spaces } from '../../src/stores/spaces';
import { createViewportAck } from '../../src/lib/viewportAck';
import { getPendingAck } from '../../src/stores/pendingAck';
import { hydrateRoomsFromReady, rooms, updateRoomLastMessage } from '../../src/stores/rooms';
import { addMessageFromEvent, loadMessages, messages } from '../../src/stores/messages';
import { ackRoomFromEvent, ackRoomOptimistic, getUnreadCountForDisplay, readState, setReadState, setReadStateFromRoom, setRoomMentionCount } from '../../src/stores/readState';

async function runChecks() {
  const failures: string[] = [];
  const expect = (condition: boolean, message: string) => { if (!condition) failures.push(message); };
  const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
  const requests: { messageId: string; keepalive: boolean }[] = [];
  let focused = false;
  let visibility: DocumentVisibilityState = 'visible';
  const pages: Record<string, unknown[]> = {};
  const deferred: { resolve: (response: Response) => void; reject: (error: Error) => void }[] = [];
  Object.defineProperty(document, 'hasFocus', { configurable: true, value: () => focused });
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility });
  const originalFetch = window.fetch;
  window.fetch = async (input, init) => {
    if (String(input).endsWith('/ack')) {
      requests.push({ messageId: JSON.parse(String(init?.body)).last_read_message_id, keepalive: init?.keepalive === true });
      if (/\/4\d\/ack$/.test(String(input))) return new Promise<Response>((resolve, reject) => { deferred.push({ resolve, reject }); });
      return new Response(null, { status: 204 });
    }
    const pageMatch = /\/rooms\/(\d+)\/messages(\?|$)/.exec(String(input));
    if (pageMatch && pages[pageMatch[1]!]) return Response.json(pages[pageMatch[1]!]);
    return originalFetch(input, init);
  };
  hydrateRoomsFromReady([{ id: '10', type: 1, e2ee_enabled: false, participants: [], created_at: '', last_message_id: '200', last_read_message_id: '100' }]);
  await addMessageFromEvent({ room_id: '10', id: '200', sender_id: '8', sender_device_id: '1', plaintext: 'new', ciphertext: '', created_at: '', updated_at: '' });
  let tracker!: ReturnType<typeof createViewportAck>;
  const host = document.createElement('div');
  document.body.append(host);
  const dispose = render(() => { tracker = createViewportAck(() => '10'); return null; }, host);
  tracker.setBottomVisibleMessageId('200');
  await tick();
  expect(requests.length === 0, 'Visible unfocused room was marked read');
  expect(getPendingAck() === null, 'Unfocused message was queued for unload acknowledgement');
  window.dispatchEvent(new Event('beforeunload'));
  await tick();
  expect(!requests.some((r) => r.keepalive), 'Unload marked an unseen background message read');
  focused = true;
  window.dispatchEvent(new Event('focus'));
  await tick();
  expect(readState.byRoom['10']?.lastReadMessageId === '200', 'Returning focus did not acknowledge the visible message');
  requests.length = 0;
  updateRoomLastMessage('10', '300');
  await tick();
  expect(requests.length === 0, 'Room metadata acknowledged a newer message before it reached the viewport');
  focused = false;
  window.dispatchEvent(new Event('blur'));
  await addMessageFromEvent({ room_id: '10', id: '300', sender_id: '8', sender_device_id: '1', plaintext: 'background', ciphertext: '', created_at: '', updated_at: '' });
  tracker.setBottomVisibleMessageId('300');
  window.dispatchEvent(new Event('beforeunload'));
  await tick();
  expect(readState.byRoom['10']?.lastReadMessageId === '200' && !requests.some((r) => r.messageId === '300'),
    'Losing focus after reading allowed a later message through the normal or unload ACK path');
  focused = true;
  visibility = 'hidden';
  window.dispatchEvent(new Event('focus'));
  await tick();
  expect(readState.byRoom['10']?.lastReadMessageId === '200', 'A hidden page marked messages read');
  visibility = 'visible';
  document.dispatchEvent(new Event('visibilitychange'));
  await tick();
  expect(readState.byRoom['10']?.lastReadMessageId === '300', 'Returning visibility did not catch up without scrolling');
  dispose();

  hydrateRoomsFromReady([{ id: '11', type: 1, e2ee_enabled: false, participants: [], created_at: '', last_message_id: '300', last_read_message_id: '100' }]);
  requests.length = 0;
  const disposeUnloaded = render(() => { createViewportAck(() => '11'); return null; }, host);
  await tick();
  expect(requests.length === 0, 'A room that had not loaded was treated as empty and marked read');
  disposeUnloaded();

  setReadStateFromRoom('20', { last_read_message_id: '100', mention_count: 2 }, { authoritative: true });
  // Latest metadata can be ahead of a loaded history window.
  hydrateRoomsFromReady([{ id: '20', type: 1, e2ee_enabled: false, participants: [], created_at: '', last_message_id: '300', last_read_message_id: '100', mention_count: 2 }]);
  ackRoomOptimistic('20', '200');
  await tick();
  expect(readState.byRoom['20']?.mentionCount === 2, 'Partial optimistic ACK erased newer mentions');
  setRoomMentionCount('20', 0);
  expect(getUnreadCountForDisplay('20', { last_message_id: '300' }, [{ id: '200', sender_id: '8' }], '7') > 0,
    'A loaded older history window hid newer unread metadata');
  expect(getUnreadCountForDisplay('30', { last_message_id: '300' }, [], '7') > 0,
    'Never-read PM without loaded messages showed no unread');
  expect(getUnreadCountForDisplay('31', { last_message_id: '300' }, [{ id: '300', sender_id: '7' }], '7') === 0,
    'An own message was incorrectly counted as unread');
  setReadStateFromRoom('40', { last_read_message_id: '100', mention_count: 0 }, { authoritative: true });
  ackRoomOptimistic('40', '200');
  setRoomMentionCount('40', 1);
  deferred.shift()!.reject(new Error('offline'));
  await tick();
  expect(readState.byRoom['40']?.mentionCount === 1, 'A failed ACK erased a mention that arrived while the request was pending');
  setReadStateFromRoom('41', { last_read_message_id: '100', mention_count: 2 }, { authoritative: true });
  ackRoomOptimistic('41', '200');
  ackRoomOptimistic('41', '250');
  deferred.shift()!.reject(new Error('offline'));
  deferred.shift()!.reject(new Error('offline'));
  await tick();
  expect(readState.byRoom['41']?.lastReadMessageId === '100' && readState.byRoom['41']?.mentionCount === 2,
    'Overlapping failed ACKs left a room read or lost its mentions');
  setReadStateFromRoom('42', { last_read_message_id: '100', mention_count: 0 }, { authoritative: true });
  ackRoomOptimistic('42', '200');
  ackRoomFromEvent('42', '200');
  deferred.shift()!.reject(new Error('late transport failure'));
  await tick();
  expect(readState.byRoom['42']?.lastReadMessageId === '200', 'Failed request undid a confirmed gateway ACK');
  setReadStateFromRoom('43', { last_read_message_id: '100', mention_count: 2 }, { authoritative: true });
  ackRoomOptimistic('43', '200');
  setReadState('byRoom', '43', 'mentionCount', (n) => n + 1);
  deferred.shift()!.reject(new Error('offline'));
  await tick();
  expect(readState.byRoom['43']?.mentionCount === 3, 'Failed ACK did not restore old mentions alongside a new increment');

  // A last_message_id the newest page never reaches (its message is gone) must not keep the
  // room unread forever once it is opened and read to the end.
  setAuth('user', { id: '7', username: 'reader' });
  hydrateRoomsFromReady([{ id: '50', type: 1, e2ee_enabled: false, participants: [], created_at: '', last_message_id: '900', last_read_message_id: '100' }]);
  setReadStateFromRoom('50', { last_read_message_id: '100', mention_count: 0 }, { authoritative: true });
  pages['50'] = [{ id: '800', room_id: '50', sender_id: '8', sender_device_id: '1', plaintext: 'tail', ciphertext: '', created_at: '', updated_at: '' }];
  await loadMessages('50');
  expect(rooms.rooms.find((r) => r.id === '50')?.last_message_id === '800', 'Opening a room kept a last_message_id its newest page does not reach');
  focused = true;
  let phantom!: ReturnType<typeof createViewportAck>;
  const disposePhantom = render(() => { phantom = createViewportAck(() => '50'); return null; }, host);
  phantom.setBottomVisibleMessageId('800');
  await tick();
  expect(getUnreadCountForDisplay('50', rooms.rooms.find((r) => r.id === '50'), messages.byRoom['50'] ?? [], '7') === 0,
    'A room read to its newest message stayed unread');
  disposePhantom();

  // Render the real sidebar rows: selection alone cannot hide unread while blurred.
  setAuth('user', { id: '7', username: 'reader' });
  const room = { id: '20', type: 3, space_id: '99', name: 'unread-room', position: 0, created_at: '', last_message_id: '300' };
  const sidebar = document.createElement('div');
  document.body.append(sidebar);
  const disposeSidebar = render(() => <Router><Route path="*" component={() => <>
    <SpaceChannelRow room={room} spaceId="99" activeRoomId="20" onContextMenu={() => {}} />
    <SpaceThreadRow room={{ ...room, id: '21', type: 6 }} spaceId="99" activeRoomId="21" onContextMenu={() => {}} />
  </>} /></Router>, sidebar);
  focused = false;
  window.dispatchEvent(new Event('blur'));
  await tick();
  expect(sidebar.querySelectorAll('.font-semibold').length === 2, 'Selected room or thread hid its unread indicator while unfocused');
  focused = true;
  window.dispatchEvent(new Event('focus'));
  await tick();
  expect(sidebar.querySelectorAll('.font-semibold').length === 0, 'Focused selected rows failed to suppress the transient unread indicator');
  disposeSidebar();

  // Cold READY carries the room twice: a per-user room row may lag behind the
  // space snapshot. Neither navigation surface may depend on opening its history.
  const coldRoom = { id: '61', type: 3, space_id: '99', name: 'cold-unread', position: 0, created_at: '', last_read_message_id: '100' };
  hydrateFromReady({
    user: { id: '7', username: 'reader', display_name: 'Reader' },
    rooms: [{ ...coldRoom, last_message_id: '100', participants: [] }],
    relationships: [],
    spaces: [{ id: '99', name: 'Cold space', owner_id: '7' }],
    space_rooms: { '99': [{ ...coldRoom, last_message_id: '300' }] },
  });
  const coldNav = document.createElement('div');
  document.body.append(coldNav);
  const disposeCold = render(() => <Router><Route path="*" component={() => <>
    <SpaceBar />
    <div data-cold-room><SpaceChannelRow room={spaces.spaceRoomsBySpaceId['99']![0]!} spaceId="99" activeRoomId={undefined} onContextMenu={() => {}} /></div>
  </>} /></Router>, coldNav);
  await tick();
  expect(!messages.byRoom['61'], 'Cold-start fixture accidentally preloaded room history');
  expect(!!coldNav.querySelector('[data-cold-room] .font-semibold'), 'Cold READY hid unread room until its message history was opened');
  const coldIcon = coldNav.querySelector('[data-space-drop-id="99"]');
  expect(!!coldIcon?.parentElement?.querySelector('.bg-foreground:not(.opacity-0)'), 'Cold READY hid the unread space indicator');
  disposeCold();
  window.fetch = originalFetch;
  return failures;
}

runChecks().then((failures) => {
  const out = document.createElement('pre');
  out.id = 'result';
  out.textContent = JSON.stringify({ ok: failures.length === 0, failures });
  document.getElementById('root')!.append(out);
}).catch((error) => {
  const out = document.createElement('pre');
  out.id = 'result';
  out.textContent = JSON.stringify({ ok: false, failures: [String(error)] });
  document.getElementById('root')!.append(out);
});
