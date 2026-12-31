import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const moduleSource=await readFile(new URL('../js/quake-data.js',import.meta.url),'utf8');
const D=await import('data:text/javascript;base64,'+Buffer.from(moduleSource).toString('base64'));
const now=Date.UTC(2026,11,29,12), hour=3600000;
const event=(id, props={}, coordinates=[-121.949,37.795,8.2])=>({
  type:'Feature',id,geometry:{type:'Point',coordinates},
  properties:{type:'earthquake',time:now-hour,updated:now-hour/2,mag:2.9,place:'San Ramon, CA',status:'reviewed',...props}
});
const fc=(features,generated=now)=>({type:'FeatureCollection',metadata:{generated,status:200,count:features.length},features});
const fake=(payload,status=200)=>async ()=>({ok:status>=200&&status<300,status,json:async()=>payload});

test('normalize preserves zero, negative and unknown measurement values; guards malformed coordinates/urls',()=>{
  const e=D.normalizeEvent(event('nc1',{mag:0,felt:0,mmi:null,cdi:0,url:'https://evil.test/event',detail:'http://earthquake.usgs.gov/earthquakes/feed/v1.0/detail/a.geojson'},[-121,37,-0.2]));
  assert.equal(e.mag,0); assert.equal(e.felt,0); assert.equal(e.depth,-0.2); assert.equal(e.cdi,0); assert.equal(e.mmi,null);
  assert.match(e.url,/^https:\/\/earthquake\.usgs\.gov/); assert.match(e.detail,/format=geojson&eventid=nc1/);
  assert.equal(D.normalizeEvent(event('bad',{},[-121])),null);
  assert.equal(D.normalizeEvent(event('bad',{},[-121,91,8])),null);
  assert.equal(D.normalizeEvent(event('bad',{type:'quarry blast'})),null);
  assert.equal(D.normalizeEvent(event('bad',{time:null})),null);
  assert.equal(D.normalizeEvent(event('null',{mag:null})).mag,null);
});
test('GeoJSON validates structure, deduplicates updated events, sorts and keeps invalid count',()=>{
  const p=D.parseGeoJSON(fc([event('a',{mag:2}),event('a',{mag:3,updated:now}),event('b',{time:now-1}),{type:'junk'}]));
  assert.deepEqual(p.events.map(e=>[e.id,e.mag]),[['b',2.9],['a',3]]);
  assert.equal(p.invalidCount,1);
  assert.throws(()=>D.parseGeoJSON({features:[]}));
});
test('recent feed selected period and generated timestamp anchor old data',async()=>{
  const generated=now-hour*2; let called;
  const p=await D.loadRecent({period:'day',now,fetchImpl:async u=>{
    called=u;return fake(fc([event('valid',{time:generated-hour}),event('future',{time:generated+1}),event('outside',{time:generated-hour},[20,30,2]),event('older',{time:generated-25*hour})],generated))();
  }});
  assert.match(called,/all_day\.geojson$/); assert.equal(p.end,generated); assert.equal(p.start,generated-24*hour); assert.equal(p.stale,true);
  assert.deepEqual(p.events.map(e=>e.id),['valid']);
});
test('missing generated time is visibly unavailable, not replaced with current time',async()=>{
  const p=await D.loadRecent({now,fetchImpl:fake({type:'FeatureCollection',features:[event('a')]})});
  assert.equal(p.stale,true); assert.equal(p.end,null); assert.equal(p.start,null);
  assert.equal(p.label,'Source time unavailable');
});
test('week/month selection, freshness and errors',async()=>{
  const calls=[];
  for(const period of ['week','month']){
    const p=await D.loadRecent({period,now,fetchImpl:async u=>{calls.push(u);return fake(fc([]))()}});
    assert.equal(p.start,now-D.PERIODS[period]);assert.equal(p.stale,false);
  }
  assert.ok(calls[0].endsWith('all_week.geojson')); assert.ok(calls[1].endsWith('all_month.geojson'));
  await assert.rejects(()=>D.loadRecent({period:'bad',now}));
  await assert.rejects(()=>D.loadRecent({now,fetchImpl:fake(null,500)}),/HTTP 500/);
});
test('filters support null All, magnitude floor, geographic region and unknown mag',()=>{
  const es=D.parseGeoJSON(fc([event('east',{mag:3}),event('bay',{mag:1},[-123,38.5,1]),event('south',{mag:4.1},[-117,33,1]),event('unknown',{mag:null}),event('far',{mag:9},[0,0,1])])).events;
  assert.deepEqual(D.filterEvents(es,{region:'eastBay',minMagnitude:2.5}).map(e=>e.id),['east']);
  assert.deepEqual(D.filterEvents(es,{region:'california',minMagnitude:4}).map(e=>e.id),['south']);
  assert.deepEqual(D.filterEvents(es,{region:'bay',minMagnitude:null}).map(e=>e.id),['bay','east','unknown']);
});
test('history paginates deduped bounded query and records covered dates',async()=>{
  const old=Date.UTC(1910,0,1), calls=[];
  const p=await D.loadHistory({now,pageSize:2,fetchImpl:async u=>{
    const params=new URL(u).searchParams;calls.push(params);
    return fake(fc(params.get('offset')==='1'?[event('a',{mag:5,time:old}),event('b',{mag:7,time:old+hour})]:[event('c',{mag:6,time:old+2*hour})]))();
  }});
  assert.equal(p.complete,true);assert.equal(p.start,D.HISTORY_START);assert.equal(p.end,now); assert.deepEqual(p.events.map(e=>e.id),['c','b','a']);
  assert.equal(calls[0].get('minmagnitude'),'4');assert.equal(calls[0].get('minlatitude'),'31');assert.equal(calls[1].get('offset'),'3');
  assert.deepEqual(D.filterEvents(p.events,{minMagnitude:6}).map(e=>e.id),['c','b']);
});
test('history cap cannot be reported as complete, empty query is valid',async()=>{
  const p=await D.loadHistory({now,pageSize:1,maxPages:1,fetchImpl:fake(fc([event('a',{mag:6})]))});
  assert.equal(p.complete,false);
  const q=await D.loadHistory({now,fetchImpl:fake(null,204)});assert.equal(q.complete,true);assert.deepEqual(q.events,[]);
});
test('saved catalog explicitly reports query cutoff, not generated time',async()=>{
  const saved=fc([event('old',{time:Date.UTC(1990,1,1),mag:6}),event('tooNew',{mag:7})]);
  saved.metadata.url='https://earthquake.usgs.gov/fdsnws/event/1/query?format=geojson&endtime=2026-12-01';
  const p=await D.loadHistory({now,snapshotUrl:'history.json',fetchImpl:async u=>u==='history.json'?fake(saved)():fake(null,502)()});
  assert.equal(p.end,Date.UTC(2026,11,1));assert.equal(p.source,'Saved USGS catalog snapshot');assert.equal(p.stale,true);assert.ok(p.fallbackReason);
  assert.deepEqual(p.events.map(e=>e.id),['old']);
});
test('surface distance uses finite segments and supports MultiLineString/collections',()=>{
  const fault={type:'Feature',geometry:{type:'MultiLineString',coordinates:[[[0,0],[0,2]],[[2,0],[2,2]]]}};
  assert.ok(D.distanceToFaultKm({lat:1,lon:0.1},fault)<11.2);
  assert.ok(D.distanceToFaultKm({lat:3,lon:0},fault)>110);
  assert.ok(D.distanceToFaultKm({lat:1,lon:1.9},{type:'FeatureCollection',features:[fault]})<11.2);
  const caFault={type:'LineString',coordinates:[[-121.9,37.5],[-121.9,38.0]]};
  const es=D.parseGeoJSON(fc([event('near'),event('far',{},[-122.5,37.8,1])])).events;
  assert.deepEqual(D.filterEvents(es,{fault:caFault,nearKm:25}).map(e=>e.id),['near']);
});
const prefix='https://earthquake.usgs.gov/product/shakemap/code/us/123/download/';
const product=(props={})=>({source:'us',code:'code',preferredWeight:200,updateTime:now,status:'UPDATE',properties:{'minimum-latitude':'33','maximum-latitude':'36','minimum-longitude':'-120','maximum-longitude':'-116',maxmmi:'7.2','review-status':'reviewed',...props},contents:{'download/intensity_overlay.png':{url:prefix+'intensity_overlay.png'},'download/mmi_legend.png':{url:prefix+'mmi_legend.png'},'download/intensity_overlay.pngw':{url:prefix+'intensity_overlay.pngw'}}});
test('ShakeMap uses verified product imagery, official legend and geographic bounds',async()=>{
  const p=await D.loadShakeMap(D.normalizeEvent(event('nc1')),{fetchImpl:fake({properties:{products:{shakemap:[product()]}}})});
  assert.equal(p.imageUrl,prefix+'intensity_overlay.png'); assert.equal(p.legendUrl,prefix+'mmi_legend.png'); assert.equal(p.maxMMI,7.2);
  assert.deepEqual(p.bounds,[[33,-120],[36,-116]]);
});
test('older ShakeMaps, with ii_overlay.png and no legend file, are still official maps',()=>{
  const p=product();p.contents={'download/ii_overlay.png':{url:prefix+'ii_overlay.png'}};
  const got=D.parseShakeMap({properties:{products:{shakemap:[p]}}});assert.equal(got.imageUrl,prefix+'ii_overlay.png');assert.equal(got.legendUrl,null);
});
test('ShakeMap absent or malformed/untrusted products stay unavailable',()=>{
  const p=product();delete p.contents['download/mmi_legend.png'];
  const q=product();q.contents['download/intensity_overlay.png'].url='https://example.com/x';
  for (const bad of [p,q,product({'minimum-latitude':'broken'}),product({'maximum-latitude':'30'}),{...product(),status:'DELETE'}]){
    assert.equal(D.parseShakeMap({properties:{products:{shakemap:[bad]}}}),null);
  }
  assert.equal(D.parseShakeMap({properties:{products:{}}}),null);
});

