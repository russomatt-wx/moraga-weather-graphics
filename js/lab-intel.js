/* Lab atmospheric intelligence: two discussions at the top of the Lab, each folded to its headline (the National Weather
   Service's own, then the Synoptic Intelligence article), and a short analysis under each chart. Ours is written twice a day from the package in docs/LAB.md, checked, and published to the
   lab-intelligence branch. Nothing is generated here. A chart's text shows as current only while the chart on the page
   is the very run and hour it was written for; after that it folds away under its own time. */
(function () {
  'use strict';
  var URL_ = 'https://raw.githubusercontent.com/russomatt-wx/moraga-weather-graphics/lab-intelligence/lab-intelligence.json';
  var HOUR = 3600e3, SHOW_H = 36, CHART_H = 20, NWS_H = 18, doc = null, nws = null, now = {}, loadedAt = 0, nwsAt = 0, opened = {};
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

  // One discussion: a card that shows only its source, time and headline until it is opened.
  function card(key, source, at, headline, body) {
    var c = el('article', 'card sy-card'), h = el('h3', 'sy-title'), btn = el('button', 'sy-toggle'), top = el('span', 'sy-top');
    var fold = el('div', 'sy-fold'), inner = el('div', 'sy-body'), end = el('button', 'sy-end'), when = el('time', 'sy-time', time(at));
    c.id = 'sy-' + key; fold.id = 'sy-' + key + '-text'; btn.type = end.type = 'button';
    btn.setAttribute('aria-controls', fold.id); when.dateTime = new Date(at).toISOString();
    top.appendChild(el('span', 'sy-source', source)); top.appendChild(when);
    btn.appendChild(top); btn.appendChild(el('span', 'sy-headline', headline)); btn.appendChild(icon('chev'));
    h.appendChild(btn); c.appendChild(h);
    var set = function (open) { opened[key] = open; c.classList.toggle('is-open', open); btn.setAttribute('aria-expanded', String(open)); fold.inert = !open; };
    end.appendChild(el('span', '', 'Collapse discussion')); end.appendChild(icon('chev'));
    inner.appendChild(body); inner.appendChild(end); fold.appendChild(inner); c.appendChild(fold);
    btn.addEventListener('click', function () { set(!opened[key]); });
    end.addEventListener('click', function () {
      var y = toHeading(c);
      set(false); btn.focus({ preventScroll: true });
      window.scrollTo({ top: y, behavior: still() ? 'auto' : 'smooth' });
    });
    set(!!opened[key]);
    return c;
  }
  function part(period, notes, fill) {
    var s = el('section', 'sy-part' + (period ? '' : ' no-period')), t = el('div', 'sy-part-text');
    if (period) { var h = el('h4', 'sy-period', period); notes.forEach(function (n) { if (n) h.appendChild(el('small', '', n)); }); s.appendChild(h); }
    fill(t); s.appendChild(t); return s;
  }

  function claude() {
    var y = doc && doc.synoptic_intelligence, at = doc && ms(doc.generated_at);
    if (!y || !txt(y.headline, 140) || !(txt(y.synopsis, 900) || txt(y.analysis, 4000)) || !(Date.now() - at < SHOW_H * HOUR)) return null;
    var a = article(y), body = el('div');
    body.appendChild(el('p', 'sy-by', 'Analysis by Claude · GFS ' + run(doc.gfs_run) + (doc.ecmwf_run ? ' · ECMWF ' + run(doc.ecmwf_run) : '')));
    body.appendChild(el('p', 'sy-text sy-synopsis', a.synopsis));
    a.parts.forEach(function (x) { body.appendChild(part(x.period, [], function (t) { paras(t, x.text); })); });
    return card('synoptic', 'Synoptic Intelligence', at, txt(y.headline, 140), body);
  }

  function weatherService() {
    if (!nws || !(Date.now() - nws.at < NWS_H * HOUR)) return null;
    var body = el('div'), foot = el('p', 'sy-foot'), link = el('a', '', 'Original at weather.gov');
    nws.sections.forEach(function (x) {
      body.appendChild(part(x.name, [x.range, x.issued && 'Issued ' + x.issued], function (t) {
        var list = null;
        x.blocks.forEach(function (b) {
          if (b.kind !== 'item') { list = null; t.appendChild(el(b.kind === 'head' ? 'h5' : 'p', b.kind === 'head' ? 'sy-sub' : 'sy-text', b.text)); return; }
          if (!list) { list = el('ul', 'sy-list'); t.appendChild(list); }
          list.appendChild(el('li', '', b.text));
        });
      }));
    });
    link.href = 'https://forecast.weather.gov/product.php?site=MTR&issuedby=MTR&product=AFD&format=txt&version=1&glossary=0'; link.target = '_blank'; link.rel = 'noopener';
    foot.appendChild(document.createTextNode('Written by the National Weather Service, San Francisco Bay Area. ')); foot.appendChild(link);
    body.appendChild(foot);
    return card('nws', 'National Weather Service', nws.written, nws.headline, body);
  }

  function discussions() {
    var first = document.getElementById('regional'), old = document.getElementById('lab-synoptic'); if (!first) return;
    var cards = [weatherService(), claude()].filter(Boolean), key = cards.map(function (c) { return c.id + c.querySelector('time').dateTime; }).join();
    if (!cards.length) { if (old) old.remove(); return; }
    if (old && old.dataset.key === key) return;
    var sec = el('section', 'sy'), h2 = el('h2', 'sy-h'), ic = el('img', 'dwl-hic');
    sec.id = 'lab-synoptic'; sec.dataset.key = key; sec.setAttribute('aria-labelledby', 'sy-h');
    h2.id = 'sy-h'; ic.src = 'icons/header/atmosphere.svg?v=1'; ic.alt = ''; ic.width = ic.height = 24;
    h2.appendChild(ic); h2.appendChild(el('span', '', 'Forecast Discussions')); sec.appendChild(h2);
    cards.forEach(function (c) { sec.appendChild(c); });
    if (old) old.replaceWith(sec); else first.parentNode.insertBefore(sec, first);
  }

  // The Bay Area office's newest discussion, straight from the National Weather Service. A failed check keeps the last one.
  function loadNws() {
    var json = function (u) { return fetch(u, { cache: 'no-store' }).then(function (r) { if (!r.ok) throw Error(r.status); return r.json(); }); };
    return json('https://api.weather.gov/products/types/AFD/locations/MTR').then(function (l) {
      var items = (l['@graph'] || []).slice(0, 3);
      var next = function (i) {
        if (!items[i]) return null;
        return json('https://api.weather.gov/products/' + encodeURIComponent(items[i].id)).then(function (p) {
          var d = window.DWLDiscussion.parse(p.productText), at = ms(p.issuanceTime || items[i].issuanceTime);
          return d.headline && Number.isFinite(at) ? { at: at, written: d.at || at, headline: d.headline, sections: d.sections } : next(i + 1);
        });
      };
      return next(0);
    }).then(function (d) { if (d) { nws = d; show(discussions); } }).catch(function (e) { nwsAt = 0; console.warn('NWS discussion', e); });
  }

  function show(f) { try { f(); } catch (e) { console.warn('lab intelligence', e); } }
  function draw() { show(discussions); show(charts); }
  function load() {
    if (Date.now() - nwsAt >= 10 * 60e3) { nwsAt = Date.now(); loadNws(); }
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
