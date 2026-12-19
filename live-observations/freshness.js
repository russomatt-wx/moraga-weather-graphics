// Map data freshness watchdog. Runs on the 15-minute cron (wrangler.toml).
// GitHub often skips scheduled Actions runs, so this checks each published map file and, when one is
// older than it should be, starts its workflow with workflow_dispatch. It never stacks jobs: it skips a
// workflow that already has a queued or running run (the workflows cancel in-progress runs on a new
// start), and it waits COOLDOWN_MIN after its own dispatch before trying again.
// Needs the Cloudflare secret GH_DISPATCH_TOKEN: a fine-grained token limited to this repository with
// Actions read and write. Without it the check still runs and /freshness still reports, it just can't dispatch.

const REPO = 'russomatt-wx/moraga-weather-graphics';
const RAW = 'https://raw.githubusercontent.com/' + REPO + '/';
const COOLDOWN_MIN = 25;

// valid: when the data describes (collection time); generated: when our job published it.
// staleMin: how old the valid time may get before a run is overdue (normal upstream lag included).
const FEEDS = [
  { id: 'temperature', file: 'map-data/norcal_temp.json', validKey: 'valid_utc', workflow: 'temp_map.yml', staleMin: 85,
    note: 'NOAA RTMA hourly analysis, published about 25 minutes after the hour' },
  { id: 'radar', file: 'map-radar/radar.json', validKey: 'valid_utc', workflow: 'mrms_radar.yml', staleMin: 25,
    note: 'NOAA MRMS observed radar, every 10 minutes' },
  { id: 'forecast', file: 'map-eps/norcal_eps.json', validKey: 'init_utc', workflow: 'eps_map.yml', staleMin: 26 * 60,
    note: 'ECMWF ensemble 00/12Z runs (7 days ahead), ready about 8 hours after the run' },
];

const parseUtc = (s) => { if (!s) return null; const t = Date.parse(/Z|[+-]\d\d:\d\d$/.test(s) ? s : s + 'Z'); return Number.isFinite(t) ? t : null; };

async function fetchRetry(url, init, tries = 2) {
  let r = null;
  for (let k = 0; k < tries; k++) {
    try { r = await fetch(url, init); if (r.ok || (r.status >= 400 && r.status < 500)) return r; } catch (_) { r = null; }
    if (k < tries - 1) await new Promise((res) => setTimeout(res, 1500));
  }
  return r;
}

async function readFeed(f, now) {
  const r = await fetchRetry(RAW + f.file, { cf: { cacheTtl: 60 } });
  if (!r || !r.ok) return { id: f.id, ok: false, error: 'unreadable (' + (r ? r.status : 'network') + ')' };
  let d; try { d = await r.json(); } catch (_) { return { id: f.id, ok: false, error: 'bad json' }; }
  const v = parseUtc(d[f.validKey]), g = parseUtc(d.generated_utc);
  const age = v == null ? null : Math.round((now - v) / 60000);
  return { id: f.id, ok: true, valid_utc: v ? new Date(v).toISOString() : null, published_utc: g ? new Date(g).toISOString() : null,
    valid_age_min: age, published_age_min: g == null ? null : Math.round((now - g) / 60000),
    stale_after_min: f.staleMin, stale: age == null || age > f.staleMin, source: f.note };
}

const ghHeaders = (env) => ({ 'Authorization': 'Bearer ' + String(env.GH_DISPATCH_TOKEN).trim(), 'Accept': 'application/vnd.github+json',
  'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'diablo-weather-freshness' });

// Last dispatch per workflow, kept in the edge cache (short-lived state; losing it only means one extra check).
const markKey = (wf) => new Request('https://freshness.local/dispatch/' + wf);
async function lastDispatch(wf) { const m = await caches.default.match(markKey(wf)); return m ? Number(await m.text()) : null; }
async function markDispatch(wf, t) { await caches.default.put(markKey(wf), new Response(String(t), { headers: { 'Cache-Control': 'max-age=7200' } })); }

async function activeRun(wf, env) {
  const r = await fetchRetry('https://api.github.com/repos/' + REPO + '/actions/workflows/' + wf + '/runs?per_page=5', { headers: ghHeaders(env) });
  if (!r || !r.ok) return { unknown: true };
  const runs = (await r.json()).workflow_runs || [];
  const busy = runs.find((x) => ['queued', 'in_progress', 'waiting', 'requested', 'pending'].includes(x.status));
  return busy ? { busy: true, started: busy.created_at } : { busy: false };
}

export async function runFreshnessCheck(env) {
  const now = Date.now(), out = [];
  for (const f of FEEDS) {
    const s = await readFeed(f, now);
    const rec = { ...s, action: 'none' };
    if (s.ok && !s.stale) { out.push(rec); continue; }
    if (!String(env.GH_DISPATCH_TOKEN || '').trim()) { rec.action = 'stale, no dispatch token'; out.push(rec); continue; }
    const last = await lastDispatch(f.workflow);
    if (last && now - last < COOLDOWN_MIN * 60000) { rec.action = 'cooldown'; out.push(rec); continue; }
    const a = await activeRun(f.workflow, env);
    if (a.unknown) { rec.action = 'skipped, could not list runs'; out.push(rec); continue; }
    if (a.busy) { rec.action = 'already running'; out.push(rec); continue; }
    const r = await fetchRetry('https://api.github.com/repos/' + REPO + '/actions/workflows/' + f.workflow + '/dispatches',
      { method: 'POST', headers: { ...ghHeaders(env), 'Content-Type': 'application/json' }, body: JSON.stringify({ ref: 'main' }) });
    if (r && r.status === 204) { await markDispatch(f.workflow, now); rec.action = 'dispatched'; }
    else rec.action = 'dispatch failed (' + (r ? r.status : 'network') + ')';
    out.push(rec);
  }
  console.log('freshness', JSON.stringify(out.map((x) => [x.id, x.valid_age_min, x.action])));
  return out;
}

// GET /freshness : what each map layer shows, when it was collected and published, and whether it's overdue.
export async function freshnessReport(env) {
  const now = Date.now();
  const feeds = await Promise.all(FEEDS.map((f) => readFeed(f, now)));
  for (const f of feeds) { const wf = FEEDS.find((x) => x.id === f.id).workflow, t = await lastDispatch(wf); f.last_watchdog_dispatch_utc = t ? new Date(t).toISOString() : null; }
  return { checked_utc: new Date(now).toISOString(), watchdog: String(env.GH_DISPATCH_TOKEN || '').trim() ? 'active' : 'report only (no dispatch token)', feeds };
}