test('recent feed checks every 60 seconds, suspends hidden timers, wakes immediately and skips pending/history requests',()=>{
 let shown=true,allowed=true,calls=0,nextId=0,timers=new Map(),periods=[];
 const poller=D.createRecentPoller({isVisible:()=>shown,shouldPoll:()=>allowed,refresh:()=>{calls++},schedule:(fn,ms)=>{periods.push(ms);const id=++nextId;timers.set(id,fn);return id;},cancel:id=>timers.delete(id)});
 poller.start();assert.equal(calls,0);assert.deepEqual(periods,[60000]);assert.equal(timers.size,1);
 [...timers.values()][0]();assert.equal(calls,1);
 allowed=false;[...timers.values()][0]();assert.equal(calls,1);
 shown=false;poller.visibilityChanged();assert.equal(timers.size,0);poller.wake();assert.equal(calls,1);
 allowed=true;shown=true;poller.visibilityChanged();assert.equal(calls,2);assert.equal(timers.size,1);assert.deepEqual(periods,[60000,60000]);
 poller.wake();assert.equal(calls,3);assert.equal(timers.size,1);assert.deepEqual(periods,[60000,60000,60000]);
 poller.stop();assert.equal(timers.size,0);poller.wake();assert.equal(calls,3);
});
test('unchanged minute feed preserves marker/list state, revisions and new or removed events trigger refresh',()=>{
 const a=D.parseGeoJSON(fc([event('nc1')])).events;
 const same=D.parseGeoJSON(fc([event('nc1')],now+60000)).events;
 assert.equal(D.sameRecentEvents(a,same),true);
 assert.equal(D.sameRecentEvents(a,D.parseGeoJSON(fc([event('nc1',{mag:3.1,updated:now})])).events),false);
 assert.equal(D.sameRecentEvents(a,D.parseGeoJSON(fc([event('nc1',{felt:2})])).events),false);
 assert.equal(D.sameRecentEvents(a,D.parseGeoJSON(fc([event('nc1'),event('nc2')])).events),false);
 assert.equal(D.sameRecentEvents(a,[]),false);
});

