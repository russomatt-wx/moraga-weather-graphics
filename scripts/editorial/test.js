#!/usr/bin/env node
/* Tests for the editorial engine: node scripts/editorial/test.js   (no network, no key, no cost)
 * The OpenAI side is a local stand-in that checks the request and returns scripted replies. The *_sample.json narratives
 * were written by hand for these tests; they are not OpenAI output. */
'use strict';
const http = require('node:http'), assert = require('node:assert'), path = require('node:path');
const fx = (n) => JSON.parse(JSON.stringify(require(path.join(__dirname, 'fixtures', n + '.json'))));
let script = [], seen = [];
const server = http.createServer((q, r) => { let b = ''; q.on('data', (c) => (b += c)).on('end', () => { seen.push({ body: JSON.parse(b), auth: q.headers.authorization, url: q.url }); const x = script.shift(); r.writeHead(x.http || 200, { 'content-type': 'application/json', 'retry-after': '0' }); r.end(JSON.stringify(x.json)); }); });
const reply = (e, more = {}) => ({ json: { id: 'resp_1', model: 'test-model', status: 'completed', output: [{ type: 'reasoning' }, { type: 'message', content: [{ type: 'output_text', text: typeof e === 'string' ? e : JSON.stringify(e) }] }], usage: { input_tokens: 5000, input_tokens_details: { cached_tokens: 0 }, output_tokens: 1000 }, ...more } });
let passed = 0; const ok = async (name, f) => { try { await f(); passed++; console.log('ok   ' + name); } catch (e) { process.exitCode = 1; console.log('FAIL ' + name + '\n     ' + e.message.split('\n').slice(0, 6).join('\n     ')); } };

