/* Diablo Weather Lab: the Station page (station.html).
 *
 * Sources, newest reading wins, each value keeps its own timestamp:
 *   worker /station/day     5-minute history today plus the latest reading, all instruments (Weather Underground)
 *   worker /observations    latest reading (Xweather), already used by the rest of the site
 *   station-data/*.json     archive history, built at publish time by scripts/station_history.py
 *   worker /station/month   daily peaks of gust, solar and UV; asked for only when Records opens
 *   moraga_outlook.json     forecast discussion, scripts/moraga_outlook.js
 * null always means "no reading". It is shown as a dash, never as 0.
 */
(function () {
  'use strict';
  var C = window.StationCharts, I = window.StationIntel, ok = C.ok, esc = C.esc, $ = function (id) { return document.getElementById(id); };
  var API = 'https://moraga-live-observations.russo-matt.workers.dev', PREVIEW = window.STATION_PREVIEW || null, STALE = I.STALE_MIN;
  var COL = { temp: '#3d97f2', dew: '#12a594', feels: '#c6d1de', wind: '#7fd6ee', gust: '#276f8c', press: '#9a7cf0', rh: '#4f9fd8', rain: '#3b82f6', solar: '#d9962b', uv: '#df7a3a' };
  var LIMIT = { temp: [-30, 130], dew: [-60, 100], rh: [0, 100], wind: [0, 150], gust: [0, 200], dir: [0, 360], press: [27, 32], rate: [0, 20], total: [0, 30], solar: [0, 1600], uv: [0, 16] };
  var S = { live: null, day: null, recent: [], hourly: [], daily: null, outlook: null, months: {}, rows: [], brief: null, failed: false, loaded: false };
  var set = { period: '24h', h24: false, auto: true }; try { Object.assign(set, JSON.parse(localStorage.getItem('dwl-station-settings') || '{}')); } catch (e) { /* private browsing */ }
  C.set24(set.h24);
  var nowMin = function () { return Math.floor((PREVIEW ? Date.parse(PREVIEW.now) : Date.now()) / 6e4); };
  var dayKey = function (t) { return new Date((t + C.offset(t)) * 6e4).toISOString().slice(0, 10); };
  var addDays = function (d, n) { return new Date(Date.parse(d + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10); };
  var dname = function (d, o) { return new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', Object.assign({ timeZone: 'UTC' }, o || { month: 'short', day: 'numeric' })); };
  var midnight = function (d) { var t = Date.parse(d + 'T08:00:00Z') / 6e4; return Date.parse(d + 'T00:00:00Z') / 6e4 - C.offset(t); };
  var icon = function (p) { return '<svg class="i" viewBox="0 0 24 24" aria-hidden="true">' + p + '</svg>'; };
  var IC = {
    station: '<path d="M12 13v8M9 21h6M7.8 14.2a6 6 0 0 1 0-8.4M16.2 5.8a6 6 0 0 1 0 8.4M5 17a10 10 0 0 1 0-14M19 3a10 10 0 0 1 0 14"/><circle cx="12" cy="10" r="1.6"/>', forecast: '<path d="M7 18h10a4 4 0 0 0 .6-7.95A5.5 5.5 0 0 0 7.1 9.1 4.5 4.5 0 0 0 7 18ZM15 3.5v1M20.5 6l-.8.6M21.5 11h-1"/>',
    maps: '<path d="m9 4-6 2.5v13L9 17l6 3 6-2.500V4.500L15 7 9 4ZM9 4v13M15 7v13"/>', models: '<path d="m12 3 9 4.500-9 4.500-9-4.500L12 3ZM3 12l9 4.500 9-4.500M3 16.500 12 21l9-4.500"/>', climate: '<path d="M4 20h16M7 16v-5M12 16V5M17 16V9"/>', more: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
    wind: '<path d="M3 9h11a2.500 2.500 0 1 0-2.400-3.200M3 13h15a2.500 2.500 0 1 1-2.400 3.200M3 17h7a2 2 0 1 1-1.900 2.600"/>', rain: '<path d="M12 3.500s6 6.300 6 10.500a6 6 0 0 1-12 0c0-4.200 6-10.500 6-10.500Z"/>', solar: '<circle cx="12" cy="12" r="4"/><path d="M12 3v1.500M12 19.500V21M3 12h1.500M19.500 12H21M5.600 5.600l1.100 1.100M17.300 17.300l1.100 1.100M5.600 18.400l1.100-1.100M17.300 6.700l1.100-1.100"/>',
    temp: '<path d="M10 13.500V5a2 2 0 1 1 4 0v8.500a4 4 0 1 1-4 0ZM12 10v6"/>', press: '<path d="M4.500 18a9 9 0 1 1 15 0M12 13l3.500-4.500"/><circle cx="12" cy="13" r="1.200"/>', pulse: '<path d="M3 12h4l2.500-6 4.500 12 2.500-6H21"/>', outlook: '<path d="M4 18c3-6 5-6 8-3s5 2 8-4M4 11c3-5 5-5 8-2s5 1 8-3"/>', records: '<path d="M4 20h16M6 16l4-5 3 3 5-7M18 7h-3.500M18 7v3.500"/>'
  };
  var clean = function (k, v) { if (v === null || v === undefined || v === '') return null; v = Number(v); return ok(v) && v >= LIMIT[k][0] && v <= LIMIT[k][1] ? v : null; };
  var DASH = '<span class="na" title="No reading">—</span>', n = function (v, d) { return ok(v) ? v.toFixed(d) : DASH; };
  // The archive and Xweather report whole degrees; a tenth is shown only when the source measured it.
  var deg = function (v, fine) { return ok(v) ? v.toFixed(fine ? 1 : 0) : DASH; }, fine = function (d) { return !!d && d.src !== 'archive'; };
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
    var v = '?t=' + Math.floor(Date.now() / 6e5), a = await Promise.all([quiet(get('station-data/recent.json' + v)), quiet(get('station-data/hourly.json' + v)), quiet(get('station-data/daily.json' + v)), quiet(get('moraga_outlook.json' + v))]);
    if (a[0]) S.recent = toRows(a[0]); if (a[1]) S.hourly = toRows(a[1]); if (a[2]) S.daily = a[2]; if (a[3]) S.outlook = a[3];
  }
  async function loadLive() {
    if (PREVIEW) { S.live = PREVIEW.live; return; }
    var a = await Promise.all([quiet(get(API + '/observations?city=moraga')), quiet(get(API + '/station/day'))]);
    S.failed = !a[0] && !a[1]; if (a[0] && !a[0].error) S.live = a[0]; if (a[1] && a[1].cols) S.day = a[1];
  }
  function merge() {
    var today = dayKey(nowMin()), d = S.day && S.day.date === today ? dayRows(S.day) : [], from = d.length ? d[0].t : Infinity;
    S.rows = S.recent.filter(function (r) { return r.t < from; }).concat(d).filter(function (r) { return r.t <= nowMin() + 5; }); // a clock error must not become the latest reading
    var last = S.rows[S.rows.length - 1], lt = S.live ? Math.floor(Date.parse(S.live.observed_utc) / 6e4) : null;
    if (lt && lt <= nowMin() + 5 && (!last || lt - last.t >= 5)) S.rows.push(fromLive(lt));
    // The discussion is worked out from the newest history, replayed from yesterday's midnight so every visitor sees the same one.
    var hist = S.rows.filter(function (r) { return ok(r.temp); }), end = hist.length ? hist[hist.length - 1].t : null, start = midnight(addDays(today, -1));
    for (var i = hist.length - 1; i > 0 && hist[i].t - hist[i - 1].t > STALE; i--) end = hist[i - 1].t; // a lone reading after a gap is not a trend
    S.analysisLate = end !== null && nowMin() - end > STALE;
    if (end !== null) { var grid = start + Math.floor((end - start) / 10) * 10; S.brief = nowMin() - end <= 240 ? I.replay(hist, start, grid, 10, S.daily ? S.daily.days : []) : { log: [], last: I.step(hist, nowMin(), null) }; }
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
  function days() {
    if (S._days && S._daysFor === S.rows) return S._days;
    var today = dayKey(nowMin()), list = S.daily ? S.daily.days.filter(function (d) { return d.d < today; }) : [], base = S.daily && S.daily.days.find(function (d) { return d.d === today; }), rows = S.rows.filter(function (r) { return dayKey(r.t) === today; }), L = S.live;
    var ext = function (k, f, extra) { var a = rows.map(function (r) { return r[k]; }).concat(extra || []).filter(ok); return a.length ? f.apply(null, a) : null; };
    var fromL = L && L.daily_date === today, t = { d: today, partial: true, hi: fromL && ok(L.daily_high_f) ? L.daily_high_f : ext('temp', Math.max, [base && base.hi]), lo: fromL && ok(L.daily_low_f) ? L.daily_low_f : ext('temp', Math.min, [base && base.lo]) };
    var tot = S.day && S.day.latest ? clean('total', S.day.latest.total) : null; t.rain = ok(tot) ? tot : L && L.daily_precipitation_date === today && ok(L.daily_precipitation_in) ? L.daily_precipitation_in : L && L.daily_precipitation_date === undefined && ok(L.daily_precipitation_in) ? L.daily_precipitation_in : base ? base.rain : null;
    t.gust = ext('gust', Math.max, [base && base.gust]); t.solar = S.day ? ext('solar', Math.max) : null; t.uv = S.day ? ext('uv', Math.max) : null; t.full = !!S.day;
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
  var hd = function (ic, t, right, tag) { tag = tag || 'h2'; return '<div class="hd">' + icon(IC[ic]) + '<' + tag + '>' + t + '</' + tag + '>' + (right ? '<span class="cap">' + right + '</span>' : '') + '</div>'; };
  var kv = function (list) { return '<dl class="kv">' + list.map(function (x) { return '<div><dt>' + x[0] + '</dt><dd>' + x[1] + '</dd></div>'; }).join('') + '</dl>'; };
  var ago = function (t) { return nowMin() - t < 1200 && dayKey(t) === dayKey(nowMin()) ? C.time(t) : C.fmt(t, { month: 'short', day: 'numeric' }) + ', ' + C.time(t); };
  var zone = function (t) { return C.fmt(t, { timeZoneName: 'short' }).split(' ').pop(); };

  function sky() { // ridgelines under a sky that follows the sun's real position
    var e = I.sunElevation(nowMin()), P = e > 12 ? ['#1c4a77', '#39719c', '#7fa9bf'] : e > 0 ? ['#1a3a63', '#5c6c8d', '#c78d5c'] : e > -8 ? ['#122845', '#31456a', '#93674f'] : ['#0d2038', '#1d3d5e', '#3a6580'], o = e > 0 ? 1 : 0.85;
    return '<svg class="sky" viewBox="0 0 800 320" preserveAspectRatio="xMidYMax slice" aria-hidden="true"><defs><linearGradient id="sk" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="' + P[0] + '"/><stop offset=".62" stop-color="' + P[1] + '"/><stop offset="1" stop-color="' + P[2] + '"/></linearGradient><linearGradient id="fg" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#0a1728" stop-opacity=".62"/><stop offset="1" stop-color="#0a1728" stop-opacity=".1"/></linearGradient></defs><rect width="800" height="320" fill="url(#sk)" opacity="' + o + '"/>' +
      '<path d="M0 262C60 250 95 238 150 240S250 214 318 196c38-10 62-34 98-46 22-7 34 4 52 8 26 6 40 28 78 40 60 20 110 14 160 30s66 14 94 18v80H0Z" fill="#1b3853" opacity=".9"/><path d="M0 284c70-22 130-12 200-26s120-8 190-22 150 24 220 16 130 4 190-10v84H0Z" fill="#10243a" opacity=".95"/><path d="M0 304c120-20 230 4 360-12s300-8 440 2v30H0Z" fill="#0b1a2c"/><rect width="800" height="320" fill="url(#fg)"/></svg>';
  }
  var ICONS = function (c, t) { return /mostly cloudy/i.test(t) ? 'cloudy' : c === 0 ? 'sun' : c === 1 ? 'mostlySun' : c === 2 ? 'partly' : c === 3 ? 'overcast' : c === 45 || c === 48 ? 'fog' : c >= 95 ? 'storm' : c >= 80 ? 'showers' : c === 65 ? 'heavyRain' : c === 61 ? 'slightRain' : c >= 61 && c < 70 ? 'rain' : c >= 51 && c < 60 ? 'drizzle' : c >= 71 ? 'snow' : null; };
  function hero(c) {
    var t = days()[days().length - 1], s = S.live && !c.stale ? S.live.sky : null, ic = s ? ICONS(s.code, s.text) : null, night = s && s.is_day === false && /^(sun|mostlySun|partly|cloudy|slightRain|showers|storm|snow)$/.test(ic || '');
    var p3 = tendency(), y = S.rows.length ? S.rows.filter(function (r) { return Math.abs(r.t - (c.t - 1440)) <= 15 && ok(r.temp); }) : [], dy = y.length && ok(c.temp) ? c.temp - y.reduce(function (a, r) { return a + r.temp; }, 0) / y.length : null;
    var trend = !ok(p3) ? DASH : (Math.abs(p3) < 0.02 ? 'Steady' : p3 > 0 ? '↑ Rising' : '↓ Falling') + ' <small>' + sgn(Math.round(p3 * 100) / 100, 2) + ' in 3 h</small>';
    return '<article class="card hero' + (c.stale ? ' is-stale' : '') + '">' + sky() + '<div class="main"><div><div class="t num" aria-label="Outdoor temperature">' + (ok(c.temp) ? deg(c.temp, c.fine) + '<sup>°F</sup>' : DASH) + '</div><p class="fl">Feels like <b>' + (ok(c.feels) ? deg(c.feels, c.fine || Math.abs(c.feels - c.temp) > 0.05) + '°' : '—') + '</b></p><p class="hl"><span>High <b class="hi">' + (ok(t.hi) ? deg(t.hi, fine(t)) + '°' : '—') + '</b></span><span>Low <b class="lo">' + (ok(t.lo) ? deg(t.lo, fine(t)) + '°' : '—') + '</b></span></p></div>' +
      (ic ? '<div class="cond"><img src="weather-icons/v5/' + (night ? 'night/' : '') + ic + '.png" alt="" width="104" height="78">' + esc(s.text) + '</div>' : '') + '</div><dl class="sec"><div><dt>Dew point</dt><dd>' + (ok(c.dew) ? deg(c.dew, c.fine) + '°F' : DASH) + '</dd></div><div><dt>Humidity</dt><dd>' + (ok(c.rh) ? Math.round(c.rh) + '%' : DASH) + '</dd></div><div><dt>Pressure</dt><dd>' + (ok(c.press) ? c.press.toFixed(2) + ' inHg' : DASH) + '</dd></div><div><dt>vs yesterday</dt><dd>' + (ok(dy) ? sgn(dy, c.fine ? 1 : 0) + '°F' : DASH) + '</dd></div><div class="w"><dt>Pressure trend</dt><dd>' + trend + '</dd></div></dl></article>';
  }
  function brief() {
    var b = S.brief && S.brief.last; if (!b) return '';
    var log = S.brief.log.filter(function (x) { return x.written < b.written; }).slice(-8).reverse();
    return '<article class="card brief"><div class="hd">' + icon(IC.pulse) + '<h2>Atmospheric Intelligence</h2>' + '</div><p class="sub">Moraga | Current Conditions' + (b.change ? '<span class="chg">' + b.change + ' change</span>' : '') + '</p><div class="cols"><p class="prose">' + esc(b.text) + '</p>' +
      (b.evidence.length ? '<div class="ev">' + b.evidence.map(function (e) { return '<span>' + e.label + ' <b>' + e.value + '</b></span>'; }).join('') + '</div>' : '') + '</div>' +
      '<p class="cap foot">' + (b.written ? 'Written ' + ago(b.written) + '. ' : '') + 'From station observations through ' + ago(b.through || b.checked) + (S.analysisLate ? '; newer history has not arrived yet.' : '.') + '</p>' +
      (log.length ? '<details class="more"><summary>Earlier discussions</summary><ol class="log">' + log.map(function (x) { return '<li><time>' + (dayKey(x.written) === dayKey(nowMin()) ? '' : C.fmt(x.written, { weekday: 'short' }) + ' ') + C.time(x.written) + '</time><span>' + esc(x.text) + '</span></li>'; }).join('') + '</ol></details>' : '') + '</article>';
  }
  function dial(c) {
    var g = ''; for (var i = 0; i < 72; i++) { var a = i * 5 * Math.PI / 180, r = i % 18 === 0 ? 47 : i % 9 === 0 ? 49 : 51; g += '<path d="M' + (65 + 55 * Math.sin(a)).toFixed(1) + ' ' + (65 - 55 * Math.cos(a)).toFixed(1) + 'L' + (65 + r * Math.sin(a)).toFixed(1) + ' ' + (65 - r * Math.cos(a)).toFixed(1) + '" stroke="rgba(170,200,230,' + (i % 9 ? '.25' : '.7') + ')"/>'; }
    [['N', 65, 29], ['E', 102, 69], ['S', 65, 108], ['W', 28, 69]].forEach(function (k) { g += '<text x="' + k[1] + '" y="' + k[2] + '" text-anchor="middle" font-size="11" fill="' + (k[0] === 'N' ? '#f1f6fc' : '#8fa4bb') + '">' + k[0] + '</text>'; });
    if (ok(c.dir) && ok(c.wind) && c.wind > 0) g += '<g transform="rotate(' + (c.dir + 180) + ' 65 65)"><path d="M65 39 73 78 65 71 57 78Z" fill="#7fcfe4"/></g>'; else g += '<circle cx="65" cy="65" r="4" fill="#8fa4bb"/>';
    return '<svg class="rose" viewBox="0 0 130 130" role="img" aria-label="' + (ok(c.dir) ? 'Wind from ' + C.compass(c.dir) : 'No wind direction') + '">' + g + '</svg>';
  }
  function instruments(c) {
    var t = days()[days().length - 1], P = periods(), ev = events(), e = ev[ev.length - 1], active = e && nowMin() - e.end <= 720, calm = ok(c.wind) && c.wind === 0, today = t.d, e0 = I.sunElevation(nowMin());
    var fr = ok(t.rain) ? Math.min(1, t.rain / Math.max(1, Math.ceil(t.rain))) : 0, cap = Math.max(1, Math.ceil(t.rain || 0));
    var tube = '<svg class="gauge" viewBox="0 0 118 120" role="img" aria-label="Rain today">' + '<path d="M40 8h38v88a10 10 0 0 1-10 10H50a10 10 0 0 1-10-10Z" fill="rgba(150,184,220,.07)" stroke="rgba(150,184,220,.35)"/>' + (fr > 0 ? '<rect x="42" y="' + (104 - 92 * fr) + '" width="34" height="' + 92 * fr + '" rx="' + Math.min(8, 46 * fr) + '" fill="#3b82f6"/>' : '') + [0, .25, .5, .75, 1].map(function (k) { return '<path d="M78 ' + (104 - 92 * k) + 'h' + (k % .5 ? 5 : 8) + '" stroke="rgba(150,184,220,.5)"/>' + (k % .5 ? '' : '<text x="91" y="' + (108 - 92 * k) + '" font-size="11" fill="#8fa4bb">' + (cap * k) + '</text>'); }).join('') + '</svg>';
    var sf = ok(c.solar) ? Math.min(1, c.solar / 1100) : 0, arc = function (f) { var a = Math.PI * (1 - f); return (65 + 52 * Math.cos(a)).toFixed(1) + ' ' + (66 - 52 * Math.sin(a)).toFixed(1); }, mf = ok(t.solar) ? Math.min(1, t.solar / 1100) : null;
    var sun = '<svg class="gauge" viewBox="0 0 130 74" role="img" aria-label="Solar radiation, scale 0 to 1100 watts per square metre"><path d="M13 66A52 52 0 0 1 117 66" fill="none" stroke="rgba(150,184,220,.16)" stroke-width="7" stroke-linecap="round"/>' + (sf > 0.005 ? '<path d="M13 66A52 52 0 0 1 ' + arc(sf) + '" fill="none" stroke="#d9962b" stroke-width="7" stroke-linecap="round"/>' : '') + (mf ? '<circle cx="' + arc(mf).split(' ')[0] + '" cy="' + arc(mf).split(' ')[1] + '" r="3.500" fill="#f1f6fc"/>' : '') + '</svg>';
    return '<div class="inst"><article class="card">' + hd('wind', 'Wind') + dial(c) + '<p class="big num">' + n(c.wind, c.fine ? 1 : 0) + '<small>mph</small></p><p class="lbl">' + (calm ? 'Calm' : ok(c.dir) ? 'From ' + C.compass(c.dir) + ', ' + Math.round(c.dir) + '°' : 'Direction not reported') + '</p>' + kv([['Gust now', ok(c.gust) ? c.gust.toFixed(c.fine ? 1 : 0) + ' mph' : DASH], ['Max today', ok(t.gust) ? t.gust.toFixed(t.full ? 1 : 0) + ' mph' : DASH]]) + '</article>' +
      '<article class="card rainc">' + hd('rain', 'Rainfall', ok(c.rate) ? (c.rate > 0 ? c.rate.toFixed(2) + ' in/hr now' : 'Rate 0.00 in/hr') : 'Rate not reported') + '<div class="in"><div>' + tube + '<p class="big num" style="text-align:center;margin-top:6px;font-size:28px">' + n(t.rain, 2) + '<small>in</small></p><p class="lbl" style="text-align:center">Today</p></div>' + kv([[active ? 'Current event' : 'Last event', e ? (active ? '' : C.fmt(e.start, { month: 'short', day: 'numeric' }) + ' · ') + e.total.toFixed(2) + ' in' : DASH], ['This week', inch(sum(P[2].days))], ['This month', inch(sum(P[3].days))], ['Water year', inch(sum(span(waterYear(today), today)))], ['Calendar ' + today.slice(0, 4), inch(sum(P[4].days))]]) + '</div></article>' +
      '<article class="card">' + hd('solar', 'Solar') + sun + '<p class="big num">' + n(c.solar, 0) + '<small>W/m²</small></p><p class="lbl">' + (ok(c.solar) ? (e0 < 0 ? 'Sun is down' : Math.round(c.solar / Math.max(1, I.clearSky(nowMin())) * 100) + '% of clear sky') : 'Not reported') + '</p>' + kv([['Max today', ok(t.solar) ? Math.round(t.solar) + ' W/m²' : DASH], ['UV index', n(c.uv, 0)], ['Max UV today', n(t.uv, 0)]]) + '</article></div>';
  }
  var inch = function (v) { return ok(v) ? v.toFixed(2) + ' in' : DASH; };
  function outlook() {
    var o = S.outlook; if (!o || !o.text) return '';
    var w = Math.floor(Date.parse(o.written_utc) / 6e4), old = nowMin() - w > 18 * 60, D = o.digest, open = true; try { open = localStorage.getItem('dwl-outlook-open') !== '0'; } catch (e) { /* default open */ }
    var run = D ? Math.floor(Date.parse(D.sources.rain_and_temperature) / 6e4) : null;
    return '<details class="card outlook" id="outlook"' + (open ? ' open' : '') + '><summary><div class="hd">' + icon(IC.outlook) + '<h2>Weather Outlook</h2><span class="chev"></span></div><h3>' + esc(o.headline) + '</h3></summary><div class="cols"><div><p class="prose">' + esc(o.text) + '</p><p class="cap foot' + (old ? ' stale' : '') + '">' + (old ? 'Older discussion, written ' : 'Written ') + ago(w) + (run ? ' from guidance retrieved ' + ago(run) : '') + '.</p></div>' +
      (D ? '<details class="more" id="basis"' + (window.innerWidth >= 960 ? ' open' : '') + '><summary>Guidance behind this discussion</summary><div id="ob"></div><p class="note">Bars show the blended rain amount for each day; tap one for the model range. Blend of ' + D.sources.models.map(esc).join(', ') + '. ' + (o.nws_discussion_utc ? 'NWS Bay Area discussion of ' + ago(Math.floor(Date.parse(o.nws_discussion_utc) / 6e4)) + ' was used as reference. ' : '') + 'Written by ' + (o.writer === 'rules' ? 'the built-in rules' : esc(o.writer)) + '. The text is rewritten when storm timing, rain, wind or temperature guidance shifts meaningfully.</p></details>' : '') + '</div></details>';
  }
  function drawBasis() { var el = $('ob'), D = S.outlook && S.outlook.digest; if (!el || !D) return; C.bars(el, { h: 170, label: 'Blended rain by day', color: COL.rain, values: true, name: 'Expected', labelWidth: 34, items: D.days.map(function (d) { return { label: dname(d.date, { weekday: 'short' }), title: dname(d.date, { weekday: 'long', month: 'short', day: 'numeric' }), v: d.rain, extra: 'Models range ' + d.model_low.toFixed(2) + ' to ' + d.model_high.toFixed(2) + ' in' }; }) }); }

  /* ---- views ---- */
  function monthsOf(year) { return Array.from({ length: 12 }, function (_, i) { var m = year + '-' + String(i + 1).padStart(2, '0'), l = days().filter(function (d) { return d.d.slice(0, 7) === m; }); return { m: m, v: l.length ? sum(l) : null, label: dname(m + '-15', { month: 'short' }).slice(0, 3), title: dname(m + '-15', { month: 'long', year: 'numeric' }), hi: m === dayKey(nowMin()).slice(0, 7) }; }); }
  function vOverview() {
    var c = current(); if (!c) return '<div class="empty">The station’s readings could not be loaded. Use the refresh button to try again.</div>';
    var P = periods(), t = P[0].days[0] || {}, st = [['High', ok(t.hi) ? deg(t.hi, fine(t)) + '°' : DASH], ['Low', ok(t.lo) ? deg(t.lo, fine(t)) + '°' : DASH], ['Max gust', ok(t.gust) ? t.gust.toFixed(t.full ? 1 : 0) + ' <small>mph</small>' : DASH], ['Rain', ok(t.rain) ? t.rain.toFixed(2) + ' <small>in</small>' : DASH], ['Max solar', ok(t.solar) ? Math.round(t.solar) + ' <small>W/m²</small>' : DASH], ['Max UV', n(t.uv, 0)]];
    return hero(c) + brief() + instruments(c) + outlook() + '<article class="card">' + hd('temp', 'Last 24 hours', '<a href="#graphs" style="color:var(--cyan);text-decoration:none">All graphs</a>') + key(['temp', 'dew', 'feels']) + '<div data-c="temp"></div></article>' +
      '<div class="grid3">' + [['wind', 'Wind', 'mph'], ['press', 'Pressure', 'inHg'], ['rh', 'Humidity', '%']].map(function (x) { return '<article class="card">' + hd(x[0] === 'rh' ? 'rain' : x[0], x[1], x[2]) + '<div data-c="' + x[0] + '" data-s="1"></div></article>'; }).join('') + '</div>' +
      '<article class="card">' + hd('station', 'Today so far') + '<div class="stats">' + st.map(function (x) { return '<div>' + x[0] + '<b>' + x[1] + '</b></div>'; }).join('') + '</div></article>' +
      '<div class="pair half"><article class="card">' + hd('records', 'High and low', '<a href="#records" style="color:var(--cyan);text-decoration:none">All records</a>') + ranges(P.slice(1)) + '</article><article class="card">' + hd('rain', 'Rain by month, ' + t.d.slice(0, 4), inch(monthsOf(t.d.slice(0, 4)).find(function (m) { return m.hi; }).v) + ' this month') + '<div data-c="months"></div></article></div>';
  }
  var NAME = { temp: 'Temperature', dew: 'Dew point', feels: 'Feels like', wind: 'Wind speed', gust: 'Gust' };
  function key(l) { return '<div class="key">' + l.map(function (k) { return '<span><i class="' + (k === 'feels' ? 'd' : k === 'gust' ? 'b' : '') + '" style="border-color:' + COL[k] + (k === 'gust' ? ';background:' + COL.gust : '') + '"></i>' + NAME[k] + '</span>'; }).join('') + '</div>'; }
  function ranges(P) {
    var all = P.reduce(function (a, p) { return a.concat(p.days); }, []), H = top(all, 'hi'), L = top(all, 'lo', true); if (!H || !L) return '<div class="empty">No archive history is available.</div>'; var lo = Math.floor(L.lo / 10) * 10, hi = Math.ceil(H.hi / 10) * 10, W = hi - lo;
    return '<div class="ranges">' + P.map(function (p) { var h = top(p.days, 'hi'), l = top(p.days, 'lo', true); if (!h || !l) return '<div><span>' + p.name + '</span><span class="num">' + DASH + '</span><span class="bar"></span><span class="num">' + DASH + '</span></div>'; var a = (l.lo - lo) / W * 100, w = (h.hi - l.lo) / W * 100; return '<div><span>' + p.name + '</span><span class="num lo">' + deg(l.lo, fine(l)) + '</span><span class="bar"><i style="left:' + a + '%;width:' + w + '%;--w:' + 1e4 / w + '%;--x:' + (w > 99 ? 0 : a / (100 - w) * 100) + '%"></i></span><span class="num hi">' + deg(h.hi, fine(h)) + '</span></div>'; }).join('') + '</div>';
  }
  var PER = [['24h', '24 h', 1], ['3d', '3 days', 3], ['7d', '7 days', 7], ['30d', '30 days', 30], ['all', 'All', 0]];
  function win(p) { var end = S.rows.length ? Math.max(S.rows[S.rows.length - 1].t, nowMin() - 1440) : nowMin(), d = PER.find(function (x) { return x[0] === p; }) || PER[0], long = d[2] === 0 || d[2] > 8, rows = long ? S.hourly.concat(S.rows.filter(function (r) { return !S.hourly.length || r.t > S.hourly[S.hourly.length - 1].t + 59; })) : S.rows; return { rows: rows, t1: end, t0: d[2] ? end - d[2] * 1440 : (S.hourly.length ? S.hourly[0].t : end - 1440), step: long ? 60 : 10, long: long }; }
  function vGraphs() {
    var W = win(set.period), rows = W.rows.filter(function (r) { return r.t >= W.t0; }), v = function (k) { return rows.map(function (r) { return r[k]; }).filter(ok); }, edge = function (k) { var a = rows.filter(function (r) { return ok(r[k]); }); return a.length > 1 ? [a[0][k], a[a.length - 1][k]] : [null, null]; }, mx = function (k) { var a = v(k); return a.length ? Math.max.apply(null, a) : null; }, mn = function (k) { var a = v(k); return a.length ? Math.min.apply(null, a) : null; };
    var dp3 = tendency(), p = edge('press'), dp = ok(p[0]) ? p[1] - p[0] : null, tot = v('rain'), f = function (l) { return '<div class="facts">' + l.map(function (x) { return '<div>' + x[0] + '<b>' + x[1] + '</b></div>'; }).join('') + '</div>'; }, u = function (x, d, s) { return ok(x) ? x.toFixed(d) + s : DASH; };
    var sun = S.rows.some(function (r) { return ok(r.solar); }) && S.day;
    return '<div class="seg" role="group" aria-label="Period">' + PER.map(function (x) { return '<button data-p="' + x[0] + '" aria-pressed="' + (x[0] === set.period) + '">' + x[1] + '</button>'; }).join('') + '</div>' +
      '<article class="card">' + hd('temp', 'Temperature', '°F') + f([['High', u(mx('temp'), S.day ? 1 : 0, '°')], ['Low', u(mn('temp'), S.day ? 1 : 0, '°')], ['Dew point range', ok(mn('dew')) ? mn('dew').toFixed(0) + '° to ' + mx('dew').toFixed(0) + '°' : DASH]]) + key(['temp', 'dew', 'feels']) + '<div data-c="temp"></div></article>' +
      '<article class="card">' + hd('wind', 'Wind', 'mph') + f([['Peak gust', u(mx('gust'), S.day ? 1 : 0, ' mph')], ['Mean speed', u(v('wind').length ? v('wind').reduce(function (a, b) { return a + b; }, 0) / v('wind').length : null, 1, ' mph')]]) + key(['wind', 'gust']) + '<div data-c="wind"></div></article>' +
      '<article class="card">' + hd('wind', 'Wind direction', 'Dot size shows speed') + '<div class="winds"><div data-c="dir"></div><div data-c="rose"></div></div></article>' +
      '<article class="card">' + hd('press', 'Barometric pressure', 'inHg') + f([['Latest', u(p[1], 2, ' inHg')], ['Change over period', ok(dp) ? sgn(Math.round(dp * 100) / 100, 2) + ' inHg' : DASH], ['Tendency', ok(dp3) ? (Math.abs(dp3) < 0.02 ? 'Steady' : dp3 > 0 ? '↑ Rising' : '↓ Falling') : DASH]]) + '<div data-c="press"></div></article>' +
      '<article class="card">' + hd('rain', 'Relative humidity', '%') + '<div data-c="rh"></div></article>' +
      '<div class="grid2"><article class="card">' + hd('rain', 'Rain rate', 'in/hr') + '<div data-c="rate"></div></article><article class="card">' + hd('rain', 'Accumulated rain', tot.length ? tot.reduce(function (a, b) { return a + b; }, 0).toFixed(2) + ' in this period' : 'in') + '<div data-c="accum"></div></article></div>' +
      '<div class="grid2"><article class="card">' + hd('solar', 'Solar radiation', 'W/m², today') + '<div data-c="solar"></div></article><article class="card">' + hd('solar', 'UV index', 'today') + '<div data-c="uv"></div></article></div>' +
      '<p class="note">' + (W.long ? 'Hourly means; gust and rain rate are hourly maxima.' : 'Ten-minute means, with today at five minutes when the live feed is available; gust is the maximum in each interval.') + ' Breaks in a line mean the station did not report. Times are Pacific.' + (sun ? '' : ' Solar and UV history is not kept in the archive, so those two graphs cover today and need the live station feed.') + '</p>';
  }
  function draw(root) {
    root.querySelectorAll('[data-c]').forEach(function (el) {
      var k = el.dataset.c, small = !!el.dataset.s, W = win(root.id === 'v-graphs' ? set.period : '24h'), o = { rows: W.rows, t0: W.t0, t1: W.t1, step: W.step, compact: small, h: small ? 138 : 220 };
      var L = function (series, extra) { C.lines(el, Object.assign(o, { series: series }, extra)); };
      if (k === 'temp') L([{ k: 'temp', name: 'Temperature', color: COL.temp, area: 1 }, { k: 'dew', name: 'Dew point', color: COL.dew }, { k: 'feels', name: 'Feels like', color: COL.feels, dash: 1 }], { unit: '°F', span: 10, label: 'Temperature, dew point and feels-like temperature' });
      if (k === 'wind') L([{ k: 'gust', name: 'Gust', color: COL.gust, bar: 1 }, { k: 'wind', name: 'Wind speed', color: COL.wind }, { k: 'dir', name: 'From', color: 'transparent', dot: 0, bar: 1, fmt: function (v, r) { return ok(v) && r.wind > 0 ? C.compass(v) : 'Calm'; } }].slice(0, 2), { unit: ' mph', zero: 1, span: 8, label: 'Wind speed and gusts', peak: small ? null : 'gust' });
      if (k === 'press') L([{ k: 'press', name: 'Pressure', color: COL.press, area: 1, digits: 2 }], { unit: ' inHg', span: 0.12, label: 'Barometric pressure' });
      if (k === 'rh') L([{ k: 'rh', name: 'Humidity', color: COL.rh, area: 1, digits: 0 }], { unit: '%', span: 20, max: 100, label: 'Relative humidity' });
      if (k === 'rate') L([{ k: 'rate', name: 'Rain rate', color: COL.rain, bar: 1, digits: 2 }], { unit: ' in/hr', zero: 1, span: 0.2, h: 180, label: 'Rain rate' });
      if (k === 'accum') { var s = 0; o.rows = W.rows.filter(function (r) { return r.t >= W.t0; }).map(function (r) { if (ok(r.rain)) s += r.rain; return { t: r.t, acc: ok(r.rain) ? s : null }; }); L([{ k: 'acc', name: 'Accumulated', color: COL.rain, area: 1, digits: 2 }], { unit: ' in', zero: 1, span: 0.2, h: 180, label: 'Accumulated rain' }); }
      if (k === 'dir') C.direction(el, o); if (k === 'rose') C.rose(el, o);
      if (k === 'solar' || k === 'uv') { var t = midnight(dayKey(nowMin())), list = S.day ? S.rows.filter(function (r) { return r.t >= t; }) : []; C.lines(el, { rows: list, t0: t + 300, t1: t + 1260, step: 5, h: 180, zero: 1, span: k === 'uv' ? 5 : 200, peak: k, label: k === 'uv' ? 'UV index today' : 'Solar radiation today', unit: k === 'uv' ? '' : ' W/m²', series: [{ k: k, name: k === 'uv' ? 'UV index' : 'Solar', color: COL[k], area: 1, digits: 0 }], none: 'Appears when the live station feed is connected.' }); }
      if (k === 'months') C.bars(el, { h: 190, label: 'Rain by month', color: COL.rain, values: true, items: monthsOf(dayKey(nowMin()).slice(0, 4)), labelWidth: 26 });
      if (k === 'months2') { var all = {}; days().forEach(function (d) { (all[d.d.slice(0, 7)] = all[d.d.slice(0, 7)] || []).push(d); }); var now = dayKey(nowMin()).slice(0, 7); C.bars(el, { h: 230, label: 'Monthly rain totals', color: COL.rain, values: true, labelWidth: 26, items: Object.keys(all).slice(-24).map(function (m) { return { label: dname(m + '-15', { month: 'short' }).slice(0, 3), title: dname(m + '-15', { month: 'long', year: 'numeric' }), v: sum(all[m]), hi: m === now }; }) }); }
      if (k === 'daily') { var d = days().slice(-45); C.bars(el, { h: 190, label: 'Daily rain, last 45 days', color: COL.rain, labelWidth: 48, items: d.map(function (x) { return { label: dname(x.d), title: dname(x.d, { weekday: 'short', month: 'short', day: 'numeric' }), v: x.rain }; }) }); }
      if (k === 'weekly') { var wks = {}; days().slice(-91).forEach(function (x) { var w = addDays(x.d, -new Date(x.d + 'T12:00:00Z').getUTCDay()); (wks[w] = wks[w] || []).push(x); }); C.bars(el, { h: 190, label: 'Weekly rain', color: COL.rain, labelWidth: 48, items: Object.keys(wks).slice(-12).map(function (w) { return { label: dname(w), title: 'Week of ' + dname(w), v: sum(wks[w]) }; }) }); }
      if (k === 'season') { var a = 0, tday = dayKey(nowMin()), wy = waterYear(tday), py = (+wy.slice(0, 4) - 1) + '-10-01', cur = span(wy, tday); C.lines(el, { rows: cur.map(function (x) { if (ok(x.rain)) a += x.rain; return { t: midnight(x.d) + 720, acc: a }; }), t0: midnight(wy), t1: midnight(tday) + 1440, step: 1440, h: window.innerWidth >= 960 ? 385 : 200, zero: 1, span: 1, unit: ' in', label: 'Water year accumulation', series: [{ k: 'acc', name: 'Since Oct 1', color: COL.rain, area: 1, digits: 2 }] }); }
      if (k === 'hilo') { C.lines(el, { rows: days().map(function (x) { return { t: midnight(x.d) + 720, hi: x.hi, lo: x.lo }; }), t0: midnight(days()[0].d), t1: midnight(days()[days().length - 1].d) + 1440, step: 1440, h: 230, unit: '°F', label: 'Daily high and low temperature', series: [{ k: 'hi', name: 'High', color: COL.solar }, { k: 'lo', name: 'Low', color: COL.temp }] }); }
    });
  }
  function vRecords() {
    if (!S.daily) return '<div class="empty">The station’s history could not be loaded.</div>';
    var P = periods(), today = dayKey(nowMin()), first = days()[0].d, all = { name: 'On record', from: first, to: today, days: days() };
    var ext = function (p, k) { // station peaks from the daily summaries where loaded, else the sampled archive
      var best = null; p.days.forEach(function (d) { var m = S.months[d.d.slice(0, 7)], x = m && m[d.d] ? m[d.d][k] : null, v = d.partial && ok(d[k]) ? Math.max(d[k], x || 0) : ok(x) ? x : k === 'gust' ? d.gust : null, est = !ok(x) && !(d.partial && d.full); if (ok(v) && (!best || v > best.v)) best = { v: v, d: d.d, est: est }; }); return best; };
    var cell = function (b, d, u) { return b ? b.v.toFixed(d) + (u || '') + (b.est && u === '' ? '' : '') + '<small>' + (b.d === today ? 'today' : dname(b.d)) + '</small>' : DASH; };
    var hot = top(all.days, 'hi'), cold = top(all.days, 'lo', true), wet = top(all.days, 'rain'), g = ext(all, 'gust'), have = Object.keys(S.months).length;
    return '<article class="card">' + hd('records', 'Station extremes', dname(first, { month: 'short', year: 'numeric' }) + ' to today') + '<div class="facts" style="margin:0;gap:14px 34px">' + [['Highest temperature', hot, 'hi', '°F', 1], ['Lowest temperature', cold, 'lo', '°F', 1], ['Wettest day', wet, 'rain', ' in', 2]].map(function (x) { return '<div>' + x[0] + '<b>' + (x[1] ? x[1][x[2]].toFixed(x[4] === 1 && !fine(x[1]) ? 0 : x[4]) + x[3] : DASH) + '</b>' + (x[1] ? dname(x[1].d, { month: 'short', day: 'numeric', year: 'numeric' }) : '') + '</div>'; }).join('') + '<div>Peak gust<b>' + (g ? g.v.toFixed(have ? 1 : 0) + ' mph' : DASH) + '</b>' + (g ? dname(g.d, { month: 'short', day: 'numeric', year: 'numeric' }) : '') + '</div></div></article>' +
      '<div class="pair"><article class="card">' + hd('temp', 'Temperature range by period', '°F') + ranges(P) + '<div class="scroll"><table style="margin-top:10px"><thead><tr><th>Period</th><th>High on</th><th>Low on</th></tr></thead><tbody>' + P.slice(2).map(function (p) { var h = top(p.days, 'hi'), l = top(p.days, 'lo', true); return '<tr><td>' + p.name + '</td><td>' + (h ? dname(h.d) : DASH) + '</td><td>' + (l ? dname(l.d) : DASH) + '</td></tr>'; }).join('') + '</tbody></table></div></article>' +
      '<article class="card">' + hd('station', 'Peaks and totals by period') + '<div class="scroll"><table><thead><tr><th>Period</th><th>Rain<br>in</th><th>Gust<br>mph</th><th>Solar<br>W/m²</th><th>UV</th></tr></thead><tbody>' + P.map(function (p) { return '<tr><td>' + p.name + '</td><td>' + n(sum(p.days), 2) + '</td><td>' + cell(ext(p, 'gust'), have ? 1 : 0) + '</td><td>' + cell(ext(p, 'solar'), 0) + '</td><td>' + cell(ext(p, 'uv'), 0) + '</td></tr>'; }).join('') + '</tbody></table></div><p class="note">' + (have ? 'Gust, solar and UV peaks come from the station’s daily summaries.' : 'Gusts here come from archive samples that began ' + dname(S.daily.archive_from, { month: 'short', day: 'numeric' }) + ' and run lower than the console’s true peaks. Solar and UV peaks were never archived; they fill in from the station’s daily summaries once the live station feed is connected.') + '</p></article></div>' +
      '<p class="note">“This year” is the calendar year and weeks start on Sunday. Temperature records before ' + dname(addDays(S.daily.days.filter(function (d) { return d.src === 'export'; }).slice(-1)[0].d, 1)) + ' come from your Ambient Weather export, to a tenth of a degree; later ones come from the archive, to the nearest whole degree.</p>';
  }
  function vClimate() {
    if (!S.daily) return '<div class="empty">The station’s history could not be loaded.</div>';
    var t = dayKey(nowMin()), P = periods(), wy = waterYear(t), ev = events().slice(-8).reverse(), M = {}; days().forEach(function (d) { (M[d.d.slice(0, 7)] = M[d.d.slice(0, 7)] || []).push(d); });
    var f = function (l) { return '<div class="facts">' + l.map(function (x) { return '<div>' + x[0] + '<b>' + x[1] + '</b></div>'; }).join('') + '</div>'; }, av = function (l, k) { l = l.filter(function (d) { return !d.partial; }).map(function (d) { return d[k]; }).filter(ok); return l.length ? (l.reduce(function (a, b) { return a + b; }, 0) / l.length).toFixed(1) : DASH; };
    return '<article class="card">' + hd('rain', 'Rainfall history') + f([[dname(t, { month: 'long' }) + ' so far', inch(sum(P[3].days))], ['Water year since Oct 1', inch(sum(span(wy, t)))], ['Calendar ' + t.slice(0, 4), inch(sum(P[4].days))], ['This week', inch(sum(P[2].days))], ['Today', inch(sum(P[0].days))]]) + '<div data-c="months2"></div></article>' +
      '<div class="grid2"><article class="card">' + hd('rain', 'Daily rain', 'last 45 days') + '<div data-c="daily"></div></article><article class="card">' + hd('rain', 'Weekly rain', 'last 12 weeks') + '<div data-c="weekly"></div></article></div>' +
      '<div class="pair"><article class="card">' + hd('rain', 'Water year accumulation', 'in') + '<div data-c="season"></div></article><article class="card">' + hd('rain', 'Rain events') + '<div class="scroll"><table><thead><tr><th>Began</th><th>Lasted</th><th>Total, in</th><th>Peak, in/hr</th></tr></thead><tbody>' + ev.map(function (e) { var h = (e.end - e.start) / 60; return '<tr><td>' + C.fmt(e.start, { month: 'short', day: 'numeric' }) + ', ' + C.time(e.start) + '</td><td>' + (h < 1 ? 'under 1 h' : Math.round(h) + ' h') + '</td><td>' + e.total.toFixed(2) + '</td><td>' + e.rate.toFixed(2) + '</td></tr>'; }).join('') + '</tbody></table></div><p class="note">An event ends after 12 dry hours. Single bucket tips are left out.</p></article></div>' +
      '<article class="card">' + hd('temp', 'Daily high and low', '°F') + '<div class="key"><span><i style="border-color:' + COL.solar + '"></i>High</span><span><i style="border-color:' + COL.temp + '"></i>Low</span></div><div data-c="hilo"></div></article>' +
      '<article class="card">' + hd('climate', 'Month by month') + '<div class="scroll"><table><thead><tr><th>Month</th><th>Rain, in</th><th>Mean high</th><th>Mean low</th><th>Highest</th><th>Lowest</th></tr></thead><tbody>' + Object.keys(M).reverse().map(function (m) { var l = M[m], h = top(l, 'hi'), c = top(l, 'lo', true); return '<tr><td>' + dname(m + '-15', { month: 'short', year: 'numeric' }) + '</td><td>' + n(sum(l), 2) + '</td><td>' + av(l, 'hi') + '</td><td>' + av(l, 'lo') + '</td><td>' + deg(h && h.hi, fine(h)) + '</td><td>' + deg(c && c.lo, fine(c)) + '</td></tr>'; }).join('') + '</tbody></table></div><p class="note">Station observations since ' + dname(days()[0].d, { month: 'long', year: 'numeric' }) + '. This is one station’s record, not a 30-year climate normal.</p></article>';
  }
  function vAbout() {
    var d = S.daily;
    return '<div class="about"><article class="card">' + hd('station', 'The station') + '<p>KCAMORAG71 is a personal weather station in Moraga, California, at about 650 feet, in the hills between San Francisco Bay and the Diablo Valley. It measures temperature, humidity, wind, pressure, rain, solar radiation and UV.</p></article>' +
      '<article class="card">' + hd('records', 'Where the numbers come from') + '<p><b>Now.</b> The latest reading comes from the site’s own live feed, which reads the station through Xweather and Weather Underground. The page checks every five minutes while it is open.</p><p><b>History.</b> ' + (d ? 'The archive holds ' + d.samples.toLocaleString('en-US') + ' observations since ' + dname(d.archive_from, { month: 'long', day: 'numeric', year: 'numeric' }) + ', about one a minute since mid-October, in whole degrees and whole miles per hour. Daily highs, lows and rain from November 2025 come from an Ambient Weather export.' : 'The archive is not available right now.') + '</p><p><b>Worked out here.</b> Feels-like uses the NWS heat index and wind chill formulas. Rain events and rates come from the archive’s rate readings, scaled so each day matches the gauge total.</p><p><b>Two rain years.</b> The water year runs from October 1, as hydrologists count California’s wet season. The calendar year runs from January 1.</p></article>' +
      '<article class="card">' + hd('pulse', 'The two discussions') + '<p><b>Atmospheric Intelligence</b> reads only this station. Rules compare the past one, three, six and 24 hours, and the text is rewritten when something meaningful changes. Measured changes are listed beneath it; words such as “suggests” and “consistent with” mark interpretation.</p><p><b>Weather Outlook</b> looks ahead. It weighs several forecast models and ensembles and is kept separate from the station’s own analysis.</p></article>' +
      '<article class="card">' + hd('station', 'Reading the display') + '<div class="states"><div><b>0.00</b><span>The instrument reported zero.</span></div><div><b>—</b><span>No reading. A value outside the sensor’s possible range is treated the same way.</span></div><div><b class="stale">Amber time</b><span>The latest reading is more than ' + STALE + ' minutes old.</span></div><div><b>Broken line</b><span>The station did not report during that part of the graph.</span></div></div></article></div>';
  }

  /* ---- shell ---- */
  var VIEWS = { overview: vOverview, graphs: vGraphs, records: vRecords, climate: vClimate, about: vAbout };
  function view() { var h = location.hash.slice(1); return VIEWS[h] ? h : 'overview'; }
  function status(c) {
    var u = $('updated'); if (!c) { u.className = 'upd stale'; u.innerHTML = '<i class="dot"></i>No data'; return; }
    u.className = 'upd' + (c.stale ? ' stale' : ''); u.innerHTML = '<i class="dot"></i>' + (c.stale ? 'Last reading ' : 'Updated ') + ago(c.t) + ' ' + zone(c.t);
  }
  function render() {
    var v = view(), el = $('v-' + v), open = Array.from(el.querySelectorAll('.more')).map(function (d) { return d.open; });
    Object.keys(VIEWS).forEach(function (k) { $('v-' + k).hidden = k !== v; });
    $('tabs').innerHTML = Object.keys(VIEWS).map(function (k) { return '<a href="#' + k + '"' + (k === v ? ' aria-current="page"' : '') + '>' + k[0].toUpperCase() + k.slice(1) + '</a>'; }).join('');
    $('primary').innerHTML = [['station', 'Station', '#overview'], ['forecast', 'Forecast', 'index.html#local'], ['maps', 'Maps', 'map.html?loc=moraga'], ['models', 'Models', 'index.html#lab'], ['climate', 'Climate', '#climate']].map(function (x) { var on = x[0] === 'climate' ? v === 'climate' : x[0] === 'station' && v !== 'climate'; return '<a href="' + x[2] + '"' + (on ? ' aria-current="page"' : '') + '>' + icon(IC[x[0]]) + x[1] + '</a>'; }).join('') + '<button type="button" id="more">' + icon(IC.more) + 'More</button>';
    $('more').onclick = function () { $('dlg-more').showModal(); };
    if (!S.loaded) return; status(current()); el.innerHTML = VIEWS[v](); if (open.length) el.querySelectorAll('.more').forEach(function (d, i) { d.open = !!open[i]; }); draw(el);
    var o = $('outlook'); if (o && v === 'overview') { o.ontoggle = function (e) { if (e.target !== o) return; try { localStorage.setItem('dwl-outlook-open', o.open ? '1' : '0'); } catch (x) { /* not saved */ } drawBasis(); }; var b = $('basis'); if (b) b.ontoggle = drawBasis; drawBasis(); }
    el.querySelectorAll('[data-p]').forEach(function (b) { b.onclick = function () { set.period = b.dataset.p; save(); render(); }; });
    if (v === 'records') loadMonths();
  }
  function save() { try { localStorage.setItem('dwl-station-settings', JSON.stringify(set)); } catch (e) { /* not saved */ } }
  async function loadMonths() { // one request a month, once per visit
    if (S.monthsAsked || PREVIEW || !S.day) return; S.monthsAsked = true; var t = dayKey(nowMin()), list = Array.from(new Set(days().map(function (d) { return d.d.slice(0, 7); })));
    var got = await Promise.all(list.map(function (m) { return quiet(get(API + '/station/month?m=' + m)); })); got.forEach(function (j) { if (!j || !j.days || !j.days.length) return; var o = {}; j.days.forEach(function (d) { o[d.d] = { gust: clean('gust', d.gust), solar: clean('solar', d.solar), uv: clean('uv', d.uv) }; }); S.months[j.month] = o; }); if (Object.keys(S.months).length && view() === 'records') render();
  }
  var busy = false;
  async function refresh(all) { if (busy) return; busy = true; $('refresh').classList.add('spin'); try { await Promise.all([loadLive(), all ? loadArchive() : null]); S.loaded = true; merge(); render(); } finally { busy = false; $('refresh').classList.remove('spin'); } }
  function dialogs() {
    $('dlg-more').innerHTML = '<h2>More</h2>' + [['marine.html', 'Marine and surf', 'Coastal waters and buoys'], ['hrrr.html', 'RRFS and HRRR', '48-hour short-range models'], ['scorecard.html', 'Forecast scorecard', 'How the forecasts have verified'], ['paddle.html', 'Paddle conditions', 'Bay Area wind and water'], ['#about', 'About the station', 'Sources and how to read the display']].map(function (x) { return '<a class="row" href="' + x[0] + '"><span>' + x[1] + '<small>' + x[2] + '</small></span></a>'; }).join('') + '<button class="done">Close</button>';
    $('dlg-set').innerHTML = '<h2>Settings</h2><label class="row">Graphs open on<select id="s-p">' + PER.map(function (x) { return '<option value="' + x[0] + '">' + x[1] + '</option>'; }).join('') + '</select></label><label class="row">24-hour clock<input type="checkbox" id="s-c"></label><label class="row"><span>Refresh automatically<small>Every five minutes while open</small></span><input type="checkbox" id="s-a"></label><button class="done">Done</button>';
    $('s-p').value = set.period; $('s-c').checked = set.h24; $('s-a').checked = set.auto;
    $('s-p').onchange = function () { set.period = this.value; save(); render(); }; $('s-c').onchange = function () { set.h24 = this.checked; C.set24(set.h24); save(); render(); }; $('s-a').onchange = function () { set.auto = this.checked; save(); };
    ['dlg-more', 'dlg-set'].forEach(function (d) { var e = $(d); e.onclick = function (x) { if (x.target === e || x.target.closest('.done, a')) e.close(); }; });
    $('settings').onclick = function () { $('s-p').value = set.period; $('dlg-set').showModal(); };
  }
  $('mark').innerHTML = '<svg viewBox="0 -14 160 96" aria-hidden="true"><path d="M84.750 8.330A37.020 37.020 0 0 1 141 46.770" fill="none" stroke="#3fcdf2" stroke-width="4" stroke-linecap="round"/><path d="M2 80 58 30 58 50Z" fill="#cdf3ff"/><path d="M58 30 80 47 80 65 58 50Z" fill="#79dcf8"/><path d="M80 47 110 17 108 40 80 65Z" fill="#b9ecfd"/><path d="M110 17 158 80 108 40Z" fill="#2fb4e2"/><path d="M73 23.500A10.900 10.900 0 0 0 70.410 2.010A15 15 0 0 0 40.640 3.270A10.900 10.900 0 0 0 35 23.500Z" fill="#a9bdd6" stroke="#fff" stroke-width="3.200" stroke-linejoin="round"/><path d="M47.400 24.400L54 24.400L50 30.800L53.400 30.800L44.200 41.600L47.600 33.800L44.600 33.800Z" fill="#bff2ff"/></svg>';
  if (PREVIEW) { $('preview').hidden = false; $('preview').textContent = PREVIEW.note; }
  dialogs(); render(); refresh(true); $('refresh').onclick = function () { refresh(true); };
  window.addEventListener('hashchange', function () { render(); window.scrollTo(0, 0); });
  var wide = window.innerWidth, k; window.addEventListener('resize', function () { if (window.innerWidth === wide) return; wide = window.innerWidth; clearTimeout(k); k = setTimeout(render, 120); });
  setInterval(function () { if (!document.hidden && set.auto && !PREVIEW) refresh(false); }, 3e5); document.addEventListener('visibilitychange', function () { var c = S.loaded && current(); if (!document.hidden && !PREVIEW && c && nowMin() - c.t > 10) refresh(true); });
  window.__station = { S: S, current: current, days: days, periods: periods, events: events };
})();
