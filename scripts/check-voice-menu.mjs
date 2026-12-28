import assert from 'node:assert/strict';
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';
const server = await createServer({
  logLevel:'error', server:{host:'127.0.0.1',port:0,hmr:false},
  optimizeDeps:{entries:['scripts/fixtures/voice-menu.html']},
});
const screenshots = process.env.MENU_SCREENSHOTS;
if(screenshots) mkdirSync(screenshots,{recursive:true});
let browser;
const errors = [], writes = [];
let pendingGate = null;
try {
  await server.listen();
  browser = await chromium.launch({executablePath:process.env.BROWSER_PATH ||
    ['/usr/bin/chromium','/usr/bin/google-chrome'].find(existsSync)});
  const origin = server.resolvedUrls.local[0];
  const open = async (mobile = false, restricted = false) => {
    const p = await browser.newPage({viewport: mobile ? {width:390,height:844} : {width:1080,height:760},hasTouch:mobile,isMobile:mobile, ...(mobile ? {userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1'} : {})});
    p.setDefaultTimeout(15000);
    p.on('pageerror', e=>errors.push(e.message));
    p.on('console', m=>{if(m.type()==='error')errors.push(m.text());});
    await p.route('**/fixture-api/**', async route=>{
      const req=route.request();
      if(req.method()!=='GET'){
        writes.push({path:new URL(req.url()).pathname,method:req.method(),body:req.postDataJSON()});
        if(pendingGate) await pendingGate;
        return route.fulfill({status:204});
      }
      return route.fulfill({json:[]});
    });
    await p.goto(new URL('scripts/fixtures/voice-menu.html'+(restricted?'?restricted':''),origin).href,{waitUntil:'commit'});
    await p.getByRole('button',{name:/Alex Morgan/}).waitFor({timeout:90000});
    return p;
  };
  const focused = (p,name)=>p.waitForFunction(name=>document.activeElement?.textContent?.trim()===name ||
    document.activeElement?.getAttribute('aria-label')===name,name);
  const menus = p=>p.getByRole('menu');
  const screenshot=async(p,name)=>{
    if(!screenshots) return;
    await p.evaluate(()=>document.fonts.ready);
    await p.waitForTimeout(300);
    let clip;
    if(p.viewportSize().width > 768){
      const boxes=await p.locator('article section, [role=menu]').evaluateAll(els=>els
        .filter(el=> el.matches('[role=menu]') || el.getAttribute('aria-label')==='Studio North voice rooms')
        .map(el=>{const r=el.getBoundingClientRect();return {x:r.x,y:r.y,right:r.right,bottom:r.bottom};}));
      const x=Math.max(0,Math.floor(Math.min(...boxes.map(b=>b.x))-16));
      const y=Math.max(0,Math.floor(Math.min(...boxes.map(b=>b.y))-16));
      clip={x,y,width:Math.min(p.viewportSize().width-x,Math.ceil(Math.max(...boxes.map(b=>b.right))-x+16)),
        height:Math.min(p.viewportSize().height-y,Math.ceil(Math.max(...boxes.map(b=>b.bottom))-y+16))};
    }
    await p.screenshot({path:join(screenshots,name+'.png'),animations:'disabled',...(clip?{clip}:{})});
  };
  const withinViewport=async p=>{
    for(const box of await menus(p).evaluateAll(els=>els.map(e=>{
      const r=e.getBoundingClientRect();return {x:r.x,y:r.y,right:r.right,bottom:r.bottom};
    }))) {
      assert(box.x>=0&&box.y>=0&&box.right<= (p.viewportSize().width+1)&&box.bottom<=(p.viewportSize().height+1),'menu stays inside viewport');
    }
  };

  const p=await open();
  const person=p.getByRole('button',{name:/Alex Morgan/});
  await person.click({button:'right'});
  const volume=p.getByRole('slider',{name:'User volume'});
  await volume.waitFor();
  await focused(p,'User volume');
  assert.equal(await volume.inputValue(),'100');
  await p.keyboard.press('ArrowRight');
  assert.equal(await volume.inputValue(),'101');
  assert.equal(await p.evaluate(()=>window.menuVoice.userVolumes['8']),101);
  await p.keyboard.press('ArrowDown');
  await focused(p,'Mute for me');
  await p.keyboard.press('Space');
  await focused(p,'Unmute for me');
  assert.equal(await p.getByRole('menuitemcheckbox',{name:'Unmute for me'}).getAttribute('aria-checked'),'true');
  await p.keyboard.press('ArrowDown');
  await focused(p,'Stream volume');
  await p.keyboard.press('ArrowRight');
  const stream=p.getByRole('slider',{name:'Stream volume'});
  assert.equal(await stream.inputValue(),'101');
  assert(await stream.evaluate(el=>{
    const css=getComputedStyle(el);
    return el.matches(':focus-visible') && css.outlineStyle!=='none' && parseFloat(css.outlineWidth)>=2 &&
      parseFloat(css.borderRadius)>=8 && parseFloat(css.outlineOffset)>=1;
  }), 'Keyboard focus has a visible rounded outer outline on the slider');
  await screenshot(p,'voice-controls');
  await p.keyboard.press('Tab');
  assert.equal(await menus(p).count(),0,'Tab exits while a range control has keyboard focus');
  await person.click({button:'right'});
  await focused(p,'User volume');
  await p.keyboard.press('ArrowDown'); await p.keyboard.press('ArrowDown');
  await focused(p,'Stream volume');
  await p.keyboard.press('End');
  assert.equal(await stream.inputValue(),'200');
  await p.keyboard.press('ArrowDown');
  await focused(p,'Mute stream');
  await p.keyboard.press('Space');
  assert(await p.getByRole('slider',{name:'Stream volume'}).isDisabled());
  assert.equal(await p.getByRole('menuitemcheckbox',{name:'Unmute stream'}).getAttribute('aria-checked'),'true');
  await p.keyboard.press('ArrowDown');
  await p.keyboard.press('Space');
  assert.equal(await p.evaluate(()=>window.menuVoice.unwatched['8']),true);
  const move=p.getByRole('menuitem',{name:'Move to',exact:true});
  await move.focus();
  await p.keyboard.press('ArrowRight');
  await focused(p,'Studio');
  await withinViewport(p);
  assert.equal(await menus(p).count(),2);
  await screenshot(p,'voice-move-keyboard-edge');
  await p.keyboard.press('Escape');
  await focused(p,'Move to');
  await p.keyboard.press('Escape');
  assert(await person.evaluate(el=>el===document.activeElement));

  // Real moderation endpoint, selected through the common nested menu.
  await person.click({button:'right'});
  await move.focus();
  await p.keyboard.press('Enter');
  await focused(p,'Studio');
  await p.keyboard.press('Enter');
  await p.waitForFunction(()=>!document.querySelector('[role=menu]'));
  assert.deepEqual(writes.at(-1),{method:'PATCH',path:'/fixture-api/spaces/99/members/8/voice',body:{room_id:'21'}});

  // A slow voice action must not close a newly opened, unrelated menu.
  let finishRequest;
  pendingGate=new Promise(resolve=>{finishRequest=resolve;});
  await person.click({button:'right'});
  const delayed=p.waitForRequest(req=>req.url().endsWith('/members/8/voice')&&req.method()==='PATCH');
  await p.getByRole('menuitem',{name:'Mute for everyone',exact:true}).click();
  await delayed;
  await p.locator('#nested').focus();
  await p.keyboard.press('Enter');
  await focused(p,'Notification settings');
  finishRequest(); pendingGate=null;
  await p.waitForTimeout(100);
  await focused(p,'Notification settings');
  await p.keyboard.press('Escape');

  // The actual stage audience click has the same menu, without a voice slider.
  const audience=p.getByRole('button',{name:/Casey Lee/}).filter({hasNotText:'Bring'});
  await audience.last().click({button:'right'});
  await p.getByRole('menuitem',{name:'Bring on stage',exact:true}).waitFor();
  assert.equal(await p.getByRole('slider').count(),0);
  await screenshot(p,'stage-moderation');
  await p.getByRole('menuitem',{name:'Bring on stage',exact:true}).click();
  await p.waitForFunction(()=>!document.querySelector('[role=menu]'));
  assert.deepEqual(writes.at(-1),{method:'PATCH',path:'/fixture-api/rooms/25/stage/9',body:{speaker:true}});

  // Deep nesting and keyboard return, including logical direction in RTL.
  await p.locator('#nested').focus();
  await p.keyboard.press('Enter');
  await focused(p,'Notification settings');
  await p.keyboard.press('ArrowRight');
  await focused(p,'Override for room');
  await p.keyboard.press('ArrowRight');
  await focused(p,'All messages');
  assert.equal(await menus(p).count(),3);
  await withinViewport(p);
  assert(await menus(p).evaluateAll(els=>{
    const rects=els.map(el=>el.getBoundingClientRect());
    return rects.every((a,i)=>rects.slice(i+1).every(b=>a.right<=b.left || b.right<=a.left));
  }), 'Deep menu continues outward after flipping at an edge');
  await screenshot(p,'nested-keyboard-levels');
  await p.keyboard.press('ArrowLeft');
  await focused(p,'Override for room');
  await p.keyboard.press('Escape');
  await focused(p,'Notification settings');
  await p.keyboard.press('Escape');
  assert(await p.locator('#nested').evaluate(el=>el===document.activeElement));
  await p.evaluate(()=>window.rtlMenu());
  await p.locator('#nested').focus(); await p.keyboard.press('Enter');
  await focused(p,'Notification settings'); await p.keyboard.press('ArrowLeft');
  await focused(p,'Override for room'); await p.keyboard.press('ArrowRight');
  await focused(p,'Notification settings'); await p.keyboard.press('Escape');
  await person.click({button:'right'});
  const rtlMove=p.getByRole('menuitem',{name:'نقل إلى',exact:true});
  await rtlMove.focus();
  await p.keyboard.press('ArrowLeft');
  await focused(p,'Studio');
  await withinViewport(p);
  await screenshot(p,'voice-rtl-submenu');
  await p.keyboard.press('ArrowRight');
  await focused(p,'نقل إلى');
  await p.keyboard.press('Escape');
  await p.close();

  const mobile=await open(true);
  const mobilePerson=mobile.getByRole('button',{name:/Alex Morgan/});
  // Test the production long-press path with a real touch pointer.
  const rect=await mobilePerson.boundingBox();
  const cdp=await mobile.context().newCDPSession(mobile);
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:rect.x+20,y:rect.y+10}]});
  await mobile.waitForTimeout(800);
  await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  await mobile.getByRole('slider',{name:'User volume'}).waitFor();
  await mobile.waitForTimeout(750); // iOS helper suppresses the release-tap.
  await withinViewport(mobile);
  await screenshot(mobile,'voice-mobile-sheet');
  const mobileVolume=mobile.getByRole('slider',{name:'User volume'});
  const sliderBox=await mobileVolume.boundingBox();
  await mobileVolume.tap({position:{x:sliderBox.width*0.75,y:sliderBox.height/2}});
  assert(Number(await mobileVolume.inputValue())>100);
  assert.equal(await menus(mobile).count(),1);
  await mobile.getByRole('menuitem',{name:'Move to',exact:true}).tap();
  await mobile.getByRole('menuitem',{name:'Back',exact:true}).waitFor();
  await mobile.getByRole('menuitem',{name:'Studio',exact:true}).waitFor();
  await screenshot(mobile,'voice-mobile-submenu-back');
  await mobile.getByRole('menuitem',{name:'Back',exact:true}).tap();
  await mobile.getByRole('slider',{name:'User volume'}).waitFor();
  await mobile.evaluate(()=>window.removeVoiceUser());
  await mobile.waitForFunction(()=>!document.querySelector('[role=menu]'));
  await mobile.close();

  const limited=await open(false,true);
  await limited.getByRole('button',{name:/Alex Morgan/}).click({button:'right'});
  await limited.getByRole('slider',{name:'User volume'}).waitFor();
  for(const name of ['Mute for everyone','Deafen for everyone','Move to','Disconnect']) assert.equal(await limited.getByRole('menuitem',{name,exact:true}).count(),0);
  await limited.close();
  assert.deepEqual(errors,[]);
  console.log('Voice and shared menu checks passed.');
} finally {
  if(errors.length)console.error(errors);
  await browser?.close();
  await server.close();
}
