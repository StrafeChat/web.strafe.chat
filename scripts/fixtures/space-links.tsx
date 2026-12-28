import { A, Route, Router } from '@solidjs/router';
import { TransProvider } from '@mbarzda/solid-i18next';
import { render } from 'solid-js/web';
import en from '../../src/i18n/locales/en';
import { SpaceRoomsBar } from '../../src/components/layout/SpaceRoomsBar';
import SpacePage from '../../src/pages/SpacePage';
import { hydrateFromReady } from '../../src/stores/auth';
import { PermViewChannel } from '../../src/lib/spacePermissions';

window.__STRAFE_CONFIG__ = { apiUrl: `${location.origin}/fixture-api` };

function ready() {
  const role = { id: '90', name: '@everyone', permissions: PermViewChannel };
  hydrateFromReady({
    user: { id: '7', username: 'reader', display_name: 'Reader' },
    spaces: [
      { id: '10', name: 'Group', owner_id: '8', everyone_role_id: role.id, roles: [role] },
      { id: '11', name: 'Empty', owner_id: '8', roles: [] },
    ],
    space_rooms: {
      '10': [
        { id: '20', type: 8, name: 'Visible links', permission_overrides: [], user_overrides: [] },
        { id: '21', type: 8, name: 'Secret name', permission_overrides: [],
          user_overrides: [{ user_id: '7', deny: PermViewChannel, allow: 0 }] },
      ], '11': [],
    },
  });
}

const SpaceWithRail = () => <><SpaceRoomsBar /><SpacePage /></>;

render(() => (
  <TransProvider lng="en" options={{ resources: { en: { translation: en } } }}>
    <button onClick={ready}>Deliver READY</button>
    <Router root={(props) => <>
      <A href="/spaces/10/rooms/20">Visible bookmark</A>
      <A href="/spaces/10/rooms/21">Restricted bookmark</A>
      <A href="/spaces/11/rooms/25">Unlisted bookmark</A>
      {props.children}
    </>}>
      <Route path="/" component={() => <h1>Home</h1>} />
      <Route path="/spaces/:spaceId" component={SpaceWithRail} />
      <Route path="/spaces/:spaceId/rooms/:roomId" component={SpaceWithRail} />
    </Router>
  </TransProvider>
), document.getElementById('root')!);
