import { catalogOfMessage, draftFromWire, mergeCatalogs, serializeDraft, type MentionCatalog } from '../../src/lib/utils/mentions';
import type { RoomParticipant } from '../../src/api/rooms';
import type { SpaceRoom } from '../../src/api/spaces';

const person = (id: string, username: string) => ({ id, username, display_name: username }) as RoomParticipant;
const room = (id: string, name: string, type = 3) => ({ id, name, type }) as SpaceRoom;

// What the room offers, and what the message may name beyond it.
const here: MentionCatalog = {
  users: [person('1', 'mara'), person('2', 'foo_bar'), person('3', 'sam')].map((p) => ({ id: p.id, username: p.username, displayName: p.username })),
  roles: [
    { id: '10', name: 'Space Mods', colorHex: '#ff0000' },
    { id: '11', name: 'Space', colorHex: '#00ff00' },
  ],
  channels: [{ id: '20', name: 'general' }],
  emojis: [{ id: '30', name: 'leaf', animated: false }],
};
const everyone = [person('1', 'mara'), person('2', 'foo_bar'), person('3', 'sam'), person('4', 'hidden'), person('5', 'sam')];
const rooms = [room('20', 'general'), room('21', 'Lounge', 4)];

function runChecks(): string[] {
  const failures: string[] = [];
  /** Reads as `want`, and saved untouched is `wire` again. */
  const reads = (wire: string, want: string, back = wire) => {
    const catalog = mergeCatalogs(catalogOfMessage(wire, { participants: everyone, rooms, roles: here.roles }), here);
    const got = draftFromWire(wire, catalog);
    if (got !== want) failures.push(`${wire} reads ${got}, not ${want}`);
    const saved = serializeDraft(got, catalog);
    if (saved !== back) failures.push(`${wire} comes back as ${saved}`);
  };

  reads('plain < text', 'plain < text');
  reads('hi <@1>, see <#20> <:leaf:30>', 'hi @mara, see #general :leaf:');
  reads('<@&10> and <@&11>!', '@Space Mods and @Space!');
  reads('**<@1>** and _<@1>_', '**@mara** and _@mara_');
  // A name with the marker in it would end the italics early.
  reads('_<@2>_', '_<@2>_');
  reads('<@2> <@2>', '@foo_bar @foo_bar');
  // Someone who cannot see the room, and a voice room.
  reads('<@4> in <#21>', '@hidden in #Lounge');
  // An emoji from a space you are not in brings its own name.
  reads('<a:wave:99>', ':wave:');
  // Of two people with one name, the message's own wins; both at once cannot.
  reads('<@5>', '@sam');
  reads('<@5> <@3>', '@sam <@3>');
  // Unknown ids, code, and a mention glued to the next word stay as they are.
  reads('<@999> <@&998> <#997>', '<@999> <@&998> <#997>');
  reads('`<@1>` ```\n<@1>\n```', '`<@1>` ```\n<@1>\n```');
  reads('<@1>s book, by <@1>', '<@1>s book, by @mara');
  reads('a<@1>', 'a<@1>');
  // The old nickname form is written the new way once saved.
  reads('<@!1> line\n<@3>', '@mara line\n@sam', '<@!1> line\n<@3>'.replace('!', ''));
  return failures;
}

const failures = runChecks();
document.body.insertAdjacentHTML('beforeend', '<pre id="result"></pre>');
document.getElementById('result')!.textContent = JSON.stringify({ ok: failures.length === 0, failures });