test('cartographic magnitude marker radius increases continuously inside magnitude bins and is practically capped',()=>{
  const mags=[1.4,2.8,3.1,4.8,5.1,6.8,7.1,7.9];
  const radii=mags.map(D.magnitudeMarkerRadius);
  assert(radii.every((r,i)=>i===0||r>radii[i-1]));
  for(let m=5;m<8;m++)assert(D.magnitudeMarkerRadius(m+1)/D.magnitudeMarkerRadius(m)>1.3);
  assert.equal(D.magnitudeMarkerRadius(-2)<3.1,true);assert.equal(D.magnitudeMarkerRadius(null),3);
  assert.equal(D.magnitudeMarkerRadius(20),22);
  // Statewide: M5 to M6 about 28% smaller, M7+ unchanged, still increasing; full size again when zoomed in.
  const wide=[...Array(64)].map((_,i)=>D.magnitudeMarkerRadius(2+i/10,6));assert(wide.every((r,i)=>i===0||r>wide[i-1]));
  for(const m of [5,5.5,6,6.5])assert(Math.abs(D.magnitudeMarkerRadius(m,6)/D.magnitudeMarkerRadius(m,10)-.72)<.001);
  assert.equal(D.magnitudeMarkerRadius(7.1,6),D.magnitudeMarkerRadius(7.1,10));
  assert(D.magnitudeMarkerRadius(6,8)>D.magnitudeMarkerRadius(6,7));
  assert.equal(new Set([2.9,3,4,5,6,7].map(D.magnitudeMarkerColor)).size,6);
  assert.equal(D.magnitudeMarkerColor(4),'#f7dc6f');assert.equal(D.magnitudeMarkerColor(7),D.magnitudeMarkerColor(8.2));
  for(const m of [4,5,6,7])assert.equal(D.magnitudeMarkerColor(m),D.magnitudeMarkerColor(m+.9));
  assert.equal(D.magnitudeMarkerColor(null),'#9eb0bd');
});

