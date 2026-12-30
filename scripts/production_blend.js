#!/usr/bin/env node
// The published 10-day highs and lows, worked out by the site's own code (the functions are read out of index.html, so this
// cannot drift from production) for saved inputs. Used to rebuild and save the "original" forecast for all ten rows.
//   node scripts/production_blend.js JOB.json     JOB: {root: folder with the feeds and verification files, now: ISO time,
//        issue: YYYY-MM-DD, nws: {id: {date: {high, low}}} or null}
// Prints {id: {high: [10], low: [10], raw_high: [10], raw_low: [10]}}: before rounding; raw = before the NWS blend; null = no forecast.
const fs = require('fs'), path = require('path');

function grab(src, name) {                       // the text of `function name(...){...}` (or `const name=...=>{...}`)
  let a = src.indexOf('function ' + name + '('); const arrow = a < 0;
  if (arrow) a = src.indexOf('const ' + name + '=(');
  if (a < 0) throw new Error(name + ' is no longer in index.html');
  let i = src.indexOf(arrow ? '=>{' : '){', a) + (arrow ? 2 : 1), depth = 0, q = null;
  for (; i < src.length; i++) {
    const c = src[i];
    if (q) { if (c === '\\') i++; else if (c === q) q = null; continue; }
    if (c === '/' && src[i + 1] === '/') { i = src.indexOf('\n', i); continue; }
    if (c === '/' && src[i + 1] === '*') { i = src.indexOf('*/', i) + 1; continue; }
    if (c === '"' || c === "'" || c === '`') q = c;
    else if (c === '{') depth++;
    else if (c === '}' && !--depth) break;
  }
  return src.slice(a, i + 1);
}

function production(html) {
  const names = ['forecastSkill', 'skillWeights', 'localBias', 'correctedEntries', 'hybridWeights', 'townBlend', 'applyNwsBlend'];
  const w = html.match(/const NWS_W=(\{[^}]*\})/);
  if (!w) throw new Error('NWS_W is no longer in index.html');
  return new Function('NOW', `
    const RealDate=Date;class Clock extends RealDate{constructor(...a){a.length?super(...a):super(NOW)}static now(){return NOW}}
    {const Date=Clock;
    const HOUR_PT_FMT=new Intl.DateTimeFormat('en-US',{timeZone:'America/Los_Angeles',hour:'numeric',hourCycle:'h23'});
    const DATE_KEY_FMT=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Los_Angeles',year:'numeric',month:'2-digit',day:'2-digit'}),dateKey=d=>DATE_KEY_FMT.format(d);
    let dailyModelSkill={},dailyCalibration={},nwsWeights=null;const NWS_W=${w[1]},nwsDays={},DWL_LOC=new Proxy({},{get:(_,k)=>({id:k})});
    ${names.map((n) => grab(html, n)).join('\n')}
    return {forecastSkill,skillWeights,localBias,correctedEntries,hybridWeights,townBlend,applyNwsBlend,nwsDays,
      daily(j){dailyModelSkill=j?.model_scores||{};dailyCalibration=j?.calibration||{}},weights(t){nwsWeights=t}};}`);
}

function run(job, html) {
  const P = production(html)(Date.parse(job.now)), read = (f) => { try { return JSON.parse(fs.readFileSync(path.join(job.root, f), 'utf8')); } catch (_) { return null; } };
  const ids = JSON.parse(fs.readFileSync(path.join(__dirname, '../locations.json'), 'utf8')).locations.map((l) => l.id);
  const days = Array.from({ length: 10 }, (_, k) => { const d = new Date(job.issue + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + k); return d.toISOString().slice(0, 10); });
  P.daily(read('model_daily_verification_latest.json')); P.weights((read('verification/forecast_vs_nws.json') || {}).towns || {});
  let csv = ''; try { csv = fs.readFileSync(path.join(job.root, 'hourly_matches.csv'), 'utf8'); } catch (_) {}
  const rows = P.forecastSkill(csv, Date.parse(job.now)), out = {};
  for (const id of ids) {
    const feed = read(id + '_forecast_10day.json');
    const age = feed ? Date.parse(job.now) - Date.parse(feed.generated_utc) : NaN;
    if (!(age >= 0 && age < 24 * 3600e3)) continue;
    const skill = id === 'moraga' ? null : ['_noaa', '_public'].map((s) => read('verification/' + id + '_model_daily_verification' + s + '.json')).find((j) => j && Object.keys(j.model_scores || {}).length);
    const d = { time: days };
    for (const [phase, field, key] of [['high', 'high_f', 'temperature_2m_max'], ['low', 'low_f', 'temperature_2m_min']]) {
      d[key] = days.map((day, i) => {
        const entries = Object.entries(feed.temperature_models || {}).map(([n, m]) => [n, (m.dates || []).indexOf(day) >= 0 ? m[field]?.[m.dates.indexOf(day)] : null]).filter(([, v]) => Number.isFinite(v));
        if (!entries.length) return null;
        if (skill) return P.townBlend(entries, i, phase, skill);
        const names = entries.map(([n]) => n), w = P.hybridWeights(P.skillWeights(rows, i, phase, names), entries, i);
        const good = P.correctedEntries(entries, id === 'moraga' ? P.localBias(rows, i, phase, names) : { corrections: {} }), tot = good.reduce((s, [n]) => s + (w[n] || 0), 0);
        return tot ? good.reduce((s, [n, v]) => s + v * (w[n] || 0), 0) / tot : null;
      });
    }
    const raw = [d.temperature_2m_max.slice(), d.temperature_2m_min.slice()];
    if (job.nws && job.nws[id]) P.nwsDays[id] = { days: job.nws[id] };
    P.applyNwsBlend(d, id);
    out[id] = { high: d.temperature_2m_max, low: d.temperature_2m_min, raw_high: raw[0], raw_low: raw[1] };
  }
  return out;
}

module.exports = { run, grab };
if (require.main === module) {
  const jobs = JSON.parse(fs.readFileSync(process.argv[2], 'utf8')), html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
  process.stdout.write(JSON.stringify(Array.isArray(jobs) ? jobs.map((j) => run(j, html)) : run(jobs, html)));
}
