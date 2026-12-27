// Widget feed: one small JSON file per location with exactly what the Local page shows
// (current conditions, the next hours, the 10-day rows). The page is loaded headlessly from the
// published site and read from the rendered DOM, so the iOS widget never disagrees with the site
// and no forecast logic is duplicated. Output: widget-data/<id>.json and widget-data/index.json.
// Usage: node scripts/widget_snapshot.js [outDir] [id ...]
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const SITE = process.env.DWL_SITE || 'https://russomatt-wx.github.io/moraga-weather-graphics/';
const OUT = process.argv[2] || 'widget-data';
const only = new Set(process.argv.slice(3));
const PARALLEL = 4;
const locations = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'locations.json'), 'utf8')).locations
  .filter(l => !only.size || only.has(l.id));

function readPage() {
  const q = s => document.querySelector(s);
  const num = s => { const m = String(s || '').match(/-?\d+(\.\d+)?/); return m ? Number(m[0]) : null; };
  const iconOf = img => {
    const src = img?.getAttribute('src') || '';
    const m = src.match(/weather-icons\/v\d+\/(?:lg\/)?(night\/)?([A-Za-z]+)\.(?:webp|png)/);
    // Widgets already on phones only know the original names.
    const known = { showersCloud: 'rain', heavyShowers: 'heavyRain', heavyShowersSun: 'showersSun' };
    return m ? { icon: known[m[2]] || m[2], night: !!m[1] } : { icon: null, night: false };
  };
  const hours = [...document.querySelectorAll('#public-hourly .public-hour')].filter(c => !c.classList.contains('is-sun')).map(c => {
    const r = c.querySelector('.public-hour-rain')?.textContent || '';
    return { time: c.dataset.key, temp: num(c.querySelector('.public-hour-temp')?.textContent),
      ...iconOf(c.querySelector('img')), pop: /%/.test(r) ? num(r) : null };
  });
  const days = [...document.querySelectorAll('#public-days .dwl-day')].map(r => ({
    dow: r.querySelector('.dwl-day-when strong')?.textContent.trim() || '',
    label: r.querySelector('.dwl-day-when span')?.textContent.trim() || '',
    today: r.classList.contains('is-today'),
    hi: num(r.querySelector('.dwl-day-hi')?.textContent), lo: num(r.querySelector('.dwl-day-lo')?.textContent),
    ...iconOf(r.querySelector('.dwl-day-icon img')),
    condition: r.querySelector('.dwl-day-cond')?.textContent.trim() || '',
    pop: num([...r.querySelectorAll('.dwl-day-rain span')].find(s => /%/.test(s.textContent))?.textContent),
    amount: r.querySelector('.dwl-day-amount')?.textContent.trim() || null
  }));
  const status = q('#public-station-status')?.textContent.trim() || '';
  return {
    name: q('#loc-current')?.textContent.trim() || '',
    current: {
      temp: num(q('#public-current-temp')?.textContent),
      condition: q('#public-current-condition')?.textContent.trim() || '',
      ...iconOf(q('#public-hero-icon img')),
      high: num(q('#public-high-low')?.textContent.match(/H:\s*(-?\d+)/)?.[1]),
      low: num(q('#public-high-low')?.textContent.match(/L:\s*(-?\d+)/)?.[1]),
      wind: q('#public-wind')?.textContent.trim() || null,          // e.g. "NW 6" (mph) or "Calm"
      gust: num(q('#public-gust')?.textContent),
      humidity: num(q('#public-humidity')?.textContent),
      dew_point: num(q('#public-dew')?.textContent),
      pressure: num(q('#public-pressure')?.textContent),            // inHg
      pressure_trend: null,                                         // set from earlier snapshots below
      rain_today: q('#public-rain')?.textContent.trim() || null,    // observed since midnight
      station: (status.match(/Station\s+([A-Z0-9]+)/) || [])[1] || null,
      observed: (status.match(/observed\s+([0-9:]+\s*[AP]M)/i) || [])[1] || null,
      status
    },
    uv: (document.documentElement.dataset.uvMax || '').split(',').map(num),   // daily maximum UV index, today first
    alerts: [...document.querySelectorAll('#public-alerts .dwl-alert')].map(a => ({
      title: a.querySelector('.dwl-alert-title')?.textContent.trim() || '',
      when: a.querySelector('.dwl-alert-when')?.textContent.trim() || '',
      level: (a.className.match(/is-(\w+)/) || [])[1] || null
    })).filter(a => a.title),
    hours, days
  };
}

