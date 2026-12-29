/* Checks a narrative against the forecast package. Returns a list of problems in plain words, published for the writer
 * in outlook-check.json (scripts/editorial/feed.js). */
'use strict';
const { fin } = require('./package.js');
const DAYS = 'Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday', WET = /\b(rain|rains|rainy|rainfall|showers?|downpours?|wet|soak\w*|drizzle|storms?)\b/i;
const DRY = /\b(dry|drier|dries|rain-free|sunshine|sunny|sun|quiet(?:er)?|break|lull|pause|clear(?:s|ing)?)\b/i, HEDGE = /\b(before|until|ahead of|after|following|behind|between|then|no|not|without|end(?:s|ing)?|leav\w+|gives? way|return\w*|next|previous|into|separat\w+|gone|over|eased?|by (?:mid|late|early|noon|sunset|evening)\w*|dries out)\b/i;
const CLICHES = [/soggy/i, /weather takes a turn/i, /chilly day ahead/i, /as (?:the )?(?:evening|night|morning|day) (?:settles|falls|breaks|begins)/i, /buckle up/i, /mother nature/i, /grab (?:your|an|the) (?:umbrella|jacket|coat|rain)/i, /get ready/i, /brace (?:for|yourself)/i, /stay tuned/i, /in store/i, /dramatic(?:ally)?/i, /rollercoaster/i,
  /historic|catastroph|monster|unprecedented|life-threatening|bomb cyclone/i, /confidence (?:is|remains|in)|high confidence|low confidence|forecast certainty/i, /\bas an ai\b/i];
// Atmospheric features may be named only when the NWS discussion mentions them, or the package's own data shows them.
const FEATURES = [
  ['atmospheric river', /atmospheric river|\bAR\b/, null], ['jet stream', /\bjet stream|\bjet\b/i, null], ['integrated vapor transport', /vapor transport|\bIVT\b/i, null], ['precipitable water', /precipitable water|\bPWAT?s?\b/i, null],
  ['cutoff low', /cut-?\s?off low|closed low/i, null], ['cold front', /cold front|\bfront(?:al)?\b/i, null], ['warm front', /warm front/i, null], ['thunderstorms', /thunder|lightning|convecti/i, null], ['flooding', /flood/i, (p) => p.alerts.some((a) => /flood/i.test(a.event))],
  ['saturated soil', /saturated|soggy (?:soil|ground)|landslide|mudslide|debris flow/i, null], ['Gulf of Alaska', /gulf of alaska/i, null], ['snow', /\bsnow/i, null], ['fog', /\bfog/i, (p) => /fog/i.test(p.current?.condition || '') || p.days.some((d) => /fog/i.test(d.condition))], ['El Niño or La Niña', /el ni[nñ]o|la ni[nñ]a/i, null],
  ['marine layer', /marine layer|stratus/i, (p) => (p.pressure_sfo_minus_sac_hpa?.max || 0) >= 1.5], ['offshore flow', /offshore (?:flow|wind|breeze)|diablo wind/i, (p) => (p.pressure_sfo_minus_sac_hpa?.min ?? 0) <= -1.5], ['onshore flow', /onshore (?:flow|wind|breeze)|sea breeze/i, (p) => (p.pressure_sfo_minus_sac_hpa?.max || 0) >= 1],
  ['ridge', /\bridg(?:e|ing)\b(?! (?:top|line|and valley))/i, (p) => p.upper_air.some((x) => x.height_change_24h_m >= 25)], ['trough', /trough/i, (p) => p.upper_air.some((x) => x.height_change_24h_m <= -25)]
];
const words = (t) => String(t || '').trim().split(/\s+/).filter(Boolean).length;
const near = (v, list, tol) => list.some((a) => fin(a) && Math.abs(a - v) <= (typeof tol === 'function' ? tol(a) : tol));
const NUM = { a: 1, an: 1, half: 0.5, quarter: 0.25, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8 };

/* The package days a phrase refers to: a weekday name, today/tonight or tomorrow. A plain weekday is the coming one; "the following Friday" is the second. */
function daysIn(s, p) {
  const out = new Map(), add = (d) => d && out.set(d.date, d);
  for (const m of s.matchAll(new RegExp(`(following |next )?\\b(${DAYS})\\b`, 'g'))) { const c = p.days.filter((d) => d.day === m[2]); if (!c.length) return null; add(m[1] || c[0].when === 'today' ? c[c.length - 1] : c[0]); }
  if (/\b(today|this (?:morning|afternoon|evening))\b/i.test(s)) add(p.days[0]);
  if (/\b(tonight|overnight)\b/i.test(s)) { add(p.days[0]); add(p.days[1]); }
  if (/\btomorrow\b/i.test(s)) add(p.days[1]);
  return [...out.values()];
}

