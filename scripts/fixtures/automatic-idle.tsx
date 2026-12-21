import { render } from 'solid-js/web';
import { TransProvider } from '@mbarzda/solid-i18next';
import { onCleanup } from 'solid-js';
import en from '../../src/i18n/locales/en';
import { createAutomaticIdle } from '../../src/lib/automaticIdle';
import { connectStargate, disconnectStargate } from '../../src/services/stargate/client';
import { setStargateReady } from '../../src/stores/stargate';
import { setAuth } from '../../src/stores/auth';
import { selfStatus, setOwnStatus, setUserPresence } from '../../src/stores/presence';
import { KeybindsSettingsPage } from '../../src/components/settings/KeybindsSettingsPage';
import { PresenceDot } from '../../src/components/PresenceDot';
import '../../src/index.css';

const reports: boolean[] = [];
const urls: string[] = [];
let focused = true;
let visible: DocumentVisibilityState = 'visible';
Object.defineProperty(document, 'hasFocus', {configurable:true,value:()=>focused});
Object.defineProperty(document, 'visibilityState', {configurable:true,get:()=>visible});
class FixtureSocket {
  static OPEN = 1;
  static supported = true;
  static latest: FixtureSocket;
  readyState = 1;
  onopen: (()=>void) | null = null;
  onmessage: ((event:{data:string})=>void) | null = null;
  onclose: (()=>void) | null = null;
  onerror = null;
  constructor(url: string) { urls.push(url);FixtureSocket.latest=this; queueMicrotask(()=>{this.onopen?.();this.ready(FixtureSocket.supported);}); }
  ready(supported:boolean) { this.onmessage?.({data:JSON.stringify({op:4,d:{automatic_idle:supported}})}); }
  send(raw:string) { const frame=JSON.parse(raw);if(frame.op===10) reports.push(frame.d.idle); }
  close() {this.readyState=3;}
}
window.WebSocket = FixtureSocket as unknown as typeof WebSocket;
window.__STRAFE_CONFIG__={apiUrl:`${location.origin}/fixture-api`,stargateUrl:'ws://fixture.invalid/events'};
setAuth('user',{id:'7',username:'reader'});
setUserPresence('7',{status:'online'});
Object.assign(window, { idleFixture: {
 reports, urls,
 away(){focused=false;visible='hidden';document.dispatchEvent(new Event('visibilitychange'));window.dispatchEvent(new Event('blur'));},
 back(){focused=true;visible='visible';document.dispatchEvent(new Event('visibilitychange'));window.dispatchEvent(new Event('focus'));},
 reconnect(supported=true){disconnectStargate();FixtureSocket.supported=supported;connectStargate('fixture-not-a-real-token');},
 setSelf(status:'online'|'idle'|'dnd'|'invisible'){setUserPresence('7',{status});},
}});
function Fixture() {
 createAutomaticIdle();
 connectStargate('fixture-not-a-real-token');
 onCleanup(()=>setStargateReady(false));
 return <main class="bg-background p-6 text-foreground">
   <div class="mb-6 flex items-center gap-3"><PresenceDot userId="7" class="size-5"/><output id="status">{selfStatus()}</output></div>
   <div class="mb-6 flex gap-4"><button onClick={()=>void setOwnStatus('dnd')}>Choose DND</button><button onClick={()=>void setOwnStatus('idle')}>Choose Idle</button><button onClick={()=>void setOwnStatus('invisible')}>Choose Invisible</button></div>
   <KeybindsSettingsPage/>
 </main>;
}
render(()=><TransProvider lng="en" options={{resources:{en:{translation:en}},interpolation:{escapeValue:false}}}><Fixture/></TransProvider>,document.getElementById('root')!);
