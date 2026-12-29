/* Normalized forecast for one location, for the Weather Outlook writer (see docs/CHATGPT.md): everything the writer may use.
 *
 * buildPackage(loc, src, now) is pure: src holds the raw inputs (see collect()). An input that is missing or older than
 * its limit is left out and named in `not_available`, so the writer never sees stale numbers and knows what is absent.
 * The daily numbers are the ones on the site's 10-day cards (read by scripts/widget_snapshot.js), not a second calculation.
 */
'use strict';
const fs = require('node:fs'), path = require('node:path');
const ROOT = path.join(__dirname, '..', '..'), TZ = 'America/Los_Angeles', HOUR = 36e5;
const WIDGET = 'https://raw.githubusercontent.com/russomatt-wx/moraga-weather-graphics/widget-data/';
const LIMIT_H = { cards: 3, forecast: 18, short: 3, upper: 14, marine: 14, nws_grid: 24, nws_text: 18 };
const COAST_TO_INLAND = [['outersunset', 'San Francisco coast'], ['downtownoakland', 'Oakland'], ['moraga', 'Moraga'], ['brentwood', 'Brentwood'], ['sacramento', 'Sacramento']];

const fin = (v) => typeof v === 'number' && Number.isFinite(v);
const mean = (a) => { const b = a.filter(fin); return b.length ? b.reduce((x, y) => x + y, 0) / b.length : null; };
const round = (v, d = 0) => (fin(v) ? Math.round(v * 10 ** d) / 10 ** d : null);
const files = {}, readJson = (f) => { if (!(f in files)) { try { files[f] = JSON.parse(fs.readFileSync(path.join(ROOT, f), 'utf8')); } catch (e) { files[f] = null; } } return files[f]; };
const localStamp = (ms) => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(ms)).map((x) => [x.type, x.value])); return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`; };
const localDate = (t) => localStamp(Date.parse(t)).slice(0, 10);
const dayName = (d) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' });
const hoursBetween = (a, b) => (Date.parse(b + ':00Z') - Date.parse(a + ':00Z')) / HOUR; // local wall-clock stamps
const addDays = (d, n) => new Date(Date.parse(d + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const compass = (deg) => (fin(deg) ? ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'][Math.round((((deg % 360) + 360) % 360) / 45) % 8] : null);
const clock = (stamp) => { const h = +stamp.slice(11, 13); return `${dayName(stamp.slice(0, 10))} ${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}`; };

async function getJson(url, ms = 20000) {
  const r = await fetch(url, { headers: { 'User-Agent': 'DiabloWeatherLab/1.0', Accept: 'application/geo+json, application/json' }, signal: AbortSignal.timeout(ms) });
  if (!r.ok) throw Error('HTTP ' + r.status + ' ' + url);
  return r.json();
}
const quiet = (p, what) => p.catch((e) => { console.warn(`${what} unavailable: ${e.message}`); return null; });

/* Inputs for one location. Published files are read from the checkout; NWS data is free and has no key. */
async function collect(loc, cache, { withText = false } = {}) {
  const once = (k, f) => (cache[k] = cache[k] || f());
  const card = (id) => once('card:' + id, () => quiet(getJson(WIDGET + id + '.json?t=' + Math.floor(Date.now() / 3e5)), `Card snapshot ${id}`));
  const [cards, regional, grid, alerts, text] = await Promise.all([
    card(loc.id), Promise.all(COAST_TO_INLAND.map(([id]) => card(id))),
    quiet((async () => {
      cache.grids = cache.grids || {};
      const u = cache.grids[loc.id] || (cache.grids[loc.id] = (await getJson(`https://api.weather.gov/points/${loc.lat.toFixed(4)},${loc.lon.toFixed(4)}`)).properties.forecastGridData);
      return (await getJson(u)).properties;
    })(), 'NWS wind grid'),
    quiet(getJson(`https://api.weather.gov/alerts/active?point=${loc.lat.toFixed(4)},${loc.lon.toFixed(4)}`).then((d) => (d.features || []).map((x) => ({ event: x.properties.event, headline: x.properties.headline }))), 'NWS alerts'),
    withText ? once('afd:' + (loc.nws_office || 'MTR'), () => quiet((async () => {
      const item = (await getJson('https://api.weather.gov/products/types/AFD/locations/' + (loc.nws_office || 'MTR')))['@graph'][0], p = await getJson('https://api.weather.gov/products/' + encodeURIComponent(item.id));
      return { issued: p.issuanceTime, text: String(p.productText) };
    })(), 'NWS discussion')) : null
  ]);
  return { cards, regional, grid, alerts, text, forecast: readJson(loc.id + '_forecast_10day.json'), short: readJson(loc.id + '_short_range_24h.json'),
    upper: readJson('moraga_upper_air_10day.json'), marine: readJson('moraga_marine_diagnostics_96h.json'), normals: readJson('basemap/temp_normals.json'), terrain: readJson('basemap/california_terrain.json') };
}

