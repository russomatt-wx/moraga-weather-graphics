// Tests for js/rain-models.js: node scripts/rain_models_test.js
const assert = require('assert'), fs = require('fs'), path = require('path');
require('../js/rain-models.js');
const R = globalThis.DWLRain, eq = (n, a, b) => { assert.deepStrictEqual(a, b, n); console.log('ok   ' + n); };
eq('running total stops at a gap', R.running([1, 2, null, 4]), [1, 3, null, null]);
const days = Array.from({ length: 14 }, (_, i) => new Date(Date.UTC(2026, 11, 27 + i)).toISOString().slice(0, 10)), all = v => Array(14).fill(v);
const M = R.model({ dates: days, ensemble_rain_probability_pct: { [days[0]]: 38.4 }, model_daily_inches: { ICON: [...Array(7).fill(9), ...Array(7).fill(null)], GFS: all(.1), 'GEFS mean': all(.2), 'EPS mean': all(.4), ECMWF: all(.3), NAM: all(null) } }, {});
eq('order is fixed; a model with no data is left out', M.rows.map(r => r.name), ['EPS mean', 'GEFS mean', 'ECMWF', 'GFS', 'ICON']);
eq('short run length', [M.rows[4].days, M.rows[4].short, M.rows[4].total], [7, true, 63]);
eq('a short run counts until it ends', [M.rows[4].cum[6], M.rows[4].cum[7]], [63, null]);
eq('ensemble mean', [M.week.toFixed(2), M.fortnight.toFixed(2)], ['2.10', '4.20']);
eq('chance', [M.pop[0], M.pop[1]], [38, null]);
eq('no ensemble mean without both', R.model({ dates: days, model_daily_inches: { 'EPS mean': all(1) } }, {}).week, null);
eq('axis steps', [0, .04, .3, .8, 1.7, 3.3, 8.4, 24].map(x => R.scale(x)).map(s => [s.step, +s.top.toFixed(2)]), [[.1, .2], [.1, .2], [.1, .3], [.2, .8], [.5, 2], [1, 4], [3, 9], [10, 30]]);
const real = JSON.parse(fs.readFileSync(path.join(__dirname, '../moraga_rainfall_10day.json'))), X = R.model(real, {});
eq('published file: totals match the data', X.rows.map(r => r.total.toFixed(2)), X.rows.map(r => real.model_daily_inches[r.name].slice(0, 14).filter(v => v !== null).reduce((a, b) => a + b, 0).toFixed(2)));
eq('chance color: dark blue, light blue, light green, dark green; missing has none', [0, 33, 67, 100, null].map(R.chanceColor), ['rgb(30,58,112)', 'rgb(116,190,240)', 'rgb(134,222,160)', 'rgb(26,128,74)', 'none']);
