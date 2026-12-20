// Variables used by Scriptable.
// These must be at the very top of the file. Do not edit.
// icon-color: deep-blue; icon-glyph: cloud-sun;

// Diablo Weather Lab — Scriptable widget
// -----------------------------------------------------------------------------
// Home Screen: small, medium and large. Lock Screen: inline, circular, rectangular.
//
// Choose the location per widget: long-press the widget → Edit Widget → Parameter.
//   moraga                 a location (name or id, e.g. "Happy Valley", "walnut creek", "sf marina")
//   moraga, system         same, but follow Light / Dark Mode instead of always dark
// Leave Parameter empty for Moraga.
//
// Data: the Diablo Weather Lab widget feed, refreshed twice an hour from the site's Local page,
// so the widget always shows the same numbers as the site. Tapping opens that location's page.
// The last good data and the icons are saved on the phone, so the widget still shows something
// (with its real age) when there's no connection.
// -----------------------------------------------------------------------------

const SITE = 'https://russomatt-wx.github.io/moraga-weather-graphics/';
const FEED = 'https://raw.githubusercontent.com/russomatt-wx/moraga-weather-graphics/widget-data/';
const STALE_MIN = 90;          // "Updated" turns amber after this many minutes
const REFRESH_MIN = 15;        // ask iOS to refresh after this long (iOS decides the actual time)

// ---------- settings from the widget parameter ----------
const param = (args.widgetParameter || '').trim();
const parts = param.split(',').map(s => s.trim()).filter(Boolean);
const wantSystem = parts.slice(1).some(p => /^(system|auto|light)$/i.test(p));
const query = parts[0] || 'moraga';

// ---------- colors ----------
const C = (hex, a) => new Color(hex, a === undefined ? 1 : a);
const dyn = (light, dark) => wantSystem ? Color.dynamic(light, dark) : dark;
const T = {
  bgTop: dyn(C('#EEF5FC'), C('#0E2340')),
  bgMid: dyn(C('#E4EEF8'), C('#081629')),
  bgBot: dyn(C('#DCE9F6'), C('#050E1C')),
  primary: dyn(C('#0B1B30'), C('#FFFFFF')),
  secondary: dyn(C('#3B536E'), C('#B7C8DC')),
  tertiary: dyn(C('#667D96'), C('#7F95AE')),
  divider: dyn(C('#000000', 0.10), C('#FFFFFF', 0.12)),
  rain: dyn(C('#1F78C8'), C('#5EB8FF')),
  stale: dyn(C('#A0610B'), C('#F5B94A')),
};

// The site's shared temperature palette (DWL.tempColorMap), -40…150 °F.
const STOPS = [[-40, '#FCF1F8'], [-20, '#F5D7E9'], [-10, '#D9B9E5'], [0, '#A99BE8'], [10, '#806FD1'], [20, '#6484DF'],
  [30, '#477FE0'], [40, '#28B8DB'], [50, '#24C96B'], [55, '#39D65D'], [60, '#F0DC32'], [70, '#F5A52E'], [80, '#ED6332'],
  [90, '#DF303D'], [100, '#C92D49'], [110, '#BD258D'], [120, '#A922B8'], [130, '#8E1CA5'], [150, '#5A1270']]
  .map(([t, h]) => [t, [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16))]);
function tempRGB(t) {
  if (t <= STOPS[0][0]) return STOPS[0][1];
  for (let k = 1; k < STOPS.length; k++) {
    if (t <= STOPS[k][0]) {
      const a = STOPS[k - 1], b = STOPS[k], w = (t - a[0]) / (b[0] - a[0]);
      return a[1].map((v, i) => v + (b[1][i] - v) * w);
    }
  }
  return STOPS[STOPS.length - 1][1];
}
function hexOf(rgb, shade) {
  return '#' + rgb.map(v => Math.max(0, Math.min(255, Math.round(v * shade))).toString(16).padStart(2, '0')).join('');
}
// On the light background the palette is darkened so yellows stay readable.
function tempColor(t) {
  if (typeof t !== 'number' || !isFinite(t)) return T.secondary;
  const rgb = tempRGB(t);
  return dyn(C(hexOf(rgb, 0.68)), C(hexOf(rgb, 1)));
}

