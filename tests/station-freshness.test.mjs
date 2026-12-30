import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import I from '../js/station-intel.js';

// Ten-minute observations were available through 6:00 AM Pacific when the
// UI checked again at 6:10 and 6:20. Later checks must not advance the endpoint.
const through = Date.parse('2026-12-30T14:00:00Z') / 60000;
const complete = Array.from({length: 157}, (_, i) => {
  const age = (156-i)/6;
  return { t: through-(156-i)*10, temp:56-age/3, dew:51.5, rh:87, wind:4, gust:9,
    dir:170, press:29.57+age*.009, rate:0,rain:0,solar:0 };
});

test('late-but-fresh archive retains its valid observed trend through the last measurement', () => {
  const actual = I.analyze(complete, through);
  assert.ok(actual.trends.temp[3] !== null);
  assert.ok(actual.trends.press[24] !== null);
  let prior = I.step(complete, through, null);
  for (const delay of [10,20,30,45]) {
    const check = through+delay;
    const analysis = I.analyze(complete,check);
    assert.equal(analysis.through, through);
    assert.equal(analysis.phase, actual.phase);
    assert.deepEqual(analysis.trends, actual.trends);
    assert.deepEqual(analysis.evidence, actual.evidence);
    const next = I.step(complete,check,prior);
    assert.equal(next.status,'ok');
    assert.equal(next.checked,check);
    assert.equal(next.through,through);
    assert.equal(next.written,prior.written);
    assert.equal(next.figures,prior.figures);
    assert.deepEqual(next.evidence,prior.evidence);
    assert.doesNotMatch(next.text,/not enough recent measurements/);
    prior = next;
  }
  const expired=I.step(complete,through+46,prior);
  assert.equal(expired.status,'stale');
  assert.match(expired.text,/last usable observation.*6:00 AM/);
  assert.deepEqual(expired.evidence,[]);
});

test('sparse data remains insufficient; independent facts survive without fabricated endpoints', () => {
  const sparse = [{t:through-20,temp:54}, {t:through,temp:56}];
  const a = I.analyze(sparse,through+20);
  assert.equal(a.through,through);
  assert.equal(a.trends.temp[3],null);
  assert.match(I.step(sparse,through+20,null).text,/not enough recent measurements/);
  const windOnly = [{t:through-30,temp:55,wind:3}, {t:through-15,temp:55,wind:4},{t:through,temp:56,wind:5}];
  const b=I.step(windOnly,through+20,null);
  assert.equal(b.evidence.find(e=>e.label==='Mean wind, 1 h').value,'4.0 mph');
  assert.equal(b.evidence.find(e=>e.label==='Pressure, 3 h'),undefined);
});

test('historical replay does not read observations later than its check; delayed frames use observed phase', () => {
  const future = [{...complete.at(-1),t:through+10,temp:100,press:30.9},
                  {...complete.at(-1),t:through+20,temp:100,press:30.9}];
  assert.deepEqual(I.analyze([...complete,...future],through),I.analyze(complete,through));
  const before=I.replay(complete,through-60,through,10);
  assert.deepEqual(I.replay([...complete,...future],through-60,through,10),before);
  const observedPhase=I.phaseAt(through);
  const late=I.analyze(complete,through+30);
  assert.equal(late.phase,observedPhase);
});

test('anchoring station evidence does not extend current regional rain confirmation', () => {
  const rain=complete.map(r=>({...r,rate:.3,rain:.05}));
  const late=through+41;
  const a=I.analyze(rain,late);
  assert.ok(a.findings.some(f=>f.key==='rain')); // observed rain remains historical station evidence
  assert.equal(a.observed.regionalWet,false);
  assert.equal(a.observed.latestRainRate,null);
  const feeds={radar:{now:{utc:new Date(late*60000).toISOString(),towns:{moraga:[1,.3]}}}};
  assert.equal(I.regionalBrief(a,late,feeds),null);
});

test('Station discussion labels measurement through-time separately from writing and figure time', () => {
  const source=fs.readFileSync(new URL('../js/station.js',import.meta.url),'utf8');
  const b={through,checked:through+20,written:through+20,figures:through+20,change:null,
    text:'Valid trends',evidence:[{label:'Temp, 3 h',value:'+1.0°F'}]};
  const ctx=vm.createContext({S:{brief:{last:b,log:[]},regionalBrief:null},STALE:45,
    nowMin:()=>through+27,ago:n=>new Date(n*60000).toISOString(),esc:s=>String(s),hic:()=>'',C:{time:()=>''}});
  vm.runInContext(source.slice(source.indexOf('  function brief()'),source.indexOf('  function dial(c)')),ctx);
  const html=ctx.brief();
  assert.match(html,/Station through 2026-12-30T14:00:00.000Z · Written 2026-12-30T14:20:00.000Z/);
  assert.match(html,/Change over three hours, to 2026-12-30T14:00:00.000Z/);
});


test('a stale historical discussion is not presented as current when a live observation is fresh', () => {
  const source=fs.readFileSync(new URL('../js/station.js',import.meta.url),'utf8');
  const b={status:'ok',through,checked:through,written:through,figures:through,change:'Rain',
    text:'Historical heavy rain',evidence:[{label:'Temp, 3 h',value:'+1.0°F'}]};
  const ctx=vm.createContext({S:{brief:{last:b,log:[]},analysisLate:true,analysisThrough:through},
    STALE:45,nowMin:()=>through+220,current:()=>({stale:false}),ok:Number.isFinite,
    ago:n=>new Date(n*60000).toISOString(),esc:s=>String(s),hic:()=>'',C:{time:()=>''}});
  vm.runInContext(source.slice(source.indexOf('  function brief()'),source.indexOf('  function dial(c)')),ctx);
  const html=ctx.brief();
  assert.match(html,/History delayed/);
  assert.match(html,/Live station readings are current, but recent measurement history is incomplete/);
  assert.match(html,/<summary>Last valid discussion/);
  assert.doesNotMatch(html,/Current Conditions|Change over three hours/);
  assert.ok(html.indexOf('Historical heavy rain')>html.indexOf('<summary>Last valid discussion'));
  ctx.S.brief.last={...b,through:through+220};
  assert.doesNotMatch(ctx.brief(),/Historical heavy rain/);
});
