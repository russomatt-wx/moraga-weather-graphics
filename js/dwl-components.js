/* Diablo Labs shared UI components.
   Both the Local Weather and Observatory views render forecast cards through
   these helpers, so the two views cannot drift apart. Styling lives in css/site.css. */
(function () {
  'use strict';

  /* Share identical same-site data downloads. Several page scripts fetch the same JSON/CSV
     files (each with its own cache-busting ?t=…), which on a phone connection delayed the
     files Local Weather needs. Within 60 s, one download is shared and each caller gets
     its own copy of the response. Cross-site requests are untouched. */
  if (window.fetch && !window.fetch.__dwlShared) {
    var nativeFetch = window.fetch.bind(window), shared = {};
    var sharedFetch = function (input, init) {
      try {
        var method = (init && init.method) || (input && input.method) || 'GET';
        var url = new URL(typeof input === 'string' ? input : input.url, location.href);
        if (method === 'GET' && url.origin === location.origin && /\.(json|csv)$/i.test(url.pathname)) {
          var key = url.pathname, hit = shared[key], now = Date.now();
          if (!hit || now - hit.at > 60000) {
            hit = shared[key] = { at: now, p: nativeFetch(input, init) };
            hit.p.then(function (r) { if (!r.ok) delete shared[key]; }, function () { delete shared[key]; });
          }
          return hit.p.then(function (r) { return r.clone(); });
        }
        // Open-Meteo forecasts go through the worker's shared, edge-cached copy first (Open-Meteo
        // rate-limits busy IPs with HTTP 429); a direct request is the fallback.
        if (method === 'GET' && url.href.indexOf('https://api.open-meteo.com/v1/forecast?') === 0) {
          var viaWorker = 'https://moraga-live-observations.russo-matt.workers.dev/forecast' + url.search;
          return nativeFetch(viaWorker, init).then(function (r) { return r.ok ? r : nativeFetch(input, init); }, function () { return nativeFetch(input, init); });
        }
      } catch (e) { /* fall through to a normal fetch */ }
      return nativeFetch(input, init);
    };
    sharedFetch.__dwlShared = true;
    window.fetch = sharedFetch;
  }

  // Single temperature palette for the whole site (20–110 °F).
  var STOPS = [
    [20, [105, 68, 186]], [30, [88, 114, 217]], [40, [54, 158, 224]], [50, [28, 181, 184]],
    [60, [55, 185, 90]], [70, [255, 220, 55]], [80, [255, 144, 36]], [90, [228, 44, 51]],
    [100, [218, 42, 115]], [110, [239, 79, 161]]
  ];
  function tempColor(t) {
    if (!Number.isFinite(t)) return '#9fb6c8';
    if (t <= STOPS[0][0]) return 'rgb(' + STOPS[0][1].join(',') + ')';
    for (var k = 1; k < STOPS.length; k++) {
      if (t <= STOPS[k][0]) {
        var a = STOPS[k - 1], b = STOPS[k], w = (t - a[0]) / (b[0] - a[0]);
        return 'rgb(' + a[1].map(function (v, i) { return Math.round(v + (b[1][i] - v) * w); }).join(',') + ')';
      }
    }
    return 'rgb(' + STOPS[STOPS.length - 1][1].join(',') + ')';
  }

  // The temperature map's palette (TEMP_ST in js/map.js, -20 to 130 °F with extension stops): one shared
  // mapping so the map, the hourly strip and the 10-day highs and lows all color a temperature the same way.
  var MAP_STOPS = [[-40, '#FCF1F8'], [-20, '#F5D7E9'], [-10, '#D9B9E5'], [0, '#A99BE8'], [10, '#806FD1'], [20, '#6484DF'],
    [30, '#477FE0'], [40, '#28B8DB'], [50, '#24C96B'], [55, '#39D65D'], [60, '#F0DC32'], [70, '#F5A52E'], [80, '#ED6332'],
    [90, '#DF303D'], [100, '#C92D49'], [110, '#BD258D'], [120, '#A922B8'], [130, '#8E1CA5'], [150, '#5A1270']].map(function (a) {
      return [a[0], [1, 3, 5].map(function (i) { return parseInt(a[1].slice(i, i + 2), 16); })]; });
  function tempColorMap(t) {
    if (!Number.isFinite(t)) return '#9fb6c8';
    var S = MAP_STOPS;
    if (t <= S[0][0]) return 'rgb(' + S[0][1].join(',') + ')';
    for (var k = 1; k < S.length; k++) {
      if (t <= S[k][0]) {
        var a = S[k - 1], b = S[k], w = (t - a[0]) / (b[0] - a[0]);
        return 'rgb(' + a[1].map(function (v, i) { return Math.round(v + (b[1][i] - v) * w); }).join(',') + ')';
      }
    }
    return 'rgb(' + S[S.length - 1][1].join(',') + ')';
  }

  // The same palette for text on the 10-day card: about 22% less saturated, then lightened only as far as needed to stay
  // readable (4.5:1 on the raised row, #152C40). Very hot and very cold colors are the ones that need it.
  function tempTextColor(t) {
    var c = (tempColorMap(t).match(/\d+/g) || []).map(Number);
    if (c.length !== 3) return '#9fb6c8';
    var lum = function (q) { q = q.map(function (v) { v /= 255; return v <= .03928 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); }); return .2126 * q[0] + .7152 * q[1] + .0722 * q[2]; };
    var y = .213 * c[0] + .715 * c[1] + .072 * c[2], bg = lum([21, 44, 64]) + .05;
    c = c.map(function (v) { return Math.min(255, (y + (v - y) * .78) * 1.06); });
    for (var i = 0; i < 40 && (lum(c) + .05) / bg < 4.6; i++) c = c.map(function (v) { return v + (255 - v) * .03; });
    return 'rgb(' + c.map(Math.round).join(',') + ')';
  }

  // Daily rainfall, inches -> one solid color, on a fixed scale for every location and day (not intensity or warning level).
  // A missing or invalid amount returns '' so the caller keeps its default color: unknown is not the same as dry.
  // A day reaches orange at 1.75 in and red at 2.5 in; the 10-day total keeps a longer scale (orange 2.5, red 4).
  function rainStops(orange, red) {
    return [[0, '#94A3B8'], [0.01, '#82C9F5'], [0.25, '#32CDE8'], [0.75, '#39D58B'], [1, '#E4DC48'], [orange, '#FFA343'], [red, '#FF6262']].map(function (a) {
      return [a[0], [1, 3, 5].map(function (i) { return parseInt(a[1].slice(i, i + 2), 16); })]; });
  }
  var RAIN_STOPS = rainStops(1.75, 2.5), RAIN_TOTAL_STOPS = rainStops(2.5, 4);
  function rainColor(inches, total) {
    if (typeof inches !== 'number' || !Number.isFinite(inches) || inches < 0) return '';
    var S = total ? RAIN_TOTAL_STOPS : RAIN_STOPS, x = Math.min(inches, S[S.length - 1][0]), k = 1;
    while (x > S[k][0]) k++;
    var a = S[k - 1], b = S[k], w = (x - a[0]) / (b[0] - a[0]);
    return 'rgb(' + a[1].map(function (v, i) { return Math.round(v + (b[1][i] - v) * w); }).join(',') + ')';
  }

  // WMO weather code -> transparent illustrated icon (weather-icons/v7/*.webp, made by scripts/make_weather_icons.py).
  var ICON_LABEL = {
    sun: 'Sunny', mostlySun: 'Mostly sunny', partly: 'Partly cloudy', overcast: 'Cloudy', fog: 'Fog',
    storm: 'Thunderstorms', showersSun: 'Showers', showers: 'Showers', rain: 'Rain', heavyRain: 'Heavy rain',
    drizzle: 'Drizzle', cloudy: 'Mostly cloudy', slightRain: 'Light rain', chance: 'Chance of rain', clearing: 'Clearing', snow: 'Snow',
    showersCloud: 'Showers', heavyShowers: 'Heavy showers', heavyShowersSun: 'Heavy showers'
  };
  function iconName(code) {
    if (code === 0) return 'sun';
    if (code === 1) return 'mostlySun';
    if (code === 2) return 'partly';
    if (code === 2.5) return 'cloudy'; // 'Mostly cloudy' text from the observed sky
    if (code === 3) return 'overcast';
    if (code === 45 || code === 48) return 'fog';
    if (code >= 95) return 'storm';
    // Codes with a fraction are ours, not WMO's: showers without sun, and heavy showers with or without it (see rainIcon).
    if (code === 80.5) return 'showersCloud';
    if (code === 82.25) return 'heavyShowersSun';
    if (code === 82.5) return 'heavyShowers';
    if (code >= 80 && code <= 82) return 'showersSun';
    if (code === 65 || code === 67) return 'heavyRain';
    if (code >= 61 && code <= 67) return 'rain';
    if (code >= 51 && code <= 57) return 'drizzle';
    if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snow';
    return 'mostlySun';
  }
  // Icons containing a sun have night versions (moon) in weather-icons/v7/night/.
  var NIGHT = { sun: 1, mostlySun: 1, partly: 1, clearing: 1, cloudy: 1, showersSun: 1, slightRain: 1, chance: 1, showers: 1, storm: 1, snow: 1, heavyShowersSun: 1 };
  var NIGHT_LABEL = { sun: 'Clear', mostlySun: 'Mostly clear', partly: 'Partly cloudy', clearing: 'Clearing', showersSun: 'Showers', slightRain: 'Showers', cloudy: 'Mostly cloudy', chance: 'Chance of rain', showers: 'Showers', storm: 'Thunderstorms', snow: 'Snow', heavyShowersSun: 'Heavy showers' };
  // extraClass 'is-large' loads the 512 px artwork, for the current-conditions icon.
  function icon(code, extraClass, night) {
    var name = iconName(code), isNight = !!night && NIGHT[name];
    return '<img class="dwl-icon' + (extraClass ? ' ' + extraClass : '') + '" src="weather-icons/v7/' + (/\bis-large\b/.test(extraClass || '') ? 'lg/' : '') + (isNight ? 'night/' : '') + name +
      '.webp?v=1" alt="' + (isNight ? NIGHT_LABEL[name] : ICON_LABEL[name]) + '" width="64" height="64"' +
      (isNight ? ' onerror="this.onerror=null;this.src=this.src.replace(\'/night/\',\'/\')"' : '') + '>';
  }

  // Section header icons (icons/header/*.svg, made by scripts/make_header_icons.py). Decorative: the title beside them says it.
  function headerIcon(name, size, cls) {
    return '<img class="dwl-hic' + (cls ? ' ' + cls : '') + '" src="icons/header/' + name + '.svg?v=1" alt="" width="' + (size || 24) + '" height="' + (size || 24) + '" decoding="async">';
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }

  /* One forecast day card.
     o = { today, day, date, high, low (numbers °F), highText, lowText, iconCode,
           condition, pop ('70%' or ''), amount ('0.25″' or ''), extra (trusted HTML), tag, cls } */
  // One compact row per day: when | icon | condition + rain | high | temperature bar | low.
  // The bar is a plain high-to-low colour gradient.
  // Title Case for condition text ("Chance of Rain", "Mostly Cloudy"); short joining words stay lower case.
  function titleCase(t) {
    return String(t == null ? '' : t).replace(/\b([a-z])([a-z]*)/g, function (w, a, b, i) { return i && /^(of|in|at|by|the|and|or|to|after|before|until|then|with)$/.test(w) ? w : a.toUpperCase() + b; });
  }
  function dayCard(o) {
    var hi = tempColor(o.high), lo = tempColor(o.low);
    var tag = o.tag || 'article';
    // No rain forecast (0.00″ and under a 20% chance): drop the rain line so the condition sits centred.
    var popN = parseFloat(o.pop), amtN = parseFloat(String(o.amount || '').replace(/[^0-9.]/g, ''));
    var dry = (!o.amount || (/^0?\.00/.test(String(o.amount).trim()) && amtN === 0)) && !(popN >= 20);
    var rainLine = !dry && (o.pop || o.amount)
      ? '<div class="dwl-day-rain"' + (rainColor(o.rainIn) ? ' style="--rain-amt:' + rainColor(o.rainIn) + '"' : '') + '><i class="dwl-day-drop" aria-hidden="true"></i>' + (o.pop ? '<span>' + esc(o.pop) + '</span>' : '') +
        (o.pop && o.amount ? '<span class="dwl-day-dot" aria-hidden="true">·</span>' : '') +
        (o.amount ? '<span class="dwl-day-amount">' + esc(o.amount) + '</span>' : '') + '</div>'
      : '';
    var dataT = (Number.isFinite(o.high) ? ' data-hi="' + o.high + '"' : '') + (Number.isFinite(o.low) ? ' data-lo="' + o.low + '"' : '');
    // Our own (pre-NWS-blend) high/low, read by the nightly archive so blend weights are learned honestly.
    dataT += (Number.isFinite(o.rawHigh) ? ' data-raw-hi="' + o.rawHigh + '"' : '') + (Number.isFinite(o.rawLow) ? ' data-raw-lo="' + o.rawLow + '"' : '');
    return '<' + tag + ' class="dwl-day' + (o.cls ? ' ' + o.cls : '') + (o.today ? ' is-today' : '') + '" style="--hi:' + hi + ';--lo:' + lo + '"' + dataT + '>' +
      '<div class="dwl-day-when">' + (o.today ? '<span class="dwl-pill">' + (tonight() ? 'Tonight' : 'Today') + '</span>' : '') +
        '<strong>' + esc(o.day) + '</strong><span>' + esc(o.date) + '</span></div>' +
      '<div class="dwl-day-icon">' + icon(o.iconCode, '', o.night) + '</div>' +
      '<div class="dwl-day-sky"><div class="dwl-day-cond">' + esc(titleCase(String(o.condition).replace(/^(early am|late am|am|pm|early|late|morning|afternoon|evening|overnight)\s+(?=\S)/i, '').replace(/^slight chance of (rain|showers)$/i, 'Slight Chance').replace(/^./, function (c) { return c.toUpperCase(); }))) + '</div>' + rainLine + '</div>' +
      '<div class="dwl-day-hi" aria-label="High">' + esc(o.highText) + '</div>' +
      '<div class="dwl-day-bar" aria-hidden="true"></div>' +
      '<div class="dwl-day-lo" aria-label="Low">' + esc(o.lowText) + '</div>' +
      (o.wind ? '<div class="dwl-day-wind"><i aria-hidden="true"></i>' + esc(o.wind) + '</div>' : '') +
      (o.extra || '') +
      '</' + tag + '>';
  }
  // Position each day's dot on the coldest-low .. warmest-high range of the whole list.
  function rangeBars(list) {
    if (!list) return;
    var cards = [].slice.call(list.querySelectorAll('.dwl-day[data-hi][data-lo]'));
    if (!cards.length) return;
    var lows = cards.map(function (c) { return +c.dataset.lo; }), highs = cards.map(function (c) { return +c.dataset.hi; });
    var min = Math.min.apply(null, lows), max = Math.max.apply(null, highs), span = Math.max(1, max - min);
    cards.forEach(function (c) {
      var mid = (+c.dataset.hi + +c.dataset.lo) / 2;
      c.style.setProperty('--pos', Math.max(0, Math.min(1, (mid - min) / span)).toFixed(3));
    });
  }


  /* Moraga blended forecast, published by the Observatory renderer so Local Weather
     shows exactly the same skill-weighted, bias-corrected highs and lows. */
  var moraga = {};
  function publishBlend(date, high, low) {
    if (Number.isFinite(high) && Number.isFinite(low)) moraga[date] = { high: high, low: low };
  }
  function blendReady() { window.dispatchEvent(new CustomEvent('dwl:blend')); }
  function moragaBlend(date) { return moraga[date] || null; }

  /* NWS alerts for a location. A point query alone misses storm-based alerts (Flood Advisory,
     Flash Flood / Severe Thunderstorm Warning) whose polygon edge passes just outside the point —
     e.g. the Nov 13 2026 Flood Advisory for central Contra Costa skirted Moraga by ~20 m.
     So also include alerts issued for the location's county, flagged as "nearby". */
  var zoneCache = {};
  function countyFor(lat, lon) {
    var key = lat.toFixed(3) + ',' + lon.toFixed(3);
    if (!zoneCache[key]) {
      zoneCache[key] = fetch('https://api.weather.gov/points/' + lat.toFixed(4) + ',' + lon.toFixed(4), { headers: { Accept: 'application/geo+json' } })
        .then(function (r) { if (!r.ok) throw Error('points ' + r.status); return r.json(); })
        .then(function (j) { return String(j.properties && j.properties.county || '').split('/').pop() || 'CAC013'; })
        .catch(function () { return 'CAC013'; }); // Contra Costa County: all Local Weather towns
    }
    return zoneCache[key];
  }
  var RANK = function (p) {
    var e = String(p.event || '');
    if (/warning/i.test(e) || p.severity === 'Extreme' || p.severity === 'Severe') return 0;
    if (/watch/i.test(e)) return 1;
    if (/advisory/i.test(e)) return 2;
    return 3;
  };
  function fetchAlerts(lat, lon) {
    var get = function (q) {
      return fetch('https://api.weather.gov/alerts/active?' + q, { headers: { Accept: 'application/geo+json' }, cache: 'no-store' })
        .then(function (r) { if (!r.ok) throw Error('NWS alerts ' + r.status); return r.json(); })
        .then(function (j) { return Array.isArray(j.features) ? j.features : []; });
    };
    var point = get('point=' + lat.toFixed(4) + ',' + lon.toFixed(4));
    var county = countyFor(lat, lon).then(function (z) { return get('zone=' + z); }).catch(function () { return []; });
    return Promise.all([point, county]).then(function (res) {
      var now = Date.now(), seen = {}, out = [];
      var keep = function (f, nearby) {
        var p = f.properties || {}, id = p.id || f.id;
        if (!id || seen[id] || p.status !== 'Actual' || p.messageType === 'Cancel') return;
        var end = Date.parse(p.ends || p.expires || '');
        if (Number.isFinite(end) && end <= now) return;
        seen[id] = 1; f._nearby = nearby; f._upcoming = Number.isFinite(Date.parse(p.onset)) && Date.parse(p.onset) > now; out.push(f);
      };
      res[0].forEach(function (f) { keep(f, false); });
      res[1].forEach(function (f) { keep(f, true); });
      return out.sort(function (a, b) { return RANK(a.properties) - RANK(b.properties) || (a._nearby - b._nearby); });
    });
  }

  /* Show the first 5 forecast days, with a button for the rest. State is remembered per list
     (key), so re-rendering the cards keeps the reader's choice. */
  var expanded = {};
  // California state holidays (CalHR list, without Cesar Chavez Day and the day after Thanksgiving):
  // [name, emoji, theme colour 1, theme colour 2, muted label colour, '#7E5230'] for a given year.
  function holidays(y) {
    var nth = function (m, wd, n) { var d = new Date(y, m, 1); var off = (wd - d.getDay() + 7) % 7; return new Date(y, m, 1 + off + 7 * (n - 1)); };
    var last = function (m, wd) { var d = new Date(y, m + 1, 0); return new Date(y, m, d.getDate() - ((d.getDay() - wd + 7) % 7)); };
    var easter = (function () { var a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3),
      h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
      return new Date(y, Math.floor((h + l - 7 * m + 114) / 31) - 1, ((h + l - 7 * m + 114) % 31) + 1); })();
    var list = [
      [new Date(y, 0, 1), "New Year's Day", '🎉', '#ffd34d', '#c9d6e8', '#6B6038'],
      [nth(0, 1, 3), 'Martin Luther King Jr. Day', '✊', '#c9a227', '#7a5cff', '#574A78'],
      [nth(1, 1, 3), "Presidents' Day", '🇺🇸', '#e0313f', '#3b6cff', '#3B5278'],
      [last(4, 1), 'Memorial Day', '🇺🇸', '#e0313f', '#3b6cff', '#3B5278'],
      [new Date(y, 6, 4), 'Independence Day', '🎆', '#e0313f', '#3b6cff', '#3B5278'],
      [nth(8, 1, 1), 'Labor Day', '🇺🇸', '#e0313f', '#3b6cff', '#3B5278'],
      [new Date(y, 10, 11), 'Veterans Day', '🇺🇸', '#e0313f', '#3b6cff', '#3B5278'],
      [nth(10, 4, 4), 'Thanksgiving Day', '🦃', '#f59e0b', '#b45309'],
      [new Date(y, 11, 25), 'Christmas Day', '🎄', '#e0313f', '#22c55e', '#803C46'],
    ];
    var out = {};
    list.forEach(function (h) { out[(h[0].getMonth() + 1) + '-' + h[0].getDate()] = h.slice(1); });
    return out;
  }
  var MONTHS = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
  // Tag 10-day cards that fall on a holiday (reads the "Nov 26" date label on each card).
  function markHolidays(list) {
    if (!list) return;
    var now = new Date();
    list.querySelectorAll('.dwl-day').forEach(function (card) {
      var old = card.querySelector('.dwl-hol'); if (old) old.remove(); card.classList.remove('has-hol'); delete card.dataset.holiday;
      var label = (card.querySelector('.dwl-day-when span:last-child, .v2-d-day span:last-child') || {}).textContent || '';
      var m = label.trim().match(/^([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2})$/);
      if (!m || MONTHS[m[1].toLowerCase()] === undefined) return;
      var mon = MONTHS[m[1].toLowerCase()], day = +m[2], y = now.getFullYear();
      if (mon < now.getMonth() - 6) y++;
      var h = holidays(y)[(mon + 1) + '-' + day];
      if (!h) return;
      // The row stays a standard row: only its date turns champagne. The name is in the opened day and read by screen readers.
      card.classList.add('has-hol'); card.dataset.holiday = h[0];
      var aria = card.getAttribute('aria-label');
      if (!aria) card.querySelector('.v2-d-day, .dwl-day-when').insertAdjacentHTML('afterbegin', '<em class="dwl-hol">' + esc(h[0]) + '</em>'); // visually hidden
      if (aria && aria.indexOf(h[0]) < 0) card.setAttribute('aria-label', h[0] + ', ' + aria);
    });
  }
  function collapseDays(list, key) {
    if (!list) return;
    rangeBars(list);
    var cards = list.querySelectorAll('.dwl-day');
    var btn = list.nextElementSibling && list.nextElementSibling.classList.contains('dwl-more') ? list.nextElementSibling : null;
    if (cards.length <= 7) { list.classList.remove('is-collapsed'); if (btn) btn.remove(); return; }
    if (!btn) {
      btn = document.createElement('button');
      btn.type = 'button'; btn.className = 'dwl-more';
      list.insertAdjacentElement('afterend', btn);
      btn.addEventListener('click', function () { expanded[key] = !expanded[key]; collapseDays(list, key); });
    }
    var open = !!expanded[key], more = cards.length - 7;
    list.classList.toggle('is-collapsed', !open);
    btn.setAttribute('aria-expanded', String(open));
    btn.textContent = open ? 'Show fewer days' : 'Show ' + more + ' more days';
  }

  /* Rain timing for a day's condition label. amounts = expected rain (in) in each local period:
     {overnight: 0-6h, morning: 6-12h, afternoon: 12-18h, evening: 18-24h}. Returns a short prefix,
     or '' when rain is spread through the day. */
  function timingPrefix(a) {
    if (!a) return '';
    var o = a.overnight || 0, m = a.morning || 0, f = a.afternoon || 0, e = a.evening || 0, t = o + m + f + e;
    if (t < 0.01) return '';
    if (e / t >= 0.65) return 'Evening';
    if (o / t >= 0.65) return 'Early AM';
    if ((o + m) / t >= 0.7) return 'AM';
    if ((f + e) / t >= 0.7) return 'PM';
    return '';
  }
  // Hourly series {time:['YYYY-MM-DDTHH:MM'], precipitation:[in]} → per-period totals for one date.
  function periodAmounts(hourly, date) {
    if (!hourly || !hourly.time) return null;
    var out = { overnight: 0, morning: 0, afternoon: 0, evening: 0 }, n = 0;
    for (var i = 0; i < hourly.time.length; i++) {
      var t = hourly.time[i];
      if (t.slice(0, 10) !== date) continue;
      var v = Number(hourly.precipitation[i]); if (!Number.isFinite(v)) continue;
      var h = Number(t.slice(11, 13)); n++;
      out[h < 6 ? 'overnight' : h < 12 ? 'morning' : h < 18 ? 'afternoon' : 'evening'] += Math.max(0, v);
    }
    return n >= 18 ? out : null;
  }
  // Same per-period amounts from a feed's hourly_conditions {model: {time, precipitation_mm}}:
  // average of the models that cover at least 18 hours of that date. Used by both views.
  function modelPeriodAmounts(hc, date) {
    if (!hc) return null;
    var out = { overnight: 0, morning: 0, afternoon: 0, evening: 0 }, models = [];
    Object.keys(hc).forEach(function (name) {
      var sr = hc[name]; if (!sr || !sr.time) return;
      var hours = [];
      sr.time.forEach(function (t, i) { if (t.slice(0, 10) === date) { var v = Number(sr.precipitation_mm && sr.precipitation_mm[i]); if (Number.isFinite(v)) hours.push({ h: Number(t.slice(11, 13)), v: Math.max(0, v) }); } });
      if (hours.length >= 18) models.push(hours);
    });
    if (!models.length) return null;
    models.forEach(function (hours) { hours.forEach(function (x) { out[x.h < 6 ? 'overnight' : x.h < 12 ? 'morning' : x.h < 18 ? 'afternoon' : 'evening'] += x.v / models.length; }); });
    return out;
  }
  /* Today's card should describe the rest of today, not rain that already fell before dawn.
     From the published multi-model hours: share of models with ≥0.01" still to come (as a
     rounded chance), mean remaining amount, cloud cover and timing. Null before 6 AM or late
     at night, when the whole-day numbers are still the right summary. */
  function laHour() { return Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hour: '2-digit', hourCycle: 'h23' }).format(new Date())); }
  /* Today's row becomes 'Tonight' one hour before sunset (about 4 PM in December, 7:30 PM in June) until midnight.
     Sunset is for the East Bay; the other places are within a few minutes of it. */
  function sunsetHour(at) {
    var n = Math.floor((at - Date.UTC(at.getUTCFullYear(), 0, 0)) / 864e5), g = 2 * Math.PI / 365 * (n - 0.5), r = Math.PI / 180, lat = 37.85 * r;
    var eq = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
    var dec = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
    var ha = Math.acos(Math.cos(90.833 * r) / (Math.cos(lat) * Math.cos(dec)) - Math.tan(lat) * Math.tan(dec)) / r;
    return (720 + 4 * 122.1 + 4 * ha - eq) / 60; // hours UTC
  }
  function tonight(at) {
    at = at || new Date();
    var p = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(at).split(':'), h = +p[0] + p[1] / 60;
    var utc = at.getUTCHours() + at.getUTCMinutes() / 60, shift = Math.round(((utc - h + 24) % 24)); // 7 or 8 hours
    return h >= sunsetHour(at) - shift - 1;
  }
  function restOfToday(hc, date) {
    var now = laHour();
    if (!hc || now < 6) return null; // before 6 AM the whole-day forecast is still the right story
    var models = [];
    Object.keys(hc).forEach(function (name) {
      var sr = hc[name]; if (!sr || !sr.time) return;
      var rain = 0, cloud = [], hours = 0, per = { overnight: 0, morning: 0, afternoon: 0, evening: 0 };
      sr.time.forEach(function (t, i) {
        var h = Number(t.slice(11, 13));
        if (t.slice(0, 10) !== date || h < now) return;
        var v = Number(sr.precipitation_mm && sr.precipitation_mm[i]), c = Number(sr.cloud_cover_pct && sr.cloud_cover_pct[i]);
        if (Number.isFinite(v)) { rain += Math.max(0, v); hours++; per[h < 12 ? 'morning' : h < 18 ? 'afternoon' : 'evening'] += Math.max(0, v); }
        if (Number.isFinite(c)) cloud.push(c);
      });
      if (hours >= Math.max(1, Math.floor((24 - now) * 0.75))) models.push({ rain: rain, per: per, cloud: cloud.length ? cloud.reduce(function (a, b) { return a + b; }, 0) / cloud.length : null });
    });
    if (!models.length) return null;
    var avg = function (f) { var v = models.map(f).filter(function (x) { return x !== null; }); return v.length ? v.reduce(function (a, b) { return a + b; }, 0) / v.length : null; };
    var per = { overnight: 0, morning: avg(function (m) { return m.per.morning; }), afternoon: avg(function (m) { return m.per.afternoon; }), evening: avg(function (m) { return m.per.evening; }) };
    return {
      chance: Math.round(100 * models.filter(function (m) { return m.rain >= 0.01; }).length / models.length / 10) * 10,
      amount: avg(function (m) { return m.rain; }),
      night: tonight(),
      cloud: avg(function (m) { return m.cloud; }),
      periods: per
    };
  }
  // Rest of today from the live hourly forecast (the same data as the Next 24 Hours cards), so the
  // Today row and the hourly strip never disagree. Amounts are inches (precipitation_unit=inch).
  function liveRestOfToday(hourly, date) {
    var t = hourly && hourly.time, now = laHour(), late = now >= 18 || tonight();
    if (!t || !hourly.precipitation_probability) return null;
    var pops = [], rain = 0, cloud = [], per = { overnight: 0, morning: 0, afternoon: 0, evening: 0 };
    t.forEach(function (x, i) {
      var h = Number(x.slice(11, 13));
      if (x.slice(0, 10) !== date || h < now) return;
      var p = Number(hourly.precipitation_probability[i]), v = Number(hourly.precipitation && hourly.precipitation[i]), c = Number(hourly.cloud_cover && hourly.cloud_cover[i]);
      if (Number.isFinite(p)) pops.push(p);
      if (Number.isFinite(v)) { rain += Math.max(0, v); per[h < 6 ? 'overnight' : h < 12 ? 'morning' : h < 18 ? 'afternoon' : 'evening'] += Math.max(0, v); }
      if (Number.isFinite(c) && late) cloud.push(c);
    });
    // Until evening, today's sky describes the daytime (8 AM-4 PM, including hours already past), so a
    // sunny afternoon isn't dragged to 'Cloudy' by clouds due after dark. From 'Tonight' on (or 6 PM): the rest of the night.
    if (!late && hourly.cloud_cover) t.forEach(function (x, i) {
      var h = Number(x.slice(11, 13)), c = Number(hourly.cloud_cover[i]);
      if (x.slice(0, 10) === date && h >= 8 && h <= 16 && Number.isFinite(c)) cloud.push(c);
    });
    if (!pops.length) return null;
    return { chance: Math.round(Math.max.apply(null, pops) / 10) * 10, amount: rain, night: tonight(),
      cloud: cloud.length ? cloud.reduce(function (a, b) { return a + b; }, 0) / cloud.length : null, periods: per };
  }
  // One cloud-cover scale for the 10-day and the 36-hour cards (2.5 = the Mostly cloudy icon).
  function skyFromCover(c, night) {
    if (c < 30) return { code: 1, text: night ? 'Mostly clear' : 'Mostly sunny' };
    if (c < 60) return { code: 2, text: 'Partly cloudy' };
    if (c < 85) return { code: 2.5, text: 'Mostly cloudy' };
    return { code: 3, text: 'Cloudy' };
  }
  // A later day the hourly data fully covers (tomorrow): its sky from those same daytime hours, so the
  // 10-day agrees with the 36-hour cards. Dry days only; returns null when the hours aren't there.
  function daySkyFromHourly(hourly, date) {
    if (!hourly || !hourly.time || !hourly.cloud_cover) return null;
    var c = [], wet = false;
    hourly.time.forEach(function (t, i) {
      if (t.slice(0, 10) !== date) return; var h = +t.slice(11, 13); if (h < 9 || h > 16) return;
      var v = Number(hourly.cloud_cover[i]); if (Number.isFinite(v)) c.push(v);
      var p = Number(hourly.precipitation_probability && hourly.precipitation_probability[i]); if (p >= 30) wet = true;
    });
    if (c.length < 6 || wet) return null;
    return skyFromCover(c.reduce(function (a, b) { return a + b; }, 0) / c.length, false);
  }
  function applyRestOfToday(o, hc, date, hourly) {
    if (!o || !o.today) return o;
    o.night = tonight();
    var r = liveRestOfToday(hourly, date) || restOfToday(hc, date);
    if (!r) return o;
    o.rest = true; o.night = r.night; // chance, amount and icon now all describe this hour to midnight
    if (r.chance < 20 && r.amount < 0.025) {
      var c = r.cloud === null ? 50 : r.cloud;
      o.pop = ''; o.amount = ''; o.rainIn = r.amount;
      var sk = skyFromCover(c, r.night);
      o.iconCode = sk.code; o.condition = sk.text;
    } else {
      o.pop = Math.max(20, r.chance) + '%';
      o.rainIn = r.amount;
      // Same precision as the 36-hour rain bars (hundredths), so the two add up.
      o.amount = r.amount < 0.005 ? '0.00″' : r.amount < 0.01 ? '<0.01″' : r.amount.toFixed(2) + '″';
      o.iconCode = r.chance >= 60 ? 61 : 80;
      o.condition = timedCondition(r.chance >= 60 ? 'Rain' : r.chance >= 30 ? 'Chance of rain' : 'Slight chance of rain', timingPrefix(r.periods));
    }
    return o;
  }
  /* What a rainy day's rain will be like, from hour-by-hour model rain. The daily total counts only for a very wet day.
     Each model is judged on its own hours, then the middle of the models is used: averaging the hours first would
     smear storms that models time differently into long, weak rain.
       heavy    peak hour >= 0.30 in (the NWS and WMO line for heavy rain), or a day showing 2 in or more
       drizzle  peak hour < 0.04 in
       showers  no wet spell longer than 3 hours, or a chance under 60%; steady otherwise
       storm    the live hourly forecast has thunder in at least 2 hours
       sun      only when daytime cloud cover averages under 70%
     Fewer than 2 models, or models that are mostly dry that day: the existing icon stays. */
  var RAIN_ICON = { wetHour: 0.01, heavyPeak: 0.30, heavyDay: 2, drizzlePeak: 0.04, showerRun: 3, showerChance: 60, sunBelowCloud: 70, stormHours: 2, minModels: 2 };
  function median(v) { v = v.slice().sort(function (a, b) { return a - b; }); var n = v.length; return n ? (n % 2 ? v[(n - 1) / 2] : (v[n / 2 - 1] + v[n / 2]) / 2) : NaN; }
  function rainIcon(o, hc, date, hourly) {
    var c = o && o.iconCode;
    if (!((c >= 51 && c <= 67) || (c >= 80 && c <= 82))) return o;
    var from = o.today ? laHour() : 0, num = function (v) { return v === null || v === undefined || v === '' ? NaN : Number(v); };
    if (hourly && hourly.time && hourly.weather_code) {
      var thunder = hourly.time.filter(function (t, i) { return t.slice(0, 10) === date && +t.slice(11, 13) >= from && num(hourly.weather_code[i]) >= 95; }).length;
      if (thunder >= RAIN_ICON.stormHours) { o.iconCode = 95; return o; }
    }
    var peaks = [], wets = [], runs = [], clouds = [];
    Object.keys(hc || {}).forEach(function (name) {
      var s = hc[name]; if (!s || !s.time) return;
      var hours = 0, wet = 0, run = 0, best = 0, peak = 0, cl = [];
      s.time.forEach(function (t, i) {
        var h = +t.slice(11, 13); if (t.slice(0, 10) !== date || h < from) return;
        var v = num(s.precipitation_mm && s.precipitation_mm[i]), k = num(s.cloud_cover_pct && s.cloud_cover_pct[i]); // field name says mm; the values are inches
        if (Number.isFinite(k) && ((h >= 8 && h <= 17) || from >= 17)) cl.push(k);
        if (!Number.isFinite(v)) return;
        hours++; peak = Math.max(peak, v);
        if (v >= RAIN_ICON.wetHour) { wet++; best = Math.max(best, ++run); } else run = 0;
      });
      if (hours < (24 - from) * 0.75) return;
      peaks.push(peak); wets.push(wet); runs.push(best);
      if (cl.length) clouds.push(cl.reduce(function (a, b) { return a + b; }, 0) / cl.length);
    });
    var shown = parseFloat(o.amount), veryWet = (Number.isFinite(shown) ? shown : num(o.rainIn)) >= RAIN_ICON.heavyDay; // the amount on the card
    if (peaks.length < RAIN_ICON.minModels || median(wets) < 1) { if (veryWet) o.iconCode = 65; return o; }
    var p = median(peaks), pop = parseFloat(o.pop);
    var showers = median(runs) <= RAIN_ICON.showerRun || pop < RAIN_ICON.showerChance;
    var sun = clouds.length > 0 && median(clouds) < RAIN_ICON.sunBelowCloud;
    if (p >= RAIN_ICON.heavyPeak || veryWet) o.iconCode = showers ? (sun ? 82.25 : 82.5) : 65;
    else if (showers && sun) o.iconCode = 80;
    else if (p < RAIN_ICON.drizzlePeak) o.iconCode = 51;
    else o.iconCode = showers ? 80.5 : 61;
    return o;
  }

  /* A likely trace (60%+ chance, under 0.05 in) is not a steady-rain day. When most models are dry, rainIcon has no rain
     hours to judge by and leaves the steady-rain icon; use sun with light rain, or drizzle under a gray daytime sky. */
  function traceIcon(o, date, hourly) {
    if (!o || o.iconCode !== 61 || !(o.rainIn < 0.05)) return o;
    var c = daytimeCloud(hourly, date, o.today ? laHour() : 0);
    o.iconCode = Number.isFinite(c) && c < RAIN_ICON.sunBelowCloud ? 80 : 51;
    return o;
  }
  // Average cloud cover, 9 AM-4 PM; NaN when fewer than 6 of those hours are there. For today, pass the current hour:
  // only the hours left count, and once under 6 daytime hours remain, the rest of the day.
  function daytimeCloud(hourly, date, from) {
    var c = [], late = from > 11;
    ((hourly && hourly.cloud_cover && hourly.time) || []).forEach(function (t, i) {
      var h = +t.slice(11, 13), v = hourly.cloud_cover[i];
      if (t.slice(0, 10) === date && h >= (late ? from : Math.max(9, from || 0)) && h <= (late ? 23 : 16) && v !== null && Number.isFinite(Number(v))) c.push(Number(v));
    });
    return c.length < (late ? 24 - from : 6) ? NaN : c.reduce(function (x, y) { return x + y; }, 0) / c.length;
  }

  /* Rain total for the days shown, above the 10-day rows. amounts = the rows' own unrounded inches (today: what is left
     of the day). Shown only from RAIN_SUMMARY.minInches up, and only when every day has an amount. */
  var RAIN_SUMMARY = { minInches: 0.5, minDays: 7 };
  function rainSummary(host, dates, amounts) {
    if (!host || !host.parentElement) return;
    var box = host.parentElement.querySelector('.dwl-rainsum');
    var ok = dates && amounts && dates.length >= RAIN_SUMMARY.minDays && amounts.length === dates.length && amounts.every(function (v) { return typeof v === 'number' && Number.isFinite(v) && v >= 0; });
    var sum = ok ? amounts.reduce(function (a, b) { return a + b; }, 0) : 0;
    if (!ok || sum < RAIN_SUMMARY.minInches) { if (box) box.remove(); return; }
    var d = function (x) { return new Date(x + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' }); };
    if (!box) {
      box = document.createElement('div'); box.className = 'dwl-rainsum';
      box.innerHTML = '<span><b></b><small></small></span><strong></strong>';
      var head = host.previousElementSibling;
      host.parentElement.insertBefore(box, head && head.classList.contains('v2-d-head') ? head : host);
    }
    box.querySelector('b').textContent = 'Forecast rainfall';
    box.querySelector('small').textContent = d(dates[0]) + ' – ' + d(dates[dates.length - 1]);
    var total = box.querySelector('strong');
    // The droplet carries the amount's color, on the same scale as the daily rows; the figure itself stays neutral.
    total.innerHTML = '<svg class="dwl-rainsum-drop" viewBox="0 0 12 16" aria-hidden="true"><path d="M6 1.9C6 1.9 2.3 6.9 2.3 10.1a3.7 3.7 0 0 0 7.4 0C9.7 6.9 6 1.9 6 1.9z" fill="none" stroke="' + rainColor(sum, true) + '" stroke-width="1.5" stroke-linejoin="round"/></svg>' + sum.toFixed(1) + '″';
  }

  // Fold the timing into a rain condition: 'Rain' → 'AM Rain', 'Chance of Rain' → 'PM Showers'.
  // Timing words (AM/PM/Evening...) are no longer shown on day cards; the condition stays plain.
  function timedCondition(cond, prefix) {
    return cond;
    var c = String(cond);
    if (/slight chance/i.test(c)) return c;
    if (/heavy rain/i.test(c)) return prefix + ' Heavy Rain';
    if (/^rain$|rain likely/i.test(c)) return prefix + ' Rain';
    if (/chance of (rain|showers)|^showers?$/i.test(c)) return prefix + ' Showers';
    if (/drizzle/i.test(c)) return prefix + ' Drizzle';
    if (/thunder/i.test(c)) return prefix + ' Storms';
    return c;
  }

  // ---- Structured alert card: parse the NWS WHAT / WHERE / WHEN / IMPACTS text into a summary,
  // key numbers and key actions (rule-based, from the official text only). ----
  var AI = {
    layers: '<path d="M12 3 3 8l9 5 9-5Z M3 12.5l9 5 9-5 M3 17l9 5 9-5" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/>',
    paw: '<circle cx="7" cy="9" r="1.9" fill="none" stroke="currentColor" stroke-width="1.6"/><circle cx="17" cy="9" r="1.9" fill="none" stroke="currentColor" stroke-width="1.6"/><circle cx="10" cy="5.2" r="1.9" fill="none" stroke="currentColor" stroke-width="1.6"/><circle cx="14" cy="5.2" r="1.9" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M12 11c-3 0-5.5 3.4-5.5 5.6 0 2 2 2.6 3.2 2.2 1-.3 1.6-.6 2.3-.6s1.3.3 2.3.6c1.2.4 3.2-.2 3.2-2.2 0-2.2-2.5-5.6-5.5-5.6Z" fill="none" stroke="currentColor" stroke-width="1.6"/>',
    leaf: '<path d="M5 19c0-8 5-13 15-14-1 10-6 15-14 15M5 19c3-4 6-7 10-9" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>',
    flame: '<path d="M12 21c-4 0-6.5-2.6-6.5-6 0-3.7 3-5.6 4-9 2.5 1.6 3.5 3.6 3.5 5.6 1-.6 1.6-1.6 1.8-2.8C17 10.5 18.5 12.8 18.5 15c0 3.4-2.5 6-6.5 6Z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/>',
    home: '<path d="M4 11 12 4l8 7v9h-5v-5h-6v5H4Z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/>',
    car: '<path d="M5 16V12l2-5h10l2 5v4M4 16h16v3H4ZM7.5 19v1.5M16.5 19v1.5" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round"/>',
    water: '<path d="M12 3.5c3.3 4.2 5.5 7.3 5.5 10a5.5 5.5 0 0 1-11 0c0-2.7 2.2-5.8 5.5-10Z" fill="none" stroke="currentColor" stroke-width="1.7"/>',
    wind: '<path d="M3 8h10a2.6 2.6 0 1 0-2.6-2.6M3 12.5h15a2.6 2.6 0 1 1-2.6 2.6M3 17h7" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>',
    wave: '<path d="M2 9c3-3.5 6-3.5 9 0s6 3.5 9 0M2 16c3-3.5 6-3.5 9 0s6 3.5 9 0" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>',
    bolt: '<path d="M13 2 4 14h7l-1 8 9-12h-7Z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/>',
    thermo: '<path d="M10 4.5a2 2 0 0 1 4 0v9a4 4 0 1 1-4 0Z" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M12 9v7" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
    snow: '<path d="M12 2v20M3.3 7l17.4 10M3.3 17 20.7 7M9 4l3 2 3-2M9 20l3-2 3 2" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>',
    clock: '<circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M12 7.5V12l3 2" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>',
    pin: '<path d="M12 21s7-6.2 7-11.5a7 7 0 1 0-14 0C5 14.8 12 21 12 21Z" fill="none" stroke="currentColor" stroke-width="1.7"/><circle cx="12" cy="9.5" r="2.5" fill="none" stroke="currentColor" stroke-width="1.7"/>',
    spark: '<path d="M12 2.5c.7 4.8 3.7 7.8 8.5 8.5v1c-4.8.7-7.8 3.7-8.5 8.5h-1c-.7-4.8-3.7-7.8-8.5-8.5v-1C7.3 10.3 10.3 7.3 11 2.5Z" fill="currentColor"/>'
  };
  var svgi = function (k) { return '<svg viewBox="0 0 24 24" aria-hidden="true">' + AI[k] + '</svg>'; };
  var ACTIONS = [
    [/layers/i, 'layers', 'Dress in layers'], [/pets|livestock|animals/i, 'paw', 'Protect pets & livestock'],
    [/crops|plants|vegetation/i, 'leaf', 'Cover sensitive plants'], [/heater/i, 'flame', 'Use heaters safely'],
    [/warming cent|cooling cent/i, 'home', 'Find a warming center'], [/turn around|flooded road|flood waters|barricades|water of unknown depth/i, 'car', 'Avoid flooded roads'], [/flood-prone property/i, 'home', 'Protect flood-prone property'],
    [/hydrat|drink plenty/i, 'water', 'Stay hydrated'], [/secure|loose objects|outdoor objects/i, 'wind', 'Secure outdoor items'],
    [/power outage|downed (power )?lines|trees/i, 'bolt', 'Prepare for outages'], [/rocks|jetties|piers|surf\b|water'?s edge/i, 'wave', 'Stay off rocks & jetties'],
    [/travel|drive|driving|motorists/i, 'car', 'Use caution driving'], [/air condition|shade|strenuous/i, 'home', 'Limit time outdoors'],
    [/indoors|shelter/i, 'home', 'Stay indoors']
  ];
  // Flood products list one county per line: "Alameda County in northern California... Contra Costa County in northern California...".
  function countyList(w) {
    var parts = w.split(/\.{3}/).map(function (x) { return x.trim().replace(/ in (?:\w+ )?California\.?$/i, ''); }).filter(Boolean);
    if (!parts.length || !/\.{3}/.test(w) || !parts.every(function (x) { return x.length < 60 && /^[\w .'-]+ County$/.test(x) && !/ in /.test(x); })) return '';
    if (parts.length === 1) return parts[0];
    var n = parts.map(function (x) { return x.replace(/ County$/, ''); });
    if (n.length > 4) return n.slice(0, 3).join(', ') + ' and ' + (n.length - 3) + ' more counties';
    return n.slice(0, -1).join(', ') + ' and ' + n[n.length - 1] + ' counties';
  }
  // here: the alert zone this location is in (from its NWS forecast zone); otherwise the alert's own WHERE.
  function alertParts(p, here) {
    var d = String(p.description || ''), sect = {};
    d.replace(/\* ?([A-Z][A-Z ]+?)\.\.\.([\s\S]*?)(?=\n\s*\n\* ?[A-Z]|\n\* ?[A-Z][A-Z ]+?\.\.\.|$)/g, function (m, k, v) { sect[k.trim()] = v.replace(/\s+/g, ' ').trim(); });
    var what = sect.WHAT || String(p.headline || '').replace(/ by NWS.*$/, ''), impacts = sect.IMPACTS || '';
    var where = countyList(sect.WHERE || ''), counties = !!where;
    if (!where) where = (sect.WHERE || '').replace(/^(The|Portions of|Parts of)\s+/i, '').replace(/\.+$/, '').replace(/ in (?:\w+ )?California$/i, '');
    if (here) where = here;
    if (!where) where = String(p.areaDesc || '').split(';')[0];
    if (!here && !counties && where.length > 60) where = where.split(/,| and /)[0].trim();
    var stats = [], m;
    if ((m = what.match(/(?:temperatures?|lows?|highs?|wind chills?|heat (?:index|indices))[^.]*?(-?\d{1,3})\s*(?:to|-|–)\s*(-?\d{1,3})\b(?!\s*(?:-|to|ft|feet|foot|inch|mph|kt|knots|miles|percent|%|seconds|hours?|am|pm|\.\d))/i)) && !/\b(?:tides?|waves?|surf|swells?|seas|breakers|flood\w*|inundation|low-lying)\b/i.test(m[0])) stats.push(['thermo', /wind chill/i.test(m[0]) ? 'Wind chill' : 'Temps', m[1] + '–' + m[2] + '°']);
    else if ((m = what.match(/(?:as low as|as high as|near|around)\s+(-?\d{1,3})\s*degrees/i))) stats.push(['thermo', 'Temps', m[1] + '°']);
// Gusts are worded several ways: "gusts up to 60 mph", "gusts of 60 to 70 mph", "gusting to 45 mph".
    var g = what.match(/gust(?:s|ing)?\s+(?:(?:up\s+to|as\s+high\s+as|of|to|near|around|between)\s+)*(\d{1,3})(?:\s*(?:to|and|-|–)\s*(\d{1,3}))?\s*mph/i);
    var gusts = g ? (g[2] ? g[1] + '–' + g[2] : 'to ' + g[1]) + ' mph' : '';
    if ((m = what.match(/winds?\s+(?:of\s+)?(\d{1,3})\s*(?:to|-|–)\s*(\d{1,3})\s*mph/i))) stats.push(['wind', 'Wind', m[1] + '–' + m[2] + ' mph', gusts && 'Gusts ' + gusts]);
    else if (g) stats.push(['wind', 'Gusts', gusts.replace(/^to /, 'Up to ')]);
    if ((m = what.match(/(\d+(?:\.\d+)?)\s*(?:to|-|–)\s*(\d+(?:\.\d+)?)\s*inch/i))) stats.push(['water', 'Rain', m[1] + '–' + m[2] + '″']);
    if ((m = what.match(/(?:waves?|seas|surf|breakers)[^.]*?(\d{1,2})\s*(?:to|-|–)\s*(\d{1,2})\s*(?:ft|feet)/i))) stats.push(['wave', 'Waves', m[1] + '–' + m[2] + ' ft']);
    var on = Date.parse(p.onset || p.effective || ''), off = Date.parse(p.ends || p.expires || ''), win = '';
    if (Number.isFinite(on) && Number.isFinite(off) && off > on) {
      var hrs = Math.max(1, Math.round((off - on) / 36e5));
      stats.push([/cold|freeze|frost|winter/i.test(p.event) ? 'snow' : 'clock', 'Duration', hrs < 48 ? hrs + ' hour' + (hrs === 1 ? '' : 's') : Math.round(hrs / 24) + ' days']);
      var f = function (t, o) { return new Date(t).toLocaleString('en-US', Object.assign({ timeZone: 'America/Los_Angeles', hour: 'numeric', minute: '2-digit' }, o || {})).replace(':00', ''); };
      var dayOn = f(on, { weekday: 'short', hour: undefined, minute: undefined }), dayOff = f(off, { weekday: 'short', hour: undefined, minute: undefined });
      win = dayOn + ' ' + f(on) + ' – ' + (dayOn === dayOff ? '' : dayOff + ' ') + f(off);
    }
    if (where) stats.push(['pin', 'Area', where]);
    var first = what.replace(/(\s+(?:is|are|will be))?\s+expected\.?$/i, function (m, verb) { return verb ? m : ''; }).replace(/\.$/, '');
    first = first.replace(/temperatures? as (low|high) as (-?\d+) to (-?\d+) degrees/i, 'temps $2–$3°').replace(/(-?\d+) to (-?\d+) degrees/i, '$1–$2°')
      .replace(/^(\w+) conditions with /i, function (m, w) { return 'A ' + w.toLowerCase() + ' stretch with '; }).replace(/ miles per hour/gi, ' mph').replace(/(\d+) to (\d+) mph/gi, '$1–$2 mph');
    // Combined NWS products ("For the Coastal Flood Advisory, ... For the Coastal Flood Warning, ..."): keep only this alert's part.
    var parts = first.split(/(?=\bFor the [A-Z][\w ]+?(?:Warning|Advisory|Watch|Statement),)/);
    if (parts.length > 1) {
      var mine = parts.filter(function (x) { return x.toLowerCase().indexOf('for the ' + String(p.event || '').toLowerCase() + ',') === 0; })[0];
      if (mine) first = mine.replace(/^For the [^,]+,\s*/, '').replace(/[.\s]+$/, '');
    }
    first = first.charAt(0).toUpperCase() + first.slice(1);
    var imp = impacts.split(/(?<=\.)\s/)[0] || '';
    imp = imp.replace(/^[A-Z][a-z]+ conditions will be hazardous,?\s*/i, 'Hazardous, ').replace(/\s+/g, ' ');
    var acts = [], txt = String(p.instruction || '') + ' ' + impacts;
    ACTIONS.forEach(function (a) { if (acts.length < 3 && a[0].test(txt) && !acts.some(function (x) { return x[1] === a[2] || x[0] === a[1]; })) acts.push([a[1], a[2]]); });
    return { where: where, window: win, summary: first + '.', impact: imp, stats: stats.filter(function (x) { return x[0] !== 'pin'; }).slice(0, 3).concat(stats.filter(function (x) { return x[0] === 'pin'; })), actions: acts };
  }
  function alertRich(A) {
    var s = '<div class="dwl-ar-sum"><div><b>' + esc(A.summary) + '</b>' + (A.impact ? '<span>' + esc(A.impact) + '</span>' : '') + '</div></div>';
    if (A.stats.length) s += '<div class="dwl-ar-stats">' + A.stats.map(function (x) { return '<div>' + svgi(x[0]) + '<span><small>' + esc(x[1]) + '</small><b>' + esc(x[2]) + (x[3] ? '<em>' + esc(x[3]) + '</em>' : '') + '</b></span></div>'; }).join('') + '</div>';
    if (A.actions.length) s += '<div class="dwl-ar-acts"><b>Key actions</b>' + A.actions.map(function (x) { return '<div>' + svgi(x[0]) + '<span>' + esc(x[1]) + '</span></div>'; }).join('') + '</div>';
    return s;
  }
  window.DWL = { tonight: tonight, traceIcon: traceIcon, daytimeCloud: daytimeCloud, skyFromCover: skyFromCover, titleCase: titleCase, alertParts: alertParts, alertRich: alertRich, markHolidays: markHolidays, holidays: holidays, tempColor: tempColor, tempColorMap: tempColorMap, tempTextColor: tempTextColor, headerIcon: headerIcon, rainColor: rainColor, icon: icon, iconName: iconName, dayCard: dayCard, fetchAlerts: fetchAlerts, collapseDays: collapseDays, resetDays: function (key) { delete expanded[key]; }, timingPrefix: timingPrefix, periodAmounts: periodAmounts, modelPeriodAmounts: modelPeriodAmounts, timedCondition: timedCondition, applyRestOfToday: applyRestOfToday, rainIcon: rainIcon, RAIN_ICON: RAIN_ICON, rainSummary: rainSummary, RAIN_SUMMARY: RAIN_SUMMARY, restOfToday: restOfToday, daySkyFromHourly: daySkyFromHourly,
    publishBlend: publishBlend, blendReady: blendReady, moragaBlend: moragaBlend };

  // Section tabs: highlight the tab for the section currently in view.
  document.addEventListener('DOMContentLoaded', function () {
    var nav = document.querySelector('main > nav');
    if (!nav || !('IntersectionObserver' in window)) return;
    var links = Array.prototype.slice.call(nav.querySelectorAll('a[href^="#"]'));
    var byId = {};
    links.forEach(function (a) { byId[a.getAttribute('href').slice(1)] = a; });
    function activate(id) {
      links.forEach(function (a) { a.classList.toggle('is-active', a === byId[id]); });
      var a = byId[id];
      if (a && nav.scrollWidth > nav.clientWidth) {
        // Keep newly added direct destinations visible when the first section is active.
        nav.scrollTo({ left: a === links[0] ? 0 : a.offsetLeft - nav.clientWidth / 2 + a.offsetWidth / 2, behavior: 'smooth' });
      }
    }
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) { if (e.isIntersecting) activate(e.target.id); });
    }, { rootMargin: '-35% 0px -60% 0px' });
    Object.keys(byId).forEach(function (id) { var s = document.getElementById(id); if (s) io.observe(s); });
    activate(links[0] && links[0].getAttribute('href').slice(1));
  });
})();
