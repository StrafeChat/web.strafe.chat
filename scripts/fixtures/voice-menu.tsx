import '../../src/index.css';
import '@fontsource/inter/400.css';
import '@fontsource/inter/600.css';
import { TransProvider } from '@mbarzda/solid-i18next';
import { render } from 'solid-js/web';
import { AppBackground } from '../../src/components/auth/AppBackground';
import { ContextMenu } from '../../src/components/ContextMenu';
import { VoiceChannelUsers } from '../../src/components/voice/VoiceChannelUsers';
import { StageAudience } from '../../src/components/voice/StageAudience';
import { hydrateFromReady } from '../../src/stores/auth';
import { setSpaceMembers } from '../../src/stores/spaceMembers';
import { setVoice, voice, voiceStatesForRoom } from '../../src/stores/voice';
import { setIsMdViewport } from '../../src/stores/mobileShellLayout';
import { bindI18nReactivity, setLanguage } from '../../src/i18n/t';
import { installLongPressContextMenu } from '../../src/lib/touchInput';
import { showMenuAt } from '../../src/stores/contextMenu';
import { PermViewChannel } from '../../src/lib/spacePermissions';
import { Icon } from '../../src/components/ui/Icon';
import en from '../../src/i18n/locales/en';

window.__STRAFE_CONFIG__ = { apiUrl: `${location.origin}/fixture-api` };
bindI18nReactivity();
installLongPressContextMenu();
const restricted = new URLSearchParams(location.search).has('restricted');
const md = matchMedia('(min-width: 768px)');
setIsMdViewport(md.matches);
md.addEventListener('change', e => setIsMdViewport(e.matches));
const me = { id: '7', username: 'jordan', display_name: 'Jordan' };
const remote = { id: '8', username: 'alex', display_name: 'Alex Morgan' };
const audience = { id: '9', username: 'casey', display_name: 'Casey Lee' };
const everyone = { id: '90', name: '@everyone', permissions: PermViewChannel, position: 0 };
const room = (id: string, name: string, position: number, stage = false) => ({
  id, name, position, stage, type: 4, permission_overrides: [], user_overrides: [],
});
const rows = [
  room('20','Lounge',0), room('21','Studio',1), room('22','Team room',2), room('25','Community stage',3,true),
];
const voiceState = (user: typeof remote, roomId: string) => ({
  user_id: user.id, user, room_id: roomId, space_id: '99', session_id: user.id,
  self_mute: false, self_deaf: false, mute: false, deaf: false, self_video: false, self_stream: roomId === '20',
  suppress: false, priority_speaker: false, connected: true, joined_at: '2026-12-27T15:00:00Z',
});
hydrateFromReady({
  user: me, spaces: [{ id: '99', name: 'Studio North', owner_id: restricted ? '8' : '7', everyone_role_id: '90', roles: [everyone] }],
  space_rooms: { '99': rows }, rooms: [], relationships: [],
  voice_states: [voiceState(remote,'20'), { ...voiceState(audience,'25'), speaker:false, hand_raised_at:'2026-12-27T15:02:00Z', suppress:true }],
});
setSpaceMembers('bySpaceId', '99', [me, remote, audience].map(user=>({...user, roles: []})));
setSpaceMembers('loadedAt','99',Date.now());

Object.assign(window, {
  menuVoice: voice,
  removeVoiceUser: () => setVoice('byRoom', '20', []),
  rtlMenu: () => setLanguage('ar'),
});

function Fixture() {
  return <>
    <AppBackground />
    <article class="relative z-10 flex min-h-dvh flex-col justify-end gap-4 p-5 text-foreground md:items-end">
      <section class="w-full max-w-[19rem] rounded-2xl border border-border bg-card/80 p-3" aria-label="Studio North voice rooms">
        <h2 class="mb-3 text-lg font-semibold">Studio North</h2>
        <div class="mb-2 flex items-center gap-2 text-sm text-muted-foreground"><Icon class="fa-solid fa-volume-high" aria-hidden="true"/> Lounge</div>
        <VoiceChannelUsers spaceId="99" roomId="20" />
        <div class="mt-4 border-t border-border pt-3 text-sm text-muted-foreground">Community stage</div>
        <StageAudience roomId="25" spaceId="99" states={voiceStatesForRoom('25')} moderator={!restricted}
          nameOf={st => st.user?.display_name ?? st.user_id} avatarOf={() => undefined} />
      </section>
      <button class="rounded-lg border border-border bg-card px-3 py-2" id="nested"
        onClick={e=>showMenuAt(e.currentTarget,[{label:'Notification settings',icon:'fa-bell',onClick:()=>{},submenu:[
          {label:'Override for room',icon:'fa-hashtag',onClick:()=>{},submenu:[
            {label:'All messages',checked:true,onClick:()=>{}},
            {label:'Mentions only',checked:false,onClick:()=>{}},
          ]},
        ]}], {label:'Room actions'})}>Room actions</button>
    </article>
    <ContextMenu />
  </>;
}
render(()=><TransProvider lng="en" options={{resources:{en:{translation:en}},fallbackLng:'en'}}>
  <Fixture />
</TransProvider>,document.getElementById('root')!);
