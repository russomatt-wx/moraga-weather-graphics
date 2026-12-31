/* Diablo Labs native shell. Bundled with the app so the first screen works even
   when the live website cannot load. Forecast numbers come from the same widget
   feed the Scriptable iOS widget already uses. */
(function () {
  const SITE = 'https://russomatt-wx.github.io/moraga-weather-graphics/';
  const FEED = 'https://raw.githubusercontent.com/russomatt-wx/moraga-weather-graphics/widget-data/';
  const LOCS_URL = SITE + 'locations.json';
  const NWS = 'https://api.weather.gov/alerts/active?point=';
  const STORE = {
    town: 'dwl.town',
    onboarded: 'dwl.onboarded',
    notify: 'dwl.notify',
    seen: 'dwl.seenAlerts',
    cache: 'dwl.cache.'
  };

  const $ = (id) => document.getElementById(id);
  const cap = window.Capacitor;
  const plugins = (cap && cap.Plugins) || {};
  const native = !!(cap && cap.isNativePlatform && cap.isNativePlatform());

  const state = {
    town: 'Moraga',
    locations: [],
    snapshot: null,
    alerts: [],
    online: true
  };

  function storeGet(key, fallback) {
    try {
      const v = localStorage.getItem(key);
      return v == null ? fallback : v;
    } catch (e) {
      return fallback;
    }
  }
  function storeSet(key, value) {
    try { localStorage.setItem(key, value); } catch (e) {}
  }
  function storeJSON(key, fallback) {
    try { return JSON.parse(storeGet(key, 'null')) ?? fallback; } catch (e) { return fallback; }
  }

  async function prefGet(key, fallback) {
    if (plugins.Preferences) {
      const { value } = await plugins.Preferences.get({ key });
      return value == null ? fallback : value;
    }
    return storeGet(key, fallback);
  }
  async function prefSet(key, value) {
    storeSet(key, value);
    if (plugins.Preferences) await plugins.Preferences.set({ key, value });
  }

  function requestURL(url) {
    // weather.gov rejects unknown query keys such as t=, so only cache-bust hosts that allow it.
    if (/api\.weather\.gov/i.test(url)) return url;
    return url + (url.includes('?') ? '&' : '?') + 't=' + Date.now();
  }

  async function fetchJSON(url) {
    const headers = {
      Accept: 'application/geo+json, application/json',
      'Cache-Control': 'no-cache',
      Pragma: 'no-cache',
      'User-Agent': 'DiabloLabs/1.0 (https://russomatt-wx.github.io/moraga-weather-graphics/)'
    };
    const bust = requestURL(url);
    if (plugins.CapacitorHttp) {
      const res = await plugins.CapacitorHttp.get({
        url: bust,
        headers,
        connectTimeout: 8000,
        readTimeout: 8000
      });
      if (res.status < 200 || res.status >= 300) throw new Error('HTTP ' + res.status);
      return typeof res.data === 'string' ? JSON.parse(res.data) : res.data;
    }
    const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), 8000) : null;
    const res = await fetch(bust, { headers, cache: 'no-store', signal: ctrl ? ctrl.signal : undefined });
    if (timer) clearTimeout(timer);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return res.json();
  }

  function locByKey(key) {
    return state.locations.find((l) => l.key === key) || state.locations.find((l) => l.id === 'moraga') || {
      key: 'Moraga', id: 'moraga', heading: 'Moraga', neighborhood: 'Larch', area: 'Moraga', lat: 37.8201932, lon: -122.1193876
    };
  }

  function setOnline(online) {
    state.online = online;
    $('offline-banner').classList.toggle('show', !online);
  }

  function showTab(name) {
    ['now', 'alerts', 'places', 'more'].forEach((tab) => {
      $('view-' + tab).classList.toggle('hidden', tab !== name);
    });
    document.querySelectorAll('.tabs button').forEach((btn) => {
      if (btn.dataset.tab === name) btn.setAttribute('aria-current', 'page');
      else btn.removeAttribute('aria-current');
    });
  }

  function renderSnapshot(snap) {
    const loc = locByKey(state.town);
    $('place-name').textContent = (snap && snap.name) || loc.heading || loc.key;
    $('place-sub').textContent = loc.region || loc.area || '';
    if (!snap) {
      $('now-temp').textContent = '—';
      $('now-cond').textContent = state.online ? 'Loading…' : 'No saved conditions yet';
      return;
    }
    const c = snap.current || {};
    $('now-temp').textContent = Number.isFinite(c.temp) ? Math.round(c.temp) + '°' : '—';
    $('now-cond').textContent = c.condition || '—';
    $('now-hl').textContent = 'H: ' + (c.high ?? '—') + '   L: ' + (c.low ?? '—');
    $('now-humidity').textContent = c.humidity != null ? c.humidity + '%' : '—';
    $('now-dew').textContent = c.dew_point != null ? Math.round(c.dew_point) + '°' : '—';
    $('now-wind').textContent = c.wind || '—';
    $('now-rain').textContent = c.rain_today || '—';
    const age = snap.generated_utc ? new Date(snap.generated_utc) : null;
    $('now-status').textContent = (c.status || '') + (age ? ' · Saved ' + age.toLocaleString() : '');

    const hours = snap.hours || [];
    $('now-hours').innerHTML = hours.slice(0, 12).map((h) => {
      const t = (h.time || '').slice(11, 16);
      return '<div class="hour"><small>' + t + '</small><b>' + (h.temp ?? '—') + '°</b><small>' + (h.pop != null ? h.pop + '%' : '') + '</small></div>';
    }).join('') || '<p class="muted">Hourly forecast unavailable.</p>';

    const days = snap.days || [];
    $('now-days').innerHTML = days.map((d) => {
      return '<div class="day"><small>' + (d.dow || '') + '</small><b>' + (d.hi ?? '—') + '°</b><small>' + (d.lo ?? '—') + '°</small></div>';
    }).join('') || '<p class="muted">10-day forecast unavailable.</p>';

    const feedAlerts = snap.alerts || [];
    if (feedAlerts.length) {
      $('now-alerts-card').hidden = false;
      $('now-alerts').innerHTML = feedAlerts.map((a) => alertHTML(a.title, a.when, a.level)).join('');
    }
  }

  function alertHTML(title, when, level) {
    return '<div class="alert ' + (level || '') + '"><h3>' + escapeHTML(title) + '</h3><p>' + escapeHTML(when || '') + '</p></div>';
  }
  function escapeHTML(s) {
    return String(s || '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  }

  function renderFeedAlertsOnTab() {
    const feedAlerts = (state.snapshot && state.snapshot.alerts) || [];
    $('alerts-list').innerHTML = feedAlerts.length
      ? feedAlerts.map((a) => alertHTML(a.title, a.when, a.level)).join('')
      : '<p class="muted">No active NWS alerts for this town.</p>';
  }

  function renderAlerts(features) {
    const list = features || [];
    state.alerts = list;
    const html = list.length
      ? list.map((f) => {
          const p = f.properties || {};
          const when = [p.onset || p.effective, p.ends || p.expires].filter(Boolean).map((t) => new Date(t).toLocaleString()).join(' – ');
          const level = /warning/i.test(p.event || '') ? 'warning' : 'watch';
          return alertHTML(p.event || p.headline || 'Alert', p.headline || when, level);
        }).join('')
      : '<p class="muted">No active NWS alerts for this town.</p>';
    $('alerts-list').innerHTML = html;
    if (list.length) {
      $('now-alerts-card').hidden = false;
      $('now-alerts').innerHTML = html;
    } else if (!(state.snapshot && state.snapshot.alerts && state.snapshot.alerts.length)) {
      $('now-alerts-card').hidden = true;
    }
  }

  function renderPlaces(filter) {
    const q = (filter || '').trim().toLowerCase();
    const rows = state.locations.filter((l) => {
      const hay = [l.key, l.heading, l.neighborhood, l.area, l.region].join(' ').toLowerCase();
      return !q || hay.includes(q);
    });
    $('place-list').innerHTML = rows.map((l) => {
      const current = l.key === state.town ? ' ★' : '';
      return '<button class="row" type="button" data-key="' + escapeHTML(l.key) + '"><span><b>' + escapeHTML(l.heading || l.key) + current + '</b><small>' + escapeHTML(l.region || '') + '</small></span><span>›</span></button>';
    }).join('') || '<p class="muted">No matching town.</p>';
  }

  async function loadLocations() {
    const cached = storeJSON(STORE.cache + 'locations', null);
    if (cached && cached.locations) state.locations = cached.locations;
    try {
      const data = await fetchJSON(LOCS_URL);
      if (data && data.locations) {
        state.locations = data.locations;
        storeSet(STORE.cache + 'locations', JSON.stringify({ locations: data.locations }));
      }
    } catch (e) {
      if (!state.locations.length) {
        state.locations = [{ key: 'Moraga', id: 'moraga', heading: 'Moraga', neighborhood: 'Larch', area: 'Moraga', region: 'Lamorinda & Diablo Valley', lat: 37.8201932, lon: -122.1193876 }];
      }
    }
    renderPlaces($('place-search').value);
  }

  async function loadSnapshot() {
    const loc = locByKey(state.town);
    const cached = storeJSON(STORE.cache + loc.id, null);
    if (cached) {
      state.snapshot = cached;
      renderSnapshot(cached);
    }
    try {
      const snap = await fetchJSON(FEED + loc.id + '.json');
      state.snapshot = snap;
      storeSet(STORE.cache + loc.id, JSON.stringify(snap));
      renderSnapshot(snap);
      setOnline(true);
    } catch (e) {
      setOnline(false);
      renderSnapshot(state.snapshot);
    }
  }

  async function loadAlerts() {
    const loc = locByKey(state.town);
    try {
      const data = await fetchJSON(NWS + loc.lat + ',' + loc.lon);
      const features = data.features || [];
      storeSet(STORE.cache + 'alerts.' + loc.key, JSON.stringify(features));
      renderAlerts(features);
      await maybeNotify(features);
      setOnline(true);
    } catch (e) {
      const cached = storeJSON(STORE.cache + 'alerts.' + loc.key, []);
      if (cached.length) {
        renderAlerts(cached);
      } else {
        renderFeedAlertsOnTab();
      }
      if (!state.snapshot) setOnline(false);
    }
  }

  function alertId(feature) {
    return (feature.properties && (feature.properties.id || feature.id)) || feature.id;
  }

  async function maybeNotify(features) {
    const on = (await prefGet(STORE.notify, '0')) === '1';
    if (!on) return;
    if (!plugins.LocalNotifications && !('Notification' in window && Notification.permission === 'granted')) return;
    const seen = new Set(storeJSON(STORE.seen, []));
    const fresh = features.filter((f) => {
      const id = alertId(f);
      return id && !seen.has(id);
    });
    if (!fresh.length) return;
    const notes = fresh.slice(0, 5).map((f, i) => {
      const p = f.properties || {};
      const id = Math.abs(hashCode(alertId(f))) % 100000 + i;
      return {
        id,
        title: p.event || 'NWS alert',
        body: (p.headline || p.event || 'New weather alert') + ' · ' + (locByKey(state.town).heading || state.town),
        extra: { alertId: alertId(f) }
      };
    });
    if (plugins.LocalNotifications) {
      await plugins.LocalNotifications.schedule({ notifications: notes });
    } else {
      notes.forEach((n) => { try { new Notification(n.title, { body: n.body }); } catch (e) {} });
    }
    fresh.forEach((f) => seen.add(alertId(f)));
    storeSet(STORE.seen, JSON.stringify([...seen].slice(-80)));
  }

  function hashCode(s) {
    let h = 0;
    for (let i = 0; i < String(s).length; i++) h = ((h << 5) - h) + String(s).charCodeAt(i) | 0;
    return h;
  }

  async function setNotify(on) {
    if (on && plugins.LocalNotifications) {
      const perm = await plugins.LocalNotifications.requestPermissions();
      if (perm.display !== 'granted') {
        $('notify-toggle').checked = false;
        $('notify-status').textContent = 'Notifications are off. You can allow them in system Settings.';
        await prefSet(STORE.notify, '0');
        return;
      }
    } else if (on && 'Notification' in window) {
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') {
        $('notify-toggle').checked = false;
        $('notify-status').textContent = 'Notifications are off. You can allow them in system Settings.';
        await prefSet(STORE.notify, '0');
        return;
      }
    }
    await prefSet(STORE.notify, on ? '1' : '0');
    $('notify-status').textContent = on
      ? 'This phone will notify you when a new NWS alert appears for ' + (locByKey(state.town).heading || state.town) + '. Open the app regularly until remote push is connected.'
      : 'Alert notifications are off.';
    if (on) await loadAlerts();
  }

  function siteURL(page) {
    const loc = locByKey(state.town);
    if (page === 'map') return SITE + 'map.html?loc=' + encodeURIComponent(loc.key);
    if (page === 'lab') return SITE + 'index.html?city=' + encodeURIComponent(loc.key) + '#lab';
    if (page === 'marine') return SITE + 'marine.html';
    if (page === 'station') return SITE + 'station.html';
    return SITE + 'index.html?city=' + encodeURIComponent(loc.key) + '#local';
  }

  async function openForecast(page) {
    if (!state.online) {
      setOnline(false);
      showTab('now');
      return;
    }
    const url = siteURL(page || 'local');
    window.location.href = url;
  }

  async function openExternal(url) {
    if (plugins.Browser) await plugins.Browser.open({ url });
    else window.open(url, '_blank', 'noopener');
  }

  function nearestTown(lat, lon) {
    let best = null, bestD = Infinity;
    state.locations.forEach((l) => {
      const d = haversine(lat, lon, l.lat, l.lon);
      if (d < bestD) { bestD = d; best = l; }
    });
    return best;
  }
  function haversine(lat1, lon1, lat2, lon2) {
    const R = 3958.8;
    const toR = (d) => d * Math.PI / 180;
    const dLat = toR(lat2 - lat1), dLon = toR(lon2 - lon1);
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(toR(lat1)) * Math.cos(toR(lat2)) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(a));
  }

  async function useLocation() {
    $('locate-status').textContent = 'Finding your location…';
    try {
      let lat, lon;
      if (plugins.Geolocation) {
        const perm = await plugins.Geolocation.requestPermissions();
        if (perm.location !== 'granted' && perm.coarseLocation !== 'granted') {
          $('locate-status').textContent = 'Location is off. Pick a town from the list, or allow location in Settings.';
          return;
        }
        const pos = await plugins.Geolocation.getCurrentPosition({ enableHighAccuracy: false, timeout: 12000 });
        lat = pos.coords.latitude;
        lon = pos.coords.longitude;
      } else if (navigator.geolocation) {
        const pos = await new Promise((resolve, reject) => navigator.geolocation.getCurrentPosition(resolve, reject, { timeout: 12000 }));
        lat = pos.coords.latitude;
        lon = pos.coords.longitude;
      } else {
        $('locate-status').textContent = 'This device cannot share location.';
        return;
      }
      const town = nearestTown(lat, lon);
      if (!town) return;
      await chooseTown(town.key);
      $('locate-status').textContent = 'Using ' + (town.heading || town.key) + ', the nearest Diablo Labs town.';
    } catch (e) {
      $('locate-status').textContent = 'Could not read location. Pick a town from the list.';
    }
  }

  function syncWidgetTown(townId) {
    try {
      if (window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.diabloNative) {
        window.webkit.messageHandlers.diabloNative.postMessage({ action: 'syncTown', townId: townId || 'moraga' });
      }
    } catch (e) {}
  }

  async function chooseTown(key) {
    state.town = key;
    await prefSet(STORE.town, key);
    const townId = locByKey(key).id || 'moraga';
    await prefSet('dwl.townId', townId);
    syncWidgetTown(townId);
    renderPlaces($('place-search').value);
    await refresh();
    showTab('now');
  }

  async function refresh() {
    await loadSnapshot();
    await loadAlerts();
  }

  async function nativeChrome() {
    if (plugins.StatusBar) {
      try {
        await plugins.StatusBar.setStyle({ style: 'DARK' });
        await plugins.StatusBar.setBackgroundColor({ color: '#031a30' });
        await plugins.StatusBar.setOverlaysWebView({ overlay: true });
      } catch (e) {}
    }
    if (plugins.SplashScreen) {
      try { await plugins.SplashScreen.hide(); } catch (e) {}
    }
    if (plugins.Network) {
      const status = await plugins.Network.getStatus();
      setOnline(!!status.connected);
      plugins.Network.addListener('networkStatusChange', (s) => {
        setOnline(!!s.connected);
        if (s.connected) refresh();
      });
    } else {
      setOnline(navigator.onLine);
      window.addEventListener('online', () => { setOnline(true); refresh(); });
      window.addEventListener('offline', () => setOnline(false));
    }
    if (plugins.App) {
      plugins.App.addListener('appStateChange', ({ isActive }) => { if (isActive) refresh(); });
      plugins.App.addListener('backButton', ({ canGoBack }) => {
        if (canGoBack) window.history.back();
        else plugins.App.exitApp();
      });
    }
  }

  async function boot() {
    await nativeChrome();
    state.town = await prefGet(STORE.town, 'Moraga');
    const onboarded = await prefGet(STORE.onboarded, '0');
    $('notify-toggle').checked = (await prefGet(STORE.notify, '0')) === '1';

    document.querySelectorAll('.tabs button').forEach((btn) => btn.addEventListener('click', () => showTab(btn.dataset.tab)));
    $('refresh').addEventListener('click', refresh);
    $('open-places').addEventListener('click', () => showTab('places'));
    $('open-forecast').addEventListener('click', () => openForecast('local'));
    document.querySelectorAll('[data-open]').forEach((btn) => btn.addEventListener('click', () => openForecast(btn.dataset.open)));
    $('place-search').addEventListener('input', (e) => renderPlaces(e.target.value));
    $('place-list').addEventListener('click', (e) => {
      const row = e.target.closest('[data-key]');
      if (row) chooseTown(row.dataset.key);
    });
    $('locate-btn').addEventListener('click', useLocation);
    $('notify-toggle').addEventListener('change', (e) => setNotify(e.target.checked));
    $('open-site').addEventListener('click', () => openExternal(SITE));
    $('welcome-continue').addEventListener('click', async () => {
      await prefSet(STORE.onboarded, '1');
      $('welcome').classList.add('hidden');
      $('shell').classList.remove('hidden');
      await loadLocations();
      await refresh();
    });
    $('welcome-locate').addEventListener('click', async () => {
      await loadLocations();
      await useLocation();
      await prefSet(STORE.onboarded, '1');
      $('welcome').classList.add('hidden');
      $('shell').classList.remove('hidden');
      await refresh();
    });

    if (onboarded !== '1') {
      $('welcome').classList.remove('hidden');
      await loadLocations();
      return;
    }
    $('shell').classList.remove('hidden');
    await loadLocations();
    const townId = locByKey(state.town).id || 'moraga';
    await prefSet('dwl.townId', townId);
    syncWidgetTown(townId);
    await refresh();
  }

  boot();
})();
