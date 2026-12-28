import { catalogOfMessage, draftFromWire, draftNameFor, mergeCatalogs, personNames, serializeDraft, type MentionCatalog } from '../../src/lib/utils/mentions';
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
  // Two people of one name, with nothing to tell them apart by.
  reads('<@5>', '<@5>');
  reads('<@5> <@3>', '<@5> <@3>');
  // Unknown ids, code, and a mention glued to the next word stay as they are.
  reads('<@999> <@&998> <#997>', '<@999> <@&998> <#997>');
  reads('`<@1>` ```\n<@1>\n```', '`<@1>` ```\n<@1>\n```');
  reads('<@1>s book, by <@1>', '<@1>s book, by @mara');
  reads('a<@1>', 'a<@1>');
  // The old nickname form is written the new way once saved.
  reads('<@!1> line\n<@3>', '@mara line\n@sam', '<@!1> line\n<@3>'.replace('!', ''));

  // People of other instances. A name alone is whoever has it on this one, or the only one here.
  const who = (id: string, username: string, domain?: string) => ({ id, username, displayName: username, domains: [domain ?? 'home.example'], remote: !!domain });
  const mixed: MentionCatalog = {
    ...here,
    users: [who('7', 'sam', 'a.example'), who('6', 'sam'), who('8', 'kit', 'a.example'), who('9', 'kit', 'b.example:4000'), who('12', 'lee', 'a.example')],
    roles: [{ id: '10', name: 'kit', colorHex: '#ff0000' }, { id: '13', name: 'Sam', colorHex: '#ff0000' }],
    emojis: [{ id: '30', name: 'leaf', animated: false }, { id: '31', name: 'leaf', animated: true }, { id: '32', name: 'Leaf', animated: false }],
  };
  const sends = (draft: string, want: string) => {
    const got = serializeDraft(draft, mixed);
    if (got !== want) failures.push(`${draft} is sent as ${got}, not ${want}`);
  };
  sends('@sam', '<@6>');
  sends('@sam@a.example, @sam@home.example.', '<@7>, <@6>.');
  sends('@Sam@A.example', '<@7>');
  sends('@lee and @lee@a.example', '<@12> and <@12>');
  // Two from elsewhere, an instance nobody here is from: nobody, and not the role either.
  sends('@kit', '@kit');
  sends('@kit@b.example:4000 @kit@a.example:30', '<@9> <@8>:30');
  sends('@sam@c.example @sam@a.example.org @sam@a.example-x.org', '@sam@c.example @sam@a.example.org @sam@a.example-x.org');
  sends('@sam@lee me@sam.example', '<@6>@lee me@sam.example');
  sends(':Leaf: :leaf:', '<:Leaf:32> <:leaf:30>');

  const written = (wire: string, names: string[], want: string) => {
    const got = draftNameFor(wire, names, mixed);
    if (got !== want) failures.push(`${wire} is written ${got}, not ${want}`);
    if (serializeDraft(got, mixed) !== wire) failures.push(`${got} is not ${wire}`);
  };
  for (const [i, want] of ['@sam@a.example', '@sam', '@kit@a.example', '@kit@b.example:4000', '@lee'].entries()) {
    written(`<@${mixed.users[i]!.id}>`, personNames(mixed.users[i]!), want);
  }
  written('<@&13>', ['@Sam'], '<@&13>');
  written('<a:leaf:31>', [':leaf:'], '<a:leaf:31>');
  const edited = draftFromWire('<@7> and <@6>, **<@9>**', mixed);
  if (edited !== '@sam@a.example and @sam, **@kit@b.example:4000**') failures.push(`edited reads ${edited}`);
  return failures;
}

const failures = runChecks();
document.body.insertAdjacentHTML('beforeend', '<pre id="result"></pre>');
document.getElementById('result')!.textContent = JSON.stringify({ ok: failures.length === 0, failures });
