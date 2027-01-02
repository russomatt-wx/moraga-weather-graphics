/* Diablo Labs: the Station page (station.html).
 *
 * Sources, newest reading wins, each value keeps its own timestamp:
 *   worker /station/day     5-minute history today plus the latest reading, all instruments (Weather Underground)
 *   worker /observations    latest reading (Xweather), already used by the rest of the site
 *   station-data/*.json     archive history, built at publish time by scripts/station_history.py
 *   worker /station/month   daily peaks of gust, solar and UV; asked for only when Records opens
 * null always means "no reading". It is shown as a dash, never as 0.
 */
(function () {
  'use strict';
  var C = window.StationCharts, I = window.StationIntel, ok = C.ok, esc = C.esc, $ = function (id) { return document.getElementById(id); };
  var API = 'https://moraga-live-observations.russo-matt.workers.dev', FEEDS = 'https://raw.githubusercontent.com/russomatt-wx/moraga-weather-graphics/', PREVIEW = window.STATION_PREVIEW || null, STALE = I.STALE_MIN;
  // One colour per variable. Light mode uses darker steps of the same hues so that lines keep their contrast on white.
  var DARK = { temp: '#3f9cf5', dew: '#1fb39c', feels: '#b7c4d3', wind: '#86d8ee', gust: '#3f8fbd', press: '#a48af0', rh: '#2fa6bd', rain: '#3b82f6', rainTop: '#7cc4ff', solarTop: '#ffd166', solar: '#e09a2c', uv: '#d9962b' };
  var LIGHT = { temp: '#1f78d1', dew: '#0b8073', feels: '#5b6b7c', wind: '#0b7ea8', gust: '#8dbcd8', press: '#7450d8', rh: '#1a7f96', rain: '#2f6fe0', rainTop: '#4f9bf0', solarTop: '#e0a030', solar: '#b8730c', uv: '#b8730c' };
  var COL = {};
  function paint() { var t = document.documentElement.dataset.theme, l = t === 'light'; Object.assign(COL, l ? LIGHT : DARK); C.theme({ hi: l ? '#0a7fae' : '#35d0ee', now: l ? '#0f4fc0' : '#8cc0ff', rain: COL.rain, wind: COL.wind, gust: COL.gust, steps: l ? ['#b5d9ea', '#69afd0', '#2682ac', '#0b4b6d'] : ['#28638c', '#2f83ad', '#62bcdc', '#c4eefa'], ring: l ? '#ffffff' : t === 'black' ? '#07090c' : '#0a2036' }); }
  paint();
  // The site's shared temperature colours (js/dwl-components.js), softened exactly as on the 10-day's bars and numbers.
  // Light mode uses darker steps of the same colours so the numbers stay readable on white.
  function tempColor(t) {
    var D = window.DWL || {};
    if (document.documentElement.dataset.theme !== 'light') return (D.tempTextColor || D.tempColorMap || function () { return 'currentColor'; })(t);
    return D.tempColorMap ? 'rgb(' + D.tempColorMap(t).match(/\d+/g).map(function (v) { return Math.round(v * 0.68); }).join(',') + ')' : 'currentColor';
  }
  // A stop about every 2.5 degrees, so the quick changes between 50 and 60 are kept.
  function ramp(lo, hi) { var o = [], k = Math.max(8, Math.ceil((hi - lo) / 2.5)); for (var i = 0; i <= k; i++) o.push(tempColor(lo + (hi - lo) * i / k) + ' ' + +(i / k * 100).toFixed(2) + '%'); return 'linear-gradient(90deg,' + o.join(',') + ')'; }
  var LIMIT = { temp: [-30, 130], dew: [-60, 100], rh: [0, 100], wind: [0, 150], gust: [0, 200], dir: [0, 360], press: [27, 32], rate: [0, 20], total: [0, 30], solar: [0, 1400], uv: [0, 16] };
  var S = { live: null, day: null, recent: [], hourly: [], daily: null, months: {}, rows: [], brief: null, regional: {}, regionalBrief: null, failed: false, loaded: false };
  var set = { period: '24h', h24: false, auto: true, show: {} }; try { Object.assign(set, JSON.parse(localStorage.getItem('dwl-station-settings') || '{}')); } catch (e) { /* private browsing */ }
  C.set24(set.h24);
  var nowMin = function () { return Math.floor((PREVIEW ? Date.parse(PREVIEW.now) : Date.now()) / 6e4); };
  var dayKey = function (t) { return new Date((t + C.offset(t)) * 6e4).toISOString().slice(0, 10); };
  var addDays = function (d, n) { return new Date(Date.parse(d + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10); };
  var dname = function (d, o) { return new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', Object.assign({ timeZone: 'UTC' }, o || { month: 'short', day: 'numeric' })); };
  var midnight = function (d) { var t = Date.parse(d + 'T08:00:00Z') / 6e4; return Date.parse(d + 'T00:00:00Z') / 6e4 - C.offset(t); };
  // Main sections carry the site's header icons (icons/header); the small readings keep the plain line icons.
  var hic = function (n) { return '<img class="hic" src="icons/header/' + n + '.svg?v=1" alt="" width="24" height="24">'; };
  var icon = function (p) { return '<svg class="i" viewBox="0 0 24 24" aria-hidden="true">' + p + '</svg>'; };
  var IC = {
    station: '<path d="M12 13v8M9 21h6M7.8 14.2a6 6 0 0 1 0-8.4M16.2 5.8a6 6 0 0 1 0 8.4M5 17a10 10 0 0 1 0-14M19 3a10 10 0 0 1 0 14"/><circle cx="12" cy="10" r="1.6"/>', forecast: '<path d="M7 18h10a4 4 0 0 0 .6-7.95A5.5 5.5 0 0 0 7.1 9.1 4.5 4.5 0 0 0 7 18ZM15 3.5v1M20.5 6l-.8.6M21.5 11h-1"/>',
    maps: '<path d="m9 4-6 2.5v13L9 17l6 3 6-2.500V4.500L15 7 9 4ZM9 4v13M15 7v13"/>', models: '<path d="m12 3 9 4.500-9 4.500-9-4.500L12 3ZM3 12l9 4.500 9-4.500M3 16.500 12 21l9-4.500"/>', climate: '<path d="M4 20h16M7 16v-5M12 16V5M17 16V9"/>', more: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
    wind: '<path d="M3 9h11a2.500 2.500 0 1 0-2.400-3.200M3 13h15a2.500 2.500 0 1 1-2.400 3.200M3 17h7a2 2 0 1 1-1.900 2.600"/>', rain: '<path d="M12 3.500s6 6.300 6 10.500a6 6 0 0 1-12 0c0-4.200 6-10.500 6-10.500Z"/>', solar: '<circle cx="12" cy="12" r="4"/><path d="M12 3v1.500M12 19.500V21M3 12h1.500M19.500 12H21M5.600 5.600l1.100 1.100M17.300 17.300l1.100 1.100M5.600 18.400l1.100-1.100M17.300 6.700l1.100-1.100"/>',
    temp: '<path d="M10 13.500V5a2 2 0 1 1 4 0v8.500a4 4 0 1 1-4 0ZM12 10v6"/>', press: '<path d="M4.500 18a9 9 0 1 1 15 0M12 13l3.500-4.500"/><circle cx="12" cy="13" r="1.200"/>', pulse: '<path d="M3 12h4l2.500-6 4.500 12 2.500-6H21"/>', records: '<path d="M4 20h16M6 16l4-5 3 3 5-7M18 7h-3.500M18 7v3.500"/>'
  };
  var clean = function (k, v) { if (v === null || v === undefined || v === '') return null; v = Number(v); return ok(v) && v >= LIMIT[k][0] && v <= LIMIT[k][1] ? v : null; };
  var DASH = '<span class="na" title="No reading">—</span>', n = function (v, d) { return ok(v) ? v.toFixed(d) : DASH; };
  // Temperatures always show one decimal. The archive keeps whole degrees, so days() takes the tenths from the station's own daily summaries.
  var deg = function (v) { return ok(v) ? (window.DWLUnits ? DWLUnits.tempF(v) : v).toFixed(1) : DASH; };
  var windU = function () { return window.DWLUnits ? DWLUnits.windUnit() : 'mph'; };
  var windV = function (v) { return ok(v) && window.DWLUnits ? DWLUnits.windMph(v) : v; };
  var windN = function (v, d) { return ok(v) ? windV(v).toFixed(d) : DASH; };
  var windRows = function (rows) { return rows.map(function (r) { var o = Object.assign({}, r); if (ok(o.wind)) o.wind = windV(o.wind); if (ok(o.gust)) o.gust = windV(o.gust); return o; }); };
  var solarPct = function (solar, t) { var el = I.sunElevation(t), sky = I.clearSky(t); if (!(el >= 10) || !(sky >= 80) || !ok(solar)) return null; return Math.min(120, Math.round(solar / sky * 100)); };
  var sgn = function (v, d) { return (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(d); };

  // NWS heat index and wind chill; between them the air temperature is the feels-like temperature.
  function feels(t, rh, w) {
    if (!ok(t)) return null;
    if (t <= 50 && ok(w) && w > 3) { var p = Math.pow(w, 0.16); return 35.74 + 0.6215 * t - 35.75 * p + 0.4275 * t * p; }
    if (t >= 80 && ok(rh)) { var hi = -42.379 + 2.04901523 * t + 10.14333127 * rh - 0.22475541 * t * rh - 6.83783e-3 * t * t - 5.481717e-2 * rh * rh + 1.22874e-3 * t * t * rh + 8.5282e-4 * t * rh * rh - 1.99e-6 * t * t * rh * rh; return Math.max(t, hi); }
    return t;
  }

  /* ---- data ---- */
  async function get(url, ms) { var c = new AbortController(), k = setTimeout(function () { c.abort(); }, ms || 15000); try { var r = await fetch(url, { signal: c.signal, cache: 'no-cache' }); if (!r.ok) throw Error('HTTP ' + r.status); return await r.json(); } finally { clearTimeout(k); } }
  var quiet = function (p) { return p.catch(function () { return null; }); };
  function toRows(j) { return !j ? [] : j.rows.map(function (a) { var r = {}; j.cols.forEach(function (c, i) { r[c] = c === 't' ? a[i] : a[i]; }); r.feels = feels(r.temp, r.rh, r.wind); return r; }); }
  function dayRows(j) { var prev = null; return !j || !j.rows ? [] : j.rows.map(function (a) { var r = {}; j.cols.forEach(function (c, i) { r[c] = c === 't' ? a[i] : clean(c, a[i]); }); r.rain = ok(r.total) ? (prev !== null ? Math.max(0, r.total - prev) : r.total) : null; if (ok(r.total)) prev = r.total; r.feels = feels(r.temp, r.rh, r.wind); return r; }); }
  async function loadArchive() {
    var v = '?t=' + Math.floor(Date.now() / 6e5), a = await Promise.all([quiet(get('station-data/recent.json' + v)), quiet(get('station-data/hourly.json' + v)), quiet(get('station-data/daily.json' + v))]);
    if (a[0]) { var rows = toRows(a[0]); if (rows.length && (!S.recent.length || rows[rows.length - 1].t >= S.recent[S.recent.length - 1].t)) { S.recent = rows; S.archiveChecked = Date.now(); } } if (a[1]) S.hourly = toRows(a[1]); if (a[2]) S.daily = a[2];
  }
  async function loadLive() {
    if (PREVIEW) { S.live = PREVIEW.live; return; }
    var a = await Promise.all([quiet(get(API + '/observations?city=moraga')), quiet(get(API + '/station/day'))]);
    S.failed = !a[0] && !a[1]; if (a[0] && !a[0].error) S.live = a[0]; if (a[1] && a[1].cols) S.day = a[1];
  }
  // Reuse the public radar and forecast-package feeds already published by Diablo Labs. No AI request, no new job.
  async function loadRegional() {
    if (PREVIEW) { S.regional = PREVIEW.regional || {}; return; }
    var t = Date.now(), cache = '?t=' + Math.floor(t / 300000), tasks = [quiet(get(FEEDS + 'map-radar/rain.json' + cache, 4500))];
    if (!S.regionalChecked || t - S.regionalChecked >= 15 * 60000) { S.regionalChecked = t; tasks.push(quiet(get(FEEDS + 'forecast-package/regional.json?t=' + Math.floor(t / 900000), 4500))); }
    var got = await Promise.all(tasks); if (got[0]) S.regional.radar = got[0]; if (got[1]) S.regional.regional = got[1];
  }
  function merge() {
    var today = dayKey(nowMin()), d = S.day && S.day.date === today ? dayRows(S.day) : [];
    // A cached day feed must not hide a newer public archive after an outage.
    if (d.length && S.recent.length && S.recent[S.recent.length - 1].t - d[d.length - 1].t > 10) d = [];
    var from = d.length ? (d[0].t - midnight(today) <= 30 ? midnight(today) : d[0].t) : Infinity; // the archive's midnight bin overlaps the feed's first reading: use one, or its rain counts twice
    S.rows = S.recent.filter(function (r) { return r.t < from; }).concat(d).filter(function (r) { return r.t <= nowMin() + 5; }); // a clock error must not become the latest reading
    var last = S.rows[S.rows.length - 1], lt = S.live ? Math.floor(Date.parse(S.live.observed_utc) / 6e4) : null;
    if (lt && lt <= nowMin() + 5 && (!last || lt - last.t >= 5)) S.rows.push(fromLive(lt));
    // The discussion is worked out from the newest history, replayed from yesterday's midnight so every visitor sees the same one.
    var hist = S.rows.filter(function (r) { return ok(r.temp); }), end = hist.length ? hist[hist.length - 1].t : null, start = midnight(addDays(today, -1));
    for (var i = hist.length - 1; i > 0 && hist[i].t - hist[i - 1].t > STALE; i--) end = hist[i - 1].t; // a lone reading after a gap is not a trend
    S.analysisThrough = end;
    S.analysisLate = end !== null && nowMin() - end > STALE;
    S.regionalBrief = null;
    if (end !== null) { var grid = start + Math.floor((end - start) / 10) * 10; S.brief = nowMin() - end <= 240 ? I.replay(hist, start, grid, 10, S.daily ? S.daily.days : []) : { log: [], last: I.step(hist, nowMin(), null) };
      if (!S.analysisLate && I.regionalBrief) S.regionalBrief = I.regionalBrief(I.analyze(hist, grid, S.daily ? S.daily.days : []), nowMin(), S.regional);
    }
  }
  function fromLive(t) { var L = S.live, r = { t: t, temp: clean('temp', L.temperature_f), dew: clean('dew', L.dew_point_f), rh: clean('rh', L.humidity_pct), wind: clean('wind', L.wind_mph), gust: clean('gust', L.wind_gust_mph), dir: clean('dir', L.wind_direction_deg), press: clean('press', L.pressure_inhg), solar: clean('solar', L.solar_radiation_wm2), rate: null, rain: null }; r.feels = feels(r.temp, r.rh, r.wind); return r; }
  // The latest value of every instrument, each from the newest source that reported it.
  function current() {
    var src = [], out = {};
    if (S.day && S.day.latest && S.day.latest.observed_utc) { var o = { t: Math.floor(Date.parse(S.day.latest.observed_utc) / 6e4) }; Object.keys(LIMIT).forEach(function (k) { o[k] = clean(k, S.day.latest[k]); }); src.push(o); }
    if (S.live) src.push(fromLive(Math.floor(Date.parse(S.live.observed_utc) / 6e4)));
    if (S.rows.length) src.push(S.rows[S.rows.length - 1]);
    src = src.filter(function (x) { return x.t <= nowMin() + 5; });
    src.sort(function (a, b) { return b.t - a.t; }); if (!src.length) return null;
    // Decimal readings are preferred over whole-degree ones taken within ten minutes of each other.
    if (src[1] && src[0].t - src[1].t < 10 && S.day && S.day.latest && src[1].t === Math.floor(Date.parse(S.day.latest.observed_utc) / 6e4)) src.unshift(src.splice(1, 1)[0]);
    Object.keys(LIMIT).forEach(function (k) { var s = src.find(function (x) { return ok(x[k]) && src[0].t - x.t <= STALE; }); out[k] = s ? s[k] : null; });
    var L0 = S.day && S.day.latest ? Math.floor(Date.parse(S.day.latest.observed_utc) / 6e4) : null; out.fine = src[0].t === L0; out.t = src[0].t; out.stale = nowMin() - out.t > STALE; out.feels = feels(out.temp, out.rh, out.wind); return out;
  }
  // An archived day's whole-degree high and low, with the tenths from the station's own summary of that day when the two agree.
  function tenths(d) {
    var m = S.months[d.d.slice(0, 7)], x = m && m[d.d]; if (!x || d.src !== 'archive') return d;
    var pick = function (k) { return ok(x[k]) && ok(d[k]) && Math.abs(x[k] - d[k]) <= 1 ? x[k] : d[k]; };
    return Object.assign({}, d, { hi: pick('hi'), lo: pick('lo') });
  }
  function days() {
    if (S._days && S._daysFor === S.rows) return S._days;
    var today = dayKey(nowMin()), list = S.daily ? S.daily.days.filter(function (d) { return d.d < today; }).map(tenths) : [], base = S.daily && S.daily.days.find(function (d) { return d.d === today; }), rows = S.rows.filter(function (r) { return dayKey(r.t) === today; }), L = S.live;
    var ext = function (k, f, extra) { var a = rows.map(function (r) { return r[k]; }).concat(extra || []).filter(ok); return a.length ? f.apply(null, a) : null; };
    var fromL = L && L.daily_date === today, t = { d: today, partial: true, hi: fromL && ok(L.daily_high_f) ? L.daily_high_f : ext('temp', Math.max, [base && base.hi]), lo: fromL && ok(L.daily_low_f) ? L.daily_low_f : ext('temp', Math.min, [base && base.lo]) };
    // The day's summary can lag the readings, so today's range also covers every reading so far, the newest included.
    var cur = current(), nowT = cur && dayKey(cur.t) === today ? [cur.temp] : []; t.hi = ext('temp', Math.max, [t.hi].concat(nowT)); t.lo = ext('temp', Math.min, [t.lo].concat(nowT));
    var tot = S.day && S.day.latest ? clean('total', S.day.latest.total) : null; t.rain = ok(tot) ? tot : L && L.daily_precipitation_date === today && ok(L.daily_precipitation_in) ? L.daily_precipitation_in : L && L.daily_precipitation_date === undefined && ok(L.daily_precipitation_in) ? L.daily_precipitation_in : base ? base.rain : null;
    // The newest reading can be ahead of the five-minute history, so it counts toward today's peaks too.
    var now = function (k) { return [S.day && S.day.latest, L && { observed_utc: L.observed_utc, gust: L.wind_gust_mph, solar: L.solar_radiation_wm2 }].map(function (x) { var at = x && Math.floor(Date.parse(x.observed_utc) / 6e4); return x && at <= nowMin() + 5 && dayKey(at) === today ? clean(k, x[k]) : null; }); };
    t.gust = ext('gust', Math.max, [base && base.gust].concat(now('gust'))); t.solar = S.day ? ext('solar', Math.max, now('solar')) : null; t.uv = S.day ? ext('uv', Math.max, now('uv')) : null; t.full = !!S.day;
    t.src = (fromL && ok(L.daily_high_f)) || S.day ? 'live' : 'archive'; S._days = list.concat([t]); S._daysFor = S.rows; return S._days;
  }
  function span(from, to) { return days().filter(function (d) { return d.d >= from && d.d <= to; }); }
  function sum(list) { var a = list.map(function (d) { return d.rain; }).filter(ok); return a.length ? a.reduce(function (x, y) { return x + y; }, 0) : null; }
  function top(list, k, low) { return list.reduce(function (a, d) { return ok(d[k]) && (!a || (low ? d[k] < a[k] : d[k] > a[k])) ? d : a; }, null); }
  function periods() {
    var t = dayKey(nowMin()), wk = addDays(t, -new Date(t + 'T12:00:00Z').getUTCDay()), y = addDays(t, -1);
    return [['Today', t, t], ['Yesterday', y, y], ['This week', wk, t], ['This month', t.slice(0, 8) + '01', t], ['This year', t.slice(0, 5) + '01-01', t]].map(function (p) { return { name: p[0], from: p[1], to: p[2], days: span(p[1], p[2]) }; });
  }
  function waterYear(t) { return (+t.slice(5, 7) >= 10 ? +t.slice(0, 4) : +t.slice(0, 4) - 1) + '-10-01'; }
  // Rain events in the last nine days: a new event starts after 12 dry hours. One stray bucket tip is not an event.
  function events() { var out = [], c = null; S.rows.forEach(function (r) { if (!(r.rain > 0)) return; if (!c || r.t - c.end > 720) out.push(c = { start: r.t, end: r.t, total: 0, rate: 0 }); c.end = r.t; c.total += r.rain; c.rate = Math.max(c.rate, r.rate || 0); }); out = out.filter(function (e) { return e.total >= 0.015; }); var from = S.rows.length ? S.rows[0].t : 0; return (S.daily ? S.daily.events.filter(function (e) { return e.end < from; }) : []).concat(out); }
  // Pressure now against the reading three hours earlier; null when the station has nothing near that time.
  function tendency() { var c = current(), a = c ? S.rows.filter(function (r) { return Math.abs(r.t - (c.t - 180)) <= 15 && ok(r.press); }) : []; return a.length && ok(c.press) ? c.press - a.reduce(function (x, r) { return x + r.press; }, 0) / a.length : null; }

  /* ---- pieces ---- */
  var HIC = { rain: 'rain', station: 'station' };
  var hd = function (ic, t, right, tag) { tag = tag || 'h2'; return '<div class="hd">' + (HIC[ic] ? hic(HIC[ic]) : icon(IC[ic])) + '<' + tag + '>' + t + '</' + tag + '>' + (right ? '<span class="cap">' + right + '</span>' : '') + '</div>'; };
  var kv = function (list) { return '<dl class="kv">' + list.map(function (x) { return '<div><dt>' + x[0] + '</dt><dd>' + x[1] + '</dd></div>'; }).join('') + '</dl>'; };
  var ago = function (t) { return nowMin() - t < 1200 && dayKey(t) === dayKey(nowMin()) ? C.time(t) : C.fmt(t, { month: 'short', day: 'numeric' }) + ', ' + C.time(t); };
  var zone = function () { return 'PT'; };
  // The Local page's own icon picker, so the same sky always gets the same artwork on both pages.
  var skyIcon = function (s) { return window.DWL && ok(s.code) ? DWL.icon(/mostly cloudy/i.test(s.text || '') ? 2.5 : s.code, 'is-large', s.is_day === false).replace(/ alt="[^"]*"/, ' alt=""') : ''; };
  function hero(c) {
    var t = days()[days().length - 1], s = S.live && !c.stale ? S.live.sky : null, ic = s ? skyIcon(s) : '';
    var p3 = tendency(), y = S.rows.length ? S.rows.filter(function (r) { return Math.abs(r.t - (c.t - 1440)) <= 15 && ok(r.temp); }) : [], dy = y.length && ok(c.temp) ? c.temp - y.reduce(function (a, r) { return a + r.temp; }, 0) / y.length : null;
    var trend = !ok(p3) ? DASH : (Math.abs(p3) < 0.02 ? 'Steady' : p3 > 0 ? '↑ Rising' : '↓ Falling') + ' <small>' + sgn(Math.round(p3 * 100) / 100, 2) + ' in 3 h</small>';
    var windDir = ok(c.wind) && c.wind > 0 && ok(c.dir) ? C.compass(c.dir) : '';
    return '<article class="card hero' + (c.stale ? ' is-stale' : '') + '"' + (ok(c.temp) ? ' style="--tc:' + tempColor(c.temp) + '"' : '') + '><div class="main"><div><div class="t num" aria-label="Outdoor temperature">' + (ok(c.temp) ? deg(c.temp) + '<sup>°F</sup>' : DASH) + '</div><p class="fl">Feels like <b>' + (ok(c.feels) ? deg(c.feels) + '°' : '—') + '</b></p><p class="temp-change"><b>' + (ok(dy) ? sgn(dy, 1) + '°F' : DASH) + '</b> <span>vs yesterday</span></p><p class="hl"><span>High <b class="hi">' + (ok(t.hi) ? deg(t.hi) + '°' : '—') + '</b></span><span>Low <b class="lo">' + (ok(t.lo) ? deg(t.lo) + '°' : '—') + '</b></span></p></div>' +
      (ic ? '<div class="cond">' + ic + esc(s.text) + '</div>' : '') + (c.stale ? '<p class="late">Last reading ' + ago(c.t) + '. The station has not reported since.</p>' : '') + '</div><dl class="rainbar" aria-label="Rainfall today"><div><dt>' + icon(IC.rain) + 'Rain today</dt><dd>' + (ok(t.rain) ? t.rain.toFixed(2) + ' <small>in</small>' : DASH) + '</dd></div><div><dt>Rain rate' + (c.stale ? ' (last reading)' : ' now') + '</dt><dd>' + (ok(c.rate) ? c.rate.toFixed(2) + ' <small>in/hr</small>' : DASH) + '</dd></div></dl><dl class="sec"><div><dt>Dew point</dt><dd>' + (ok(c.dew) ? deg(c.dew) + '°F' : DASH) + '</dd></div><div><dt>Humidity</dt><dd>' + (ok(c.rh) ? Math.round(c.rh) + '%' : DASH) + '</dd></div><div class="hero-pressure"><dt>Pressure</dt><dd>' + (ok(c.press) ? c.press.toFixed(2) + ' inHg' : DASH) + '</dd><dt class="hero-trend-label">Pressure trend</dt><dd class="hero-trend">' + trend + '</dd></div><div class="hero-wind"><dt>Wind now</dt><dd>' + (ok(c.wind) ? (c.wind === 0 ? 'Calm' : windN(c.wind, c.fine ? 1 : 0) + ' ' + windU()) : DASH) + '<span class="hero-vane">' + dial(c, 'station-hero-needle-gradient') + (windDir ? '<small class="wind-cardinal" aria-hidden="true">' + windDir + '</small>' : '') + '</span></dd><dt>Gust now</dt><dd>' + (ok(c.gust) ? windN(c.gust, c.fine ? 1 : 0) + ' ' + windU() : DASH) + '</dd></div></dl></article>';
  }
  function brief() {
    var b = S.brief && S.brief.last; if (!b) return '';
    // A historical replay ending before a data gap is useful context, never a current nowcast.
    if (S.analysisLate || (b.through !== null && nowMin() - b.through > STALE) || b.status === 'stale') {
      var c = current(), live = c && !c.stale, histThrough = ok(S.analysisThrough) ? S.analysisThrough : b.through, last = ok(histThrough) ? ago(histThrough) : 'unavailable';
      return '<article class="card brief"><div class="hd">' + hic('atmosphere') + '<h2>Atmospheric Intelligence</h2></div><p class="sub">Moraga | History delayed</p><p class="prose">' + (live ? 'Live station readings are current, but recent measurement history is incomplete.' : 'Recent station observations are delayed or unavailable.') + ' The analysis will resume when enough recent history arrives.</p><p class="cap foot">Last usable history: ' + last + '.</p>' + (b.status === 'ok' && b.through <= histThrough ? '<details class="more"><summary>Last valid discussion<span>' + last + '</span></summary><p class="prose">' + esc(b.text) + '</p></details>' : '') + '</article>';
    }
    var region = S.regionalBrief && nowMin() - S.regionalBrief.radarAt <= 25 && nowMin() - S.regionalBrief.stationAt <= STALE && (S.regionalBrief.nwsAt === null || nowMin() - S.regionalBrief.nwsAt <= 360) ? S.regionalBrief : null;
    var log = S.brief.log.filter(function (x) { return x.written < b.written; }).slice(-8).reverse();
    var upto = ago(b.through || b.checked), wind = b.evidence.filter(function (e) { return !/, 3 h$/.test(e.label); }), three = b.evidence.filter(function (e) { return /, 3 h$/.test(e.label); });
    var line = function (e) { return '<div><dt>' + e.label.replace(/, 3 h$/, '').replace('Temp', 'Temperature') + '</dt><dd>' + e.value + '</dd></div>'; };
    return '<article class="card brief"><div class="hd">' + hic('atmosphere') + '<h2>Atmospheric Intelligence</h2></div><p class="sub">Moraga | Current Conditions' + (b.change ? '<span class="chg">' + b.change + ' change</span>' : '') + '</p><div class="cols"><div><p class="prose">' + esc(region ? region.text : b.text) + '</p>' +
      '<p class="cap foot">' + (region ? 'Station through ' + ago(region.stationAt) + ' · MRMS radar ' + ago(region.radarAt) + (region.nwsAt !== null ? ' · NWS Bay Area discussion ' + ago(region.nwsAt) : '') + '.' : b.written ? 'Station through ' + (b.through !== null ? ago(b.through) : 'unavailable') + ' · Written ' + ago(b.written) + (b.figures - b.written >= 10 ? ' · Figures updated ' + ago(b.figures) : '') + '.' : b.through ? 'Station through ' + ago(b.through) + '.' : 'No recent station observations.') + (S.analysisLate ? ' Newer history has not arrived yet.' : '') + '</p></div>' +
      (b.evidence.length ? '<section class="ev"><h3>Change over three hours, to ' + upto + '</h3><dl>' + three.concat(wind).map(line).join('') + '</dl></section>' : '') + '</div>' +
      (log.length ? '<details class="more"><summary>Earlier discussions<span>' + log.length + '</span></summary><ol class="log">' + log.map(function (x) { return '<li><time>' + (dayKey(x.written) === dayKey(nowMin()) ? '' : C.fmt(x.written, { weekday: 'long' }) + ', ') + C.time(x.written) + '</time>' + esc(x.text) + '</li>'; }).join('') + '</ol></details>' : '') + '</article>';
  }
  function dial(c) { // the triangle tip marks the source bearing (0° north, clockwise)
    var needleId = arguments[1] || 'station-needle-gradient';
    var g = '<circle class="rim" cx="65" cy="65" r="50"/>'; for (var i = 0; i < 8; i++) { var a = i * Math.PI / 4, r = i % 2 ? 47 : 45; g += '<path d="M' + (65 + 50 * Math.sin(a)).toFixed(1) + ' ' + (65 - 50 * Math.cos(a)).toFixed(1) + 'L' + (65 + r * Math.sin(a)).toFixed(1) + ' ' + (65 - r * Math.cos(a)).toFixed(1) + '" class="tk"/>'; }
    [['N', 65, 10], ['E', 122, 69], ['S', 65, 128], ['W', 8, 69]].forEach(function (k) { g += '<text x="' + k[1] + '" y="' + k[2] + '" text-anchor="middle"' + (k[0] === 'N' ? ' class="n"' : '') + '>' + k[0] + '</text>'; });
    if (ok(c.dir) && ok(c.wind) && c.wind > 0) g += '<g transform="rotate(' + c.dir + ' 65 65)"><defs><linearGradient id="' + needleId + '" x1="0" y1="0" x2="0.7" y2="1" gradientUnits="objectBoundingBox"><stop offset="0%" stop-color="' + COL.wind + '"/><stop offset="62%" stop-color="' + COL.wind + '"/><stop offset="100%" stop-color="' + COL.wind + '" stop-opacity=".72"/></linearGradient></defs><path d="M65 18 77 67 Q65 63 53 67Z" fill="url(#' + needleId + ')" stroke="' + COL.wind + '" stroke-width=".65" stroke-linejoin="round"/><path d="M65 18 65 63 Q59 65 53 67Z" fill="#fff" opacity=".23"/><path d="M65 18 77 67 Q71 65 65 63Z" fill="#061525" opacity=".12"/></g>'; else g += '<circle cx="65" cy="65" r="4" fill="' + COL.feels + '"/>';
    return '<svg class="rose" viewBox="0 0 130 131" role="img" aria-label="' + (ok(c.dir) && c.wind > 0 ? 'Wind from ' + C.compass(c.dir) : 'No wind direction') + '">' + g + '</svg>';
  }
  // Rain by the hour since midnight. An hour the station has not reported is left blank, not drawn as dry.
  function hourly() {
    var m = midnight(dayKey(nowMin())), H = Array(24).fill(null); S.rows.forEach(function (r) { var h = Math.floor((r.t - m) / 60); if (h >= 0 && h < 24 && ok(r.rain)) H[h] = (H[h] || 0) + r.rain; });
    var top = Math.max.apply(null, H.map(function (v) { return v || 0; })), scale = Math.max(0.1, top), g = '<path class="ax" d="M0 46.5H288"/>';
    H.forEach(function (v, i) { if (v > 0) { var h = Math.max(2, v / scale * 42); g += '<rect x="' + (i * 12 + 1.5) + '" y="' + (46 - h) + '" width="9" height="' + h + '" rx="2" fill="' + COL.rain + '"/>'; } else if (v === null && m + i * 60 < nowMin() - 60) g += '<path class="ax" d="M' + (i * 12 + 3) + ' 43h6" stroke-dasharray="2 2"/>'; });
    var label = [[0, '12 AM', 'start'], [72, '6 AM', 'middle'], [144, '12 PM', 'middle'], [216, '6 PM', 'middle'], [288, '12 AM', 'end']];
    return '<div class="hours"><svg viewBox="0 0 288 62" role="img" aria-label="Rain by hour today' + (top > 0 ? ', most in one hour ' + top.toFixed(2) + ' inches' : ', none recorded') + '">' + g + label.map(function (l) { return '<text x="' + l[0] + '" y="59" text-anchor="' + l[2] + '" font-size="10">' + l[1] + '</text>'; }).join('') + '</svg></div>';
  }
  function rainfall() {
    var t = days()[days().length - 1], P = periods(), ev = events(), e = ev[ev.length - 1], active = e && nowMin() - e.end <= 720, today = t.d;
    var amt = function (v) { return ok(v) ? v.toFixed(2) + '<small>in</small>' : DASH; };
    var cell = function (l, v) { return '<div><dt>' + l + '</dt><dd>' + v + '</dd></div>'; };
    return '<article class="card rainc station-rain">' + hd('rain', 'Rainfall', '<a href="#climate">History</a>') + '<div class="rain-event rain-summary-pair"><div class="rain-day"><p class="lbl">Rain today</p><p class="big num">' + amt(t.rain) + '</p></div><div class="rain-storm"><p class="lbl">' + (active ? 'Current storm total' : e ? 'Last event · ' + C.fmt(e.start, { month: 'short', day: 'numeric' }) : 'No event recorded') + '</p><p class="big num">' + (e ? amt(e.total) : DASH) + '</p></div></div><div class="rain-hour-head"><p class="rain-subheading">Rain by hour today</p><a class="rain-graphs" href="#graphs">Rain graphs <span aria-hidden="true">›</span></a></div>' + hourly() + '<dl class="cells">' + cell('This week', amt(sum(P[2].days))) + cell('This month', amt(sum(P[3].days))) + cell('Water year', amt(sum(span(waterYear(today), today)))) + cell('Calendar ' + today.slice(0, 4), amt(sum(P[4].days))) + '</dl></article>';
  }
  function instruments(c) {
    var t = days()[days().length - 1], calm = ok(c.wind) && c.wind === 0, e0 = I.sunElevation(c.t || nowMin()), U = function (v, u) { return v + '<small>' + u + '</small>'; };
    var F = function (v) { return Math.max(0, Math.min(1, v / 1100)); }, pt = function (f, r) { var a = Math.PI * (1 - f); return (80 + r * Math.cos(a)).toFixed(1) + ' ' + (82 - r * Math.sin(a)).toFixed(1); };
    var sun = '<div class="sun"><svg viewBox="0 0 160 90" role="img" aria-label="Solar radiation on a scale of 0 to 1100 watts per square metre"><defs><linearGradient id="sg" gradientUnits="userSpaceOnUse" x1="10" y1="0" x2="150" y2="0"><stop offset="0" stop-color="#b56a1c"/><stop offset=".55" stop-color="' + COL.solar + '"/><stop offset="1" stop-color="#f3cb74"/></linearGradient></defs><path d="M12 82A68 68 0 0 1 148 82" fill="none" class="tr" stroke-width="6" stroke-linecap="round"/>' + (ok(c.solar) && c.solar > 5 ? '<path d="M12 82A68 68 0 0 1 ' + pt(F(c.solar), 68) + '" fill="none" stroke="url(#sg)" stroke-width="6" stroke-linecap="round"/>' : '') + (ok(t.solar) && t.solar > 0 ? '<path class="mx" d="M' + pt(F(t.solar), 62) + 'L' + pt(F(t.solar), 74) + '" stroke-width="1.8" stroke-linecap="round"/>' : '') + '</svg><div class="mid"><p class="big num">' + n(c.solar, 0) + '<small>W/m²</small></p></div></div>';
    return '<div class="inst"><article class="card">' + hd('wind', 'Wind') + '<p class="big num">' + windN(c.wind, c.fine ? 1 : 0) + '<small>' + windU() + '</small></p><p class="lbl">' + (calm ? 'Calm' : ok(c.dir) ? 'From ' + C.compass(c.dir) + ', ' + Math.round(c.dir) + '°' : 'Direction not reported') + '</p>' + dial(c) + kv([['Gust now', ok(c.gust) ? U(windN(c.gust, c.fine ? 1 : 0), windU()) : DASH], ['Max gust', ok(t.gust) ? U(windN(t.gust, t.full ? 1 : 0), windU()) : DASH]]) + '</article>' +
      '<article class="card">' + hd('solar', 'Solar') + sun + '<p class="lbl sunl">' + (ok(c.solar) ? (e0 < 0 ? 'Sun is down' : (solarPct(c.solar, c.t) == null ? 'Sun is low' : solarPct(c.solar, c.t) + '% of clear sky')) : 'Not reported') + '</p>' + kv([['Max today', ok(t.solar) ? U(Math.round(t.solar), 'W/m²') : DASH], ['UV index', n(c.uv, 0)], ['Max UV', n(t.uv, 0)]]) + '</article></div>';
  }
  var inch = function (v) { return ok(v) ? v.toFixed(2) + ' in' : DASH; };

  /* ---- views ---- */
  function monthsOf(year) { return Array.from({ length: 12 }, function (_, i) { var m = year + '-' + String(i + 1).padStart(2, '0'), l = days().filter(function (d) { return d.d.slice(0, 7) === m; }); return { m: m, v: l.length ? sum(l) : null, label: dname(m + '-15', { month: 'short' }).slice(0, 3), title: dname(m + '-15', { month: 'long', year: 'numeric' }), hi: m === dayKey(nowMin()).slice(0, 7) }; }); }
  function stationExplore() {
    return '<article class="card station-explore">' + hd('records', 'Explore the station') + '<div class="station-links">' + [
      ['graphs', 'Graphs', 'Temperature, moisture, wind, pressure, rain and solar'],
      ['records', 'Records', 'Daily and longer-period extremes and totals'],
      ['climate', 'Climate', 'Rainfall history, events and Moraga’s microclimate']
    ].map(function (x) { return '<a href="#' + x[0] + '"><span><b>' + x[1] + '</b><small>' + x[2] + '</small></span><span aria-hidden="true">›</span></a>'; }).join('') + '</div></article>';
  }
  function vOverview() {
    var c = current(); if (!c) return '<div class="empty">The station’s readings could not be loaded. Use the refresh button to try again.</div>';
    var discussion = brief();
    return hero(c) + '<div class="station-core' + (discussion ? '' : ' station-core-single') + '">' + rainfall() + discussion + '</div>' + instruments(c) + stationExplore();
  }
  var NAME = { temp: 'Temperature', dew: 'Dew point', feels: 'Feels like', rh: 'Relative humidity', press: 'Pressure', wind: 'Wind speed', gust: 'Gust' };
  function key(l) { return '<div class="key">' + l.map(function (k) { return '<span><i class="' + ((k === 'feels' || k === 'rh') ? 'd' : k === 'gust' ? 'b' : '') + '" style="border-color:' + COL[k] + (k === 'gust' ? ';background:' + COL.gust : '') + '"></i>' + NAME[k] + '</span>'; }).join('') + '</div>'; }
  // The day a record was set, as mm/dd; all-time records need the year too.
  function onDay(d, p) { return d.slice(5, 7) + '/' + d.slice(8) + (p.name === 'All time' ? '/' + d.slice(2, 4) : ''); }
  function ranges(P) {
    var all = P.reduce(function (a, p) { return a.concat(p.days); }, []), H = top(all, 'hi'), L = top(all, 'lo', true); if (!H || !L) return '<div class="empty">No archive history is available.</div>'; var lo = Math.floor(L.lo / 10) * 10, hi = Math.ceil(H.hi / 10) * 10, W = hi - lo;
    return '<div class="ranges temps" style="--ramp:' + ramp(lo, hi) + '">' + P.map(function (p, i) { var h = top(p.days, 'hi'), l = top(p.days, 'lo', true), on = function (d) { return i < 2 ? '' : '<small>' + onDay(d.d, p) + '</small>'; }; if (!h || !l) return '<div><span>' + p.name + '</span><span class="num">' + DASH + '</span><span class="bar"></span><span class="num">' + DASH + '</span></div>'; var a = (l.lo - lo) / W * 100, w = (h.hi - l.lo) / W * 100; return '<div><span>' + p.name + '</span><span class="num" style="color:' + tempColor(l.lo) + '">' + deg(l.lo) + on(l) + '</span><span class="bar"><i style="left:' + a + '%;width:' + w + '%;--w:' + 1e4 / w + '%;--x:' + (w > 99 ? 0 : a / (100 - w) * 100) + '%"></i></span><span class="num" style="color:' + tempColor(h.hi) + '">' + deg(h.hi) + on(h) + '</span></div>'; }).join('') + '</div>';
  }
  var PER = [['24h', '24 h', 1], ['3d', '3 days', 3], ['7d', '7 days', 7], ['30d', '30 days', 30], ['all', 'All', 0]];
  function win(p) { var end = S.rows.length ? Math.max(S.rows[S.rows.length - 1].t, nowMin() - 1440) : nowMin(), d = PER.find(function (x) { return x[0] === p; }) || PER[0], long = d[2] === 0 || d[2] > 8, rows = long ? S.hourly.concat(S.rows.filter(function (r) { return !S.hourly.length || r.t > S.hourly[S.hourly.length - 1].t + 59; })) : S.rows; return { rows: rows, t1: end, t0: d[2] ? end - d[2] * 1440 : (S.hourly.length ? S.hourly[0].t : end - 1440), step: long ? 60 : 10, long: long }; }
  /* Graphs: five instrument groups, one shared period. A group's selector changes its chart and its figures, never its size. */
  var GROUPS = {
    th: { icon: 'temp', title: 'Temp, RH, & DP', tabs: [['temp', 'Temp'], ['rh', 'RH'], ['dew', 'DP']] },
    wind: { icon: 'wind', title: 'Wind', tabs: [['speed', 'Speed & gusts'], ['dir', 'Direction'], ['rose', 'Wind rose']] },
    press: { icon: 'press', title: 'Barometric Pressure', tabs: [['press', 'Pressure']] },
    rain: { icon: 'rain', title: 'Precipitation', tabs: [['rate', 'Rain rate'], ['accum', 'Accumulation'], ['daily', 'Daily totals']] },
    sun: { icon: 'solar', title: 'Solar & UV', tabs: [['solar', 'Solar radiation'], ['uv', 'UV index']] }
  };
  function shown(g) { var t = GROUPS[g].tabs, v = set.show && set.show[g]; return t.some(function (x) { return x[0] === v; }) ? v : t[0][0]; }
  // The temperature/moisture graph is a multi-select; use a new settings key so
  // legacy exclusive selectors do not silently add a second trace after upgrade.
  function thShown() {
    var a = set.show && set.show.thSeries, keys = GROUPS.th.tabs.map(function (t) { return t[0]; });
    var selected = Array.isArray(a) ? keys.filter(function (k) { return a.indexOf(k) !== -1; }) : [];
    return selected.length ? selected : ['temp'];
  }
  function thToggle(k) {
    var a = thShown();
    if (!GROUPS.th.tabs.some(function (t) { return t[0] === k; })) return null;
    if (a.indexOf(k) === -1) return a.concat(k);
    return a.length > 1 ? a.filter(function (v) { return v !== k; }) : null;
  }
  function inWindow(W) { return days().filter(function (d) { var m = midnight(d.d); return m + 1440 > W.t0 && m <= W.t1; }); }
  function peakOf(d, k) { var m = S.months[d.d.slice(0, 7)], x = m && m[d.d] ? m[d.d][k] : null; return d.partial && ok(d[k]) ? Math.max(d[k], x || 0) : x; }
  // What a group shows for the chosen measurement: figures, legend, a line about sampling, and the chart.
  function reading(g) {
    var m = shown(g), W = win(set.period);
    // Daily figures reach back to the station's first day; hourly readings only to the start of the archive.
    if (set.period === 'all' && S.daily && (g === 'sun' || g === 'rain' && m === 'daily' || g === 'th' && thShown().join() === 'temp')) W = Object.assign({}, W, { t0: midnight(days()[0].d) });
    var rows = W.rows.filter(function (r) { return r.t >= W.t0 && r.t <= W.t1; }), c = current() || {}, D = inWindow(W), whole = D.filter(function (d) { return !d.partial && midnight(d.d) >= W.t0; }), long = set.period !== '24h';
    var vals = function (k) { return rows.map(function (r) { return r[k]; }).filter(ok); }, max = function (a) { a = a.filter(ok); return a.length ? Math.max.apply(null, a) : null; }, min = function (a) { a = a.filter(ok); return a.length ? Math.min.apply(null, a) : null; };
    var U = function (v, d, u) { return ok(v) ? v.toFixed(d) + (u === '°' ? u : u ? '<small>' + u + '</small>' : '') : DASH; }, dp = S.day ? 1 : 0, total = vals('rain').length ? vals('rain').reduce(function (a, b) { return a + b; }, 0) : null, last = days()[days().length - 1];
    var every = W.long ? 'Hourly means' : S.day ? 'Ten-minute means, five-minute today' : 'Ten-minute means', o = { rows: W.rows, t0: W.t0, t1: W.t1, step: W.step }, x = { note: every };
    // The period's highest and lowest, marked where they happened. A finished day's own high and low outrank the interval means.
    var marks = function (k, dayKeys, d, u, s) {
      return [1, 0].map(function (up) { var best = null, better = function (a, b) { return up ? a > b : a < b; }, pickIn = function (R) { return R.reduce(function (a, r) { return ok(r[k]) && (!a || better(r[k], a[k])) ? r : a; }, null); }, r0 = pickIn(rows); if (!r0) return null; best = { t: r0.t, v: r0[k] };
        if (dayKeys) whole.forEach(function (y) { var v = y[dayKeys[up ? 0 : 1]], m = midnight(y.d); if (ok(v) && better(v, best.v)) { var h = W.long ? null : pickIn(rows.filter(function (r) { return r.t >= m && r.t < m + 1440; })); best = { t: h ? h.t : m + 720, v: v }; } });
        return { t: best.t, v: best.v, up: up, text: best.v.toFixed(d) + u, color: s.tint ? s.tint(best.v) : s.color }; }).filter(Boolean);
    };
    if (g === 'th') {
      var selected = thShown(), k = selected.indexOf('temp') !== -1 ? 'temp' : selected.indexOf('dew') !== -1 ? 'dew' : 'rh',
        unit = k === 'rh' ? '%' : '°', dg = function () { return k === 'rh' ? 0 : 1; },
        hi = max(vals(k).concat(k === 'temp' ? whole.map(function (d) { return d.hi; }) : k === 'rh' ? whole.map(function (d) { return d.rhmax; }) : [])),
        lo = min(vals(k).concat(k === 'temp' ? whole.map(function (d) { return d.lo; }) : k === 'rh' ? whole.map(function (d) { return d.rhmin; }) : [])),
        prefix = selected.length > 1 ? (k === 'temp' ? 'Temp ' : k === 'dew' ? 'DP ' : 'RH ') : '',
        mixed = selected.indexOf('rh') !== -1 && selected.length > 1;
      x.stats = [[prefix ? prefix + 'now' : 'Current', U(c[k], k === 'rh' ? 0 : 1, unit)], [prefix ? prefix + 'max' : 'Maximum', U(hi, dg(hi), unit)], [prefix ? prefix + 'min' : 'Minimum', U(lo, dg(lo), unit)]];
      x.key = selected;
      var series = selected.map(function (v) {
        if (v === 'rh') return { k: 'rh', name: 'Relative humidity', color: COL.rh, range: 1, digits: 0, dash: 1, unit: '%', axis: mixed ? 'right' : 'left' };
        return { k: v, name: NAME[v], color: COL[v], range: 1, unit: '°F' };
      });
      x.draw = { series: series, unit: k === 'rh' ? '%' : '°F', axisUnit: k === 'rh' ? '%' : '°F',
        span: k === 'rh' ? 20 : 10, max: k === 'rh' ? 100 : null, rightAxis: mixed ? { min: 0, max: 100, unit: '%', color: COL.rh } : null,
        label: selected.map(function (v) { return NAME[v]; }).join(', ') };
      x.reads = selected.map(function (v) { return { k: v, name: selected.length > 1 ? NAME[v] : '', color: selected.length > 1 ? COL[v] : '', html: U(c[v], v === 'rh' ? 0 : 1, v === 'rh' ? '%' : '°'), say: function (r) { return U(r[v], v === 'rh' ? 0 : 1, v === 'rh' ? '%' : '°'); } }; });
      series.forEach(function (y) { y.shape = selected.length === 1 ? 'area' : 'line'; if (y.k === 'temp' && selected.length === 1 && typeof tempColor === 'function') y.tint = tempColor; });
      if (selected.length === 1) x.scrub = NAME[k];
      if (selected.length === 1) x.draw.marks = k === 'rh' ? [] : marks(k, k === 'temp' ? ['hi', 'lo'] : null, 1, '°', series[0]);
      // A month or more of temperatures: every day's own high and low.
      if (selected.length === 1 && k === 'temp' && W.long) { x.draw.days = D.filter(function (d) { return ok(d.hi) && ok(d.lo); }).map(function (d) { return { t: midnight(d.d) + 720, hi: d.hi, lo: d.lo }; }); x.reads[0].say = function (r) { return ok(r.hi) ? U(r.lo, 1, '') + '<i>to</i>' + U(r.hi, 1, '°') : DASH; }; }
    }
    if (g === 'wind') {
      x.stats = [['Speed now', U(windV(c.wind), c.fine ? 1 : 0, windU())], ['Direction', ok(c.wind) && c.wind === 0 ? 'Calm' : ok(c.dir) ? C.compass(c.dir) + '<small>' + Math.round(c.dir) + '°</small>' : DASH], ['Gust now', U(windV(c.gust), c.fine ? 1 : 0, windU())], ['Max gust', U(windV(max(vals('gust').concat(whole.map(function (d) { return peakOf(d, 'gust'); })))), dp, windU())]];
      x.key = m === 'speed' ? ['wind', 'gust'] : []; x.note = m === 'speed' ? 'Mean speed ' + (vals('wind').length ? windV(vals('wind').reduce(function (a, b) { return a + b; }, 0) / vals('wind').length).toFixed(1) + ' ' + windU() : 'not available') + '. Gust is the peak in each interval' : m === 'dir' ? 'Where the wind comes from; breaks are calm' : '';
      x.draw = { series: [{ k: 'gust', name: 'Gust', color: COL.gust, bar: 1 }, { k: 'wind', name: 'Wind speed', color: COL.wind }], unit: windU(), zero: 1, span: 8, label: 'Wind speed and gusts', peak: 'gust', type: m };
      if (m === 'speed') {
        x.draw.rows = windRows(W.rows); x.draw.arrows = !W.long; x.draw.series[0].shape = 'veil'; x.draw.series[0].peak = 1; x.draw.series[1].shape = 'line';
        var top1 = x.draw.rows.filter(function (r) { return r.t >= W.t0 && r.t <= W.t1 && ok(r.gust); }).reduce(function (a, r) { return !a || r.gust > a.gust ? r : a; }, null);
        // The console's own daily peak carries the decimal that the archived reading dropped.
        var full = windV(max(vals('gust').concat(whole.map(function (d) { return peakOf(d, 'gust'); })))), same = top1 && full - top1.gust < 1.2;
        if (top1 && top1.gust > 0) x.draw.marks = [{ k: 'gust', t: top1.t, v: same ? full : top1.gust, up: 1, text: (same ? full : top1.gust).toFixed(1) + ' ' + windU(), color: COL.wind }];
      }
      x.reads = [{ k: 'wind', name: 'Wind', color: COL.wind, html: x.stats[0][1], say: function (r) { return U(r.wind, 1, windU()); } }, { k: 'gust', name: 'Gust', color: COL.gust, html: x.stats[2][1], say: function (r) { return U(r.gust, 1, windU()); } }]; x.side = [['Max gust', x.stats[3][1]], ['Direction', x.stats[1][1]]];
    }
    if (g === 'press') {
      var a = rows.filter(function (r) { return ok(r.press); }), ch = a.length > 1 ? a[a.length - 1].press - a[0].press : null, tn = tendency();
      x.stats = [['Current', U(c.press, 2, 'inHg')], ['Change', ok(ch) ? sgn(Math.round(ch * 100) / 100, 2) + '<small>inHg</small>' : DASH], ['Tendency, 3 h', ok(tn) ? (Math.abs(tn) < 0.02 ? 'Steady' : tn > 0 ? '↑ Rising' : '↓ Falling') : DASH]]; x.key = ['press'];
      x.draw = { series: [{ k: 'press', name: 'Pressure', color: COL.press, area: 1, range: 1, digits: 2 }], unit: 'inHg', span: 0.3, label: 'Barometric pressure' };
      x.draw.series[0].shape = 'area'; x.draw.marks = marks('press', null, 2, '', x.draw.series[0]); x.scrub = NAME.press; x.reads = [{ k: 'press', html: x.stats[0][1], say: function (r) { return U(r.press, 2, 'inHg'); } }];
    }
    if (g === 'rain') {
      var wet = D.filter(function (d) { return ok(d.rain); }), dt = sum(D), best = top(D, 'rain');
      x.key = []; x.note = m === 'rate' ? (W.long ? 'Highest rate in each hour' : 'Highest rate in each interval') : m === 'accum' ? 'Rain added up from the start of the period' : 'Whole days, midnight to midnight; today is still counting';
      x.stats = m === 'rate' ? [['Rate now', U(c.rate, 2, 'in/hr')], ['Maximum rate', U(max(vals('rate')), 2, 'in/hr')], ['Period total', U(total, 2, 'in')]] : m === 'accum' ? [['Period total', U(total, 2, 'in')], ['Maximum rate', U(max(vals('rate')), 2, 'in/hr')]] : [['Total, ' + D.length + ' days', U(dt, 2, 'in')], ['Wettest day', best && best.rain > 0 ? best.rain.toFixed(2) + '<small>' + dname(best.d) + '</small>' : 'None'], ['Days with rain', String(wet.filter(function (d) { return d.rain > 0; }).length)]];
      if (m === 'accum') { var s = 0; o.rows = rows.map(function (r) { if (ok(r.rain)) s += r.rain; return { t: r.t, acc: ok(r.rain) ? s : null }; }); }
      x.draw = m === 'rate' ? { series: [{ k: 'rate', name: 'Rain rate', color: COL.rain, bar: 1, digits: 2 }], unit: 'in/hr', zero: 1, span: 0.2, label: 'Rain rate' } : m === 'accum' ? { series: [{ k: 'acc', name: 'Accumulated', color: COL.rain, area: 1, digits: 2 }], unit: 'in', zero: 1, span: 0.2, label: 'Accumulated rain' }
        : daily(D, D.map(function (d) { return d.rain; }), 1, { label: 'Daily rain totals', unit: 'in', span: 0.5 }, { name: 'Rain', color: COL.rain, digits: 2 });
      if (m !== 'daily') { var y = x.draw.series[0]; y.shape = 'area'; if (m === 'rate') { y.peak = 1; x.draw.marks = marks('rate', null, 2, ' in/hr', { color: COL.rain }).filter(function (z) { return z.up && z.v > 0; }); } }
      x.scrub = { rate: 'Rain rate', accum: 'Total so far', daily: D.length > 92 ? 'Weekly total' : 'Daily total' }[m]; x.reads = [{ k: m, html: x.stats[0][1], say: function (r) { return m === 'daily' ? U(r.v, 2, 'in') : U(r[m === 'rate' ? 'rate' : 'acc'], 2, m === 'rate' ? 'in/hr' : 'in'); } }];
      if (m === 'daily' && D.length > 92) x.foot = 'Weekly totals';
    }
    if (g === 'sun') {
      var uv = m === 'uv', u = uv ? '' : 'W/m²', list = D.map(function (d) { return { d: d, v: peakOf(d, m) }; }), pk = list.reduce(function (a, b) { return ok(b.v) && (!a || b.v > a.v) ? b : a; }, null), t = midnight(dayKey(nowMin()));
      x.stats = [['Current', U(c[m], 0, u)], ['Max today', U(last[m], 0, u)]]; if (long) x.stats.push(['Period max', pk ? U(pk.v, 0, u) : DASH]); else if (!uv) x.stats.push(['Of clear sky', solarPct(c.solar, c.t) == null ? DASH : solarPct(c.solar, c.t) + '<small>%</small>']);
      x.key = []; x.note = long ? 'Highest reading each day' : 'Today, five-minute readings'; x.wait = long && !!S.day && !list.some(function (y) { return !y.d.partial && ok(y.v); }) && !S.monthsDone;
      x.draw = long ? daily(D, list.map(function (y) { return y.v; }), 0, { label: uv ? 'Daily maximum UV index' : 'Daily maximum solar radiation', unit: u, span: uv ? 5 : 200 }, { name: uv ? 'Max UV index' : 'Max solar', color: COL.solar, tint: uv ? uvColor : null, digits: 0 })
        : { rows: S.day ? S.rows.filter(function (r) { return r.t >= t; }) : [], t0: t + 300, t1: t + 1260, step: 5, zero: 1, span: uv ? 5 : 200, peak: uv ? null : m, label: uv ? 'UV index today' : 'Solar radiation today', unit: u, series: [{ k: m, name: uv ? 'UV index' : 'Solar', color: COL.solar, area: 1, digits: 0 }], none: 'Appears when the live station feed is connected.' };
      if (!long) {
        var q = x.draw.series[0]; q.shape = 'area'; if (uv) q.tint = uvColor; else x.draw.guide = { f: I.clearSky, text: 'Clear sky', color: COL.solar };
        var pr = x.draw.rows.reduce(function (a, r) { return ok(r[m]) && (!a || r[m] > a[m]) ? r : a; }, null); if (pr && pr[m] > 0) x.draw.marks = [{ t: pr.t, v: pr[m], up: 1, text: pr[m].toFixed(0) + (uv ? '' : ' W/m²'), color: uv ? uvColor(pr[m]) : COL.solar }];
      } else if (D.length > 92) x.foot = 'Highest reading each week';
      x.scrub = long ? (D.length > 92 ? 'Weekly high' : 'Daily high') : uv ? 'UV index' : 'Solar radiation'; x.reads = [{ k: m, html: x.stats[0][1], say: function (r) { return U(long ? r.v : r[m], 0, u); } }];
    }
    if (W.long && !x.draw.type && x.draw.series && x.draw.series.some(function (y) { return y.range; }) && set.period === 'all') x.note += '; the shaded band spans each group of hours';
    if (set.period === 'all' && S.daily) x.note += (x.note ? '. ' : '') + 'Archive begins ' + dname(S.daily.archive_from);
    if (long && !S.hourly && g !== 'sun') x.note += '. Older readings could not be loaded';
    if (c.stale) x.stats.forEach(function (y) { y[0] = y[0].replace('Current', 'Last').replace(/^(Speed|Gust|Rate|Temp|DP|RH) now$/, function (z, w) { return 'Last ' + w.toLowerCase(); }); });
    if (!x.side) x.side = g === 'th' && x.reads.length > 1 ? [] : x.stats.slice(1); x.side = x.side.map(function (y) { return [y[0].replace('Maximum rate', 'Max rate').replace('Maximum', 'High').replace('Minimum', 'Low').replace('Tendency, 3 h', '3-hour trend'), y[1]]; });
    x.draw = Object.assign(o, x.draw); return x;
  }
  // One figure a day as a line; beyond about three months, one a week: rain adds up, light keeps its highest.
  function daily(D, v, add, o, s) {
    var week = D.length > 92, R = [], w = null, name = function (d, y) { return dname(d, y ? { month: 'short', day: 'numeric', year: 'numeric' } : { weekday: 'short', month: 'short', day: 'numeric' }); };
    D.forEach(function (d, i) {
      if (!week) { R.push({ t: midnight(d.d) + 720, v: v[i], title: name(d.d) + (d.partial ? ', so far' : '') }); return; }
      var k = addDays(d.d, -new Date(d.d + 'T12:00:00Z').getUTCDay()); if (!w || w.k !== k) R.push(w = { k: k, t: midnight(k) + 5040, v: null, title: 'Week of ' + name(k, 1) });
      if (ok(v[i])) w.v = w.v == null ? v[i] : add ? w.v + v[i] : Math.max(w.v, v[i]);
    });
    while (R.length > 2 && !ok(R[0].v)) R.shift();
    var few = D.length <= 8, t0 = week ? R[0].t : R[0].t - 720, t1 = week ? R[R.length - 1].t : midnight(D[D.length - 1].d) + 1440, best = R.reduce(function (a, r) { return ok(r.v) && (!a || r.v > a.v) ? r : a; }, null);
    return Object.assign({ rows: R, t0: t0, t1: t1, step: week ? 10080 : 1440, daily: 1, zero: 1, values: few, series: [Object.assign({ k: 'v', shape: 'area' }, s)],
      marks: few || !best || !(best.v > 0) ? [] : [{ k: 'v', t: best.t, v: best.v, up: 1, text: best.v.toFixed(s.digits), color: s.tint ? s.tint(best.v) : s.color }] }, o);
  }
  // The standard UV index colours: low, moderate, high, very high, extreme.
  function uvColor(v) { var S = [[0, [72, 187, 120]], [3, [235, 200, 60]], [6, [240, 145, 50]], [8, [226, 75, 70]], [11, [155, 95, 215]]], i = 1; while (i < 4 && v > S[i][0]) i++; var a = S[i - 1], b = S[i], f = Math.max(0, Math.min(1, (v - a[0]) / (b[0] - a[0]))); return 'rgb(' + a[1].map(function (c, k) { return Math.round(c + (b[1][k] - c) * f); }).join(',') + ')'; }
  // The card's headline: what the station reads now, or the moment under the reader's finger.
  function headline(x, r, at) {
    var one = x.reads.length === 1, last = /^Last/.test(x.stats[0][0]);
    return x.reads.map(function (y) { return '<div' + (one ? '' : ' class="of"') + '><span' + (r ? ' class="at"' : '') + '>' + (y.name ? '<i style="background:' + y.color + '"></i>' + y.name : r ? (x.scrub || at) : x.stats[0][0].replace(/^Current$/, 'Now')) + (last && y.name && !r ? ', last' : '') + '</span><b>' + (r ? y.say(r) : y.html) + '</b></div>'; }).join('');
  }
  function groupBody(g) {
    var G = GROUPS[g], x = reading(g), on = shown(g), multi = g === 'th' ? thShown() : null;
    return '<div class="face"><div class="reads n' + x.reads.length + '" data-reads aria-live="off">' + headline(x) + '</div>' + (x.side.length ? '<dl class="side">' + x.side.map(function (y) { return '<div><dt>' + y[0] + '</dt><dd>' + y[1] + '</dd></div>'; }).join('') + '</dl>' : '') + '</div>' +
      (G.tabs.length > 1 ? '<div class="seg pick" role="group" aria-label="' + G.title.replace('&', 'and') + (multi ? ' series' : '') + '">' + G.tabs.map(function (y) { var pressed = multi ? multi.indexOf(y[0]) !== -1 : y[0] === on; return '<button data-g="' + g + '" data-m="' + y[0] + '" aria-pressed="' + pressed + '"' + (multi ? ' aria-label="' + NAME[y[0]] + '"' + (pressed && multi.length === 1 ? ' aria-disabled="true"' : '') : '') + '>' + y[1].replace('&', '&amp;') + '</button>'; }).join('') + '</div>' : '') +
      '<div class="slot' + (on === 'rose' || on === 'dir' ? ' in' : '') + '"><div data-slot></div></div>' + (on === 'rose' || on === 'dir' || x.foot ? '<div class="gf">' + (on === 'rose' ? C.roseKey() : '') + '<p class="cap" data-note>' + (x.foot || x.note) + '</p></div>' : '');
  }
  function drawGroup(card) {
    var g = card.dataset.group, x = reading(g), el = card.querySelector('[data-slot]'), h = el.parentNode.clientHeight, note = card.querySelector('[data-note]'), box = card.querySelector('[data-reads]');
    x.draw.h = h; x.draw.sun = I.sunElevation; x.draw.live = 1; x.draw.onScrub = function (r, at) { box.innerHTML = headline(x, r, at); };
    if (x.wait) C.empty(el, 'Loading daily peaks…'); else if (x.draw.type === 'dir') C.direction(el, x.draw); else if (x.draw.type === 'rose') { var say = C.rose(el, x.draw); if (say) note.textContent = say; } else C.stage(el, x.draw);
    card.querySelectorAll('[data-g]').forEach(function (b) { b.onclick = function () { set.show = set.show || {}; if (g === 'th') { var next = thToggle(b.dataset.m); if (!next) return; set.show.thSeries = next; } else { if (shown(g) === b.dataset.m) return; set.show[g] = b.dataset.m; } save(); var body = card.querySelector('.gb'); body.innerHTML = groupBody(g); drawGroup(card); body.classList.remove('swap'); void body.offsetWidth; body.classList.add('swap'); var f = body.querySelector('[data-m="' + b.dataset.m + '"]'); if (f) f.focus({ preventScroll: true }); }; });
  }
  function vGraphs() {
    if (!S.rows.length) return '<div class="empty">The station’s readings could not be loaded. Use the refresh button to try again.</div>';
    var times = PER.map(function (x) { return '<button data-p="' + x[0] + '" aria-pressed="' + (x[0] === set.period) + '">' + x[1] + '</button>'; }).join('');
    return '<div class="range"><div class="seg" role="group" aria-label="Time range for every graph">' + times + '</div></div><div class="groups">' +
      Object.keys(GROUPS).map(function (g) { var full = S.full === g, t = GROUPS[g].title.replace('&', '&amp;'); return '<article class="card group' + (full ? ' full' : '') + '" data-group="' + g + '"' + (full ? ' role="dialog" aria-modal="true" aria-label="' + t + '"' : '') + '>' + hd(GROUPS[g].icon, t).replace(/<\/div>$/, '<button class="grow" data-full="' + g + '" aria-label="' + (full ? 'Close full screen' : 'Full screen') + '">' + (full ? '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>' : '<svg viewBox="0 0 24 24"><path d="M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7"/></svg>') + '</button></div>') + (full ? '<div class="seg times" role="group" aria-label="Time range">' + times + '</div>' : '') + '<div class="gb">' + groupBody(g) + '</div></article>'; }).join('') + '</div>';
  }
  function setFull(g) { S.full = g; render(); var b = document.querySelector('[data-full]' + (g ? '[data-full="' + g + '"]' : '')); if (b) b.focus({ preventScroll: true }); }
  function draw(root) {
    root.querySelectorAll('[data-group]').forEach(drawGroup);
    root.querySelectorAll('[data-c]').forEach(function (el) {
      var k = el.dataset.c, small = !!el.dataset.s, W = win('24h'), o = { rows: W.rows, t0: W.t0, t1: W.t1, step: W.step, compact: small, h: small ? 132 : 216 };
      var L = function (series, extra) { C.lines(el, Object.assign(o, { series: series }, extra)); };
      if (k === 'temp') L([{ k: 'temp', name: 'Temperature', color: COL.temp }, { k: 'dew', name: 'Dew point', color: COL.dew }, { k: 'feels', name: 'Feels like', color: COL.feels, dash: 1 }], { unit: '°F', span: 10, label: 'Temperature, dew point and feels-like temperature' });
      if (k === 'wind') L([{ k: 'gust', name: 'Gust', color: COL.gust, bar: 1 }, { k: 'wind', name: 'Wind speed', color: COL.wind }], { rows: windRows(W.rows), unit: ' ' + windU(), zero: 1, span: 8, label: 'Wind speed and gusts', peak: small ? null : 'gust' });
      if (k === 'press') L([{ k: 'press', name: 'Pressure', color: COL.press, area: 1, digits: 2 }], { unit: ' inHg', span: 0.12, label: 'Barometric pressure' });
      if (k === 'rh') L([{ k: 'rh', name: 'Humidity', color: COL.rh, area: 1, digits: 0 }], { unit: '%', span: 20, max: 100, label: 'Relative humidity' });
      if (k === 'months') C.bars(el, { h: 190, label: 'Rain by month', color: COL.rain, values: true, items: monthsOf(dayKey(nowMin()).slice(0, 4)), labelWidth: 26 });
      if (k === 'months2') { var all = {}; days().forEach(function (d) { (all[d.d.slice(0, 7)] = all[d.d.slice(0, 7)] || []).push(d); }); var now = dayKey(nowMin()).slice(0, 7); C.bars(el, { h: 230, label: 'Monthly rain totals', color: COL.rain, values: true, labelWidth: 26, items: Object.keys(all).slice(-24).map(function (m) { return { label: dname(m + '-15', { month: 'short' }).slice(0, 3), title: dname(m + '-15', { month: 'long', year: 'numeric' }), v: sum(all[m]), hi: m === now }; }) }); }
      if (k === 'daily') { var d = days().slice(-45); C.bars(el, { h: 190, label: 'Daily rain, last 45 days', color: COL.rain, labelWidth: 48, items: d.map(function (x) { return { label: dname(x.d), title: dname(x.d, { weekday: 'short', month: 'short', day: 'numeric' }), v: x.rain }; }) }); }
      if (k === 'weekly') { var wks = {}; days().slice(-91).forEach(function (x) { var w = addDays(x.d, -new Date(x.d + 'T12:00:00Z').getUTCDay()); (wks[w] = wks[w] || []).push(x); }); C.bars(el, { h: 190, label: 'Weekly rain', color: COL.rain, labelWidth: 48, items: Object.keys(wks).slice(-12).map(function (w) { return { label: dname(w), title: 'Week of ' + dname(w), v: sum(wks[w]) }; }) }); }
      if (k === 'season') { var a = 0, tday = dayKey(nowMin()), wy = waterYear(tday), py = (+wy.slice(0, 4) - 1) + '-10-01', cur = span(wy, tday); C.lines(el, { rows: cur.map(function (x) { if (ok(x.rain)) a += x.rain; return { t: midnight(x.d) + 720, acc: a }; }), t0: midnight(wy), t1: midnight(tday) + 1440, step: 1440, h: window.innerWidth >= 900 ? 385 : 200, zero: 1, span: 1, unit: ' in', label: 'Water year accumulation', series: [{ k: 'acc', name: 'Since Oct 1', color: COL.rain, area: 1, digits: 2 }] }); }
      if (k === 'hilo') { C.lines(el, { rows: days().map(function (x) { return { t: midnight(x.d) + 720, hi: x.hi, lo: x.lo }; }), t0: midnight(days()[0].d), t1: midnight(days()[days().length - 1].d) + 1440, step: 1440, h: 230, unit: '°F', label: 'Daily high and low temperature', series: [{ k: 'hi', name: 'High', color: COL.solar }, { k: 'lo', name: 'Low', color: COL.temp }] }); }
    });
  }
  // Rain totals run from hundredths in a day to tens of inches in a year, so the bars use a square-root scale, with its inches
  // marked underneath. Blue to light green: rain's own colours, so the card is not read as a second temperature chart.
  var RAINC = [[0, [74, 134, 236]], [2, [48, 154, 214]], [7, [38, 184, 150]], [18, [88, 214, 120]], [40, [184, 242, 130]]];
  function rainTone(v) {
    var i = 1; while (i < RAINC.length - 1 && v > RAINC[i][0]) i++;
    var a = RAINC[i - 1], b = RAINC[i], f = Math.max(0, Math.min(1, (v - a[0]) / (b[0] - a[0]))), dim = document.documentElement.dataset.theme === 'light' ? 0.64 : 1;
    return 'rgb(' + a[1].map(function (c, k) { return Math.round((c + (b[1][k] - c) * f) * dim); }).join(',') + ')';
  }
  function rainRanges(P) {
    var T = P.map(function (p) { return sum(p.days); }), most = Math.max.apply(null, T.filter(ok).concat(1)), full = [1, 2, 5, 10, 15, 20, 30, 40, 50, 60, 80, 100].find(function (v) { return v >= most; }) || most, at = function (v) { return Math.sqrt(v / full) * 100; }, o = [];
    for (var i = 0; i <= 24; i++) o.push(rainTone(full * i * i / 576) + ' ' + +(i / 24 * 100).toFixed(2) + '%');
    var ticks = [full]; [30, 20, 10, 5, 2, 1, 0].forEach(function (v) { if (v < full && at(ticks[ticks.length - 1]) - at(v) >= 15) ticks.push(v); }); if (ticks.indexOf(0) === -1) ticks[ticks.length - 1] = 0;
    return '<div class="ranges rains" style="--ramp:linear-gradient(90deg,' + o.join(',') + ')">' + P.map(function (p, i) {
      var v = T[i], w = ok(v) && v > 0 ? Math.max(2, at(v)) : 0;
      return '<div><span>' + p.name + (p.sub ? '<small>' + p.sub + '</small>' : '') + '</span><span class="bar">' + (w ? '<i style="left:0;width:' + w + '%;--w:' + 1e4 / w + '%;--x:0"></i>' : '') + '</span><span class="num"' + (v > 0 ? ' style="color:' + rainTone(v) + '"' : '') + '>' + n(v, 2) + '</span></div>'; }).join('') +
      '<div class="axis" aria-hidden="true"><span></span><span>' + ticks.map(function (v) { return '<i style="left:' + at(v) + '%">' + v + '</i>'; }).join('') + '</span><span></span></div></div>';
  }
  // The rainiest water year (October to September) on record. It is named by both years, like 2025–26.
  function rainiestYear() {
    var Y = {}; days().forEach(function (d) { var w = waterYear(d.d); (Y[w] = Y[w] || []).push(d); });
    var k = Object.keys(Y).sort().reduce(function (a, b) { return a && (sum(Y[a]) || 0) >= (sum(Y[b]) || 0) ? a : b; }, null), y = +k.slice(0, 4);
    return { name: 'All time', sub: y + '–' + String(y + 1).slice(2), days: Y[k] };
  }
  function rainPeriods(P) {
    var t = dayKey(nowMin()), R = P.concat([{ name: 'Since Oct 1', days: span(waterYear(t), t) }, rainiestYear()]);
    return '<article class="card">' + hd('rain', 'Rainfall by period', 'in') + rainRanges(R) + '<div class="scroll"><table class="tight" style="margin-top:10px"><thead><tr><th>Period</th><th>Rainy days</th><th>Wettest on</th><th>Amount</th></tr></thead><tbody>' + R.slice(2).map(function (p) {
      var w = top(p.days, 'rain'), wet = w && w.rain > 0; return '<tr><td>' + (p.sub || p.name) + '</td><td>' + p.days.filter(function (d) { return d.rain >= 0.01; }).length + '</td><td>' + (wet ? onDay(w.d, {}) : DASH) + '</td><td>' + (wet ? w.rain.toFixed(2) : DASH) + '</td></tr>'; }).join('') + '</tbody></table></div></article>';
  }
  // The darkest finished day: the one whose strongest light was the weakest. Today is left out until it is over.
  function dimmest(list) {
    var t = dayKey(nowMin());
    return list.reduce(function (a, d) { var v = d.d < t ? peakOf(d, 'solar') : null; return ok(v) && v > 0 && (!a || v < a.v) ? { d: d.d, v: v } : a; }, null);
  }
  function vRecords() {
    if (!S.daily) return '<div class="empty">The station’s history could not be loaded.</div>';
    var P = periods(), today = dayKey(nowMin()), first = days()[0].d, all = { name: 'All time', from: first, to: today, days: days() };
    var ext = function (p, k) { // station peaks from the daily summaries where loaded, else the sampled archive
      var best = null; p.days.forEach(function (d) { var m = S.months[d.d.slice(0, 7)], x = m && m[d.d] ? m[d.d][k] : null, v = d.partial && ok(d[k]) ? Math.max(d[k], x || 0) : ok(x) ? x : k === 'gust' ? d.gust : null, est = !ok(x) && !(d.partial && d.full); if (ok(v) && (!best || v > best.v)) best = { v: v, d: d.d, est: est }; }); return best; };
    var hot = top(all.days, 'hi'), cold = top(all.days, 'lo', true), wet = top(all.days, 'rain'), g = ext(all, 'gust'), have = Object.keys(S.months).length;
    return '<article class="card">' + hd('records', 'Station extremes', dname(first, { month: 'short', year: 'numeric' }) + ' to today') + '<div class="facts ext">' + [['Highest temperature', hot, 'hi', '°F', 1], ['Lowest temperature', cold, 'lo', '°F', 1], ['Wettest day', wet, 'rain', ' in', 2]].map(function (x) { return '<div>' + x[0] + '<b>' + (x[1] ? x[1][x[2]].toFixed(x[4]) + x[3] : DASH) + '</b>' + (x[1] ? dname(x[1].d, { month: 'short', day: 'numeric', year: 'numeric' }) : '') + '</div>'; }).join('') + '<div>Peak gust<b>' + (g ? windN(g.v, have ? 1 : 0) + ' ' + windU() : DASH) + '</b>' + (g ? dname(g.d, { month: 'short', day: 'numeric', year: 'numeric' }) : '') + '</div></div></article>' +
      '<div class="pair"><article class="card">' + hd('temp', 'Temperature range by period', '°F') + ranges(P.concat([all])) + '</article>' + rainPeriods(P) + '</div>' +
      '<article class="card">' + hd('station', 'Wind and sunlight by period') + '<div class="scroll"><table class="peaks tight"><thead><tr><th>Period</th><th>Gust<br>' + windU() + '</th><th>High light<br>W/m²</th><th>Low light<br>W/m²</th><th>UV<br>peak</th></tr></thead><tbody>' + P.map(function (p, i) {
        // Today and Yesterday are single days, so their dates and a lowest would only repeat the row.
        var one = i < 2, td = function (b, v) { return '<td>' + (b ? v + (one ? '' : '<small>' + onDay(b.d, p) + '</small>') : DASH) + '</td>'; }, whole = function (k) { var b = ext(p, k); return td(b, b && b.v.toFixed(0)); }, g = ext(p, 'gust'), low = one ? null : dimmest(p.days);
        return '<tr><td>' + p.name + '</td>' + td(g, g && windN(g.v, have ? 1 : 0)) + whole('solar') + td(low, low && low.v.toFixed(0)) + whole('uv') + '</tr>'; }).join('') + '</tbody></table></div>' + (have ? '' : '<p class="note">Gusts here come from archive samples that began ' + dname(S.daily.archive_from, { month: 'short', day: 'numeric' }) + ' and run lower than the console’s true peaks. Light and UV fill in once the live station feed is connected.</p>') + '</article>' +
      '<p class="note">“This year” is the calendar year and weeks start on Sunday.</p>';
  }
  // Written from the station's record and same-day comparisons with other towns. Fixed prose, dated; revise it as the record grows.
  var CLIMATE = [
    ["Marine air and daytime heat","The hills west of Moraga often limit the reach of cool marine air. On October 6, the station reached 102°F while San Francisco’s Outer Sunset, roughly 20 miles away, stayed near 62°F. Across the 14 hottest days of the fall in Moraga, afternoon highs averaged 97°F here, 80°F in downtown Oakland and 68°F in the Outer Sunset."],
    ["Cold-air drainage at night","On clear, calm nights, Moraga’s sheltered valleys lose heat rapidly. Cooler, denser air drains downslope and collects in lower terrain, while the Bay moderates temperatures along the shoreline. After those 97°F afternoons, temperatures fell to around 55°F. On the 16 coldest nights of the fall and winter record, lows averaged 33°F here, 41°F in Oakland and 48°F in the Outer Sunset. Since late September, the typical day-to-night temperature range has been 26°F here, compared with 16°F in downtown Oakland and 10°F in the Outer Sunset."],
    ["Rainfall shaped by terrain","Moist Pacific air can rise as it encounters the East Bay hills, enhancing rainfall in Moraga and nearby communities. A nearby Moraga gauge averages about 27 inches annually, compared with roughly 23 inches in San Francisco and Oakland, 18 inches in Concord and 15 inches in Livermore. These approximate long-term averages illustrate how rainfall declines toward the drier inland valleys."],
    ["Seasonal extremes","Temperatures in the available station record have ranged from 28.2°F to 103.6°F. The dry season included 100 consecutive days without rain, from June 1 through September 8, followed by 3.48 inches on a single November day. Early autumn can bring some of the year’s hottest weather when coastal cooling weakens. Two of the three hottest days in the station record occurred in October."]
  ];
  function synopsis() {
    return '<article class="card synopsis">' + hd('climate', 'The climate here') + '<h3 class="lead">Moraga’s Microclimate</h3><p>Moraga sits between San Francisco Bay and the inland valleys, where the East Bay hills shape its weather. They often limit coastal cooling during warm afternoons, while sheltered valleys collect cold air on clear, calm nights. In winter, moist Pacific storms can produce enhanced rainfall as air rises over the terrain. The result is hot afternoons, cold mornings and comparatively wet winters.</p>' +
      '<details class="more climate-more"><summary>Read full climate profile</summary><div class="secs">' + CLIMATE.map(function (x) { return '<section><h3>' + x[0] + '</h3><p>' + x[1] + '</p></section>'; }).join('') + '</div><p class="note">Station comparisons reflect records summarized in December 2026. Annual rainfall figures refer to approximate local climatology, not this station’s annual totals.</p></details></article>';
  }
  function vClimate() {
    if (!S.daily) return '<div class="empty">The station’s history could not be loaded.</div>';
    var t = dayKey(nowMin()), P = periods(), wy = waterYear(t), ev = events().slice(-8).reverse(), M = {}; days().forEach(function (d) { (M[d.d.slice(0, 7)] = M[d.d.slice(0, 7)] || []).push(d); });
    var f = function (l) { return '<div class="facts">' + l.map(function (x) { return '<div>' + x[0] + '<b>' + x[1] + '</b></div>'; }).join('') + '</div>'; }, av = function (l, k) { l = l.filter(function (d) { return !d.partial; }).map(function (d) { return d[k]; }).filter(ok); return l.length ? (l.reduce(function (a, b) { return a + b; }, 0) / l.length).toFixed(1) : DASH; };
    return synopsis() + '<article class="card">' + hd('rain', 'Rainfall history') + f([[dname(t, { month: 'long' }) + ' so far', inch(sum(P[3].days))], ['Water year since Oct 1', inch(sum(span(wy, t)))], ['Calendar ' + t.slice(0, 4), inch(sum(P[4].days))], ['This week', inch(sum(P[2].days))], ['Today', inch(sum(P[0].days))]]) + '<div data-c="months2"></div></article>' +
      '<div class="grid2"><article class="card">' + hd('rain', 'Daily rain', 'last 45 days') + '<div data-c="daily"></div></article><article class="card">' + hd('rain', 'Weekly rain', 'last 12 weeks') + '<div data-c="weekly"></div></article></div>' +
      '<div class="pair"><article class="card">' + hd('rain', 'Water year accumulation', 'in') + '<div data-c="season"></div></article><article class="card">' + hd('rain', 'Rain events') + '<div class="scroll"><table><thead><tr><th>Began</th><th>Lasted</th><th>Total, in</th><th>Peak, in/hr</th></tr></thead><tbody>' + ev.map(function (e) { var h = (e.end - e.start) / 60; return '<tr><td>' + C.fmt(e.start, { month: 'short', day: 'numeric' }) + ', ' + C.time(e.start) + '</td><td>' + (h < 1 ? 'under 1 h' : Math.round(h) + ' h') + '</td><td>' + e.total.toFixed(2) + '</td><td>' + e.rate.toFixed(2) + '</td></tr>'; }).join('') + '</tbody></table></div><p class="note">An event ends after 12 dry hours. Single bucket tips are left out.</p></article></div>' +
      '<article class="card">' + hd('temp', 'Daily high and low', '°F') + '<div class="key"><span><i style="border-color:' + COL.solar + '"></i>High</span><span><i style="border-color:' + COL.temp + '"></i>Low</span></div><div data-c="hilo"></div></article>' +
      '<article class="card">' + hd('climate', 'Month by month') + '<div class="scroll"><table><thead><tr><th>Month</th><th>Rain, in</th><th>Mean high</th><th>Mean low</th><th>Highest</th><th>Lowest</th></tr></thead><tbody>' + Object.keys(M).reverse().map(function (m) { var l = M[m], h = top(l, 'hi'), c = top(l, 'lo', true); return '<tr><td>' + dname(m + '-15', { month: 'short', year: 'numeric' }) + '</td><td>' + n(sum(l), 2) + '</td><td>' + av(l, 'hi') + '</td><td>' + av(l, 'lo') + '</td><td>' + deg(h && h.hi) + '</td><td>' + deg(c && c.lo) + '</td></tr>'; }).join('') + '</tbody></table></div><p class="note">Station observations since ' + dname(days()[0].d, { month: 'long', year: 'numeric' }) + '. This is one station’s record, not a 30-year climate normal.</p></article>';
  }
  function vAbout() {
    var d = S.daily;
    return '<div class="about"><article class="card">' + hd('station', 'The station') + '<p>KCAMORAG71 is a personal weather station in Moraga, California, at about 650 feet, in the hills between San Francisco Bay and the Diablo Valley. It measures temperature, humidity, wind, pressure, rain, solar radiation and UV.</p></article>' +
      '<article class="card">' + hd('records', 'Where the numbers come from') + '<p><b>Now.</b> The latest reading comes from the site’s own live feed, which reads the station through Xweather and Weather Underground. The page checks every five minutes while it is open.</p><p><b>History.</b> ' + (d ? 'The archive holds ' + d.samples.toLocaleString('en-US') + ' observations since ' + dname(d.archive_from, { month: 'long', day: 'numeric', year: 'numeric' }) + ', about one a minute since mid-October, in whole degrees and whole miles per hour. Daily highs, lows and rain from November 2025 come from an Ambient Weather export.' : 'The archive is not available right now.') + '</p><p><b>Worked out here.</b> Feels-like uses the NWS heat index and wind chill formulas. Rain events and rates come from the archive’s rate readings, scaled so each day matches the gauge total.</p><p><b>Two rain years.</b> The water year runs from October 1, as hydrologists count California’s wet season. The calendar year runs from January 1.</p></article>' +
      '<article class="card">' + hd('pulse', 'The two discussions') + '<p><b>Atmospheric Intelligence</b> uses the station’s own observations and, when fresh and relevant, NOAA MRMS radar and the NWS Bay Area discussion. Rules compare the past one, three, six and 24 hours; past discussions remain station-only. Measured changes are listed beneath it; words such as “suggests” and “consistent with” mark interpretation.</p><p><b>Weather Outlook</b> looks ahead. It weighs several forecast models and ensembles and is kept separate from the station’s own analysis.</p></article>' +
      '<article class="card">' + hd('station', 'Reading the display') + '<div class="states"><div><b>0.00</b><span>The instrument reported zero.</span></div><div><b>—</b><span>No reading. A value outside the sensor’s possible range is treated the same way.</span></div><div><b class="stale">Amber time</b><span>The latest reading is more than ' + STALE + ' minutes old.</span></div><div><b>Broken line</b><span>The station did not report during that part of the graph.</span></div></div></article></div>';
  }

  /* ---- shell ---- */
  var VIEWS = { overview: vOverview, graphs: vGraphs, records: vRecords, climate: vClimate, about: vAbout };
  function view() { var h = location.hash.slice(1); return VIEWS[h] ? h : 'overview'; }
  function status(c) {
    var u = $('updated'); if (!c) { u.className = 'upd stale'; u.innerHTML = '<i class="dot"></i>No data'; return; }
    u.className = 'upd' + (c.stale ? ' stale' : ''); u.innerHTML = '<i class="dot"></i>' + '<span>' + (c.stale ? 'Last reading ' : 'Updated ') + '<br>' + ago(c.t) + ' ' + zone(c.t) + '</span>';
  }
  function render() {
    var v = view(); if (v !== 'graphs') S.full = null; document.documentElement.classList.toggle('gfull', !!S.full);
    var el = $('v-' + v), open = Array.from(el.querySelectorAll('.more')).map(function (d) { return d.open; });
    Object.keys(VIEWS).forEach(function (k) { $('v-' + k).hidden = k !== v; });
    $('tabs').innerHTML = Object.keys(VIEWS).map(function (k) { return '<a href="#' + k + '"' + (k === v ? ' aria-current="page"' : '') + '>' + k[0].toUpperCase() + k.slice(1) + '</a>'; }).join('');
    if (!S.loaded) { el.innerHTML = '<div class="sk" style="height:' + (v === 'overview' ? 348 : 220) + 'px"></div><div class="sk" style="height:220px"></div>'; return; } status(current()); el.innerHTML = VIEWS[v](); if (open.length) el.querySelectorAll('.more').forEach(function (d, i) { d.open = !!open[i]; }); draw(el);
    el.querySelectorAll('[data-full]').forEach(function (b) { b.onclick = function () { setFull(S.full ? null : b.dataset.full); }; });
    el.querySelectorAll('[data-p]').forEach(function (b) { b.onclick = function () { set.period = b.dataset.p; save(); render(); fade(); }; });
    if (v === 'records' || v === 'climate') loadMonths(); if (v === 'graphs' && set.period !== '24h') loadMonths(dayKey(win(set.period).t0));
  }
  function fade() { var el = $('v-' + view()); el.classList.remove('fade'); void el.offsetWidth; el.classList.add('fade'); }
  function save() { try { localStorage.setItem('dwl-station-settings', JSON.stringify(set)); } catch (e) { /* not saved */ } }
  async function loadMonths(from) { // daily peaks from the station's own summaries: one request a month, only for months on show, once per visit
    if (PREVIEW || !S.day) { S.monthsDone = !!S.loaded; return; } S.asked = S.asked || {}; var list = Array.from(new Set(days().filter(function (d) { return !from || d.d >= from; }).map(function (d) { return d.d.slice(0, 7); }))).filter(function (m) { return !S.asked[m]; }); if (!list.length) return; list.forEach(function (m) { S.asked[m] = 1; }); S.monthsDone = false;
    var got = await Promise.all(list.map(function (m) { return quiet(get(API + '/station/month?m=' + m)); })); S.monthsDone = true; got.forEach(function (j) { if (!j || !j.days || !j.days.length) return; var o = {}; j.days.forEach(function (d) { o[d.d] = { hi: clean('temp', d.hi), lo: clean('temp', d.lo), gust: clean('gust', d.gust), solar: clean('solar', d.solar), uv: clean('uv', d.uv) }; }); S.months[j.month] = o; }); S._days = null; if (view() !== 'overview' && view() !== 'about') render();
  }
  var busy = false;
  async function refresh(all) { if (busy) return; busy = true; $('refresh').classList.add('spin'); try { await Promise.all([loadLive(), all || !S.archiveChecked || Date.now() - S.archiveChecked >= 10 * 60000 ? loadArchive() : null, loadRegional()]); S.loaded = true; merge(); render(); } finally { busy = false; $('refresh').classList.remove('spin'); } }
  function dialogs() {
    $('dlg-set').innerHTML = '<h2>Settings</h2><label class="row">Appearance<select id="s-t"><option value="navy">Navy</option><option value="black">Black</option><option value="light">Light</option></select></label><label class="row">Temperature<select data-units-temp><option value="F">°F</option><option value="C">°C</option></select></label><label class="row">Wind<select data-units-wind><option value="mph">mph</option><option value="kt">knots</option></select></label><label class="row">Graphs open on<select id="s-p">' + PER.map(function (x) { return '<option value="' + x[0] + '">' + x[1] + '</option>'; }).join('') + '</select></label><label class="row">24-hour clock<input type="checkbox" id="s-c"></label><label class="row"><span>Refresh automatically<small>Every five minutes while open</small></span><input type="checkbox" id="s-a"></label><h3>More from the site</h3>' + [['hrrr.html', 'RRFS and HRRR', '48-hour short-range models'], ['scorecard.html', 'Forecast scorecard', 'How the forecasts have verified']].map(function (x) { return '<a class="row" href="' + x[0] + '"><span>' + x[1] + '<small>' + x[2] + '</small></span></a>'; }).join('') + '<button class="done">Done</button>';
    if (window.DWLUnits) DWLUnits.bindControls($('dlg-set'));
    $('s-p').value = set.period; $('s-c').checked = set.h24; $('s-a').checked = set.auto;
    $('s-t').onchange = function () { // the same saved choice the Local page uses
      var t = this.value, d = document.documentElement; if (t === 'navy') delete d.dataset.theme; else d.dataset.theme = t; try { if (t === 'navy') localStorage.removeItem('dwl-theme'); else localStorage.setItem('dwl-theme', t); } catch (e) { /* not saved */ }
      document.querySelector('meta[name=theme-color]').setAttribute('content', { navy: '#031a30', black: '#000000', light: '#eef3f8' }[t]); paint(); render(); };
    $('s-p').onchange = function () { set.period = this.value; save(); render(); }; $('s-c').onchange = function () { set.h24 = this.checked; C.set24(set.h24); save(); render(); }; $('s-a').onchange = function () { set.auto = this.checked; save(); };
    ['dlg-set'].forEach(function (d) { var e = $(d); e.onclick = function (x) { if (x.target === e || x.target.closest('.done, a')) e.close(); }; });
    $('settings').onclick = function () { $('s-t').value = document.documentElement.dataset.theme || 'navy'; $('s-p').value = set.period; $('dlg-set').showModal(); };
  }
  if (PREVIEW) { $('preview').hidden = false; $('preview').textContent = PREVIEW.note; }
  dialogs(); render(); refresh(true); $('refresh').onclick = function () { refresh(true); };
  window.addEventListener('hashchange', function () { render(); window.scrollTo({ top: 0, behavior: 'instant' }); fade(); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && S.full) setFull(null); });
  var wide = window.innerWidth, k; window.addEventListener('resize', function () { if (window.innerWidth === wide) return; wide = window.innerWidth; clearTimeout(k); k = setTimeout(render, 120); });
  window.addEventListener('storage', function (e) { if (e.key === 'dwl-theme') location.reload(); });
  window.addEventListener('dwl-units', function () { if (S.loaded) { merge(); render(); } });
  setInterval(function () { if (!document.hidden && set.auto && !PREVIEW) refresh(false); }, 3e5); document.addEventListener('visibilitychange', function () { var c = S.loaded && current(); if (!document.hidden && !PREVIEW && (!c || nowMin() - c.t > 10 || S.analysisLate || !S.archiveChecked || Date.now() - S.archiveChecked >= 10 * 60000)) refresh(true); });
  window.__station = { S: S, current: current, days: days, periods: periods, events: events };
})();