/* NWS grid values ("2026-12-25T16:00:00+00:00/PT2H") spread onto local hours, km/h to mph. */
function gridHours(layer, scale = 1) {
  const out = {};
  for (const v of layer?.values || []) {
    const [t, dur] = v.validTime.split('/'), m = dur.match(/P(?:(\d+)D)?(?:T(\d+)H)?/), n = (+(m?.[1] || 0)) * 24 + +(m?.[2] || 0);
    if (fin(v.value)) for (let h = 0; h < n; h++) out[localStamp(Date.parse(t) + h * HOUR).slice(0, 13)] = v.value * scale;
  }
  return out;
}

/* Rain by hour: the cards' daily totals, shared out by the models' hourly pattern. `at` holds each model's own hours, in inches. */
function rainHours(f, days) {
  const H = Object.values(f?.hourly_conditions || {}).filter((x) => x?.time?.length), names = Object.keys(f?.hourly_conditions || {}); if (!H.length) return null;
  // The field is named precipitation_mm but has held inches: settle the unit by comparing with the model's daily inches.
  let unit = 1;
  outer: for (const [k, x] of H.entries()) for (const d of days) {
    const daily = f.model_daily_inches?.[names[k]]?.[f.dates.indexOf(d.date)]; if (!(daily > 0.1)) continue;
    const s = x.time.reduce((a, t, i) => a + (t.startsWith(d.date) ? x.precipitation_mm[i] || 0 : 0), 0); unit = s / daily > 10 ? 1 / 25.4 : 1; break outer;
  }
  const at = H.map((x) => Object.fromEntries(x.time.map((t, i) => [t, (x.precipitation_mm[i] || 0) * unit]))), hours = H[0].time.filter((t) => t >= days[0].date && t <= days[days.length - 1].date + 'T23:00');
  const share = {}; for (const t of hours) { const d = t.slice(0, 10); share[d] = (share[d] || 0) + mean(at.map((m) => m[t] || 0)); }
  return { at, hours, inches: (t) => { const d = t.slice(0, 10), want = days.find((x) => x.date === d)?.rain_in || 0; return share[d] > 0 ? (mean(at.map((m) => m[t] || 0)) / share[d]) * want : 0; } };
}

/* Rain periods: an hour counts as wet when at least half the hourly models have 0.01" or more, so the timing is never an
 * average of different storms. */
function rainPeriods(f, days, from) {
  const R = rainHours(f, days); if (!R) return [];
  const { at, hours } = R;
  const periods = [];
  for (const t of hours) {
    if (t < from || at.filter((m) => m[t] >= 0.01).length < at.length / 2) continue;
    const p = periods[periods.length - 1];
    if (p && hoursBetween(p.end, t) <= 7) p.end = t; else periods.push({ start: t, end: t });
  }
  for (const p of periods) {
    p.inches = hours.filter((t) => t >= p.start && t <= p.end).reduce((a, t) => a + R.inches(t), 0);
    const begin = at.map((m) => hours.find((t) => m[t] >= 0.01 && hoursBetween(p.start, t) >= -9 && hoursBetween(p.start, t) <= 9)).filter(Boolean).sort();
    if (begin.length >= 2) { p.earliest = begin[0]; p.latest = begin[begin.length - 1]; }
  }
  return periods.filter((p) => p.inches >= 0.04).map((p) => ({ starts: clock(p.start), ends: clock(p.end), start: p.start, end: p.end, hours: hoursBetween(p.start, p.end) + 1, inches: round(p.inches, 2),
    ...(p.earliest && hoursBetween(p.earliest, p.latest) >= 3 ? { start_range_across_models: [clock(p.earliest), clock(p.latest)] } : {}) }));
}

/* Comfort for getting dressed: today and tomorrow, morning / afternoon / evening. Temperatures are the site's own hourly strip;
 * feels-like uses the site's formula (js/map.js feels) with that hour's NWS humidity and wind. */
