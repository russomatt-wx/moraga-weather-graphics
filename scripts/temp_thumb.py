"""Small Bay Area temperature preview for the Local page's map card.

Reads the map's RTMA grid (map-data/norcal_temp.json, written by temp_map.py just before this runs) and writes
  map-data/temp_thumb.png   the Bay Area crop, colored with the map's temperature palette (ocean transparent)
  map-data/temp_thumb.json  the crop's bounds and a few city temperatures for the labels drawn over it
so the Local page can show a live preview without downloading the full 3 MB grid.
"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image

# Same anchors as TEMP_ST in js/map.js (°F, hex): keep the two in step.
TEMP_ST = [(-40, '#FCF1F8'), (-20, '#F5D7E9'), (-10, '#D9B9E5'), (0, '#A99BE8'), (10, '#806FD1'), (20, '#6484DF'),
           (30, '#477FE0'), (40, '#28B8DB'), (50, '#24C96B'), (55, '#39D65D'), (60, '#F0DC32'), (70, '#F5A52E'),
           (80, '#ED6332'), (90, '#DF303D'), (100, '#C92D49'), (110, '#BD258D'), (120, '#A922B8'), (130, '#8E1CA5'),
           (150, '#5A1270')]
S, W, N, E = 37.20, -123.00, 38.10, -121.30   # crop (about 3:2 on screen at this latitude)
OUT_W, OUT_H = 720, 480
SS = 2   # supersampled, then reduced, so the coastline is smooth
CITIES = [("San Francisco", 37.7749, -122.4194), ("Oakland", 37.8044, -122.2712),
          ("Moraga", 37.8349, -122.1297), ("San Jose", 37.3382, -121.8863)]


def palette(v):
    xs = np.array([a for a, _ in TEMP_ST], float)
    rgb = np.array([[int(h[i:i + 2], 16) for i in (1, 3, 5)] for _, h in TEMP_ST], float)
    return np.stack([np.interp(v, xs, rgb[:, c]) for c in range(3)], -1)


def main(src='map-data/norcal_temp.json', dest='map-data'):
    d = json.loads(Path(src).read_text())
    nx, ny, step = d['nx'], d['ny'], d['step']
    t = np.array(d["t"], float).reshape(ny, nx)[::-1]   # file rows run north to south; flip so row 0 = south
    t[t == d.get('missing', -9999)] = np.nan
    # Fill the grid's no-data cells from the nearest value so the fine land mask below, not the 2.5 km grid, draws the coast.
    try:
        from scipy.ndimage import distance_transform_edt
        idx = distance_transform_edt(np.isnan(t), return_distances=False, return_indices=True)
        t_filled = t[tuple(idx)]
    except ImportError:
        t_filled = t
    # Sample at output pixel centers (bilinear), north at the top.
    lon = W + (np.arange(OUT_W * SS) + .5) / (OUT_W * SS) * (E - W)
    lat = N - (np.arange(OUT_H * SS) + .5) / (OUT_H * SS) * (N - S)
    LO, LA = np.meshgrid(lon, lat)
    fx, fy = (LO - d['west']) / step, (LA - d['south']) / step
    x0, y0 = np.floor(fx).astype(int), np.floor(fy).astype(int)
    x0, y0 = np.clip(x0, 0, nx - 2), np.clip(y0, 0, ny - 2)
    ax, ay = fx - x0, fy - y0
    q = [t_filled[y0, x0], t_filled[y0, x0 + 1], t_filled[y0 + 1, x0], t_filled[y0 + 1, x0 + 1]]
    w = [(1 - ax) * (1 - ay), ax * (1 - ay), (1 - ax) * ay, ax * ay]
    num = sum(np.where(np.isnan(v), 0, v) * wi for v, wi in zip(q, w))
    den = sum(np.where(np.isnan(v), 0, wi) for v, wi in zip(q, w))
    val = np.where(den > .35, num / np.maximum(den, 1e-6), np.nan)
    try:   # the grid carries values over water too; the preview shows land only, like the map
        from global_land_mask import globe
        val = np.where(globe.is_land(LA, LO), val, np.nan)
    except ImportError:
        pass
    land = ~np.isnan(val)
    try:   # soften the land mask's 1 km steps
        from scipy.ndimage import gaussian_filter
        alpha = np.clip((gaussian_filter(land.astype(float), 2.6) - .5) * 2.4 + .5, 0, 1) * 255
    except ImportError:
        alpha = land * 255.0
    rgb = palette(np.nan_to_num(np.where(land, val, num / np.maximum(den, 1e-6)), nan=50))
    img = np.dstack([rgb, alpha]).astype(np.uint8)
    Image.fromarray(img, 'RGBA').resize((OUT_W, OUT_H), Image.LANCZOS).save(Path(dest) / 'temp_thumb.png', optimize=True)

    def at(la, lo):
        i, j = int(round((lo - d['west']) / step)), int(round((la - d['south']) / step))
        v = t[j, i] if 0 <= i < nx and 0 <= j < ny else np.nan
        return None if np.isnan(v) else round(float(v))
    meta = {'valid_utc': d.get('valid_utc'), 'source': d.get('source'), 'south': S, 'west': W, 'north': N, 'east': E,
            'cities': [{'name': n, 'lat': la, 'lon': lo, 't': at(la, lo)} for n, la, lo in CITIES]}
    (Path(dest) / 'temp_thumb.json').write_text(json.dumps(meta, separators=(',', ':')))


if __name__ == '__main__':
    main(*sys.argv[1:])
