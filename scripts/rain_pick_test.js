// node scripts/rain_pick_test.js
const assert = require('assert');

async function load() {
  return import('../live-observations/rain.js');
}

(async () => {
  const { finiteRain, pickDailyRain, rainFields } = await load();
  let n = 0;
  const eq = (name, a, b) => { assert.deepStrictEqual(a, b, name); n++; console.log('ok   ' + name); };

  eq('null is missing', finiteRain(null), null);
  eq('undefined is missing', finiteRain(undefined), null);
  eq('empty is missing', finiteRain(''), null);
  eq('zero is dry', finiteRain(0), 0);
  eq('rounds to hundredths', finiteRain(0.176), 0.18);
  eq('rejects nonsense totals', finiteRain(40), null);

  const own = pickDailyRain([
    { inches: 0.27, source: 'weather_underground', station: 'KCAMORAG71' },
    { inches: 0.18, source: 'noaa_mrms', station: 'NOAA MRMS', estimated: true }
  ]);
  eq('own station wins over the gridded estimate', own, {
    inches: 0.27, source: 'weather_underground', station: 'KCAMORAG71', estimated: false, through: null
  });

  const mrms = pickDailyRain([
    { inches: null, source: 'weather_underground', station: 'KCADANVI207' },
    { inches: 0.18, source: 'noaa_mrms', station: 'NOAA MRMS', estimated: true, through: '2026-12-29T20:00Z' },
    { inches: 0.03, source: 'airport', station: 'KCCR' }
  ]);
  eq('MRMS fills in when the town station has no rain total', mrms, {
    inches: 0.18, source: 'noaa_mrms', station: 'NOAA MRMS', estimated: true, through: '2026-12-29T20:00Z'
  });

  const airport = pickDailyRain([
    { inches: null, source: 'public_station' },
    { inches: null, source: 'noaa_mrms', estimated: true },
    { inches: 0, source: 'airport', station: 'KLVK' }
  ]);
  eq('a dry airport report is a real zero', airport.inches, 0);
  eq('airport fallback is not marked estimated', airport.estimated, false);

  eq('no source returns null', pickDailyRain([{ inches: null }, { inches: undefined }]), null);
  eq('rainFields omits a missing pick', rainFields(null), {});
  eq('rainFields marks estimates', rainFields(mrms).daily_precipitation_estimated, true);

  console.log(n + ' passed');
})().catch((err) => { console.error(err); process.exit(1); });
