#!/usr/bin/env node
/* Tests for the Weather Outlook checks and the ChatGPT exchange: node scripts/editorial/test.js   (no network)
 * The *_sample.json narratives were written by hand for these tests. */
'use strict';
const assert = require('node:assert'), path = require('node:path');
const fx = (n) => JSON.parse(JSON.stringify(require(path.join(__dirname, 'fixtures', n + '.json'))));
let passed = 0; const ok = async (name, f) => { try { await f(); passed++; console.log('ok   ' + name); } catch (e) { process.exitCode = 1; console.log('FAIL ' + name + '\n     ' + e.message.split('\n').slice(0, 6).join('\n     ')); } };

(async () => {
  const { factProblems, styleProblems } = require('./checks.js'), { keep, LOCATIONS } = require('./feed.js');
  const storm = fx('storm'), dry = fx('dry'), S = fx('storm_sample'), D = fx('dry_sample'), all = (e, p) => [...styleProblems(e, p), ...factProblems(e, p)].filter((x) => !/aim for 130-150|must be three paragraphs|reads like a forecast detail/.test(x)); // the fact samples predate the length rule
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

  const X = require('../../chatgpt/weather-outlooks.example.json').outlooks.Moraga;
  await ok('the published example meets every rule', () => assert.deepEqual([...styleProblems(X, storm), ...factProblems(X, storm)], []));
  for (const [n, e, re] of [['too short', { full_narrative: X.full_narrative.slice(0, 500) }, /too short/], ['two paragraphs', { full_narrative: X.full_narrative.replace('\n\n', ' ') }, /three paragraphs/], ['mechanical headline', { headline: 'The wind peaks in the morning, the rain around noon' }, /main weather story/]]) await ok('style: ' + n, () => assert(styleProblems({ ...X, ...e }, storm).some((x) => re.test(x))));
  for (const add of ['Sunday will be cooler than Saturday, with lows in the upper 30s.', 'The hills pick up about half an inch more rain than the valley on Saturday.', 'Southerly gusts reach the low 30s on Saturday.', 'Sunday separates two very different stretches of rain.']) await ok('allows: ' + add, fine(S, storm, add));

  // What to Wear.
  const { attireRejected, attireProblems, WEAR } = require('./checks.js'), { comfort, feels } = require('./package.js'), A = X.attire, part = (o) => ({ temp_f: [50, 55], feels_like_f: [44, 50], humidity_pct: [85, 95], wind_mph: 15, gust_mph: 34, rain_chance_pct: 95, rain_in: 0.5, rain_intensity: 'moderate', sky: ['rain'], ...o });
  const wet = { ...storm, comfort: [{ date: '2026-12-26', day: 'Saturday', when: 'tomorrow', uv_index_max: 1, morning: part(), afternoon: part() }] }, dryPart = { rain_in: 0, rain_chance_pct: 0, gust_mph: 10, sky: ['sun'], feels_like_f: [55, 70], temp_f: [55, 70] }, fair = { ...storm, comfort: [{ date: '2026-12-26', day: 'Saturday', uv_index_max: 6, morning: part(dryPart), afternoon: part(dryPart) }] };
  await ok('attire: the example is accepted and fits the storm', () => { assert.equal(attireRejected(A), null); assert.deepEqual(attireProblems(A, wet), []); });
  for (const [n, a] of [['missing', undefined], ['unknown icon', { ...A, layers: { icon: 'cape', text: 'Cape' } }], ['text too long', { ...A, footwear: { icon: 'waterproof', text: 'x'.repeat(25) } }], ['no umbrella text', { ...A, umbrella: { use: 'bring' } }], ['three accessories', { ...A, accessories: Array(3).fill({ icon: 'scarf', text: 'Scarf' }) }], ['bad date', { ...A, for_date: 'Saturday' }]]) await ok('attire rejects: ' + n, () => assert(attireRejected(a)));
  for (const [n, a, p, re] of [['umbrella in gusts', { umbrella: { use: 'bring', text: 'Bring an umbrella' } }, wet, /umbrella with gusts/], ['nothing for rain', { narrative: 'A plain tee and light trousers are all you need from the first coffee of the morning until late in the evening, with nothing else to carry around town.', layers: { icon: 'tshirt', text: 'Tee' }, footwear: { icon: 'everyday', text: 'Sneakers' }, umbrella: { use: 'none' } }, wet, /nothing for the rain/], ['rain gear when dry', {}, fair, /dry day/], ['gloves when mild', { accessories: [{ icon: 'gloves', text: 'Gloves' }] }, fair, /winter/], ['wrong day', { for_date: '2026-12-29' }, wet, /not today or tomorrow/], ['too short', { narrative: 'Wear a rain jacket and boots all day long, please, since it rains.' }, wet, /25-45/]]) await ok('attire notes: ' + n, () => assert(attireProblems({ ...A, ...a }, p).some((x) => re.test(x)), JSON.stringify(attireProblems({ ...A, ...a }, p))));
  await ok('attire: checks, site and schema share one list of icons and limits', () => {
    const S = require('../../chatgpt/weather-outlooks.schema.json').$defs.attire.properties, html = require('node:fs').readFileSync(require('node:path').join(__dirname, '../../index.html'), 'utf8'), W = Function('return ' + html.match(/const WEAR_SET=(\{.*?\});/)[1])(), { GUSTY, ...own } = WEAR;
    assert.deepEqual(W, own); assert.deepEqual({ layers: S.layers.properties.icon.enum, footwear: S.footwear.properties.icon.enum, umbrella: S.umbrella.properties.use.enum, accessories: S.accessories.items.properties.icon.enum }, own); assert.equal(S.layers.properties.text.maxLength, 24);
    const icons = html.slice(html.indexOf('const WEAR_IC='), html.indexOf('function showWear')); for (const k of [...own.layers, ...own.footwear, ...own.accessories, 'too-windy']) assert(new RegExp(`['{,\\s]${k}'?:g\\(`).test(icons), 'no icon: ' + k);
  });
  await ok('feels like: wind and dry air cool it', () => { assert(feels(50, 80, 20) < 45); assert(feels(90, 70, 3) > 92); });

  // What ChatGPT publishes, and the last good copy.
  const now = Date.parse('2026-12-26T14:00:00Z'), at = (h) => new Date(now - h * 36e5).toISOString(), entry = (h, more) => ({ headline: 'Rain returns Saturday', full_narrative: S.full_narrative, ...(h == null ? {} : { generated_at: at(h) }), ...more });
  const file = (o, h = 0.2) => JSON.stringify({ schema_version: 1, generated_at: at(h), outlooks: o }), everywhere = (f) => Object.fromEntries(LOCATIONS.map((l) => [l.key, f(l)]));
  const old = { outlooks: everywhere(() => entry(12, { headline: 'Previous edition' })) };
  await ok('a full edition replaces every location, text untouched', () => { const { kept, check } = keep(file(everywhere(() => entry())), old, null, now); assert.equal(check.accepted, LOCATIONS.length); assert(LOCATIONS.every((l) => kept.outlooks[l.key].full_narrative === S.full_narrative && kept.outlooks[l.key].generated_at === at(0.2))); });
  await ok('an edition is really compared with the package', () => {
    const { nws_discussion, upper_air, pressure_sfo_minus_sac_hpa, coast_to_inland, next_36_hours, ...loc } = storm, hourly_24h = { time_local: ['2026-12-26T08:00', '2026-12-26T09:00'], temp_f: [52, 53], rain_in: [0.1, 0.1], rain_chance_pct: [90, 90], cloud_pct: [100, 100], wind_mph: [15, 15], gust_mph: [35, 35], wind_from: ['south', 'south'] };
    const pkg = { regional: { nws_discussions: { MTR: nws_discussion }, upper_air: { days: upper_air }, pressure_sfo_minus_sac_hpa, coast_to_inland }, locations: { Moraga: { ...loc, nws_office: 'MTR', hourly_24h } } };
    assert.deepEqual(keep(file({ Moraga: { ...X } }), old, pkg, now).check.notes, {});
    const bad = keep(file({ Moraga: { ...X, full_narrative: X.full_narrative + ' Saturday reaches 81 degrees.' } }), old, pkg, now).check.notes.Moraga; assert(bad.some((x) => /81 degrees/.test(x)) && !bad.some((x) => /could not be compared/.test(x)));
  });
  await ok('bad attire never costs the outlook', () => { const { kept, check } = keep(file({ Moraga: { ...X, attire: { ...A, layers: null } } }), old, null, now); assert.equal(check.accepted, 1); assert(check.attire.rejected.Moraga); assert.equal(kept.outlooks.Moraga.headline, X.headline); });
  await ok('text reused between locations is reported', () => assert(keep(file({ Moraga: { ...X }, Danville: { ...X } }), old, null, now).check.repeated_text.some((r) => r.locations.length === 2)));
  await ok('a partial edition keeps the others', () => { const { kept, check } = keep(file({ Moraga: entry() }), old, null, now); assert.equal(kept.outlooks.Moraga.headline, 'Rain returns Saturday'); assert.equal(kept.outlooks.Danville.headline, 'Previous edition'); assert.equal(check.missing.length, LOCATIONS.length - 1); });
  await ok('broken JSON keeps everything and is reported', () => { const { kept, check } = keep('{"outlooks": {', old, null, now); assert.deepEqual(kept.outlooks, old.outlooks); assert.match(check.error, /not valid JSON/); });
  await ok('no outlooks object is reported', () => assert.match(keep('{}', old, null, now).check.error, /no "outlooks"/));
  for (const [n, e, re] of [['short text', entry(null, { full_narrative: 'Rain.' }), /under 200/], ['no headline', entry(null, { headline: '' }), /headline/], ['future time', entry(-5), /future/], ['old time', entry(40), /over 36 hours/], ['bad time', entry(null, { generated_at: 'soon' }), /not a date/], ['wrong type', 'text', /not an object/]])
    await ok('rejects: ' + n, () => { const { kept, check } = keep(file({ Moraga: e }), old, null, now); assert.match(check.rejected.Moraga, re); assert.equal(kept.outlooks.Moraga.headline, 'Previous edition'); });
  await ok('an older file never replaces a newer outlook', () => assert.equal(keep(file({ Moraga: entry(20) }), old, null, now).kept.outlooks.Moraga.headline, 'Previous edition'));
  await ok('an unknown location is reported', () => assert.deepEqual(keep(file({ Orinda: entry() }), old, null, now).check.unknown_keys, ['Orinda']));
  console.log(`${passed} passed${process.exitCode ? ', some FAILED' : ''}`);
})();
