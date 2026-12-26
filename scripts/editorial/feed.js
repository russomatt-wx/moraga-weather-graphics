#!/usr/bin/env node
/* The two halves of the ChatGPT Weather Outlook exchange (docs/CHATGPT.md). Runs inside widget_feed.yml.
 *   node scripts/editorial/feed.js <cards dir> <output dir> [ChatGPT's weather-outlooks.json]
 * 1. Writes the forecast package: forecast-package.json (all locations), regions/*.json and regional.json (the same content
 *    in smaller pieces) and index.json. Rebuilt when a newer forecast exists or the package is over 100 minutes old.
 * 2. Reads ChatGPT's file, keeps the newest valid outlook of every location in last-good-outlooks.json, and reports what it
 *    found in outlook-check.json. It never writes to ChatGPT's file or branch. */
'use strict';
const fs = require('node:fs'), path = require('node:path');
const { collect, buildPackage, gridHours, compass, round, clock, readJson, fin, localStamp, HOUR } = require('./package.js');
const { factProblems, styleProblems, attireRejected, attireProblems } = require('./checks.js');
const LOCATIONS = readJson('locations.json').locations, MAX_AGE_MIN = 100, KEEP_LAST_H = 12, SHOW_H = 36;
const NOT_MADE = ['integrated vapor transport values', 'precipitable water values', 'jet stream analysis']; // only map images of these exist
const SITE = 'https://russomatt-wx.github.io/moraga-weather-graphics/';
const iso = (ms) => new Date(ms).toISOString().replace(/\.\d+Z$/, 'Z'), read = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return null; } };
const slug = (s) => s.toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '-');
// Regional files hold at most 7 towns, so each can be read in one go; three single-town regions share one.
const groupOf = (l) => { const all = LOCATIONS.filter((x) => x.region === l.region), n = Math.ceil(all.length / 7); return all.length < 3 ? 'delta-marin-sacramento' : slug(l.region) + (n > 1 ? '-' + (1 + Math.floor(all.indexOf(l) / Math.ceil(all.length / n))) : ''); };

/* Hour by hour for the next 24 hours (short-range blend and NWS wind), as columns to keep the file small. */
function hourly(src, now) {
  const h = src.short?.hourly; if (!h?.time || now - Date.parse(src.short.generated_utc) > 3 * HOUR) return null;
  const from = localStamp(now).slice(0, 13), ix = h.time.map((t, i) => i).filter((i) => h.time[i].slice(0, 13) >= from), sp = gridHours(src.grid?.windSpeed, 0.621371), gu = gridHours(src.grid?.windGust, 0.621371), di = gridHours(src.grid?.windDirection);
  const col = (k, d = 0) => ix.map((i) => round(h[k]?.[i], d)), at = (o, f = round) => ix.map((i) => f(o[h.time[i].slice(0, 13)]));
  return { time_local: ix.map((i) => h.time[i]), temp_f: col('temperature_2m'), rain_in: col('precipitation', 2), rain_chance_pct: col('precipitation_probability'), cloud_pct: col('cloud_cover'), wind_mph: at(sp), gust_mph: at(gu), wind_from: at(di, compass) };
}
/* What the ensembles and each model say: columns, one value per date in `dates`. */
function guidance(f, dates) {
  const g = dates.map((d) => f.rain_guidance?.[d] || {}), i = dates.map((d) => f.dates.indexOf(d)), col = (o, get) => Object.fromEntries(Object.entries(o || {}).map(([k, v]) => [k, dates.map((d, n) => get(v, d, n))]).filter(([, v]) => v.some(fin)));
  const T = (key) => col(f.temperature_models, (m, d) => round(m[key]?.[m.dates.indexOf(d)]));
  return { dates, rain_expected_in: g.map((x) => round(x.expected_inches, 2)), rain_wetter_end_in: g.map((x) => round(x.wet_end_inches, 2)),
    ensemble_chance_pct_at_least_in: Object.fromEntries(['0.01', '0.1', '0.25', '0.5'].map((k) => [k, g.map((x) => x.ensemble_threshold_pct?.[k] ?? null)])), ensemble_members: g.map((x) => x.ensemble_members ?? null),
    rain_by_model_in: col(f.model_daily_inches, (v, d, n) => round(v[i[n]], 2)), high_by_model_f: T('high_f'), low_by_model_f: T('low_f') };
}
/* Moraga's temperature ensembles, at each day's warmest and coldest hour. */
function ensembleTemps(now) {
  const e = readJson('moraga_ensemble_range.json'); if (!e || now - Date.parse(e.generated_utc) > 18 * HOUR) return null;
  return { place: 'Moraga', generated_at: e.generated_utc, note: '10th percentile, median and 90th percentile of the members at the warmest and coldest hour of each day',
    models: Object.fromEntries(Object.entries(e.models).map(([name, m]) => { const by = {}; m.time.forEach((t, i) => (by[t.slice(0, 10)] = by[t.slice(0, 10)] || []).push(i));
      return [name, { members: m.members, days: Object.entries(by).filter(([, x]) => x.length >= 20).map(([date, x]) => { const hot = x.reduce((a, i) => (m.median[i] > m.median[a] ? i : a), x[0]), cold = x.reduce((a, i) => (m.median[i] < m.median[a] ? i : a), x[0]), q = (i) => [m.p10[i], m.median[i], m.p90[i]].map((v) => round(v)); return { date, warmest_f: q(hot), coldest_f: q(cold) }; }) }]; })) };
}