// ---------- storage ----------
const fm = FileManager.local();
const dir = fm.joinPath(fm.documentsDirectory(), 'diablo-weather');
if (!fm.fileExists(dir)) fm.createDirectory(dir, true);
const pathOf = name => fm.joinPath(dir, name);

async function getJSON(name, maxAgeMin) {
  const file = pathOf(name);
  const cached = () => { try { return fm.fileExists(file) ? JSON.parse(fm.readString(file)) : null; } catch (e) { return null; } };
  if (maxAgeMin && fm.fileExists(file) && (Date.now() - fm.modificationDate(file).getTime()) < maxAgeMin * 60000) {
    const c = cached(); if (c) return { data: c, offline: false };
  }
  try {
    const req = new Request(FEED + name + '?t=' + Math.floor(Date.now() / 60000));
    req.timeoutInterval = 15;
    const data = await req.loadJSON();
    if (!data || typeof data !== 'object' || req.response.statusCode !== 200) throw new Error('bad response');
    // raw.githubusercontent.com can briefly serve an older copy: keep the newer one.
    const old = cached();
    if (old && old.generated_utc && data.generated_utc && old.generated_utc > data.generated_utc) return { data: old, offline: false };
    fm.writeString(file, JSON.stringify(data));
    return { data, offline: false };
  } catch (e) {
    return { data: cached(), offline: true };
  }
}

// The site's own illustrated icons, saved after the first download.
const NIGHT = new Set(['sun', 'mostlySun', 'partly', 'clearing', 'cloudy', 'showersSun', 'slightRain', 'chance', 'showers', 'storm', 'snow']);
const KNOWN = new Set(['sun', 'mostlySun', 'partly', 'overcast', 'fog', 'storm', 'showersSun', 'showers', 'rain', 'heavyRain',
  'drizzle', 'cloudy', 'slightRain', 'chance', 'clearing', 'snow']);
const images = {};
async function loadImage(rel) {
  if (images[rel]) return images[rel];
  const file = pathOf(rel.replace(/\//g, '_'));
  if (fm.fileExists(file)) { const im = fm.readImage(file); if (im) return (images[rel] = im); }
  try {
    const req = new Request(SITE + rel + '?v=9');
    req.timeoutInterval = 15;
    const im = await req.loadImage();
    fm.writeImage(file, im);
    return (images[rel] = im);
  } catch (e) { return null; }
}
function iconPath(icon, night) {
  const name = KNOWN.has(icon) ? icon : 'partly';
  return 'weather-icons/v5/' + (night && NIGHT.has(name) ? 'night/' : '') + name + '.png';
}

// ---------- formatting ----------
const deg = v => (typeof v === 'number' && isFinite(v)) ? Math.round(v) + '°' : '—°';
function hourLabel(local) {               // "2026-12-20T15:00" → "3 PM"
  const h = parseInt(String(local).slice(11, 13), 10);
  if (!isFinite(h)) return '';
  return (h % 12 === 0 ? 12 : h % 12) + (h < 12 ? ' AM' : ' PM');
}
function pacificParts(date) {
  try {
    const f = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit',
      day: '2-digit', hour: '2-digit', hourCycle: 'h23' });
    const p = {}; f.formatToParts(date).forEach(x => { p[x.type] = x.value; });
    return { day: p.year + '-' + p.month + '-' + p.day, hour: p.year + '-' + p.month + '-' + p.day + 'T' + p.hour };
  } catch (e) {
    const df = new DateFormatter(); df.dateFormat = "yyyy-MM-dd'T'HH";
    const s = df.string(date); return { day: s.slice(0, 10), hour: s };
  }
}
function clock(date) {
  try { return date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/Los_Angeles' }); }
  catch (e) { const df = new DateFormatter(); df.dateFormat = 'h:mm a'; return df.string(date); }
}
function weekday(date) {
  try { return date.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'America/Los_Angeles' }); }
  catch (e) { const df = new DateFormatter(); df.dateFormat = 'EEE'; return df.string(date); }
}
function updatedText(feed, now) {
  const g = feed && feed.generated_utc ? new Date(feed.generated_utc) : null;
  if (!g || isNaN(g)) return { text: 'Not updated yet', stale: true };
  const sameDay = pacificParts(g).day === pacificParts(now).day;
  return { text: 'Updated ' + (sameDay ? '' : weekday(g) + ' ') + clock(g), stale: (now - g) / 60000 > STALE_MIN };
}
function windText(c) {
  if (!c.wind) return null;
  if (/^calm$/i.test(c.wind)) return 'Calm';
  return c.wind + ' mph' + (typeof c.gust === 'number' && isFinite(c.gust) ? ' (G ' + Math.round(c.gust) + ')' : '');
}
function pressureText(c) {
  if (typeof c.pressure !== 'number' || !isFinite(c.pressure)) return null;
  const arrow = { rising: ' ↑', falling: ' ↓', steady: ' →' }[c.pressure_trend] || '';
  return c.pressure.toFixed(2) + '″' + arrow;
}
const shortName = loc => String(loc.name || loc.key || '').split(', ')[0];

