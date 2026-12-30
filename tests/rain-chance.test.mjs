import test from 'node:test';
import assert from 'node:assert/strict';
import '../js/rain-models.js';

const {chanceColor, model} = globalThis.DWLRain;
const components = color => color.match(/\d+/g).map(Number);
const luminance = rgb => rgb.map(v => {
  const x = v/255;
  return x<=.04045 ? x/12.92 : ((x+.055)/1.055)**2.4;
}).reduce((sum,v,i) => sum+v*[.2126,.7152,.0722][i],0);

test('rain chance strip uses a slate to blue to cyan sequential ramp', () => {
  assert.equal(chanceColor(0),'rgb(57,77,99)');
  assert.equal(chanceColor(25),'rgb(50,103,144)');
  assert.equal(chanceColor(50),'rgb(38,142,192)');
  assert.equal(chanceColor(75),'rgb(35,185,222)');
  assert.equal(chanceColor(100),'rgb(104,230,255)');
  for(let p=1;p<=100;p++){
    const rgb=components(chanceColor(p));
    assert.ok(rgb[2]>=rgb[1] && rgb[1]>=rgb[0], 'No green or warm hue at '+p+'%');
    assert.ok(luminance(rgb)>luminance(components(chanceColor(p-1))), 'Luminance increases at '+p+'%');
  }
});
test('missing probability stays hollow and distinct from 0; exact selected percentages and amounts remain unchanged',()=>{
  assert.equal(chanceColor(null),'none');
  const d=['2026-12-30','2026-12-31','2027-01-01','2027-01-02'];
  const m=model({dates:d,ensemble_rain_probability_pct:{[d[0]]:0,[d[2]]:37,[d[3]]:100},model_daily_inches:{'EPS mean':[0,.05,.3,.75],'GEFS mean':[0,.03,.4,.85]}},{});
  assert.deepEqual(m.pop,[0,null,37,100]);
  assert.deepEqual(m.rows[0].day,[0,.05,.3,.75]);
  assert.deepEqual(m.dates,d);
  assert.equal(chanceColor(-5),chanceColor(0));
  assert.equal(chanceColor(105),chanceColor(100));
});
