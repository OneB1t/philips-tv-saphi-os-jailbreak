// TPM196E full mode: the stock page and its bridge element must survive, and
// every failure must lead back to the stock Home.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const read=n=>fs.readFileSync(path.join(__dirname,'..',n),'utf8');
function start({diag,works=true}={}) {
  let clock=0,next=0;const timers=new Map(),store=new Map([['compact-home.enabled.v1','1']]),pages=[],events=[];
  if(diag)store.set('compact-home.diag.v1',JSON.stringify(diag));
  const target=()=>{const l=[];return {l,addEventListener:(t,f)=>l.push([t,f]),removeEventListener:(t,f)=>{const i=l.findIndex(x=>x[0]===t&&x[1]===f);if(i>=0)l.splice(i,1);},
    fire(type,code){const e={type,keyCode:code,preventDefault(){this.prevented=true;},stopImmediatePropagation(){this.stopped=true;}};l.filter(x=>x[0]===type).slice().forEach(x=>x[1](e));return e;}};};
  const forwarded=[],button={tagName:'BUTTON',focus(){},dispatchEvent:e=>forwarded.push(e)};
  const view=Object.assign(target(),{focus(){},document:{open(){},close(){},write(){if(works){view.HomeApp={destroy(){view.destroyed=true;}};view.HomeTV={live:true};}},
    activeElement:button,querySelector:()=>button,createEvent:()=>({initEvent(t){this.type=t;}})}});
  const children=[],root={style:{},appendChild(e){children.push(e);e.parentNode=root;},removeChild(e){children.splice(children.indexOf(e),1);}};
  const styles=[],head={appendChild(e){styles.push(e);e.parentNode=head;},removeChild(e){styles.splice(styles.indexOf(e),1);}};
  const forbid=()=>{throw Error('the stock document was replaced');},stockAd=()=>{};
  const c=Object.assign(target(),{location:{protocol:'file:',pathname:'/3rd/html5/php/dash/index.html'},innerWidth:1920,focus(){},Date:{now:()=>clock+(c.jump||0)},performance:{now:()=>clock},
    document:Object.assign(target(),{hidden:false,documentElement:root,head,open:forbid,write:forbid,createElement:()=>({style:{},setAttribute(){},contentWindow:view})}),
    localStorage:{getItem:k=>store.has(k)?store.get(k):null,setItem:(k,v)=>store.set(k,v)},
    Image:function(){Object.defineProperty(this,'src',{set:u=>events.push(JSON.parse(decodeURIComponent(u.split('data=')[1])))});},
    getTvJspService:()=>({advMsg(){}}),mtvuiUtil:{gotoSysPage:(...a)=>pages.push(a)},show_small_Ads_window:stockAd,g_iHS_freeze_counter:90,g_iHShowInited:true,
    setTimeout:(f,d)=>{timers.set(++next,{f,at:clock+d});return next;},clearTimeout:i=>timers.delete(i),
    setInterval:(f,d)=>{timers.set(++next,{f,at:clock+d,every:d});return next;},clearInterval:i=>timers.delete(i),__nativeHomeConfig:{base:'http://h/n',html:''}});
  c.window=c;vm.createContext(c);vm.runInContext(read('native-home/frame.js'),c);
  return {c,view,children,styles,pages,events,forwarded,store,stockAd,diag:()=>JSON.parse(store.get('compact-home.diag.v1')),
    // Like the real remote: Home (462) never sends keyup.
    press:code=>{const e=view.fire('keydown',code);if(code!==462)view.fire('keyup',code);return e;},
    wait(ms){const end=clock+ms;for(;;){const n=[...timers].filter(([,t])=>t.at<=end).sort((a,b)=>a[1].at-b[1].at)[0];if(!n)break;const [i,t]=n;clock=t.at;if(t.every)t.at+=t.every;else timers.delete(i);t.f();}clock=end;}};
}
const stock=h=>{assert.equal(h.children.length,0);assert.equal(h.c.NativeHome,undefined);assert.equal(h.c.show_small_Ads_window,h.stockAd);assert.equal(h.c.l.length+h.c.document.l.length,0);};

