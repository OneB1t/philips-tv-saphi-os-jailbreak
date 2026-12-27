// OLED754 / TPM196E: recovery without a backup, boot record, key log, diagnosis.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const read=n=>fs.readFileSync(path.join(__dirname,'..',n),'utf8');
const DASH='/3rd/html5/php/dash/index.html',BROWSER='/3rd/html5/php/ContentBrowser/content_browser.html';
const stock=JSON.stringify({item:['TV','Apps'].map(row1=>({row1,row2:[{itemName:'Example',itemImg:'e.png'},{itemName:'Reorder',itemImg:'r.svg'}]}))});

function page(pathname,storage=new Map([['IHSMenuItems',stock]])) {
  const events=[],images=[],timers=[],listeners={},calls=[],opened=[];
  const add=(t,f)=>(listeners[t]=listeners[t]||[]).push(f), remove=(t,f)=>{listeners[t]=(listeners[t]||[]).filter(x=>x!==f);};
  // TPM196E shape: every method sits directly on the service.
  const service={advMsg:(w,m)=>calls.push([w,m]),setIhsStatusforAd(v){calls.push(['ihs',v]);},notifyOpenUrl:v=>opened.push(JSON.parse(v).URL)};
  const c={location:{protocol:'file:',pathname,reload(){c.reloaded=true;}},navigator:{userAgent:'TPM196E'},
    localStorage:{getItem:k=>storage.has(k)?storage.get(k):null,setItem:(k,v)=>storage.set(k,String(v)),removeItem:k=>storage.delete(k)},
    document:{hidden:false,documentElement:{style:{}},addEventListener:add,removeEventListener:remove},
    addEventListener:add,removeEventListener:remove,setTimeout:f=>timers.push(f),setInterval:f=>{c.tick=f;return 1;},clearInterval:()=>{c.tick=null;},
    Image:function(){images.push(this);Object.defineProperty(this,'src',{set(u){events.push(JSON.parse(decodeURIComponent(u.split('data=')[1])));}});},
    XMLHttpRequest:function(){this.open=this.setRequestHeader=()=>{};this.send=d=>{c.backup=d;this.status=200;this.onload();};},
    getTvJspService:()=>service,open_small_Ads_window(){}};
  c.window=c;c.__nativeHomeRestoreBase=c.__nativeHomeDiagnoseBase='http://h/n';vm.createContext(c);
  return Object.assign(c,{storage,events,images,timers,listeners,calls,opened,run:s=>vm.runInContext(s,c),last:n=>events.filter(e=>e.event===n).pop()});
}
const runtime=keylog=>'window.__nativeHomeConfig='+JSON.stringify({base:'http://h/n',keylog})+';\n'+read('native-home/compat.js')+read('native-home/adhide.js');
function install(p,keylog=false){p.__nativeHomeInstall={base:'http://h/n',runtime:runtime(keylog)};p.run(read('native-home/install.js'));}
function boot(storage){ // A fresh dashboard whose menu images fire the saved hook.
  const p=page(DASH,storage),img=JSON.parse(storage.get('IHSMenuItems')).item[0].row2[1].itemImg;
  p.run('(function(){'+img.match(/onload="([^"]+)" onerror=/)[1]+'}).call({})');
  p.timers.splice(0).forEach(f=>f());return p;
}

// Install from the content browser, then record the hook and the runtime.
let b=page(BROWSER);install(b);
assert(b.last('installed'));assert.deepEqual(b.opened,['file://'+DASH]);
let d=boot(b.storage),diag=JSON.parse(b.storage.get('compact-home.diag.v1'));
assert.equal(diag.hooks,1);assert.equal(diag.runs,1);assert.equal(diag.mode,'adhide');
boot(b.storage);assert.equal(JSON.parse(b.storage.get('compact-home.diag.v1')).hooks,2);
// A lost ready beacon is retried; a delivered one is not.
const beacon=d.images[0];assert.equal(d.events.filter(e=>e.event==='ready').length,1);
beacon.onerror();d.timers.splice(0).forEach(f=>f());
assert.equal(d.events.filter(e=>e.event==='ready').length,2);
d.images[1].onload();assert.equal(d.timers.length,0);
// A runtime failure is recorded.
b.storage.set('compact-home.runtime.v1',"throw new Error('fixture')");boot(b.storage);
assert.match(JSON.parse(b.storage.get('compact-home.diag.v1')).error,/fixture/);
console.log('Passed: content-browser install, on-TV boot record, beacon retry and recorded runtime failure.');