async function pool(list, n, f) { const out = []; let i = 0; await Promise.all(Array.from({ length: n }, async () => { while (i < list.length) { const k = i++; out[k] = await f(list[k]); } })); return out; }

async function build(cardsDir, prev, grids, now = Date.now()) {
  const cache = { grids }; for (const l of LOCATIONS) cache['card:' + l.id] = Promise.resolve(read(path.join(cardsDir, l.id + '.json')));
  const locations = {}, unavailable = {}, regional = { nws_discussions: {} };
  await pool(LOCATIONS, 6, async (l) => {
    const src = await collect(l, cache, { withText: true }), p = buildPackage(l, src, now), office = l.nws_office || 'MTR';
    if (!p.ok) {
      const old = prev?.locations?.[l.key]; // keep the last entry through a short gap, never into another day
      if (old && old.now_local.slice(0, 10) === localStamp(now).slice(0, 10) && now - Date.parse(old.built_at) < KEEP_LAST_H * HOUR) locations[l.key] = { ...old, kept_from_previous_package: p.why }; else unavailable[l.key] = p.why;
      return;
    }
    const { ok, nws_discussion, upper_air, pressure_sfo_minus_sac_hpa, coast_to_inland, next_36_hours, models, not_available, ...rest } = p, absent = not_available.filter((x) => !NOT_MADE.includes(x)); if (!rest.comfort.some((d) => fin(d.uv_index_max))) absent.push('UV index');
    if (nws_discussion) regional.nws_discussions[office] = nws_discussion;
    if (upper_air.length) regional.upper_air = { place: 'Bay Area (Moraga)', generated_at: src.upper.generated_utc, z500_m: '500 mb height, meters; rising = ridge building, falling = trough approaching', t850_c: '850 mb temperature, Celsius', days: upper_air };
    if (pressure_sfo_minus_sac_hpa) regional.pressure_sfo_minus_sac_hpa = pressure_sfo_minus_sac_hpa;
    if (coast_to_inland.length) regional.coast_to_inland = coast_to_inland;
    const shown = await cache['card:' + l.id], hours = [...(shown.hours || []), ...(shown.later_hours || [])].filter((h) => h.time.slice(0, 13) >= localStamp(now).slice(0, 13));
    locations[l.key] = { name: (l.neighborhood && l.neighborhood !== rest.place ? l.neighborhood + ', ' : '') + rest.place, group: groupOf(l), nws_office: office, built_at: iso(now), ...rest, ...(absent.length ? { not_available: absent } : {}),
      hourly_24h: hourly(src, now), site_next_36_hours: { time_local: hours.map((h) => h.time), temp_f: hours.map((h) => h.temp), sky: hours.map((h) => (h.icon === 'showersSun' ? 'showers' : h.icon)), rain_chance_pct: hours.map((h) => h.pop ?? null) },
      model_guidance: guidance(src.forecast, rest.days.map((d) => d.date)), models };
  });
  const temps = ensembleTemps(now); if (temps) regional.ensemble_temperatures = temps;
  regional.not_available = NOT_MADE;
  regional.map_images = [['Pacific surface pressure and thickness', 'pacific_synoptic.png'], ['GFS precipitable water, 12 hours ahead', 'gfs_pwat_f012.png'], ['GFS precipitable water, 36 hours ahead', 'gfs_pwat_f036.png']].map(([title, f]) => ({ title, url: SITE + f }));
  // Same key order as locations.json, whatever order the downloads finished in.
  const ordered = Object.fromEntries(LOCATIONS.filter((l) => locations[l.key]).map((l) => [l.key, locations[l.key]]));
  return { schema_version: 1, generated_at: iso(now), timezone: 'America/Los_Angeles', units: { temperature: 'F', rain: 'inches', wind: 'mph', upper_air: 'meters and Celsius' }, location_count: Object.keys(ordered).length, unavailable, regional, locations: ordered };
}

