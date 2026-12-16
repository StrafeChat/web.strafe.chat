import { Router, Route } from '@solidjs/router';
import { render } from 'solid-js/web';
import { createSignal, Match, Switch } from 'solid-js';
import { TransProvider } from '@mbarzda/solid-i18next';
import en from '../../src/i18n/locales/en';
import { setRelationships } from '../../src/stores/relationships';
import { setSpaces } from '../../src/stores/spaces';
import { setAuth } from '../../src/stores/auth';
import { ProfileBioEditor } from '../../src/components/ProfileBioEditor';
import { ProfileSettingsPage } from '../../src/components/settings/ProfileSettingsPage';
import { DevelopersSettingsPage } from '../../src/components/settings/DevelopersSettingsPage';
import { UserProfileFullModal } from '../../src/components/UserProfileFullModal';
import { openUserProfileFullModal } from '../../src/stores/userProfileFullModal';
import '../../src/index.css';
import { installOverlayScrollbars } from '../../src/lib/overlayScrollbars';
installOverlayScrollbars();
window.__STRAFE_CONFIG__ = { apiUrl: `${location.origin}/fixture-api` };
setAuth('user', { id: '7', username: 'tester', display_name: 'Tester' });
function Fixture() {
  const mode = new URLSearchParams(location.search).get('mode') ?? 'editor';
  const [bio, setBio] = createSignal('');
  if (new URLSearchParams(location.search).has('many-mutuals')) {
    setRelationships('relationships', Array.from({ length: 200 }, (_, i) => ({ id: `friend-${i}`, type: 1 as const, user: { id: `friend-${i}`, username: `friend${i}`, display_name: `Friend ${i}` } })));
    setSpaces('spaces', Array.from({ length: 30 }, (_, i) => ({ id: `space-${i}`, name: `Shared space ${i}`, name_acronym: 'SS', description: '', icon: '', banner: '', owner_id: '7', verification_level: 0, default_message_notifications: 0, explicit_content_filter: 0, features: [], afk_timeout: 0, system_room_flags: 0, max_presences: 0, max_members: 0, vanity_url_code: '', preferred_locale: 'en', max_video_room_users: 0, created_at: '', updated_at: '' })));
  }
  let save: (() => void) | undefined;
  return <main class="min-h-screen bg-background p-4 text-foreground sm:p-8"><div class="mx-auto max-w-3xl space-y-4">
    <Switch>
      <Match when={mode === 'editor'}>
        <ProfileBioEditor value={bio()} onValueChange={setBio} />
        <button id="open-profile" onClick={() => openUserProfileFullModal({ userId: '8', username: 'helper', displayName: 'Helper', bot: false, spaceId: 'test-space', spaceRoles: [{ id: 'role', name: 'Member role', color: 0 }], joinedAtLabel: 'January 1, 2026', bio: bio(), aboutMe: 'Profile summary', birthday: '01-01' })}>Open profile</button>
        <UserProfileFullModal />
      </Match>
      <Match when={mode === 'user'}>
        <ProfileSettingsPage registerSaveHandler={(handler) => { save = handler; }} />
        <button id="save-profile" onClick={() => save?.()}>Save profile</button>
      </Match>
      <Match when={mode === 'bot'}><DevelopersSettingsPage /></Match>
    </Switch>
  </div></main>;
}
render(() => <TransProvider lng="en" options={{ resources: { en: { translation: en } }, interpolation: { escapeValue: false } }}><Router><Route path="*" component={Fixture} /></Router></TransProvider>, document.getElementById('root')!);