// ---------- location lookup ----------
const squash = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
function findLocation(index, q) {
  const list = (index && index.locations) || [];
  const k = squash(q);
  return list.find(l => l.id === k || squash(l.key) === k)
    || list.find(l => squash(l.name) === k)
    || list.find(l => squash(l.name).startsWith(k) || squash(l.place).startsWith(k))
    || list.find(l => squash(l.name + l.place + l.region).includes(k))
    || null;
}

// ---------- layout helpers ----------
function text(stack, s, size, weight, color, opts) {
  const t = stack.addText(String(s));
  const f = { regular: Font.systemFont, medium: Font.mediumSystemFont, semibold: Font.semiboldSystemFont,
    bold: Font.boldSystemFont, heavy: Font.heavySystemFont }[weight || 'regular'];
  t.font = f(size);
  t.textColor = color || T.primary;
  t.lineLimit = (opts && opts.lines) || 1;
  t.minimumScaleFactor = (opts && opts.scale) || 0.7;
  return t;
}
function image(stack, im, w, h) {
  if (!im) { stack.addSpacer(w); return null; }
  const i = stack.addImage(im);
  i.imageSize = new Size(w, h);
  i.applyFittingContentMode();
  return i;
}
function hstack(parent, spacing) { const s = parent.addStack(); s.layoutHorizontally(); s.centerAlignContent(); if (spacing) s.spacing = spacing; return s; }
function vstack(parent, spacing) { const s = parent.addStack(); s.layoutVertically(); if (spacing) s.spacing = spacing; return s; }
function hline(parent) { const s = parent.addStack(); s.size = new Size(0, 1); s.backgroundColor = T.divider; s.addSpacer(); return s; }
function vline(parent, h) { const s = parent.addStack(); s.size = new Size(1, h); s.backgroundColor = T.divider; return s; }

