/* Forecast Performance: accuracy by day, for all ten days of the forecast. Reads verification/ten_day/performance.json
   (scripts/ten_day_report.py), which holds sums over the same forecasts for every series, so a mean is always sum / count.
   A cell is [count, |original|, |adaptive|, original, adaptive, original within 3, adaptive within 3, original over 6, adaptive over 6,
   count with NWS, |original| there, |adaptive| there, |NWS|], errors in tenths of a degree F; a location's cell adds the
   number of days on which adaptive was closer, and farther. */
(function (root) {
  'use strict';
  var MIN_DAYS = 7;
  function cell(c) {
    if (!c || !c[0]) return null;
    var n = c[0], m = c[9];
    return { n: n, original: c[1] / n / 10, adaptive: c[2] / n / 10, biasO: c[3] / n / 10, biasA: c[4] / n / 10, in3O: c[5] / n, in3A: c[6] / n, bigO: c[7] / n, bigA: c[8] / n,
      nws: m ? c[12] / m / 10 : null, nwsAll: m >= 0.9 * n ? c[12] / m / 10 : null, originalOnNws: m ? c[10] / m / 10 : null, adaptiveOnNws: m ? c[11] / m / 10 : null, nNws: m };
  }
  /* Whole days decide, because neighbouring places miss together. better, worse: days on which adaptive was closer, farther (ties are left out). */
  function verdict(gain, better, worse) {
    var n = better + worse;
    if (n < MIN_DAYS) return 'few';
    return gain >= 0.1 && better / n >= 0.6 ? 'helped' : gain <= -0.1 && better / n <= 0.4 ? 'hurt' : 'unclear';
  }
  var api = { cell: cell, verdict: verdict, MIN_DAYS: MIN_DAYS };
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; return; }

  var host = document.getElementById('pf-ten'); if (!host) return;
  var D, st = { ph: 'high', loc: '' }, open = {};
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  var f1 = function (v) { return v.toFixed(1) + '°'; }, f2 = function (v) { return v.toFixed(2) + '°'; }, pct = function (v) { return Math.round(v * 100) + '%'; };
  var plural = function (n, w) { return n.toLocaleString('en-US') + ' ' + w + (n === 1 ? '' : 's'); };
  var day = function (q) { return q === 0 ? 'Today' : q === 1 ? 'Tomorrow' : 'Day ' + (q + 1); };
  var lean = function (b) { return Math.abs(b) < 0.05 ? 'none' : f1(Math.abs(b)) + (b > 0 ? ' warm' : ' cool'); };
  var VERDICT = { helped: ['Helped', 'up'], hurt: ['Hurt', 'down'], unclear: ['No clear change', ''], few: ['Not enough days', 'few'] };
  /* Green and red only for a clear difference, never for a small one. */
  function change(d, v) { return '<span class="pf-ch ' + (v === 'helped' ? 'up' : v === 'hurt' ? 'down' : '') + '">' + (Math.abs(d) < 0.005 ? '0.00°' : (d > 0 ? '+' : '−') + f2(Math.abs(d))) + '</span>'; }
  function rowVerdict(r) { var one = st.loc !== '', a = one ? r.t.locations[+st.loc] : null; return verdict(r.c.original - r.c.adaptive, one ? a[13] : r.t.better, one ? a[14] : r.t.worse); }
  function rows() {
    var T = D[st.ph];
    return T.map(function (t, q) { return { q: q, c: cell(st.loc === '' ? t.all : t.locations[+st.loc]), t: t }; });
  }
  var COLS = [['nwsAll', 'NWS'], ['original', 'Original'], ['adaptive', 'Adaptive']];

  var css = function (k) { return k === 'nwsAll' ? 'nws' : k; };

  function chart(R) {
    var box = $('pf-ten-chart'), W = Math.max(300, box.clientWidth || 340), H = innerWidth >= 1040 ? 320 : 250, L = 30, Rt = 74, T = 12, B = 42, vals = [];
    R.forEach(function (r) { if (r.c) COLS.forEach(function (s) { if (r.c[s[0]] !== null) vals.push(r.c[s[0]]); }); });
    var hi = Math.ceil(Math.max.apply(null, vals) + 0.2), x = function (q) { return L + 8 + (W - L - Rt - 8) * q / 9; }, y = function (v) { return T + (H - T - B) * (1 - v / hi); }, g = '';
    for (var v = 0; v <= hi; v += hi > 6 ? 2 : 1) g += '<line class="g" x1="' + L + '" x2="' + (W - Rt) + '" y1="' + y(v) + '" y2="' + y(v) + '"/><text x="' + (L - 6) + '" y="' + (y(v) + 4) + '" text-anchor="end">' + v + '°</text>';
    for (var q = 0; q < 10; q++) g += '<text x="' + x(q) + '" y="' + (H - 23) + '" text-anchor="middle">' + (q + 1) + '</text>';
    g += '<text x="' + (L + (W - L - Rt) / 2) + '" y="' + (H - 5) + '" text-anchor="middle">Day of the forecast</text>';
    var ends = [];
    COLS.forEach(function (s) {
      var run = R.filter(function (r) { return r.c && r.c[s[0]] !== null; }); if (!run.length) return;
      g += '<polyline class="l ' + css(s[0]) + '" points="' + run.map(function (r) { return x(r.q).toFixed(1) + ',' + y(r.c[s[0]]).toFixed(1); }).join(' ') + '"/>';
      run.forEach(function (r) { g += '<circle class="d ' + css(s[0]) + '" cx="' + x(r.q) + '" cy="' + y(r.c[s[0]]) + '" r="3.5"/>'; });
      var e = run[run.length - 1]; if (e.q === 9) ends.push({ n: s[1], y: y(e.c[s[0]]) });
      else g += '<text class="e" x="' + (x(e.q) + 8) + '" y="' + (y(e.c[s[0]]) + (y(e.c[s[0]]) > y(e.c.original) ? 16 : -6)) + '">' + s[1] + '</text>';
    });
    ends.sort(function (a, b) { return a.y - b.y; }); if (ends.length === 2 && ends[1].y - ends[0].y < 15) ends[1].y = ends[0].y + 15;
    ends.forEach(function (e) { g += '<text class="e" x="' + (W - Rt + 9) + '" y="' + (e.y + 4) + '">' + e.n + '</text>'; });
    box.innerHTML = '<svg width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '" role="img" tabindex="0" aria-label="Average miss for each of the ten forecast days. The table below has the same values. Use the arrow keys to read values.">' + g + '<g class="hov"></g></svg><div class="pf-tip" hidden></div>';
    var svg = box.querySelector('svg'), hov = svg.querySelector('.hov'), tip = box.querySelector('.pf-tip'), at = 0;
    function show(q) {
      at = Math.max(0, Math.min(9, q)); var c = R[at].c; if (!c) return;
      hov.innerHTML = '<line class="h" x1="' + x(at) + '" x2="' + x(at) + '" y1="' + T + '" y2="' + (H - B) + '"/>';
      tip.innerHTML = '<b>' + (at < 2 ? 'Day ' + (at + 1) + ', ' + day(at).toLowerCase() : day(at)) + '</b>' + COLS.slice().reverse().map(function (s) { return '<span><i class="pf-sw ' + css(s[0]) + '"></i>' + s[1] + '<em>' + (c[s[0]] === null ? '—' : f2(c[s[0]])) + '</em></span>'; }).join('');
      tip.hidden = false; var w = tip.offsetWidth; tip.style.left = Math.max(0, Math.min(W - w, x(at) + (x(at) > W / 2 ? -w - 12 : 12))) + 'px';
    }
    function hide() { hov.innerHTML = ''; tip.hidden = true; }
    var move = function (e) { var r = svg.getBoundingClientRect(); show(Math.round((e.clientX - r.left - L - 8) / (W - L - Rt - 8) * 9)); };
    svg.addEventListener('pointermove', move); svg.addEventListener('pointerdown', move); svg.addEventListener('pointerleave', hide); svg.addEventListener('blur', hide);
    svg.addEventListener('keydown', function (e) { if (e.key === 'ArrowLeft') show(at - 1); else if (e.key === 'ArrowRight') show(at + 1); else return; e.preventDefault(); });
  }

  function detail(r) {
    var c = r.c, names = D.pattern_names, h = '<p class="pf-note">Within 3°: original ' + pct(c.in3O) + ', adaptive ' + pct(c.in3A) + '. Misses over 6°: ' + pct(c.bigO) + ' and ' + pct(c.bigA) + '. Lean: ' + lean(c.biasO) + ' and ' + lean(c.biasA) + '.' +
      (c.nws !== null ? ' On the ' + plural(c.nNws, 'forecast') + ' that NWS also made: NWS ' + f2(c.nws) + ', original ' + f2(c.originalOnNws) + ', adaptive ' + f2(c.adaptiveOnNws) + '.' : ' NWS does not forecast this far out.') + '</p>';
    var P = r.t.patterns, any = Object.keys(names).filter(function (k) { return P[k] && (st.loc === '' || P[k].locations[st.loc]); });
    return h + '<div class="pf-pats">' + any.map(function (k) {
      var p = P[k], one = st.loc !== '', a = one ? p.locations[st.loc] : [p.n, p.original, p.adaptive, p.better, p.worse], o = a[1] / a[0] / 10, d = a[2] / a[0] / 10, key = (one ? a[0] : p.days) >= MIN_DAYS && a[3] + a[4] < MIN_DAYS ? 'unclear' : verdict(o - d, a[3], a[4]), v = VERDICT[key], few = v[1] === 'few';
      return '<div class="pf-pat"><div class="pf-pat-h"><b>' + names[k] + '</b><span class="pf-v ' + v[1] + '">' + v[0] + '</span></div><p>' + (one ? plural(a[0], 'day') : plural(p.n, 'case') + ' on ' + plural(p.days, 'day')) + '</p><div class="pf-pat-n"><span><i class="pf-sw original"></i>' + f2(o) + '</span><span><i class="pf-sw adaptive"></i>' + f2(d) + '</span>' + (few ? '' : change(d - o, key)) + '</div></div>';
    }).join('') + '</div>';
  }
  function summary(R) {
    var by = { helped: [], hurt: [] };
    R.forEach(function (r) { if (!r.c) return; var v = rowVerdict(r); if (by[v]) by[v].push(r.q + 1); });
    var list = function (d) { return (d.length > 1 ? 'days ' + d.slice(0, -1).join(', ') + ' and ' : 'day ') + d[d.length - 1]; }, what = st.ph === 'high' ? 'Highs' : 'Lows', s = [];
    if (by.helped.length) s.push('adaptive is ahead on ' + list(by.helped));
    if (by.hurt.length) s.push('behind on ' + list(by.hurt));
    return what + ': ' + (s.length ? s.join(', ') + '; no clear difference on the rest.' : 'no clear difference yet between adaptive and the original on any day.');
  }
  function render() {
    var R = rows(); host.querySelectorAll('.pf-seg button').forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.v === st.ph)); });
    chart(R); $('pf-ten-sum').textContent = summary(R);
    $('pf-ten-rows').innerHTML = R.map(function (r) {
      if (!r.c) return '';
      return '<details class="pf-ten-row" data-q="' + r.q + '"' + (open[r.q] ? ' open' : '') + '><summary><b>' + day(r.q) + '</b><span>' + f2(r.c.original) + '</span><span>' + f2(r.c.adaptive) + '</span><span>' + (r.c.nwsAll === null ? '—' : f2(r.c.nwsAll)) + '</span>' + change(r.c.adaptive - r.c.original, rowVerdict(r)) + '</summary><div class="pf-loc-b"></div></details>';
    }).join('');
    $('pf-ten-rows').querySelectorAll('details[open]').forEach(function (d) { d.querySelector('.pf-loc-b').innerHTML = detail(R[+d.dataset.q]); });
  }
  fetch('verification/ten_day/performance.json?t=' + Math.floor(Date.now() / 600000)).then(function (r) { if (!r.ok) throw 0; return r.json(); }).then(function (j) {
    D = j;
    $('pf-ten-loc').insertAdjacentHTML('beforeend', D.locations.map(function (l, i) { return [l.name + (l.area && l.area !== l.name ? ', ' + l.area : ''), i]; }).sort(function (a, b) { return a[0].localeCompare(b[0]); }).map(function (x) { return '<option value="' + x[1] + '">' + esc(x[0]) + '</option>'; }).join(''));
    $('pf-ten-note').innerHTML = D.note;
    host.querySelector('.pf-seg').addEventListener('click', function (e) { var b = e.target.closest('button'); if (b) { st.ph = b.dataset.v; render(); } });
    $('pf-ten-loc').addEventListener('change', function () { st.loc = this.value; render(); });
    $('pf-ten-rows').addEventListener('toggle', function (e) { var d = e.target; if (!d.classList.contains('pf-ten-row')) return; open[d.dataset.q] = d.open; if (d.open) d.querySelector('.pf-loc-b').innerHTML = detail(rows()[+d.dataset.q]); }, true);
    var w = innerWidth; addEventListener('resize', function () { if (innerWidth !== w) { w = innerWidth; render(); } });
    host.hidden = false; render();
  }).catch(function () { host.hidden = true; });
})(this);