const PARTS = { morning: [6, 11], afternoon: [12, 17], evening: [18, 21] };
const feels = (t, rh, w) => { const c = (t - 32) * 5 / 9, e = (rh / 100) * 6.105 * Math.exp(17.27 * c / (237.7 + c)); return (c + 0.33 * e - 0.7 * (w || 0) / 2.23694 - 4) * 9 / 5 + 32; };
function comfort(cards, f, days, grid, stamp) {
  const strip = [...(cards.hours || []), ...(cards.later_hours || [])].filter((h) => fin(h.temp) && h.time.slice(0, 13) >= stamp.slice(0, 13)), R = rainHours(f, days);
  const span = (a, d = 0) => { const b = a.filter(fin); return b.length ? [round(Math.min(...b), d), round(Math.max(...b), d)] : null; }, top = (a) => { const b = a.filter(fin); return b.length ? round(Math.max(...b)) : null; };
  const uvAt = days[0].date === localDate(cards.generated_utc) ? cards.uv_max : null; // the list starts on the snapshot's day
  return days.slice(0, 2).map((d, i) => {
    const out = { date: d.date, day: d.day, when: d.when, uv_index_max: fin(uvAt?.[i]) ? round(uvAt[i]) : null };
    for (const [name, [a, z]] of Object.entries(PARTS)) {
      const inPart = (t) => t.startsWith(d.date) && +t.slice(11, 13) >= a && +t.slice(11, 13) <= z, hrs = strip.filter((h) => inPart(h.time)), keys = Array.from({ length: z - a + 1 }, (_, k) => `${d.date}T${String(a + k).padStart(2, '0')}`).filter((k) => k >= stamp.slice(0, 13)); if (!hrs.length) continue;
      const wet = R ? R.hours.filter((t) => inPart(t) && t.slice(0, 13) >= stamp.slice(0, 13)) : [], rain = wet.reduce((x, t) => x + R.inches(t), 0), peaks = R && wet.length ? R.at.map((m) => Math.max(...wet.map((t) => m[t] || 0))).sort((x, y) => x - y) : [], peak = peaks.length ? (peaks[(peaks.length - 1) >> 1] + peaks[peaks.length >> 1]) / 2 : 0;
      out[name] = { temp_f: span(hrs.map((h) => h.temp)), feels_like_f: span(hrs.map((h) => { const k = h.time.slice(0, 13); return fin(grid.rh[k]) ? feels(h.temp, grid.rh[k], grid.sp[k]) : null; })), humidity_pct: span(keys.map((k) => grid.rh[k])), wind_mph: top(keys.map((k) => grid.sp[k])), gust_mph: top(keys.map((k) => grid.gu[k])),
        rain_chance_pct: top(hrs.map((h) => h.pop)) ?? 0, rain_in: round(rain, 2), rain_intensity: rain < 0.02 ? 'none' : peak >= 0.3 ? 'heavy' : peak >= 0.1 ? 'moderate' : 'light', sky: [...new Set(hrs.map((h) => (h.icon === 'showersSun' ? 'showers' : h.icon === 'sun' ? 'clear' : h.icon)).filter(Boolean))] };
    }
    return out;
  }).filter((d) => d.morning || d.afternoon || d.evening);
}

/* NOAA 1991-2020 normal high/low for the location and date (same model as the map's anomaly layer, js/map.js anFor). */
function normalFor(N, T, loc, date) {
  if (!N?.fit || !T?.z) return null;
  const near = (g, la, lo, s) => { const y = Math.max(0, Math.min(g.ny - 1, Math.round((g.north - la) / g.step))), x = Math.max(0, Math.min(g.nx - 1, Math.round((lo - g.west) / g.step))); return s[y * g.nx + x]; };
  const z = near(T, loc.lat, loc.lon, T.z) || 0, g = (k) => near(N, loc.lat, loc.lon, N[k]) / N.scale, w = (2 * Math.PI * Math.min(364, Math.floor((Date.parse(date) - Date.UTC(+date.slice(0, 4), 0, 1)) / 864e5))) / 365;
  const H = [Math.cos(w), Math.sin(w), Math.cos(2 * w), Math.sin(2 * w)], at = (fit, r, ks) => fit[0] + fit[1] * z + fit[2] * loc.lat + g(r) + ks.reduce((a, k, i) => a + H[i] * g(k), 0);
  const high = at(N.fit.x, 'xr', ['x1', 'x2', 'x3', 'x4']), low = at(N.fit.n, 'nr', ['n1', 'n2', 'n3', 'n4']);
  return fin(high) && fin(low) ? { high: round(high), low: round(low) } : null;
}