server.listen(0, '127.0.0.1', async () => {
  process.env.OPENAI_BASE_URL = 'http://127.0.0.1:' + server.address().port + '/v1';
  const { factProblems, styleProblems } = require('./checks.js'), { write, changed, contradicts, snapshot } = require('./run.js'), ai = require('./openai.js');
  const storm = fx('storm'), dry = fx('dry'), S = fx('storm_sample'), D = fx('dry_sample'), all = (e, p) => [...styleProblems(e, p), ...factProblems(e, p)];
  const wrong = (base, p, add, re) => () => { const e = { ...base, full_narrative: base.full_narrative + ' ' + add }, bad = all(e, p); assert(bad.some((x) => re.test(x)), `not caught: ${add}\n${bad.join('\n')}`); };
  const fine = (base, p, add) => () => assert.deepEqual(all({ ...base, full_narrative: base.full_narrative + ' ' + add }, p), []);
  await ok('storm sample passes', () => assert.deepEqual(all(S, storm), []));
  await ok('dry sample passes', () => assert.deepEqual(all(D, dry), []));
  for (const [name, b, p, add, re] of [
    ['wrong high for a day', S, storm, 'Monday reaches 63 degrees.', /63 degrees/], ['wrong decade', S, storm, 'Highs climb into the upper 60s.', /upper 60s/], ['right number, wrong day', S, storm, 'Lows fall to 37 degrees Wednesday.', /37 degrees/],
    ['too much rain', S, storm, 'Monday brings 2.5 inches.', /2\.5 inches/], ['too much rain in words', S, storm, 'Monday brings three inches.', /three inch/], ['invented total', S, storm, 'The total by Friday approaches 9 inches.', /9 inches/], ['regional rain total borrowed', S, storm, 'Up to 20 inches falls overall.', /20 inches/],
    ['wrong gust', S, storm, 'Gusts hit 60 mph Saturday.', /60 mph/], ['wrong rain time', S, storm, 'Rain begins at 9 PM Saturday.', /9 PM/], ['wet called dry', S, storm, 'Wednesday is dry and sunny.', /described as dry/], ['dry called wet', S, storm, 'Showers soak the area Sunday.', /described as wet/], ['dry called wet in a quiet spell', D, dry, 'Showers move in on Saturday.', /described as wet/], ['wind range too high', S, storm, 'Gusts of 45 to 60 mph return Tuesday.', /60 mph/],
    ['unsupported feature', D, dry, 'An atmospheric river waits offshore.', /atmospheric river/], ['unsupported cutoff low', D, dry, 'A cutoff low lingers nearby.', /cutoff low/], ['cliché', S, storm, 'A soggy turn follows.', /soggy/], ['model name', S, storm, 'The ECMWF agrees.', /models or agencies/], ['chance not in data', D, dry, 'There is a 60 percent chance of rain.', /60 percent/]
  ]) await ok('catches: ' + name, wrong(b, p, add, re));
  for (const add of ['Highs stay in the low to mid 50s on Monday.', 'The rain tapers Saturday afternoon, leaving Sunday dry.', 'Another 0.8 inches falls Monday.', 'Monday brings about three-quarters of an inch.', 'Gusts of 35 to 43 mph return Tuesday.', 'Roughly five inches falls over the next seven days in total.', 'Rain ends around 4 PM Saturday.']) await ok('allows: ' + add, fine(S, storm, add));

  await ok('request uses the Responses API with a strict schema and does not store the reply', async () => {
    script = [reply(S)]; seen = []; const r = await write(storm, 'test', null, 'sk-test'), b = seen[0].body;
    assert.equal(seen[0].url, '/v1/responses'); assert.equal(seen[0].auth, 'Bearer sk-test'); assert.equal(b.text.format.type, 'json_schema'); assert.equal(b.text.format.strict, true); assert.equal(b.store, false);
    assert.deepEqual([...b.text.format.schema.required].sort(), Object.keys(b.text.format.schema.properties).sort()); assert.equal(b.text.format.schema.additionalProperties, false); assert.equal(r.usage.calls, 1); assert(!JSON.stringify(b).includes('sk-test'));
  });
  await ok('a wrong draft is sent back with the problem and the corrected one is used', async () => { script = [reply({ ...S, full_narrative: S.full_narrative + ' Monday reaches 63 degrees.' }), reply(S)]; seen = []; const r = await write(storm, 'test', null, 'k'); assert.equal(r.usage.calls, 2); assert.equal(r.usage.input_tokens, 10000); assert(/63 degrees/.test(seen[1].body.input[2].content)); });
  const fails = async (list, kind, calls) => { script = list; seen = []; await assert.rejects(write(storm, 'test', null, 'k'), (e) => e.kind === kind); assert.equal(seen.length, calls); };
  await ok('two wrong drafts are never published', () => { const x = { ...S, full_narrative: S.full_narrative + ' Gusts hit 90 mph.' }; return fails([reply(x), reply(x)], 'reply', 2); });
  await ok('incomplete response', () => fails([reply('{"headline":"A', { status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' } })], 'reply', 1));
  await ok('refusal', () => fails([{ json: { status: 'completed', output: [{ type: 'message', content: [{ type: 'refusal', refusal: 'no' }] }] } }], 'reply', 1));
  await ok('bad key is not retried', () => fails([{ http: 401, json: { error: { code: 'invalid_api_key' } } }], 'config', 1));
  await ok('no credit is not retried', () => fails([{ http: 429, json: { error: { code: 'insufficient_quota' } } }], 'config', 1));
  await ok('server trouble is retried once', () => fails([{ http: 503, json: {} }, { http: 503, json: {} }], 'temporary', 2));

  const at = Date.parse('2026-12-26T00:03:00Z'), entry = { generated_at: new Date(at - 3 * 36e5).toISOString(), editorial_version: ai.EDITORIAL_VERSION }, last = { snapshot: snapshot(storm) }, alter = (f) => { const p = fx('storm'); f(p); return p; };
  await ok('same forecast: no new edition', () => assert.equal(changed(storm, last, entry, at), null));
  await ok('new observation only: no new edition', () => assert.equal(changed(alter((p) => { p.current.temp_f = 44; p.days[0].high_f = 53; }), last, entry, at), null));
  await ok('small rain change: no new edition', () => assert.equal(changed(alter((p) => { p.days[3].rain_in += 0.2; }), last, entry, at), null));
  await ok('large rain change: new edition', () => assert.match(changed(alter((p) => { p.days[3].rain_in = 1.6; }), last, entry, at), /Monday rain raised/));
  await ok('storm timing moved: new edition', () => assert.match(changed(alter((p) => { p.rain_periods[0].start = '2026-12-26T12:00'; }), last, entry, at), /timing/));
  await ok('large change within two hours waits', () => assert.equal(changed(alter((p) => { p.days[3].rain_in = 1.6; }), last, { ...entry, generated_at: new Date(at - 36e5).toISOString() }, at), null));
  await ok('new day: new edition', () => assert.equal(changed(alter((p) => { p.now_local = '2026-12-26T04:30'; }), last, entry, at), 'new day'));
  await ok('saved outlook is retired only when it contradicts the cards', () => { assert.equal(contradicts(alter((p) => { p.days[3].rain_in = 1.2; }), last), false); assert.equal(contradicts(alter((p) => { p.days[3].rain_in = 0; p.days[3].rain_chance_pct = 0; }), last), true); });
  console.log(`${passed} passed${process.exitCode ? ', some FAILED' : ''}`); server.close();
});