/* One outlook as ChatGPT wrote it: null when it can be shown, else why not. Same rules as index.html (chatgptEntry). */
function rejected(e, fileTime, now) {
  if (!e || typeof e !== 'object') return 'not an object';
  if (typeof e.headline !== 'string' || !e.headline.trim()) return 'headline is missing';
  if (typeof e.full_narrative !== 'string' || e.full_narrative.trim().length < 200) return 'full_narrative is missing or under 200 characters';
  const t = Date.parse(e.generated_at || fileTime || ''); if (!Number.isFinite(t)) return 'generated_at is missing or not a date';
  if (t > now + 10 * 60000) return 'generated_at is in the future: write UTC time ending in Z';
  return now - t > SHOW_H * HOUR ? `generated_at is over ${SHOW_H} hours old` : null;
}
const whole = (loc, pkg) => ({ ...loc, nws_discussion: pkg.regional.nws_discussions[loc.nws_office] || null, upper_air: pkg.regional.upper_air?.days || [], pressure_sfo_minus_sac_hpa: pkg.regional.pressure_sfo_minus_sac_hpa || null, coast_to_inland: pkg.regional.coast_to_inland || [], next_36_hours: (loc.hourly_24h?.time_local || []).map((t, i) => ({ from: clock(t), ...Object.fromEntries(['temp_f', 'rain_in', 'rain_chance_pct', 'cloud_pct', 'wind_mph', 'gust_mph', 'wind_from'].map((k) => [k, loc.hourly_24h[k][i]])) })) });

function keep(text, last, pkg, now = Date.now()) {
  const kept = { ...(last?.outlooks || {}) }, check = { checked_at: iso(now), file_read: false, file_generated_at: null, forecast_package_used: null, accepted: 0, rejected: {}, missing: [], unknown_keys: [], notes: {}, attire: { accepted: 0, rejected: {} } };
  let file = null; try { file = JSON.parse(text.replace(/^\uFEFF/, '')); } catch (e) { check.error = 'weather-outlooks.json is not valid JSON: ' + e.message; }
  if (file && (!file.outlooks || typeof file.outlooks !== 'object')) { check.error = 'weather-outlooks.json has no "outlooks" object'; file = null; }
  if (file) {
    Object.assign(check, { file_read: true, file_generated_at: file.generated_at || null, forecast_package_used: file.forecast_package_generated_at || null });
    const keys = new Set(LOCATIONS.map((l) => l.key)); check.unknown_keys = Object.keys(file.outlooks).filter((k) => !keys.has(k));
    for (const { key } of LOCATIONS) {
      const e = file.outlooks[key]; if (!e) { check.missing.push(key); continue; }
      const why = rejected(e, file.generated_at, now); if (why) { check.rejected[key] = why; continue; }
      check.accepted++; const at = e.generated_at || file.generated_at;
      if (!kept[key] || Date.parse(at) >= Date.parse(kept[key].generated_at)) kept[key] = { ...e, generated_at: at };
      // Clothing advice stands on its own: if it is missing or malformed the outlook still shows, with the site's own rules for clothing.
      const wear = attireRejected(e.attire); if (wear) check.attire.rejected[key] = wear; else check.attire.accepted++;
      const loc = pkg?.locations?.[key]; if (!loc) continue;
      let notes = []; try { const p = whole(loc, pkg); notes = [...factProblems(e, p), ...styleProblems(e, p), ...(wear || !loc.comfort ? [] : attireProblems(e.attire, p))]; } catch (x) { notes = ['could not be compared with the forecast: ' + x.message]; }
      if (notes.length) check.notes[key] = notes;
    }
  }
  // Every town needs its own text: whole sentences (8+ words) or headlines used for more than one location.
  const seen = {}; if (file) for (const { key } of LOCATIONS) { const e = file.outlooks[key]; if (typeof e?.full_narrative === 'string') for (const s of new Set([e.headline, ...(e.full_narrative + '\n' + (typeof e.attire?.narrative === 'string' ? e.attire.narrative : '')).split(/(?<=[.!?])\s+|\n+/)])) if (typeof s === 'string' && (s === e.headline || s.split(/\s+/).length >= 8)) (seen[s.trim()] = seen[s.trim()] || []).push(key); }
  check.repeated_text = Object.entries(seen).filter(([, k]) => k.length > 1).map(([text, locations]) => ({ text, locations }));
  const times = Object.values(kept).map((e) => e.generated_at).sort();
  return { kept: { schema_version: 1, generated_at: times[times.length - 1] || null, outlooks: kept }, check };
}