const amountOf = (s) => (s == null ? 0 : /^</.test(s) ? 0.03 : round(parseFloat(String(s).replace(/^[≈~]\s*/, '')), 2) || 0);
const section = (t, a, b) => { const i = t.search(a); if (i < 0) return ''; const rest = t.slice(i), j = rest.slice(5).search(b); return (j < 0 ? rest : rest.slice(0, j + 5)).trim(); };

function buildPackage(loc, src, now = Date.now()) {
  const missing = [], age = (t) => (now - Date.parse(t)) / HOUR;
  const fresh = (x, t, k, name) => { const a = x ? age(t) : NaN; if (a >= -0.3 && a <= LIMIT_H[k]) return x; missing.push(name + (x ? ' (too old)' : '')); return null; };
  const cards = fresh(src.cards, src.cards?.generated_utc, 'cards', 'forecast cards'), f = fresh(src.forecast, src.forecast?.generated_utc, 'forecast', 'multi-model 10-day forecast');
  const stamp = localStamp(now), today = stamp.slice(0, 10);
  if (!cards || !f) return { ok: false, why: 'forecast cards or 10-day forecast missing or too old: ' + missing.join(', ') };
  const list = cards.days.filter((d) => d.date >= today); if (list[0]?.date !== today || list.length < 7) return { ok: false, why: 'cards do not start today' };
  // The cards are photographed from the live site every half hour; wait for them to catch up with a newer forecast.
  const lag = list.slice(1, 7).filter((d) => { const e = f.rain_guidance?.[d.date]?.expected_inches; return fin(e) && e >= 0.1 && Math.abs(e - amountOf(d.amount)) > 0.06 + 0.06 * e; });
  if (lag.length) return { ok: false, waiting: true, why: 'cards have not caught up with the newest forecast yet (' + lag.map((d) => d.label).join(', ') + ')' };

  const grid = fresh(src.grid, src.grid?.updateTime, 'nws_grid', 'NWS wind and gusts'), sp = gridHours(grid?.windSpeed, 0.621371), gu = gridHours(grid?.windGust, 0.621371), di = gridHours(grid?.windDirection);
  const windOn = (keys) => { const k = keys.filter((x) => fin(sp[x])); if (k.length < 3) return null; const top = k.reduce((a, x) => (sp[x] > sp[a] ? x : a), k[0]), g = k.map((x) => gu[x]).filter(fin); return { sustained_mph: round(sp[top]), gust_mph: g.length ? round(Math.max(...g)) : null, from: compass(di[top]), strongest: clock(top + ':00') }; };
  const days = list.map((d, i) => {
    const g = f.rain_guidance?.[d.date] || {}, n = normalFor(src.normals, src.terrain, loc, d.date), T = Object.values(f.temperature_models || {}).map((t) => t.high_f?.[t.dates.indexOf(d.date)]).filter(fin);
    return { date: d.date, day: dayName(d.date), when: i === 0 ? 'today' : i === 1 ? 'tomorrow' : i < 7 ? 'this coming ' + dayName(d.date) : 'the following ' + dayName(d.date),
      high_f: d.hi, low_f: d.lo, normal_high_f: n?.high ?? null, normal_low_f: n?.low ?? null, condition: d.condition, rain_chance_pct: d.pop ?? 0, rain_in: amountOf(d.amount),
      ...(i > 0 && g.wet_end_inches >= 0.1 ? { rain_in_if_wetter: round(g.wet_end_inches, 2) } : {}), chance_half_inch_pct: g.ensemble_threshold_pct?.['0.5'] ?? null,
      model_high_range_f: T.length > 2 && i > 2 ? [round(Math.min(...T)), round(Math.max(...T))] : undefined,
      wind: windOn(Array.from({ length: 24 }, (_, h) => `${d.date}T${String(h).padStart(2, '0')}`).filter((k) => k >= stamp.slice(0, 13))) };
  });
  const short = fresh(src.short, src.short?.generated_utc, 'short', 'short-range hourly blend'), next = [];
  for (let h = 0; h < 36; h += 3) {
    const keys = [0, 1, 2].map((k) => localStamp(now + (h + k) * HOUR).slice(0, 13)), ix = keys.map((k) => short?.hourly?.time?.indexOf(k + ':00') ?? -1).filter((i) => i >= 0), v = (n) => ix.map((i) => short.hourly[n]?.[i]).filter(fin), w = windOn(keys);
    if (!ix.length && !w) continue;
    next.push({ from: clock(keys[0] + ':00'), ...(ix.length ? { temp_f: round(mean(v('temperature_2m'))), rain_in: round(v('precipitation').reduce((a, b) => a + b, 0), 2), rain_chance_pct: round(Math.max(...v('precipitation_probability'))), cloud_pct: round(mean(v('cloud_cover'))) } : {}), ...(w ? { wind_mph: w.sustained_mph, gust_mph: w.gust_mph, wind_from: w.from } : {}) });
  }
  const upper = fresh(src.upper, src.upper?.generated_utc, 'upper', '500 mb heights and 850 mb temperatures'), aloft = upper && days.map((d) => {
    const pick = (k) => Object.values(upper.models).map((m) => mean(m.time.map((t, i) => (t.startsWith(d.date) ? m[k][i] : null)))).filter(fin);
    return { day: d.day, date: d.date, z500_m: round(mean(pick('z500_m'))), t850_c: round(mean(pick('t850_c')), 1) };
  }).filter((x) => fin(x.z500_m)).map((x, i, a) => ({ ...x, height_change_24h_m: i ? x.z500_m - a[i - 1].z500_m : null }));
  const marine = fresh(src.marine, src.marine?.generated_utc, 'marine', 'pressure gradients'), mi = marine ? marine.time_local.map((t, i) => [t, marine.sfo_minus_sac_hpa[i]]).filter(([t, v]) => t.slice(0, 13) >= stamp.slice(0, 13) && fin(v)) : [];
  const region = COAST_TO_INLAND.map(([, name], i) => { const c = src.regional?.[i], d = c && age(c.generated_utc) <= LIMIT_H.cards ? c.days.find((x) => x.date === addDays(today, 1)) : null; return d ? { place: name, tomorrow_high_f: d.hi, tomorrow_low_f: d.lo, tomorrow_rain_in: amountOf(d.amount) } : null; }).filter(Boolean);
  const text = src.text ? fresh(src.text, src.text.issued, 'nws_text', 'NWS forecast discussion') : null;
  const c = cards.current || {}, dow = new Date(today + 'T12:00:00Z').getUTCDay();
  return { ok: true, place: loc.place || loc.area || loc.key, neighborhood: loc.neighborhood, region: loc.region, now_local: stamp, today: dayName(today),
    weekend: { relevant: dow >= 3 || dow === 0, days: days.filter((d) => /Sat|Sun/.test(d.day)).slice(0, 2).map((d) => d.day + ' ' + d.date) },
    current: age(cards.generated_utc) <= 1.5 && fin(c.temp) ? { temp_f: c.temp, condition: c.condition, humidity_pct: c.humidity, dew_point_f: c.dew_point, wind: c.wind, rain_today: c.rain_today, pressure_trend: c.pressure_trend } : null,
    alerts: src.alerts || [], comfort: comfort(cards, f, days, { rh: gridHours(grid?.relativeHumidity), sp, gu }, stamp), next_36_hours: next, days, rain_periods: rainPeriods(f, days, stamp.slice(0, 13) + ':00'), next_7_days_rain_in: round(days.slice(0, 7).reduce((a, d) => a + d.rain_in, 0), 1),
    upper_air: aloft || [], pressure_sfo_minus_sac_hpa: mi.length ? { now: round(mi[0][1], 1), max: round(Math.max(...mi.map((x) => x[1])), 1), min: round(Math.min(...mi.map((x) => x[1])), 1), note: 'positive favors onshore flow, negative offshore' } : null, coast_to_inland: region,
    // The whole forecast reasoning: key messages and the latest update often carry the main story. Marine and aviation parts are left out.
    nws_discussion: text ? { issued: text.issued, key_messages: section(text.text, /\.KEY MESSAGES\.\.\./, /\n&&/), update: section(text.text, /\.UPDATE\.\.\./, /\n&&/),
      short_term: section(text.text, /\.(SHORT TERM|NEAR TERM|DISCUSSION|SYNOPSIS)\.\.\./, /\n&&/).slice(0, 12000), long_term: section(text.text, /\.(LONG TERM|EXTENDED)\.\.\./, /\n&&/).slice(0, 12000) } : null,
    not_available: [...missing, 'integrated vapor transport values', 'precipitable water values', 'jet stream analysis'],
    times: { forecast_generated_utc: f.generated_utc, cards_read_utc: cards.generated_utc, upper_air_utc: upper?.generated_utc || null, wind_utc: grid?.updateTime || null, nws_discussion_utc: text?.issued || null, valid_through: days[days.length - 1].date },
    models: { daily: Object.keys(f.model_daily_inches || {}), short_range: short?.model_sources || [] } };
}

module.exports = { feels, comfort, collect, buildPackage, gridHours, compass, round, clock, amountOf, readJson, fin, mean, dayName, hoursBetween, localStamp, addDays, ROOT, HOUR };
