import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
// wu.js imports JSON the way the Worker bundler does, so the one pure function is read on its own.
const src = fs.readFileSync(new URL('../live-observations/wu.js', import.meta.url), 'utf8');
const at = src.indexOf('export function fogAfterRain('), fn = src.slice(at + 7, src.indexOf('\n}\n', at) + 2);
const fogAfterRain = vm.runInNewContext('(' + fn + ')', { Intl, Date });
const real = JSON.parse(fs.readFileSync(new URL('./fixtures/moraga-fog-2026-12-31.json', import.meta.url))) // KCAMORAG71
  .map(([m, temp, dew, rh, wind, rain]) => ({ t: m * 60000, temp, dew, rh, wind, rain }));
const end = real[real.length - 1].t, change = (f) => real.map((o) => ({ ...o, ...f(o) }));
test('New Year\'s Eve 2026: fog in Moraga while every airport reported 10 miles', () => assert.equal(fogAfterRain(real, end), true));
test('the same evening before the air had been saturated for an hour', () => {
  const t = Date.parse('2027-01-01T02:30:00Z'); assert.equal(fogAfterRain(real, t), false);
});
test('dew: saturated and calm, but no recent rain', () => assert.equal(fogAfterRain(change(() => ({ rain: 0 })), end), false));
test('cold clear night', () => assert.equal(fogAfterRain(change((o) => ({ temp: o.temp - 8, dew: o.dew - 8 })), end), false));
test('a breeze', () => assert.equal(fogAfterRain(change(() => ({ wind: 8 })), end), false));
test('still raining', () => assert.equal(fogAfterRain(change((o) => ({ rain: o.rain + (o.t > end - 1800000 ? .05 : 0) })), end), false));
test('old readings or missing humidity', () => {
  assert.equal(fogAfterRain(real, end + 3600000), false);
  assert.equal(fogAfterRain(change(() => ({ rh: null })), end), false);
  assert.equal(fogAfterRain([], end), false);
});