function highLow(parent, c, day, size) {
  const row = hstack(parent, 0);
  row.bottomAlignContent();
  const hi = typeof c.high === 'number' ? c.high : day && day.hi;
  const lo = typeof c.low === 'number' ? c.low : day && day.lo;
  text(row, 'H ', size - 2, 'medium', T.tertiary);
  text(row, deg(hi), size, 'bold', tempColor(hi));
  row.addSpacer(8);
  text(row, 'L ', size - 2, 'medium', T.tertiary);
  text(row, deg(lo), size, 'semibold', tempColor(lo));
  return row;
}
function metric(parent, label, value, size, width) {
  if (!value) return;
  const r = hstack(parent, 4);
  r.size = new Size(width, 0);
  text(r, label, size, 'regular', T.secondary);
  r.addSpacer();
  text(r, value, size, 'semibold', T.primary);
}
function upcomingHours(feed, now) {
  const nowKey = pacificParts(now).hour;
  // Keep the card covering the current hour (cards are 2 hours apart).
  const prev = pacificParts(new Date(now.getTime() - 3600000)).hour;
  const list = (feed.hours || []).filter(h => String(h.time).slice(0, 13) >= prev);
  return list.length ? list : (feed.hours || []);
}
function upcomingDays(feed, now) {
  const today = pacificParts(now).day;
  const list = (feed.days || []).filter(d => !d.date || d.date >= today);
  return list.length ? list : (feed.days || []);
}

// ---------- widget sizes ----------
async function header(w, loc, upd, family) {
  const row = hstack(w, 5);
  image(row, await loadImage('weather-icons/diablo-mark.png'), family === 'large' ? 28 : 23, family === 'large' ? 12 : 10);
  if (family === 'large') text(row, 'DIABLO WEATHER LAB', 12, 'heavy', T.primary);
  else text(row, family === 'small' ? shortName(loc) : loc.name, 13, 'semibold', T.primary);
  if (family !== 'small') {
    row.addSpacer();
    text(row, upd.text, family === 'large' ? 11 : 10, 'medium', upd.stale ? T.stale : T.tertiary);
  }
}

async function small(w, loc, feed, upd) {
  const c = feed.current;
  await header(w, loc, upd, 'small');
  w.addSpacer();
  const row = hstack(w, 0);
  text(row, deg(c.temp), 40, 'semibold', T.primary, { scale: 0.6 });
  row.addSpacer(2);
  image(row, await loadImage(iconPath(c.icon, c.night)), 46, 32);
  row.addSpacer();
  text(w, c.condition || '', 14, 'semibold', T.primary);
  w.addSpacer(2);
  highLow(w, c, (feed.days || [])[0], 14);
  w.addSpacer();
  text(w, upd.text, 10, 'medium', upd.stale ? T.stale : T.tertiary);
}

async function medium(w, loc, feed, upd, now) {
  const c = feed.current;
  await header(w, loc, upd, 'medium');
  w.addSpacer(4);
  const main = hstack(w, 0);
  const left = vstack(main, 0);
  const tr = hstack(left, 4);
  text(tr, deg(c.temp), 38, 'semibold', T.primary, { scale: 0.6 });
  image(tr, await loadImage(iconPath(c.icon, c.night)), 50, 35);
  text(left, c.condition || '', 13, 'semibold', T.primary);
  main.addSpacer();
  vline(main, 50);
  main.addSpacer(10);
  const right = vstack(main, 3);
  right.size = new Size(124, 0);
  highLow(right, c, (feed.days || [])[0], 13);
  metric(right, 'Wind', windText(c), 11, 124);
  metric(right, 'Pressure', pressureText(c), 11, 124);
  w.addSpacer(5);
  hline(w);
  w.addSpacer(5);
  const strip = hstack(w, 0);
  const hours = upcomingHours(feed, now).slice(0, 5);
  for (const h of hours) {
    const cell = vstack(strip, 1);
    cell.size = new Size(60, 0);
    cell.centerAlignContent();
    const t = hstack(cell, 0); t.addSpacer(); text(t, hourLabel(h.time), 10, 'medium', T.secondary); t.addSpacer();
    const r = hstack(cell, 2);
    image(r, await loadImage(iconPath(h.icon, h.night)), 20, 15);
    text(r, deg(h.temp), 13, 'bold', tempColor(h.temp));
  }
}