test('history shows the saved catalog first, then asks USGS only for what changed since',async()=>{
  const at=Date.UTC(2026,0,1),mk=(id,mag,time,x={})=>({type:'Feature',id,geometry:{type:'Point',coordinates:[-122,37.8+(time%7)/10,8]},properties:{mag,place:id,time,updated:time,type:'earthquake',status:'reviewed',...x}});
  const saved={type:'FeatureCollection',metadata:{generated:at,catalogEnd:at},features:[mk('old',5.4,at-9e9),mk('kept',6.1,at-8e9)]};
  const changes={type:'FeatureCollection',metadata:{generated:at+9e8},features:[mk('old',5.6,at-9e9,{updated:at+5}),mk('new',5.1,at+5e8)]};
  const calls=[],order=[];
  const p=await D.loadHistory({now:at+9e8,snapshotUrl:'history.json',onSnapshot:s=>order.push('saved '+s.events.length+' after '+calls.length),fetchImpl:async u=>{calls.push(String(u));const body=String(u)==='history.json'?saved:changes;return {ok:true,status:200,json:async()=>body,text:async()=>JSON.stringify(body)};}});
  assert.deepEqual(order,['saved 2 after 1']);assert.equal(calls.length,2);assert.equal(new URL(calls[1]).searchParams.get('updatedafter'),new Date(at).toISOString());
  assert.deepEqual(p.events.map(e=>[e.id,e.mag]),[['new',5.1],['kept',6.1],['old',5.6]]);assert.equal(p.complete,true);assert.equal(p.stale,false);
});
test('an earthquake USGS has re-identified is not listed twice',()=>{
  const e=(id,time)=>({id,time,lat:37,lon:-122});assert.deepEqual(D.mergeHistory([e('a',1e6),e('b',9e6)],[e('c',1e6+900)]).map(x=>x.id),['b','c']);
});

test('an official map drawn far from its quake, or for another size, is passed over',()=>{
  const map=(latitude,longitude,magnitude,preferredWeight)=>({preferredWeight,source:'atlas',properties:{latitude:String(latitude),longitude:String(longitude),magnitude:String(magnitude),'minimum-latitude':'31','maximum-latitude':'37','minimum-longitude':'-122','maximum-longitude':'-116'},contents:{'download/intensity_overlay.png':{url:'https://earthquake.usgs.gov/product/shakemap/'+preferredWeight+'/a.png'},'download/mmi_legend.png':{url:'https://earthquake.usgs.gov/product/shakemap/l.png'}}});
  const event=maps=>({geometry:{coordinates:[-120.25,35.75,null]},properties:{mag:6.5,products:{shakemap:maps}}});
  assert.equal(D.parseShakeMap(event([map(34.243,-119.097,6.5,9)])),null);                 // 1922 Parkfield, as USGS serves it
  assert.equal(D.parseShakeMap(event([map(35.75,-120.25,5.6,9)])),null);
  assert.match(D.parseShakeMap(event([map(34.243,-119.097,6.5,9),map(35.7,-120.3,6.4,3)])).imageUrl,/\/3\//);
});
