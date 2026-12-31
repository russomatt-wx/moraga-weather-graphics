/* Shaking for historical quakes of M7 and up that have no official USGS ShakeMap. docs/EARTHQUAKE_HISTORICAL_SHAKING.md
   Two sources, in this order: USGS's own published intensity contours, then a finite-rupture model along a rupture named in the literature.
   Every entry is written by hand from a source. Nothing here is worked out from an epicenter being close to a fault: a quake that is not listed gets no map. */
import { kmBetween } from './shake-estimate.js?v=3';
const RAD = Math.PI / 180, KM = 6371 * RAD;

// Stover & Coffman (1993), USGS Professional Paper 1527, figures 13 and 14, traced by hand. [lat, lon]
export const PUBLISHED = {
  ushis92: { figure: 13, bands: [
    { from: 2, to: 6, ring: [[38.94,-122.68],[39.21,-122.35],[39.37,-121.96],[39.39,-121.73],[39.29,-121.46],[39.11,-121.27],[38.79,-121.1],[38.4,-120.9],[38.04,-120.67],[37.71,-120.35],[37.41,-119.95],[37.26,-119.36],[37.14,-118.59],[36.98,-117.67],[36.88,-116.85],[36.68,-115.99],[36.45,-115.34],[36.22,-114.92],[35.99,-114.64],[35.54,-114.31],[35.13,-114.08],[34.68,-113.92],[34.2,-113.9],[33.64,-113.98],[33.08,-114.1],[32.44,-114.31],[31.89,-114.63],[31.56,-115.02],[31.27,-115.43],[31.26,-115.51],[31.24,-115.67],[31.21,-115.91],[31.16,-116.22],[31.18,-116.51],[31.26,-116.77],[31.4,-117.0],[31.6,-117.2],[31.81,-117.39],[32.02,-117.58],[32.24,-117.76],[32.46,-117.94],[32.67,-118.14],[32.86,-118.36],[33.02,-118.61],[33.17,-118.89],[33.31,-119.18],[33.44,-119.49],[33.55,-119.83],[33.65,-120.17],[33.79,-120.48],[33.98,-120.73],[34.21,-120.92],[34.49,-121.08],[34.77,-121.26],[35.07,-121.47],[35.39,-121.71],[35.71,-121.99],[36.02,-122.23],[36.31,-122.44],[36.58,-122.62],[36.83,-122.77],[37.08,-122.92],[37.33,-123.08],[37.58,-123.23],[37.83,-123.38],[38.05,-123.49],[38.25,-123.56],[38.43,-123.6],[38.57,-123.6],[38.7,-123.54],[38.79,-123.43],[38.85,-123.25],[38.89,-123.03],[38.91,-122.85],[38.93,-122.74]] },
    { from: 7, to: 9, ring: [[36.91,-120.73],[36.86,-121.08],[36.69,-121.28],[36.42,-121.36],[36.07,-121.18],[35.6,-120.88],[35.13,-120.36],[34.82,-119.95],[34.56,-119.63],[34.22,-119.34],[34.07,-119.1],[34.01,-118.8],[34.06,-118.51],[34.1,-118.21],[34.05,-117.87],[34.06,-117.58],[34.15,-117.32],[34.31,-117.16],[34.55,-117.12],[34.79,-117.18],[35.03,-117.35],[35.17,-117.57],[35.35,-118.02],[35.51,-118.57],[35.63,-119.02],[35.8,-119.33],[36.03,-119.56],[36.3,-119.69],[36.6,-119.87],[36.79,-120.11],[36.91,-120.42]] } ],
    limits: 'It has only two bands, II\u2013VI and VII\u2013IX, so it cannot show finer detail. USGS left the ocean side open; the edge along the coast is ours.' },
  ushis161: { figure: 14, bands: [
    { from: 5, to: 5, ring: [[40.26,-122.01],[40.13,-122.32],[39.95,-122.45],[39.48,-122.55],[38.88,-122.62],[38.11,-122.61],[37.16,-122.51],[36.58,-122.28],[35.99,-121.89],[35.13,-121.2],[34.48,-120.61],[34.0,-119.95],[33.42,-119.01],[32.96,-118.16],[32.67,-117.37],[32.57,-116.62],[32.64,-116.01],[32.95,-115.52],[33.53,-115.08],[34.18,-114.71],[34.9,-114.44],[35.74,-114.23],[36.65,-114.12],[37.5,-114.11],[38.23,-114.22],[38.97,-114.37],[39.64,-114.6],[40.19,-114.89],[40.63,-115.3],[40.86,-115.77],[40.94,-116.24],[40.9,-116.8],[40.75,-117.44],[40.55,-118.0],[40.22,-118.48],[39.83,-119.03],[39.59,-119.5],[39.49,-119.81],[39.55,-120.2],[39.82,-120.67],[40.13,-121.3],[40.25,-121.66]] },
    { from: 6, to: 6, ring: [[39.33,-121.28],[39.23,-121.55],[39.05,-121.64],[38.73,-121.63],[38.2,-121.55],[37.57,-121.36],[37.01,-121.05],[36.36,-120.63],[35.68,-120.03],[34.96,-119.36],[34.44,-118.78],[34.1,-118.27],[33.98,-117.91],[33.95,-117.58],[33.99,-117.14],[34.21,-116.73],[34.56,-116.39],[34.97,-116.11],[35.39,-115.94],[35.93,-115.77],[36.59,-115.62],[37.31,-115.56],[38.04,-115.57],[38.65,-115.63],[39.07,-115.73],[39.3,-115.92],[39.4,-116.26],[39.33,-116.77],[39.07,-117.4],[38.78,-118.03],[38.56,-118.65],[38.49,-119.35],[38.57,-119.96],[38.84,-120.5],[39.13,-120.82],[39.29,-121.05]] },
    { from: 7, to: 7, ring: [[38.21,-118.18],[38.1,-118.73],[37.95,-119.19],[37.77,-119.49],[37.56,-119.61],[37.32,-119.63],[36.9,-119.54],[36.45,-119.39],[36.03,-119.21],[35.73,-118.95],[35.41,-118.54],[35.21,-118.14],[35.14,-117.77],[35.2,-117.44],[35.34,-117.17],[35.58,-116.96],[35.96,-116.8],[36.5,-116.7],[37.1,-116.71],[37.59,-116.79],[37.95,-116.97],[38.17,-117.27],[38.25,-117.73]] },
    { from: 8, to: 8, ring: [[37.81,-118.2],[37.75,-118.59],[37.62,-118.82],[37.41,-118.97],[37.23,-119.01],[36.9,-118.95],[36.57,-118.79],[36.15,-118.53],[35.93,-118.35],[35.83,-118.13],[35.85,-117.87],[35.98,-117.6],[36.22,-117.42],[36.55,-117.36],[36.94,-117.36],[37.21,-117.45],[37.48,-117.6],[37.7,-117.82],[37.8,-118.05]] },
    { from: 9, to: 9, ring: [[37.41,-118.44],[37.4,-118.29],[37.19,-118.1],[36.95,-117.92],[36.68,-117.79],[36.41,-117.73],[36.26,-117.82],[36.19,-117.99],[36.24,-118.12],[36.41,-118.24],[36.72,-118.39],[37.02,-118.5],[37.23,-118.53],[37.33,-118.52]] } ],
    limits: 'USGS drew the lines across Nevada as inferred. Below V was not mapped.' },
};
// Ruptures named in the literature. `line` is the preferred one, `short` a shorter published alternative. Magnitude: [low, middle, high].
// Lines follow the UCERF3 and Villegas traces in the GEM Global Active Faults database (CC BY-SA 4.0).
export const RUPTURES = {
  official18380625200000000: { mag: [6.8, 7.1, 7.4], where: 'San Francisco to San Juan Bautista', from: 37.25,
    limits: 'Published magnitudes run from 6.8 to 7.4, and another USGS account has a shorter rupture, San Francisco to near Santa Clara. Fewer than five damage reports set the size.',
    line: [[37.700, -122.523], [37.678, -122.502], [37.624, -122.445], [37.515, -122.356], [37.423, -122.266], [37.352, -122.202], [37.317, -122.166], [37.279, -122.116], [37.222, -122.054], [37.175, -122.002], [37.158, -121.976], [37.094, -121.887], [37.058, -121.820], [37.023, -121.764], [36.987, -121.730], [36.933, -121.665], [36.905, -121.617], [36.845, -121.535]] },
  cdmg18920224072000000: { mag: [7.1, 7.2, 7.3], where: 'the mapped Laguna Salada and Ca\u00f1on Rojo faults',
    limits: 'Published magnitudes run from 7.1 to 7.3. The line drawn is about 40 km; one study argues for 58 km.',
    line: [[32.707, -115.916], [32.664, -115.907], [32.640, -115.877], [32.600, -115.791], [32.579, -115.750], [32.563, -115.719], [32.536, -115.678], [32.507, -115.642], [32.495, -115.625], [32.470, -115.638]] },
};
export const NOT_SETTLED = {
  cdmg18121208150000000: 'The San Andreas near Wrightwood is thought to have broken, but how far, and whether the San Jacinto fault broke with it, is still debated.',
  ushis32: 'It struck in or near the Santa Barbara Channel, but the fault that broke has not been identified.',
};

