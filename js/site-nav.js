/* Diablo Labs: the one site header (logo + Local · Map · Satellite · Lab · Marine · Station · Quakes), used on every page.
 *
 * Put  <div class="dsn-host" id="dwl-sitenav" data-page="local|map|sat|lab|marine|station|quake"></div>  where the header goes and load this
 * script right after it (synchronously, so the header is there before the page's own scripts run).
 *   data-inpage="1"   on index.html: Local and Lab switch views in place (buttons with data-weather-view),
 *                     a second header (Lab view) uses id="dwl-sitenav-lab",
 *                     and the highlighted tab follows body.public-mode.
 *   data-compact="1"  on map.html: tabs only, in a small glass bar over the map.
 * Below 900px the tabs are a bar fixed to the bottom of the screen; from 900px they sit in the header.
 * Styles: css/site-nav.css.
 */
(function () {
  var host = document.querySelector('.dsn-host:not(.dsn)');   // the newest header not yet built (index.html has two)
  if (!host) return;
  // The Diablo mark (same drawing as the original site header); gradient ids get a per-header suffix.
  var MARK = "<svg class=\"dsn-mark\" viewBox=\"70 70 1035 640\" aria-hidden=\"true\"><defs><linearGradient id=\"cl-SFX\" x1=\"0\" y1=\"0\" x2=\"0\" y2=\"1\"><stop offset=\"0\" stop-color=\"#9cc3d8\"/><stop offset=\".5\" stop-color=\"#4a7899\"/><stop offset=\"1\" stop-color=\"#0b3658\"/></linearGradient><linearGradient id=\"lt-SFX\" x1=\"0\" y1=\"1\" x2=\"1\" y2=\"0\"><stop offset=\"0\" stop-color=\"#6cf0ff\"/><stop offset=\"1\" stop-color=\"#c2fcff\"/></linearGradient><linearGradient id=\"dk-SFX\" x1=\"0\" y1=\"0\" x2=\"1\" y2=\"1\"><stop offset=\"0\" stop-color=\"#3ee6ff\"/><stop offset=\"1\" stop-color=\"#00d4ff\"/></linearGradient></defs><path d=\"M621 202A279 279 0 0 1 1006 532\" fill=\"none\" stroke=\"#00defd\" stroke-width=\"24\"/><path d=\"M80 703 435 400 431 517Z\" fill=\"url(#lt-SFX)\"/><path d=\"M435 400 565 495V620L431 517Z\" fill=\"url(#dk-SFX)\"/><path d=\"M565 495 771 292V446L565 620Z\" fill=\"url(#lt-SFX)\"/><path d=\"M771 292 1097 695 771 446Z\" fill=\"url(#dk-SFX)\"/><path d=\"M280 322a74 74 0 1 1 18-146 114 114 0 0 1 221 6 70 70 0 1 1 13 140Z\" fill=\"url(#cl-SFX)\" stroke=\"currentColor\" stroke-width=\"25\" stroke-linejoin=\"round\"/><path d=\"M317 363 267 434M390 363 354 406\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"23\" stroke-linecap=\"round\"/></svg>";
  var page = host.getAttribute('data-page') || '';
  var inpage = host.getAttribute('data-inpage') === '1';
  var compact = host.getAttribute('data-compact') === '1';
  var loc = null;
  try { loc = new URLSearchParams(location.search).get('loc') || new URLSearchParams(location.search).get('city'); } catch (e) {}

  function cityNow() {
    // The location the person is looking at, else the saved selection, else their favourite.
    try {
      var k = document.querySelector('.public-location-choice[aria-pressed="true"]');
      if (k && k.dataset.publicCity) return k.dataset.publicCity;
      if (window.DWLPlace) return DWLPlace.get();
      return loc || localStorage.getItem('wx-selected-city') || localStorage.getItem('wx-favorite-city');
    } catch (e) { return loc; }
  }
  // Icons show in the bottom bar only.
  var ICON = {"local": "<path d=\"M7 18.500h10a4 4 0 0 0 .6-7.950A5.500 5.500 0 0 0 7.100 9.600 4.500 4.500 0 0 0 7 18.500ZM15 3.500v1.500M20.500 6l-1 .8M21.500 11H20\"/>", "map": "<path d=\"m9 4-6 2.500v13L9 17l6 3 6-2.500v-13L15 7 9 4ZM9 4v13M15 7v13\"/>", "lab": "<path d=\"M8.500 3h7M10 3v6.200L4.700 18.200A1.900 1.900 0 0 0 6.300 21h11.400a1.900 1.900 0 0 0 1.600-2.800L14 9.200V3M7.300 14.500h9.400\"/>", "marine": "<path d=\"M3 8c1.500-1.300 3-1.300 4.500 0s3 1.300 4.500 0 3-1.300 4.500 0 3 1.300 4.500 0M3 13c1.500-1.300 3-1.300 4.500 0s3 1.300 4.500 0 3-1.300 4.500 0 3 1.300 4.500 0M3 18c1.500-1.300 3-1.300 4.500 0s3 1.300 4.500 0 3-1.300 4.500 0 3 1.300 4.500 0\"/>", "station": "<path d=\"M12 13v8M9 21h6M7.800 14.200a6 6 0 0 1 0-8.400M16.200 5.800a6 6 0 0 1 0 8.400M5 17a10 10 0 0 1 0-14M19 3a10 10 0 0 1 0 14\"/><circle cx=\"12\" cy=\"10\" r=\"1.600\"/>"};
  ICON.quake = '<path d="M2 12h4l2-5 3 11 3-14 3 8h5"/>';
  ICON.sat = '<rect x="9" y="9" width="6" height="6" rx="1" transform="rotate(45 12 12)"/><path d="m7.500 11.500-4-4 3.500-3.500 4 4M12.500 16.500l4 4 3.500-3.500-4-4M15 9l2-2M4 15.500A4.500 4.500 0 0 0 8.500 20"/>';
  function tab(key, label, full, href, extra) {
    label = '<svg viewBox="0 0 24 24" aria-hidden="true">' + ICON[key] + '</svg><span>' + label + '</span>';
    var cur = key === page ? ' aria-current="page"' : '';
    if (inpage && (key === 'local' || key === 'lab'))
      return '<button type="button" data-weather-view="' + (key === 'lab' ? 'observatory' : 'public') + '" data-tab="' + key + '"' + cur + (extra || '') + ' aria-label="' + full + '">' + label + '</button>';
    return '<a href="' + href + '" data-tab="' + key + '"' + cur + (extra || '') + ' aria-label="' + full + '">' + label + '</a>';
  }
  var city = cityNow();
  var qCity = city ? '?city=' + encodeURIComponent(city) : '';
  var localHref = 'index.html' + qCity + '#local';
  var tabs = '<nav class="dsn-tabs" aria-label="Main sections">' +
    tab('local', 'Local', 'Local Weather', localHref) +
    tab('map', 'Map', 'Weather Map', 'map.html' + (city ? '?loc=' + encodeURIComponent(city) : '')) +
    tab('sat', 'Satellite', 'Satellite', 'satellite-viewer.html') +
    tab('lab', 'Lab', 'Forecast Lab', 'index.html' + qCity + '#lab', inpage && host.getAttribute('data-lab-id') ? ' id="' + host.getAttribute('data-lab-id') + '"' : '') +
    tab('marine', 'Marine', 'Marine &amp; Surf', 'marine.html' + qCity) +
    tab('station', 'Station', 'My Station, KCAMORAG71', 'station.html' + qCity) +
    tab('quake', 'Quakes', 'Earthquake Watch', 'earthquake.html') + '</nav>';
  var brand = compact ? '' :
    '<a class="dsn-brand" href="' + localHref + '" aria-label="Diablo Labs home">' +
    MARK.replace(/-SFX/g, '-' + (host.id || 'dsn')) +
    '<span class="dsn-txt"><span class="dsn-wm">Diablo Labs</span><span class="dsn-tag">Hyperlocal Weather Intelligence</span></span></a>';
  host.className = 'dsn-host dsn' + (compact ? ' dsn-compact' : '');
  host.setAttribute('role', 'banner');
  host.innerHTML = brand + tabs;
  document.documentElement.classList.add(compact ? 'dsn-bar-map' : 'dsn-bar');
  if (!compact && !window.dsnScroll) { window.dsnScroll = function () { document.documentElement.classList.toggle('dsn-scrolled', window.scrollY > 8); }; addEventListener('scroll', window.dsnScroll, { passive: true }); window.dsnScroll(); }

  // Every tab keeps the neighborhood currently selected.
  host.querySelectorAll('[data-tab]').forEach(function (el) {
    el.addEventListener('click', function () {
      var c = cityNow();
      if (!c) return;
      if (window.DWLPlace) DWLPlace.set(c);
      var key = el.getAttribute('data-tab');
      if (key === 'map') el.href = 'map.html?loc=' + encodeURIComponent(c);
      else if (key === 'local') el.href = 'index.html?city=' + encodeURIComponent(c) + '#local';
      else if (key === 'lab' && el.tagName === 'A') el.href = 'index.html?city=' + encodeURIComponent(c) + '#lab';
      else if (key === 'marine') el.href = 'marine.html?city=' + encodeURIComponent(c);
      else if (key === 'station') el.href = 'station.html?city=' + encodeURIComponent(c);
    });
  });

  if (!document.querySelector('link[href*="family=Outfit"]')) {
    var f = document.createElement('link');
    f.rel = 'stylesheet';
    f.href = 'https://fonts.googleapis.com/css2?family=Outfit:wght@800&display=swap';
    document.head.appendChild(f);
  }

  if (inpage) {
    // index.html: highlight Local or Lab to match the view that is showing.
    var sync = function () {
      var want = document.body.classList.contains('public-mode') ? 'local' : 'lab';
      [].forEach.call(host.querySelectorAll('[data-tab]'), function (b) {
        if (b.getAttribute('data-tab') === want) b.setAttribute('aria-current', 'page');
        else b.removeAttribute('aria-current');
      });
    };
    var start = function () { sync(); new MutationObserver(sync).observe(document.body, { attributes: true, attributeFilter: ['class'] }); };
    if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
  }
})();
