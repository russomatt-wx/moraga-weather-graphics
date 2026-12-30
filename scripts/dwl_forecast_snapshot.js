// Save tomorrow's high/low exactly as the Diablo Labs app shows it, for every location.
// Opens the local copy of the site in a headless browser (one page per location) and reads the
// 10-day row dated tomorrow, in either row design. Exits 1 when most locations could not be read. Writes verification/dwl_forecast_archive.json:
//   {location_id: {YYYY-MM-DD: {high_f, low_f, rain_in, rain_chance, issued}}}   rain as shown: none shown = 0, "<0.05" = 0.02
// Usage: node scripts/dwl_forecast_snapshot.js http://localhost:8765
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'verification', 'dwl_forecast_archive.json');
const BASE = process.argv[2] || 'http://localhost:8765';
const locs = JSON.parse(fs.readFileSync(path.join(ROOT, 'locations.json'), 'utf8')).locations;
const pt = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);

(async () => {
  let arch = {};
  try { arch = JSON.parse(fs.readFileSync(OUT, 'utf8')); } catch (_) {}
  const tomorrow = pt(new Date(Date.now() + 24 * 3600e3));
  const issued = new Date().toISOString().slice(0, 16) + 'Z';
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  let ok = 0;
  for (const l of locs) {
    const page = await ctx.newPage();
    try {
      await page.goto(`${BASE}/index.html?city=${l.key}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
      // Wait until the 10-day has rendered and has settled (blend + short-range refinements).
      await page.waitForFunction(() => document.querySelectorAll('#public-days .dwl-day').length >= 2, null, { timeout: 60000 });
      await page.waitForTimeout(6000);
      const row = await page.evaluate((day) => {
        const rows = [...document.querySelectorAll('#public-days .dwl-day')];
        const r = rows.find(x => x.dataset.date === day) || (rows.some(x => x.dataset.date) ? null : rows[1]);
        if (!r) return { hi: null, lo: null, missing: day };
        const n = (s) => { const m = String(s || '').match(/-?\d+/); return m ? +m[0] : null; };
        const raw = (k) => { const v = parseFloat(r.dataset[k]); return Number.isFinite(v) ? Math.round(v) : null; };
        return { hi: n(r.querySelector('.v2-d-hi, .dwl-day-hi')?.textContent), lo: n(r.querySelector('.v2-d-lo, .dwl-day-lo')?.textContent), rawHi: raw('rawHi'), rawLo: raw('rawLo'), rain: r.querySelector('.dwl-day-amount')?.textContent || '', pop: n(r.querySelector('.v2-d-pop, .dwl-day-rain span')?.textContent) };
      }, tomorrow);
      if (row.hi !== null && row.lo !== null) {
        // high_f/low_f = what the app shows (after the NWS blend); raw_* = our own models before it.
        (arch[l.id] = arch[l.id] || {})[tomorrow] = { high_f: row.hi, low_f: row.lo, raw_high_f: row.rawHi ?? row.hi, raw_low_f: row.rawLo ?? row.lo,
          rain_in: /</.test(row.rain) ? 0.02 : parseFloat(row.rain) || 0, rain_chance: row.pop ?? 0, issued };
        ok++;
      } else console.log(l.id, 'no values', JSON.stringify(row));
    } catch (e) {
      console.log(l.id, 'failed:', e.message.split('\n')[0]);
    }
    await page.close();
  }
  await browser.close();
  const cutoff = pt(new Date(Date.now() - 180 * 24 * 3600e3));
  for (const k of Object.keys(arch)) for (const d of Object.keys(arch[k])) if (d < cutoff) delete arch[k][d];
  fs.writeFileSync(OUT, JSON.stringify(Object.fromEntries(Object.keys(arch).sort().map(k=>[k,arch[k]])), null, 1) + '\n');
  console.log(`DWL: archived ${ok}/${locs.length} locations for ${tomorrow}`);
  if (ok < locs.length / 2) process.exit(1);
})();