/* "Saturday 4 AM" back to a date and hour (first such day in the window). */
function fromClock(t, D) { const m = String(t).match(/^(\w+) (\d+) (AM|PM)$/), d = m && D.find((x) => x.day === m[1]); return d ? `${d.date}T${String((+m[2] % 12) + (m[3] === 'PM' ? 12 : 0)).padStart(2, '0')}:00` : null; }

function factProblems(e, p, slack = 0) {
  const bad = [], text = [e.headline, e.immediate_outlook, e.weekend_outlook, e.week_ahead, e.full_narrative].filter(Boolean).join('\n'), nws = ['key_messages', 'update', 'short_term', 'long_term'].map((k) => p.nws_discussion?.[k] || '').join(' ');
  const hourly = p.next_36_hours, D = p.days, temps = D.flatMap((d) => [d.high_f, d.low_f]).concat(hourly.map((h) => h.temp_f), p.current?.temp_f), normals = D.flatMap((d) => [d.normal_high_f, d.normal_low_f]);
  const rainToday = parseFloat(String(p.current?.rain_today || '').replace(/^[≈~]\s*/, '')), regional = p.coast_to_inland.flatMap((x) => [x.tomorrow_high_f, x.tomorrow_low_f]), amounts = [p.next_7_days_rain_in, rainToday, ...p.rain_periods.map((x) => x.inches), ...D.flatMap((d) => [d.rain_in, d.rain_in_if_wetter]), ...p.coast_to_inland.map((x) => x.tomorrow_rain_in)];
  for (let i = 0; i < D.length; i++) for (let j = i + 1, s = D[i].rain_in; j < D.length; j++) { s += D[j].rain_in; amounts.push(s); }
  const winds = D.flatMap((d) => [d.wind?.sustained_mph, d.wind?.gust_mph]).concat(hourly.flatMap((h) => [h.wind_mph, h.gust_mph]), parseFloat(String(p.current?.wind || '').match(/\d+/)?.[0])), chances = D.flatMap((d) => [d.rain_chance_pct, d.chance_half_inch_pct]).concat(hourly.map((h) => h.rain_chance_pct));
  const amountOk = (v, list) => near(v, list, (a) => Math.max(0.13, a * 0.15) + slack * 0.1);
  for (const s of new Set(text.split(/(?<=[.!?])\s+|\n+/).map((x) => x.trim()).filter(Boolean))) {
    // `g`: the one day the sentence is about.
    const on = daysIn(s.replace(/\b(?:than|from) (?:on )?(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\b/g, ''), p), // "cooler than Saturday" is not about Saturday
      g = on?.length && on.every((d) => d.day === on[0].day) ? on : null, one = g && g[0], has = (d) => g.includes(d), say = (m) => bad.push(`${m} (in: "${s.length > 140 ? s.slice(0, 137) + '...' : s}")`);
    if (on === null) { say('names a day outside the forecast'); continue; }
    // Temperatures: a figure must be a high or low on the cards, or an hourly value; with one day named, that day's.
    const T = new Set();
    for (const m of s.matchAll(/(\d{2,3})(?:\s*(?:to|and|–|-)\s*(\d{2,3}))?\s*(?:°F?|degrees\b)(?!\s*(?:cooler|warmer|colder|above|below|higher|lower|milder))/gi)) [m[1], m[2]].forEach((v) => v && T.add(+v));
    for (const m of s.matchAll(/\b(?:highs?|lows?|temperatures?|readings)\b[^.;\d]{0,45}?\b(\d{2})\b(?!\s*(?:°|degrees|mph|%|percent|inch|to \d+ (?:mph|percent)|[ap]\.?m|:\d))(?!s\b)/gi)) T.add(+m[1]);
    const own = one ? [...g.flatMap((d) => [d.high_f, d.low_f, d.normal_high_f, d.normal_low_f]), ...hourly.filter((h) => h.from.startsWith(one.day)).map((h) => h.temp_f), ...(has(D[0]) ? [p.current?.temp_f, D[1]?.low_f] : []), ...(has(D[1]) ? regional : [])] : temps.concat(normals, regional);
    for (const v of T) if (!near(v, own, 2 + slack)) say(`${v} degrees does not match the forecast${one ? ` for ${one.day} (high ${one.high_f}, low ${one.low_f})` : ''}`);
    // "Gusts reach the low 30s" is a speed, not a temperature.
    if (!/\b(?:gusts?|winds?)\b/i.test(s) || /\b(?:highs?|lows?|temperatures?|degrees|afternoon readings)\b (?!3|4|5)/i.test(s)) for (const m of s.matchAll(/\b(?:(low(?:er)?|mid(?:dle)?|upper)(?:[- ]to[- ](low|mid|upper))?[- ])?(\d0)s\b/gi)) {
      const b = +m[3], r = { l: [0, 3], m: [4, 6], u: [7, 9] }, a = m[1] ? r[m[1][0].toLowerCase()] : [0, 9], z = m[2] ? r[m[2][0].toLowerCase()] : a;
      if (!own.some((t) => fin(t) && t >= b + a[0] - 1 - slack && t <= b + z[1] + 1 + slack)) say(`"${m[0]}" does not match the forecast temperatures`);
    }
    // Rain amounts.
    const dayAmounts = one ? [...g.flatMap((d) => [d.rain_in, d.rain_in_if_wetter]), ...p.rain_periods.filter((x) => g.some((d) => x.start.slice(0, 10) <= d.date && x.end.slice(0, 10) >= d.date)).map((x) => x.inches), p.next_7_days_rain_in, ...(has(D[0]) ? [rainToday] : []), ...(has(D[1]) ? p.coast_to_inland.map((x) => x.tomorrow_rain_in) : [])] : amounts, isSum = /total|through|combined|altogether|in all|over the|by the end/i.test(s);
    const checkAmount = (v, shown) => { if (!amountOk(v, isSum ? amounts : dayAmounts)) say(`${shown} does not match the forecast rain${one ? ` for ${one.day} (${one.rain_in} in)` : ''}`); };
    for (const m of s.matchAll(/(\d*\.?\d+)(?:\s*(?:to|–|-)\s*(\d*\.?\d+))?[\s-]*(?:inch|″|in\.)/gi)) [m[1], m[2]].forEach((v) => v && checkAmount(+v, v + ' inches'));
    const part = (w) => (/three/i.test(w) ? 0.75 : NUM[w.toLowerCase()]);
    const left = s.replace(/\b(?:an?|half|quarter|three[- ]quarters|one|two|three)(?: of)?(?: an)?[- ]inch(?:es)? (?:more|less|wetter|drier)\b/gi, ' ').replace(/\b(an?|one|two|three|four|five|six|seven|eight)( inch(?:es)?)? and (?:(?:a|one)[ -])?(half|quarter|three[- ]quarters)([ -]inch(?:es)?)?\b/gi, (m, whole, i1, frac, i2) => { if (i1 || i2) checkAmount(NUM[whole.toLowerCase()] + part(frac), m); return ' '; });
    for (const m of left.matchAll(/\b(half|quarter|three[- ]quarters|an|one|two|three|four|five|six|seven|eight)(?: of)?(?: an)?[- ]inch/gi)) checkAmount(part(m[1]) === 0.75 && !/quarter/i.test(m[1]) ? 3 : part(m[1]), m[0]);
    // Wind.
    const w = one && g.some((d) => d.wind) ? [...g.flatMap((d) => [d.wind?.sustained_mph, d.wind?.gust_mph]), ...hourly.filter((h) => h.from.startsWith(one.day)).flatMap((h) => [h.wind_mph, h.gust_mph])] : winds;
    for (const m of s.matchAll(/(\d+)(?:\s*(?:to|and|–|-)\s*(\d+))?\s*(?:mph|miles per hour)/gi)) {
      const top = +(m[2] || m[1]), over = /\b(?:above|over|past|exceed\w*|top\w*)\s*$/i.test(s.slice(0, m.index)); if (!near(top, w, 3 + slack * 2) && !(over && w.some((x) => fin(x) && x >= top && x <= top + 12))) say(`${top} mph does not match the forecast wind`);
      if (m[2] && (+m[1] > top || +m[1] < Math.min(...w.filter(fin)) - 3)) say(`${m[1]} mph does not match the forecast wind`); // the lower end only has to be a speed that occurs
    }
    for (const m of s.matchAll(/(\d+)\s*(?:%|percent)/gi)) if (!near(+m[1], chances, 5 + slack * 3)) say(`${m[1]} percent is not in the forecast`);
    // Clock times given for rain must sit near the start or end of a rain period, or the models' range for its start.
    if (WET.test(s)) for (const m of s.matchAll(/\b(1[0-2]|[1-9])(?::\d\d)?\s*([ap])\.?m\b/gi)) {
      const h = (+m[1] % 12) + (/p/i.test(m[2]) ? 12 : 0), dated = p.rain_periods.flatMap((x) => [x.start, x.end, ...(x.start_range_across_models || []).map((t) => fromClock(t, D))]).filter(Boolean).concat(hourly.filter((q) => q.rain_chance_pct >= 30).map((q) => fromClock(q.from, D)).filter(Boolean).flatMap((t) => [t, t.slice(0, 11) + String(Math.min(23, +t.slice(11, 13) + 2)).padStart(2, '0') + ':00']));
      const onDay = on.length ? dated.filter((t) => on.some((d) => t.startsWith(d.date) || (d === D[0] && D[1] && t.startsWith(D[1].date) && +t.slice(11, 13) < 9))) : dated, marks = (onDay.length ? onDay : dated).map((t) => +t.slice(11, 13));
      if (!marks.some((k) => Math.min((h - k + 24) % 24, (k - h + 24) % 24) <= 2 + slack)) say(`${m[0]} does not match the hourly rain timing`);
    }
    // A clause that plainly calls one day wet or dry must agree with that day's card.
    for (const c of s.split(/[,;:]|\b(?:while|but|although|then|with)\b/)) {
      const d = daysIn(c, p); if (!d?.length || !d.every((x) => x.day === d[0].day) || HEDGE.test(c) || /tonight|overnight|today|this (?:morning|afternoon|evening)|early|late|night|evening/i.test(c)) continue;
      if (WET.test(c) && !DRY.test(c) && d.every((x) => x.rain_chance_pct < 20 && x.rain_in < 0.05)) say(`${d[0].day} is dry on the forecast cards but is described as wet`);
      if (DRY.test(c) && !WET.test(c) && d.every((x) => x.rain_chance_pct >= 60 && x.rain_in >= 0.1)) say(`${d[0].day} is wet on the forecast cards but is described as dry`);
    }
  }
  if (nws || slack === 0) for (const [name, re, own] of FEATURES) if (re.test(text) && !re.test(nws) && !(own && own(p))) bad.push(`"${name}" is not supported by the supplied data`);
  return bad;
}

function styleProblems(e, p) {
  const bad = [], n = words(e.full_narrative), paras = String(e.full_narrative || '').split(/\n\s*\n/).filter((x) => x.trim());
  if (!e.headline || e.headline.length > 85) bad.push('headline is missing or longer than 85 characters');
  if (/[.!]$/.test(e.headline || '')) bad.push('headline must not end with a period or exclamation mark');
  if (n < 120) bad.push(`full_narrative is too short (${n} words; aim for 130-150)`); if (n > 165) bad.push(`full_narrative is too long (${n} words; aim for 130-150)`);
  if (/\d\s*(?:mph|°|degrees|[ap]\.?m\b|inch)|\b(?:in the morning|around noon|by noon)\b/i.test(e.headline || '')) bad.push('headline reads like a forecast detail: lead with the main weather story');
  if (paras.length !== 3) bad.push(`full_narrative must be three paragraphs separated by a blank line (it has ${paras.length})`);
  const far = p.days.slice(3).map((d) => d.day), body = String(e.full_narrative || '');
  if (!/\b(next week|the week ahead|week|rest of the period|early (?:january|february|march|april|may|june|july|august|september|october|november|december))\b/i.test(body) && !far.some((d) => body.includes(d))) bad.push('full_narrative does not discuss the 3 to 7 day period');
  if (/(^|\n)\s*(?:[-*•]|\d+\.)\s/.test(body) || /\*\*|#/.test(body)) bad.push('no lists or markdown');
  const all = [e.headline, body].join(' ');
  if (/\b(ECMWF|GFS|HRRR|RRFS|NAM|EPS|GEFS|ICON|GEM|WeatherNext|NWS|National Weather Service)\b/.test(all)) bad.push('do not name models or agencies');
  for (const c of CLICHES) { const m = all.match(c); if (m) bad.push(`avoid the phrase "${m[0]}"`); }
  return bad;
}
/* What to Wear. WEAR is the contract shared with index.html (wearValid) and chatgpt/weather-outlooks.schema.json. */
const WEAR = {
  layers: ['tshirt', 'long-sleeve', 'sweater', 'light-jacket', 'windbreaker', 'rain-jacket', 'warm-coat'], footwear: ['everyday', 'breathable', 'water-resistant', 'waterproof'],
  umbrella: ['bring', 'optional', 'too-windy', 'none'], accessories: ['sunglasses', 'sun-hat', 'sunscreen', 'beanie', 'gloves', 'scarf', 'water-bottle'], GUSTY: 25
};
const DRYGEAR = (a) => a.layers.icon === 'rain-jacket' || /^water/.test(a.footwear.icon) || ['bring', 'optional'].includes(a.umbrella.use) || /waterproof|rain (?:jacket|coat|shell)/i.test(a.narrative);

/* Why the site cannot show it, or null. */
function attireRejected(a) {
  const text = (v, n) => typeof v === 'string' && v.trim().length > 0 && v.length <= n;
  if (!a || typeof a !== 'object') return 'attire is missing';
  if (!/^\d{4}-\d\d-\d\d$/.test(a.for_date || '')) return 'for_date is missing or not YYYY-MM-DD';
  if (!text(a.headline, 60)) return 'headline is missing or over 60 characters';
  if (!text(a.narrative, 400) || a.narrative.trim().length < 60) return 'narrative is missing or not 60-400 characters';
  for (const k of ['layers', 'footwear']) if (!WEAR[k].includes(a[k]?.icon) || !text(a[k]?.text, 24)) return `${k} needs a listed icon and a text of up to 24 characters`;
  if (!WEAR.umbrella.includes(a.umbrella?.use) || (a.umbrella.use !== 'none' && !text(a.umbrella.text, 24))) return 'umbrella needs a listed use, and a text of up to 24 characters unless it is "none"';
  if (a.accessories !== undefined && (!Array.isArray(a.accessories) || a.accessories.length > 2 || a.accessories.some((x) => !WEAR.accessories.includes(x?.icon) || !text(x.text, 24)))) return 'accessories must be at most two, each with a listed icon and a text of up to 24 characters';
  return null;
}

/* Advice that does not fit the forecast, or the length rule. */
function attireProblems(a, p) {
  const bad = [], n = words(a.narrative), day = (p.comfort || []).find((d) => d.date === a.for_date); if (n < 25 || n > 45) bad.push(`attire narrative has ${n} words; write 25-45`);
  if (!day) { bad.push(`attire for_date ${a.for_date} is not today or tomorrow in the package`); return bad; }
  const parts = ['morning', 'afternoon', 'evening'].map((k) => day[k]).filter(Boolean), max = (f) => Math.max(0, ...parts.map(f).filter(fin)), low = Math.min(...parts.map((x) => x.feels_like_f?.[0] ?? x.temp_f?.[0]).filter(fin));
  const rain = parts.reduce((s, x) => s + (x.rain_in || 0), 0), pop = max((x) => x.rain_chance_pct), gust = max((x) => (x.rain_in >= 0.02 || x.rain_chance_pct >= 30 ? x.gust_mph : null)), icons = (a.accessories || []).map((x) => x.icon), umbrella = ['bring', 'optional'].includes(a.umbrella.use);
  if (gust >= WEAR.GUSTY && (umbrella || /\b(?:bring|carry|pack|grab|take|keep)\b[^.]{0,30}\bumbrella/i.test(a.narrative))) bad.push(`attire recommends an umbrella with gusts to ${gust} mph in the rain`);
  if (rain >= 0.1 && pop >= 50 && !DRYGEAR(a)) bad.push(`attire has nothing for the rain (${round2(rain)} in)`);
  if (pop < 25 && rain < 0.03 && (umbrella || a.umbrella.use === 'too-windy' || a.layers.icon === 'rain-jacket' || a.footwear.icon === 'waterproof')) bad.push('attire recommends rain gear for a dry day');
  if (icons.some((x) => /^sun/.test(x)) && fin(day.uv_index_max) && day.uv_index_max < 3 && !parts.some((x) => x.sky.some((s) => /clear|sun|partly/i.test(s)))) bad.push('attire recommends sun gear without sun');
  if (icons.some((x) => /beanie|gloves|scarf/.test(x)) && low > 45) bad.push(`attire recommends winter accessories, but it feels like ${low} or warmer`);
  if (/\b(ECMWF|GFS|HRRR|NAM|NWS|National Weather Service)\b/.test(a.headline + a.narrative)) bad.push('attire: do not name models or agencies');
  const hours = p.next_36_hours.concat(parts.flatMap((x) => [...(x.temp_f || []), ...(x.feels_like_f || [])]).map((t) => ({ from: day.day + ' 12 PM', temp_f: t })));
  return bad.concat(factProblems({ headline: a.headline, full_narrative: a.narrative }, { ...p, next_36_hours: hours }).map((x) => 'attire: ' + x));
}
const round2 = (v) => Math.round(v * 100) / 100;
module.exports = { factProblems, styleProblems, attireRejected, attireProblems, words, WEAR };
