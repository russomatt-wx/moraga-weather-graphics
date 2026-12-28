/* Lab "Rainfall by model": the chart, dates, rain chance strip and model comparison for one site, all on one selected day.
   DWLRain.mount(element, data, options). data is a *_rainfall_10day.json file; nothing here changes a forecast.
   A missing forecast is never counted as zero: it breaks the line, shows as a dash and is left out of the rankings. */
(function (root) {
  'use strict';
  var ORDER = ['EPS mean', 'GEFS mean', 'ECMWF', 'GFS', 'GEM', 'ICON', 'WeatherNext'], NS = 'http://www.w3.org/2000/svg';
  var DRY = 'rgb(27,44,62)';
  var num = function (v) { return v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v)); };
  var esc = function (s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  var utc = function (d) { return new Date(d + 'T12:00:00Z'); };
  var say = function (d, o) { return utc(d).toLocaleDateString('en-US', Object.assign({ timeZone: 'UTC' }, o)); };
  var inch = function (v) { return num(v) ? (+v).toFixed(2) + '″' : '—'; };
  var still = function () { return root.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches; };

  /* ---------- Numbers ---------- */
  // Rain so far through each day; it stops at the first missing day, because a later sum would be incomplete.
  function running(v) { var s = 0, whole = true; return v.map(function (x) { whole = whole && num(x); return whole ? (s += +x) : null; }); }

  // Wettest and driest at the precision shown, ties included. None when every value is the same,
  // and no driest when several models are dry: they are simply all dry.
  function extremes(values) {
    var t = values.map(function (v) { return num(v) ? (+v).toFixed(2) : null; }), have = t.filter(function (x) { return x !== null; }).map(Number);
    var hi = Math.max.apply(null, have), lo = Math.min.apply(null, have);
    if (hi === lo) return t.map(function () { return ''; });
    if (lo === 0 && have.filter(function (x) { return x === 0; }).length > 1) lo = null;
    return t.map(function (x) { return x === null || !have.length ? '' : +x === hi ? 'wet' : +x === lo ? 'dry' : ''; });
  }

  function model(data, colors) {
    var dates = (data.dates || []).slice(0, 14), src = data.model_daily_inches || {}, pop = data.ensemble_rain_probability_pct || {};
    var names = Object.keys(src).sort(function (a, b) { var i = ORDER.indexOf(a), j = ORDER.indexOf(b); return (i < 0 ? 99 : i) - (j < 0 ? 99 : j); });
    var rows = names.map(function (n) {
      var v = dates.map(function (_, i) { return num(src[n][i]) ? +src[n][i] : null; }), have = v.filter(num);
      return { name: n, color: colors[n] || '#cbd5e1', mean: / mean$/.test(n), day: v, cum: running(v), days: have.length, total: have.length ? have.reduce(function (a, b) { return a + b; }, 0) : null };
    }).filter(function (r) { return r.days; });
    var full = rows.map(function (r) { return r.days === dates.length ? r.total : null; }), mark = extremes(full);
    rows.forEach(function (r, i) { r.mark = mark[i]; r.short = r.days < dates.length; });
    var ens = function (n) { // EPS and GEFS weighted equally, as before
      var s = ['EPS mean', 'GEFS mean'].map(function (k) { var r = rows.find(function (x) { return x.name === k; }); return r && dates.length >= n ? r.cum[n - 1] : null; });
      return s.every(num) ? (s[0] + s[1]) / 2 : null;
    };
    return { dates: dates, rows: rows, pop: dates.map(function (d) { return num(pop[d]) ? Math.round(pop[d]) : null; }), week: ens(7), fortnight: ens(14) };
  }

  function scale(max) {
    var step = [.1, .2, .5, 1, 2, 3, 4, 5, 10].find(function (s) { return max / s <= 4; }) || Math.ceil(max / 4);
    return { step: step, top: step * Math.max(max > 0 ? Math.ceil(max / step - 1e-9) : 0, 2) };
  }

  // A rain chance box has the color of that day's drop in the 10-day forecast: the same scale of expected rain (DWL.rainColor),
  // light blue for a trace, dark when the chance is under 20% as the 10-day shows it.
  function boxColor(pop, inches) {
    if (pop === null) return 'none';
    if (Math.round(pop / 10) * 10 < 20) return DRY;
    return (root.DWL && num(inches) && root.DWL.rainColor(Math.max(+inches, .01))) || '#82C9F5';
  }

  /* ---------- Icons ---------- */
  var svg = function (cls, d) { return '<svg class="' + cls + '" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + d + '</svg>'; };
  var DROP = 'M12 3.2S5.6 10.3 5.6 14.6a6.4 6.4 0 0 0 12.8 0C18.4 10.3 12 3.2 12 3.2z';
  var CLOUD = svg('rm-cloud', '<path d="M4.6 14.4a4.3 4.3 0 0 1 1.8-7.7 6 6 0 0 1 11.5 1.2 3.7 3.7 0 0 1 1.6 6.4"/><path d="M7.9 14.6v4M12 13.4v7.2M16.1 14.6v4"/>');
  var TRI = { wet: '<svg class="rm-tri wet" viewBox="0 0 10 10" role="img" aria-label="Wettest"><path d="M5 .8 9.6 9.4H.4z"/></svg>', dry: '<svg class="rm-tri dry" viewBox="0 0 10 10" role="img" aria-label="Driest"><path d="M5 9.2 9.6.6H.4z"/></svg>' };
  var swatch = function (r) { return '<svg class="rm-sw" viewBox="0 0 18 4" aria-hidden="true"><path d="M1 2h16" stroke="' + r.color + '" stroke-width="' + (r.mean ? 2.8 : 2.2) + '"' + (r.mean ? ' stroke-dasharray="4 2"' : '') + '/></svg>'; };
  var head = function () { return '<div class="rm-head"><h3>' + CLOUD + 'Rainfall by model</h3><span class="rm-range"></span></div>'; };

  function mount(host, data, opt) {
    opt = opt || {};
    var m = model(data, opt.colors || {}), st = opt.state || {}, N = m.dates.length;
    if (host._rm) host._rm.stop();
    if (!N || !m.rows.length) { host.innerHTML = '<p class="rl-empty">No rainfall data yet.</p>'; return; }
    var card = host.closest('.rl-card'), range = card && card.querySelector('.rm-range');
    if (range) range.textContent = say(m.dates[0], { month: 'short', day: 'numeric' }) + ' – ' + say(m.dates[N - 1], { month: 'short', day: 'numeric' });
    var sel = m.dates.indexOf(st.date); if (sel < 0) sel = Math.max(0, m.dates.indexOf(opt.today));
    if (!m.rows.some(function (r) { return r.name === st.solo; })) st.solo = '';
    st.mode = st.mode === 'cum' ? 'cum' : 'day'; st.date = m.dates[sel];

    host.innerHTML =
      '<div class="rm-sum"><div><b>Ensemble mean</b><small>EPS + GEFS</small></div><div><small>7 days</small><strong>' + inch(m.week) + '</strong></div><div><small>14 days</small><strong>' + inch(m.fortnight) + '</strong></div></div>' +
      '<div class="rm-modes" role="group" aria-label="Chart shows"><button type="button" data-rm-mode="day">Daily</button><button type="button" data-rm-mode="cum">Cumulative</button></div>' +
      '<div class="rm-plot" role="slider" tabindex="0" aria-label="Forecast day" aria-valuemin="1" aria-valuemax="' + N + '"><svg class="rm-svg" aria-hidden="true"></svg></div>' +
      '<div class="rm-panel"><div class="rm-day"><button type="button" class="rm-step" data-rm-step="-1" aria-label="Previous day">' + svg('', '<path d="m14.5 6-6 6 6 6"/>') + '</button>' +
      '<div class="rm-day-t"><b></b><span class="rm-pop">' + svg('', '<path d="' + DROP + '"/>') + '<span></span></span></div>' +
      '<button type="button" class="rm-step" data-rm-step="1" aria-label="Next day">' + svg('', '<path d="m9.5 6 6 6-6 6"/>') + '</button></div>' +
      '<table class="rm-table"><thead><tr><th scope="col">Model</th><th scope="col" class="rm-col"></th><th scope="col">Run total</th></tr></thead><tbody>' +
      m.rows.map(function (r, i) {
        return '<tr data-i="' + i + '"><th scope="row"><button type="button" data-rm-solo="' + esc(r.name) + '">' + swatch(r) + '<span>' + esc(r.name) + '</span></button></th>' +
          '<td><span class="rm-v"><span class="rm-bar" aria-hidden="true"><i style="background:' + r.color + '"></i></span><span class="rm-mark"></span><span class="rm-n"></span></span></td>' +
          '<td><span class="rm-v">' + (r.short ? '<small aria-label="' + r.days + '-day total">' + r.days + 'd</small>' : TRI[r.mark] || '') + '<span class="rm-t">' + inch(r.total) + '</span></span></td></tr>';
      }).join('') + '</tbody></table>' +
      '<div class="rm-foot"><span>' + TRI.wet + 'Wettest</span><span>' + TRI.dry + 'Driest</span><button type="button" class="rm-all" data-rm-solo="" hidden>All models</button></div></div>';
    host.querySelectorAll('.rm-foot .rm-tri').forEach(function (t) { t.removeAttribute('role'); t.removeAttribute('aria-label'); t.setAttribute('aria-hidden', 'true'); });

    // Expected rain for a day: the 10-day forecast's own amount, then the ensemble mean for the days it does not cover.
    var mean = ['EPS mean', 'GEFS mean'].map(function (k) { var r = m.rows.find(function (x) { return x.name === k; }); return r ? r.day : []; });
    var amount = function (i) { var a = st.expected && st.expected[m.dates[i]], b = mean.map(function (v) { return v[i]; }); return num(a) ? +a : b.every(num) ? (b[0] + b[1]) / 2 : null; };
    var $ = function (s) { return host.querySelector(s); }, plot = $('.rm-plot'), box = $('.rm-svg'), g = null, frame = 0;
    var tops = { day: 0, cum: 0 };
    m.rows.forEach(function (r) { ['day', 'cum'].forEach(function (k) { r[k].forEach(function (v) { if (num(v) && v > tops[k]) tops[k] = v; }); }); });
    var scales = { day: scale(tops.day), cum: scale(tops.cum) }, mix = st.mode === 'cum' ? 1 : 0; // 0 daily, 1 cumulative
    var add = function (tag, a, parent, text) { var e = document.createElementNS(NS, tag); Object.keys(a).forEach(function (k) { e.setAttribute(k, a[k]); }); if (text !== undefined) e.textContent = text; (parent || box).appendChild(e); return e; };

    /* One drawing for plot, dates and strip, so every day shares one centre line. */
    function build() {
      var W = Math.floor(plot.clientWidth); if (!W) return;
      var narrow = W < 330, L = (narrow ? 25 : W < 460 ? 28 : 38) + (scales.day.step % 1 || scales.cum.step % 1 ? 7 : 0), cw = (W - L) / N, T = 8, PH = Math.max(100, Math.min(W < 460 ? 176 : 210, root.innerHeight - 746)), B = T + PH;
      var three = cw >= 29, yd = B + 19, yn = yd + 16, ys = yn + 11, H = ys + 16, pw = Math.min(cw - .5, three ? 34 : 26);
      g = { W: W, L: L, cw: cw, T: T, B: B, x: function (i) { return L + cw * (i + .5); } };
      box.textContent = ''; box.setAttribute('viewBox', '0 0 ' + W + ' ' + H); box.setAttribute('width', W); box.setAttribute('height', H);
      box.classList.toggle('is-narrow', narrow); box.classList.toggle('is-wide', three);
      g.col = add('rect', { 'class': 'rm-colsel', y: T, width: cw.toFixed(2), height: PH, rx: 3 });
      for (var i = 0; i < N; i++) add('line', { 'class': 'rm-vg', x1: g.x(i), x2: g.x(i), y1: T, y2: B + 4 });
      g.axis = { day: axis('day'), cum: axis('cum') };
      add('line', { 'class': 'rm-base', x1: L, x2: W, y1: B, y2: B });
      g.guide = add('line', { 'class': 'rm-guide', y1: T, y2: B + 6 });
      var order = m.rows.map(function (r, k) { return k; }).sort(function (a, b) { return m.rows[a].mean - m.rows[b].mean; });
      g.lines = []; g.dots = [];
      order.forEach(function (k) { var r = m.rows[k]; g.lines[k] = add('path', { 'class': 'rm-line', fill: 'none', stroke: r.color, 'stroke-width': r.mean ? 2.6 : 1.8, 'stroke-linejoin': 'round', 'stroke-linecap': r.mean ? 'butt' : 'round', 'stroke-dasharray': r.mean ? '7 4' : 'none' }); });
      order.forEach(function (k) { g.dots[k] = add('circle', { 'class': 'rm-dot', r: 4.2, fill: m.rows[k].color }); });
      g.pill = add('rect', { 'class': 'rm-pill', y: yd - 13, width: pw.toFixed(2), height: yn - yd + 18, rx: 6 }); g.pw = pw;
      g.segs = [];
      g.days = m.dates.map(function (d, i) {
        if (i && d.slice(5, 7) !== m.dates[i - 1].slice(5, 7)) add('line', { 'class': 'rm-month', x1: L + cw * i, x2: L + cw * i, y1: B + 6, y2: yn + 6 });
        var e = add('g', { 'class': 'rm-date' });
        add('text', { 'class': 'rm-wd', x: g.x(i), y: yd, 'text-anchor': 'middle' }, e, say(d, { weekday: 'short' }).slice(0, three ? 3 : 2));
        add('text', { 'class': 'rm-dn', x: g.x(i), y: yn, 'text-anchor': 'middle' }, e, String(+d.slice(8)));
        var p = m.pop[i];
        g.segs[i] = add('rect', { 'class': 'rm-seg' + (p === null ? ' none' : ''), x: (L + cw * i + 1.5).toFixed(2), y: ys, width: (cw - 3).toFixed(2), height: 9, rx: 3, fill: boxColor(p, amount(i)) });
        return e;
      });
      var s = narrow ? 13 : 15; add('path', { 'class': 'rm-dropic', d: DROP, transform: 'translate(' + ((L - s) / 2 - 1).toFixed(1) + ' ' + (ys + 4.5 - s / 2).toFixed(1) + ') scale(' + (s / 24) + ')' });
      g.under = add('rect', { 'class': 'rm-under', y: ys + 12, width: 8, height: 2.4, rx: 1.2 });
      draw(); mark();
    }
    function axis(k) {
      var s = scales[k], e = add('g', { 'class': 'rm-axis' });
      for (var v = 0; v <= s.top + 1e-9; v += s.step) {
        var y = g.B - (g.B - g.T) * v / s.top;
        if (v) add('line', { 'class': 'rm-hg', x1: g.L, x2: g.W, y1: y, y2: y }, e);
        add('text', { 'class': 'rm-y', x: g.L - 5, y: y + 4, 'text-anchor': 'end' }, e, +v.toFixed(2) + '″');
      }
      return e;
    }
    var at = function (r, i) { // height of a point while the chart moves between its two modes
      var a = r.day[i], b = r.cum[i], h = g.B - g.T, y = function (v, k) { return g.B - h * v / scales[k].top; };
      if (mix === 0) return num(a) ? y(a, 'day') : null;
      if (mix === 1) return num(b) ? y(b, 'cum') : null;
      return num(a) && num(b) ? y(a, 'day') * (1 - mix) + y(b, 'cum') * mix : null;
    };
    function draw() {
      if (!g) return;
      g.axis.day.setAttribute('opacity', 1 - mix); g.axis.cum.setAttribute('opacity', mix);
      m.rows.forEach(function (r, k) {
        var d = '', up = true;
        m.dates.forEach(function (_, i) { var y = at(r, i); if (y === null) { up = true; return; } d += (up ? 'M' : 'L') + g.x(i).toFixed(2) + ' ' + y.toFixed(2); up = false; });
        g.lines[k].setAttribute('d', d);
      });
      dots();
    }
    function dots() {
      m.rows.forEach(function (r, k) {
        var y = at(r, sel), show = y !== null && (!st.solo || st.solo === r.name);
        g.dots[k].setAttribute('visibility', show ? 'visible' : 'hidden');
        if (show) { g.dots[k].setAttribute('cx', g.x(sel)); g.dots[k].setAttribute('cy', y); }
      });
    }

    // Everything that depends on the selected day, the mode or the isolated model.
    function mark() {
      var d = m.dates[sel], k = st.mode, vals = m.rows.map(function (r) { return r[k][sel]; }), ex = extremes(vals), big = Math.max.apply(null, vals.filter(num).concat(0)), p = m.pop[sel];
      if (g) {
        g.col.setAttribute('x', g.L + g.cw * sel); g.guide.setAttribute('x1', g.x(sel)); g.guide.setAttribute('x2', g.x(sel));
        g.pill.setAttribute('x', g.x(sel) - g.pw / 2); g.under.setAttribute('x', g.x(sel) - 4);
        g.days.forEach(function (e, i) { e.classList.toggle('is-sel', i === sel); });
        g.lines.forEach(function (e, i) { e.classList.toggle('is-dim', !!st.solo && st.solo !== m.rows[i].name); });
        dots();
      }
      var chance = p === null ? 'Rain chance unavailable' : p + '% rain chance';
      $('.rm-day-t b').innerHTML = '<span class="rm-long">' + esc(say(d, { weekday: 'long', month: 'short', day: 'numeric' })) + '</span><span class="rm-brief">' + esc(say(d, { weekday: 'short', month: 'short', day: 'numeric' })) + '</span>';
      $('.rm-pop > span').textContent = chance;
      $('.rm-col').textContent = k === 'cum' ? 'To date' : 'Daily';
      host.querySelectorAll('.rm-table tbody tr').forEach(function (tr, i) {
        var r = m.rows[i], v = vals[i];
        tr.querySelector('.rm-bar i').style.width = num(v) && big > 0 ? (v / big * 100).toFixed(1) + '%' : '0';
        tr.querySelector('.rm-mark').innerHTML = TRI[ex[i]] || '';
        var n = tr.querySelector('.rm-n'); n.textContent = inch(v); n.classList.toggle('is-none', !num(v)); if (num(v)) n.removeAttribute('aria-label'); else n.setAttribute('aria-label', 'No forecast');
        tr.classList.toggle('is-dim', !!st.solo && st.solo !== r.name);
        tr.querySelector('button').setAttribute('aria-pressed', String(st.solo === r.name));
      });
      $('.rm-all').hidden = !st.solo;
      host.querySelectorAll('[data-rm-mode]').forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.rmMode === k)); });
      host.querySelectorAll('[data-rm-step]').forEach(function (b) { var to = sel + +b.dataset.rmStep; b.disabled = to < 0 || to >= N; });
      plot.setAttribute('aria-valuenow', sel + 1); plot.setAttribute('aria-valuetext', say(d, { weekday: 'long', month: 'long', day: 'numeric' }) + ', ' + chance);
    }
    function pick(i) { i = Math.max(0, Math.min(N - 1, i)); if (i === sel) return; sel = i; st.date = m.dates[i]; mark(); }
    function turn(k) {
      if (st.mode === k) return;
      st.mode = k; mark(); cancelAnimationFrame(frame);
      var from = mix, to = k === 'cum' ? 1 : 0, t0 = 0;
      if (still()) { mix = to; draw(); return; }
      frame = requestAnimationFrame(function step(t) { t0 = t0 || t; var u = Math.min(1, (t - t0) / 300), e = 1 - Math.pow(1 - u, 3); mix = u < 1 ? from + (to - from) * e : to; draw(); if (u < 1) frame = requestAnimationFrame(step); });
    }

    var day = function (e) { var r = box.getBoundingClientRect(); return Math.floor(((e.clientX - r.left) * g.W / r.width - g.L) / g.cw); }, down = false;
    plot.addEventListener('pointerdown', function (e) { if (!g || e.button > 0) return; down = true; try { plot.setPointerCapture(e.pointerId); } catch (_) {} pick(day(e)); });
    plot.addEventListener('pointermove', function (e) { if (down) pick(day(e)); });
    ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(function (n) { plot.addEventListener(n, function () { down = false; }); });
    plot.addEventListener('keydown', function (e) {
      var to = { ArrowLeft: sel - 1, ArrowDown: sel - 1, ArrowRight: sel + 1, ArrowUp: sel + 1, Home: 0, End: N - 1 }[e.key];
      if (to !== undefined) { e.preventDefault(); pick(to); }
    });
    host.onclick = function (e) {
      var b = e.target.closest('button'); if (!b) return;
      if (b.dataset.rmMode) turn(b.dataset.rmMode);
      else if (b.dataset.rmStep) pick(sel + +b.dataset.rmStep);
      else if (b.dataset.rmSolo !== undefined) { var was = b.classList.contains('rm-all') && st.solo; st.solo = st.solo === b.dataset.rmSolo ? '' : b.dataset.rmSolo; mark(); if (was) { var o = [].find.call(host.querySelectorAll('[data-rm-solo]'), function (x) { return x.dataset.rmSolo === was; }); if (o) o.focus({ preventScroll: true }); } }
    };
    var ro = root.ResizeObserver ? new ResizeObserver(function () { if (!g || Math.floor(plot.clientWidth) !== g.W) build(); }) : null;
    if (ro) ro.observe(plot);
    host._rm = { tint: function (x) { st.expected = x; if (g) g.segs.forEach(function (e, i) { e.setAttribute('fill', boxColor(m.pop[i], amount(i))); }); }, stop: function () { cancelAnimationFrame(frame); if (ro) ro.disconnect(); } };
    build(); mark();
  }

  root.DWLRain = { mount: mount, head: head, model: model, extremes: extremes, running: running, scale: scale, boxColor: boxColor };
})(typeof window === 'undefined' ? globalThis : window);
