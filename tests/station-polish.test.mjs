import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import Intel from '../js/station-intel.js';

const now=Date.parse('2026-12-30T03:00:00Z')/60000;
const rows=(changes=()=>({}))=>Array.from({length:157},(_,i)=>{
  const age=156-i,h=age/6;
  return {t:now-age*10,temp:50,dew:49.5,rh:99,wind:3,gust:5,dir:140,
    press:29.53+h*.03,rate:age<6?.51:age<36?.13:0,rain:age<6?.085:age<36?.022:0,
    solar:0,...changes(h,age)};
});

test('wet and falling pressure are connected without claiming frontal passage',()=>{
  const r=Intel.step(rows(),now,null);
  assert.equal(r.status,'ok');
  assert.equal(r.signature,'pressure:fall-fast|rain:heavier');
  assert.match(r.text,/Rain has picked up this evening/);
  assert.match(r.text,/0\.5 in\/hr in the past hour/);
  assert.match(r.text,/barometer has been falling at the same time/);
  assert.match(r.text,/cannot establish when the rain will let up/);
  assert.match(r.text,/nearly saturated/);
  assert.doesNotMatch(r.text,/over the past day|front has passed|undefined/);
  assert.equal(r.evidence.find(e=>e.label==='Temp, 3 h').value,'0.0°F');
});
test('easing rain and rising barometer are not a forecast of an end to rain',()=>{
  const r=Intel.step(rows(h=>({rate:h<1?.05:h<6?.35:0,rain:h<1?.008:h<6?.058:0,press:29.8-h*.03})),now,null);
  assert.equal(r.signature,'pressure:rise-fast|rain:easing');
  assert.match(r.text,/still registered rain in the past hour/);
  assert.match(r.text,/neither trend by itself confirms an end/);
});
test('sparse or stale observations never masquerade as steady weather',()=>{
  assert.match(Intel.step([{t:now-1,temp:50}],now,null).text,/not enough recent measurements/);
  assert.equal(Intel.step([{t:now-60,temp:50}],now,null).status,'stale');
  assert.match(Intel.step([{t:now-60,temp:50}],now,null).text,/Analysis resumes/);
});
test('stable series and replay are deterministic',()=>{
  const a=Intel.replay(rows(),now-120,now,10),b=Intel.replay(rows(),now-120,now,10);
  assert.deepEqual(a,b);
  assert.ok(a.log.length>0);
  assert.ok(a.last.evidence.length>0);
  assert.equal(a.last.status,'ok');
});
test('compass triangle points toward source bearing on N/E/S/W and ESE',()=>{
  const s=fs.readFileSync(new URL('../js/station.js',import.meta.url),'utf8');
  const start=s.indexOf('  function dial(c)'),end=s.indexOf('  // Rain by the hour',start);
  const context=vm.createContext({ok:Number.isFinite,C:{compass:d=>({0:'N',90:'E',106:'ESE',180:'S',270:'W'}[d])},COL:{wind:'#86d8ee',feels:'#eee'}});
  vm.runInContext(s.slice(start,end),context);
  for(const deg of [0,90,106,180,270]){
    const svg=context.dial({dir:deg,wind:4});
    assert.match(svg,new RegExp('rotate\\('+deg+' 65 65\\)'));
    assert.match(svg,/d="M65 18 77 67 Q65 63 53 67Z"/);
    assert.match(svg,/fill="url\(#station-needle-gradient\)"/);
    assert.match(svg,/id="station-needle-gradient"/);
    assert.match(svg,/aria-label="Wind from /);
    assert.doesNotMatch(svg,/M65 103|M65 21V88|r="4\.2"/);
  }
  assert.doesNotMatch(context.dial({dir:106,wind:0}),/rotate\(/);
  assert.doesNotMatch(context.dial({dir:null,wind:4}),/rotate\(/);
});
