// node scripts/rain_today_display_test.js
const assert = require('assert');
const R = require('../js/rain-today.js');
let n = 0;
const eq = (name, a, b) => { assert.deepStrictEqual(a, b, name); n++; console.log('ok   ' + name); };

eq('null rain is missing, not zero', R.rainInches({ daily_precipitation_in: null }), null);
eq('undefined rain is missing', R.rainInches({}), null);
eq('empty rain is missing', R.rainInches({ daily_precipitation_in: '' }), null);
eq('dry day is zero', R.rainInches({ daily_precipitation_in: 0 }), 0);
eq('station total', R.rainInches({ daily_precipitation_in: 0.18 }), 0.18);
eq('falls back to precip_today_in', R.rainInches({ precip_today_in: 0.07 }), 0.07);
eq('prefers daily_precipitation_in over precip_today_in', R.rainInches({ daily_precipitation_in: 0.18, precip_today_in: 0.07 }), 0.18);
eq('zero daily total is kept even if precip_today_in is set', R.rainInches({ daily_precipitation_in: 0, precip_today_in: 0.2 }), 0);

eq('MRMS rain is estimated', R.rainEstimated({ rain_station: 'NOAA MRMS', daily_precipitation_in: 0.18 }), true);
eq('flagged estimate', R.rainEstimated({ daily_precipitation_estimated: true }), true);
eq('station rain is not estimated', R.rainEstimated({ daily_precipitation_source: 'weather_underground', rain_station: 'KCAMORAG71' }), false);

eq('missing shows a dash', R.formatRainToday(null, false), '—');
eq('dry day shows 0.00', R.formatRainToday(0, false), '0.00″');
eq('measured total', R.formatRainToday(0.18, false), '0.18″');
eq('estimated total is labeled', R.formatRainToday(0.18, true), '≈0.18″');
eq('estimated dry day is labeled', R.formatRainToday(0, true), '≈0.00″');

eq('Danville-style payload with rain but no high/low still labels the total',
  R.rainTodayLabel({ daily_precipitation_in: 0.18, rain_station: 'NOAA MRMS', daily_high_f: null, daily_low_f: null }),
  '≈0.18″');
eq('no source stays a dash', R.rainTodayLabel({ daily_precipitation_in: null, precip_today_in: null }), '—');

console.log(n + ' passed');