let h=start();assert.equal(h.children.length,1);assert.deepEqual([h.diag().unfinished,h.diag().runs],[0,1]);assert.equal(h.events.pop().event,'ready');
h.press(39);assert.equal(h.c.g_iHS_freeze_counter,0,'A key press restarts the stock idle countdown');
assert.equal(h.view.fire('keydown',39).stopped,undefined,'Arrows reach the custom Home');
assert.equal(h.c.fire('keydown',38).stopped,true);assert.equal(h.forwarded.pop().keyCode,38,'Stray keys are redirected');
assert.equal(h.press(462).stopped,true);assert.deepEqual(h.pages,[['sys_index']]);
h.c.document.hidden=true;h.c.document.fire('visibilitychange');h.wait(5000);assert.equal(h.children.length,1,'A normal close keeps the custom Home ready');
assert.equal(h.c.fire('keydown',38).stopped,undefined,'Hidden Home leaves keys alone');
// Recorded on a 55OLED754: the TV itself sends 478 every 2 s, and 806 with Home.
h=start();const stockKeys=[];h.c.key_handle_keydown=e=>stockKeys.push(e.keyCode);h.c.key_handle_keyup=()=>{};
for(let i=0;i<20;i++){assert.equal(h.view.fire('keydown',478).stopped,true);h.wait(100);}h.view.fire('keydown',806);
assert.deepEqual([h.pages.length,stockKeys.length,h.c.g_iHS_freeze_counter,h.children.length],[0,0,90,1],'TV messages neither close Home nor keep the panel awake');
assert.equal(h.press(447).stopped,true);assert.deepEqual(stockKeys,[447],'Other remote keys get the stock behaviour');
console.log('Passed: stock document kept, key routing, idle countdown and normal close.');

h=start();h.press(462);h.wait(2600);stock(h);assert.equal(h.diag().released,'close-failed');assert(h.view.destroyed);
h=start();for(let i=0;i<3;i++){h.press(462);h.wait(300);}stock(h);assert.equal(h.diag().released,'home-pressed-3-times');
h=start();for(let i=0;i<5;i++)h.view.fire('keydown',462);assert.equal(h.pages.length,1,'A held key counts once');
h=start();h.c.mtvuiUtil.gotoSysPage=()=>{throw Error('x');};h.press(462);stock(h);
h=start({works:false});h.wait(6000);stock(h);assert.deepEqual([h.diag().released,h.diag().unfinished],['start-timeout',1]);
h=start({works:false});h.c.jump=3.6e11;h.wait(1000);assert.equal(h.children.length,1,'The boot clock jump must not expire the start limit');
h.view.HomeApp={destroy(){}};h.view.HomeTV={live:true};h.wait(300);assert.equal(h.diag().runs,1);
h=start({diag:{unfinished:2}});assert.equal(h.children.length,0);assert.equal(h.diag().disabled,'unfinished starts');
h=start();h.store.delete('compact-home.enabled.v1');h.wait(1100);stock(h);
h=start({});assert.equal(h.styles.length,1,'Stock page is hidden behind the see-through Home');h.c.NativeHome.restore();assert.equal(h.styles.length,0,'Restore shows the stock page again');
console.log('Passed: failed close, triple Home, failed start, repeated failure and restore all return to stock Home.');

