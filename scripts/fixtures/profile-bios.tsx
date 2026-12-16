import { Router, Route } from '@solidjs/router';
import { render } from 'solid-js/web';
import { createSignal, Match, Switch } from 'solid-js';
import { TransProvider } from '@mbarzda/solid-i18next';
import en from '../../src/i18n/locales/en';
import { setAuth } from '../../src/stores/auth';
import { ProfileBioEditor } from '../../src/components/ProfileBioEditor';
import { ProfileSettingsPage } from '../../src/components/settings/ProfileSettingsPage';
import { DevelopersSettingsPage } from '../../src/components/settings/DevelopersSettingsPage';
import { UserProfileFullModal } from '../../src/components/UserProfileFullModal';
import { openUserProfileFullModal } from '../../src/stores/userProfileFullModal';
import '../../src/index.css';
window.__STRAFE_CONFIG__ = { apiUrl: `${location.origin}/fixture-api` };
setAuth('user', { id: '7', username: 'tester', display_name: 'Tester' });
function Fixture() {
  const mode = new URLSearchParams(location.search).get('mode') ?? 'editor';
  const [bio, setBio] = createSignal('');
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
