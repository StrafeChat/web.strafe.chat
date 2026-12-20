import { setAuth } from '../../src/stores/auth';
import {
  messages,
  addMessageFromEvent,
  updateMessageFromEvent,
  removeMessageFromEvent,
  clearMessages,
} from '../../src/stores/messages';
import {
  readState,
  ackRoomFromEvent,
  setReadStateFromRoom,
  setRoomMentionCount,
} from '../../src/stores/readState';
import {
  rooms,
  hydrateRoomsFromReady,
  updateRoomLastMessage,
  setRoomLastMessageId,
} from '../../src/stores/rooms';
import {
  spaces,
  setSpaces,
  updateSpaceRoomLastMessage,
  setSpaceRoomLastMessageId,
} from '../../src/stores/spaces';

async function runChecks(): Promise<string[]> {
  const failures: string[] = [];
  const expect = (cond: boolean, msg: string) => {
    if (!cond) failures.push(msg);
  };

  setAuth('user', { id: '7', username: 'bob', display_name: 'Bob' });
  clearMessages();

  // Seed one PM and one space text room.
  hydrateRoomsFromReady([
    {
      id: '10',
      type: 1,
      e2ee_enabled: false,
      last_message_id: '50',
      last_read_message_id: '50',
      mention_count: 0,
      participants: [],
      created_at: '2026-12-20T00:00:00Z',
    },
  ]);
  setSpaces('spaceRoomsBySpaceId', '99', [
    {
      id: '20',
      type: 3,
      space_id: '99',
      name: 'general',
      position: 0,
      last_message_id: '50',
      last_read_message_id: '50',
      mention_count: 0,
      created_at: '2026-12-20T00:00:00Z',
    },
  ]);
  setReadStateFromRoom('20', { last_read_message_id: '50', mention_count: 0 }, { authoritative: true });

  // 1. Out-of-order MESSAGE_CREATE (200 before 100) keeps last_message_id monotonic on PM & space rooms.
  updateRoomLastMessage('10', '200');
  updateRoomLastMessage('10', '100');
  expect(rooms.rooms.find((r) => r.id === '10')?.last_message_id === '200', 'PM last_message_id rewound on out-of-order create');

  updateSpaceRoomLastMessage('20', '200');
  updateSpaceRoomLastMessage('20', '100');
  expect(spaces.spaceRoomsBySpaceId['99']?.find((r) => r.id === '20')?.last_message_id === '200', 'Space last_message_id rewound on out-of-order create');

  await addMessageFromEvent({
    room_id: '10',
    id: '200',
    sender_id: '8',
    sender_device_id: '1',
    ciphertext: '',
    plaintext: 'second',
    created_at: '2026-12-20T00:02:00Z',
    updated_at: '2026-12-20T00:02:00Z',
  });
  await addMessageFromEvent({
    room_id: '10',
    id: '100',
    sender_id: '8',
    sender_device_id: '1',
    ciphertext: '',
    plaintext: 'first',
    created_at: '2026-12-20T00:01:00Z',
    updated_at: '2026-12-20T00:01:00Z',
  });
  const ids = (messages.byRoom['10'] ?? []).map((m) => m.id);
  expect(ids.join(',') === '100,200', `Out-of-order messages not sorted: ${ids.join(',')}`);

  // 2. Partial MESSAGE_ACK (100 < last_message_id 200) advances cursor while preserving unread mentions.
  setRoomMentionCount('10', 2);
  ackRoomFromEvent('10', '100');
  expect(readState.byRoom['10']?.lastReadMessageId === '100', 'Partial PM ACK did not advance cursor');
  expect(readState.byRoom['10']?.mentionCount === 2, `Partial PM ACK cleared newer mentions: ${readState.byRoom['10']?.mentionCount}`);

  setRoomMentionCount('20', 2);
  ackRoomFromEvent('20', '100');
  expect(readState.byRoom['20']?.lastReadMessageId === '100', 'Partial space ACK did not advance cursor');
  expect(readState.byRoom['20']?.mentionCount === 2, `Partial space ACK cleared newer mentions: ${readState.byRoom['20']?.mentionCount}`);

  // Caught-up MESSAGE_ACK (200) clears mentions; stale MESSAGE_ACK (100) cannot move cursor backwards.
  ackRoomFromEvent('10', '200');
  expect(readState.byRoom['10']?.lastReadMessageId === '200' && readState.byRoom['10']?.mentionCount === 0, 'Caught-up PM ACK failed to clear mentions');
  ackRoomFromEvent('10', '100');
  expect(readState.byRoom['10']?.lastReadMessageId === '200', 'Stale PM ACK moved cursor backwards');

  ackRoomFromEvent('20', '200');
  expect(readState.byRoom['20']?.lastReadMessageId === '200' && readState.byRoom['20']?.mentionCount === 0, 'Caught-up space ACK failed to clear mentions');

  // 3. Out-of-order MESSAGE_UPDATE (newer timestamp before older timestamp) keeps newer edit.
  await updateMessageFromEvent({
    room_id: '10',
    id: '200',
    sender_id: '8',
    sender_device_id: '1',
    ciphertext: '',
    plaintext: 'edit-v2',
    created_at: '2026-12-20T00:02:00Z',
    updated_at: '2026-12-20T00:05:00Z',
  });
  await updateMessageFromEvent({
    room_id: '10',
    id: '200',
    sender_id: '8',
    sender_device_id: '1',
    ciphertext: '',
    plaintext: 'edit-v1-stale',
    created_at: '2026-12-20T00:02:00Z',
    updated_at: '2026-12-20T00:03:00Z',
  });
  const edited = messages.byRoom['10']?.find((m) => m.id === '200')?.plaintext;
  expect(edited === 'edit-v2', `Stale MESSAGE_UPDATE overwrote newer edit: ${edited}`);

  // 4. MESSAGE_DELETE followed by late MESSAGE_CREATE or MESSAGE_UPDATE never resurrects the message.
  removeMessageFromEvent('10', '150');
  await addMessageFromEvent({
    room_id: '10',
    id: '150',
    sender_id: '8',
    sender_device_id: '1',
    ciphertext: '',
    plaintext: 'zombie',
    created_at: '2026-12-20T00:01:30Z',
    updated_at: '2026-12-20T00:01:30Z',
  });
  await updateMessageFromEvent({
    room_id: '10',
    id: '150',
    sender_id: '8',
    sender_device_id: '1',
    ciphertext: '',
    plaintext: 'zombie-edit',
    created_at: '2026-12-20T00:01:30Z',
    updated_at: '2026-12-20T00:04:00Z',
  });
  expect(!(messages.byRoom['10'] ?? []).some((m) => m.id === '150'), 'Deleted message was resurrected by late create/update');

  // 5. Stale MESSAGE_DELETE(100, last_message_id: 50) after MESSAGE_CREATE(200) does not rewind last_message_id.
  setRoomLastMessageId('10', '50', '100');
  expect(rooms.rooms.find((r) => r.id === '10')?.last_message_id === '200', 'Stale PM delete rewound newer last_message_id');
  setSpaceRoomLastMessageId('20', '50', '100');
  expect(spaces.spaceRoomsBySpaceId['99']?.find((r) => r.id === '20')?.last_message_id === '200', 'Stale space delete rewound newer last_message_id');

  // Deleting the actual newest message (200) DOES move last_message_id down to 100.
  setRoomLastMessageId('10', '100', '200');
  expect(rooms.rooms.find((r) => r.id === '10')?.last_message_id === '100', 'Deleting newest PM message did not update last_message_id');
  setSpaceRoomLastMessageId('20', '100', '200');
  expect(spaces.spaceRoomsBySpaceId['99']?.find((r) => r.id === '20')?.last_message_id === '100', 'Deleting newest space message did not update last_message_id');

  // 6. Authoritative READY reconciles canonical read state after reconnect.
  hydrateRoomsFromReady([
    {
      id: '10',
      type: 1,
      e2ee_enabled: false,
      last_message_id: '300',
      last_read_message_id: '300',
      mention_count: 0,
      participants: [],
      created_at: '2026-12-20T00:00:00Z',
    },
  ]);
  expect(
    readState.byRoom['10']?.lastReadMessageId === '300' &&
      readState.byRoom['10']?.mentionCount === 0 &&
      rooms.rooms.find((r) => r.id === '10')?.last_message_id === '300',
    'Authoritative READY did not reconcile canonical state'
  );

  return failures;
}

runChecks()
  .then((failures) => {
    const out = document.createElement('pre');
    out.id = 'result';
    out.textContent = JSON.stringify({ ok: failures.length === 0, failures });
    document.getElementById('root')!.appendChild(out);
  })
  .catch((err) => {
    const out = document.createElement('pre');
    out.id = 'result';
    out.textContent = JSON.stringify({ ok: false, failures: [String(err)] });
    document.getElementById('root')!.appendChild(out);
  });
