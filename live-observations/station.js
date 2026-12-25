// Full instrument detail for the owner's station (station.html).
//
//   GET /station/day                today's 5-minute history plus the latest reading: temperature, dew point, humidity,
//                                   wind, gust, direction, pressure, rain rate and total, solar radiation, UV
//   GET /station/month?m=YYYY-MM    one row per day: high, low, peak gust, rain, peak solar, peak UV
//
// Needs WU_API_KEY. /station/day reads the same Weather Underground URLs that /observations already reads, so the two
// share Cloudflare's cache. A month is one request, cached an hour (a day once the month is over).
// Missing readings are null, never 0.
import { WU_STATIONS } from './wu.js';

const API = 'https://api.weather.com/v2/pws/';
const num = (v) => (v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v)) ? Number(v) : null);
const localDay = (t) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(t));
export const DAY_COLS = ['t', 'temp', 'dew', 'rh', 'wind', 'gust', 'dir', 'press', 'rate', 'total', 'solar', 'uv'];

async function wu(path, env, ttl, extra = {}) {
  const u = new URL(API + path);
  // Same parameter order as pwsUrl() in wu.js, so the cached copy is shared.
  u.searchParams.set('stationId', WU_STATIONS.moraga); u.searchParams.set('format', 'json'); u.searchParams.set('units', 'e');
  u.searchParams.set('numericPrecision', 'decimal');
  for (const [k, v] of Object.entries(extra)) u.searchParams.set(k, v);
  u.searchParams.set('apiKey', String(env.WU_API_KEY).trim().replace(/^["']+|["']+$/g, ''));
  const r = await fetch(u.toString(), { cf: { cacheTtl: ttl, cacheEverything: true } });
  if (r.status === 204) return [];
  if (!r.ok) throw new Error('http ' + r.status);
  return (await r.json())?.observations || [];
}

export function dayRows(observations, day) {
  const rows = [];
  for (const o of observations) {
    const t = Date.parse(o.obsTimeUtc || ''), i = o.imperial || {};
    if (!Number.isFinite(t) || localDay(t) !== day) continue;
    const hi = num(i.pressureMax), lo = num(i.pressureMin);
    rows.push([Math.round(t / 60000), num(i.tempAvg), num(i.dewptAvg), num(o.humidityAvg), num(i.windspeedAvg), num(i.windgustHigh), num(o.winddirAvg),
      hi !== null && lo !== null ? Math.round((hi + lo) * 500) / 1000 : hi ?? lo, num(i.precipRate), num(i.precipTotal), num(o.solarRadiationHigh), num(o.uvHigh)]);
  }
  return rows.sort((a, b) => a[0] - b[0]);
}

export function monthRows(observations, month) {
  const days = {};
  for (const o of observations) {
    const t = Date.parse(o.obsTimeUtc || ''), i = o.imperial || {};
    const d = /^\d{4}-\d{2}-\d{2}/.test(o.obsTimeLocal || '') ? o.obsTimeLocal.slice(0, 10) : Number.isFinite(t) ? localDay(t) : null;
    if (!d || !d.startsWith(month)) continue;
    days[d] = { d, hi: num(i.tempHigh), lo: num(i.tempLow), gust: num(i.windgustHigh), rain: num(i.precipTotal), solar: num(o.solarRadiationHigh), uv: num(o.uvHigh) };
  }
  return Object.values(days).sort((a, b) => (a.d < b.d ? -1 : 1));
}

export async function handleStation(url, env, cors) {
  const fail = (error, status) => Response.json({ error }, { status, headers: { ...cors, 'Cache-Control': 'no-store' } });
  if (!String(env.WU_API_KEY || '').trim()) return fail('Station detail not configured', 503);
  try {
    if (url.pathname === '/station/day') {
      const day = localDay(Date.now());
      const [history, current] = await Promise.all([wu('observations/all/1day', env, 240), wu('observations/current', env, 60).catch(() => [])]);
      const o = current[0], i = o?.imperial || {};
      const latest = o ? { observed_utc: o.obsTimeUtc ?? null, temp: num(i.temp), dew: num(i.dewpt), rh: num(o.humidity), wind: num(i.windSpeed), gust: num(i.windGust),
        dir: num(o.winddir), press: num(i.pressure), rate: num(i.precipRate), total: num(i.precipTotal), solar: num(o.solarRadiation), uv: num(o.uv) } : null;
      return Response.json({ station: WU_STATIONS.moraga, date: day, cols: DAY_COLS, rows: dayRows(history, day), latest }, { headers: { ...cors, 'Cache-Control': 'public, max-age=120' } });
    }
    const m = url.searchParams.get('m') || '', now = localDay(Date.now()).slice(0, 7);
    if (!/^20\d\d-(0[1-9]|1[0-2])$/.test(m) || m > now || m < '2024-01') return fail('Bad month', 400);
    const last = m === now ? localDay(Date.now()) : m + '-' + new Date(Date.UTC(+m.slice(0, 4), +m.slice(5), 0)).getUTCDate();
    const ttl = m === now ? 3600 : 86400;
    const rows = monthRows(await wu('history/daily', env, ttl, { startDate: m.replace('-', '') + '01', endDate: last.replace(/-/g, '') }), m);
    return Response.json({ station: WU_STATIONS.moraga, month: m, days: rows }, { headers: { ...cors, 'Cache-Control': 'public, max-age=' + ttl } });
  } catch (e) {
    return fail('Station detail unavailable (' + e.message + ')', 502);
  }
}
