import { Router, Route } from '@solidjs/router';
import { render } from 'solid-js/web';
import { createSignal, For, Match, Switch } from 'solid-js';
import { TransProvider } from '@mbarzda/solid-i18next';
import en from '../../src/i18n/locales/en';
import { SpaceBar } from '../../src/components/layout/SpaceBar';
import { setRooms } from '../../src/stores/rooms';
import { setRelationships } from '../../src/stores/relationships';
import { setSpaces } from '../../src/stores/spaces';
import { initAppearance, setCorners, setEmojiProvider } from '../../src/stores/appearance';
import { setCustomEmojis } from '../../src/stores/customEmojis';
import { setAuth } from '../../src/stores/auth';
import { ProfileBioEditor } from '../../src/components/ProfileBioEditor';
import { ProfileSettingsPage } from '../../src/components/settings/ProfileSettingsPage';
import { DevelopersSettingsPage } from '../../src/components/settings/DevelopersSettingsPage';
import { MessageBody } from '../../src/components/messageList/MessageBody';
import { MessageReactions } from '../../src/components/messageList/MessageReactions';
import { PresenceBadge, PresenceDot } from '../../src/components/PresenceDot';
import { MessageAvatar } from '../../src/components/messageList/MessageAvatar';
import { botInstallRequest } from '../../src/stores/botInstall';
import { setUserPresence } from '../../src/stores/presence';
import { UserProfileFullModal } from '../../src/components/UserProfileFullModal';
import { openUserProfileFullModal } from '../../src/stores/userProfileFullModal';
import '../../src/index.css';
import { installOverlayScrollbars } from '../../src/lib/overlayScrollbars';
installOverlayScrollbars();
window.__STRAFE_CONFIG__ = { apiUrl: `${location.origin}/fixture-api` };
const bioCustomEmoji = [
  { id: '123', name: 'party_blob', space_id: 'test-space', animated: false, url: `${location.origin}/fixture-cdn/party.png` },
  { id: '124', name: 'dance', space_id: 'test-space', animated: true, url: `${location.origin}/fixture-cdn/dance.gif` },
];
setCustomEmojis({ bySpaceId: { 'test-space': bioCustomEmoji }, byId: Object.fromEntries(bioCustomEmoji.map((emoji) => [emoji.id, emoji])), missing: { '999': true }, loaded: true });
setAuth('user', { id: '7', username: 'tester', display_name: 'Tester' });
function Fixture() {
  const mode = new URLSearchParams(location.search).get('mode') ?? 'editor';
  const [bio, setBio] = createSignal('');
  if (mode === 'rail') {
    initAppearance();
    setUserPresence('rail-person', { status: 'online' });
    setRooms('rooms', [1, 2].map((type) => ({ id: `rail-${type}`, type, name: type === 2 ? 'Group' : undefined, recipients: ['7', 'rail-person'], participants: [{ id: 'rail-person', username: 'rail-person', display_name: 'Rail person' }], created_at: '', last_message_id: '200000000000000002', last_read_message_id: '200000000000000001' })));
  }
  if (mode === 'chrome') {
    initAppearance();
    setAuth('token', 'fixture-only');
    for (const status of ['online', 'idle', 'dnd', 'offline', 'invisible'] as const) setUserPresence(`status-${status}`, { status });
  }
  if (new URLSearchParams(location.search).has('many-mutuals')) {
    setRelationships('relationships', Array.from({ length: 200 }, (_, i) => ({ id: `friend-${i}`, type: 1 as const, user: { id: `friend-${i}`, username: `friend${i}`, display_name: `Friend ${i}` } })));
    setSpaces('spaces', Array.from({ length: 30 }, (_, i) => ({ id: `space-${i}`, name: `Shared space ${i}`, name_acronym: 'SS', description: '', icon: '', banner: '', owner_id: '7', verification_level: 0, default_message_notifications: 0, explicit_content_filter: 0, features: [], afk_timeout: 0, system_room_flags: 0, max_presences: 0, max_members: 0, vanity_url_code: '', preferred_locale: 'en', max_video_room_users: 0, created_at: '', updated_at: '' })));
  }
  let save: (() => void) | undefined;
  return <main class="min-h-screen bg-background p-4 text-foreground sm:p-8"><div class="mx-auto max-w-3xl space-y-4">
    <Switch>
      <Match when={mode === 'rail'}><SpaceBar /><button id="clear-rail" onClick={() => setRooms('rooms', [])}>Clear unread</button></Match>
      <Match when={mode === 'editor'}>
        <ProfileBioEditor value={bio()} onValueChange={setBio} />
        <button id="open-profile" onClick={() => openUserProfileFullModal({ userId: '8', username: 'helper', displayName: 'Helper', bot: false, spaceId: 'test-space', spaceRoles: [{ id: 'role', name: 'Member role', color: 0 }], joinedAtLabel: 'January 1, 2026', bio: bio(), aboutMe: 'Profile summary', birthday: '01-01' })}>Open profile</button>
        <button id="native-emoji" onClick={() => setEmojiProvider('native')}>Native emoji</button>
        <button id="twemoji-emoji" onClick={() => setEmojiProvider('twemoji')}>Twemoji</button>
        <button id="noto-emoji" onClick={() => setEmojiProvider('noto')}>Noto</button>
        <button id="openmoji-emoji" onClick={() => setEmojiProvider('openmoji')}>OpenMoji</button>
        <UserProfileFullModal />
      </Match>
      <Match when={mode === 'user'}>
        <ProfileSettingsPage registerSaveHandler={(handler) => { save = handler; }} />
        <button id="save-profile" onClick={() => save?.()}>Save profile</button>
      </Match>
      <Match when={mode === 'chrome'}>
        <button id="open-bot-profile" onClick={() => openUserProfileFullModal({ userId: '8', username: 'helper', displayName: 'Helper', bot: true, aboutMe: `[Support](${location.origin}/invite/support)` }, { currentUserId: '7', onMessageUser: () => {} })}>Open bot profile</button>
        <button id="open-person-profile" onClick={() => openUserProfileFullModal({ userId: '9', username: 'person', displayName: 'Person', bot: false }, { currentUserId: '7' })}>Open person profile</button>
        <div id="chat-invite"><MessageBody text={`[Support](${location.origin}/invite/support)`} /></div>
        <div id="reaction-row"><MessageReactions roomId="room" messageId="message" reactions={[{ emoji: '😀', count: 2, me: false }]} onToggle={() => {}} onAdd={() => {}} /></div>
        <For each={['sharp', 'soft', 'round'] as const}>{(corner) => <button id={`corner-${corner}`} onClick={() => setCorners(corner)}>{corner}</button>}</For>
        <div class="flex gap-4"><For each={['online', 'idle', 'dnd', 'offline', 'invisible']}>{(status) => <div data-status-sample={status}><PresenceDot userId={`status-${status}`} class="size-5" /><span>{status}</span></div>}</For></div>
        <div id="badge-grid" class="space-y-3 bg-card p-4"><For each={[['size-6', 24], ['size-8', 32], ['size-20 border-4 border-popover', 80], ['size-28 border-[5px] border-popover', 112]] as const}>{([cls, px]) => <div class="flex items-center gap-4"><For each={['online', 'idle', 'dnd', 'offline']}>{(status) => <div class="presence-host shrink-0" data-badge-avatar={px} data-badge-status={status}><MessageAvatar name="A" user={`status-${status}`} class={cls} /><PresenceBadge userId={`status-${status}`} /></div>}</For></div>}</For></div>
        <output id="install-request">{botInstallRequest()?.clientId}</output>
        <UserProfileFullModal />
      </Match>
      <Match when={mode === 'bot'}><DevelopersSettingsPage /></Match>
    </Switch>
  </div></main>;
}
render(() => <TransProvider lng="en" options={{ resources: { en: { translation: en } }, interpolation: { escapeValue: false } }}><Router><Route path="*" component={Fixture} /></Router></TransProvider>, document.getElementById('root')!);
