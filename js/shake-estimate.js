/* Estimated shaking for quakes without an official USGS ShakeMap: shaking that fades evenly with distance, nothing more.
   Shape of the equation: Allen, Wald & Worden (2012), J. Seismology 16, 409-433. Coefficients: fitted to 124 official
   California-region ShakeMaps, M4.0-7.9, out to 250 km (docs/EARTHQUAKE_SHAKING_ESTIMATE.md).
   It knows magnitude, depth and distance. It does not know the fault that broke, the ground type or any reading. */
export const MIN_MAG = 4, MAX_MAG = 7;      // below: not tested. From 7: the broken fault is far too long to treat as a point.
export const MAX_KM = 250, WEAK = 2, ASSUMED_DEPTH = 8;
const C = [8.5106, 2.0992, -.0679, -1.3716, -.1886, .3898], NEAR = [6, .4];
const RAD = Math.PI / 180, EARTH = 6371;

// Large quakes USGS has not mapped whose broken stretch of fault is known well enough to draw. Distance is measured from that line.
// Lines: [lat, lon], from UCERF3 and Villegas traces in the GEM Global Active Faults database (docs/EARTHQUAKE_SHAKING_ESTIMATE.md).
export const RUPTURES = {
  official18380625200000000: { where: 'from the San Francisco Peninsula to San Juan Bautista', line: [[37.700, -122.523], [37.678, -122.502], [37.624, -122.445], [37.515, -122.356], [37.423, -122.266], [37.352, -122.202], [37.317, -122.166], [37.279, -122.116], [37.222, -122.054], [37.175, -122.002], [37.158, -121.976], [37.094, -121.887], [37.058, -121.820], [37.023, -121.764], [36.987, -121.730], [36.933, -121.665], [36.905, -121.617], [36.845, -121.535]] },
  ushis92: { where: 'from near Parkfield to near Wrightwood', line: [[35.752, -120.300], [35.533, -120.087], [35.414, -119.970], [35.314, -119.866], [35.161, -119.707], [35.047, -119.558], [34.988, -119.471], [34.944, -119.403], [34.916, -119.363], [34.864, -119.210], [34.829, -119.030], [34.808, -118.890], [34.807, -118.888], [34.773, -118.767], [34.698, -118.509], [34.548, -118.104], [34.403, -117.754], [34.360, -117.652]] },
  ushis161: { where: 'from Owens Lake to just north of Big Pine', line: [[36.308, -117.965], [36.505, -118.020], [36.552, -118.043], [36.636, -118.070], [36.694, -118.083], [36.774, -118.119], [36.851, -118.160], [36.931, -118.197], [37.234, -118.329]] },
  cdmg18920224072000000: { where: 'along the Laguna Salada fault', line: [[32.707, -115.916], [32.664, -115.907], [32.640, -115.877], [32.600, -115.791], [32.579, -115.750], [32.563, -115.719], [32.536, -115.678], [32.507, -115.642], [32.495, -115.625], [32.470, -115.638]] },
};
const LINE = [6.618, .6585, -1.4546, .2785], LINE_DEPTH = 8;      // fitted to 21 official maps, M6.4-7.9, that include the mapped rupture
export const rupture = event => Object.hasOwn(RUPTURES, event?.id) ? RUPTURES[event.id] : null;

export function canEstimate(event) {
  if (rupture(event) && Number.isFinite(event.mag)) return true;
  return Boolean(event) && Number.isFinite(event.mag) && event.mag >= MIN_MAG && event.mag < MAX_MAG && Number.isFinite(event.lat) && Number.isFinite(event.lon);
}
export const depthKnown = event => Number.isFinite(event.depth) && event.depth > 0;
const depthUsed = event => Math.min(25, Math.max(2, depthKnown(event) ? event.depth : ASSUMED_DEPTH));

