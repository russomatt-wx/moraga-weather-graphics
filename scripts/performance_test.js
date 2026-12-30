// The arithmetic behind performance.html: matched samples only, whole days, no verdict from a few days.
//   node scripts/performance_test.js
const assert = require('assert'), P = require('../js/performance.js'), fs = require('fs'), path = require('path');
let n = 0; const ok = (c, m) => { assert(c, m); n++; };
const D = { dates: ['2026-12-09', '2026-12-10', '2026-12-11'], kinds: [null, 'retrospective', 'shadow'], upgrades: [{ date: '2026-12-10' }],
  errors_tenths_f: { original: { high: [[10, 40], [20, -20], [30, 0]], low: [[0, 0], [0, 0], [0, 0]] }, adaptive: { high: [[null, null], [10, null], [10, 10]], low: [[null, null], [0, 0], [0, 0]] }, nws: { high: [[10, 10], [40, 40], [40, null]], low: [[0, 0], [0, 0], [0, 0]] } } };
ok(P.windowDays(D, 'upgrade').join() === '1,2' && P.windowDays(D, 2).join() === '1,2' && P.windowDays(D, 90).length === 3, 'periods');
const r = P.score(D, [0, 1, 2], [0, 1], ['high'], P.SERIES);
ok(r.n === 2 && r.days === 2, 'only location-days where all three have a forecast');
ok(r.original.mae === 2.5 && r.adaptive.mae === 1 && r.nws.mae === 4 && r.original.within3 === 1 && r.nws.within3 === 0, 'scores');
ok(P.betterDays(r, 'original', 'adaptive') === 2 && P.verdict(r, 'original', 'adaptive') === 'few', 'two days are never a verdict');
ok(P.score(D, [0], [0], ['high'], P.SERIES) === null, 'missing is missing, not zero');
ok(P.rolling(D, 2, [0, 1], ['high'])[0] === null && P.rolling(D, 2, [0, 1], ['high'])[1].adaptive === null && P.rolling(D, 2, [0, 1], ['high'])[2].adaptive !== null, 'the adaptive line starts only when the whole window was tested');
ok(P.lean(D, [0, 1, 2], 0, 'high', 'original') === 0, 'no persistent lean from three days');
const f = path.join(__dirname, '../verification/performance.json');
if (fs.existsSync(f)) {
  const J = JSON.parse(fs.readFileSync(f)), S = JSON.parse(fs.readFileSync(path.join(__dirname, '../verification/scorecard.json')));
  ok(J.errors_tenths_f.original.high.every(d => d.length === J.locations.length) && J.patterns.length === J.dates.length, 'file shape');
  ok(J.adaptive.status === 'experimental', 'adaptive is labeled experimental');
  let same = 0;
  for (const d of S.daily) {
    const i = J.dates.indexOf(d.date); if (i < 0) continue;
    const q = P.score(J, [i], J.locations.map((_, k) => k), ['high', 'low'], ['original', 'nws']);
    if (q.n !== 2 * d.location_days) continue;           // observations arrived since the scorecard was written
    ok(Math.abs(q.original.mae - d.dwl_all) < .011 && Math.abs(q.nws.mae - d.nws_all) < .011 && Math.abs(q.original.within3 - d.dwl_within3) < .011, 'agrees with the public scorecard on ' + d.date);
    same++;
  }
  ok(same >= 10, 'enough days compared with the public scorecard');
  console.log(same + ' days match the public scorecard');
}
console.log(n + ' checks passed');
