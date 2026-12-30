import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import I from '../js/station-intel.js';

const now=Date.parse('2026-12-30T03:55Z')/60000;
const issued='2026-12-29T23:58Z',radarTime='2026-12-30T03:50Z';
const feeds={
 radar:{now:{utc:radarTime,towns:{moraga:[1,.205],downtownoakland:[1,.126],berkeleyhills:[1,.193],lafayette:[1,.154],concordairport:[1,.331],doughertyvalley:[1,.331],danville:[1,.157],clayton:[1,.276]}}},
 regional:{generated_at:'2026-12-30T03:45Z',regional:{nws_discussions:{MTR:{issued,short_term:'Scattered showers are ongoing ahead of a powerful cold front that will push through our area beginning in the North Bay this afternoon, then push south across our area this evening. The strong winds will be driven by an H85 LLJ of 70-80kts wrapping around the base of the trough.'}}}}
};
const rows=(fn=()=>({}))=>Array.from({length:157},(_,i)=>{let age=156-i,h=age/6;return {t:now-age*10,temp:50,dew:49.5,rh:99,wind:3,gust:5,dir:140,press:29.52,rate:age<6?.51:age<36?.36:0,rain:age<6?.085:age<36?.06:0,solar:0,...fn(h,age)};});
test('fresh regional discussion and radar support front context, with rate and timing attribution',()=>{
 const a=I.analyze(rows(),now),b=I.regionalBrief(a,now,feeds);
 assert.ok(b);
 assert.match(b.text,/broad rain shield of the powerful cold front/);
 assert.match(b.text,/Heavy rain/);
 assert.match(b.text,/MRMS radar/);
 assert.match(b.text,/Concord and Dougherty Valley/);
 assert.match(b.text,/70–80 kt low-level jet at 850 mb/);
 assert.match(b.text,/Steady pressure leaves frontal passage unconfirmed/);
 assert.doesNotMatch(b.text,/front has passed|moving east|has cleared/);
 assert.ok(b.text.trim().split(/\s+/).length <= 70, b.text);
 assert.match(b.text,/last observed hour/);
 assert.equal(b.nwsAt,Date.parse(issued)/60000);
 assert.equal(b.radarAt,Date.parse(radarTime)/60000);
});
test('radar remains useful without fresh or relevant frontal discussion',()=>{
 for (const modify of [f=>f.regional.regional.nws_discussions.MTR.issued='2026-12-29T07:00Z',f=>f.regional.generated_at='2026-12-29T10:00Z',f=>f.regional.regional.nws_discussions.MTR.short_term='A cold front may arrive Saturday. It will move across the Bay Area next week.',f=>f.regional.regional.nws_discussions.MTR.short_term='We are now behind the cold front. Showers continue tonight.']) {
  const f=structuredClone(feeds);modify(f);
  const ctx=I.regionalBrief(I.analyze(rows(),now),now,f);assert.ok(ctx);
  assert.match(ctx.text,/MRMS radar/);assert.doesNotMatch(ctx.text,/cold front|surface front|NWS/);assert.equal(ctx.nwsAt,null);
 }
});
test('stale, future, malformed or absent radar is not presented as live evidence',()=>{
 for(const radar of [null,{now:{utc:'2026-12-30T03:20Z',towns:feeds.radar.now.towns}},{now:{utc:'2026-12-30T05:00Z',towns:feeds.radar.now.towns}},{now:{utc:radarTime,towns:{moraga:[null,0]}}},{now:{utc:radarTime,towns:{moraga:[0,0]}}}]){
 const f={...feeds,radar};assert.equal(I.regionalBrief(I.analyze(rows(),now),now,f),null);
 }
 assert.equal(I.regionalBrief(I.analyze([{t:now-60,temp:50}],now),now,feeds),null);
});
test('scattered weak returns are not converted to a powerful front claim',()=>{
 const f=structuredClone(feeds);f.radar.now.towns={moraga:[.5,.1],lafayette:[.5,.1]};
 const r=I.regionalBrief(I.analyze(rows(),now),now,f);assert.ok(r);assert.doesNotMatch(r.text,/cold front|Diablo Valley|stronger rain/);assert.equal(r.nwsAt,null);
});
test('no regional text for a dry station and never mix future scan into historical replay',()=>{
 const dry=rows(()=>({rate:0,rain:0}));
 assert.equal(I.regionalBrief(I.analyze(dry,now),now,feeds),null);
 const earlier=now-60; assert.equal(I.regionalBrief(I.analyze(rows(),earlier),earlier,feeds),null);
 assert.ok(I.replay(rows(),now-120,now,10).log.every(x=>!/MRMS radar|NWS Bay/.test(x.text)));
});
test('heavy rain is prioritized even when rate is steady',()=>{
 const r=I.step(rows(),now,null);
 assert.match(r.signature,/rain:steady/);
 assert.match(r.text,/heavy rain in the past hour/i);
});
test('no old falling-pressure claim beside flat pressure evidence',()=>{
 const early=now-10, falling=rows((h,age)=>({press:29.52+h*.03}));const a=I.step(falling,early,null);
 assert.match(a.text,/barometer has been falling|Pressure has fallen/);
 const b=I.step(rows(),now,a);
 assert.equal(b.rewritten,true);
 assert.doesNotMatch(b.text,/pressure has fallen|barometer has been falling|pressure is falling/i);
 assert.equal(b.evidence.find(x=>x.label==='Pressure, 3 h').value,'0.00 inHg');
});
test('station overview chooses current regional discussion and clearly shows source times',()=>{
 const source=fs.readFileSync(new URL('../js/station.js',import.meta.url),'utf8');
 const state={brief:{last:{through:now-5,checked:now,written:now-10,figures:now,change:null,text:'STATION ONLY',evidence:[]},log:[]},regionalBrief:{text:'Radar with current station data.',radarAt:now-5,nwsAt:now-237,stationAt:now-5}};
 const ctx=vm.createContext({S:state,STALE:45,nowMin:()=>now,ago:n=>String(n),esc:s=>String(s),hic:()=>'',C:{time:()=>''}});
 vm.runInContext(source.slice(source.indexOf('  function brief()'),source.indexOf('  function dial(c)')),ctx);
 const rendered=ctx.brief();
 assert.match(rendered,/Radar with current station data/);assert.match(rendered,/MRMS radar/);assert.match(rendered,/NWS Bay Area discussion/);assert.doesNotMatch(rendered,/STATION ONLY/);
 state.regionalBrief.radarAt=now-30;assert.match(ctx.brief(),/STATION ONLY/);assert.doesNotMatch(ctx.brief(),/Radar with current station data/);
});
