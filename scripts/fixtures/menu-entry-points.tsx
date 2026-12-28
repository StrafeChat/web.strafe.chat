import { render } from 'solid-js/web';
import { TransProvider } from '@mbarzda/solid-i18next';
import { createSignal } from 'solid-js';
import { Router, Route } from '@solidjs/router';
import '../../src/index.css';
import en from '../../src/i18n/locales/en';
import { SpaceBar } from '../../src/components/layout/SpaceBar';
import { SpaceRoomsBar } from '../../src/components/layout/SpaceRoomsBar';
import { RoomHeader } from '../../src/components/room/RoomHeader';
import { MessageList } from '../../src/components/MessageListView';
import { RoomMembersSidebar } from '../../src/components/room/RoomMembersSidebar';
import { ContextMenu } from '../../src/components/ContextMenu';
import { TooltipHost } from '../../src/components/ui/TooltipHost';
import { hydrateFromReady } from '../../src/stores/auth';
import { setAppearance } from '../../src/stores/appearance';
import { setSpaceMembers } from '../../src/stores/spaceMembers';
import { setMessages, type DecryptedMessage } from '../../src/stores/messages';
import { setHasSideArea, setIsMdViewport } from '../../src/stores/mobileShellLayout';
import { PermViewChannel, PermSendMessages } from '../../src/lib/spacePermissions';
import type { SpaceMember, SpaceRole } from '../../src/api/spaces';

window.__STRAFE_CONFIG__ = { apiUrl: `${location.origin}/fixture-api` };
const restricted = new URLSearchParams(location.search).has('restricted');
const members: SpaceMember[] = [
  { id: '7', username: 'maya', display_name: 'Maya Chen', roles: ['90'], presence: { status: 'online' } },
  { id: '8', username: 'leo', display_name: 'Leo Novak', nick: 'Leo', roles: ['90'], presence: { status: 'online' } },
  { id: '9', username: 'amara', display_name: 'Amara Patel', roles: ['90'], presence: { status: 'idle' } },
  { id: '6', username: 'tess', display_name: 'Tess Morgan', roles: ['90'], presence: { status: 'offline' } },
];
const now = '2026-01-19T13:30:00Z';
const everyone = { id: '90', name: '@everyone', permissions: PermViewChannel + PermSendMessages, position: 0, hoist: false, color: 0, created_at: now, updated_at: now } as SpaceRole;
const spaceRooms = [
  { id: '10', type: 3, name: 'general', position: 0, topic: 'A place to say hello', last_message_id: '1005' },
  { id: '11', type: 3, name: 'announcements', position: 1, topic: 'Project updates' },
  { id: '12', type: 5, name: 'Project rooms', position: 2 },
  { id: '13', parent_id: '12', type: 3, name: 'design', position: 0 },
  { id: '14', parent_id: '12', type: 3, name: 'release-notes', position: 1 },
  { id: '15', type: 4, name: 'Lounge', position: 4 },
].map(r => ({ ...r, space_id: '99', permission_overrides: [], user_overrides: [], created_at: now, updated_at: now, e2ee_enabled: false }));
const chat = [
  ['1001', '8', 'Morning! I finished the draft for the launch page.'],
  ['1002', '7', 'Nice, thank you. I will check the contrast and spacing later today.'],
  ['1003', '9', 'The release checklist is up to date. Please tell me if anything is missing.'],
  ['1004', '8', 'Looks great. Let’s keep the discussion in #design so we can find everything.'],
  ['1005', '7', 'Agreed. Thanks, everyone!'],
].map(([id, sender, text], i) => ({
  id: id!, room_id: '10', sender_id: sender!, plaintext: text!, notEncrypted: true,
  created_at: new Date(Date.parse(now) + i * 6 * 60_000).toISOString(),
})) as DecryptedMessage[];

hydrateFromReady({
  user: members[0],
  spaces: [{ id: '99', name: 'Studio North', owner_id: restricted ? '8' : '7', everyone_role_id: '90', roles: [everyone] }],
  space_rooms: { '99': spaceRooms },
  rooms: [],
  relationships: [],
});
setSpaceMembers('bySpaceId', '99', members);
setSpaceMembers('loadedAt', '99', Date.now());
setMessages('byRoom', '10', chat);
setMessages('hasMoreOlder', '10', false);
setAppearance('emojiProvider', 'native');
setIsMdViewport(innerWidth >= 768);
setHasSideArea(innerWidth >= 1024);

function MenuEntryFixture() {
  const [notifyMode, setNotifyMode] = createSignal(0);
  const [muted, setMuted] = createSignal(false);
  const [draft, setDraft] = createSignal('');
  const [reply, setReply] = createSignal('');
  return (
    <main class="relative flex h-dvh w-full overflow-hidden bg-background text-foreground">
      <div class="hidden shrink-0 md:flex"><SpaceBar /><SpaceRoomsBar /></div>
      <section class="relative flex min-w-0 flex-1 flex-col">
        <RoomHeader headerIcon="fa-hashtag" name="general" topic="A place to say hello"
          pmOtherUserId={undefined} isGroup={false} messageCompact={false} onToggleCompact={() => {}}
          hasPinned={false} pinnedOpen={false} onTogglePinned={() => {}}
          searchQuery={draft()} onSearchQueryChange={setDraft} onSearchSubmit={() => {}}
          membersPanelOpen onToggleMembers={() => {}} onAddPeople={() => {}}
          notifyMode={notifyMode()} muted={muted()} onSetNotifyMode={setNotifyMode}
          onMute={() => setMuted(true)} onUnmute={() => setMuted(false)} />
        <div class="flex min-h-0 flex-1">
          <div class="flex min-h-0 min-w-0 flex-1 flex-col" id="fixture-chat">
            <MessageList messages={chat} roomId="10" spaceId="99" spaceOwnerId={restricted ? '8' : '7'}
              participants={members} spaceRoles={[everyone]} e2eeEnabled={false} hasMoreOlder={false}
              canManageMessages={!restricted} canReact={!restricted} canReply
              onReply={(msg) => setReply(msg.id)} onMessageUser={() => {}}
              canKickMembers={!restricted} canBanMembers={!restricted} viewerHighestRolePosition={restricted ? 0 : Number.MAX_SAFE_INTEGER}
              onKickMember={() => {}} onBanMember={() => {}} />
            <label class="sr-only" for="fixture-input">Message general</label>
            <input id="fixture-input" class="m-4 min-h-12 rounded-lg border border-border bg-card p-3" placeholder="Message #general" />
            <p class="sr-only" role="status">{reply() ? `Replying to ${reply()}` : ''}</p>
          </div>
          <div class="hidden shrink-0 lg:flex" id="fixture-members">
            <RoomMembersSidebar participants={members} spaceId="99" roomId="10" currentUserId="7"
              spaceOwnerId={restricted ? '8' : '7'} spaceRoles={[everyone]} onMessageUser={() => {}}
              canKickMembers={!restricted} canBanMembers={!restricted} viewerHighestRolePosition={restricted ? 0 : Number.MAX_SAFE_INTEGER}
              onKickMember={() => {}} onBanMember={() => {}} />
          </div>
        </div>
      </section>
      <ContextMenu />
      <TooltipHost />
    </main>
  );
}

render(() => (
  <TransProvider lng="en" options={{ resources: { en: { translation: en } }, interpolation: { escapeValue: false } }}>
    <Router><Route path="/spaces/:spaceId/rooms/:roomId" component={MenuEntryFixture} /></Router>
  </TransProvider>
), document.getElementById('root')!);
