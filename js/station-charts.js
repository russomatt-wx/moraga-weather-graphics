/* Station page charts: plain SVG, drawn at the size of their container. Gaps in the data stay gaps. */
window.StationCharts = (function () {
  'use strict';
  var TZ = 'America/Los_Angeles', off = {}, ok = function (v) { return typeof v === 'number' && isFinite(v); };
  var F = new Intl.DateTimeFormat('en-US', { timeZone: TZ, year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', hourCycle: 'h23' });
  // Minutes to add to UTC for Pacific time, worked out once per hour of data so that clock changes land correctly.
  function offset(t) { var k = Math.floor(t / 60); if (!(k in off)) { var p = {}; F.formatToParts(new Date(k * 36e5)).forEach(function (x) { p[x.type] = +x.value; }); off[k] = (Date.UTC(p.year, p.month - 1, p.day, p.hour) - k * 36e5) / 6e4; } return off[k]; }
  function fmt(t, o) { return new Date(t * 6e4).toLocaleString('en-US', Object.assign({ timeZone: TZ }, o)); }
  var clock24 = false, T0 = { hi: '#62d0f2', rain: '#3b82f6', wind: '#7fd6ee', gust: '#276f8c', ring: '#0d1929' };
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
  function tipAt(p, x, html) { p.tip.innerHTML = html; p.tip.className = 'tip on'; var tw = p.tip.offsetWidth, lx = x + 12 + tw > p.w ? x - tw - 12 : x + 12; p.tip.style.left = Math.max(0, Math.min(p.w - tw, lx)) + 'px'; p.tip.style.top = '2px'; }
  function hover(p, move, hide) {
    var on = function (e) { var r = p.svg.getBoundingClientRect(); move((e.clientX - r.left) * p.w / r.width); };
    p.el.onpointermove = on; p.el.onpointerdown = on; p.el.onpointerleave = hide; p.el.onpointercancel = hide;
  }
  // o: {rows, series:[{k,name,color,dash,area,bar,dot,digits}], t0, t1, step, unit, h, label, zero, min, max, compact, pad}
  function lines(el, o) {
    var rows = o.rows.filter(function (r) { return r.t >= o.t0 && r.t <= o.t1; }), S = o.series.filter(function (s) { return rows.some(function (r) { return ok(r[s.k]); }); });
    if (!S.length) return empty(el, o.none || 'No observations in this period.');
    var all = []; S.forEach(function (s) { rows.forEach(function (r) { if (ok(r[s.k])) all.push(r[s.k]); }); });
    var lo = o.zero ? 0 : Math.min.apply(null, all), hi = Math.max.apply(null, all), need = o.span || 0;
    if (hi - lo < need) { var mid = (hi + lo) / 2; if (o.zero) hi = need; else { lo = mid - need / 2; hi = mid + need / 2; } }
    var T = nice(lo, hi, o.compact ? 3 : 4); lo = o.zero ? 0 : Math.floor(lo / T.step + 1e-6) * T.step; hi = Math.ceil(hi / T.step - 1e-6) * T.step; if (hi === lo) hi = lo + T.step;
    if (ok(o.max)) hi = Math.min(hi, o.max); if (o.zero && hi < need) hi = need; T = nice(lo, hi, o.compact ? 3 : 4);
    var p = plot(el, o.h || 210, o.label), dg = digits(T.step), left = Math.max.apply(null, T.ticks.map(function (v) { return v.toFixed(dg).length; })) * 7 + 10, x0 = left, x1 = p.w - 6, y0 = 10, y1 = p.h - 24;
    var X = function (t) { return x0 + (t - o.t0) / (o.t1 - o.t0) * (x1 - x0); }, Y = function (v) { return y1 - (v - lo) / (hi - lo) * (y1 - y0); }, g = '';
    T.ticks.forEach(function (v) { g += '<path d="M' + x0 + ' ' + Y(v) + 'H' + x1 + '" class="' + (v === lo ? 'ax' : 'g') + '"/><text x="' + (x0 - 7) + '" y="' + (Y(v) + 4) + '" text-anchor="end">' + v.toFixed(dg) + '</text>'; });
    timeTicks(o.t0, o.t1, x1 - x0).forEach(function (k) { var x = X(k[0]); if (x > x0 + 12 && x < x1 - 12) g += '<text x="' + x + '" y="' + (p.h - 6) + '" text-anchor="middle">' + k[1] + '</text>'; });
    var gap = (o.step || 10) * 3.2, bw = Math.max(1, Math.min(6, (x1 - x0) / ((o.t1 - o.t0) / (o.step || 10)) * 0.72));
    S.forEach(function (s) {
      var d = '', a = '', prev = null, start = null, close = function () { if (s.area && prev && start) a += 'L' + X(prev.t).toFixed(1) + ' ' + y1 + 'L' + X(start.t).toFixed(1) + ' ' + y1 + 'Z'; };
      rows.forEach(function (r) { var v = r[s.k]; if (!ok(v)) return; var x = X(r.t).toFixed(1), y = Y(Math.min(v, hi)).toFixed(1);
        if (s.bar) { if (v > 0) d += 'M' + x + ' ' + y1 + 'V' + y; return; } if (s.dot) { g += '<circle cx="' + x + '" cy="' + y + '" r="1.6" fill="' + s.color + '"/>'; return; }
        if (!prev || r.t - prev.t > gap) { close(); start = r; d += 'M' + x + ' ' + y; a += 'M' + x + ' ' + y; } else { d += 'L' + x + ' ' + y; a += 'L' + x + ' ' + y; } prev = r; });
      close(); if (s.area) g += '<path d="' + a + '" fill="' + s.color + '" opacity=".13"/>';
      if (d) g += '<path d="' + d + '" fill="none" stroke="' + s.color + '" stroke-width="' + (s.bar ? bw : s.dash ? 1.6 : 2) + '"' + (s.dash ? ' stroke-dasharray="5 4"' : '') + (s.bar ? '' : ' stroke-linejoin="round" stroke-linecap="round"') + '/>';
    });
    if (o.peak) { var pk = null; rows.forEach(function (r) { if (ok(r[o.peak]) && (!pk || r[o.peak] > pk[o.peak])) pk = r; }); if (pk && pk[o.peak] > 0) { var px = X(pk.t), py = Y(pk[o.peak]), c = S.find(function (s) { return s.k === o.peak; }).color, end = px > p.w - 90; g += '<circle cx="' + px + '" cy="' + py + '" r="4.5" fill="' + c + '" stroke="' + T0.ring + '" stroke-width="2"/><text x="' + (px + (end ? -9 : 9)) + '" y="' + Math.max(12, py + 4) + '" text-anchor="' + (end ? 'end' : 'start') + '" class="ink">Peak ' + pk[o.peak].toFixed(o.peakDigits || 0) + '</text>'; } }
    p.svg.innerHTML = g + '<g class="x"></g>';
    var xg = p.svg.lastChild, pts = rows.filter(function (r) { return S.some(function (s) { return ok(r[s.k]); }); });
    hover(p, function (mx) {
      var t = o.t0 + (mx - x0) / (x1 - x0) * (o.t1 - o.t0), a = 0, b = pts.length - 1; while (b - a > 1) { var m = (a + b) >> 1; if (pts[m].t < t) a = m; else b = m; }
      var r = Math.abs(pts[a].t - t) < Math.abs(pts[b].t - t) ? pts[a] : pts[b], x = X(r.t);
      xg.innerHTML = '<path d="M' + x + ' ' + y0 + 'V' + y1 + '" class="ax"/>' + S.map(function (s) { return ok(r[s.k]) && !s.bar ? '<circle cx="' + x + '" cy="' + Y(r[s.k]) + '" r="4" fill="' + s.color + '" stroke="' + T0.ring + '" stroke-width="2"/>' : ''; }).join('');
      tipAt(p, x, '<time>' + fmt(r.t, { weekday: 'short', month: 'short', day: 'numeric' }) + ', ' + time(r.t) + '</time>' + o.series.map(function (s) { return '<div><span><i style="background:' + s.color + '"></i>' + s.name + '</span><b>' + (s.fmt ? s.fmt(r[s.k], r) : ok(r[s.k]) ? r[s.k].toFixed(s.digits == null ? 1 : s.digits) + (s.unit || o.unit || '') : 'No reading') + '</b></div>'; }).join(''));
    }, function () { xg.innerHTML = ''; p.tip.className = 'tip'; });
  }
  // items: [{label, v (null = no data), title, hi}]
  function bars(el, o) {
    var p = plot(el, o.h || 190, o.label), n = o.items.length, vs = o.items.map(function (d) { return d.v; }).filter(ok); if (!vs.length) return empty(el, 'No observations in this period.');
    var top = Math.max(o.span || 0.5, Math.max.apply(null, vs)), T = nice(0, top, 3), hi = Math.ceil(top / T.step - 1e-6) * T.step; T = nice(0, hi, 3); var dg = digits(T.step), x0 = 34, x1 = p.w - 2, y0 = o.values ? 20 : 10, y1 = p.h - 22, band = (x1 - x0) / n, bw = Math.min(24, Math.max(2, band - Math.max(2, band * 0.32))), g = '';
    T.ticks.forEach(function (v) { var y = y1 - v / hi * (y1 - y0); if (v === 0 || !o.values) g += '<path d="M' + x0 + ' ' + y + 'H' + x1 + '" class="' + (v ? 'g' : 'ax') + '"/>'; g += '<text x="' + (x0 - 7) + '" y="' + (y + 4) + '" text-anchor="end">' + v.toFixed(dg) + '</text>'; });
    var every = Math.ceil(n / ((x1 - x0) / (o.labelWidth || 30)));
    o.items.forEach(function (d, i) { var x = x0 + band * i + (band - bw) / 2, c = x + bw / 2;
      if (ok(d.v) && d.v > 0) { var y = y1 - d.v / hi * (y1 - y0), h = Math.max(1.5, y1 - y), r = Math.min(4, bw / 2, h); y = y1 - h; g += '<path d="M' + x + ' ' + y1 + 'V' + (y + r) + 'q0 ' + -r + ' ' + r + ' ' + -r + 'h' + (bw - 2 * r) + 'q' + r + ' 0 ' + r + ' ' + r + 'V' + y1 + 'Z" fill="' + (d.hi ? T0.hi : o.color) + '"/>'; if (o.values && band >= 26) g += '<text x="' + c + '" y="' + (y - 6) + '" text-anchor="middle" class="' + (d.hi ? 'ink' : 'ink2') + '">' + d.v.toFixed(band < 34 ? 1 : 2) + '</text>'; }
      else if (!ok(d.v)) g += '<path d="M' + x + ' ' + (y1 - 3) + 'h' + bw + '" class="ax" stroke-dasharray="2 3"/>';
      if (i % every === 0 && d.label) g += '<text x="' + c + '" y="' + (p.h - 5) + '" text-anchor="middle"' + (d.hi ? ' class="ink"' : '') + '>' + esc(d.label) + '</text>'; });
    p.svg.innerHTML = g + '<rect class="x" y="' + y0 + '" height="' + (y1 - y0) + '" width="' + band + '" x="-999" fill="rgba(150,184,220,.09)"/>';
    var xr = p.svg.lastChild; hover(p, function (mx) { var i = Math.max(0, Math.min(n - 1, Math.floor((mx - x0) / band))), d = o.items[i]; xr.setAttribute('x', x0 + band * i); tipAt(p, x0 + band * (i + 0.5), '<time>' + esc(d.title || d.label) + '</time><div><span>' + (o.name || 'Rain') + '</span><b>' + (ok(d.v) ? d.v.toFixed(2) + ' in' : 'No data') + '</b></div>' + (d.extra ? '<small>' + esc(d.extra) + '</small>' : '')); }, function () { xr.setAttribute('x', -999); p.tip.className = 'tip'; });
  }
  // Direction through time: one mark per bin, placed by compass bearing and sized by speed.
  function direction(el, o) {
    var rows = o.rows.filter(function (r) { return r.t >= o.t0 && r.t <= o.t1 && ok(r.dir) && ok(r.wind) && r.wind >= 0.5; }); if (!rows.length) return empty(el, 'Winds were calm or not reported in this period.');
    var p = plot(el, 168, 'Wind direction through time'), x0 = 34, x1 = p.w - 6, y0 = 10, y1 = p.h - 24, X = function (t) { return x0 + (t - o.t0) / (o.t1 - o.t0) * (x1 - x0); }, Y = function (d) { return y0 + d / 360 * (y1 - y0); }, g = '';
    [['N', 0], ['E', 90], ['S', 180], ['W', 270], ['N', 360]].forEach(function (k) { g += '<path d="M' + x0 + ' ' + Y(k[1]) + 'H' + x1 + '" class="g"/><text x="' + (x0 - 9) + '" y="' + (Y(k[1]) + 4) + '" text-anchor="end">' + k[0] + '</text>'; });
    timeTicks(o.t0, o.t1, x1 - x0).forEach(function (k) { var x = X(k[0]); if (x > x0 + 12 && x < x1 - 12) g += '<text x="' + x + '" y="' + (p.h - 6) + '" text-anchor="middle">' + k[1] + '</text>'; });
    rows.forEach(function (r) { g += '<circle cx="' + X(r.t).toFixed(1) + '" cy="' + Y(r.dir).toFixed(1) + '" r="' + Math.min(5.5, 1.9 + r.wind * 0.45).toFixed(1) + '" fill="' + T0.wind + '" opacity="' + Math.min(0.95, 0.5 + r.wind * 0.09).toFixed(2) + '"/>'; });
    p.svg.innerHTML = g + '<g></g>'; var xg = p.svg.lastChild;
    hover(p, function (mx) { var t = o.t0 + (mx - x0) / (x1 - x0) * (o.t1 - o.t0), r = rows.reduce(function (a, b) { return Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a; }); xg.innerHTML = '<circle cx="' + X(r.t) + '" cy="' + Y(r.dir) + '" r="6" fill="none" class="ring" stroke="' + T0.hi + '" stroke-width="1.6"/>'; tipAt(p, X(r.t), '<time>' + fmt(r.t, { weekday: 'short', month: 'short', day: 'numeric' }) + ', ' + time(r.t) + '</time><div><span>From</span><b>' + compass(r.dir) + ' ' + Math.round(r.dir) + '°</b></div><div><span>Mean speed</span><b>' + r.wind.toFixed(1) + ' mph</b></div>'); }, function () { xg.innerHTML = ''; p.tip.className = 'tip'; });
  }
  var PTS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
  function compass(d) { return PTS[Math.round(d / 22.5) % 16]; }
  // Wind rose: petal length = share of the time the wind came from that direction; darker inner part = under 4 mph.
  function rose(el, o) {
    var all = o.rows.filter(function (r) { return r.t >= o.t0 && r.t <= o.t1 && ok(r.wind); }), rows = all.filter(function (r) { return r.wind >= 0.5 && ok(r.dir); }); if (rows.length < 6) return empty(el, 'Too little wind for a rose.');
    var lo = Array(16).fill(0), hi = Array(16).fill(0); rows.forEach(function (r) { (r.wind < 4 ? lo : hi)[Math.round(r.dir / 22.5) % 16]++; });
    var max = Math.max.apply(null, lo.map(function (v, i) { return v + hi[i]; })), top = max / all.length, R = 88, g = '<circle cx="115" cy="112" r="' + R + '" fill="none" class="ax"/><circle cx="115" cy="112" r="' + R / 2 + '" fill="none" class="g"/>';
    var arc = function (i, a, b, c) { var h = 9.2 * Math.PI / 180, m = i * 22.5 * Math.PI / 180, P = function (r, q) { return (115 + r * Math.sin(q)).toFixed(1) + ' ' + (112 - r * Math.cos(q)).toFixed(1); }; return '<path d="M' + P(a, m - h) + 'L' + P(b, m - h) + 'A' + b + ' ' + b + ' 0 0 1 ' + P(b, m + h) + 'L' + P(a, m + h) + 'Z" fill="' + c + '"/>'; };
    for (var i = 0; i < 16; i++) { var a = lo[i] / max * R, b = (lo[i] + hi[i]) / max * R; if (a > 0.5) g += arc(i, 0, a, T0.gust); if (hi[i]) g += arc(i, a, b, T0.wind); }
    [['N', 115, 16], ['E', 215, 116], ['S', 115, 216], ['W', 15, 116]].forEach(function (k) { g += '<text x="' + k[1] + '" y="' + k[2] + '" text-anchor="middle">' + k[0] + '</text>'; });
    var best = lo.map(function (v, i) { return v + hi[i]; }).indexOf(max), calm = Math.round((all.length - rows.length) / all.length * 100);
    el.className = 'plot'; el.innerHTML = '<svg viewBox="0 0 230 224" style="max-width:230px;margin:auto" role="img" aria-label="Wind rose: most often from the ' + PTS[best] + '">' + g + '</svg><p class="cap" style="text-align:center">Most often from the ' + PTS[best] + ', ' + Math.round(top * 100) + '% of the time. Calm ' + calm + '%.</p>';
  }
  return { lines: lines, bars: bars, direction: direction, rose: rose, empty: empty, offset: offset, fmt: fmt, time: time, compass: compass, esc: esc, ok: ok, set24: function (v) { clock24 = v; }, theme: function (t) { Object.assign(T0, t); } };
})();
