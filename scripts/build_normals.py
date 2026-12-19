#!/usr/bin/env python3
"""Temperature normals model for the map's anomaly layer (run once; output is static).

Source: NOAA NCEI U.S. Climate Normals 1991-2020 (public domain), from the noaa-normals-pds bucket on AWS:
  - daily normal high and low for every station in and around California (several hundred stations)
  - hourly normal temperature for the first-order stations (about 30 in California), which give the shape
    of the day (how far between the low and the high each hour sits, by month)

Model, so the page can work out the normal temperature for any point and hour:
  normal high / low on day d  = a0 + a1 cos + b1 sin + a2 cos2 + b2 sin2     (two yearly harmonics)
  a0 (the yearly mean)        = alpha + beta * elevation_m + gamma * latitude + local residual
  hour h                      = low + shape[station, month, h] * (high - low)
The harmonics and residuals are spread onto a 0.1-degree grid with distance weighting; the page adds the
elevation term from its 2.5 km terrain grid, so valleys and ridges get their own normals.

Writes basemap/temp_normals.json.
"""
import csv
import io
import json
import math
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
BASE = "https://noaa-normals-pds.s3.amazonaws.com"
SOUTH, WEST, NORTH, EAST = 32.4, -124.6, 42.05, -114.0
PAD = 0.6
STEP = 0.1
CACHE = Path("/tmp/dwl-normals")


def get(path):
    CACHE.mkdir(exist_ok=True)
    f = CACHE / path.replace("/", "_")
    if f.exists():
        return f.read_text()
    with urllib.request.urlopen(BASE + "/" + path, timeout=60) as r:
        t = r.read().decode("utf-8", "replace")
    f.write_text(t)
    return t


def inventory(path):
    out = []
    for line in get(path).splitlines():
        p = line.split()
        if len(p) < 4:
            continue
        sid, la, lo, el = p[0], float(p[1]), float(p[2]), float(p[3])
        if SOUTH - PAD <= la <= NORTH + PAD and WEST - PAD <= lo <= EAST + PAD:
            out.append((sid, la, lo, el))
    return out


def rows(text):
    for r in csv.DictReader(io.StringIO(text)):
        yield {k: (v or "").strip() for k, v in r.items() if k}


def num(v):
    try:
        x = float(v)
    except (TypeError, ValueError):
        return None
    return None if x <= -7000 else x


def daily(sid):
    try:
        t = get(f"normals-daily/1991-2020/access/{sid}.csv")
    except Exception:
        return None
    hi, lo = {}, {}
    for r in rows(t):
        d = r.get("DATE", "")
        x, n = num(r.get("DLY-TMAX-NORMAL")), num(r.get("DLY-TMIN-NORMAL"))
        if d and x is not None and n is not None and d != "02-29":
            hi[d], lo[d] = x, n
    return (hi, lo) if len(hi) >= 360 else None


def hourly(sid):
    try:
        t = get(f"normals-hourly/1991-2020/access/{sid}.csv")
    except Exception:
        return None
    out = {}
    for r in rows(t):
        d, v = r.get("DATE", ""), num(r.get("HLY-TEMP-NORMAL"))
        if d and v is not None:
            out[d] = v      # "MM-DDTHH:00:00", local standard time
    return out if len(out) > 8000 else None


def doy(mmdd):
    m, d = int(mmdd[:2]), int(mmdd[3:5])
    return (np.cumsum([0, 31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31])[m - 1] + d - 1)


def harmonics(days, vals):
    w = 2 * np.pi * np.asarray(days) / 365.0
    X = np.column_stack([np.ones_like(w), np.cos(w), np.sin(w), np.cos(2 * w), np.sin(2 * w)])
    c, *_ = np.linalg.lstsq(X, np.asarray(vals), rcond=None)
    return c


