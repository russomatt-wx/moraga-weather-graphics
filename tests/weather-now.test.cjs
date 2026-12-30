const test=require('node:test'),assert=require('node:assert/strict');
const I=require('../js/dwl-weather-now.js');
const now=Date.parse('2026-12-30T04:56:00Z'),loc={id:'moraga',key:'Moraga',place:'Moraga',lat:37.8201932,lon:-122.1193876,nws_office:'MTR'};
const mk=(patch={})=>({generated_utc:'2026-12-30T04:52Z',latitude:loc.lat,longitude:loc.lon,hourly:{time:['2026-12-29T20:00','2026-12-29T21:00','2026-12-29T22:00','2026-12-29T23:00'],temperature_2m:[52,53,54,54],precipitation:[.489,0,0,0],precipitation_probability:[100,98,93,74],cloud_cover:[100,100,100,98],...patch}});
const regional={generated_at:'2026-12-30T04:45Z',regional:{nws_discussions:{MTR:{issued:'2026-12-29T23:58Z',short_term:'Scattered showers are ongoing out ahead of a powerful cold front that will push through our area beginning in the North Bay later this afternoon and then push south across our area this evening.'}}}};
const radar={now:{utc:'2026-12-30T04:50Z',towns:{moraga:[1,.13]}}};
const wet={observed_utc:'2026-12-30T04:52Z',temperature_f:49.8,station_selection:'public',sky:{text:'Heavy rain'},wind_mph:0,gust_mph:0};
test('front and radar contextualize local rain in plain language; forecast and evidence times explicit',()=>{
 const b=I.build(loc,{radar,regional,short:mk(),observation:wet},now);assert.ok(b);
 assert.match(b.text,/Radar shows rain around Moraga, with heavy rain reported locally/);assert.match(b.text,/strong cold front/);assert.match(b.text,/Rain remains likely/);
 assert.doesNotMatch(b.text,/MRMS|850 mb|in\/hr|frontal passage|NWS|jet/);assert.ok(b.text.split(/\s+/).length<=60);
 assert.equal(b.sources.radar,Date.parse(radar.now.utc));assert.equal(b.sources.discussion,Date.parse(regional.regional.nws_discussions.MTR.issued));
 assert.equal(b.sources.forecast,Date.parse(mk().generated_utc));assert.equal(b.sources.observations,Date.parse(wet.observed_utc));assert.equal(b.at,Date.parse(mk().generated_utc));
});
test('front only with local radar, matching office, and current supported discussion',()=>{
 for (const reg of [null,{...regional,generated_at:'2026-12-30T00:00Z'},{...regional,regional:{nws_discussions:{STO:regional.regional.nws_discussions.MTR}}},{...regional,regional:{nws_discussions:{MTR:{issued:'2026-12-29T23:58Z',short_term:'A powerful cold front will push into our area next week.'}}}}]){
  const b=I.build(loc,{radar,regional:reg,short:mk()},now);assert.match(b.text,/Radar/);assert.doesNotMatch(b.text,/cold front/);assert.equal(b.sources.discussion,undefined);
 }
 assert.doesNotMatch(I.build(loc,{observation:wet,regional,short:mk()},now).text,/cold front/);
});
test('all stale/unknown data is hidden; estimates are never called observations',()=>{
 assert.equal(I.build(loc,{radar:{now:{utc:'2026-12-30T03:50Z',towns:{moraga:[1,.4]}}},short:{...mk(),generated_utc:'2026-12-30T00:00Z'},observation:{...wet,station_selection:'estimate'}},now),null);
 assert.equal(I.build(loc,{radar:{now:{utc:'2026-12-30T06:50Z',towns:{moraga:[1,.4]}}},observation:{...wet,observed_utc:'2026-12-30T00:00Z'}},now),null);
 assert.equal(I.build(loc,{short:{...mk(),latitude:38},radar:{now:{utc:'2026-12-30T04:50Z',towns:{moraga:[null,.3]}}}},now),null);
});
test('dry radar cannot override ground fog or drizzle; forecast does not imply rain now',()=>{
 const dry={now:{utc:'2026-12-30T04:50Z',towns:{moraga:[0,0]}}};
 const sunny=I.build(loc,{radar:dry,observation:{...wet,sky:{text:'Mostly sunny'}},short:mk({precipitation:[0,0,0,0],precipitation_probability:[0,0,0,0],cloud_cover:[3,3,5,5]})},now);
 assert.match(sunny.text,/clear skies/);assert.match(sunny.text,/mainly dry/);assert.doesNotMatch(sunny.text,/rain is falling/i);
 const fog=I.build(loc,{radar:dry,observation:{...wet,sky:{text:'Fog'}}},now);assert.match(fog.text,/Fog or mist/);assert.doesNotMatch(fog.text,/radar shows.*dry/i);
 const drizzle=I.build(loc,{radar:dry,observation:{...wet,sky:{text:'Drizzle'}}},now);assert.match(drizzle.text,/Drizzle is being reported/);
 const future=I.build(loc,{short:mk()},now);assert.match(future.text,/Rain is likely during the next few hours/);assert.doesNotMatch(future.text,/rain is falling/i);
});
test('uses full future hours, not the currently elapsed hour; missing and mismatched short forecast excluded',()=>{
 const b=I.build(loc,{radar,short:mk({precipitation:[.489,0,0,0],precipitation_probability:[100,10,0,0]})},now);assert.match(b.text,/Rain may ease/);
 const c=I.build(loc,{radar,short:mk({precipitation:[.4,0,0,0],precipitation_probability:[100,null,null,null]})},now);assert.doesNotMatch(c.text,/dry|ease|likely|shower/);assert.equal(c.sources.forecast,undefined);
 assert.equal(I.outlook(mk({time:['2026-12-29T20:00','2026-12-29T22:00','2026-12-29T23:00']}),loc,now),null);
});
test('location mapping cannot reuse another town radar or wrong short range',()=>{
 const other={...loc,id:'sacramento',key:'Sacramento',place:'Sacramento',lat:38.5,lon:-121.4,nws_office:'STO'};
 assert.equal(I.build(other,{radar,short:mk(),regional},now),null);
});

