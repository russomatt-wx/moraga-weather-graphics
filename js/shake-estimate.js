/* Shaking for quakes without an official USGS ShakeMap. Method, tests and sources: docs/EARTHQUAKE_SHAKING_ESTIMATE.md
   1. A curve: magnitude, depth, distance and how soft the ground is.
   2. What people reported at the time pulls the curve up or down, most of all near each report. */
export const MIN_MAG = 4, MAX_MAG = 7;      // below: not tested. From 7 the broken fault is too long to treat as a point: js/shake-history.js
export const MAX_KM = 250, WEAK = 2, ASSUMED_DEPTH = 8;
const C = [9.3433, 2.704, .1944, -1.6435, -.39, .7573], NEAR = [6, .5], GROUND = -.3853, DEEP = .2294;
const RAD = Math.PI / 180, EARTH = 6371;
export const REFERENCE_VS = 450, WATER_VS = 600;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

export function canEstimate(event) {
  return Boolean(event) && Number.isFinite(event.mag) && event.mag >= MIN_MAG && event.mag < MAX_MAG && Number.isFinite(event.lat) && Number.isFinite(event.lon);
}
export const depthKnown = event => Number.isFinite(event.depth) && event.depth > 0;
const depthUsed = event => clamp(depthKnown(event) ? event.depth : ASSUMED_DEPTH, 2, 25);
export const softness = vs => Math.log(clamp(vs, 180, 900) / REFERENCE_VS);

// Modified Mercalli intensity at a distance along the ground from the epicenter, held level where the fitted curve bottoms out. vs: ground stiffness in m/s, lower is softer.
export function intensityAt(event, km, vs = REFERENCE_VS) {
  const m = event.mag - 5, h = depthUsed(event), r = Math.min(Math.hypot(km, h), 100 * -(C[3] + C[4] * m) / C[5]), l = Math.log(Math.hypot(r, NEAR[0] * Math.exp(NEAR[1] * m)));
  return clamp(C[0] + C[1] * m + C[2] * m * m + C[3] * l + C[4] * m * l + C[5] * r / 100 + GROUND * softness(vs) + DEEP * (h - 8) / 10, 1, 10);
}

/* Reports. TAU: how far a whole quake can sit from the curve. PHI: how far one area can, fading over REACH km. Both from quakes left out of the fit.
   Report: [lat, lon, intensity, spread of one report]. */
