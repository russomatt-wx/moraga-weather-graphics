// Pure local validator. Mirrors feed.js without changing any feed or running its main().
'use strict';
const fs = require('node:fs');
const { whole, keep } = require('../feed.js');
const { words, styleProblems, factProblems, attireRejected, attireProblems } = require('../checks.js');

function review({ pkg, file, wearDate, final }) {
  const issues = {}, seen = new Map();
  for (const [key, e] of Object.entries(file.outlooks)) {
    const p = whole(pkg.locations[key], pkg);
    const body = e.full_narrative.trim(), attire = e.attire;
    const first = body.split(/\n\s*\n/)[0].toLowerCase();
    const bad = [...styleProblems(e, p), ...factProblems(e, p)];
    const why = attireRejected(attire);
    if (why) bad.push(why);
    else bad.push(...attireProblems(attire, p));
    if (attire.for_date !== wearDate) bad.push('Incorrect Pacific clothing date');
    if (e.generated_at) bad.push('Do not supply a different entry time');
    if (words(body) < 130 || words(body) > 150) bad.push('Use 130–150 words');
    if (body.split(/\n\s*\n/).length !== 3) bad.push('Use exactly three paragraphs');
    if (/\b(?:high|low|medium|moderate) confidence\b/i.test(body)) bad.push('Explain uncertainty naturally');
    if (!body.toLowerCase().includes(p.place.toLowerCase())) bad.push('Name ' + p.place);
    if (/[.!]$/.test(attire.headline.trim())) bad.push('Remove closing attire punctuation');
    if (/<[^>]+>|https?:\/\/|\*\*|`/i.test([body, e.headline, attire.narrative, attire.headline].join(' ')))
      bad.push('Plain text only');
    for (const a of p.alerts) {
      if (!first.includes(a.event.toLowerCase())) bad.push('Name active alert in opening paragraph: ' + a.event);
    }
    const day = p.comfort.find(d => d.date === wearDate);
    if (!day) bad.push('Missing comfort forecast');
    else {
      const parts = [day.morning, day.afternoon, day.evening].filter(Boolean);
      const windy = parts.some(x => x.gust_mph >= 25 && (x.rain_in > 0 || x.rain_chance_pct >= 30));
      if (windy && (attire.umbrella.use !== 'too-windy' || !/hood|rain jacket/i.test(attire.narrative)))
        bad.push('Use too-windy with a hood or rain jacket');
      const gear = (attire.accessories || []).map(x => x.icon);
      const low = Math.min(...parts.map(x => x.feels_like_f?.[0] ?? x.temp_f?.[0] ?? Infinity));
      const sunny = parts.some(x => x.sky.some(v => /sun|clear/i.test(v)));
      if (gear.includes('sunglasses') && !sunny) bad.push('No sun for sunglasses');
      if (gear.some(x => ['sun-hat','sunscreen'].includes(x)) && !(day.uv_index_max >= 3))
        bad.push('Insufficient UV evidence');
      if (gear.some(x => ['beanie','gloves','scarf'].includes(x)) && low > 45)
        bad.push('Too mild for cold gear');
      if (day.uv_index_max == null && /\buv\b/i.test(attire.narrative)) bad.push('UV missing');
    }
    const sentences = (body + '\n' + attire.narrative).split(/(?<=[.!?])\s+|\n+/);
    for (const phrase of [e.headline, attire.headline, ...sentences]) {
      const id = phrase.trim().toLowerCase().replace(/[.!?]+$/, '').replace(/\s+/g, ' ');
      if (!id) continue;
      if (seen.has(id)) bad.push('Rewrite repeated text from ' + seen.get(id) + ': ' + phrase.slice(0, 100));
      else seen.set(id, key);
    }
    if (bad.length) issues[key] = bad;
  }
  if (final) {
    const { check } = keep(JSON.stringify(file), null, pkg, Date.parse(file.generated_at));
    const n = Object.keys(pkg.locations).length;
    if (check.accepted !== n || check.attire.accepted !== n || check.repeated_text.length ||
        Object.keys(check.notes).length || check.unknown_keys.length) issues._feed = check;
  }
  return issues;
}

if (require.main === module) {
  process.stdout.write(JSON.stringify(review(JSON.parse(fs.readFileSync(0, 'utf8')))));
}
module.exports = { review };