async function main([cardsDir, out, inbox]) {
  const now = Date.now(), W = (f, d) => { fs.mkdirSync(path.dirname(path.join(out, f)), { recursive: true }); fs.writeFileSync(path.join(out, f), JSON.stringify(d) + '\n'); };
  const R = (f) => read(path.join(out, f)); let pkg = R('forecast-package.json'), changed = false;
  const age = pkg ? (now - Date.parse(pkg.generated_at)) / 60000 : Infinity, newest = Math.max(...['moraga', 'lafayette'].map((id) => Date.parse(readJson(id + '_forecast_10day.json')?.generated_utc) || 0));
  // A town left out or carried over (its cards lagged a new forecast) is tried again on the next run.
  const gaps = pkg && (Object.keys(pkg.unavailable).length > 0 || Object.values(pkg.locations).some((l) => l.kept_from_previous_package));
  if (process.env.PACKAGE_FORCE === 'true' || gaps || age > MAX_AGE_MIN || newest > Date.parse(pkg.generated_at)) {
    const grids = R('nws-grids.json') || {}, next = await build(cardsDir, pkg, grids, now);
    if (next.location_count) {
      pkg = next; changed = true; W('nws-grids.json', grids); W('forecast-package.json', pkg); W('regional.json', { schema_version: 1, generated_at: pkg.generated_at, regional: pkg.regional });
      const groups = {}; for (const [k, l] of Object.entries(pkg.locations)) (groups[l.group] = groups[l.group] || {})[k] = l;
      for (const [g, l] of Object.entries(groups)) W(`regions/${g}.json`, { schema_version: 1, generated_at: pkg.generated_at, group: g, locations: l });
      W('index.json', { schema_version: 1, generated_at: pkg.generated_at, location_count: pkg.location_count, unavailable: pkg.unavailable, consolidated: 'forecast-package.json', regional: 'regional.json',
        parts: Object.entries(groups).map(([g, l]) => ({ file: `regions/${g}.json`, locations: Object.keys(l) })), location_keys: LOCATIONS.map((l) => l.key) });
      console.log(`Forecast package: ${pkg.location_count}/${LOCATIONS.length} locations`, pkg.unavailable);
    } else console.warn('No location could be built; the previous package stays.', next.unavailable);
  } else console.log(`Forecast package is ${Math.round(age)} min old and current`);
  const text = inbox && fs.existsSync(inbox) ? fs.readFileSync(inbox, 'utf8') : null;
  if (text !== null) {
    const { kept, check } = keep(text, R('last-good-outlooks.json'), pkg, now), before = R('outlook-check.json') || {}, bare = ({ checked_at, ...x }) => JSON.stringify(x);
    if (changed || bare(before) !== bare(check)) { W('last-good-outlooks.json', kept); W('outlook-check.json', check); changed = true; }
    console.log(`ChatGPT outlooks: ${check.accepted} accepted, ${Object.keys(check.rejected).length} rejected, ${check.missing.length} missing, ${Object.keys(check.notes).length} with notes`, check.error || '');
  }
  if (changed) fs.writeFileSync(path.join(out, '.changed'), '');
}
module.exports = { build, keep, rejected, whole, LOCATIONS };
if (require.main === module) main(process.argv.slice(2)).catch((e) => { console.error(e); process.exit(1); });
