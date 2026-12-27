/* Lab atmospheric intelligence: the Synoptic Intelligence article at the top of the Lab, and a short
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

  var ICON = {
    book: '<path d="M12 6.6C10.2 5.3 7.6 4.8 3.5 5v13.2c4.1-.2 6.7.3 8.5 1.6 1.8-1.3 4.4-1.8 8.5-1.6V5c-4.1-.2-6.7.3-8.5 1.6zM12 6.6v13.2"/>',
    chev: '<path d="m6 9.5 6 6 6-6"/>'
  };
  function icon(k) { var s = el('span', 'sy-' + k); s.setAttribute('aria-hidden', 'true'); s.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' + ICON[k] + '</svg>'; return s; }
  var still = function () { return window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches; };
  var paras = function (host, t) { t.split(/\n\s*\n/).forEach(function (p) { if (p.trim()) host.appendChild(el('p', 'sy-text', p.trim())); }); };

  // The edition's text: a synopsis and dated sections. Older editions had one text, whose first paragraph is the synopsis.
  function article(y) {
    var parts = (Array.isArray(y.sections) ? y.sections : []).map(function (x) { return { period: txt(x && x.period, 60), text: txt(x && x.text, 3000) }; }).filter(function (x) { return x.text; });
    if (txt(y.synopsis, 900) && parts.length) return { synopsis: txt(y.synopsis, 900), parts: parts };
    var ps = txt(y.analysis, 4000).split(/\n\s*\n/);
    return { synopsis: ps[0].trim(), parts: ps.length > 1 ? [{ period: '', text: ps.slice(1).join('\n\n') }] : [] };
  }

  // Bring the section heading just below whatever is pinned to the top of the screen.
  function toHeading(sec) {
    var top = 0, nav = document.querySelector('main > nav');
    if (nav && getComputedStyle(nav).position === 'sticky') top = nav.offsetHeight + (parseFloat(getComputedStyle(nav).top) || 0);
    return Math.max(0, sec.getBoundingClientRect().top + window.scrollY - top - 12);
  }

  function disclosure(card, sec, parts) {
    var btn = el('button', 'sy-toggle'), label = el('span', 'sy-label'), fold = el('div', 'sy-fold'), body = el('div', 'sy-body'), end = el('button', 'sy-end');
    btn.type = end.type = 'button'; fold.id = 'sy-discussion';
    btn.setAttribute('aria-controls', fold.id);
    btn.appendChild(icon('book')); btn.appendChild(label); btn.appendChild(icon('chev'));
    var set = function (open) {
      opened.synoptic = open; card.classList.toggle('is-open', open);
      btn.setAttribute('aria-expanded', String(open)); fold.inert = !open;
      label.textContent = open ? 'Hide forecast discussion' : 'Full forecast discussion';
    };
    parts.forEach(function (x) {
      var s = el('section', 'sy-part' + (x.period ? '' : ' no-period')), t = el('div', 'sy-part-text');
      if (x.period) s.appendChild(el('h4', 'sy-period', x.period));
      paras(t, x.text); s.appendChild(t); body.appendChild(s);
    });
    end.appendChild(el('span', '', 'Collapse discussion')); end.appendChild(icon('chev'));
    body.appendChild(end); fold.appendChild(body);
    btn.addEventListener('click', function () { set(!opened.synoptic); });
    end.addEventListener('click', function () {
      var y = toHeading(sec);
      set(false); btn.focus({ preventScroll: true });
      window.scrollTo({ top: y, behavior: still() ? 'auto' : 'smooth' });
    });
    set(!!opened.synoptic);
    card.appendChild(btn); card.appendChild(fold);
  }

  function synoptic() {
    var first = document.getElementById('regional'), old = document.getElementById('lab-synoptic'), y = doc && doc.synoptic_intelligence, at = doc && ms(doc.generated_at);
    var ok = first && y && txt(y.headline, 140) && (txt(y.synopsis, 900) || txt(y.analysis, 4000)) && Date.now() - at < SHOW_H * HOUR;
    if (!ok) { if (old) old.remove(); return; }
    if (old && old.dataset.at === String(at)) return;
    var a = article(y), sec = el('section', 'sy'), head = el('div', 'sy-head'), h2 = el('h2', 'sy-h'), ic = el('img', 'dwl-hic'), when = el('time', 'sy-time', time(at) + ' PT');
    sec.id = 'lab-synoptic'; sec.dataset.at = at; sec.setAttribute('aria-labelledby', 'sy-h');
    h2.id = 'sy-h'; ic.src = 'icons/header/atmosphere.svg?v=1'; ic.alt = ''; ic.width = ic.height = 24;
    when.dateTime = new Date(at).toISOString();
    h2.appendChild(ic); h2.appendChild(el('span', '', 'Synoptic Intelligence')); head.appendChild(h2); head.appendChild(when);
    var card = el('article', 'card sy-card'), by = el('p', 'sy-by');
    card.appendChild(el('h3', 'sy-title', txt(y.headline, 140)));
    by.appendChild(el('span', '', 'Analysis by Claude'));
    by.appendChild(el('span', '', 'GFS ' + run(doc.gfs_run) + (doc.ecmwf_run ? ' · ECMWF ' + run(doc.ecmwf_run) : '')));
    card.appendChild(by);
    card.appendChild(el('p', 'sy-text sy-synopsis', a.synopsis));
    if (a.parts.length) disclosure(card, sec, a.parts);
    sec.appendChild(head); sec.appendChild(card);
    if (old) old.replaceWith(sec); else first.parentNode.insertBefore(sec, first);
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