// Flat firmware takes one JSON request, like its own Home sends.
function launch(id,url,flat) {
  const calls=[],s={StartSmartTVApp:(...a)=>calls.push(a)};if(!flat)s.tvServices={StartSmartTVApp:s.StartSmartTVApp};
  const c={location:{protocol:'file:',pathname:'/3rd/html5/php/dash/index.html'},TV_JSP(){},getTvJspService:()=>s,mtvuiUtil:{gotoSysPage(){}},
    localStorage:{getItem:()=>JSON.stringify({item:[{row1:'Apps',row2:[{itemName:'X',applicationId:id,applicationURL:url}]}]})}};
  c.window=c.parent=c;vm.createContext(c);vm.runInContext(read('home-app/bridge.js'),c);
  c.HomeTV.app(c.HomeTV.installedApps()[0].id);return calls[0];
}
const request=a=>{assert.equal(a.length,1);return JSON.parse(a[0]).PARAMETER;};
assert.deepEqual(request(launch('4823_1','',true)),{ComID:0,AppID:'Null',URL:'Null',AppName:'youtube',REQUEST:'SET'});
assert.deepEqual(request(launch('99_1','https://a.example',true)),{ComID:0,AppID:'99_1',URL:'https://a.example',AppName:'Null',REQUEST:'SET'});
assert.equal(request(launch('3983_2','https://a.example',true)).AppName,'Rakuten');
assert.equal(JSON.stringify(launch('4823_1','',false)),JSON.stringify([0,'Null','Null','youtube']));
// Network, USB and Miracast open their own page; leaving again would replace it.
function source(id) {
  const calls=[],c={location:{protocol:'file:',pathname:'/3rd/html5/php/dash/index.html'},TV_JSP(){},getTvJspService:()=>({}),mtvuiUtil:{gotoSysPage:p=>calls.push(p)},
    NativeHome:{leaving:()=>calls.push('leaving'),report(){}},InputSource:function(){this.checkTimeShift=()=>false;this.getInputList=()=>[];this.setInputSource=i=>{calls.push('set '+i);return true;};}};
  c.window=c.parent=c;vm.createContext(c);vm.runInContext(read('home-app/bridge.js'),c);c.HomeTV.source(id);return calls;
}
for(const id of ['1_7','1_8','1_99'])assert.deepEqual(source(id),['leaving','set '+id]);
assert.deepEqual(source('4'),['set 4','leaving','sys_index']);
// The same pages as pinnable tiles.
{
  let saved=null,down=false;const calls=[],c={location:{protocol:'file:',pathname:'/3rd/html5/php/dash/index.html'},TV_JSP(){},getTvJspService:()=>({}),mtvuiUtil:{gotoSysPage:p=>calls.push(p)},localStorage:{getItem:()=>saved,setItem:(k,v)=>{saved=v;}},
    InputSource:function(){this.checkTimeShift=()=>false;this.getInputList=()=>down?[]:[{id:'1_8',name:'Network'},{id:'1_7',name:'USB'},{id:'4',name:'Xbox',oName:'HDMI 1',aName:'Xbox'},{id:'5',name:'HDMI 2'}];this.setInputSource=i=>{calls.push('set '+i);return true;};}};
  c.window=c.parent=c;vm.createContext(c);vm.runInContext(read('home-app/bridge.js'),c);
  const tiles=()=>Array.from(c.HomeTV.shortcuts(),a=>[a.id,a.name].join()),all=['source:1_8,Network (DLNA)','source:1_7,USB','source:4,Xbox','source:5,HDMI 2','continue,Continue watching','sleep,Sleep timer','service,Service information'];
  assert.deepEqual(tiles(),all);down=true;assert.deepEqual(tiles(),all,'A source list that is not ready keeps the pinned inputs');
  c.HomeTV.app('source:5');assert.deepEqual(calls,['set 5','sys_index']);calls.length=0;
  c.HomeTV.app('source:1_8');assert.deepEqual(calls,['set 1_8']);
}
// A pinned folder: opened through the media browser, imported once, removable.
{
  const store={'compact-home.dlna.v1':JSON.stringify([{n:3,name:'Films',path:['NAS','Films'],type:6,fresh:true},{n:4,name:'broken'}])},sent=[],timers=[];
  const c={location:{protocol:'file:',pathname:'/3rd/html5/php/dash/index.html'},TV_JSP(){},getTvJspService:()=>({}),setTimeout:f=>timers.push(f),DlnaAgent:function(){},
    localStorage:{getItem:k=>k in store?store[k]:null,setItem:(k,v)=>{store[k]=v;},removeItem:k=>{delete store[k];}},
    mtvuiUtil:{gotoSysPage(){},sendPlatWinEvent:(w,m)=>sent.push([w,JSON.parse(m).msgType,/['"\\]/.test(JSON.parse(m).value)])},InputSource:function(){this.checkTimeShift=()=>false;this.getInputList=()=>[];this.setInputSource=()=>true;}};
  c.window=c.parent=c;vm.createContext(c);vm.runInContext(read('home-app/bridge.js'),c);
  assert.deepEqual(Array.from(c.HomeTV.newPins()),['dlna:3']);assert.deepEqual(Array.from(c.HomeTV.newPins()),[]);
  c.HomeTV.app('dlna:3');assert.deepEqual(JSON.parse(store['compact-home.dlna.request']).path,['NAS','Films']);assert.equal(JSON.parse(store['compact-home.dlna.request']).play,true);
  timers.shift()();assert.deepEqual(sent,[[1,'execute',false]],'The TV loses messages that contain quotes');
  delete store['compact-home.dlna.request'];timers.shift()();assert.equal(sent.length,1,'Stops once the browser took the request');
  c.HomeTV.removePin('dlna:3');assert.throws(()=>c.HomeTV.app('dlna:3'),/no longer exists/);
}
console.log('Passed: app launch requests for both firmware families, page-type sources and DLNA shortcuts.');