async function large(w, loc, feed, upd, now) {
  const c = feed.current;
  await header(w, loc, upd, 'large');
  w.addSpacer(4);
  text(w, loc.name, 13, 'medium', T.secondary);
  const main = hstack(w, 0);
  const left = vstack(main, 0);
  const tr = hstack(left, 6);
  text(tr, deg(c.temp), 48, 'semibold', T.primary, { scale: 0.6 });
  image(tr, await loadImage(iconPath(c.icon, c.night)), 68, 47);
  text(left, c.condition || '', 15, 'semibold', T.primary);
  main.addSpacer();
  vline(main, 78);
  main.addSpacer(10);
  const right = vstack(main, 4);
  right.size = new Size(136, 0);
  highLow(right, c, (feed.days || [])[0], 16);
  metric(right, 'Wind', windText(c), 13, 136);
  metric(right, 'Humidity', typeof c.humidity === 'number' ? Math.round(c.humidity) + '%' : null, 13, 136);
  metric(right, 'Pressure', pressureText(c), 13, 136);

  const alerts = feed.alerts || [];
  if (alerts.length) {
    w.addSpacer(6);
    const a = hstack(w, 6);
    const bar = a.addStack(); bar.size = new Size(3, 14); bar.backgroundColor = T.stale; bar.cornerRadius = 1.5;
    text(a, alerts[0].title + (alerts.length > 1 ? '  +' + (alerts.length - 1) + ' more' : ''), 12, 'semibold', T.stale);
    if (alerts[0].when) text(a, alerts[0].when, 11, 'regular', T.secondary);
  }

  w.addSpacer(7);
  hline(w);
  w.addSpacer(7);
  const row = hstack(w, 0);
  const strip = hstack(row, 0);
  for (const h of upcomingHours(feed, now).slice(0, 5)) {
    const cell = vstack(strip, 2);
    cell.size = new Size(46, 0);
    cell.centerAlignContent();
    const center = (s, f) => { const r = hstack(cell, 0); r.addSpacer(); f(r); r.addSpacer(); };
    center(null, r => text(r, hourLabel(h.time), 11, 'medium', T.secondary));
    center(null, r => image(r, images[iconPath(h.icon, h.night)], 30, 21));
    center(null, r => text(r, deg(h.temp), 14, 'bold', tempColor(h.temp)));
    // Same rule as the site's 36-hour strip: a rain chance is shown from 20%.
    center(null, r => text(r, typeof h.pop === 'number' ? Math.round(h.pop) + '%' : ' ', 10, 'semibold', T.rain));
  }
  row.addSpacer();
  vline(row, 52);
  row.addSpacer(8);
  const rain = vstack(row, 1);
  rain.size = new Size(64, 0);
  text(rain, 'Rain today', 11, 'medium', T.secondary);
  text(rain, c.rain_today || '—', 17, 'bold', T.primary);

  w.addSpacer(7);
  hline(w);
  w.addSpacer(6);
  const days = upcomingDays(feed, now).slice(0, alerts.length ? 3 : 4);
  for (const d of days) {
    const r = hstack(w, 6);
    const name = r.addStack(); name.size = new Size(46, 0);
    text(name, d.today ? 'Today' : d.dow, 14, 'semibold', T.primary); name.addSpacer();
    image(r, images[iconPath(d.icon, false)], 30, 21);
    const pop = r.addStack(); pop.size = new Size(36, 0);
    text(pop, typeof d.pop === 'number' ? Math.round(d.pop) + '%' : '', 12, 'semibold', T.rain); pop.addSpacer();
    text(r, d.condition || '', 12, 'regular', T.secondary, { scale: 0.8 });
    r.addSpacer();
    const lo = r.addStack(); lo.size = new Size(34, 0); lo.addSpacer(); text(lo, deg(d.lo), 14, 'semibold', tempColor(d.lo));
    const hi = r.addStack(); hi.size = new Size(36, 0); hi.addSpacer(); text(hi, deg(d.hi), 15, 'bold', tempColor(d.hi));
    w.addSpacer(3);
  }
}

