#!/usr/bin/env node
/* Weather Outlook editorial engine. Runs inside "Coordinated weather site publication" on every publication, and calls
 * OpenAI only when a location's forecast has changed meaningfully (or a new day or half day has begun).
 *
 *   node scripts/editorial/run.js                      normal run
 *   node scripts/editorial/run.js --package Moraga     print the forecast package and stop (no OpenAI call)
 *   node scripts/editorial/run.js --check Moraga f.json   check a narrative against the current package (no OpenAI call)
 *
 * Settings: OPENAI_API_KEY (secret), OPENAI_MODEL, OPENAI_REASONING_EFFORT, OPENAI_OUTLOOK_LOCATIONS ("Moraga", a comma
 * list of location keys, or "all"), OPENAI_OUTLOOK_DAILY_LIMIT (editions per location per day), OUTLOOK_FORCE=true.
 * Writes public/editorial-outlooks.json (read by the site) and verification/editorial_state.json (change detection,
 * failures, usage). Never throws a run away: on any failure the last good outlook stays. See docs/EDITORIAL.md.
 */
'use strict';
const fs = require('node:fs'), path = require('node:path');
const { collect, buildPackage, readJson, fin, dayName, hoursBetween, localStamp, ROOT, HOUR } = require('./package.js');
const { factProblems, styleProblems, words } = require('./checks.js');
const ai = require('./openai.js');
const OUT = process.env.EDITORIAL_OUT || path.join(ROOT, 'public', 'editorial-outlooks.json'), STATE = process.env.EDITORIAL_STATE || path.join(ROOT, 'verification', 'editorial_state.json');
const MIN_HOURS = 2, MAX_HOURS = 12, DAILY_LIMIT = +(process.env.OPENAI_OUTLOOK_DAILY_LIMIT || 6), BUDGET_MS = 4 * 60e3;
const load = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return d; } };

/* What a published outlook was based on, kept small, to tell later whether the forecast has moved. */
const snapshot = (p) => ({ now_local: p.now_local, days: p.days.slice(0, 8).map((d) => ({ date: d.date, rain: d.rain_in, chance: d.rain_chance_pct, high: d.high_f, gust: d.wind?.gust_mph ?? null })), periods: p.rain_periods.map((x) => ({ start: x.start, end: x.end })), alerts: [...new Set(p.alerts.map((a) => a.event))].sort() });

/* Reason for a new edition, or null. Run-to-run wobble returns null. */
function changed(p, last, entry, now) {
  if (!entry || !last?.snapshot) return 'first outlook';
  if (entry.editorial_version !== ai.EDITORIAL_VERSION) return 'editorial instructions updated';
  const age = (now - Date.parse(entry.generated_at)) / HOUR, o = last.snapshot, was = (d) => o.days.find((x) => x.date === d.date);
  if (age >= MAX_HOURS) return 'scheduled refresh';
  if (o.now_local.slice(0, 10) !== p.now_local.slice(0, 10) && +p.now_local.slice(11, 13) >= 4) return 'new day';
  if (age < MIN_HOURS) return null;
  const size = (r) => (r < 0.05 ? 0 : r < 0.25 ? 1 : r < 1 ? 2 : 3);
  for (const d of p.days.slice(1, 7)) { // today is left out: its card counts down as the day passes
    const w = was(d); if (!w) continue; const diff = d.rain_in - w.rain;
    if (Math.abs(diff) >= 0.35 && Math.abs(diff) >= 0.3 * Math.max(d.rain_in, w.rain)) return `${d.day} rain ${diff > 0 ? 'raised' : 'lowered'} from ${w.rain} to ${d.rain_in} in`;
    if (Math.abs(size(d.rain_in) - size(w.rain)) >= 2) return `${d.day} rain changed from ${w.rain} to ${d.rain_in} in`;
    if (fin(w.high) && Math.abs(d.high_f - w.high) >= 5) return `${d.day} high changed from ${w.high} to ${d.high_f}`;
  }
  for (const d of p.days.slice(1, 4)) { const w = was(d); if (w && fin(w.gust) && fin(d.wind?.gust_mph) && Math.max(w.gust, d.wind.gust_mph) >= 30 && Math.abs(d.wind.gust_mph - w.gust) >= 12) return `${d.day} gusts changed from ${w.gust} to ${d.wind.gust_mph} mph`; }
  const next = p.rain_periods.find((x) => x.start > p.now_local && hoursBetween(p.now_local, x.start) <= 72), prior = next && o.periods.filter((x) => Math.abs(hoursBetween(x.start, next.start)) <= 24).sort((a, b) => Math.abs(hoursBetween(a.start, next.start)) - Math.abs(hoursBetween(b.start, next.start)))[0];
  if (next && !prior) return `new rain period ${next.starts}`;
  if (next && Math.abs(hoursBetween(prior.start, next.start)) >= 6) return `${dayName(next.start.slice(0, 10))} rain timing moved`;
  const added = [...new Set(p.alerts.map((a) => a.event))].filter((a) => !o.alerts.includes(a)); if (added.length) return 'new alert: ' + added.join(', ');
  return null;
}

