/* Forecast Lab: show one card at a time in long image sections, switched by
   segmented toggles (one or two rows). The original cards stay in place, so
   their own refresh scripts keep working; only their visibility changes. */
(function () {
  'use strict';
  var GROUPS = [
    { section: 'marine', items: [
      [/marine intrusion/i, 'Intrusion'],
      [/SFO.Sacramento/i, 'SFO–SAC'],
      [/Winnemucca/i, 'SFO–WMC'],
      [/Arcata/i, 'ACV–SFO'],
      [/boundary-layer/i, 'Boundary layer']] },
    { section: 'satellite', rows: ['Region', 'Channel'], items: [
      [/Northern California . GeoColor/i, 'NorCal', 'GeoColor'],
      [/Northern California . Infrared/i, 'NorCal', 'Infrared'],
      [/Northeast Pacific . GeoColor/i, 'Pacific', 'GeoColor'],
      [/Northeast Pacific . Infrared/i, 'Pacific', 'Infrared'],
      [/Northeast Pacific . Water Vapor/i, 'Pacific', 'Water vapor'],
      [/Southwest . Water Vapor/i, 'Southwest', 'Water vapor']] },
    { section: 'cpc-outlook', rows: ['Period', 'Field'], items: [
      [/Days 6.10 . Temperature/i, 'Days 6–10', 'Temperature'],
      [/Days 6.10 . Precipitation/i, 'Days 6–10', 'Precipitation'],
      [/Days 8.14 . Temperature/i, 'Days 8–14', 'Temperature'],
      [/Days 8.14 . Precipitation/i, 'Days 8–14', 'Precipitation']] },
    { section: 'westcoast', rows: ['Map', 'Time'], items: [
      [/500 hPa vorticity . \+12h/i, 'Vorticity', '+12h'],
      [/500 hPa vorticity . \+36h/i, 'Vorticity', '+36h'],
      [/850 hPa temperature and wind . \+12h/i, '850 mb', '+12h'],
      [/850 hPa temperature and wind . \+36h/i, '850 mb', '+36h'],
      [/300 hPa jet stream . \+12h/i, 'Jet', '+12h'],
      [/300 hPa jet stream . \+36h/i, 'Jet', '+36h'],
      [/Integrated vapor transport . \+12h/i, 'IVT', '+12h'],
      [/Integrated vapor transport . \+36h/i, 'IVT', '+36h'],
      [/Precipitable water . \+12h/i, 'PWAT', '+12h'],
      [/Precipitable water . \+36h/i, 'PWAT', '+36h']] }
  ];
  var uniq = function (a) { return a.filter(function (v, i) { return a.indexOf(v) === i; }); };

  function setup(g) {
    var sec = document.getElementById(g.section); if (!sec) return;
    var cards = Array.prototype.slice.call(sec.querySelectorAll('article'));
    var found = [];
    g.items.forEach(function (it) {
      var card = cards.find(function (c) { var h = c.querySelector('h3'); return h && it[0].test(h.textContent); });
      if (card) found.push({ card: card, a: it[1], b: it[2] });
    });
    if (found.length < 2) return;
    var two = !!g.rows, cur = { a: found[0].a, b: found[0].b };
    var bar = document.createElement('div'); bar.className = 'lab-tabbar';
    var rowA = document.createElement('div'), rowB = two ? document.createElement('div') : null;
    var mk = function (row, vals, dim, label) {
      row.className = 'rl-tabs' + (vals.length > 3 ? ' rl-tabs-scroll' : ''); row.setAttribute('role', 'tablist'); row.setAttribute('aria-label', label || 'Chart');
      vals.forEach(function (v) { var b = document.createElement('button'); b.type = 'button'; b.setAttribute('role', 'tab'); b.textContent = v; b.dataset.dim = dim; b.dataset.val = v; row.appendChild(b); });
      bar.appendChild(row);
    };
    mk(rowA, uniq(found.map(function (f) { return f.a; })), 'a', two ? g.rows[0] : 'Chart');
    if (two) mk(rowB, uniq(found.map(function (f) { return f.b; })), 'b', g.rows[1]);
    found[0].card.parentNode.insertBefore(bar, found[0].card);

    function show() {
      var match = found.find(function (f) { return f.a === cur.a && (!two || f.b === cur.b); }) || found.find(function (f) { return f.a === cur.a; });
      cur.b = match.b;
      found.forEach(function (f) { f.card.hidden = f !== match; f.card.classList.toggle('lab-tab-card', true); });
      bar.querySelectorAll('button').forEach(function (b) {
        var on = b.dataset.dim === 'a' ? b.dataset.val === cur.a : b.dataset.val === cur.b;
        b.setAttribute('aria-selected', String(on));
        if (b.dataset.dim === 'b') b.disabled = !found.some(function (f) { return f.a === cur.a && f.b === b.dataset.val; });
      });
    }
    bar.addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b || b.disabled) return;
      cur[b.dataset.dim] = b.dataset.val; show();
    });
    show();
  }
  function run() { GROUPS.forEach(function (g) { try { setup(g); } catch (e) { console.warn('lab tabs', g.section, e); } }); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run); else run();
})();
