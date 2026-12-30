/* Estimated shaking for quakes without an official USGS ShakeMap: rings around the epicenter, nothing more.
   Shape of the equation: Allen, Wald & Worden (2012), J. Seismology 16, 409-433. Coefficients: fitted to 124 official
   California-region ShakeMaps, M4.0-7.9, out to 250 km (docs/EARTHQUAKE_SHAKING_ESTIMATE.md).
   It knows magnitude, depth and distance. It does not know the fault that broke, the ground type or any reading. */
export const MIN_MAG = 4, MAX_MAG = 7;      // below: not tested. From 7: the broken fault is far too long for rings around a point.
export const MAX_KM = 250, WEAK = 2, ASSUMED_DEPTH = 8;
const C = [8.5106, 2.0992, -.0679, -1.3716, -.1886, .3898], NEAR = [6, .4];
const RAD = Math.PI / 180, EARTH = 6371;

export function canEstimate(event) {
  return Boolean(event) && Number.isFinite(event.mag) && event.mag >= MIN_MAG && event.mag < MAX_MAG && Number.isFinite(event.lat) && Number.isFinite(event.lon);
}
export const depthKnown = event => Number.isFinite(event.depth) && event.depth > 0;
const depthUsed = event => Math.min(25, Math.max(2, depthKnown(event) ? event.depth : ASSUMED_DEPTH));

// Modified Mercalli intensity at a distance along the ground from the epicenter.
export function intensityAt(event, km) {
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
// What the map draws: the outer edge, its bounds, and a ring for each whole intensity from III up.
export function estimateShaking(event) {
  if (!canEstimate(event)) return null;
  const edge = reachKm(event, WEAK), dLat = edge / (EARTH * RAD), dLon = dLat / Math.cos((Math.abs(event.lat) + dLat) * RAD), rings = [];
  for (let mmi = 3; mmi <= 9; mmi++) { const km = reachKm(event, mmi); if (km >= 1 && km < MAX_KM) rings.push({ mmi, km }); }
  return { peak: intensityAt(event, 0), edge, rings, assumedDepth: !depthKnown(event), bounds: [[event.lat - dLat, event.lon - dLon], [event.lat + dLat, event.lon + dLon]] };
}
// The estimate as a Web Mercator picture, clear outside the edge.
export function paintEstimate(event, est, size = 420) {
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = size;
  const g = canvas.getContext('2d'), img = g.createImageData(size, size), [[south, west], [north, east]] = est.bounds;
  const merc = lat => Math.log(Math.tan(Math.PI / 4 + lat * RAD / 2)), top = merc(north), span = top - merc(south);
  for (let y = 0; y < size; y++) {
    const lat = (2 * Math.atan(Math.exp(top - (y + .5) / size * span)) - Math.PI / 2) / RAD;
    for (let x = 0; x < size; x++) {
      const km = kmBetween(event.lat, event.lon, lat, west + (x + .5) / size * (east - west));
      if (km >= est.edge) continue;
      const i = (y * size + x) * 4, [r, gr, b] = mmiColor(intensityAt(event, km));
      img.data[i] = r; img.data[i + 1] = gr; img.data[i + 2] = b; img.data[i + 3] = 255 * Math.min(1, (1 - km / est.edge) / .2);
    }
  }
  g.putImageData(img, 0, 0);
  return canvas;
}
