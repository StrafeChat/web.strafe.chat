import { render } from 'solid-js/web';
import { createSignal, Show } from 'solid-js';
import '../../src/index.css';
import { installOverlayScrollbars } from '../../src/lib/overlayScrollbars';
import { MemberRolesEditor } from '../../src/components/MemberRolesEditor';
import { ContextMenu } from '../../src/components/ContextMenu';
import { showMenuAt } from '../../src/stores/contextMenu';
import { ResponsiveDialog } from '../../src/components/ui/ResponsiveDialog';
installOverlayScrollbars();
function Fixture(){
 const [modal,setModal]=createSignal(false);
 return <><main id="app" class="relative z-10 min-h-screen bg-background text-foreground">
 <div id="source-scroll" style="position:fixed;left:20px;top:20px;width:240px;height:600px;overflow:auto;border:1px solid gray">
  <div style="height:1200px;padding:20px">Scrollable app content</div>
 </div>
 <div id="clipped-viewport" style="position:fixed;left:400px;top:180px;width:240px;height:120px;overflow:hidden">
  <div id="clipped-scroll" style="width:240px;height:300px;overflow:auto"><div style="height:450px">Clipped scroll content</div></div>
 </div>
 <div id="transformed-scroll" style="position:fixed;left:680px;top:20px;width:260px;height:500px;overflow:auto;transform:scale(.8);transform-origin:top left">
  <div style="height:1000px">Transformed scroll content</div>
 </div>
 <div id="rtl-scroll" dir="rtl" style="position:fixed;left:20px;top:660px;width:240px;height:100px;overflow:auto">
  <div style="width:1200px;height:60px">Horizontal content</div>
 </div>
 <div style="position:fixed;left:200px;top:42px;width:32px">
  <MemberRolesEditor spaceId="space" userId="member" roleIds={[]} canManage viewerHighestPosition={100}
   spaceRoles={Array.from({length:12},(_,i)=>({id:String(i),name:`Role ${i}`,position:i+1,permissions:0,color:0,hoist:false,mentionable:false}))}
   onSaved={()=>{}}/>
 </div>
 <button id="menu-trigger" style="position:fixed;left:200px;top:44px;width:32px;height:32px" onClick={e=>showMenuAt(e.currentTarget,[{label:'Search roles',icon:'fa-magnifying-glass',onClick:()=>{}}])}>+</button>
 <button id="modal-trigger" onClick={()=>setModal(true)}>Modal</button>
 </main><ContextMenu/><Show when={modal()}><ResponsiveDialog title="Dialog" closeButton onClose={()=>setModal(false)}><div id="dialog-content" style="height:800px;flex-shrink:0">Dialog content</div></ResponsiveDialog></Show></>;
}
render(()=> <Fixture/>,document.getElementById('root')!);