test('active local High Wind Warning leads even when a station reports calm wind; rain forecast stays useful',()=>{
 const p={event:'High Wind Warning',sent:'2026-12-30T02:35Z',onset:'2026-12-30T02:35Z',ends:'2026-12-30T09:00Z',status:'Actual'};
 const alerts={checked:now,items:[{properties:p}]};
 const b=I.build(loc,{radar,regional,short:mk(),observation:wet,alerts},now);
 assert.match(b.text,/^Strong, potentially damaging gusts remain possible until 1 AM under the High Wind Warning, even though winds are light locally right now\./);
 assert.match(b.text,/Radar shows rain/);assert.match(b.text,/Rain remains likely/);
 assert.ok(b.text.split(/\s+/).length<=66,b.text);
 assert.equal(b.sources.alerts,Date.parse(p.sent));
});
test('expired, future, nearby and stale checked wind alerts are never presented as local active warnings',()=>{
 const p={event:'High Wind Warning',sent:'2026-12-30T02:35Z',onset:'2026-12-30T02:35Z',ends:'2026-12-30T09:00Z',status:'Actual'};
 for(const alerts of [
   {checked:now-25*60000,items:[{properties:p}]},
   {checked:now,items:[{_nearby:true,properties:p}]},
   {checked:now,items:[{_upcoming:true,properties:p}]},
   {checked:now,items:[{properties:{...p,onset:'2026-12-30T06:00Z'}}]},
   {checked:now,items:[{properties:{...p,ends:'2026-12-30T04:30Z'}}]},
   {checked:now,items:[{properties:{...p,messageType:'Cancel'}}]},
 ]){
  const b=I.build(loc,{radar,short:mk(),alerts},now);assert.doesNotMatch(b.text,/High Wind Warning/);assert.equal(b.sources.alerts,undefined);
 }
});
