/* Diablo Weather Lab: the one site header (logo + Local · Map · Lab · Marine · Station), used on every page.
 *
 * Put  <div class="dsn-host" id="dwl-sitenav" data-page="local|map|lab|marine|station"></div>  where the header goes and load this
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
  var MARK = "<svg class=\"dsn-mark\" width=\"62\" height=\"37\" viewBox=\"0 -14 160 96\" aria-hidden=\"true\"><defs><linearGradient id=\"lt-SFX\" x1=\"0\" y1=\"0\" x2=\"1\" y2=\"1\"><stop offset=\"0\" stop-color=\"#f4feff\"/><stop offset=\"1\" stop-color=\"#8fe6ff\"/></linearGradient><linearGradient id=\"dk-SFX\" x1=\"0\" y1=\"0\" x2=\"1\" y2=\"1\"><stop offset=\"0\" stop-color=\"#5fd6f7\"/><stop offset=\"1\" stop-color=\"#0a9fd6\"/></linearGradient><linearGradient id=\"arc-SFX\" x1=\"0\" y1=\"0\" x2=\"1\" y2=\"1\"><stop offset=\"0\" stop-color=\"#7fe9ff\"/><stop offset=\"1\" stop-color=\"#1ab8ee\"/></linearGradient><radialGradient id=\"cl-SFX\" gradientUnits=\"userSpaceOnUse\" cx=\"52\" cy=\"13\" r=\"36\" gradientTransform=\"translate(52 13) scale(1 .62) translate(-52 -13)\"><stop offset=\"0\" stop-color=\"#3f5064\"/><stop offset=\".5\" stop-color=\"#617286\"/><stop offset=\".8\" stop-color=\"#a9b7c7\"/><stop offset=\"1\" stop-color=\"#f2f6fb\"/></radialGradient><linearGradient id=\"hi-SFX\" gradientUnits=\"userSpaceOnUse\" x1=\"60\" y1=\"-12\" x2=\"56\" y2=\"10\"><stop offset=\"0\" stop-color=\"#ffffff\" stop-opacity=\".95\"/><stop offset=\"1\" stop-color=\"#ffffff\" stop-opacity=\"0\"/></linearGradient></defs><path d=\"M84.75 8.33A37.02 37.02 0 0 1 141 46.77\" fill=\"none\" stroke=\"#19dcf6\" stroke-opacity=\".14\" stroke-width=\"9\" stroke-linecap=\"round\"/><path d=\"M84.75 8.33A37.02 37.02 0 0 1 141 46.77\" fill=\"none\" stroke=\"url(#arc-SFX)\" stroke-width=\"4\" stroke-linecap=\"round\"/><path d=\"M2 80 58 30 58 50Z\" fill=\"url(#lt-SFX)\"/><path d=\"M58 30 80 47 80 65 58 50Z\" fill=\"#79dcf8\"/><path d=\"M80 47 110 17 108 40 80 65Z\" fill=\"url(#lt-SFX)\"/><path d=\"M110 17 158 80 108 40Z\" fill=\"url(#dk-SFX)\"/><path d=\"M73 23.5A10.9 10.9 0 0 0 70.41 2.01A15 15 0 0 0 40.64 3.27A10.9 10.9 0 0 0 35 23.5Z\" fill=\"none\" stroke=\"#bfefff\" stroke-opacity=\".10\" stroke-width=\"9\" stroke-linejoin=\"round\"/><path d=\"M73 23.5A10.9 10.9 0 0 0 70.41 2.01A15 15 0 0 0 40.64 3.27A10.9 10.9 0 0 0 35 23.5Z\" fill=\"none\" stroke=\"#dff7ff\" stroke-opacity=\".22\" stroke-width=\"5.5\" stroke-linejoin=\"round\"/><defs><linearGradient id=\"cf-SFX\" gradientUnits=\"userSpaceOnUse\" x1=\"0\" y1=\"-11\" x2=\"0\" y2=\"24\"><stop offset=\"0\" stop-color=\"#ffffff\"/><stop offset=\".3\" stop-color=\"#dde6f3\"/><stop offset=\".7\" stop-color=\"#8ea5c3\"/><stop offset=\"1\" stop-color=\"#4f6f97\"/></linearGradient><linearGradient id=\"bolt-SFX\" gradientUnits=\"userSpaceOnUse\" x1=\"56\" y1=\"23\" x2=\"81\" y2=\"55\"><stop offset=\"0\" stop-color=\"#f4feff\"/><stop offset=\".55\" stop-color=\"#bff2ff\"/><stop offset=\"1\" stop-color=\"#79dcf8\"/></linearGradient></defs><path d=\"M73 23.5A10.9 10.9 0 0 0 70.41 2.01A15 15 0 0 0 40.64 3.27A10.9 10.9 0 0 0 35 23.5Z\" fill=\"url(#cf-SFX)\"/><path d=\"M73 23.5A10.9 10.9 0 0 0 70.41 2.01A15 15 0 0 0 40.64 3.27A10.9 10.9 0 0 0 35 23.5Z\" fill=\"none\" stroke=\"#ffffff\" stroke-width=\"3.2\" stroke-linejoin=\"round\"/><path d=\"M47.4 24.4L54 24.4L50 30.8L53.4 30.8L44.2 41.6L47.6 33.8L44.6 33.8Z\" fill=\"none\" stroke=\"#8ee9ff\" stroke-opacity=\".45\" stroke-width=\"2.6\" stroke-linejoin=\"round\"/><path d=\"M47.4 24.4L54 24.4L50 30.8L53.4 30.8L44.2 41.6L47.6 33.8L44.6 33.8Z\" fill=\"url(#bolt-SFX)\"/></svg>";
  var page = host.getAttribute('data-page') || '';
  var inpage = host.getAttribute('data-inpage') === '1';
  var compact = host.getAttribute('data-compact') === '1';
  var loc = null;
  try { loc = new URLSearchParams(location.search).get('loc'); } catch (e) {}

  function cityNow() {
    // The location the person is looking at (Local page), else the one opened on the map, else their favourite.
    try {
      var k = document.querySelector('.public-location-choice[aria-pressed="true"]');
      return (k && k.dataset.publicCity) || loc || localStorage.getItem('wx-favorite-city');
    } catch (e) { return loc; }
  }
  // Icons show in the bottom bar only.
  var ICON = {"local": "<path d=\"M7 18.500h10a4 4 0 0 0 .6-7.950A5.500 5.500 0 0 0 7.100 9.600 4.500 4.500 0 0 0 7 18.500ZM15 3.500v1.500M20.500 6l-1 .8M21.500 11H20\"/>", "map": "<path d=\"m9 4-6 2.500v13L9 17l6 3 6-2.500v-13L15 7 9 4ZM9 4v13M15 7v13\"/>", "lab": "<path d=\"M8.500 3h7M10 3v6.200L4.700 18.200A1.900 1.900 0 0 0 6.300 21h11.400a1.900 1.900 0 0 0 1.600-2.800L14 9.200V3M7.300 14.500h9.400\"/>", "marine": "<path d=\"M3 8c1.500-1.300 3-1.300 4.500 0s3 1.300 4.500 0 3-1.300 4.500 0 3 1.300 4.500 0M3 13c1.500-1.300 3-1.300 4.500 0s3 1.300 4.500 0 3-1.300 4.500 0 3 1.300 4.500 0M3 18c1.500-1.300 3-1.300 4.500 0s3 1.300 4.500 0 3-1.300 4.500 0 3 1.300 4.500 0\"/>", "station": "<path d=\"M12 13v8M9 21h6M7.800 14.200a6 6 0 0 1 0-8.400M16.200 5.800a6 6 0 0 1 0 8.400M5 17a10 10 0 0 1 0-14M19 3a10 10 0 0 1 0 14\"/><circle cx=\"12\" cy=\"10\" r=\"1.600\"/>"};
  function tab(key, label, full, href, extra) {
    label = '<svg viewBox="0 0 24 24" aria-hidden="true">' + ICON[key] + '</svg><span>' + label + '</span>';
    var cur = key === page ? ' aria-current="page"' : '';
    if (inpage && (key === 'local' || key === 'lab'))
      return '<button type="button" data-weather-view="' + (key === 'lab' ? 'observatory' : 'public') + '" data-tab="' + key + '"' + cur + (extra || '') + ' aria-label="' + full + '">' + label + '</button>';
    return '<a href="' + href + '" data-tab="' + key + '"' + cur + (extra || '') + ' aria-label="' + full + '">' + label + '</a>';
  }
  var localHref = 'index.html' + (loc ? '?city=' + encodeURIComponent(loc) : '') + '#local';
  var tabs = '<nav class="dsn-tabs" aria-label="Main sections">' +
    tab('local', 'Local', 'Local Weather', localHref) +
    tab('map', 'Map', 'Weather Map', 'map.html') +
    tab('lab', 'Lab', 'Forecast Lab', 'index.html#lab', inpage && host.getAttribute('data-lab-id') ? ' id="' + host.getAttribute('data-lab-id') + '"' : '') +
    tab('marine', 'Marine', 'Marine &amp; Surf', 'marine.html') +
    tab('station', 'Station', 'My Station, KCAMORAG71', 'station.html') + '</nav>';
  var brand = compact ? '' :
    '<a class="dsn-brand" href="index.html#local" aria-label="Diablo Weather Lab home">' +
    MARK.replace(/-SFX/g, '-' + (host.id || 'dsn')) +
    '<span class="dsn-wm"><span>Diablo</span><span>Weather Lab</span></span></a>' +
    '<div class="dsn-tag">Hyperlocal Weather Intelligence</div>';
  host.className = 'dsn-host dsn' + (compact ? ' dsn-compact' : '');
  host.setAttribute('role', 'banner');
  host.innerHTML = brand + tabs;
  document.documentElement.classList.add(compact ? 'dsn-bar-map' : 'dsn-bar');
  if (!compact && !window.dsnScroll) { window.dsnScroll = function () { document.documentElement.classList.toggle('dsn-scrolled', window.scrollY > 8); }; addEventListener('scroll', window.dsnScroll, { passive: true }); window.dsnScroll(); }

  // The Map tab opens the map on the location being viewed.
  var m = host.querySelector('[data-tab="map"]');
  if (m) m.addEventListener('click', function () {
    var c = cityNow();
    if (c) m.href = 'map.html?loc=' + encodeURIComponent(c);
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
