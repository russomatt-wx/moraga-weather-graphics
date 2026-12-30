/* Forecast Performance page (performance.html). Every figure is worked out here from the signed errors in
   verification/performance.json (scripts/adaptive_report.py), always on identical location-days for the series compared.
   The arithmetic is exported for scripts/performance_test.js. */
(function (root) {
  'use strict';
  var SERIES = ['original', 'adaptive', 'nws'], PH = ['high', 'low'];
  var MIN_DAYS = 7;                 // fewer days than this is "not enough", never a verdict

  function range(a, b) { var o = []; for (var i = a; i < b; i++) o.push(i); return o; }
  function windowDays(D, win) {
    var n = D.dates.length;
    if (win === 'upgrade') return range(0, n).filter(function (i) { return D.dates[i] >= D.upgrades[0].date; });
    return range(Math.max(0, n - win), n);
  }
  function tested(D, days) { return days.filter(function (i) { return D.kinds[i]; }); }
  /* Scores for `series` on the location-days where every one of them has a value. keep(day, loc, phase) narrows further. */
  function score(D, days, locs, phases, series, keep) {
    var sum = {}, n = 0, seen = {}, daily = {};
    series.forEach(function (s) { sum[s] = { abs: 0, bias: 0, in3: 0 }; });
    days.forEach(function (i) {
      phases.forEach(function (p) {
        locs.forEach(function (l) {
          if (keep && !keep(i, l, p)) return;
          var v = series.map(function (s) { return D.errors_tenths_f[s][p][i][l]; });
          if (v.some(function (x) { return x === null || x === undefined; })) return;
          n++; seen[i] = 1; var d = daily[i] = daily[i] || { n: 0 };
          d.n++;
          series.forEach(function (s, k) { var a = Math.abs(v[k]); sum[s].abs += a; sum[s].bias += v[k]; if (a <= 30) sum[s].in3++; d[s] = (d[s] || 0) + a; });
        });
      });
    });
    if (!n) return null;
    var out = { n: n, days: Object.keys(seen).length, daily: daily };
    series.forEach(function (s) { out[s] = { mae: sum[s].abs / n / 10, bias: sum[s].bias / n / 10, within3: sum[s].in3 / n }; });
    return out;
  }
  /* Days on which series b's average miss was smaller than a's. */
  function betterDays(r, a, b) { return Object.keys(r.daily).filter(function (i) { return r.daily[i][b] < r.daily[i][a]; }).length; }
  /* A plain verdict on whole days, because neighbouring places miss together. */
  function verdict(r, a, b) {
    if (!r || r.days < MIN_DAYS) return 'few';
    var g = r[a].mae - r[b].mae, share = betterDays(r, a, b) / r.days;
    return g >= 0.1 && share >= 0.6 ? 'helped' : g <= -0.1 && share <= 0.4 ? 'hurt' : 'unclear';
  }
  function rolling(D, k, locs, phases) {
    return D.dates.map(function (d, j) {
      if (j < k - 1) return null;
      var days = range(j - k + 1, j + 1), all = tested(D, days).length === k;
      var r = score(D, days, locs, phases, all ? SERIES : ['original', 'nws']);
      return r && { date: d, original: r.original.mae, nws: r.nws.mae, adaptive: all ? r.adaptive.mae : null };
    });
  }
  /* Bias that keeps showing up: 1 degree or more on average, same direction on 70% of days, 7 or more days. */
  function lean(D, days, l, p, s) {
    var v = days.map(function (i) { return D.errors_tenths_f[s][p][i][l]; }).filter(function (x) { return x !== null && x !== undefined; });
    if (v.length < 7) return 0;
    var m = v.reduce(function (a, b) { return a + b; }, 0) / v.length / 10, same = v.filter(function (x) { return x * m > 0; }).length / v.length;
    return Math.abs(m) >= 1 && same >= 0.7 ? m : 0;
  }
  var api = { windowDays: windowDays, tested: tested, score: score, betterDays: betterDays, verdict: verdict, rolling: rolling, lean: lean, SERIES: SERIES, MIN_DAYS: MIN_DAYS };
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; return; }

  /* ------------------------------------------------------------------ page */
  var D, st = { win: 'upgrade', ph: 'both', roll: 7, q: '', sort: 'gain', region: '', swing: '', pat: 'high' }, open = {};
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  var f2 = function (v) { return v.toFixed(2) + '°'; }, f1 = function (v) { return v.toFixed(1) + '°'; };
  var sg = function (v, f) { var t = (f || f1)(Math.abs(v)); return /^0\.0+°$/.test(t) ? t : (v > 0 ? '+' : '−') + t; };
  var pct = function (v) { return Math.round(v * 100) + '%'; };
  var num = function (n) { return n.toLocaleString('en-US'); };
  var plural = function (n, w) { return num(n) + ' ' + w + (n === 1 ? '' : 's'); };
  var md = function (d) { return new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }); };
  var phases = function () { return st.ph === 'both' ? PH : [st.ph]; };
  var phaseWord = function () { return st.ph === 'both' ? 'highs and lows' : st.ph === 'high' ? 'daytime highs' : 'overnight lows'; };
  var NAME = { original: 'Original', adaptive: 'Adaptive', nws: 'NWS' };
  var all = function () { return range(0, D.locations.length); };
  var chip = '<span class="pf-exp">Experimental</span>';
  var warm = function (b) { return Math.abs(b) < 0.05 ? 'no lean' : sg(b) + (b > 0 ? ' warm' : ' cool'); };
  var VERDICT = { helped: ['Helped', 'up'], hurt: ['Hurt', 'down'], unclear: ['No clear change', ''], few: ['Not enough days', 'few'] };

  function change(a, b) {     // from a to b: green only for a real reduction
    var d = b - a, t = Math.abs(d) < 0.005 ? '0.00°' : sg(d, f2);
    return '<span class="pf-ch ' + (d <= -0.05 ? 'up' : d >= 0.05 ? 'down' : '') + '">' + t + '</span>';
  }

  function headline(days) {
    var r = score(D, days, all(), phases(), ['original', 'nws']);
    if (!r) return '<p class="pf-note">No scored days in this period.</p>';
    var p = Math.round((1 - r.original.mae / r.nws.mae) * 100);
    return '<p class="pf-k">Published forecast vs National Weather Service</p><div class="pf-vs"><div><b>' + f2(r.original.mae) + '</b><span>Diablo Labs</span></div><i>vs</i><div class="dim"><b>' + f2(r.nws.mae) + '</b><span>NWS</span></div></div>' +
      '<p class="pf-lead">' + (p === 0 ? 'Level with NWS' : '<strong class="' + (p > 0 ? 'up' : 'down') + '">' + Math.abs(p) + '% ' + (p > 0 ? 'smaller' : 'larger') + ' average miss</strong>') + ' on ' + phaseWord() + '.</p>' +
      '<p class="pf-note">' + plural(r.days, 'day') + ', ' + num(r.n) + ' forecasts checked. Closer than NWS on ' + betterDays(r, 'nws', 'original') + ' of ' + r.days + ' days.</p>';
  }
  function threeWay(days) {
    var t = tested(D, days), rows = '';
    if (!t.length) return '<p class="pf-note">No adaptive forecasts in this period.</p>';
    [['Daytime highs', ['high']], ['Overnight lows', ['low']], ['Highs and lows together', PH]].forEach(function (g) {
      var r = score(D, t, all(), g[1], SERIES); if (!r) return;
      rows += '<div class="pf-block"><h3>' + g[0] + '</h3><table class="pf-t"><thead><tr><th scope="col">Forecast</th><th scope="col">Avg miss</th><th scope="col">Within 3°</th><th scope="col">Lean</th></tr></thead><tbody>' +
        SERIES.map(function (s) { return '<tr><th scope="row"><i class="pf-sw ' + s + '"></i>' + NAME[s] + '</th><td><b>' + f2(r[s].mae) + '</b></td><td>' + pct(r[s].within3) + '</td><td>' + warm(r[s].bias) + '</td></tr>'; }).join('') + '</tbody></table>' +
        '<p class="pf-eff">Effect of the correction ' + change(r.original.mae, r.adaptive.mae) + '<span>closer on ' + betterDays(r, 'original', 'adaptive') + ' of ' + r.days + ' days</span></p></div>';
    });
    var live = t.filter(function (i) { return D.kinds[i] === 'shadow'; }).length;
    return rows + '<p class="pf-note">All three on the same ' + plural(t.length, 'day') + ' and locations (' + md(D.dates[t[0]]) + ' to ' + md(D.dates[t[t.length - 1]]) + '): ' +
      plural(t.length - live, 'day') + ' replayed as a test, ' + num(live) + ' live.</p>';
  }

  /* ---- trend chart ---- */
  function chart(host, pts, opt) {
    var ok = pts.map(function (p, i) { return p ? i : -1; }).filter(function (i) { return i >= 0; });
    if (ok.length < 2) { host.innerHTML = '<p class="pf-note pf-empty">A ' + opt.k + '-day average needs at least ' + (opt.k + 1) + ' scored days here.</p>'; return; }
    var a = ok[0], b = ok[ok.length - 1], W = Math.max(300, host.clientWidth || 340), H = opt.h || 250, L = 30, R = 74, T = 26, B = 28, vals = [];
    ok.forEach(function (i) { SERIES.forEach(function (s) { if (pts[i][s] !== null) vals.push(pts[i][s]); }); });
    var hi = Math.ceil(Math.max.apply(null, vals) + 0.2), x = function (i) { return L + (W - L - R) * (i - a) / Math.max(1, b - a); }, y = function (v) { return T + (H - T - B) * (1 - v / hi); }, g = '';
    for (var v = 0; v <= hi; v += hi > 6 ? 2 : 1) g += '<line class="g" x1="' + L + '" x2="' + (W - R) + '" y1="' + y(v) + '" y2="' + y(v) + '"/><text x="' + (L - 6) + '" y="' + (y(v) + 4) + '" text-anchor="end">' + v + '°</text>';
    var every = Math.max(1, Math.ceil((b - a) / Math.max(2, Math.floor((W - L - R) / 66))));
    for (var i = b; i >= a; i -= every) g += '<text x="' + x(i) + '" y="' + (H - 8) + '" text-anchor="middle">' + md(D.dates[i]) + '</text>';
    D.upgrades.forEach(function (u) {
      var k = D.dates.findIndex(function (d) { return d >= u.date; }); if (k < a || k > b) return;
      var end = x(k) > W * 0.55; g += '<line class="u" x1="' + x(k) + '" x2="' + x(k) + '" y1="' + (T - 8) + '" y2="' + (H - B) + '"/><text class="ut" x="' + (x(k) + (end ? -6 : 6)) + '" y="' + (T - 10) + '" text-anchor="' + (end ? 'end' : 'start') + '">' + esc(u.label) + ', ' + md(u.date) + '</text>';
    });
    var ends = [];
    ['nws', 'original', 'adaptive'].forEach(function (s) {
      var run = ok.filter(function (i) { return pts[i][s] !== null; }); if (!run.length) return;
      if (run.length > 1) g += '<polyline class="l ' + s + '" points="' + run.map(function (i) { return x(i).toFixed(1) + ',' + y(pts[i][s]).toFixed(1); }).join(' ') + '"/>';
      var e = run[run.length - 1]; g += '<circle class="d ' + s + '" cx="' + x(e) + '" cy="' + y(pts[e][s]) + '" r="4"/>';
      if (e === b) ends.push({ s: s, y: y(pts[e][s]), v: pts[e][s] });
    });
    ends.sort(function (p, q) { return p.y - q.y; }); for (i = 1; i < ends.length; i++) if (ends[i].y - ends[i - 1].y < 15) ends[i].y = ends[i - 1].y + 15;
    ends.forEach(function (e) { g += '<text class="e" x="' + (W - R + 9) + '" y="' + (e.y + 4) + '">' + NAME[e.s] + '</text>'; });
    host.innerHTML = '<svg width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '" role="img" tabindex="0" aria-label="' + opt.k + '-day average miss by forecast. Use the arrow keys to read values.">' + g + '<g class="hov"></g></svg><div class="pf-tip" hidden></div>';
    var svg = host.querySelector('svg'), hov = svg.querySelector('.hov'), tip = host.querySelector('.pf-tip'), at = b;
    function show(i) {
      at = Math.max(a, Math.min(b, i)); var p = pts[at]; if (!p) return;
      hov.innerHTML = '<line class="h" x1="' + x(at) + '" x2="' + x(at) + '" y1="' + T + '" y2="' + (H - B) + '"/>' + SERIES.map(function (s) { return p[s] === null ? '' : '<circle class="d ' + s + '" cx="' + x(at) + '" cy="' + y(p[s]) + '" r="4.500"/>'; }).join('');
      tip.innerHTML = '<b>' + opt.k + ' days to ' + md(p.date) + '</b>' + SERIES.map(function (s) { return '<span><i class="pf-sw ' + s + '"></i>' + NAME[s] + '<em>' + (p[s] === null ? 'not tested yet' : f2(p[s])) + '</em></span>'; }).join('');
      tip.hidden = false; var w = tip.offsetWidth; tip.style.left = Math.max(0, Math.min(W - w, x(at) + (x(at) > W / 2 ? -w - 12 : 12))) + 'px';
    }
    function hide() { hov.innerHTML = ''; tip.hidden = true; }
    svg.addEventListener('pointermove', function (e) { var r = svg.getBoundingClientRect(); show(Math.round(a + (e.clientX - r.left - L) / (W - L - R) * (b - a))); });
    svg.addEventListener('pointerdown', function (e) { var r = svg.getBoundingClientRect(); show(Math.round(a + (e.clientX - r.left - L) / (W - L - R) * (b - a))); });
    svg.addEventListener('pointerleave', hide); svg.addEventListener('blur', hide);
    svg.addEventListener('keydown', function (e) { if (e.key === 'ArrowLeft') show(at - 1); else if (e.key === 'ArrowRight') show(at + 1); else return; e.preventDefault(); });
  }
  function trend() {
    var pts = rolling(D, st.roll, all(), phases());
    $('pf-trend-cap').textContent = st.roll + '-day average miss on ' + phaseWord() + ', all locations. Lower is better.';
    chart($('pf-trend'), pts, { k: st.roll, h: innerWidth >= 1040 ? 400 : 240 });
    $('pf-trend-table').innerHTML = '<table class="pf-t"><thead><tr><th scope="col">' + st.roll + ' days to</th><th>Original</th><th>Adaptive</th><th>NWS</th></tr></thead><tbody>' + pts.filter(Boolean).reverse().map(function (p) {
      return '<tr><th scope="row">' + md(p.date) + '</th><td>' + f2(p.original) + '</td><td>' + (p.adaptive === null ? '—' : f2(p.adaptive)) + '</td><td>' + f2(p.nws) + '</td></tr>'; }).join('') + '</tbody></table>';
  }
  function upgrades() {
    $('pf-upgrades').innerHTML = D.upgrades.map(function (u) {
      var days = range(0, D.dates.length).filter(function (i) { return D.dates[i] >= u.date; }), half = Math.floor(days.length / 2);
      var f = function (d) { return score(D, d, all(), phases(), [u.baseline, u.after]); }, r = f(days), a = f(days.slice(0, half)), b = f(days.slice(half));
      if (!r) return '';
      var line = function (n, q) { return '<tr><th scope="row">' + n + '</th><td>' + f2(q[u.baseline].mae) + '</td><td>' + f2(q[u.after].mae) + '</td><td>' + change(q[u.baseline].mae, q[u.after].mae) + '</td></tr>'; };
      var ga = a[u.baseline].mae - a[u.after].mae, gb = b[u.baseline].mae - b[u.after].mae;
      return '<div class="pf-up"><h3>' + esc(u.label) + ' <small>' + md(u.date) + ', published</small></h3><table class="pf-t"><thead><tr><th scope="col">Same days</th><th>Without</th><th>With</th><th>Change</th></tr></thead><tbody>' +
        line('All ' + r.days + ' days', r) + line('First ' + a.days, a) + line('Latest ' + b.days, b) + '</tbody></table><p class="pf-note">' +
        (ga >= 0.05 && gb >= 0.05 ? 'The gain held up in the later days.' : ga >= 0.05 ? 'The early gain has not clearly held up in the later days.' : gb >= 0.05 ? 'The gain shows only in the later days.' : 'No clear gain on these days.') + ' Compared with our own blend, saved the same moment without NWS.</p></div>';
    }).join('') + adaptiveCard();
  }
  function adaptiveCard() {
    var a = D.adaptive, e = a.evidence, row = function (n, x) { return '<tr><th scope="row">' + n + '</th><td><b>' + sg(-x.gain, f2) + '</b></td><td>' + sg(-x.high, f2) + ' to ' + sg(-x.low, f2) + '</td><td>' + x.days_better + ' of ' + x.days + '</td></tr>'; };
    return '<div class="pf-up"><h3>Weather-pattern correction ' + chip + '</h3>' + (e && e.high ? '<table class="pf-t"><thead><tr><th scope="col">Test so far</th><th>Change</th><th>Likely range</th><th>Better days</th></tr></thead><tbody>' + row('Highs', e.high) + row('Lows', e.low) + '</tbody></table>' : '') +
      '<p class="pf-note">Not used in the published forecast. ' + plural(a.retrospective_days, 'day') + ' replayed with only what was available at the time; ' + (a.live_days ? plural(a.live_days, 'live day') + ' scored' : 'no live days scored yet') +
      (a.issued_not_scored.length ? ', ' + num(a.issued_not_scored.length) + ' waiting for observations' : '') + '. Live days are the real test. Likely range covers 90% of resampled days.</p></div>';
  }

  /* ---- weather patterns ---- */
  function patternRows(days, locs, p) {
    var k = PH.indexOf(p), names = D.pattern_names[k], codes = D.pattern_codes[k];
    return codes.map(function (c, ci) {
      var keep = function (i, l) { return D.patterns[i] && +D.patterns[i][k][l] === ci; };
      var t = tested(D, days), r3 = score(D, t, locs, [p], ['original', 'adaptive'], keep), r = r3 || score(D, days, locs, [p], ['original'], keep);
      return { name: names[c], r: r, r3: r3, v: verdict(r3, 'original', 'adaptive') };
    });
  }
  function patternHtml(days, locs, p, one) {
    var rows = patternRows(days, locs, p);
    return '<div class="pf-pats">' + rows.map(function (x) {
      if (!x.r) return '<div class="pf-pat none"><div class="pf-pat-h"><b>' + x.name + '</b><span class="pf-v few">No cases yet</span></div></div>';
      var few = x.r.days < MIN_DAYS, v = VERDICT[x.v], cases = one ? plural(x.r.days, 'day') : num(x.r.n) + ' cases on ' + plural(x.r.days, 'day');
      return '<div class="pf-pat"><div class="pf-pat-h"><b>' + x.name + '</b><span class="pf-v ' + v[1] + '">' + v[0] + '</span></div>' +
        ('<p>' + cases + (few ? ', too few to judge' : '') + '. Original ' + (x.r.original.bias >= 0.05 ? 'runs ' + f1(x.r.original.bias) + ' warm' : x.r.original.bias <= -0.05 ? 'runs ' + f1(-x.r.original.bias) + ' cool' : 'shows no lean') + '.</p><div class="pf-pat-n"><span><i class="pf-sw original"></i>' + f2(x.r.original.mae) + '</span>' +
          (x.r3 ? '<span><i class="pf-sw adaptive"></i>' + f2(x.r3.adaptive.mae) + '</span>' + (few ? '' : change(x.r3.original.mae, x.r3.adaptive.mae)) : '<span class="pf-note">Adaptive not tested in this period</span>') + '</div>') + '</div>';
    }).join('') + '</div>';
  }
  function patterns() {
    document.querySelectorAll('#pf-pat-ph button').forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.v === st.pat)); });
    $('pf-patterns').innerHTML = patternHtml(windowDays(D, st.win), all(), st.pat);
  }

  /* ---- locations ---- */
  function locRow(l, days) {
    var t = tested(D, days), r = t.length ? score(D, t, [l], phases(), SERIES) : null, q = r || score(D, days, [l], phases(), ['original', 'nws']);
    var ln = phases().map(function (p) { return { p: p, v: lean(D, days, l, p, 'original') }; }).filter(function (x) { return x.v; });
    return { l: l, r: r, q: q, lean: ln, o: q ? q.original.mae : -1, g: r ? r.original.mae - r.adaptive.mae : -99, w: Math.max.apply(null, ln.map(function (x) { return x.v; }).concat(-99)), c: Math.min.apply(null, ln.map(function (x) { return x.v; }).concat(99)) };
  }
  function locations() {
    var days = windowDays(D, st.win), q = st.q.toLowerCase().trim(), L = D.locations;
    var rows = all().filter(function (l) { var x = L[l]; return (!q || [x.name, x.area, x.region, x.id].join(' ').toLowerCase().indexOf(q) >= 0) && (!st.region || x.region === st.region) && (!st.swing || x.swing === st.swing); }).map(function (l) { return locRow(l, days); });
    if (st.sort === 'warm') rows = rows.filter(function (r) { return r.w > -99 && r.w > 0; }); if (st.sort === 'cold') rows = rows.filter(function (r) { return r.c < 0; });
    var by = { gain: function (a, b) { return b.g - a.g; }, miss: function (a, b) { return b.o - a.o; }, best: function (a, b) { return a.o - b.o; }, warm: function (a, b) { return b.w - a.w; }, cold: function (a, b) { return a.c - b.c; }, name: function () { return 0; } }[st.sort];
    rows.sort(function (a, b) { return by(a, b) || L[a.l].name.localeCompare(L[b.l].name); });
    var total = rows.length, cut = !st.more && !q && total > 14; if (cut) rows = rows.filter(function (r, i) { return i < 12 || open[r.l]; });
    $('pf-loc-more').hidden = !cut; $('pf-loc-more').textContent = 'Show all ' + total + ' locations';
    $('pf-loc-cap').textContent = 'Average miss on ' + phaseWord() + '. Showing ' + rows.length + ' of ' + L.length + '. Tap a location for its own record.';
    $('pf-locs').innerHTML = rows.map(function (r) {
      var x = L[r.l], n = r.q ? r.q.n : 0;
      return '<details class="pf-loc" data-l="' + r.l + '"' + (open[r.l] ? ' open' : '') + '><summary><span class="nm"><b>' + esc(x.name) + '</b><small>' + esc(x.area && x.area !== x.name ? x.area : x.region || '') + (x.id === 'moraga' ? ', our own station' : '') + '</small>' +
        r.lean.map(function (z) { return '<small class="ln">' + (z.p === 'high' ? 'Highs' : 'Lows') + ' ' + f1(Math.abs(z.v)) + ' too ' + (z.v > 0 ? 'warm' : 'cool') + '</small>'; }).join('') + '</span>' +
        '<span class="v">' + (r.q ? f2(r.q.original.mae) : '—') + '</span><span class="v">' + (r.r ? f2(r.r.adaptive.mae) : '—') + '</span><span class="v">' + (r.q ? f2(r.q.nws.mae) : '—') + '</span><span class="v">' + (r.r ? change(r.r.original.mae, r.r.adaptive.mae) : '—') + '</span><span class="v n">' + num(n) + '</span></summary><div class="pf-loc-b"></div></details>';
    }).join('') || '<p class="pf-note pf-empty">' + (st.sort === 'warm' || st.sort === 'cold' ? 'No location has a persistent ' + (st.sort === 'warm' ? 'warm' : 'cool') + ' lean in this period.' : 'No matching location.') + '</p>';
    $('pf-locs').querySelectorAll('details[open]').forEach(detail);
  }
  function detail(el) {
    var l = +el.dataset.l, x = D.locations[l], days = windowDays(D, st.win), t = tested(D, days), b = el.querySelector('.pf-loc-b'), h = '';
    h += '<div class="pf-two">' + [['Highs', 'high'], ['Lows', 'low']].map(function (g) {
      var r = score(D, t, [l], [g[1]], SERIES), s3 = SERIES; if (!r) { r = score(D, days, [l], [g[1]], ['original', 'nws']); s3 = ['original', 'nws']; }
      return '<div><h4>' + g[0] + '</h4>' + (r ? '<table class="pf-t"><thead><tr><th></th><th>Avg miss</th><th>Within 3°</th><th>Lean</th></tr></thead><tbody>' + s3.map(function (s) { return '<tr><th scope="row"><i class="pf-sw ' + s + '"></i>' + NAME[s] + '</th><td><b>' + f2(r[s].mae) + '</b></td><td>' + pct(r[s].within3) + '</td><td>' + warm(r[s].bias) + '</td></tr>'; }).join('') + '</tbody></table><p class="pf-note">' + plural(r.days, 'day') + '</p>' : '<p class="pf-note">No scored days.</p>') + '</div>';
    }).join('') + '</div>';
    h += '<h4>7-day average miss</h4><div class="pf-chart mini"></div>';
    h += '<div class="pf-two"><details class="pf-more"><summary>Highs by weather pattern</summary>' + patternHtml(days, [l], 'high', 1) + '</details><details class="pf-more"><summary>Lows by weather pattern</summary>' + patternHtml(days, [l], 'low', 1) + '</details></div>';
    if (x.id === 'moraga') h += station();
    h += '<p class="pf-note">Checked against ' + esc(x.truth) + (x.swing_f ? '. Typical day-to-night range ' + Math.round(x.swing_f) + '°' : '') + '.</p>';
    b.innerHTML = h; chart(b.querySelector('.pf-chart'), rolling(D, 7, [l], phases()), { k: 7, h: 200 });
  }
  function station() {
    var s = D.station_days.slice().reverse(); if (!s.length) return '';
    var hl = function (v) { return v.map(function (z) { return z === null ? '—' : Math.round(z) + '°'; }).join(' / '); };
    var m = function (k, p) { return s.reduce(function (a, r) { return a + Math.abs(r[k][p] - r.observed[p]); }, 0) / s.length; };
    return '<h4>What is learned at KCAMORAG71</h4><p class="pf-note">High / low. Highs learn from sunshine, low cloud and air-mass change; lows from cloud, wind, inversions and dry air. The two are learned separately, with no fixed offset. For lows, the correction improves HRRR but our own blend without NWS was still closer, so the test uses that.</p>' +
      '<div class="pf-two"><p class="pf-stat"><b>' + f2(m('before_nws_blend', 0)) + ' / ' + f2(m('before_nws_blend', 1)) + '</b>Average miss without the NWS blend, high / low</p><p class="pf-stat"><b>' + f2(m('original', 0)) + ' / ' + f2(m('original', 1)) + '</b>As published, high / low</p></div>' +
      '<details class="pf-more"><summary>Day by day, ' + s.length + ' days</summary><div class="pf-days">' + s.map(function (r) {
        return '<details class="pf-day"><summary><b>' + md(r.date) + '</b><span><small>Observed</small>' + hl(r.observed) + '</span><span><small>Original</small>' + hl(r.original) + '</span><span><small>Adaptive</small>' + hl(r.adaptive) + '</span><span><small>NWS</small>' + hl(r.nws) + '</span></summary><p class="pf-note">Day: ' + D.pattern_names[0][r.pattern[0]] + '. Night: ' + D.pattern_names[1][r.pattern[1]] + '. HRRR ' + hl(r.hrrr) + ', learned correction ' + r.hrrr_correction.map(function (z) { return sg(z); }).join(' / ') + ', from the equivalent of ' + Math.round(r.similar_days[0]) + ' seasonal days. ' + (r.kind === 'shadow' ? 'Live shadow forecast.' : 'Replayed test.') + '</p></details>';
      }).join('') + '</div></details>';
  }

  function render() {
    var days = windowDays(D, st.win);
    document.querySelectorAll('.pf-seg').forEach(function (g) { g.querySelectorAll('button').forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.v === String(st[g.dataset.k]))); }); });
    var short = typeof st.win === 'number' && D.dates.length < st.win;
    $('pf-win-note').textContent = short ? 'Only ' + D.dates.length + ' scored days exist so far, so this shows all of them.' : '';
    $('pf-headline').innerHTML = headline(days); $('pf-three').innerHTML = threeWay(days);
    trend(); upgrades(); patterns(); locations();
  }
  function start(j) {
    D = j; var a = D.adaptive;
    $('pf-updated').textContent = 'Latest scored day: ' + md(D.latest_date) + '. ' + D.locations.length + ' locations, ' + D.dates.length + ' days.';
    D.locations.map(function (l) { return l.region; }).filter(function (r, i, s) { return r && s.indexOf(r) === i; }).sort().forEach(function (r) { $('pf-region').insertAdjacentHTML('beforeend', '<option>' + esc(r) + '</option>'); });
    document.querySelectorAll('.pf-seg').forEach(function (g) { g.addEventListener('click', function (e) { var b = e.target.closest('button'); if (!b) return; st[g.dataset.k] = /^\d+$/.test(b.dataset.v) ? +b.dataset.v : b.dataset.v; if (g.dataset.k === 'ph' && st.ph !== 'both') st.pat = st.ph; render(); }); });
    $('pf-loc-more').addEventListener('click', function () { st.more = true; locations(); });
    $('pf-q').addEventListener('input', function () { st.q = this.value; locations(); });
    ['sort', 'region', 'swing'].forEach(function (k) { $('pf-' + k).addEventListener('change', function () { st[k] = this.value; locations(); }); });
    $('pf-locs').addEventListener('toggle', function (e) { var d = e.target; if (!d.classList.contains('pf-loc')) return; open[d.dataset.l] = d.open; if (d.open && !d.querySelector('.pf-loc-b').innerHTML) detail(d); }, true);
    $('pf-moraga').addEventListener('click', function () { var i = D.locations.findIndex(function (l) { return l.id === 'moraga'; }); open[i] = true; st.q = ''; $('pf-q').value = ''; st.region = st.swing = ''; $('pf-region').value = $('pf-swing').value = ''; if (st.sort === 'warm' || st.sort === 'cold') { st.sort = 'gain'; $('pf-sort').value = 'gain'; } locations(); var e = $('pf-locs').querySelector('[data-l="' + i + '"]'); e.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); });
    var w = innerWidth; addEventListener('resize', function () { if (innerWidth !== w) { w = innerWidth; render(); } });
    render(); document.body.classList.add('pf-ready');
  }
  fetch('verification/performance.json?t=' + Math.floor(Date.now() / 600000)).then(function (r) { if (!r.ok) throw 0; return r.json(); }).then(start).catch(function () { $('pf-updated').textContent = 'The performance record could not be loaded. Please try again later.'; });
})(this);
