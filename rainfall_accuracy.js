/* Rainy-day scorecard: day-ahead rain forecasts against the Moraga gauge. Scored once a day by scripts/rain_accuracy.py. */
(function () {
  'use strict';
  var host = document.getElementById('rain-accuracy-results'), MIN = 3; // rainy days before a forecast gets a score
  if (!host) return;
  var el = function (tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
  var day = function (d, o) { return new Date(d + 'T12:00:00').toLocaleDateString('en-US', o || { weekday: 'short', month: 'short', day: 'numeric' }); };
  var row = function (cells, head) { var tr = el('tr'); cells.forEach(function (c, i) { var x = c && c.nodeType ? c : el(head || !i ? 'th' : 'td', '', c); if (head) x.scope = 'col'; else if (!i) x.scope = 'row'; tr.appendChild(x); }); return tr; };
  function table(cls, head, rows) {
    var t = el('table', cls), h = el('thead'), b = el('tbody');
    h.appendChild(row(head, true)); rows.forEach(function (r) { b.appendChild(r); }); t.appendChild(h); t.appendChild(b); return t;
  }

  function render(c) {
    var names = Object.keys(c.sources), scored = names.filter(function (n) { return c.sources[n].rainy >= MIN; });
    // A forecast scored on far fewer rainy days than the others is listed after them, and is never named closest.
    var most = Math.max.apply(null, scored.map(function (n) { return c.sources[n].rainy; })), few = function (n) { return c.sources[n].rainy < most * 0.6; };
    scored.sort(function (a, b) { return few(a) - few(b) || c.sources[a].miss - c.sources[b].miss; });
    var waiting = names.filter(function (n) { return scored.indexOf(n) < 0; });
    host.replaceChildren();
    if (!scored.length) { host.appendChild(el('p', 'rs-note', 'Collecting rainy days. Scores appear after ' + MIN + '.')); return; }
    var best = c.sources[scored[0]];
    host.appendChild(el('p', 'rs-lead', scored[0] + ' has been closest, off by ' + best.miss.toFixed(2) + '″ on an average rainy day.'));
    host.appendChild(el('p', 'rs-note', 'Forecasts made a day ahead, checked against the Moraga rain gauge. ' + c.rainy + ' rainy days since ' + day(c.from, { month: 'short', day: 'numeric' }) + '.'));
    host.appendChild(table('rs-table rs-scores', ['Forecast', 'Rainy days caught', 'False alarms', 'Average miss'], scored.map(function (n) {
      var s = c.sources[n], tr = row([n, s.seen + ' of ' + s.rainy, String(s.false_alarms), s.miss.toFixed(2) + '″']);
      if (n === scored[0]) tr.className = 'is-best'; return tr;
    })));
    if (waiting.length) host.appendChild(el('p', 'rs-note', waiting.join(' and ') + ': collecting. A score appears after ' + MIN + ' rainy days.'));

    var list = c.rainy_days.slice(0, 6), cols = names.filter(function (n) { return list.some(function (r) { return r.forecast[n] !== undefined; }); });
    var short = { 'Diablo Labs': 'Ours' };
    host.appendChild(el('h4', 'rs-h', 'Latest rainy days'));
    host.appendChild(table('rs-table rs-days', ['Inches', 'Fell'].concat(cols.map(function (n) { return short[n] || n; })), list.map(function (r) {
      var gap = function (n) { return r.forecast[n] === undefined ? Infinity : Math.round(Math.abs(r.forecast[n] - r.gauge) * 100); }, near = Math.min.apply(null, cols.map(gap));
      return row([day(r.day, { month: 'short', day: 'numeric' }), el('td', 'rs-fell', r.gauge.toFixed(2))].concat(cols.map(function (n) {
        return el('td', gap(n) === near ? 'rs-near' : '', r.forecast[n] === undefined ? '–' : r.forecast[n].toFixed(2));
      })));
    })));
    host.appendChild(el('p', 'rs-note', 'Blue marks the closest forecast each day. A rainy day is 0.10″ or more, so dew and fog drip don’t count. A false alarm is a day forecast to be rainy that wasn’t.'));
  }

  fetch('verification/rain_accuracy.json?ts=' + Math.floor(Date.now() / 6e5), { cache: 'no-store' }).then(function (r) { if (!r.ok) throw Error(r.status); return r.json(); })
    .then(function (j) { if (!j.scorecard) throw Error('no scorecard yet'); render(j.scorecard); })
    .catch(function () { host.replaceChildren(el('p', 'rs-note', 'The rainy-day scorecard updates each evening. It isn’t available right now.')); });
})();