// The key log observes without blocking, stays bounded, and stops on restore.
b=page(BROWSER);install(b,true);d=boot(b.storage);
const event={type:'keydown',keyCode:462,key:'Menu',preventDefault(){throw Error('blocked');},stopImmediatePropagation(){throw Error('blocked');},stopPropagation(){throw Error('blocked');}};
for(let i=0;i<70;i++)d.listeners.keydown.forEach(f=>f(event));
assert(!d.calls.some(c=>c[0]==='ihs'),'Key logging makes no guessed native call');
let keys=JSON.parse(b.storage.get('compact-home.keys.v1'));assert.equal(keys.length,60);assert.equal(keys[0].code,462);
const p=page(BROWSER,b.storage),before=JSON.stringify([...b.storage]);p.run(read('native-home/diagnose.js'));
assert.equal(JSON.stringify([...b.storage]),before,'Diagnosis changes nothing');
assert.deepEqual(p.last('diagnostics').menu,{anchors:2,hooked:2});assert.equal(p.last('diagnostics-keys').keys.length,60);
assert.match(p.last('diagnostics-api').setIhsStatusforAd,/calls\.push/);assert.match(p.last('diagnostics-api').gotoSysPage,/^error/);
page(BROWSER,b.storage).run(read('native-home/restore.js'));
assert.equal(b.storage.get('IHSMenuItems'),stock);assert.equal(b.storage.size,1,'Restore leaves nothing behind');
const stub=d.open_small_Ads_window;d.tick();assert.equal(d.tick,null);assert.notEqual(d.open_small_Ads_window,stub);
assert.deepEqual([d.listeners.keydown.length,d.listeners.keyup.length,d.listeners.focus.length],[0,0,0]);
console.log('Passed: passive bounded key log, read-only diagnosis and live guard shutdown on restore.');

// With the stock window channel, the running dashboard gets the new runtime; no second one opens.
{
  const w=page(BROWSER),sent=[];w.mtvuiUtil={sendPlatWinEvent:(n,m)=>sent.push([n,JSON.parse(m)])};w.setTimeout=f=>f();install(w);
  assert.equal(w.last('installed').handoff,true);assert.equal(sent.length,3);assert(sent.every(([n,m])=>n===2&&m.msgType==='execute'&&m.value===sent[0][1].value&&!/['"\\]/.test(m.value)));
  const code=w.storage.get('compactHomeHandoff');assert.equal(sent[0][1].value,'eval(localStorage.compactHomeHandoff)');
  const runs=[],ctx={location:{pathname:'/3rd/html5/php/dash/index.html'},localStorage:{getItem:k=>k==='compact-home.runtime.v1'?w.storage.get(k):'{}'},eval:r=>runs.push(r)};ctx.window=ctx;
  const go=()=>new Function('window','location','localStorage','eval',code)(ctx,ctx.location,ctx.localStorage,ctx.eval);
  ctx.location.pathname='/other';go();assert.equal(runs.length,0);ctx.location.pathname='/3rd/html5/php/dash/index.html';go();go();assert.deepEqual(runs,[w.storage.get('compact-home.runtime.v1')]);
}
// Restore never claims success it did not achieve.
function restore(change){const s=page(BROWSER);install(s);change(s.storage);const r=page(BROWSER,s.storage);r.run(read('native-home/restore.js'));return r;}
assert.equal(restore(()=>{}).last('stock-restored').source,'backup');
for(const bad of [null,'{broken','null']){
  const r=restore(s=>bad===null?s.delete('compact-home.stock-menu.v1'):s.set('compact-home.stock-menu.v1',bad));
  assert.equal(r.last('stock-restored').source,'unhooked');assert.equal(r.storage.get('IHSMenuItems'),stock);
}
let r=restore(s=>s.set('compact-home.stock-menu.v1',s.get('IHSMenuItems')));
assert.equal(r.last('stock-restored').source,'unhooked');assert.equal(r.storage.get('IHSMenuItems'),stock);
r=restore(s=>{s.delete('compact-home.stock-menu.v1');s.set('IHSMenuItems','{broken');});
assert(r.last('restore-error'));assert(!r.last('stock-restored'));assert(!r.storage.has('compact-home.enabled.v1'));
r=page(BROWSER);r.run(read('native-home/restore.js'));assert.equal(r.last('stock-restored').source,'not-hooked');
// Reinstalling after losing the backup must not save the hook as stock.
b=page(BROWSER);install(b);b.storage.delete('compact-home.stock-menu.v1');install(b);
assert.equal(b.backup,stock);assert.equal(b.storage.get('compact-home.stock-menu.v1'),stock);
console.log('Passed: exact, backup-free, damaged-backup and failed restore; clean reinstall backup.');
