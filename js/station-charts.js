/* Station page charts: plain SVG, drawn at the size of their container. Gaps in the data stay gaps. */
window.StationCharts = (function () {
  'use strict';
  var TZ = 'America/Los_Angeles', off = {}, ok = function (v) { return typeof v === 'number' && isFinite(v); };
  var F = new Intl.DateTimeFormat('en-US', { timeZone: TZ, year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', hourCycle: 'h23' });
  // Minutes to add to UTC for Pacific time, worked out once per hour of data so that clock changes land correctly.
  function offset(t) { var k = Math.floor(t / 60); if (!(k in off)) { var p = {}; F.formatToParts(new Date(k * 36e5)).forEach(function (x) { p[x.type] = +x.value; }); off[k] = (Date.UTC(p.year, p.month - 1, p.day, p.hour) - k * 36e5) / 6e4; } return off[k]; }
  function fmt(t, o) { return new Date(t * 6e4).toLocaleString('en-US', Object.assign({ timeZone: TZ }, o)); }
  var uid = 0, clock24 = false, T0 = { hi: '#35d0ee', now: '#8cc0ff', rain: '#3b82f6', wind: '#7fd6ee', gust: '#276f8c', ring: '#0d1929', steps: ['#28638c', '#2f83ad', '#62bcdc', '#c4eefa'] };
  function time(t) { return fmt(t, clock24 ? { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' } : { hour: 'numeric', minute: '2-digit' }); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function nice(lo, hi, n) { var raw = (hi - lo) / n || 1, p = Math.pow(10, Math.floor(Math.log10(raw))), s = [1, 2, 2.5, 5, 10].map(function (m) { return m * p; }).find(function (x) { return x >= raw * 0.999; }); var a = [], v = Math.ceil(lo / s - 1e-9) * s; for (; v <= hi + s * 1e-6; v += s) a.push(Math.abs(v) < 1e-9 ? 0 : v); return { step: s, ticks: a }; }
  function digits(step) { return step >= 1 && step % 1 === 0 ? 0 : step >= 0.1 && (step * 10) % 1 < 1e-9 ? 1 : 2; }
  function timeTicks(t0, t1, w) {
    var span = t1 - t0, every, out = [], t, l;
    if (span <= 2.2 * 1440) { every = [1, 2, 3, 4, 6, 12, 24].find(function (h) { return span / 60 / h <= w / 62; }) * 60;
      for (t = Math.ceil(t0 / 60) * 60; t <= t1; t += 60) { l = t + offset(t); if (l % every === 0) { var h = (l / 60) % 24; out.push([t, clock24 ? String(h).padStart(2, '0') + ':00' : (h % 12 || 12) + (h < 12 ? ' AM' : ' PM')]); } }
    } else if (span > 100 * 1440) { every = Math.ceil(span / 43800 / (w / 34));
      for (t = Math.ceil(t0 / 60) * 60; t <= t1; t += 60) { var u = new Date((t + offset(t)) * 6e4); if (u.getUTCDate() === 1 && u.getUTCHours() === 0 && u.getUTCMonth() % every === 0) out.push([t, fmt(t, { month: 'short' })]); }
    } else { every = [1, 2, 3, 7, 14, 30].find(function (d) { return span / 1440 / d <= w / 58; }) || 30;
      for (t = Math.ceil(t0 / 60) * 60; t <= t1; t += 60) { l = t + offset(t); if (l % 1440 === 0 && (l / 1440) % every === 0) out.push([t, fmt(t, span < 8.5 * 1440 && every === 1 ? { weekday: 'short' } : { month: 'short', day: 'numeric' })]); } }
    return out;
  }
  function plot(el, h, label) {
    el.className = 'plot'; var w = Math.max(240, el.clientWidth); el.innerHTML = '<svg viewBox="0 0 ' + w + ' ' + h + '" height="' + h + '" role="img" aria-label="' + esc(label) + '"></svg><div class="tip"></div>';
    return { w: w, h: h, svg: el.firstChild, tip: el.lastChild, el: el };
  }
  function empty(el, text) { el.className = 'empty'; el.textContent = text; }
  // Beside the selected point, level with it, and always inside the chart.
  function tipAt(p, x, y, html) { p.tip.innerHTML = html; p.tip.className = 'tip on'; var tw = p.tip.offsetWidth, th = p.tip.offsetHeight, lx = x + 14 + tw > p.w ? x - tw - 14 : x + 14; p.tip.style.transform = 'translate(' + Math.round(Math.max(0, Math.min(p.w - tw, lx))) + 'px,' + Math.round(Math.max(0, Math.min(p.h - th - 4, y - th / 2))) + 'px)'; }
  function stamp(t) { return fmt(t, { weekday: 'short', month: 'short', day: 'numeric' }) + ', ' + time(t) + ' PT'; }
  function row(color, name, value, unit) { return '<div><span>' + (color ? '<i style="background:' + color + '"></i>' : '') + name + '</span><b>' + value + (unit ? '<small>' + unit.trim() + '</small>' : '') + '</b></div>'; }
  var held = null; // on a touch screen the reading stays up after the finger lifts, until the next tap elsewhere
  document.addEventListener('pointerdown', function (e) { if (held && !held.el.contains(e.target)) { held.hide(); held = null; } });
  function hover(p, move, hide) {
    var on = function (e) { var r = p.svg.getBoundingClientRect(); move((e.clientX - r.left) * p.w / r.width); };
    p.el.onpointermove = on; p.el.onpointerdown = function (e) { if (held && held.el !== p.el) held.hide(); held = { el: p.el, hide: hide }; on(e); }; p.el.onpointerleave = function (e) { if (e.pointerType === 'mouse') hide(); }; p.el.onpointercancel = hide;
  }
  // o: {rows, series:[{k,name,color,dash,area,bar,dot,digits,unit,axis}], t0, t1, step, unit, h, label, zero, min, max, compact, pad, axisUnit, rightAxis:{min,max,unit,color}}
  function lines(el, o) {
    var rows = o.rows.filter(function (r) { return r.t >= o.t0 && r.t <= o.t1; }), S = o.series.filter(function (s) { return rows.some(function (r) { return ok(r[s.k]); }); });
    if (!S.length) return empty(el, o.none || 'No observations in this period.');
    // Percentages never determine the temperature domain. If no temperature
    // data exists for a mixed selection, use the available RH data on its own scale.
    var right = o.rightAxis && S.some(function (s) { return s.axis === 'right'; }) && S.some(function (s) { return s.axis !== 'right'; }) ? o.rightAxis : null;
    if (o.rightAxis && !right && S.every(function (s) { return s.axis === 'right'; })) o = Object.assign({}, o, { span: 20, max: 100, axisUnit: '%', unit: '%' });
    var all = []; S.filter(function(s) { return !right || s.axis !== 'right'; }).forEach(function (s) { rows.forEach(function (r) { if (ok(r[s.k])) all.push(r[s.k]); }); });
    var lo = o.zero ? 0 : Math.min.apply(null, all), hi = Math.max.apply(null, all), need = o.span || 0;
    if (hi - lo < need) { var mid = (hi + lo) / 2; if (o.zero) hi = need; else { lo = mid - need / 2; hi = mid + need / 2; } }
    var T = nice(lo, hi, o.compact ? 3 : 4); lo = o.zero ? 0 : Math.floor(lo / T.step + 1e-6) * T.step; hi = Math.ceil(hi / T.step - 1e-6) * T.step; if (hi === lo) hi = lo + T.step;
    if (ok(o.max)) hi = Math.min(hi, o.max); if (o.axisUnit === '%') lo = Math.max(0, lo); if (o.zero && hi < need) hi = need; T = nice(lo, hi, o.compact ? 3 : 4);
    var p = plot(el, o.h || 210, o.label), dg = digits(T.step), tickLabel = function(v) { return v.toFixed(dg) + (o.axisUnit || ''); }, left = Math.max.apply(null, T.ticks.map(function (v) { return tickLabel(v).length; })) * 6.4 + 9,
      rightWidth = right ? String(right.max).length * 6.4 + (right.unit || '').length * 6.4 + 11 : 4, x0 = left, x1 = p.w - rightWidth, y0 = 8, y1 = p.h - 22;
    var X = function (t) { return x0 + (t - o.t0) / (o.t1 - o.t0) * (x1 - x0); }, Y = function (v, s) { var a = right && s && s.axis === 'right' ? right.min : lo, b = right && s && s.axis === 'right' ? right.max : hi; return y1 - (Math.max(a, Math.min(v, b)) - a) / (b - a) * (y1 - y0); }, g = '';
    T.ticks.forEach(function (v) { g += '<path d="M' + x0 + ' ' + Y(v) + 'H' + x1 + '" class="' + (v === lo ? 'ax' : 'g') + '"/><text x="' + (x0 - 7) + '" y="' + (Y(v) + 4) + '" text-anchor="end">' + tickLabel(v) + '</text>'; });
    if (right) { var n = 4, step = (right.max - right.min) / n; g += '<path d="M' + x1 + ' ' + y0 + 'V' + y1 + '" class="ax"/>'; for (var ri = 0; ri <= n; ri++) { var rv = right.min + ri * step, ry = Y(rv, { axis: 'right' }); g += '<text data-axis="rh" x="' + (x1 + 5) + '" y="' + (ry + 4) + '" text-anchor="start" style="fill:' + right.color + '">' + rv + right.unit + '</text>'; } }
    timeTicks(o.t0, o.t1, x1 - x0).forEach(function (k) { var x = X(k[0]); if (x > x0 + 12 && x < x1 - 12) g += '<text x="' + x + '" y="' + (p.h - 5) + '" text-anchor="middle">' + k[1] + '</text>'; });
    var gap = (o.step || 10) * 3.2, bw = Math.max(1, Math.min(6, (x1 - x0) / ((o.t1 - o.t0) / (o.step || 10)) * 0.72));
    // More readings than pixels: draw the mean of each group, with a band from its lowest to its highest so extremes survive.
    var group = Math.ceil(rows.length / ((x1 - x0) / 1.6)), thin = {};
    if (group > 1) S.forEach(function (s) { var out = [], b = [], flush = function () { if (!b.length) return; var v = b.map(function (r) { return r[s.k]; }), q = { t: b[Math.floor(b.length / 2)].t, lo: Math.min.apply(null, v), hi: Math.max.apply(null, v) }; q[s.k] = s.bar ? q.hi : v.reduce(function (x, y) { return x + y; }, 0) / v.length; out.push(q); b = []; }; rows.forEach(function (r) { if (!ok(r[s.k])) return; if (b.length && (b.length >= group || r.t - b[b.length - 1].t > (o.step || 10) * 3.2)) flush(); b.push(r); }); flush(); thin[s.k] = out;
      if (s.range) { var run = [], band = function () { if (run.length > 1) g += '<path d="M' + run.map(function (q) { return X(q.t).toFixed(1) + ' ' + Y(q.hi, s).toFixed(1); }).join('L') + 'L' + run.slice().reverse().map(function (q) { return X(q.t).toFixed(1) + ' ' + Y(q.lo, s).toFixed(1); }).join('L') + 'Z" fill="' + s.color + '" opacity=".2"/>'; run = []; }; out.forEach(function (q) { if (run.length && q.t - run[run.length - 1].t > (o.step || 10) * (group + 3)) band(); run.push(q); }); band(); } });
    if (group > 1) { gap = (o.step || 10) * (group + 3); bw = Math.max(1, Math.min(6, (x1 - x0) / (rows.length / group) * 0.72)); }
    S.slice().sort(function (a, b) { return (b.dash ? 1 : 0) - (a.dash ? 1 : 0); }).forEach(function (s) { // dashed lines go underneath, so they show only where they differ
      var d = '', a = '', prev = null, start = null, close = function () { if (s.area && prev && start) a += 'L' + X(prev.t).toFixed(1) + ' ' + y1 + 'L' + X(start.t).toFixed(1) + ' ' + y1 + 'Z'; };
      (thin[s.k] || rows).forEach(function (r) { var v = r[s.k]; if (!ok(v)) return; var x = X(r.t).toFixed(1), y = Y(v, s).toFixed(1);
        if (s.bar) { if (v > 0) d += 'M' + x + ' ' + y1 + 'V' + y; return; } if (s.dot) { g += '<circle cx="' + x + '" cy="' + y + '" r="1.6" fill="' + s.color + '"/>'; return; }
        if (!prev || r.t - prev.t > gap) { close(); start = r; d += 'M' + x + ' ' + y; a += 'M' + x + ' ' + y; } else { d += 'L' + x + ' ' + y; a += 'L' + x + ' ' + y; } prev = r; });
      close(); if (s.area) { var gid = 'a' + (++uid); g += '<defs><linearGradient id="' + gid + '" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="' + s.color + '" stop-opacity=".26"/><stop offset="1" stop-color="' + s.color + '" stop-opacity=".03"/></linearGradient></defs><path d="' + a + '" fill="url(#' + gid + ')"/>'; }
      if (d) g += '<path data-series="' + s.k + '" d="' + d + '" fill="none" stroke="' + s.color + '" stroke-width="' + (s.bar ? bw : s.dash ? 1.4 : 1.8) + '"' + (s.dash ? ' stroke-dasharray="4 4"' : '') + (s.bar ? '' : ' stroke-linejoin="round" stroke-linecap="round"') + '/>';
    });
    if (o.peak) { var pk = null; rows.forEach(function (r) { if (ok(r[o.peak]) && (!pk || r[o.peak] > pk[o.peak])) pk = r; }); if (pk && pk[o.peak] > 0) { var px = X(pk.t), py = Y(pk[o.peak]), c = S.find(function (s) { return s.k === o.peak; }).color, end = px > p.w - 90; g += '<circle cx="' + px + '" cy="' + py + '" r="4.5" fill="' + c + '" stroke="' + T0.ring + '" stroke-width="2"/><text x="' + (px + (end ? -9 : 9)) + '" y="' + Math.max(12, py + 4) + '" text-anchor="' + (end ? 'end' : 'start') + '" class="ink">Peak ' + pk[o.peak].toFixed(o.peakDigits || 0) + '</text>'; } }
    p.svg.innerHTML = g + '<g class="x"></g>';
    var xg = p.svg.lastChild, pts = rows.filter(function (r) { return S.some(function (s) { return ok(r[s.k]); }); });
    hover(p, function (mx) {
      var t = o.t0 + (mx - x0) / (x1 - x0) * (o.t1 - o.t0), a = 0, b = pts.length - 1; while (b - a > 1) { var m = (a + b) >> 1; if (pts[m].t < t) a = m; else b = m; }
      var r = Math.abs(pts[a].t - t) < Math.abs(pts[b].t - t) ? pts[a] : pts[b], x = X(r.t), ys = S.filter(function (s) { return ok(r[s.k]); }).map(function (s) { return Y(r[s.k], s); });
      xg.innerHTML = '<path d="M' + x + ' ' + y0 + 'V' + y1 + '" class="ax"/>' + S.map(function (s) { return ok(r[s.k]) && !s.bar ? '<circle cx="' + x + '" cy="' + Y(r[s.k], s) + '" r="8" fill="' + s.color + '" opacity=".18"/><circle cx="' + x + '" cy="' + Y(r[s.k], s) + '" r="3.8" fill="' + s.color + '" stroke="' + T0.ring + '" stroke-width="2"/>' : ''; }).join('');
      tipAt(p, x, ys.reduce(function (a, b) { return a + b; }, 0) / (ys.length || 1), '<time>' + stamp(r.t) + '</time>' + o.series.map(function (s) { return ok(r[s.k]) ? row(s.color, s.name, r[s.k].toFixed(s.digits == null ? 1 : s.digits), s.unit || o.unit) : row(s.color, s.name, 'No reading'); }).join(''));
    }, function () { xg.innerHTML = ''; p.tip.className = 'tip'; });
  }
  // items: [{label, v (null = no data), title, hi}]
  function bars(el, o) {
    var p = plot(el, o.h || 190, o.label), n = o.items.length, vs = o.items.map(function (d) { return d.v; }).filter(ok); if (!vs.length) return empty(el, 'No observations in this period.');
    var top = Math.max(o.span || 0.5, Math.max.apply(null, vs)), T = nice(0, top, 3), hi = Math.ceil(top / T.step - 1e-6) * T.step; T = nice(0, hi, 3); var dg = digits(T.step), x0 = Math.max.apply(null, T.ticks.map(function (v) { return v.toFixed(dg).length; })) * 6.4 + 11, x1 = p.w - 2, y0 = o.values ? 20 : 8, y1 = p.h - 22, band = (x1 - x0) / n, bw = Math.min(30, Math.max(2, band - Math.max(2, band * 0.36))), g = '';
    T.ticks.forEach(function (v) { var y = y1 - v / hi * (y1 - y0); g += '<path d="M' + x0 + ' ' + y + 'H' + x1 + '" class="' + (v ? 'g' : 'ax') + '"/>'; g += '<text x="' + (x0 - 7) + '" y="' + (y + 4) + '" text-anchor="end">' + v.toFixed(dg) + '</text>'; });
    var every = Math.ceil(n / ((x1 - x0) / (o.labelWidth || 30)));
    o.items.forEach(function (d, i) { var x = x0 + band * i + (band - bw) / 2, c = x + bw / 2;
      if (ok(d.v) && d.v > 0) { var y = y1 - d.v / hi * (y1 - y0), h = Math.max(1.5, y1 - y), r = Math.min(3, bw / 2, h); y = y1 - h; g += '<path d="M' + x + ' ' + y1 + 'V' + (y + r) + 'q0 ' + -r + ' ' + r + ' ' + -r + 'h' + (bw - 2 * r) + 'q' + r + ' 0 ' + r + ' ' + r + 'V' + y1 + 'Z" fill="' + (d.hi ? T0.now : o.color) + '"/>'; if (o.values && band >= 21) g += '<text x="' + c + '" y="' + (y - 6) + '" text-anchor="middle" class="' + (d.hi ? 'ink' : 'ink2') + '">' + d.v.toFixed(o.digits != null ? o.digits : band < 32 ? 1 : 2) + '</text>'; }
      else if (!ok(d.v)) g += '<path d="M' + x + ' ' + (y1 - 3) + 'h' + bw + '" class="ax" stroke-dasharray="2 3"/>';
      if (i % every === 0 && d.label) g += '<text x="' + c + '" y="' + (p.h - 5) + '" text-anchor="middle"' + (d.hi ? ' class="ink"' : '') + '>' + esc(d.label) + '</text>'; });
    p.svg.innerHTML = g + '<rect class="x" y="' + y0 + '" height="' + (y1 - y0) + '" width="' + band + '" x="-999" fill="rgba(150,184,220,.09)"/>';
    var xr = p.svg.lastChild; hover(p, function (mx) { var i = Math.max(0, Math.min(n - 1, Math.floor((mx - x0) / band))), d = o.items[i]; xr.setAttribute('x', x0 + band * i); tipAt(p, x0 + band * (i + 0.5), ok(d.v) ? y1 - d.v / hi * (y1 - y0) : y1, '<time>' + esc(d.title || d.label) + '</time>' + row(d.hi ? T0.now : o.color, o.name || 'Rain', ok(d.v) ? d.v.toFixed(o.digits == null ? 2 : o.digits) : 'No data', ok(d.v) ? (o.unit == null ? 'in' : o.unit) : '') + (d.extra ? '<small>' + esc(d.extra) + '</small>' : '')); }, function () { xr.setAttribute('x', -999); p.tip.className = 'tip'; });
  }
  // Direction through time: one mark per bin, placed by compass bearing and sized by speed.
  function direction(el, o) {
    var rows = o.rows.filter(function (r) { return r.t >= o.t0 && r.t <= o.t1 && ok(r.dir) && ok(r.wind) && r.wind >= 0.5; }); if (!rows.length) return empty(el, 'Winds were calm or not reported in this period.');
    var p = plot(el, o.h || 168, 'Wind direction through time'), x0 = 26, x1 = p.w - 6, y0 = 10, y1 = p.h - 24, X = function (t) { return x0 + (t - o.t0) / (o.t1 - o.t0) * (x1 - x0); }, Y = function (d) { return y0 + d / 360 * (y1 - y0); }, g = '';
    [['N', 0], ['E', 90], ['S', 180], ['W', 270], ['N', 360]].forEach(function (k) { g += '<path d="M' + x0 + ' ' + Y(k[1]) + 'H' + x1 + '" class="g"/><text x="' + (x0 - 10) + '" y="' + (Y(k[1]) + 4) + '" text-anchor="end">' + k[0] + '</text>'; });
    timeTicks(o.t0, o.t1, x1 - x0).forEach(function (k) { var x = X(k[0]); if (x > x0 + 12 && x < x1 - 12) g += '<text x="' + x + '" y="' + (p.h - 5) + '" text-anchor="middle">' + k[1] + '</text>'; });
    rows.forEach(function (r) { g += '<circle cx="' + X(r.t).toFixed(1) + '" cy="' + Y(r.dir).toFixed(1) + '" r="' + Math.min(5.5, 1.9 + r.wind * 0.45).toFixed(1) + '" fill="' + T0.wind + '" opacity="' + Math.min(0.95, 0.5 + r.wind * 0.09).toFixed(2) + '"/>'; });
    p.svg.innerHTML = g + '<g></g>'; var xg = p.svg.lastChild;
    hover(p, function (mx) { var t = o.t0 + (mx - x0) / (x1 - x0) * (o.t1 - o.t0), r = rows.reduce(function (a, b) { return Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a; }); var spd = window.DWLUnits ? DWLUnits.windMph(r.wind) : r.wind, unit = window.DWLUnits ? DWLUnits.windUnit() : 'mph'; xg.innerHTML = '<circle cx="' + X(r.t) + '" cy="' + Y(r.dir) + '" r="6" fill="none" class="ring" stroke="' + T0.hi + '" stroke-width="1.6"/>'; tipAt(p, X(r.t), Y(r.dir), '<time>' + stamp(r.t) + '</time>' + row(null, 'From ' + compass(r.dir), Math.round(r.dir) + '°') + row(null, 'Mean speed', spd.toFixed(1), unit)); }, function () { xg.innerHTML = ''; p.tip.className = 'tip'; });
  }
  var PTS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
  function compass(d) { return PTS[Math.round(d / 22.5) % 16]; }
  // Wind rose: a petal's length is the share of all readings with wind from that direction, split by speed. Rings carry the scale.
  var BANDS = [2, 5, 10];
  function bandNames() {
    var U = window.DWLUnits, unit = U ? U.windUnit() : 'mph', n = function (mph) { return Math.round(U ? U.windMph(mph) : mph); };
    return ['Under ' + n(2) + ' ' + unit, n(2) + ' to ' + n(5), n(5) + ' to ' + n(10), n(10) + ' and over'];
  }
  function roseKey() { return '<div class="key">' + bandNames().map(function (b, i) { return '<span><i class="b" style="background:' + T0.steps[i] + '"></i>' + b + '</span>'; }).join('') + '</div>'; }
  function rose(el, o) {
    var all = o.rows.filter(function (r) { return r.t >= o.t0 && r.t <= o.t1 && ok(r.wind); }), rows = all.filter(function (r) { return r.wind >= 0.5 && ok(r.dir); }); if (rows.length < 6) { empty(el, 'Too little wind in this period for a rose.'); return ''; }
    var N = Array.from({ length: 16 }, function () { return [0, 0, 0, 0]; }); rows.forEach(function (r) { var b = BANDS.findIndex(function (x) { return r.wind < x; }); N[Math.round(r.dir / 22.5) % 16][b < 0 ? 3 : b]++; });
    var tot = N.map(function (a) { return a.reduce(function (x, y) { return x + y; }, 0) / all.length * 100; }), max = Math.max.apply(null, tot), T = nice(0, max, 4), top = Math.ceil(max / T.step - 1e-6) * T.step, p = plot(el, o.h || 240, 'Wind rose'), cx = p.w / 2, cy = p.h / 2, Q = p.h / 2 - 17, g = '';
    for (var v = T.step; v <= top + 1e-6; v += T.step) g += '<circle cx="' + cx + '" cy="' + cy + '" r="' + Q * v / top + '" fill="none" class="' + (v >= top - 1e-6 ? 'ax' : 'g') + '"/>';
    var arc = function (i, a, b, c) { var h = 9 * Math.PI / 180, m = i * 22.5 * Math.PI / 180, P = function (r, q) { return (cx + r * Math.sin(q)).toFixed(1) + ' ' + (cy - r * Math.cos(q)).toFixed(1); }; return '<path d="M' + P(a, m - h) + 'L' + P(b, m - h) + 'A' + b + ' ' + b + ' 0 0 1 ' + P(b, m + h) + 'L' + P(a, m + h) + (a > 0.5 ? 'A' + a + ' ' + a + ' 0 0 0 ' + P(a, m - h) : '') + 'Z" fill="' + c + '"/>'; };
    N.forEach(function (a, i) { var r = 0; a.forEach(function (n, b) { if (!n) return; var e = r + n / all.length * 100 / top * Q; g += arc(i, r, e, T0.steps[b]); r = e; }); });
    for (v = T.step; v <= top + 1e-6; v += T.step) g += '<text x="' + (cx + Q * v / top * 0.924 + 3) + '" y="' + (cy - Q * v / top * 0.383) + '" class="ink2">' + (+v.toFixed(1)) + '%</text>';
    [['N', cx, cy - Q - 6, 'middle'], ['E', cx + Q + 7, cy + 4, 'start'], ['S', cx, cy + Q + 14, 'middle'], ['W', cx - Q - 7, cy + 4, 'end']].forEach(function (k) { g += '<text x="' + k[1] + '" y="' + k[2] + '" text-anchor="' + k[3] + '" class="ink">' + k[0] + '</text>'; });
    p.svg.innerHTML = g + '<g></g>'; var xg = p.svg.lastChild, best = tot.indexOf(max);
    var pick = function (e) { var b = p.svg.getBoundingClientRect(), x = e.clientX - b.left - cx, y = e.clientY - b.top - cy; if (Math.hypot(x, y) > Q + 16) return hide(); var i = Math.round((Math.atan2(x, -y) * 180 / Math.PI + 360) / 22.5) % 16; xg.innerHTML = '<path d="M' + cx + ' ' + cy + 'L' + (cx + Q * Math.sin(i * Math.PI / 8)) + ' ' + (cy - Q * Math.cos(i * Math.PI / 8)) + '" class="ax"/>';
      tipAt(p, cx + Q * tot[i] / top * Math.sin(i * Math.PI / 8), cy - Q * tot[i] / top * Math.cos(i * Math.PI / 8), '<time>Wind from ' + PTS[i] + '</time>' + row(null, 'All speeds', tot[i].toFixed(1), '%') + N[i].map(function (n, b) { return n ? row(T0.steps[b], bandNames()[b], (n / all.length * 100).toFixed(1), '%') : ''; }).join('')); }, hide = function () { xg.innerHTML = ''; p.tip.className = 'tip'; };
    p.el.onpointermove = pick; p.el.onpointerdown = function (e) { if (held && held.el !== p.el) held.hide(); held = { el: p.el, hide: hide }; pick(e); }; p.el.onpointerleave = function (e) { if (e.pointerType === 'mouse') hide(); }; p.el.onpointercancel = hide;
    return 'Most often from the ' + PTS[best] + ', ' + Math.round(max) + '% of readings. Calm ' + Math.round((all.length - rows.length) / all.length * 100) + '%.';
  }
  /* The Graphs page's large charts. They run edge to edge, keep the scale in the right margin, and hand the touched reading to
     the card's own headline (o.onScrub) instead of opening a box over the data. */
  // A smooth curve through every point that never rises above or dips below its neighbours (monotone cubic).
  function curve(P) {
    var n = P.length, d = 'M' + P[0][0].toFixed(1) + ' ' + P[0][1].toFixed(1); if (n < 3) return d + (n > 1 ? 'L' + P[1][0].toFixed(1) + ' ' + P[1][1].toFixed(1) : 'h.1');
    var s = [], m = [], i; for (i = 0; i < n - 1; i++) s.push((P[i + 1][1] - P[i][1]) / ((P[i + 1][0] - P[i][0]) || 1e-6));
    m[0] = s[0]; m[n - 1] = s[n - 2]; for (i = 1; i < n - 1; i++) m[i] = s[i - 1] * s[i] <= 0 ? 0 : 2 * s[i - 1] * s[i] / (s[i - 1] + s[i]);
    for (i = 0; i < n - 1; i++) { var h = (P[i + 1][0] - P[i][0]) / 3; d += 'C' + (P[i][0] + h).toFixed(1) + ' ' + (P[i][1] + m[i] * h).toFixed(1) + ' ' + (P[i + 1][0] - h).toFixed(1) + ' ' + (P[i + 1][1] - m[i + 1] * h).toFixed(1) + ' ' + P[i + 1][0].toFixed(1) + ' ' + P[i + 1][1].toFixed(1); }
    return d;
  }
  function pill(x, text, w) { var tw = text.length * 6.5 + 20, l = Math.max(4, Math.min(w - tw - 4, x - tw / 2)); return '<rect class="pill" x="' + l.toFixed(1) + '" y="1" width="' + tw.toFixed(1) + '" height="23" rx="11.5"/><text x="' + (l + tw / 2).toFixed(1) + '" y="16.5" text-anchor="middle" class="ink">' + esc(text) + '</text>'; }
  function when(t, span) { return span > 60 * 1440 ? fmt(t, { month: 'short', day: 'numeric', year: 'numeric' }) : span > 1.1 * 1440 ? fmt(t, { weekday: 'short', month: 'short', day: 'numeric' }) + ', ' + time(t) : fmt(t, { weekday: 'short' }) + ' ' + time(t); }
  function bar(x, y, w, base) { var h = Math.max(1.5, base - y), r = Math.min(5, w / 2, h); y = base - h; return 'M' + x.toFixed(1) + ' ' + base + 'V' + (y + r).toFixed(1) + 'q0 ' + -r + ' ' + r + ' ' + -r + 'h' + (w - 2 * r).toFixed(1) + 'q' + r + ' 0 ' + r + ' ' + r + 'V' + base + 'Z'; }
  // o: {rows, t0, t1, step, h, label, series:[{k, color, tint(v), shape:'line'|'area'|'veil'|'bars', axis, unit}], zero, span, max, unit, rightAxis,
  //     days:[{t,lo,hi}] for a high-low ribbon, marks:[{t,v,text,up}], sun(t), arrows, guide:{f,text,color}, onScrub(row|null)}
  function stage(el, o) {
    var rows = o.rows.filter(function (r) { return r.t >= o.t0 && r.t <= o.t1; }), span = o.t1 - o.t0, D = o.days && o.days.length > 1 ? o.days : null;
    var S = D ? [] : o.series.filter(function (s) { return rows.some(function (r) { return ok(r[s.k]); }); }); if (!S.length && !D) return empty(el, o.none || 'No observations in this period.');
    // Humidity keeps its own 0 to 100 scale on the left when it shares the chart with temperatures.
    var side = o.rightAxis && S.some(function (s) { return s.axis === 'right'; }) && S.some(function (s) { return s.axis !== 'right'; }) ? o.rightAxis : null, main = S.filter(function (s) { return !side || s.axis !== 'right'; });
    if (o.rightAxis && !side && !D) o = Object.assign({}, o, { span: 20, max: 100, unit: '%' });
    var all = []; main.forEach(function (s) { rows.forEach(function (r) { if (ok(r[s.k])) all.push(r[s.k]); }); }); (D || []).forEach(function (d) { all.push(d.lo, d.hi); }); (o.marks || []).forEach(function (m) { all.push(m.v); }); if (o.guide) for (var q = o.t0; q <= o.t1; q += 15) all.push(o.guide.f(q));
    var lo = o.zero ? 0 : Math.min.apply(null, all), hi = Math.max.apply(null, all), need = o.span || 0; if (hi - lo < need) { if (o.zero) hi = need; else { var mid = (hi + lo) / 2; lo = mid - need / 2; hi = mid + need / 2; } }
    if (ok(o.max) && hi > o.max) { lo -= hi - o.max; hi = o.max; }
    var p = plot(el, o.h || 300, o.label), id = 'st' + (++uid), foot = o.arrows ? 30 : 0, y0 = 46, base = p.h - 28 - foot, yl = o.zero ? base : base - 30, T = nice(lo, hi, p.h > 420 ? 6 : 4), dg = digits(T.step), txt = function (v) { return v.toFixed(dg) + (o.unit === '%' ? '%' : o.unit === '°F' ? '°' : ''); };
    var x0 = side ? 46 : 0, x1 = p.w - Math.max.apply(null, T.ticks.map(function (v) { return txt(v).length; })) * 6.6 - 18, X = function (t) { return x0 + (t - o.t0) / span * (x1 - x0); };
    var Y = function (v, s) { var a = side && s && s.axis === 'right' ? side.min : lo, b = side && s && s.axis === 'right' ? side.max : hi; return yl - (v - a) / (b - a) * (yl - y0); }, V = function (y) { return lo + (yl - y) / (yl - y0) * (hi - lo); }, defs = '', g = '';
    // Night, softened through twilight.
    if (o.sun && span < 8.5 * 1440) { var on = null, edge = Math.min(40 / span * (x1 - x0), 14), n = 0; for (var t = o.t0; t <= o.t1 + 10; t += 10) { var dark = t <= o.t1 && o.sun(t) < -0.8; if (dark && on === null) on = t; if (!dark && on !== null) { var a = on <= o.t0 ? 0 : X(on) - edge, b = t > o.t1 ? p.w : X(t) + edge, f = Math.min(0.45, 2 * edge / (b - a)), nid = id + 'n' + (n++); defs += '<linearGradient id="' + nid + '"><stop offset="0" class="nt" stop-opacity="' + (on <= o.t0 ? 1 : 0) + '"/><stop offset="' + f + '" class="nt"/><stop offset="' + (1 - f) + '" class="nt"/><stop offset="1" class="nt" stop-opacity="' + (t > o.t1 ? 1 : 0) + '"/></linearGradient>'; g += '<rect class="night" x="' + a.toFixed(1) + '" y="0" width="' + (b - a).toFixed(1) + '" height="' + p.h + '" fill="url(#' + nid + ')"/>'; on = null; } } }
    nice(V(base), V(y0 - 14), p.h > 420 ? 7 : 5).ticks.forEach(function (v) { if (ok(o.max) && v > o.max + 1e-9 || o.zero && v < 0) return; var y = Y(v); if (y > base + 1 || y < y0 - 14) return; g += '<path d="M0 ' + y.toFixed(1) + 'H' + x1 + '" class="' + (o.zero && v === 0 ? 'ax' : 'g') + '"/><text x="' + (p.w - 10) + '" y="' + (y + 4).toFixed(1) + '" text-anchor="end">' + txt(v) + '</text>'; });
    if (side) [0, 25, 50, 75, 100].forEach(function (v) { g += '<text data-axis="rh" x="10" y="' + (Y(v, { axis: 'right' }) + 4).toFixed(1) + '" style="fill:' + side.color + '">' + v + side.unit + '</text>'; });
    if (span > 2.2 * 1440 && span < 8.5 * 1440) { // whole days: a fine line at midnight and the weekday centred between
      var mids = [o.t0]; for (t = Math.ceil(o.t0 / 60) * 60; t < o.t1; t += 60) if ((t + offset(t)) % 1440 === 0 && t > o.t0) mids.push(t); mids.push(o.t1);
      for (var i = 0; i < mids.length - 1; i++) { var xa = X(mids[i]), xb = X(mids[i + 1]); if (i) g += '<path d="M' + xa.toFixed(1) + ' ' + y0 + 'V' + base + '" class="g"/>'; if (xb - xa > 27) g += '<text x="' + ((xa + xb) / 2).toFixed(1) + '" y="' + (p.h - 8) + '" text-anchor="middle">' + fmt((mids[i] + mids[i + 1]) / 2, { weekday: 'short' }) + '</text>'; }
    } else timeTicks(o.t0, o.t1, (x1 - x0) * (span > 31 * 1440 ? 1.25 : 1)).forEach(function (k) { var x = X(k[0]); if (x > x0 + 18 && x < x1 - 8) g += '<text x="' + x.toFixed(1) + '" y="' + (p.h - 8) + '" text-anchor="middle">' + k[1] + '</text>'; });
    defs += '<linearGradient id="' + id + 'f" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".5"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient><mask id="' + id + 'm" maskUnits="userSpaceOnUse" x="0" y="0" width="' + p.w + '" height="' + p.h + '"><rect x="0" y="' + (y0 - 10) + '" width="' + p.w + '" height="' + (base - y0 + 10) + '" fill="url(#' + id + 'f)"/></mask>';
    var paint = function (s, i) { if (!s.tint) return s.color; var gid = id + 'c' + i, st = ''; for (var j = 0; j <= 30; j++) st += '<stop offset="' + (j / 30).toFixed(3) + '" stop-color="' + s.tint(V(y0 - 14 + (base - y0 + 14) * j / 30)) + '"/>'; defs += '<linearGradient id="' + gid + '" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="' + (y0 - 14) + '" y2="' + base + '">' + st + '</linearGradient>'; return 'url(#' + gid + ')'; };
    if (D) { // each day a capsule from its low to its high; beyond about two months, one continuous ribbon
      var fill = paint(o.series[0], 0), bw = 1440 / span * (x1 - x0);
      if (bw >= 5) { var w = Math.min(14, bw * 0.62); D.forEach(function (d) { var x = X(d.t) - w / 2, a = Y(d.hi), b = Y(d.lo); g += '<rect x="' + x.toFixed(1) + '" y="' + a.toFixed(1) + '" width="' + w.toFixed(1) + '" height="' + Math.max(w, b - a).toFixed(1) + '" rx="' + (w / 2).toFixed(1) + '" fill="' + fill + '"/>'; }); }
      else { var k = Math.max(1, Math.ceil(2.6 / bw)), up = [], dn = []; for (i = 0; i < D.length; i += k) { var c = D.slice(i, i + k), x = X(c[Math.floor(c.length / 2)].t); up.push([x, Y(Math.max.apply(null, c.map(function (d) { return d.hi; })))]); dn.push([x, Y(Math.min.apply(null, c.map(function (d) { return d.lo; })))]); } g += '<path d="' + curve(up) + 'L' + curve(dn.reverse()).slice(1) + 'Z" fill="' + fill + '"/>'; }
    }
    if (o.guide) { var G = []; for (t = o.t0; t <= o.t1; t += 15) G.push([X(t), Y(o.guide.f(t))]); var top = G.reduce(function (a, b) { return b[1] < a[1] ? b : a; }); g += '<path d="' + curve(G) + '" fill="none" stroke="' + o.guide.color + '" stroke-width="1.4" stroke-dasharray="3 5" stroke-linecap="round" opacity=".75"/>'; var gy = top[1] - 9; if (!(o.marks || []).some(function (m) { return Math.abs(X(m.t) - top[0]) < 80 && Math.abs(Y(m.v) - gy) < 40; })) g += '<text x="' + top[0].toFixed(1) + '" y="' + gy.toFixed(1) + '" text-anchor="middle">' + o.guide.text + '</text>'; }
    var px = (x1 - x0) / (span / o.step);
    S.forEach(function (s, si) {
      var n = Math.max(1, Math.ceil((s.shape === 'bars' ? 4.4 : s.shape === 'veil' ? 3.4 : 2.2) / px)), size = n * o.step, peak = s.shape === 'bars' || s.shape === 'veil', bins = [], cur = null;
      rows.forEach(function (r) { var v = r[s.k]; if (!ok(v)) return; var i = Math.floor((r.t - o.t0) / size); if (!cur || cur.i !== i) bins.push(cur = { i: i, v: [], t: [] }); cur.v.push(v); cur.t.push(r.t); });
      var ext = (o.marks || []).filter(function (m) { return !m.k || m.k === s.k; }), P = bins.map(function (b) { var v = peak ? Math.max.apply(null, b.v) : b.v.reduce(function (x, y) { return x + y; }, 0) / b.v.length, t = b.t[peak ? b.v.indexOf(v) : b.t.length >> 1]; ext.forEach(function (m) { if (Math.floor((m.t - o.t0) / size) === b.i) { v = m.v; t = m.t; } }); return { t: t, v: v, i: b.i }; });
      if (peak && s.shape === 'bars') { var c = id + 'b' + si, w = Math.max(2, Math.min(9, px * n * 0.7)); defs += '<linearGradient id="' + c + '" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="' + y0 + '" y2="' + base + '"><stop offset="0" stop-color="' + (s.light || s.color) + '"/><stop offset="1" stop-color="' + s.color + '"/></linearGradient>'; g += '<path data-series="' + s.k + '" d="' + P.filter(function (q) { return q.v > 0; }).map(function (q) { return bar(Math.max(0, Math.min(x1 - w, X(o.t0 + (q.i + 0.5) * size) - w / 2)), Y(q.v), w, base); }).join('') + '" fill="url(#' + c + ')"/>'; return; }
      if (P.length && !peak) { var z = rows.filter(function (r) { return ok(r[s.k]); }).pop(); if (z.t > P[P.length - 1].t) P.push({ t: z.t, v: z[s.k] }); }
      s.P = P; var col = paint(s, si), runs = [], run = null; P.forEach(function (q) { if (!run || q.t - run[run.length - 1].t > Math.max(o.step * 3.2, size * 2.6)) runs.push(run = []); run.push(q); });
      runs.forEach(function (R) { var C = R.map(function (q) { return [X(q.t), Y(q.v, s)]; }), d = curve(C);
        if (s.shape === 'area' || s.shape === 'veil') g += '<path d="' + d + 'L' + C[C.length - 1][0].toFixed(1) + ' ' + base + 'L' + C[0][0].toFixed(1) + ' ' + base + 'Z" fill="' + col + '"' + (s.shape === 'veil' ? ' opacity=".42"' : ' mask="url(#' + id + 'm)"') + '/>';
        g += '<path data-series="' + s.k + '" d="' + d + '" fill="none" stroke="' + col + '" stroke-width="' + (s.shape === 'veil' ? 1.2 : 2.6) + '" stroke-linecap="round" stroke-linejoin="round"/>'; });
      if (!peak && o.live && P.length) { var e = P[P.length - 1]; if (o.t1 - e.t < Math.max(40, span * 0.02)) { var ec = s.tint ? s.tint(e.v) : s.color; g += '<circle cx="' + X(e.t).toFixed(1) + '" cy="' + Y(e.v, s).toFixed(1) + '" r="9" fill="' + ec + '" opacity=".22"/><circle cx="' + X(e.t).toFixed(1) + '" cy="' + Y(e.v, s).toFixed(1) + '" r="4.6" fill="' + ec + '" stroke="' + T0.ring + '" stroke-width="2"/>'; } }
    });
    (o.marks || []).forEach(function (m) { var x = X(m.t), y = Y(m.v), c = m.color; g += (m.bare ? '' : '<circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="4.6" fill="' + c + '" stroke="' + T0.ring + '" stroke-width="2"/>') + '<text x="' + Math.max(8 + m.text.length * 3.6, Math.min(x1 - m.text.length * 3.6, x)).toFixed(1) + '" y="' + (m.up ? y - 11 : y + 21).toFixed(1) + '" text-anchor="middle" class="mark">' + m.text + '</text>'; });
    if (o.arrows) { // mean wind by direction, drawn the way the air is moving; a dot means calm
      var m = Math.floor((x1 - 12) / 30), size = span / m; for (i = 0; i < m; i++) { var R = rows.filter(function (r) { return r.t >= o.t0 + i * size && r.t < o.t0 + (i + 1) * size && ok(r.wind); }), u = 0, v2 = 0; R.forEach(function (r) { if (ok(r.dir)) { u += r.wind * Math.sin(r.dir * Math.PI / 180); v2 += r.wind * Math.cos(r.dir * Math.PI / 180); } }); if (!R.length) continue; var ax = X(o.t0 + (i + 0.5) * size).toFixed(1), ay = base + 15; u /= R.length; v2 /= R.length; var sp = Math.hypot(u, v2); g += sp < 0.3 ? '<circle cx="' + ax + '" cy="' + ay + '" r="1.8" class="calm"/>' : '<path transform="translate(' + ax + ' ' + ay + ') rotate(' + Math.round(Math.atan2(u, v2) * 180 / Math.PI + 180) + ')" d="M0 -7L4.6 5.5L0 2.8L-4.6 5.5Z" fill="' + T0.wind + '" opacity="' + Math.min(1, 0.45 + sp * 0.12).toFixed(2) + '"/>'; } }
    p.svg.innerHTML = '<defs>' + defs + '</defs>' + g + '<g class="x"></g>';
    // The marker rides the drawn curve, which averages neighbouring readings; the headline gives the reading itself.
    var onLine = function (s, r) { var P = s.P || [], i = 0; while (i < P.length && P[i].t < r.t) i++; var a = P[i - 1], b = P[i]; return a && b ? a.v + (b.v - a.v) * (r.t - a.t) / (b.t - a.t || 1) : r[s.k]; };
    var xg = p.svg.lastChild, pts = D || rows.filter(function (r) { return S.some(function (s) { return ok(r[s.k]); }); });
    hover(p, function (mx) {
      var t = o.t0 + (mx - x0) / (x1 - x0) * span, a = 0, b = pts.length - 1; while (b - a > 1) { var m = (a + b) >> 1; if (pts[m].t < t) a = m; else b = m; } var r = Math.abs(pts[a].t - t) < Math.abs(pts[b].t - t) ? pts[a] : pts[b], x = X(r.t).toFixed(1), stampText = D ? fmt(r.t, span > 60 * 1440 ? { month: 'short', day: 'numeric', year: 'numeric' } : { weekday: 'short', month: 'short', day: 'numeric' }) : when(r.t, span);
      var dot = function (v, s, c) { return '<circle cx="' + x + '" cy="' + Y(v, s).toFixed(1) + '" r="5.5" fill="' + c + '" stroke="' + T0.ring + '" stroke-width="2.2"/>'; };
      xg.innerHTML = '<path d="M' + x + ' 24V' + base + '" class="hair"/>' + (D ? dot(r.hi, null, o.series[0].tint(r.hi)) + dot(r.lo, null, o.series[0].tint(r.lo)) : S.map(function (s) { return ok(r[s.k]) && s.shape !== 'bars' ? dot(onLine(s, r), s, s.tint ? s.tint(r[s.k]) : s.color) : ''; }).join('')) + pill(+x, stampText, p.w); if (o.onScrub) o.onScrub(r, stampText);
    }, function () { xg.innerHTML = ''; if (o.onScrub) o.onScrub(null); });
  }
  // o: {items:[{label, title, v, color, extra}], color, light, digits, span, values, unit, labelWidth, h, onScrub(item|null)}
  function towers(el, o) {
    var n = o.items.length, vs = o.items.map(function (d) { return d.v; }).filter(ok); if (!vs.length) return empty(el, 'No observations in this period.');
    var p = plot(el, o.h || 300, o.label), id = 'tw' + (++uid), hi = Math.max(o.span || 0.5, Math.max.apply(null, vs)), T = nice(0, hi, p.h > 420 ? 6 : 4), dg = digits(T.step), x0 = 8, x1 = p.w - Math.max.apply(null, T.ticks.map(function (v) { return v.toFixed(dg).length; })) * 6.6 - 18, y0 = 48, base = p.h - 28, band = (x1 - x0) / n, bw = Math.min(40, Math.max(1.6, band * 0.68)), Y = function (v) { return base - v / hi * (base - y0); }, g = '', defs = '', sparse = o.items.some(function (d) { return !d.label; }), every = sparse ? 1 : Math.ceil(n / ((x1 - x0) / (o.labelWidth || 30))), lastX = -99;
    T.ticks.forEach(function (v) { g += '<path d="M0 ' + Y(v).toFixed(1) + 'H' + x1 + '" class="' + (v ? 'g' : 'ax') + '"/><text x="' + (p.w - 10) + '" y="' + (Y(v) + 4).toFixed(1) + '" text-anchor="end">' + v.toFixed(dg) + '</text>'; });
    defs += '<linearGradient id="' + id + '" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="' + y0 + '" y2="' + base + '"><stop offset="0" stop-color="' + (o.light || o.color) + '"/><stop offset="1" stop-color="' + o.color + '"/></linearGradient>';
    o.items.forEach(function (d, i) { var x = x0 + band * i + (band - bw) / 2, c = x + bw / 2; if (ok(d.v) && d.v > 0) { g += '<path class="tw" data-i="' + i + '" d="' + bar(x, Y(d.v), bw, base) + '" fill="' + (d.color || 'url(#' + id + ')') + '"/>'; if (o.values && band >= 24) g += '<text x="' + c.toFixed(1) + '" y="' + (Y(d.v) - 8).toFixed(1) + '" text-anchor="middle" class="mark">' + d.v.toFixed(o.digits != null ? o.digits : 2) + '</text>'; } else if (!ok(d.v)) g += '<path d="M' + x.toFixed(1) + ' ' + (base - 3) + 'h' + bw.toFixed(1) + '" class="ax" stroke-dasharray="2 3"/>'; if (i % every === 0 && d.label && c > 12 && c < x1 && (!sparse || c - lastX > 44)) { lastX = c; g += '<text x="' + Math.max(d.label.length * 3.2 + 4, c).toFixed(1) + '" y="' + (p.h - 8) + '" text-anchor="middle">' + esc(d.label) + '</text>'; } });
    p.svg.innerHTML = '<defs>' + defs + '</defs>' + g + '<g class="x"></g>'; var xg = p.svg.lastChild, tw = Array.from(p.svg.querySelectorAll('.tw'));
    hover(p, function (mx) { var i = Math.max(0, Math.min(n - 1, Math.floor((mx - x0) / band))), d = o.items[i], x = x0 + band * (i + 0.5); tw.forEach(function (b) { b.setAttribute('opacity', +b.dataset.i === i ? 1 : 0.38); }); xg.innerHTML = '<path d="M' + x.toFixed(1) + ' 24V' + (ok(d.v) ? Math.max(26, Y(d.v) - (o.values ? 24 : 4)) : base).toFixed(1) + '" class="hair"/>' + pill(x, d.title || d.label, p.w); if (o.onScrub) o.onScrub(d, d.title || d.label); }, function () { tw.forEach(function (b) { b.removeAttribute('opacity'); }); xg.innerHTML = ''; if (o.onScrub) o.onScrub(null); });
  }
  return { stage: stage, towers: towers, lines: lines, bars: bars, direction: direction, rose: rose, roseKey: roseKey, empty: empty, offset: offset, fmt: fmt, time: time, compass: compass, esc: esc, ok: ok, set24: function (v) { clock24 = v; }, theme: function (t) { Object.assign(T0, t); } };
})();