def main():
    dly = inventory("normals-daily/1991-2020/doc/inventory_30yr.txt")
    hly = inventory("normals-hourly/1991-2020/doc/hly_inventory_30yr.txt")
    print("daily candidates", len(dly), "hourly candidates", len(hly))
    with ThreadPoolExecutor(16) as ex:
        dres = list(ex.map(lambda s: daily(s[0]), dly))
        hres = list(ex.map(lambda s: hourly(s[0]), hly))
    st = []
    for (sid, la, lo, el), r in zip(dly, dres):
        if r is None:
            continue
        hi, lo_ = r
        ks = sorted(hi)
        d = [doy(k) for k in ks]
        st.append({"id": sid, "lat": la, "lon": lo, "z": el, "hx": harmonics(d, [hi[k] for k in ks]),
                   "hn": harmonics(d, [lo_[k] for k in ks]), "hi": hi, "lo": lo_})
    print("stations with daily temperature normals", len(st))
    by_id = {s["id"]: s for s in st}

    # Shape of the day: hour h sits at (T_h - low) / (high - low), averaged by month, per hourly station.
    shapes, sh_pts = [], []
    for (sid, la, lo, el), h in zip(hly, hres):
        if h is None or sid not in by_id:
            continue
        s = by_id[sid]
        acc = np.zeros((12, 24))
        cnt = np.zeros((12, 24))
        for k, v in h.items():
            md, hh = k[:5], int(k[6:8])
            if md == "02-29" or md not in s["hi"]:
                continue
            rng = s["hi"][md] - s["lo"][md]
            if rng < 2:
                continue
            m = int(md[:2]) - 1
            acc[m, hh] += (v - s["lo"][md]) / rng
            cnt[m, hh] += 1
        if cnt.min() == 0:
            continue
        shapes.append(np.round(acc / cnt * 1000).astype(int).tolist())
        sh_pts.append((la, lo))
    print("hourly shape stations", len(shapes))

    # Yearly mean against elevation and latitude, fitted across all stations.
    A = np.array([[1, s["z"], s["lat"]] for s in st])
    fit = {}
    for key in ("hx", "hn"):
        y = np.array([s[key][0] for s in st])
        c, *_ = np.linalg.lstsq(A, y, rcond=None)
        fit[key] = c
        for s, r in zip(st, y - A @ c):
            s[key + "_r"] = r
        print(key, "mean = %.2f %+.5f*z %+.3f*lat" % tuple(c), " residual sd %.2f" % float(np.std(y - A @ c)))

    # Spread onto the grid: Gaussian distance weights (25 km), nearest 10 stations.
    ny = int(round((NORTH - SOUTH) / STEP)) + 1
    nx = int(round((EAST - WEST) / STEP)) + 1
    glat = NORTH - np.arange(ny) * STEP
    glon = WEST + np.arange(nx) * STEP
    slat = np.array([s["lat"] for s in st])
    slon = np.array([s["lon"] for s in st])
    cosl = math.cos(math.radians(37))
    vals = {k: np.array([v for v in col]) for k, col in {
        "xr": [s["hx_r"] for s in st], "x1": [s["hx"][1] for s in st], "x2": [s["hx"][2] for s in st],
        "x3": [s["hx"][3] for s in st], "x4": [s["hx"][4] for s in st],
        "nr": [s["hn_r"] for s in st], "n1": [s["hn"][1] for s in st], "n2": [s["hn"][2] for s in st],
        "n3": [s["hn"][3] for s in st], "n4": [s["hn"][4] for s in st]}.items()}
    grids = {k: np.zeros((ny, nx)) for k in vals}
    shp_idx = np.zeros((ny, nx), dtype=int)
    hp = np.array(sh_pts)
    for y in range(ny):
        for x in range(nx):
            dk = np.hypot((slat - glat[y]) * 111, (slon - glon[x]) * 111 * cosl)
            nn = np.argsort(dk)[:10]
            w = np.exp(-(dk[nn] / 25.0) ** 2 / 2) + 1e-6 / (1 + dk[nn])
            w /= w.sum()
            for k in vals:
                grids[k][y, x] = float(np.dot(w, vals[k][nn]))
            shp_idx[y, x] = int(np.argmin(np.hypot((hp[:, 0] - glat[y]) * 111, (hp[:, 1] - glon[x]) * 111 * cosl)))

    out = {"source": "NOAA NCEI U.S. Climate Normals 1991-2020 (daily and hourly), public domain",
           "note": "normal high/low = (alpha + beta*z_m + gamma*lat + r) + harmonics; hour = low + shape*(high-low); local standard time",
           "fit": {"x": [round(float(v), 6) for v in fit["hx"]], "n": [round(float(v), 6) for v in fit["hn"]]},
           "north": NORTH, "west": WEST, "step": STEP, "nx": nx, "ny": ny, "scale": 100,
           **{k: np.round(g * 100).astype(int).ravel().tolist() for k, g in grids.items()},
           "shape_idx": shp_idx.ravel().tolist(), "shapes": shapes}
    dest = ROOT / "basemap" / "temp_normals.json"
    dest.write_text(json.dumps(out, separators=(",", ":")))
    print("wrote", dest, dest.stat().st_size // 1024, "KB")

    # Check: rebuild each hourly station's normals from the model at its own point (with its true elevation).
    errs = []
    for (sid, la, lo, el), h in zip(hly, hres):
        if h is None or sid not in by_id:
            continue
        y = int(round((NORTH - la) / STEP))
        x = int(round((lo - WEST) / STEP))
        if not (0 <= y < ny and 0 <= x < nx):
            continue
        for k, v in list(h.items())[::37]:
            md, hh = k[:5], int(k[6:8])
            if md == "02-29":
                continue
            w = 2 * np.pi * doy(md) / 365.0
            H = np.array([math.cos(w), math.sin(w), math.cos(2 * w), math.sin(2 * w)])
            tx = fit["hx"] @ [1, el, la] + grids["xr"][y, x] + H @ [grids[q][y, x] for q in ("x1", "x2", "x3", "x4")]
            tn = fit["hn"] @ [1, el, la] + grids["nr"][y, x] + H @ [grids[q][y, x] for q in ("n1", "n2", "n3", "n4")]
            s = shapes[shp_idx[y, x]][int(md[:2]) - 1][hh] / 1000
            errs.append(tn + s * (tx - tn) - v)
    e = np.array(errs)
    print("check at hourly stations: mean error %.2f F, RMS %.2f F, 95%% within %.1f F" % (e.mean(), np.sqrt((e ** 2).mean()), np.percentile(abs(e), 95)))


if __name__ == "__main__":
    main()