// Lock Screen (iOS colors these itself)
function lockScreen(w, family, loc, feed, upd) {
  const c = feed.current, day = (feed.days || [])[0] || {};
  const hi = typeof c.high === 'number' ? c.high : day.hi, lo = typeof c.low === 'number' ? c.low : day.lo;
  if (family === 'accessoryInline') {
    w.addText(deg(c.temp) + ' ' + (c.condition || '') + ' · H ' + deg(hi) + ' L ' + deg(lo));
  } else if (family === 'accessoryCircular') {
    const s = w.addText(deg(c.temp)); s.font = Font.semiboldSystemFont(20); s.centerAlignText();
    const r = w.addText(deg(hi) + ' ' + deg(lo)); r.font = Font.mediumSystemFont(10); r.centerAlignText();
  } else {
    const n = w.addText(shortName(loc)); n.font = Font.semiboldSystemFont(13); n.lineLimit = 1;
    const t = w.addText(deg(c.temp) + '  ' + (c.condition || '')); t.font = Font.semiboldSystemFont(15); t.lineLimit = 1; t.minimumScaleFactor = 0.7;
    const h = w.addText('H ' + deg(hi) + '  L ' + deg(lo) + (upd.stale ? '  · ' + upd.text : '')); h.font = Font.systemFont(12); h.lineLimit = 1; h.minimumScaleFactor = 0.7;
  }
}

// ---------- main ----------
async function build(family) {
  const now = new Date();
  const w = new ListWidget();
  const lock = /^accessory/.test(family);
  if (!lock) {
    const g = new LinearGradient();
    g.colors = [T.bgTop, T.bgMid, T.bgBot];
    g.locations = [0, 0.55, 1];
    w.backgroundGradient = g;
    w.setPadding(14, 15, 14, 15);
  }
  w.refreshAfterDate = new Date(now.getTime() + REFRESH_MIN * 60000);

  const index = (await getJSON('index.json', 24 * 60)).data;
  const loc = findLocation(index, query) || { id: squash(query), key: query, name: query };
  const { data: feed } = await getJSON(loc.id + '.json');
  w.url = (feed && feed.link) || SITE + '?city=' + encodeURIComponent(loc.key);

  if (!feed || !feed.current) {
    text(w, 'Diablo Weather', 13, 'semibold', T.primary);
    w.addSpacer();
    text(w, index && !findLocation(index, query) ? 'Unknown location “' + query + '”' : 'Forecast unavailable', 14, 'semibold', T.primary, { lines: 2 });
    text(w, index && !findLocation(index, query) ? 'Set the widget parameter to a location name, e.g. moraga.' : 'Will retry shortly. Tap to open the site.', 11, 'regular', T.secondary, { lines: 3 });
    w.addSpacer();
    return w;
  }
  const upd = updatedText(feed, now);
  if (lock) { lockScreen(w, family, loc, feed, upd); return w; }

  // Download every icon this view needs up front (in parallel), so drawing never waits.
  const needed = new Set([iconPath(feed.current.icon, feed.current.night)]);
  upcomingHours(feed, now).slice(0, 5).forEach(h => needed.add(iconPath(h.icon, h.night)));
  upcomingDays(feed, now).slice(0, 4).forEach(d => needed.add(iconPath(d.icon, false)));
  await Promise.all([...needed, 'weather-icons/diablo-mark.png'].map(loadImage));

  if (family === 'small') await small(w, loc, feed, upd);
  else if (family === 'large' || family === 'extraLarge') await large(w, loc, feed, upd, now);
  else await medium(w, loc, feed, upd, now);
  return w;
}

const family = config.widgetFamily || 'large';
const widget = await build(family);
if (config.runsInWidget) {
  Script.setWidget(widget);
} else {
  // Run inside the app to preview: shows the large size (change to presentSmall / presentMedium).
  if (family === 'small') await widget.presentSmall();
  else if (family === 'medium') await widget.presentMedium();
  else await widget.presentLarge();
}
Script.complete();