/* True when the forecast has moved so far that the saved outlook would contradict the cards. */
function contradicts(p, last) {
  return p.days.slice(1, 6).some((d) => { const w = last?.snapshot?.days.find((x) => x.date === d.date); if (!w) return false; const diff = Math.abs(d.rain_in - w.rain);
    return (diff >= 0.6 && diff >= 0.5 * Math.max(d.rain_in, w.rain)) || (fin(w.high) && Math.abs(d.high_f - w.high) >= 8) || (Math.min(d.rain_chance_pct, w.chance) < 20 && Math.max(d.rain_chance_pct, w.chance) >= 60 && Math.max(d.rain_in, w.rain) >= 0.1); });
}

/* Ask, check, and ask once more with the list of problems. Every call's usage is counted, including rejected drafts. */
async function write(p, why, entry, key) {
  const usage = { calls: 0, input_tokens: 0, cached_tokens: 0, output_tokens: 0 }, add = (u) => { usage.calls++; for (const k of ['input_tokens', 'cached_tokens', 'output_tokens']) usage[k] += u?.[k] || 0; };
  const { ok, ...pack } = p, ask = [{ role: 'user', content: JSON.stringify({ forecast_package: pack, reason_for_update: why, previous: entry && Date.now() - Date.parse(entry.generated_at) < 36 * HOUR ? { headline: entry.headline, full_narrative: entry.full_narrative, generated_at: entry.generated_at } : null }) }];
  let bad = [];
  for (let k = 0; k < 2; k++) {
    let r; try { r = await ai.request(ask, key); } catch (e) { add(e.usage); e.usageTotal = usage; throw e; }
    add(r.usage); bad = [...styleProblems(r.edition, p), ...factProblems(r.edition, p)];
    if (!bad.length) return { edition: r.edition, usage, model: r.model };
    console.log(`  draft ${k + 1} rejected: ${bad.join(' | ')}`);
    ask.push({ role: 'assistant', content: JSON.stringify(r.edition) }, { role: 'user', content: 'These problems were found when the draft was checked against the package. Correct them, keep everything else at the same standard, and return the full object again:\n- ' + bad.join('\n- ') });
  }
  throw Object.assign(new ai.ApiError('draft failed the checks twice: ' + bad.join(' | ').slice(0, 400), 'reply'), { usageTotal: usage });
}

