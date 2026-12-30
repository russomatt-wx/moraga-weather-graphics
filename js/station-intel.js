/* Diablo Labs: Atmospheric Intelligence.
 *
 * Turns station observations and optional fresh regional context into a short discussion. Rules only: no AI service,
 * and no paid calls. The same observations and context always give the same words. Runs in the browser and in Node (tests).
 *
 *   StationIntel.analyze(rows, now)              what the instruments show: trends and findings
 *   StationIntel.step(rows, now, previous)       the discussion, rewritten only when something meaningful changed
 *   StationIntel.replay(rows, from, to, every)   the day's discussions, rebuilt from the archive
 *
 * rows: [{t (epoch minutes), temp, dew, rh, wind, gust, dir, press, rate, rain, solar}], oldest first; null = missing.
 * A trend is reported only when its window is at least 70% covered. A finding that lacks data is left out.
 *
 * External sources (METARs, NWS discussions, marine layer, models) go through StationIntel.context: register
 * {id, label, read(now) -> [{text, valid_utc}]}. Historical prose remains station-only. regionalBrief adds current, time-checked MRMS/NWS context.
 */
(function (root, make) { if (typeof module === 'object' && module.exports) module.exports = make(); else root.StationIntel = make(); })(this, function () {
  'use strict';
  var LAT = 37.82, LON = -122.12, TZ = 'America/Los_Angeles';
  var STALE_MIN = 45, MAX_AGE_MIN = 180, QUIET_MIN = 60, LINGER_MIN = 120;
  var LIMITS = { temp: [-30, 130], dew: [-60, 100], rh: [0, 100], wind: [0, 150], gust: [0, 200], dir: [0, 360], press: [27, 32], rate: [0, 20], solar: [0, 1400], uv: [0, 16] };
  var ok = function (v) { return typeof v === 'number' && isFinite(v); };
  var good = function (k, v) { return ok(v) && (!LIMITS[k] || (v >= LIMITS[k][0] && v <= LIMITS[k][1])); };
  var avg = function (a) { return a.length ? a.reduce(function (x, y) { return x + y; }, 0) / a.length : null; };
  var fmtParts = new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit', hourCycle: 'h23' });
  function hour(t) { var p = fmtParts.format(new Date(t * 60000)).split(':'); return +p[0] + p[1] / 60; }
  function clock(t) { return new Date(t * 60000).toLocaleTimeString('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit' }); }
  function about(t) { var h = Math.round(hour(t)) % 24; return h === 0 ? 'midnight' : h === 12 ? 'noon' : (h % 12) + (h < 12 ? ' AM' : ' PM'); }
  var dayFmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
  function dayKey(t) { return dayFmt.format(new Date(t * 60000)); }
  function sunElevation(t) {
    var d = new Date(t * 60000), day = (d - Date.UTC(d.getUTCFullYear(), 0, 0)) / 864e5, g = 2 * Math.PI / 365 * (day - 1 + (d.getUTCHours() - 12) / 24);
    var dec = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
    var eq = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
    var ha = ((d.getUTCHours() * 60 + d.getUTCMinutes() + eq + 4 * LON) / 4 - 180) * Math.PI / 180, la = LAT * Math.PI / 180;
    return Math.asin(Math.sin(la) * Math.sin(dec) + Math.cos(la) * Math.cos(dec) * Math.cos(ha)) * 180 / Math.PI;
  }
  function clearSky(t) { var c = Math.sin(sunElevation(t) * Math.PI / 180); return c > 0 ? 1098 * c * Math.exp(-0.059 / c) : 0; }
  function phaseAt(t) {
    var e = sunElevation(t), rising = sunElevation(t + 10) > e, h = hour(t);
    if (e > 0) return rising || h < 12 ? 'morning' : e < 5 ? 'evening' : 'afternoon';
    return h >= 15 && h < 22 ? 'evening' : h >= 4 && h < 12 && e > -8 ? 'morning' : 'overnight';
  }
  var SECTORS = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'];
  var sector = function (deg) { return SECTORS[Math.round(deg / 45) % 8]; };

  /* ---- windows ---- */
  function slice(rows, a, b) { return rows.filter(function (r) { return r.t > a && r.t <= b; }); }
  function vals(rows, k) { return rows.map(function (r) { return r[k]; }).filter(function (v) { return good(k, v); }); }
  function endpoint(rows, t, k) { var v = vals(slice(rows, t - 25, t + (15)), k); return v.length >= 2 ? avg(v) : null; }
  // Change over the last `hours`, or null when the window is not covered well enough to call it a trend.
  function change(rows, now, k, hours) {
    var from = now - hours * 60, seen = {}, need = Math.max(3, Math.floor(hours * 2 * 0.7));
    slice(rows, from, now).forEach(function (r) { if (good(k, r[k])) seen[Math.floor((r.t - from) / 30)] = 1; });
    if (Object.keys(seen).length < Math.min(need, hours * 2)) return null;
    var a = endpoint(rows, from, k), b = endpoint(rows, now, k);
    return a === null || b === null ? null : b - a;
  }
  function windVector(rows) {
    var x = 0, y = 0, s = 0, n = 0;
    rows.forEach(function (r) { if (good('wind', r.wind)) { n++; if (good('dir', r.dir) && r.wind > 0) { x += r.wind * Math.sin(r.dir * Math.PI / 180); y += r.wind * Math.cos(r.dir * Math.PI / 180); s += r.wind; } } });
    if (n < 3 || s === 0) return null;
    return { dir: (Math.atan2(x, y) * 180 / Math.PI + 360) % 360, steady: Math.hypot(x, y) / s, speed: s / n };
  }

  function analyze(all, now, daily) {
    var rows = slice(all, now - 26 * 60, now), last = null;
    for (var i = rows.length - 1; i >= 0 && !last; i--) if (good('temp', rows[i].temp)) last = rows[i];
    var out = { now: now, through: last ? last.t : null, phase: phaseAt(now), findings: [], evidence: [], trends: {} };
    if (!last || now - last.t > STALE_MIN) { out.status = 'stale'; return out; }
    out.status = 'ok';
    // A late-but-fresh archive has an observed through-time, not an observation at the check time.
    // End the trend windows at that last usable measurement, and never read beyond it in replay.
    var checked = now;
    now = last.t;
    rows = slice(all, now - 26 * 60, now);
    out.phase = phaseAt(now);
    var D = {}; ['temp', 'dew', 'rh', 'press', 'wind'].forEach(function (k) { D[k] = {}; [1, 3, 6, 24].forEach(function (h) { D[k][h] = change(rows, now, k, h); }); });
    out.trends = D;
    var cur = {}; ['temp', 'dew', 'rh', 'press', 'solar'].forEach(function (k) { cur[k] = endpoint(rows, now, k); });
    var hour1 = slice(rows, now - 60, now), w1 = vals(hour1, 'wind'), g1 = vals(hour1, 'gust'), wind1 = w1.length >= 3 ? avg(w1) : null, gust1 = g1.length >= 3 ? Math.max.apply(null, g1) : null;
    var ph = out.phase, night = ph === 'overnight' || ph === 'evening', calm = wind1 !== null && wind1 < 2, dark = sunElevation(now - 90) < 0;
    var add = function (key, cls, priority, inferred, data) { out.findings.push({ key: key, cls: cls, priority: priority, inferred: !!inferred, data: data || {} }); };

    /* Rain. One bucket tip can be dew or drizzle drip, so rain needs 0.02 in within three hours. */
    var rainWin = function (a, b) { return slice(rows, now - a, now - b).filter(function (r) { return good('rate', r.rate); }); };
    var amount = function (rs) { return rs.reduce(function (s, r) { return s + (ok(r.rain) ? r.rain : r.rate / 6); }, 0); };
    var r1 = rainWin(60, 0), r3 = rainWin(180, 0), r6 = rainWin(360, 0), wetNow = r1.length >= 3 && r1.some(function (r) { return r.rate > 0; });
    // Regional radar is current, not historical replay. Preserve the previous wall-clock coverage
    // gates for station corroboration; do not let anchoring extend the rain confirmation window.
    var regionalR1 = slice(rows, checked - 60, checked).filter(function (r) { return good('rate', r.rate); });
    var regionalR3 = slice(rows, checked - 180, checked).filter(function (r) { return good('rate', r.rate); });
    var regionalWet = regionalR3.length >= 9 && amount(regionalR3) >= 0.02 &&
      regionalR1.length >= 3 && regionalR1.some(function (r) { return r.rate > 0; });
    if (r3.length >= 9 && amount(r3) >= 0.02) {
      if (wetNow) {
        var before = rainWin(360, 90), peak = Math.max.apply(null, r1.map(function (r) { return r.rate; }));
        var older = slice(r3, now - 180, now - 60), op = older.length ? Math.max.apply(null, older.map(function (r) { return r.rate; })) : 0;
        var first = r6.filter(function (r) { return r.rate > 0; })[0];
        if (before.length >= 6 && amount(before) < 0.01) add('rain', 'onset', 100, 0, { since: first.t, total: amount(r3) });
        else add('rain', peak > op * 1.5 && peak >= 0.1 ? 'heavier' : peak < op * 0.5 ? 'easing' : 'steady', 92, 0, { total: amount(rainWin(1440, 0)), peak: peak });
      } else {
        var wet = r3.filter(function (r) { return r.rate > 0; });
        add('rain', 'ended', 88, 0, { at: wet[wet.length - 1].t, total: amount(rainWin(1440, 0)) });
      }
    }
    /* Pressure. The atmosphere's daily tide moves pressure about 0.03 in from late morning to late afternoon. */
    var p3 = D.press[3], p24 = D.press[24], h = hour(now);
    if (p3 !== null) {
      var tidal = p3 < 0 ? h >= 11 && h <= 17 : h >= 6 && h <= 11, fast = Math.abs(p3) >= (tidal ? 0.085 : 0.06), move = Math.abs(p3) >= 0.025, tide = tidal && p3 < 0 && p3 > -0.05;
      if (move) add('pressure', (p3 < 0 ? 'fall' : 'rise') + (fast ? '-fast' : ''), fast ? 80 : tide ? 30 : 56, 0, { d: p3, d24: p24, tide: tide });
      else if (p24 !== null && Math.abs(p24) >= 0.15) add('pressure', p24 < 0 ? 'lower' : 'higher', 50, 0, { d: p3, d24: p24 });
    }
    /* Wind. A shift counts only when both periods had a real, steady wind. */
    var v1 = windVector(slice(rows, now - 90, now)), v0 = windVector(slice(rows, now - 360, now - 150)), shifted = false;
    if (v1 && v0 && v1.speed >= 2.5 && v0.speed >= 2.5 && v1.steady >= 0.6 && v0.steady >= 0.6) {
      var turn = ((v1.dir - v0.dir + 540) % 360) - 180;
      if (Math.abs(turn) >= 60) { shifted = true; add('shift', sector(v1.dir), 78, 0, { from: sector(v0.dir), to: sector(v1.dir), veer: turn > 0 }); }
    }
    var earlier = vals(slice(rows, now - 240, now - 60), 'wind'), w0 = earlier.length >= 9 ? avg(earlier) : null;
    if (wind1 !== null && w0 !== null) {
      if (wind1 - w0 >= 3 && wind1 >= 5) add('wind', 'rising', 66, 0, { gust: gust1, from: v1 && v1.steady > 0.5 ? sector(v1.dir) : null });
      else if (gust1 >= 20) add('wind', 'gusty', 70, 0, { gust: gust1 });
      else if (w0 - wind1 >= 2 && w0 >= 3.5) add('wind', calm ? 'calmed' : 'easing', 44, 0, {});
    }
    /* Temperature, moisture and what they say together. */
    var t1 = D.temp[1], t3 = D.temp[3], d3 = D.dew[3], h3 = D.rh[3], spread = cur.temp !== null && cur.dew !== null ? cur.temp - cur.dew : null;
    var raining = out.findings.some(function (f) { return f.key === 'rain' && f.cls !== 'ended'; });
    // Observational context for the writer, not an additional finding or trigger.
    out.observed = { temp3: t3, spread: spread, rh: cur.rh, rainPeak1: r1.length >= 3 ? Math.max.apply(null, r1.map(function (r) { return r.rate; })) : null, latestRainRate: regionalR1.length && checked - regionalR1[regionalR1.length - 1].t <= 20 ? regionalR1[regionalR1.length - 1].rate : null, regionalWet: regionalWet };
    if (t3 !== null) {
      if (t1 !== null && t1 <= -5 && !(ph === 'evening')) add('temp', 'drop', 84, 0, { d: t1 });
      else if (raining) { /* rain sentence covers it */ }
      else if (!night && t3 >= 4) {
        if (d3 !== null && h3 !== null && Math.abs(d3) <= 2.5 && h3 <= -8) add('temp', 'mixing', 60, 1, { d: t3 });
        else if (d3 !== null && d3 <= -3) add('temp', 'mixing-dry', 64, 1, { d: t3, dew: d3 });
        else if (d3 !== null && d3 >= 3) add('temp', 'warm-moist', 60, 1, { d: t3, dew: d3 });
        else add('temp', 'warming', 52, 0, { d: t3 });
      }
      else if (ph === 'morning' && t3 < 4 && sunElevation(now) > 8) add('temp', 'slow-warm', 50, 0, { d: t3, humid: cur.rh !== null && cur.rh >= 90 });
      else if (ph === 'morning') add('temp', t3 <= -1.5 ? 'dawn-cool' : 'dawn-level', 46, 0, { d: t3 });
      else if (ph === 'afternoon' || !dark) add('temp', t3 >= 1.5 ? 'warming' : t3 <= -2 ? 'past-peak' : 'plateau', 46, 0, { d: t3 });
      else if (night) {
        var rateH = t3 / 3;
        if (t3 >= 2) add('temp', 'night-warm', 74, 1, { d: t3, calm: calm });
        else if (rateH <= -2.2) add('temp', calm ? 'radiating' : 'cooling', 58, calm, { d: t3 });
        else if (rateH <= -0.7) add('temp', 'slow-cool', 48, 0, { d: t3, windy: wind1 !== null && wind1 >= 4 });
        else add('temp', 'holding', 54, 1, { d: t3, calm: calm, damp: spread !== null && spread <= 3 });
      }
    }
    if (spread !== null && cur.rh !== null && !raining) {
      if (spread <= 2.5 && cur.rh >= 95) add('moist', 'saturated', 52, 1, { calm: calm });
      else if (d3 !== null && d3 >= 4 && !(t3 !== null && t3 >= 3 && !night)) add('moist', 'moistening', 62, 0, { d: d3 });
      else if (d3 !== null && d3 <= -4 && !out.findings.some(function (f) { return f.cls === 'mixing-dry'; })) add('moist', 'drying', 64, 0, { d: d3 });
      else if (night && spread <= 6 && h3 !== null && h3 >= 4) add('moist', 'recovering', 40, 0, { spread: spread });
    }
    /* Sunlight against a clear sky. */
    var sol = vals(hour1, 'solar'), el = sunElevation(now - 30);
    if (sol.length >= 3 && el >= 18) {
      var ratio = avg(hour1.filter(function (r) { return good('solar', r.solar); }).map(function (r) { return r.solar / clearSky(r.t); }));
      add('sun', ratio >= 0.8 ? 'clear' : ratio >= 0.45 ? 'filtered' : 'dim', 42, 1, { ratio: ratio });
    }
    /* Against this time yesterday. */
    var y = D.temp[24], yd = D.dew[24];
    if (y !== null && Math.abs(y) >= 5) add('yesterday', y > 0 ? 'warmer' : 'cooler', Math.abs(y) >= 10 ? 57 : 45, 0, { d: y, dew: yd });
    /* Against the station's recent days. Counts back over complete, consecutive days only. */
    var today = dayKey(now), past = (daily || []).filter(function (d) { return d.d < today; }).sort(function (a, b) { return a.d < b.d ? 1 : -1; });
    if (ph === 'morning' && sunElevation(now) > 3 || ph === 'evening') {
      var side = ph === 'morning' ? 'low' : 'high', mine = vals(rows.filter(function (r) { return dayKey(r.t) === today; }), 'temp');
      var mark = mine.length >= 24 ? Math[side === 'low' ? 'min' : 'max'].apply(null, mine) : null, days = 0;
      while (mark !== null && days < past.length && ok(past[days][side === 'low' ? 'lo' : 'hi']) && (side === 'low' ? past[days].lo > mark + 0.6 : past[days].hi < mark - 0.6)) days++;
      if (days >= 7) add('recent', side, 55, 0, { v: mark, days: days });
    }
    out.findings.sort(function (a, b) { return b.priority - a.priority; });

    var ev = function (label, v, unit, digits) { if (v !== null) out.evidence.push({ label: label, value: (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(digits) + unit }); };
    ev('Temp, 3 h', t3, '°F', 1); ev('Dew point, 3 h', d3, '°F', 1); ev('Pressure, 3 h', p3 === null ? null : Math.round(p3 * 100) / 100, ' inHg', 2);
    if (wind1 !== null) out.evidence.push({ label: 'Mean wind, 1 h', value: windTxt(wind1, 1) });
    return out;
  }

  /* ---- prose ---- */
  function windTxt(mph, digits) { var U = typeof window !== 'undefined' ? window.DWLUnits : null, v = U ? U.windMph(mph) : mph, unit = U ? U.windUnit() : 'mph'; return (digits ? v.toFixed(digits) : Math.round(v)) + ' ' + unit; }
  function deg(v) { var n = Math.round(Math.abs(v)); return n + (n === 1 ? ' degree' : ' degrees'); }
  // Quote rates without implying an instantaneous rate is an accumulation.
  function rateTxt(v) { return (v < 0.1 ? v.toFixed(2) : v.toFixed(1)) + ' in/hr'; }
  function pick(list, seed) { return list[seed % list.length]; }
  function sentence(f, a, seed, has, going) {
    var d = f.data, k = f.key + ':' + f.cls, since = going ? ' since about ' + about(going) : '';
    var dayword = { morning: 'this morning', afternoon: 'this afternoon', evening: 'this evening', overnight: 'overnight' }[a.phase];
    switch (k) {
      case 'rain:onset': return 'Rain returned around ' + clock(d.since) + ' after a dry stretch.';
      case 'rain:heavier': return 'Rain has picked up ' + dayword + ', with peak rates near ' + rateTxt(d.peak) + ' in the past hour.';
      case 'rain:easing': return 'Rain has eased from its earlier intensity, although the gauge still registered rain in the past hour.';
      case 'rain:steady': return d.peak >= 0.3 ? 'The station recorded heavy rain in the past hour, with a peak near ' + rateTxt(d.peak) + '.' : 'Rain has continued over the past hour, with little change in its peak intensity.';
      case 'rain:ended': return 'The gauge last recorded rain around ' + clock(d.at) + '; the recent lull does not establish that the storm is over.';
      case 'pressure:fall-fast': return (has.rain && has.rain.cls !== 'ended' ? 'The barometer has been falling at the same time' : 'Pressure has fallen quickly') + ', down about ' + Math.abs(d.d).toFixed(2) + ' inHg in three hours. ' + (has.shift ? 'The concurrent change in wind direction is consistent with a change in the weather pattern, though the station alone cannot identify a front.' : has.rain && has.rain.cls !== 'ended' ? 'The concurrent rain and falling pressure suggest continued storm activity, but these measurements alone cannot establish when the rain will let up.' : 'That is a larger fall than the typical daily pressure fluctuation.');
      case 'pressure:rise-fast': return 'Pressure has risen about ' + d.d.toFixed(2) + ' inHg in three hours' + (has.rain && has.rain.cls === 'easing' ? ' as the rain has eased; neither trend by itself confirms an end to the storm.' : has.shift ? ', and the wind has also changed direction.' : ', faster than the typical daily pressure fluctuation.');
      case 'pressure:fall': return d.tide ? 'Pressure has edged down, a change consistent with the usual afternoon fluctuation.'
        : 'Pressure ' + (going ? 'has been slipping' + since : 'has edged lower') + (d.d24 !== null && d.d24 <= -0.15 ? ' and is now ' + Math.abs(d.d24).toFixed(2) + ' inHg below this time yesterday.' : '.');
      case 'pressure:rise': return 'Pressure ' + (going ? 'has been rising' + since : 'is slowly recovering') + (d.d24 !== null && d.d24 <= -0.15 ? ', retracing part of the past day’s decline.' : d.d24 !== null && d.d24 >= 0.15 ? ' and is ' + d.d24.toFixed(2) + ' inHg above this time yesterday.' : '.');
      case 'pressure:lower': return pick(['Pressure remains ' + Math.abs(d.d24).toFixed(2) + ' inHg below this time yesterday, though it has changed little in the past three hours.',
        'Pressure is ' + Math.abs(d.d24).toFixed(2) + ' inHg lower than a day ago, although the fall has paused over the past three hours.'], seed);
      case 'pressure:higher': return 'Pressure has settled ' + d.d24.toFixed(2) + ' inHg higher than a day ago.';
      case 'shift:' + f.cls: return 'The prevailing wind has shifted from the ' + d.from + ' to the ' + d.to + (has.pressure ? '.' : ', with little corresponding change in pressure. Local terrain may be influencing the wind.');
      case 'wind:rising': return 'Winds are picking up' + (d.from ? ' from the ' + d.from : '') + (d.gust ? ', with gusts to ' + windTxt(d.gust) + ' in the past hour.' : '.');
      case 'wind:gusty': return 'Gusts have reached ' + windTxt(d.gust) + ' in the past hour.';
      case 'wind:calmed': return a.phase === 'evening' || a.phase === 'overnight' ? 'The breeze has faded to near calm after dark, consistent with lighter winds near the surface.' : 'The breeze has died away to near calm.';
      case 'wind:easing': return 'Winds are easing back from their earlier pace.';
      case 'temp:drop': return 'Temperature has dropped ' + deg(d.d) + ' within the hour, an abrupt change for this part of the day.';
      case 'temp:mixing': return pick(['Temperatures have climbed ' + deg(d.d) + ' in three hours while the dew point has barely moved. The drop in relative humidity is mainly a consequence of warmer air, rather than evidence of a large loss of moisture.',
        'Daytime heating has warmed the valley by ' + deg(d.d) + ' in three hours. A nearly unchanged dew point suggests that the air is warming without much change in its moisture content.'], seed);
      case 'temp:mixing-dry': return 'The air has warmed ' + deg(d.d) + ' in three hours as the dew point has fallen ' + deg(d.dew) + '. Mixing with drier air aloft is one possible explanation.';
      case 'temp:warm-moist': return 'Temperature and dew point are rising together, up ' + deg(d.d) + ' and ' + deg(d.dew) + ' in three hours; surface moisture is evaporating or moister air is moving in.';
      case 'temp:warming': return 'Temperatures have gained ' + deg(d.d) + ' over the past three hours' + (a.phase === 'morning' ? ' as the morning recovery takes hold.' : ' and are still edging upward.');
      case 'temp:slow-warm': return (d.d < 1.5 ? 'The morning recovery has barely begun' : 'The morning recovery is slow, with only ' + deg(d.d) + ' of warming in three hours') + (d.humid ? '; humid air near the ground is consistent with a shallow inversion that has yet to mix out.' : '.');
      case 'temp:dawn-cool': return 'Cooling has carried through to daybreak, with another ' + deg(d.d) + ' lost in the past three hours.';
      case 'temp:dawn-level': return 'Temperatures have levelled off near daybreak, with the overnight cooling largely spent.';
      case 'temp:past-peak': return 'The day’s heating has peaked, and temperatures have slipped back ' + deg(d.d) + ' over three hours.';
      case 'temp:plateau': return 'Temperatures have changed little ' + dayword + '.';
      case 'temp:night-warm': return 'Temperatures have risen ' + deg(d.d) + ' in three hours after dark, which radiational cooling cannot explain; cloud cover, mixing from aloft or milder air moving in would each fit.';
      case 'temp:radiating': return 'Temperatures are falling quickly under a nearly calm wind, down ' + deg(d.d) + ' in three hours, a pattern consistent with radiational cooling and a strengthening surface inversion.';
      case 'temp:cooling': return 'Evening cooling has been brisk, with a drop of ' + deg(d.d) + ' in three hours despite some wind.';
      case 'temp:slow-cool': return 'Cooling is gradual, about ' + deg(d.d) + ' in three hours' + (d.windy ? ', even with a breeze at the station.' : '.');
      case 'temp:holding': if (d.damp) return 'Cooling has nearly stopped, with the air close to saturation. Moist conditions may be limiting further cooling.'; return pick(['Temperatures have barely moved in three hours' + (d.calm ? ' despite a nearly calm wind' : '') + '. Cloud or moisture aloft could be limiting heat loss, though the station cannot confirm either.',
        'The usual ' + (a.phase === 'evening' ? 'evening' : 'overnight') + ' cooling has stalled' + (d.calm ? ' even with near-calm air' : '') + '. Cloud cover could account for that, but the station cannot confirm it.'], seed);
      case 'moist:saturated': return 'The air at the station is close to saturation' + (d.calm ? ', and with little wind, dew or patchy valley fog is possible.' : '.');
      case 'moist:moistening': return 'Dew point has risen ' + deg(d.d) + ' in three hours, indicating an increase in moisture despite any temperature changes.';
      case 'moist:drying': return 'Dew point is down ' + deg(d.d) + ' in three hours, an actual drying of the air rather than an effect of temperature.';
      case 'moist:recovering': return 'Humidity is recovering, with temperature and dew point now within ' + deg(d.spread) + ' of each other.';
      case 'sun:clear': return 'Measured sunlight is close to its clear-sky potential.';
      case 'sun:filtered': return 'Sunlight is running at about ' + Math.round(d.ratio * 10) * 10 + '% of its clear-sky potential, consistent with broken or thin cloud.';
      case 'sun:dim': return 'Sunlight is well below its clear-sky potential, a sign that cloud or shading may be limiting daytime heating.';
      case 'recent:low': return 'This morning’s low of ' + Math.round(d.v) + '° was lower than the previous ' + d.days + ' reported daily lows.';
      case 'recent:high': return 'Today’s high of ' + Math.round(d.v) + '° was higher than the previous ' + d.days + ' reported daily highs.';
      case 'yesterday:warmer': case 'yesterday:cooler':
        var same = ok(d.dew) && Math.abs(d.dew) >= 5 && (d.dew > 0) === (d.d > 0);
        return 'It is ' + deg(d.d) + ' ' + f.cls + ' than this time yesterday' + (same ? ', and the dew point is ' + (d.dew > 0 ? 'higher' : 'lower') + ' by ' + deg(d.dew) + ', consistent with a different air mass.' : '.');
    }
    return null;
  }
  var STRONG = 78; // findings at or above this are rewritten at once; others wait QUIET_MIN after the last rewrite
  function signature(a) { return a.findings.slice(0, 4).map(function (f) { return f.key + ':' + f.cls; }).sort().join('|'); }
  // written: when the prose was composed. only: the findings it covers, to refresh its figures without changing the story.
  function compose(a, started, written, only) {
    var has = {}, used = [], seed = Math.floor(written / 1440); a.findings.forEach(function (f) { has[f.key] = f; });
    var strong = a.findings.filter(function (f) { return f.priority >= STRONG; }).length, room = strong >= 3 ? 5 : strong ? 4 : 3, text = [];
    var list = only ? only.map(function (k) { return a.findings.filter(function (f) { return f.key + ':' + f.cls === k; })[0]; }) : a.findings; if (only) room = only.length;
    list.forEach(function (f) {
      if (text.length >= room) return;
      if (f.key === 'moist' && f.cls === 'recovering' && text.length >= 2) return;
      var began = started[f.key + ':' + f.cls], s = sentence(f, a, seed, has, began && written - began >= 90 ? began : null);
      if (s) { text.push(s); used.push(f.key + ':' + f.cls); }
    });
    if (!text.length) {
      var covered = ['temp', 'dew', 'press', 'wind'].every(function (k) { return a.trends[k][3] !== null; });
      text.push(covered ? 'The station has seen little meaningful change in temperature, moisture, pressure or wind over the past three hours.' : 'There are not enough recent measurements to identify a reliable trend across the station’s instruments.');
    } else if (used.some(function (k) { return k.indexOf('rain:') === 0 && k !== 'rain:ended'; }) && a.observed && a.observed.spread !== null && a.observed.spread <= 2.5 && a.observed.rh >= 95 && a.observed.temp3 !== null && Math.abs(a.observed.temp3) <= 1.5 && !used.some(function (k) { return k.indexOf('temp:') === 0; })) {
      text.push((a.phase === 'evening' || a.phase === 'overnight') ? 'The air is nearly saturated, and the usual nighttime cooling has largely stalled.' : 'The air is nearly saturated, with little temperature change in the past three hours.');
    }
    return { text: text.join(' '), used: used };
  }

  // previous: the record returned last time (or null). Returns a new record; `rewritten` says whether the prose changed.
  function step(rows, now, previous, daily) {
    var a = analyze(rows, now, daily), prev = previous && previous.version === 1 ? previous : null;
    if (a.status !== 'ok') {
      return { version: 1, status: 'stale', checked: now, through: a.through, written: prev ? prev.written : null, signature: null, started: {}, seen: {}, rewritten: false, evidence: [],
        text: a.through ? 'The last usable observation is from ' + clock(a.through) + '. Analysis resumes when the station reports again.' : 'No recent station observations are available to analyze.', change: null, external: [] };
    }
    // A finding that flickers around its threshold is the same development: it stays known for two hours.
    var sig = signature(a), started = {}, seen = {}, live = prev && prev.status === 'ok' && now - prev.checked < 120 ? prev : null, here = {};
    if (live) Object.keys(live.seen).forEach(function (k) { if (now - live.seen[k] <= LINGER_MIN) { seen[k] = live.seen[k]; started[k] = live.started[k]; } });
    var fresh = a.findings.filter(function (f) { return !seen[f.key + ':' + f.cls]; })[0] || null;
    a.findings.forEach(function (f) { var k = f.key + ':' + f.cls; here[k] = 1; seen[k] = now; started[k] = started[k] || now; });
    var age = live ? now - live.written : Infinity;
    // A narrative about a measurable developing event cannot keep an obsolete claim beside new contradictory evidence.
    var lostMaterial = live && live.used.some(function (k) { return /^(rain|pressure|temp|shift|wind):/.test(k) && !here[k]; });
    var changed = age >= MAX_AGE_MIN || (age >= 10 && lostMaterial) || (fresh && fresh.priority >= STRONG && age >= 10) ||
      (age >= QUIET_MIN && ((fresh && fresh.priority >= 54) || (live.lead && !here[live.lead]) || !live.used.every(function (k) { return here[k]; }) || phaseAt(live.basis && ok(live.basis.through) ? live.basis.through : live.written) !== a.phase));
    var NAMES = { rain: 'Rain', pressure: 'Pressure', shift: 'Wind shift', wind: 'Wind', temp: 'Temperature', moist: 'Moisture', sun: 'Sunlight', recent: 'Temperature', yesterday: null };
    var rec = { version: 1, status: 'ok', checked: now, through: a.through, started: started, seen: seen, evidence: a.evidence, phase: a.phase, rewritten: !!changed, external: [] };
    if (changed) {
      rec.written = now; rec.signature = sig; rec.lead = a.findings[0] ? a.findings[0].key + ':' + a.findings[0].cls : null; var c = compose(a, started, now); rec.text = c.text; rec.used = c.used; rec.figures = now;
      rec.change = fresh && live && fresh.priority >= 54 && NAMES[fresh.key] ? NAMES[fresh.key] : null;
      rec.basis = { temp: a.trends.temp[3], dew: a.trends.dew[3], press: a.trends.press[3], through: a.through };
    } else {
      rec.written = live.written; rec.signature = live.signature; rec.lead = live.lead; rec.used = live.used; rec.text = live.text; rec.figures = live.figures;
      // Same story, newer numbers: the amounts quoted keep pace with the figures shown beside them.
      if (live.used.length && live.used.every(function (k) { return here[k]; })) { rec.text = compose(a, started, live.written, live.used).text; if (a.through !== live.through) rec.figures = now; }
      rec.change = live.change; rec.basis = live.basis; }
    context.forEach(function (c) { try { (c.read(now) || []).forEach(function (x) { rec.external.push({ source: c.label, text: x.text, valid_utc: x.valid_utc }); }); } catch (e) { /* an outside source never blocks the station analysis */ } });
    return rec;
  }
  function replay(rows, from, to, every, daily) {
    var log = [], prev = null;
    for (var t = from; t <= to; t += every || 10) { prev = step(rows, t, prev, daily); if (prev.rewritten && prev.status === 'ok') log.push(prev); }
    return { log: log, last: prev };
  }

  // Current context only: radar estimates and the NWS's own regional discussion, never retroactively inserted into history.
  // The radar script supplies independent MRMS rain-area fractions and estimated rates, not gauge accumulations or motion.
  function regionalBrief(a, now, feeds) {
    if (!a || a.status !== 'ok' || !ok(a.through) || now - a.through > STALE_MIN || !feeds || !a.observed) return null;
    var scan = feeds.radar && feeds.radar.now, afd = feeds.regional && feeds.regional.regional && feeds.regional.regional.nws_discussions && feeds.regional.regional.nws_discussions.MTR;
    function time(s) { return typeof s === 'string' ? Date.parse(s) / 60000 : NaN; }
    function fresh(t, max) { return ok(t) && now - t >= -5 && now - t <= max; }
    var rt = time(scan && scan.utc), at = time(afd && afd.issued), packageTime = time(feeds.regional && feeds.regional.generated_at);
    function town(id) {
      var v = scan && scan.towns && scan.towns[id];
      return Array.isArray(v) && ok(v[0]) && v[0] >= 0 && v[0] <= 1 && ok(v[1]) && v[1] >= 0 && v[1] <= 20 ? { share: v[0], rate: v[1] } : null;
    }
    var local = town('moraga');
    if (!fresh(rt,25) || !local || local.share < 0.25) return null;
    var p = a.observed.rainPeak1, latest = a.observed.latestRainRate;
    var wet = a.observed.regionalWet;
    if (!wet && !(ok(latest) && latest > 0)) return null; // no speculative "front over the station" from neighboring pixels alone
    var sites = [['downtownoakland','Oakland'],['berkeleyhills','Berkeley Hills'],['lafayette','Lafayette'],['concordairport','Concord'],['doughertyvalley','Dougherty Valley'],['clayton','Clayton'],['danville','Danville']];
    var measured = sites.map(function (s) { return { name:s[1], radar:town(s[0]) }; }).filter(function (s) { return s.radar !== null; });
    var rainy = measured.filter(function (s) { return s.radar.share >= 0.25; });
    var westWet = rainy.some(function (s) { return /Oakland|Berkeley/.test(s.name); });
    var eastWet = rainy.some(function (s) { return /Concord|Clayton|Dougherty|Danville/.test(s.name); });
    var widespread = rainy.length >= 4 && westWet && eastWet;
    // Only use a frontal diagnosis if explicitly present in a current near-term NWS discussion, with a local/radar match.
    // Restrict to the opening short-term paragraph(s), not references to a different system days away.
    var short = afd && typeof afd.short_term === 'string' ? afd.short_term.slice(0, 1050).replace(/\s+/g, ' ') : '';
    var front = short.match(/\b((?:powerful|strong|vigorous)\s+)?cold front\b/i);
    var around = front ? short.slice(Math.max(0,front.index-100),front.index+front[0].length+230) : '';
    var move = /\b(?:will|is|continues to|begins to|expected to)\s+(?:push|move|cross|sweep|pass|advance|progress|track)/i.test(around);
    var currentPeriod = /\b(?:this afternoon|this evening|tonight|today|overnight)\b/i.test(around);
    var area = /\b(?:our area|Bay Area|North Bay|East Bay|region)\b/i.test(around);
    var hasFront = widespread && fresh(packageTime,90) && fresh(at,360) && front && move && currentPeriod && area;
    var heavy = ok(p) && p >= 0.3, phr = [];
    if (hasFront) {
      var adjective = front[1] ? front[1].trim().toLowerCase() + ' ' : '';
      phr.push('MRMS radar shows Moraga within the broad rain shield of the ' + adjective + 'cold front identified by NWS.');
    } else if (widespread) phr.push('MRMS radar shows widespread rain across the East Bay and Diablo Valley.');
    else phr.push('MRMS radar detects rain over Moraga.');
    // Prioritize the dominant dynamics and local observations; source times remain in the footer.
    var stronger = rainy.filter(function (s) { return s.radar.rate >= 0.3 && s.radar.rate >= local.rate + 0.10; }).sort(function (x,y) { return y.radar.rate - x.radar.rate; }).slice(0,2);
    if (stronger.length) phr.push('Radar estimates higher rates near ' + stronger.map(function (s) { return s.name; }).join(' and ') + '.');
    if (heavy) phr.push('Heavy rain at the station peaked near ' + rateTxt(p) + ' in the last observed hour.');
    else if (ok(p) && p > 0) phr.push('Station rain rates peaked near ' + rateTxt(p) + ' in the last observed hour.');
    else if (wet || (ok(latest) && latest > 0)) phr.push('Station observations confirm rain.');
    if (hasFront) {
      var llj = short.match(/\b(?:H85|850\s*(?:mb|hPa))\s+(?:LLJ|low.level jet)(?:\s+of)?\s+(\d{2,3})\s*[-–]\s*(\d{2,3})\s*(?:kts?|knots)\b/i);
      if (llj && +llj[1] >= 20 && +llj[2] >= +llj[1] && +llj[2] <= 150) phr.push('A ' + llj[1] + '–' + llj[2] + ' kt low-level jet at 850 mb supports strong moisture transport.');
    }
    var pressure = a.trends.press[3];
    if (ok(pressure)) {
      if (Math.abs(pressure) < 0.025) phr.push(hasFront ? 'Steady pressure leaves frontal passage unconfirmed; watch for cooling and a wind shift.' : 'Pressure is steady over three hours.');
      else if (pressure < 0) phr.push(hasFront ? 'Falling pressure suggests frontal passage remains unconfirmed.' : 'Pressure fell over three hours.');
      else phr.push(hasFront ? 'Rising pressure suggests a possible postfrontal transition; look for corroborating cooling and a wind shift.' : 'Pressure rose over three hours.');
    }
    return {text:phr.join(' '), radarAt:rt, nwsAt:hasFront ? at : null, stationAt:a.through, checked:now};
  }

  var context = [];
  return { analyze: analyze, step: step, replay: replay, change: change, sunElevation: sunElevation, clearSky: clearSky, phaseAt: phaseAt, regionalBrief: regionalBrief, context: context, STALE_MIN: STALE_MIN };
});
