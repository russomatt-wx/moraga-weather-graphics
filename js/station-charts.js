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
  return { lines: lines, bars: bars, direction: direction, rose: rose, roseKey: roseKey, empty: empty, offset: offset, fmt: fmt, time: time, compass: compass, esc: esc, ok: ok, set24: function (v) { clock24 = v; }, theme: function (t) { Object.assign(T0, t); } };
})();