async function main(argv) {
  const all = readJson('locations.json').locations, find = (k) => all.find((l) => [l.key, l.id, l.outlook_key].includes(k)), now = Date.now();
  const flag = argv.find((a) => a === '--package' || a === '--check');
  if (flag) {
    const loc = find(argv[argv.indexOf(flag) + 1]); if (!loc) throw Error('unknown location');
    const p = buildPackage(loc, await collect(loc, {}, { withText: true }), now); if (flag === '--package' || !p.ok) return console.log(JSON.stringify(p, null, 1));
    const e = load(argv[argv.indexOf(flag) + 2]), bad = [...styleProblems(e, p), ...factProblems(e, p)]; console.log(bad.length ? bad.join('\n') : `passes (${words(e.full_narrative)} words)`); return;
  }
  const key = (process.env.OPENAI_API_KEY || '').trim();
  if (!key) { console.log('OPENAI_API_KEY is not set: editorial engine off, the site keeps its other outlooks'); return; }
  const want = (process.env.OPENAI_OUTLOOK_LOCATIONS || 'Moraga').trim(), list = want.toLowerCase() === 'all' ? all : want.split(',').map((x) => find(x.trim())).filter(Boolean), force = process.env.OUTLOOK_FORCE === 'true';
  const feed = load(OUT, { schema_version: 1, locations: {} }), state = load(STATE, { locations: {}, usage: [] }), before = JSON.stringify([feed, state]), cache = { grids: state.grids || {} }, today = localStamp(now).slice(0, 10);
  let day = state.usage.find((x) => x.date === today); if (!day) state.usage.unshift(day = { date: today, editions: 0, calls: 0, input_tokens: 0, cached_tokens: 0, output_tokens: 0, estimated_usd: 0 });
  state.usage = state.usage.slice(0, 60);
  // A wrong key, no credit or a retired model affects every location: wait before trying again (a manual run always tries).
  if (state.paused_until && now < Date.parse(state.paused_until) && !force) { console.log(`OpenAI paused until ${state.paused_until}: ${state.paused_reason}`); }
  const paused = () => state.paused_until && Date.now() < Date.parse(state.paused_until);
  if (force) delete state.paused_until;
  const count = (u) => { for (const k of ['calls', 'input_tokens', 'cached_tokens', 'output_tokens']) day[k] += u[k]; day.estimated_usd = Math.round((day.estimated_usd + ai.cost(u)) * 1e5) / 1e5; };

  const one = async (loc) => {
    const id = loc.outlook_key || loc.key, s = state.locations[id] = state.locations[id] || {}, entry = feed.locations[id];
    let p = buildPackage(loc, await collect(loc, cache), now);
    if (!p.ok) { console.log(`${id}: kept (${p.why})`); return; }
    const why = force ? 'manual regeneration' : changed(p, s, entry, now);
    if (!why) { console.log(`${id}: unchanged`); return; }
    const retire = () => { if (entry && entry.status === 'current' && contradicts(p, s)) { entry.status = 'superseded'; console.log(`::warning::${id}: saved outlook no longer matches the forecast; the site will use its backup`); } };
    if (s.day !== today) { s.day = today; s.editions = 0; }
    if (!force && (paused() || (s.retry_after && now < Date.parse(s.retry_after)) || s.editions >= DAILY_LIMIT)) { console.log(`${id}: due (${why}) but waiting (${paused() ? 'paused' : s.editions >= DAILY_LIMIT ? 'daily limit' : 'retry after ' + s.retry_after})`); retire(); return; }
    p = buildPackage(loc, await collect(loc, cache, { withText: true }), now); if (!p.ok) return;
    try {
      const r = await write(p, why, entry, key); count(r.usage); day.editions++; s.editions++; delete s.retry_after; delete s.failures; delete s.last_error;
      feed.locations[id] = { ...r.edition, generated_at: new Date().toISOString(), forecast_valid_through: p.times.valid_through, editorial_version: ai.EDITORIAL_VERSION, status: 'current', reason: why, model: r.model, forecast_data: p.times, usage: { ...r.usage, estimated_usd: ai.cost(r.usage) } };
      s.snapshot = snapshot(p); console.log(`${id}: published "${r.edition.headline}" (${why}; ${words(r.edition.full_narrative)} words, ${r.usage.calls} call(s), ${r.usage.input_tokens} in / ${r.usage.output_tokens} out, about $${ai.cost(r.usage)})`);
    } catch (e) {
      if (e.usageTotal) count(e.usageTotal); s.failures = (s.failures || 0) + 1; s.last_error = e.message;
      const wait = Math.min(6, 0.5 * 2 ** (s.failures - 1)); s.retry_after = new Date(Date.now() + wait * HOUR).toISOString();
      if (e.kind === 'config') { state.paused_until = new Date(Date.now() + 6 * HOUR).toISOString(); state.paused_reason = e.message; }
      console.log(`::warning::${id}: OpenAI outlook not updated (${e.message}); keeping the last one, next try in ${e.kind === 'config' ? 6 : wait} h`); retire();
    }
  };
  // Oldest first, a few at a time, inside a time limit so the publication this runs in is never held up.
  const queue = [...list].sort((a, b) => Date.parse(feed.locations[a.outlook_key || a.key]?.generated_at || 0) - Date.parse(feed.locations[b.outlook_key || b.key]?.generated_at || 0));
  await Promise.all(Array.from({ length: Math.min(5, queue.length) }, async () => { while (queue.length && Date.now() - now < BUDGET_MS) { const l = queue.shift(); try { await one(l); } catch (e) { console.log(`::warning::${l.key}: ${e.message}`); } } }));
  if (!paused()) { delete state.paused_until; delete state.paused_reason; }
  state.grids = cache.grids;
  if (JSON.stringify([feed, state]) === before) return;
  if (day.calls) console.log(`OpenAI today: ${day.editions} edition(s), ${day.calls} call(s), about $${day.estimated_usd}`);
  feed.locations = Object.fromEntries(Object.entries(feed.locations).sort()); fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify(feed, null, 1) + '\n'); fs.writeFileSync(STATE, JSON.stringify(state, null, 1) + '\n');
}
if (require.main === module) main(process.argv.slice(2)).then(() => process.exit(0), (e) => { console.error(e.message); process.exit(1); });
module.exports = { changed, contradicts, snapshot, write, main };
