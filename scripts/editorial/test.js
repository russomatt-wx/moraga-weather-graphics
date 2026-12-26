#!/usr/bin/env node
/* Tests for the Weather Outlook checks and the ChatGPT exchange: node scripts/editorial/test.js   (no network)
 * The *_sample.json narratives were written by hand for these tests. */
'use strict';
const assert = require('node:assert'), path = require('node:path');
const fx = (n) => JSON.parse(JSON.stringify(require(path.join(__dirname, 'fixtures', n + '.json'))));
let passed = 0; const ok = async (name, f) => { try { await f(); passed++; console.log('ok   ' + name); } catch (e) { process.exitCode = 1; console.log('FAIL ' + name + '\n     ' + e.message.split('\n').slice(0, 6).join('\n     ')); } };

(async () => {
  const { factProblems, styleProblems } = require('./checks.js'), { keep, LOCATIONS } = require('./feed.js');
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

  // What ChatGPT publishes, and the last good copy.
  const now = Date.parse('2026-12-26T14:00:00Z'), at = (h) => new Date(now - h * 36e5).toISOString(), entry = (h, more) => ({ headline: 'Rain returns Saturday', full_narrative: S.full_narrative, ...(h == null ? {} : { generated_at: at(h) }), ...more });
  const file = (o, h = 0.2) => JSON.stringify({ schema_version: 1, generated_at: at(h), outlooks: o }), everywhere = (f) => Object.fromEntries(LOCATIONS.map((l) => [l.key, f(l)]));
  const old = { outlooks: everywhere(() => entry(12, { headline: 'Previous edition' })) };
  await ok('a full edition replaces every location, text untouched', () => { const { kept, check } = keep(file(everywhere(() => entry())), old, null, now); assert.equal(check.accepted, LOCATIONS.length); assert(LOCATIONS.every((l) => kept.outlooks[l.key].full_narrative === S.full_narrative && kept.outlooks[l.key].generated_at === at(0.2))); });
  await ok('a partial edition keeps the others', () => { const { kept, check } = keep(file({ Moraga: entry() }), old, null, now); assert.equal(kept.outlooks.Moraga.headline, 'Rain returns Saturday'); assert.equal(kept.outlooks.Danville.headline, 'Previous edition'); assert.equal(check.missing.length, LOCATIONS.length - 1); });
  await ok('broken JSON keeps everything and is reported', () => { const { kept, check } = keep('{"outlooks": {', old, null, now); assert.deepEqual(kept.outlooks, old.outlooks); assert.match(check.error, /not valid JSON/); });
  await ok('no outlooks object is reported', () => assert.match(keep('{}', old, null, now).check.error, /no "outlooks"/));
  for (const [n, e, re] of [['short text', entry(null, { full_narrative: 'Rain.' }), /under 200/], ['no headline', entry(null, { headline: '' }), /headline/], ['future time', entry(-5), /future/], ['old time', entry(40), /over 36 hours/], ['bad time', entry(null, { generated_at: 'soon' }), /not a date/], ['wrong type', 'text', /not an object/]])
    await ok('rejects: ' + n, () => { const { kept, check } = keep(file({ Moraga: e }), old, null, now); assert.match(check.rejected.Moraga, re); assert.equal(kept.outlooks.Moraga.headline, 'Previous edition'); });
  await ok('an older file never replaces a newer outlook', () => assert.equal(keep(file({ Moraga: entry(20) }), old, null, now).kept.outlooks.Moraga.headline, 'Previous edition'));
  await ok('an unknown location is reported', () => assert.deepEqual(keep(file({ Orinda: entry() }), old, null, now).check.unknown_keys, ['Orinda']));
  console.log(`${passed} passed${process.exitCode ? ', some FAILED' : ''}`);
})();
