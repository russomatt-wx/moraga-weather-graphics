// node scripts/nws_discussion_test.js
const assert = require('assert'), { parse } = require('../js/nws-discussion.js');
let n = 0; const ok = (name, f) => { f(); n++; console.log('ok', name); };
const A = `
000
FXUS66 KMTR 281831

...New AVIATION...

.KEY MESSAGES...
Updated at 1215 AM PST Mon Dec 28 2026

 - Damaging winds Tuesday afternoon into
   Wednesday afternoon

 - High surf Thursday

&&

.SHORT TERM...
Issued at 1231 AM PST Mon Dec 28 2026
(Today through Tuesday)

A front is ~ 300 miles
west. Gusts to 45 mph are 10-20% likely.

Second paragraph.

...North Bay...
Upslope flow.

&&

.AVIATION...
(18Z TAFS)
Issued at 1026 AM PST Mon Dec 28 2026

VFR.

&&

.MTR WATCHES/WARNINGS/ADVISORIES...
CA...Flood Watch for CAZ006-502>506.

$$

SHORT TERM...Someone
`;
const a = parse(A), s = a.sections;
ok('first key message is the headline', () => assert.equal(a.headline, 'Damaging winds Tuesday afternoon into Wednesday afternoon'));
ok('sections in order, no aviation, zone codes or sign-off', () => { assert.deepEqual(s.map(x => x.name), ['Key messages', 'Short term']); assert(!/CAZ|Someone|VFR/.test(JSON.stringify(s))); });
ok('each section keeps its own time and range', () => { assert.equal(s[1].issued, 'Mon 12:31 AM'); assert.equal(s[1].range, 'Today through Tuesday'); assert.equal(new Date(a.at).toISOString(), '2026-12-28T08:31:00.000Z'); });
ok('lines rejoined into paragraphs', () => assert.deepEqual(s[1].blocks, [{ kind: 'p', text: 'A front is ~ 300 miles west. Gusts to 45 mph are 10-20% likely.' }, { kind: 'p', text: 'Second paragraph.' }, { kind: 'head', text: 'North Bay' }, { kind: 'p', text: 'Upslope flow.' }]));
const b = parse('\n.UPDATE...\nPatchy fog overnight. More later.\n\n&&\n\n.PREV DISCUSSION [217 PM]...\n\n.Tuesday-Friday...\n\nRain.\n\n$$');
ok('no key messages: opening sentence', () => assert.equal(b.headline, 'Patchy fog overnight'));
ok('previous discussion and day headings', () => { assert.equal(b.sections[1].name, 'Previous discussion'); assert.deepEqual(b.sections[1].blocks[0], { kind: 'head', text: 'Tuesday-Friday' }); });
ok('empty or unknown text gives nothing', () => { assert.deepEqual(parse(''), { headline: '', at: null, sections: [] }); assert.equal(parse('hello').sections.length, 0); });
console.log(n + ' passed');