async function snapshot(page, loc) {
  await page.goto(SITE + '?city=' + encodeURIComponent(loc.key) + '&v2=0&strip=2h', { waitUntil: 'domcontentloaded', timeout: 45000 });
  // Ready when the 10-day rows, the hourly cards and a current temperature are on screen.
  await page.waitForFunction(() => document.querySelectorAll('#public-days .dwl-day').length >= 7 &&
    document.querySelectorAll('#public-hourly .public-hour').length >= 6 &&
    /\d/.test(document.querySelector('#public-current-temp')?.textContent || ''), null, { timeout: 40000 });
  await page.waitForTimeout(2500); // let the station reading and sky report settle
  const d = await page.evaluate(readPage);
  // Dates: the first hourly card is the current local hour; day i is that date + i.
  const start = d.hours[0]?.time?.slice(0, 10);
  if (start) d.days.forEach((day, i) => {
    const t = new Date(start + 'T12:00:00Z'); t.setUTCDate(t.getUTCDate() + i); day.date = t.toISOString().slice(0, 10);
  });
  if (!Number.isFinite(d.current.temp) || d.days.length < 7) throw Error('incomplete page');
  return { version: 1, id: loc.id, key: loc.key, name: d.name || loc.heading || loc.key, region: loc.region,
    generated_utc: new Date().toISOString(), link: SITE + '?city=' + encodeURIComponent(loc.key),
    current: d.current, alerts: d.alerts, hours: d.hours.slice(0, 12), later_hours: d.hours.slice(12), uv_max: d.uv, days: d.days.slice(0, 10) };
}

// Pressure tendency, as on the site (Observation Lab rule): compare with a reading 30 min to 3 h old,
// ±0.02 inHg. The site keeps that history in the browser; here it is kept in the previous snapshot.
function addPressureTrend(out, file) {
  let hist = [];
  try { hist = JSON.parse(fs.readFileSync(file, 'utf8')).pressure_history || []; } catch (e) {}
  const now = Date.parse(out.generated_utc), p = out.current.pressure;
  hist = hist.filter(x => Number.isFinite(x.p) && now - Date.parse(x.t) <= 3 * 3600e3 && now > Date.parse(x.t));
  if (Number.isFinite(p)) hist.push({ t: out.generated_utc, p });
  out.pressure_history = hist.slice(-12);
  const old = hist.find(x => now - Date.parse(x.t) >= 30 * 60e3);
  out.current.pressure_trend = null;
  if (old && Number.isFinite(p)) {
    const d = p - old.p;
    out.current.pressure_trend = d >= 0.02 ? 'rising' : d <= -0.02 ? 'falling' : 'steady';
  }
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 1400 }, timezoneId: 'America/Los_Angeles', locale: 'en-US' });
  const queue = [...locations], done = [], failed = [];
  await Promise.all(Array.from({ length: PARALLEL }, async () => {
    const page = await ctx.newPage();
    while (queue.length) {
      const loc = queue.shift();
      let out = null;
      for (let attempt = 1; attempt <= 2 && !out; attempt++) {
        try { out = await snapshot(page, loc); } catch (e) { if (attempt === 2) failed.push(loc.id + ': ' + e.message.split('\n')[0]); }
      }
      if (out) addPressureTrend(out, path.join(OUT, loc.id + '.json'));
      if (out) { fs.writeFileSync(path.join(OUT, loc.id + '.json'), JSON.stringify(out)); done.push(loc.id); }
    }
    await page.close();
  }));
  await browser.close();
  // Index for the app's location picker. A location that failed this run keeps its previous file,
  // which carries its own generated_utc, so the widget shows its true age.
  const all = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'locations.json'), 'utf8')).locations;
  fs.writeFileSync(path.join(OUT, 'index.json'), JSON.stringify({ version: 1, generated_utc: new Date().toISOString(),
    locations: all.map(l => ({ id: l.id, key: l.key, name: l.heading || l.key, place: l.place || l.area || '', region: l.region })) }));
  console.log('widget snapshots:', done.length, 'ok,', failed.length, 'failed');
  failed.forEach(f => console.log('  ' + f));
  if (!done.length) process.exit(1);
})();
