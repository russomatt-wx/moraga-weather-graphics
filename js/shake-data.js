/* The two files behind our shaking maps, loaded the first time a map is opened.
   shaking-ground.png: ground stiffness (Vs30) from the official USGS ShakeMap grids, one pixel per 1/60 degree, 32 steps from 150 to 1000 m/s.
   shaking-reports.json: what people reported, from NOAA's intensity database (1638-1985) and USGS Did You Feel It. */
import { WATER_VS } from './shake-estimate.js?v=4';
const DATA = new URL('../earthquakes-data/', import.meta.url), V = '?v=1', NORTH = 43, WEST = -126.5, STEP = 60;
let ready = null;
async function load() {
  const [json, img] = await Promise.all([
    fetch(new URL('shaking-reports.json' + V, DATA)).then(r => { if (!r.ok) throw new Error('reports ' + r.status); return r.json(); }),
    new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('ground')); i.src = new URL('shaking-ground.png' + V, DATA); }),
  ]);
  const w = img.naturalWidth, h = img.naturalHeight, c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0);
  const px = g.getImageData(0, 0, w, h).data, step = new Uint8Array(w * h); for (let i = 0; i < step.length; i++) step[i] = Math.round(px[i * 4] / 8);
  c.width = c.height = 0;
  return { reports: id => Object.hasOwn(json.reports, id) ? json.reports[id] : [], ground: groundFrom(step, w, h) };
}
// Blends between neighbouring cells; outside the grid it is treated like open water, as USGS does.
export function groundFrom(step, w, h) {
  const per = Math.log(1000 / 150) / 31;
  return (lat, lon) => {
    const x = (lon - WEST) * STEP, y = (NORTH - lat) * STEP; if (!(x >= 0 && y >= 0 && x < w - 1 && y < h - 1)) return WATER_VS;
    const i = x | 0, j = y | 0, u = x - i, v = y - j, k = j * w + i;
    return 150 * Math.exp(per * ((step[k] * (1 - u) + step[k + 1] * u) * (1 - v) + (step[k + w] * (1 - u) + step[k + w + 1] * u) * v));
  };
}
export function loadShakingData() { return ready ||= load().catch(e => { ready = null; throw e; }); }