/* Finite-rupture model: MMI from magnitude and distance to the rupture line. Fitted to the 21 official ShakeMaps from M6.4 up that include a
   mapped rupture. On maps left out of the fit, 94% of spots were within DOWN. The two published historical maps above read higher than the model,
   by about 1 level (1857) and 2 (1872), so the range reaches further up than down. */
const M = [6.618, .6585, -1.4546, .2785], DEPTH = 8, DOWN = .8, UP = 1.5, PAD_KM = 150;
export function ruptureMMI(mag, km) {
  const r = Math.hypot(km, DEPTH);
  return Math.min(10, Math.max(1, M[0] + M[1] * (mag - 7) + M[2] * Math.log(r / 20) + M[3] * r / 100));
}
export function kmToLine(line, lat, lon) {
  const c = Math.cos(lat * RAD) * KM; let best = Infinity;
  for (let i = 1; i < line.length; i++) {
    const ax = (line[i - 1][1] - lon) * c, ay = (line[i - 1][0] - lat) * KM, dx = (line[i][1] - line[i - 1][1]) * c, dy = (line[i][0] - line[i - 1][0]) * KM;
    const t = Math.min(1, Math.max(0, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
    best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
  }
  return best;
}
const inside = (ring, lat, lon) => {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [a, b] = ring[i], [c, d] = ring[j];
    if ((a > lat) !== (c > lat) && lon < (d - b) * (lat - a) / (c - a) + b) hit = !hit;
  }
  return hit;
};
const around = (points, km) => {
  const lats = points.map(p => p[0]), lons = points.map(p => p[1]), s = Math.min(...lats) - km / KM, n = Math.max(...lats) + km / KM, w = km / KM / Math.cos((s + n) / 2 * RAD);
  return [[s, Math.min(...lons) - w], [n, Math.max(...lons) + w]];
};

function fromPublished(event, p) {
  const closed = p.bands.map(b => [...b.ring, b.ring[0]]), wide = p.bands.some(b => b.to > b.from);
  const at = (lat, lon) => {
    const km = kmBetween(event.lat, event.lon, lat, lon); let i = p.bands.length - 1;
    while (i >= 0 && !inside(p.bands[i].ring, lat, lon)) i--;
    if (i < 0) return { mmi: null, km };
    const b = p.bands[i];
    if (wide) return { mmi: (b.from + b.to) / 2, low: b.from, high: b.to, km };        // a band is all USGS gives: one color, no made-up detail
    const out = kmToLine(closed[i], lat, lon), into = closed[i + 1] ? kmToLine(closed[i + 1], lat, lon) : Math.max(out, 20);
    return { mmi: b.from - .5 + Math.min(.999, out / (out + into || 1)), km };
  };
  return { kind: 'published', bounds: around(p.bands[0].ring, 25), at };
}
function fromRupture(r) {
  const short = r.from ? r.line.filter(q => q[0] >= r.from) : r.line, [lo, mid, hi] = r.mag;
  const at = (lat, lon) => {
    const km = kmToLine(r.line, lat, lon), mmi = ruptureMMI(mid, km);
    const down = mmi - Math.min(mmi, ruptureMMI(lo, kmToLine(short, lat, lon))), up = ruptureMMI(hi, km) - mmi;
    return { mmi, low: Math.max(1, mmi - Math.hypot(DOWN, down)), high: Math.min(10, mmi + Math.hypot(UP, up)), km };
  };
  return { kind: 'model', bounds: around(r.line, PAD_KM), at };
}
// A map source for the event, or null when the evidence does not support one.
export function historicalShaking(event) {
  const id = event?.id;
  if (Object.hasOwn(PUBLISHED, id)) return { ...PUBLISHED[id], ...fromPublished(event, PUBLISHED[id]) };
  if (Object.hasOwn(RUPTURES, id)) return { ...RUPTURES[id], ...fromRupture(RUPTURES[id]) };
  return null;
}
export const whyNoMap = event => Object.hasOwn(NOT_SETTLED, event?.id) ? NOT_SETTLED[event.id] : 'A quake this large breaks a long stretch of fault, and we have no documented rupture for this one.';