// Modified Mercalli intensity at a distance along the ground from the epicenter, or from the broken fault when that is known.
export function intensityAt(event, km) {
  if (rupture(event)) {
    const r = Math.hypot(km, LINE_DEPTH);
    return Math.min(10, Math.max(1, LINE[0] + LINE[1] * (event.mag - 7) + LINE[2] * Math.log(r / 20) + LINE[3] * r / 100));
  }
  const m = event.mag - 5, r = Math.hypot(km, depthUsed(event)), l = Math.log(Math.hypot(r, NEAR[0] * Math.exp(NEAR[1] * m)));
  return Math.min(10, Math.max(1, C[0] + C[1] * m + C[2] * m * m + C[3] * l + C[4] * m * l + C[5] * r / 100));
}
// How far from the epicenter an intensity reaches: 0 when it is not reached at all, at most MAX_KM.
export function reachKm(event, mmi) {
  if (intensityAt(event, 0) < mmi) return 0;
  if (intensityAt(event, MAX_KM) >= mmi) return MAX_KM;
  let a = 0, b = MAX_KM;
  for (let i = 0; i < 40; i++) { const c = (a + b) / 2; if (intensityAt(event, c) >= mmi) a = c; else b = c; }
  return a;
}
// USGS ShakeMap intensity colors, I to X.
const SCALE = [[255, 255, 255], [191, 204, 255], [160, 230, 255], [128, 255, 255], [122, 255, 147], [255, 255, 0], [255, 200, 0], [255, 145, 0], [255, 0, 0], [200, 0, 0]];
export function mmiColor(mmi) {
  const x = Math.min(9, Math.max(0, mmi - 1)), i = Math.min(8, Math.floor(x));
  return SCALE[i].map((v, k) => Math.round(v + (SCALE[i + 1][k] - v) * (x - i)));
}
// The other way round: the intensity a USGS map color stands for, or null when it is not on the scale (a drawn line, a label).
export function mmiFromColor(r, g, b) {
  let best = 14, mmi = null;
  for (let i = 0; i < 9; i++) {
    const a = SCALE[i], d = SCALE[i + 1].map((v, k) => v - a[k]), p = [r - a[0], g - a[1], b - a[2]];
    const s = Math.min(1, Math.max(0, (p[0] * d[0] + p[1] * d[1] + p[2] * d[2]) / (d[0] ** 2 + d[1] ** 2 + d[2] ** 2)));
    const off = Math.hypot(p[0] - s * d[0], p[1] - s * d[1], p[2] - s * d[2]);
    if (off < best) { best = off; mmi = i + 1 + s; }
  }
  return mmi;
}
export const romanMMI = mmi => ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'][Math.min(10, Math.max(1, Math.round(mmi)))];
export const shakingWord = mmi => ['', 'Not felt', 'Weak', 'Weak', 'Light', 'Moderate', 'Strong', 'Very strong', 'Severe', 'Violent', 'Extreme'][Math.min(10, Math.max(1, Math.round(mmi)))];
export function kmBetween(aLat, aLon, bLat, bLon) {
  const h = Math.sin((bLat - aLat) * RAD / 2) ** 2 + Math.cos(aLat * RAD) * Math.cos(bLat * RAD) * Math.sin((bLon - aLon) * RAD / 2) ** 2;
  return 2 * EARTH * Math.asin(Math.sqrt(h));
}
// Distance from what broke: the fault line when known, otherwise the epicenter.
export function kmFrom(event, lat, lon) {
  const line = rupture(event)?.line;
  if (!line) return kmBetween(event.lat, event.lon, lat, lon);
  const k = EARTH * RAD, c = Math.cos(lat * RAD); let best = Infinity;
  for (let i = 1; i < line.length; i++) {
    const ax = (line[i - 1][1] - lon) * c * k, ay = (line[i - 1][0] - lat) * k, dx = (line[i][1] - line[i - 1][1]) * c * k, dy = (line[i][0] - line[i - 1][0]) * k;
    const t = Math.min(1, Math.max(0, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
    best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
  }
  return best;
}
// What the map draws: the outer edge and its bounds.
// A rectangle, as USGS frames its own maps; its corners reach about as far as the edge.
const FRAME = .75;
export function estimateShaking(event) {
  if (!canEstimate(event)) return null;
  const line = rupture(event)?.line;
  if (line) {
    const lats = line.map(p => p[0]), lons = line.map(p => p[1]), pad = 150 / (EARTH * RAD), south = Math.min(...lats) - pad, north = Math.max(...lats) + pad, wide = pad / Math.cos((south + north) / 2 * RAD);
    return { peak: intensityAt(event, 0), edge: MAX_KM, assumedDepth: false, bounds: [[south, Math.min(...lons) - wide], [north, Math.max(...lons) + wide]] };
  }
  const edge = reachKm(event, WEAK), dLat = edge * FRAME / (EARTH * RAD), dLon = dLat / Math.cos(event.lat * RAD);
  return { peak: intensityAt(event, 0), edge, assumedDepth: !depthKnown(event), bounds: [[event.lat - dLat, event.lon - dLon], [event.lat + dLat, event.lon + dLon]] };
}
// The estimate as a Web Mercator picture.
export function paintEstimate(event, est, size = 420) {
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = size;
  const g = canvas.getContext('2d'), img = g.createImageData(size, size), [[south, west], [north, east]] = est.bounds;
  const merc = lat => Math.log(Math.tan(Math.PI / 4 + lat * RAD / 2)), top = merc(north), span = top - merc(south);
  for (let y = 0; y < size; y++) {
    const lat = (2 * Math.atan(Math.exp(top - (y + .5) / size * span)) - Math.PI / 2) / RAD;
    for (let x = 0; x < size; x++) {
      const km = kmFrom(event, lat, west + (x + .5) / size * (east - west));
      const i = (y * size + x) * 4, [r, gr, b] = mmiColor(intensityAt(event, km));
      img.data[i] = r; img.data[i + 1] = gr; img.data[i + 2] = b; img.data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  return canvas;
}
