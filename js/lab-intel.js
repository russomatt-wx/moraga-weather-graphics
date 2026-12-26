/* Lab atmospheric intelligence: the synoptic discussion and working hypothesis at the top of the Lab, and a short
   analysis under each chart. Written twice a day from the package in docs/LAB.md, checked, and published to the
   lab-intelligence branch. Nothing is generated here. A chart's text shows as current only while the chart on the page
   is the very run and hour it was written for; after that it folds away under its own time. */
(function () {
  'use strict';
  var URL_ = 'https://raw.githubusercontent.com/russomatt-wx/moraga-weather-graphics/lab-intelligence/lab-intelligence.json';
  var HOUR = 3600e3, SHOW_H = 36, CHART_H = 20, doc = null, now = {}, loadedAt = 0, opened = {};
  var ms = function (t) { return Date.parse(String(t || '').replace(/(\.\d{3})\d+/, '$1')); };
  var txt = function (v, n) { return typeof v === 'string' && v.trim() && v.length <= n ? v.trim() : ''; };
  var el = function (tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
  var time = function (t, long) { return new Date(t).toLocaleString('en-US', { timeZone: 'America/Los_Angeles', weekday: long ? 'long' : 'short', hour: 'numeric', minute: new Date(t).getUTCMinutes() ? '2-digit' : undefined }); };
  var run = function (t) { return Number.isFinite(ms(t)) ? new Date(ms(t)).toISOString().slice(11, 13) + 'Z' : ''; };
  var get = function (u) { return fetch(u + '?t=' + Math.floor(Date.now() / 3e5)).then(function (r) { if (!r.ok) throw Error(r.status); return r.json(); }).catch(function () { return null; }); };

  // The run and hour of each map on the page right now.
  function current(man, pw, syn) {
    var o = {}, c = man && ms(man.initialized_utc);
    if (c) ['h500', 't850', 'jet300', 'ivt'].forEach(function (k) { [12, 36].forEach(function (h) { o[k + '_f0' + h] = { run: c, valid: c + h * HOUR }; }); });
    Object.keys((pw && pw.maps) || {}).forEach(function (h) { o['pwat_f' + h] = { run: ms(pw.maps[h].run_utc), valid: ms(pw.maps[h].valid_utc) }; });
    if (syn && syn.gfs_valid_utc) o.pacific_surface = { valid: ms(/Z|[+-]\d\d:?\d\d$/.test(syn.gfs_valid_utc) ? syn.gfs_valid_utc : syn.gfs_valid_utc + 'Z') };
    return o;
  }

  function block(id) {
    var a = doc && doc.charts && doc.charts[id], head = a && txt(a.headline, 140), body = a && txt(a.analysis, 1200), at = a && ms(a.generated_at);
    if (!head || !body || !(Date.now() - at < CHART_H * HOUR)) return null;
    var map = a.valid_time, c = now[id];
    if (map && !c) return null; // cannot tell which map is showing
    var same = !map || (c.valid === ms(map) && (!a.model_run || c.run === ms(a.model_run)));
    if (!same && Date.now() - ms(map) > 6 * HOUR) return null;
    var box = el('details', 'li-note'), sum = el('summary');
    box.dataset.li = id;
    if (same) sum.appendChild(el('h4', 'li-head', head)); else sum.appendChild(el('span', 'li-old', 'Earlier analysis, for the map valid ' + time(ms(map))));
    box.appendChild(sum);
    if (!same) box.appendChild(el('h4', 'li-head', head));
    box.appendChild(el('p', 'li-text', body));
    box.appendChild(el('p', 'li-meta', (map ? (a.model_run ? 'GFS ' + run(a.model_run) + ' · ' : 'GFS · ') + 'valid ' + time(ms(map)) + ' · written ' : 'Written ') + time(at)));
    return box;
  }

  // Stays the way the reader left it when the card is redrawn.
  function keep(d, id) { d.open = !!opened[id]; d.addEventListener('toggle', function () { opened[id] = d.open; }); }

  function put(card, id) {
    if (!card) return;
    var old = card.querySelector('[data-li="' + id + '"]'), b = block(id);
    if (old && b) { b.open = old.open; if (old.isEqualNode(b)) return; }
    if (b && !old) { b.open = !!opened[id]; }
    if (b) b.addEventListener('toggle', function () { opened[id] = b.open; });
    if (old) old.remove();
    if (b) card.appendChild(b);
  }

  function charts() {
    var by = function (src) { var i = document.querySelector('main img[src*="' + src + '"]'); return i && i.closest('article'); };
    [['h500', 'gfs_h500_vorticity'], ['t850', 'gfs_t850_wind'], ['jet300', 'gfs_jet300'], ['ivt', 'gfs_ivt'], ['pwat', 'gfs_pwat']].forEach(function (k) {
      ['012', '036'].forEach(function (h) { put(by(k[1] + '_f' + h), k[0] + '_f' + h); });
    });
    put(document.getElementById('pacific-synoptic-card'), 'pacific_surface');
    put(by('moraga_pressure_gradient_96h'), 'gradient_sfo_sac');
    put(by('moraga_winnemucca_pressure_gradient_96h'), 'gradient_sfo_wmc');
    put(by('moraga_north_south_pressure_gradient_96h'), 'gradient_acv_sfo');
    var ext = document.getElementById('extended-outlook-results');
    put(ext && ext.closest('.card'), 'extended_11_16');
    regional();
  }

  // The regional cards redraw themselves. Their analyses are about Moraga, so they show only for Moraga.
  function regional() {
    var host = document.getElementById('regional-lab'); if (!host) return;
    var pick = host.querySelector('.rl-picker [aria-selected="true"]');
    if (!pick || !/^moraga$/i.test(pick.textContent.trim())) return;
    [['rl-c-temp', 'ensemble_temperature'], ['rl-c-rain', 'rain_14day'], ['rl-c-up', 'upper_air_10day']].forEach(function (k) {
      var e = document.getElementById(k[0]); put(e && e.closest('.rl-card'), k[1]);
    });
  }

  var STATUS = { supported: 'Supported', weakened: 'Weakened', contradicted: 'Contradicted', unresolved: 'Unresolved' };
  function status(h) { return (STATUS[h.status] || STATUS.unresolved) + (!h.settled && (h.status === 'supported' || h.status === 'contradicted') ? ' so far' : ''); }

  function hypothesis(card, h) {
    if (!h || !txt(h.title, 140) || !txt(h.statement, 600)) return;
    var s = el('details', 'li-hyp'), sum = el('summary'), box = el('div', 'li-sum'), top = el('div', 'li-hyp-top');
    top.appendChild(el('span', 'li-kicker', 'Working hypothesis'));
    top.appendChild(el('span', 'li-status', status(h) + (h.decided_at && !h.settled ? ' · decided ' + time(ms(h.decided_at)) : '')));
    box.appendChild(top);
    box.appendChild(el('h4', 'li-head', txt(h.title, 140)));
    sum.appendChild(box); s.appendChild(sum);
    keep(s, 'hypothesis');
    s.appendChild(el('p', 'li-text', txt(h.statement, 600) + ' ' + txt(h.mechanism, 700)));
    [['Would strengthen it', h.strengthen], ['Would weaken it', h.weaken]].forEach(function (x) {
      if (!txt(x[1], 500)) return;
      var p = el('p', 'li-text li-ev'); p.appendChild(el('b', '', x[0] + ': ')); p.appendChild(document.createTextNode(txt(x[1], 500))); s.appendChild(p);
    });
    var past = (Array.isArray(doc.earlier_hypotheses) ? doc.earlier_hypotheses : []).filter(function (x) { return txt(x.title, 140); }).slice(0, 3);
    if (past.length) {
      var d = el('details', 'li-past'); d.appendChild(el('summary', '', 'Earlier hypotheses'));
      past.forEach(function (x) { var p = el('p', 'li-text'); p.appendChild(document.createTextNode(txt(x.title, 140) + ' ')); p.appendChild(el('span', 'li-status', status(x) + (x.settled ? '' : ' · open'))); d.appendChild(p); });
      s.appendChild(d);
    }
    card.appendChild(s);
  }

  function synoptic() {
    var first = document.getElementById('regional'), sec = document.getElementById('lab-synoptic'), y = doc && doc.synoptic_intelligence, at = doc && ms(doc.generated_at);
    var ok = first && y && txt(y.headline, 140) && txt(y.analysis, 3000) && Date.now() - at < SHOW_H * HOUR;
    if (!ok) { if (sec) sec.remove(); return; }
    if (sec && sec.dataset.at === String(at)) return;
    var open = sec; sec = el('section'); sec.id = 'lab-synoptic'; sec.dataset.at = at;
    var intro = el('div', 'intro'), h2 = el('h2', 'has-hic'), ic = el('img', 'dwl-hic');
    ic.src = 'icons/header/atmosphere.svg?v=1'; ic.alt = ''; ic.width = ic.height = 24;
    h2.appendChild(ic); h2.appendChild(el('span', '', 'Synoptic intelligence')); intro.appendChild(h2);
    intro.appendChild(el('p', '', 'What the atmosphere is doing, and why.'));
    var card = el('article', 'card li-card');
    card.appendChild(el('h3', 'li-title', txt(y.headline, 140)));
    var ps = txt(y.analysis, 3000).split(/\n\s*\n/), more = el('details', 'li-more');
    card.appendChild(el('p', 'li-text', ps[0].trim()));
    if (ps.length > 1) {
      more.appendChild(el('summary', '', 'Full discussion'));
      ps.slice(1).forEach(function (p) { more.appendChild(el('p', 'li-text', p.trim())); });
      keep(more, 'synoptic'); card.appendChild(more);
    }
    card.appendChild(el('p', 'li-meta', 'Written ' + time(at) + ' by Claude, from GFS ' + run(doc.gfs_run) + (doc.ecmwf_run ? ' and ECMWF ' + run(doc.ecmwf_run) : '') + ' data'));
    hypothesis(card, doc.working_hypothesis);
    sec.appendChild(intro); sec.appendChild(card);
    if (open) open.replaceWith(sec); else first.parentNode.insertBefore(sec, first);
  }

  function draw() { try { synoptic(); charts(); } catch (e) { console.warn('lab intelligence', e); } }
  function load() {
    if (Date.now() - loadedAt < 10 * 60e3) return;
    loadedAt = Date.now();
    Promise.all([get(URL_), get('manifest.json'), get('gfs_pwat.json'), get('pacific_synoptic.json')]).then(function (r) {
      if (r[0] && r[0].schema_version === 1) doc = r[0];
      if (!r[0]) loadedAt = 0;
      now = current(r[1], r[2], r[3]);
      if (doc) draw();
    });
  }
  // The Lab shares its page with the Local forecast: wait until it is actually open.
  function start() {
    if (document.body.classList.contains('public-mode')) return;
    load();
    var host = document.getElementById('regional-lab');
    if (host && !host.dataset.li) { host.dataset.li = '1'; new MutationObserver(function () { if (doc) regional(); }).observe(host, { childList: true }); }
  }
  function init() {
    start();
    new MutationObserver(start).observe(document.body, { attributes: true, attributeFilter: ['class'] });
    document.addEventListener('visibilitychange', function () { if (!document.hidden) start(); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
