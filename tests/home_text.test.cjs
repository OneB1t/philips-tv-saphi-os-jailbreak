const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const read=n=>fs.readFileSync(path.join(__dirname,'../home-app',n),'utf8');
function load(config){const c={HomeConfig:config};vm.createContext(c);vm.runInContext(read('text.js')+read('app.js').split('/* Home UI */')[0],c);return c;}
const cz=load({language:'cs',clock24:true,summerTime:'EU',utcOffsetMinutes:60}),en=load({utcOffsetMinutes:60});
const at=(c,t)=>{const r=c.HomeClock(Date.parse(t));return r.time+'|'+r.date;};
assert.equal(at(cz,'2026-12-27T13:05:00Z'),'14:05|ne 27. 12.');
assert.equal(at(en,'2026-12-27T13:05:00Z'),'2:05 PM|Sun, Dec 27');
assert.equal(at(cz,'2026-12-31T23:30:00Z'),'0:30|pá 1. 1.');
// EU summer time: 29 March and 25 October 2026, 01:00 UTC.
assert.deepEqual(['2026-03-29T00:59:00Z','2026-03-29T01:00:00Z','2026-10-25T00:59:00Z','2026-10-25T01:00:00Z'].map(t=>cz.HomeClock(Date.parse(t)).time),['1:59','3:00','2:59','2:00']);
assert.equal(cz.HomeText('Settings'),'Nastavení');assert.equal(cz.HomeText('Netflix'),'Netflix');assert.equal(en.HomeText('Settings'),'Settings');
// Every key must still exist in the sources, or its translation is silently lost.
const sources=['app.js','bridge.js','dlna.js','index.html'].map(read).join('\n').replace(/\\'/g,"'");
for(const key of Object.keys(cz.HomeTexts.cs))assert.ok(sources.includes(key),'Unused translation: '+key);
// And every text passed for translation has a Czech version.
for(const [,q,key] of sources.replace(/TV's/g,'TV’s').matchAll(/\b(?:HomeText|text|t|notify|Error)\((["'])((?:(?!\1).)+)\1\)/g))
  if(!/^(Invalid|Device detection is unavailable)/.test(key))assert.ok(key.replace('TV’s own',"TV's own").replace(/TV’s default/,"TV's default") in cz.HomeTexts.cs,'Not translated: '+key);
console.log('Passed: Czech text, 24-hour clock, summer time and complete translations.');
