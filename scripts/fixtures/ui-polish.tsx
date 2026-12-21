import { render } from 'solid-js/web';
import { TransProvider } from '@mbarzda/solid-i18next';
import en from '../../src/i18n/locales/en';
import { Router, Route } from '@solidjs/router';
import '../../src/index.css';
import { VideoPlayer } from '../../src/components/media/VideoPlayer';
import { BotTag } from '../../src/components/BotTag';
import { WebhookTag } from '../../src/components/WebhookTag';
import { TooltipHost } from '../../src/components/ui/TooltipHost';
import { ProfileMediaEditor } from '../../src/components/settings/ProfileMediaEditor';
import { VoiceChatResizeHandle } from '../../src/components/layout/VoiceChatResizeHandle';
import { RoomsBarResizeHandle } from '../../src/components/layout/RoomsBarResizeHandle';
import { SpaceBar } from '../../src/components/layout/SpaceBar';
import { hydrateFromReady } from '../../src/stores/auth';
import { setInstance } from '../../src/stores/instance';
import { MediaViewer } from '../../src/components/media/MediaViewer';
import { openMediaViewer } from '../../src/stores/mediaViewer';
import HomePage from '../../src/pages/HomePage';

window.__STRAFE_CONFIG__ = { apiUrl: `${location.origin}/fixture-api` };
hydrateFromReady({ user:{id:'7',username:'reader',display_name:'Reader'}, rooms:[], relationships:[],
  spaces:Array.from({length:30},(_,i)=>({id:String(100+i),name:`Space ${i}`,owner_id:'7'})), space_rooms:{} });
setInstance('communityInviteUrl', `${location.origin}/invite/strafe`);
const image = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="600" height="200"><rect width="600" height="200" fill="#557766"/></svg>');

render(() => <TransProvider lng="en" options={{resources:{en:{translation:en}},interpolation:{escapeValue:false}}}><Router><Route path="*" component={() => <main class="space-y-4 bg-background p-4 text-foreground">
  <div id="short"><VideoPlayer src="/fixture-video.webm" filename="short.webm" width={400} height={100} downloadUrl="/fixture-video.webm" /></div>
  <div id="portrait"><VideoPlayer src="/fixture-video.webm" filename="portrait.webm" width={200} height={400} /></div>
  <div id="tags"><BotTag bot/><WebhookTag webhook/><WebhookTag webhook={{kind:'bridge'}}/></div>
  <div id="tooltips" class="flex gap-4">
    <button title="Save changes">Save changes</button>
    <button title="Settings" aria-label="Settings"><span aria-hidden="true">⚙</span></button>
    <span class="block w-20 truncate" title="A very long filename that needs a tooltip">A very long filename that needs a tooltip</span>
  </div>
  <div id="profile"><ProfileMediaEditor name="Reader" userId="7" banner={image} avatarUploading={false} bannerUploading={false} onAvatarFile={()=>{}} onBannerFile={()=>{}} onInvalidFile={()=>{}} /></div>
  <div id="voice-layout" class="flex h-60 w-full border border-border">
    <div class="min-w-0 flex-1">Voice stage</div>
    <section data-voice-chat class="relative w-full shrink-0 md:w-[min(var(--voice-chat-width,416px),65%)]"><VoiceChatResizeHandle/>Text chat</section>
  </div>
  <div id="rooms-panel" class="relative h-32 w-[var(--rooms-bar-width)] border border-border"><RoomsBarResizeHandle/></div>
  <div id="rail" class="flex h-64"><SpaceBar/></div>
  <div id="home" class="flex h-[850px]"><HomePage/></div>
  <button id="open-viewer" onClick={()=>openMediaViewer([{url:image,filename:'landscape.svg'}])}>Open image</button>
  <TooltipHost/><MediaViewer/>
</main>} /></Router></TransProvider>, document.getElementById('root')!);