const TAU = .45, PHI = .4, REACH = 30, SPOT = .35, EDGE_SD = .8, EDGE = 2.1;
const phiCdf = x => { const t = 1 / (1 + .2316419 * Math.abs(x)), p = Math.exp(-x * x / 2) / 2.5066283 * t * (.31938153 + t * (-.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429)))); return x >= 0 ? 1 - p : p; };
// Towns that felt nothing did not write in, so where shaking was weak the reports that exist read high. By how much:
export function reportBias(mmi) { const z = (EDGE - mmi) / EDGE_SD; return EDGE_SD * Math.exp(-z * z / 2) / 2.5066283 / Math.max(1 - phiCdf(z), 1e-3); }
function cholesky(A) {
  const n = A.length, L = A.map(() => new Float64Array(n));
  for (let i = 0; i < n; i++) for (let j = 0; j <= i; j++) {
    let s = A[i][j]; for (let k = 0; k < j; k++) s -= L[i][k] * L[j][k];
    L[i][j] = i === j ? Math.sqrt(s) : s / L[j][j];
  }
  return L;
}
const forward = (L, b) => { const y = new Float64Array(b.length); for (let i = 0; i < y.length; i++) { let s = b[i]; for (let k = 0; k < i; k++) s -= L[i][k] * y[k]; y[i] = s / L[i][i]; } return y; };
const solve = (L, b) => { const x = forward(L, b); for (let i = x.length - 1; i >= 0; i--) { let s = x[i]; for (let k = i + 1; k < x.length; k++) s -= L[k][i] * x[k]; x[i] = s / L[i][i]; } return x; };
/* curve(lat, lon) is the intensity before reports. Returns shift(lat, lon), its sd(lat, lon), the whole-quake shift and how well the curve fits the reports (log). */
export function learn(curve, reports) {
  const n = reports?.length || 0;
  if (!n) return { shift: () => 0, sd: () => Math.hypot(TAU, PHI), all: 0, fit: 0, n: 0 };
  const lat0 = reports[0][0], kx = EARTH * RAD * Math.cos(lat0 * RAD), ky = EARTH * RAD, X = reports.map(r => r[1] * kx), Y = reports.map(r => r[0] * ky);
  const cov = (x, y, j) => TAU * TAU + PHI * PHI * Math.exp(-Math.hypot(x - X[j], y - Y[j]) / REACH);
  const K = reports.map((r, i) => reports.map((q, j) => cov(X[i], Y[i], j))), L = cholesky(K.map((row, i) => row.map((v, j) => v + (i === j ? reports[i][3] ** 2 : 0))));
  const base = reports.map(r => curve(r[0], r[1])); let mu = base.slice(), w, r;
  for (let k = 0; k < 6; k++) {
    r = reports.map((q, i) => q[2] - reportBias(clamp(mu[i], 1, 10)) - base[i]); w = solve(L, r);
    mu = mu.map((m, i) => { let s = 0; for (let j = 0; j < n; j++) s += K[i][j] * w[j]; return .5 * m + .5 * (base[i] + s); });
  }
  const z = forward(L, r); let fit = 0; for (let i = 0; i < n; i++) fit -= z[i] * z[i] / 2 + Math.log(L[i][i]);
  return {
    n, fit, all: TAU * TAU * w.reduce((a, b) => a + b, 0),
    shift(lat, lon) { const x = lon * kx, y = lat * ky; let s = 0; for (let j = 0; j < n; j++) s += cov(x, y, j) * w[j]; return s; },
    sd(lat, lon) { const x = lon * kx, y = lat * ky, v = forward(L, X.map((_, j) => cov(x, y, j))); let s = TAU * TAU + PHI * PHI; for (const q of v) s -= q * q; return Math.sqrt(Math.max(0, s)); },
  };
}
// The 80% range around a value: what is still unknown about the area, plus how much single spots differ.
export const spread = sd => 1.2816 * Math.hypot(sd, SPOT);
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
// USGS's expected damage at each intensity.
export const damageWord = mmi => ['', 'No damage', 'No damage', 'No damage', 'No damage', 'Very light damage', 'Light damage', 'Moderate damage', 'Moderate to heavy damage', 'Heavy damage', 'Very heavy damage'][Math.min(10, Math.max(1, Math.round(mmi)))];
// What people notice: the Modified Mercalli descriptions (USGS; Richter 1958; the last from the European scale), shortened.
const FEEL = ['', 'Not felt', 'Barely noticed indoors', 'Like a passing truck', 'Like a heavy truck hitting the building', 'Everyone notices, many wake', 'Frightening, furniture moves', 'Hard to stand', 'Hard to steer a car', 'General panic', 'Throws people to the ground'];
export const feelsLike = mmi => FEEL[Math.min(10, Math.max(1, Math.round(mmi)))];
export const shakingWord = mmi => ['', 'Not felt', 'Weak', 'Weak', 'Light', 'Moderate', 'Strong', 'Very strong', 'Severe', 'Violent', 'Extreme'][Math.min(10, Math.max(1, Math.round(mmi)))];
export function kmBetween(aLat, aLon, bLat, bLon) {
  const h = Math.sin((bLat - aLat) * RAD / 2) ** 2 + Math.cos(aLat * RAD) * Math.cos(bLat * RAD) * Math.sin((bLon - aLon) * RAD / 2) ** 2;
  return 2 * EARTH * Math.asin(Math.sqrt(h));
}
// What the map draws. ground(lat, lon) gives stiffness; reports may be empty. A rectangle, as USGS frames its own maps, out to where shaking gets weak.
const FRAME = .75;
export function estimateShaking(event, reports = [], ground = () => REFERENCE_VS) {
  if (!canEstimate(event)) return null;
  const km = (lat, lon) => kmBetween(event.lat, event.lon, lat, lon), curve = (lat, lon) => intensityAt(event, km(lat, lon), ground(lat, lon)), known = learn(curve, reports);
  let edge = 20; while (edge < MAX_KM && intensityAt(event, edge) + known.all >= WEAK) edge += 5;
  const dLat = edge * FRAME / (EARTH * RAD), dLon = dLat / Math.cos(event.lat * RAD), bounds = [[event.lat - dLat, event.lon - dLon], [event.lat + dLat, event.lon + dLon]];
  const mix = (lat, lon, shift) => clamp(curve(lat, lon) + shift, 1, 10);
  return {
    bounds, edge, reports: known.n, paint: paintable(bounds, known.shift, mix),
    at(lat, lon) { const d = km(lat, lon), mmi = mix(lat, lon, known.shift(lat, lon)), s = spread(known.sd(lat, lon)); return { mmi, low: clamp(mmi - s, 1, 10), high: clamp(mmi + s, 1, 10), km: d, far: d > MAX_KM }; },
  };
}
// The reports' pull changes slowly, so for the picture it is worked out on a coarse grid and blended between.
export function paintable(bounds, shift, mix, n = 48) {
  const [[s, w], [t, e]] = bounds; let G = null;
  return (lat, lon) => {
    G ||= Array.from({ length: n + 1 }, (_, j) => Float64Array.from({ length: n + 1 }, (_, i) => shift(s + (t - s) * j / n, w + (e - w) * i / n)));
    const x = clamp((lon - w) / (e - w) * n, 0, n - 1e-9), y = clamp((lat - s) / (t - s) * n, 0, n - 1e-9), i = x | 0, j = y | 0, u = x - i, v = y - j;
    return mix(lat, lon, (G[j][i] * (1 - u) + G[j][i + 1] * u) * (1 - v) + (G[j + 1][i] * (1 - u) + G[j + 1][i + 1] * u) * v);
  };
}
// Any shaking map as a Web Mercator picture. `at(lat, lon)` gives an intensity, or null where there is none.
// Colors fade out toward the weakest shaking found along the frame, so the map ends where the shaking does and not in a box.
export function paintShaking(bounds, at, size = 420) {
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = size;
  const g = canvas.getContext('2d'), img = g.createImageData(size, size), [[south, west], [north, east]] = bounds, seen = new Float32Array(size * size);
  const merc = lat => Math.log(Math.tan(Math.PI / 4 + lat * RAD / 2)), top = merc(north), span = top - merc(south);
  for (let y = 0; y < size; y++) {
    const lat = (2 * Math.atan(Math.exp(top - (y + .5) / size * span)) - Math.PI / 2) / RAD;
    for (let x = 0; x < size; x++) seen[y * size + x] = at(lat, west + (x + .5) / size * (east - west)) ?? NaN;
  }
  const cut = fadeFrom(seen, size);
  for (let k = 0; k < seen.length; k++) {
    if (!Number.isFinite(seen[k])) continue;
    const t = clamp((seen[k] - cut) / .7, 0, 1), i = k * 4, [r, gr, b] = mmiColor(seen[k]);
    img.data[i] = r; img.data[i + 1] = gr; img.data[i + 2] = b; img.data[i + 3] = 255 * t * t * (3 - 2 * t);
  }
  g.putImageData(img, 0, 0);
  return canvas;
}
export function fadeFrom(seen, size) {
  const rim = [], all = size * (size - 1);
  for (let i = 0; i < size; i++) rim.push(seen[i], seen[all + i], seen[i * size], seen[i * size + size - 1]);
  const v = rim.filter(Number.isFinite).sort((a, b) => a - b);
  return v.length ? v[Math.floor(.9 * (v.length - 1))] : seen.reduce((m, x) => x < m ? x : m, 10);     // nothing at the rim: a drawn outline
}
