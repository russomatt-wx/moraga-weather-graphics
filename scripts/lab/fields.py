"""GFS, GEFS and ECMWF fields as numbers, from public archives: NOAA on AWS (public domain) and ECMWF open data on
Google Cloud (CC BY 4.0, credit ECMWF).

One model run becomes a small summary: for each valid time, the features a forecaster would read off the Lab's
maps (heights, 850 mb temperature, jet, moisture transport, precipitable water, sea-level pressure). The full
grids are never stored. Method notes: docs/LAB.md.
"""
import math
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta

import numpy as np

GFS = "https://noaa-gfs-bdp-pds.s3.amazonaws.com/gfs.{d:%Y%m%d}/{d:%H}/atmos/gfs.t{d:%H}z.pgrb2.{res}.f{h:03d}"
GEFS = "https://noaa-gefs-pds.s3.amazonaws.com/gefs.{d:%Y%m%d}/{d:%H}/atmos/pgrb2ap5/{kind}.t{d:%H}z.pgrb2a.0p50.f{h:03d}"
ECMWF = "https://storage.googleapis.com/ecmwf-open-data/{d:%Y%m%d}/{d:%H}z/ifs/0p25/oper/{d:%Y%m%d%H}0000-{h}h-oper-fc"
STEPS = list(range(0, 73, 3)) + list(range(78, 121, 6))
ENS_STEPS = list(range(24, 241, 24))
IVT_LEVELS = [1000, 925, 850, 700, 500, 300]  # the same six levels as the Lab's IVT map
COLUMN = "entire atmosphere (considered as a single layer)"
WANT = [("PRMSL", "mean sea level"), ("HGT", "500 mb"), ("HGT", "1000 mb"), ("TMP", "850 mb"), ("PWAT", COLUMN)] + \
       [(v, f"{p} mb") for v in ("UGRD", "VGRD", "SPFH") for p in IVT_LEVELS]
ENS_WANT = [("PRMSL", "mean sea level"), ("HGT", "500 mb"), ("TMP", "850 mb"), ("PWAT", COLUMN)]
# What drives the weather over Northern California: temperature advection, lift, divergence aloft, stability, terrain-facing wind.
DRIVER_WANT = [("HGT", "850 mb"), ("HGT", "500 mb"), ("HGT", "0C isotherm"), ("VVEL", "700 mb"), ("ABSV", "500 mb"), ("CAPE", "surface"), ("HPBL", "surface"),
               ("TMP", "2 m above ground"), ("TMP", "1000 mb"), ("TMP", "925 mb"), ("TMP", "850 mb"), ("TMP", "500 mb"), ("RH", "925 mb"), ("RH", "850 mb"), ("RH", "700 mb"),
               ("UGRD", "10 m above ground"), ("VGRD", "10 m above ground")] + [(v, f"{p} mb") for v in ("UGRD", "VGRD") for p in (925, 850, 500, 300)]
DRIVER_STEPS = list(range(0, 121, 6))
EC_NAMES = {"msl": "PRMSL", "gh": "HGT", "t": "TMP", "tcwv": "PWAT", "u": "UGRD", "v": "VGRD", "q": "SPFH"}
BOX = dict(north=65.0, south=15.0, west=-180.0, east=-100.0)
BAY = (37.8, -122.2)
POINTS = {"Bay Area": BAY, "North Coast (Eureka)": (40.8, -124.2), "Redding": (40.6, -122.4), "Sacramento": (38.6, -121.5),
          "Fresno": (36.7, -119.8), "Lake Tahoe": (39.1, -120.1), "Los Angeles": (34.0, -118.3)}
KT, IN = 1.943844, 1 / 25.4


def get(url, headers=None, tries=3):
    for k in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "DiabloWeatherLab/1.0", **(headers or {})}), timeout=60) as r:
                return r.read()
        except Exception as exc:
            if k == tries - 1 or getattr(exc, "code", None) in (403, 404):
                raise
            time.sleep(2 * (k + 1))


def exists(url):
    try:
        return bool(get(url, {"Range": "bytes=0-10"}, tries=2))
    except Exception:
        return False


def decode(blob):
    """One GRIB message cut to BOX: (values north to south, lats, lons)."""
    import eccodes as ec
    h = ec.codes_new_from_message(blob)
    try:
        ny, nx = ec.codes_get(h, "Nj"), ec.codes_get(h, "Ni")
        la0, lo0 = ec.codes_get(h, "latitudeOfFirstGridPointInDegrees"), ec.codes_get(h, "longitudeOfFirstGridPointInDegrees")
        d = ec.codes_get(h, "iDirectionIncrementInDegrees")
        if la0 != 90 or ec.codes_get(h, "jScansPositively"):
            raise ValueError("unexpected grid orientation")
        v = ec.codes_get_values(h).reshape(ny, nx)
    finally:
        ec.codes_release(h)
    lats, lons = la0 - d * np.arange(ny), lo0 + d * np.arange(nx)
    lons = np.where(lons >= 180, lons - 360, lons)
    order = np.argsort(lons)
    lons, v = lons[order], v[:, order]
    j, i = (lats <= BOX["north"]) & (lats >= BOX["south"]), (lons >= BOX["west"]) & (lons <= BOX["east"])
    return v[j][:, i], lats[j], lons[i]


def load(url, want):
    """The wanted fields of one file, by byte range: {(variable, level): grid}, lats, lons."""
    lines = [x.split(":") for x in get(url + ".idx").decode().strip().split("\n")]
    out, lats, lons = {}, None, None
    for k, x in enumerate(lines):
        key = (x[3], x[4])
        if key not in want or key in out:
            continue
        end = int(lines[k + 1][1]) - 1 if k + 1 < len(lines) else ""
        out[key], lats, lons = decode(get(url, {"Range": f"bytes={x[1]}-{end}"}))
    missing = [w for w in want if w not in out]
    if missing:
        raise ValueError(f"missing fields {missing}")
    sane(out)
    return out, lats, lons


def sane(out):
    for (v, _), g in out.items():
        lo, hi = {"PRMSL": (85000, 110000), "HGT": (-1500, 8000), "TMP": (190, 330), "PWAT": (0, 100), "SPFH": (-0.001, 0.04), "CAPE": (0, 12000), "HPBL": (0, 9000)}.get(v, (-150, 150))
        if not np.isfinite(g).all() or g.min() < lo or g.max() > hi:
            raise ValueError(f"{v} out of range")


# ---- places -------------------------------------------------------------------------------------------------------
def miles(a, b):
    p1, p2, dl = math.radians(a[0]), math.radians(b[0]), math.radians(b[1] - a[1])
    return 3958.8 * 2 * math.asin(math.sqrt(math.sin((p2 - p1) / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2))


def compass(deg):
    return ["north", "northeast", "east", "southeast", "south", "southwest", "west", "northwest"][int((deg % 360) / 45 + 0.5) % 8]


def place(lat, lon):
    """Coordinates, and where that is from San Francisco."""
    lat, lon = float(lat), float(lon)
    p1, p2, dl = math.radians(BAY[0]), math.radians(lat), math.radians(lon - BAY[1])
    b = math.degrees(math.atan2(math.sin(dl) * math.cos(p2), math.cos(p1) * math.sin(p2) - math.sin(p1) * math.cos(p2) * math.cos(dl)))
    m = miles(BAY, (lat, lon))
    return {"lat": round(lat, 1), "lon": round(lon, 1), "where": "over the Bay Area" if m < 75 else f"about {int(round(m, -1 if m < 300 else -2))} miles {compass(b)} of San Francisco"}


def from_dir(u, v):
    return (math.degrees(math.atan2(-u, -v)) + 360) % 360


def at(g, lats, lons, p):
    """Bilinear value at a point."""
    d = lons[1] - lons[0]
    y, x = (lats[0] - p[0]) / d, (p[1] - lons[0]) / d
    j, i = int(y), int(x)
    a, b = y - j, x - i
    return float(g[j, i] * (1 - a) * (1 - b) + g[j, i + 1] * (1 - a) * b + g[j + 1, i] * a * (1 - b) + g[j + 1, i + 1] * a * b)


def peak(g, lats, lons, south, north, west, east):
    j, i = np.where((lats >= south) & (lats <= north))[0], np.where((lons >= west) & (lons <= east))[0]
    s = g[np.ix_(j, i)]
    a, b = np.unravel_index(np.argmax(s), s.shape)
    return float(s[a, b]), place(lats[j[a]], lons[i[b]])


def centers(g, lats, lons, low, reach_deg, depth, region=(22, 62, -172, -106)):
    """Closed lows or highs: the extreme point within reach_deg, at least `depth` beyond the mean of the ring around it."""
    d, s, out = lons[1] - lons[0], (g if low else -g), []
    for j in range(len(lats)):
        for i in range(len(lons)):
            if not (region[0] <= lats[j] <= region[1] and region[2] <= lons[i] <= region[3]):
                continue
            rj, ri = int(reach_deg / d), int(reach_deg / d / math.cos(math.radians(lats[j])))
            j0, i0 = max(j - rj, 0), max(i - ri, 0)
            w = s[j0:j + rj + 1, i0:i + ri + 1]
            if s[j, i] > w.min() or np.argmin(w) != (j - j0) * w.shape[1] + (i - i0):
                continue
            ring = np.concatenate([w[0], w[-1], w[:, 0], w[:, -1]])
            if ring.mean() - s[j, i] >= depth and ring.min() > s[j, i]:
                out.append((float(ring.mean() - s[j, i]), float(g[j, i]), place(lats[j], lons[i])))
    return sorted(out, key=lambda x: -x[0])


def wave_axes(z, lats, lons):
    """Trough and ridge longitudes at 35-45N: turning points of the smoothed height along the belt, 3+ dam from their neighbours."""
    band = z[(lats >= 35) & (lats <= 45)].mean(0) / 10
    n = max(1, int(round(5 / (lons[1] - lons[0]))))
    s = np.convolve(np.pad(band, n // 2, mode="edge"), np.ones(n) / n, "valid")[:len(band)]
    k = [0] + [i for i in range(1, len(s) - 1) if (s[i] - s[i - 1]) * (s[i + 1] - s[i]) < 0] + [len(s) - 1]
    out = {"troughs": [], "ridges": []}
    for a, i, b in zip(k, k[1:], k[2:]):
        size = min(abs(s[i] - s[a]), abs(s[i] - s[b]))
        if size >= 3 and -172 <= lons[i] <= -106:
            out["troughs" if s[i] < s[a] else "ridges"].append({"lon": round(float(lons[i]), 1), "size_dam": round(float(size)), "where": place(40, lons[i])["where"]})
    return out


def plume(ivt, lats, lons, seed_box, threshold=250):
    """The connected area of IVT >= threshold that reaches the seed box: its length and mean width in miles."""
    from collections import deque
    on, seen = ivt >= threshold, np.zeros(ivt.shape, bool)
    j, i = np.where(on & (lats[:, None] >= seed_box[0]) & (lats[:, None] <= seed_box[1]) & (lons[None, :] >= seed_box[2]) & (lons[None, :] <= seed_box[3]))
    if not len(j):
        return None
    q = deque(zip(j.tolist(), i.tolist()))
    for c in q:
        seen[c] = True
    while q:
        a, b = q.popleft()
        for y, x in ((a + 1, b), (a - 1, b), (a, b + 1), (a, b - 1)):
            if 0 <= y < on.shape[0] and 0 <= x < on.shape[1] and on[y, x] and not seen[y, x]:
                seen[y, x] = True
                q.append((y, x))
    J, I = np.where(seen)
    d = 69.1 * (lons[1] - lons[0])
    # Farthest pair, from the outline only.
    e = [(lats[a], lons[b]) for a, b in zip(J, I) if not (0 < a < on.shape[0] - 1 and 0 < b < on.shape[1] - 1 and seen[a - 1, b] and seen[a + 1, b] and seen[a, b - 1] and seen[a, b + 1])]
    y, x = np.radians(np.array(e).T)
    c = np.sin(y)[:, None] * np.sin(y) + np.cos(y)[:, None] * np.cos(y) * np.cos(x[:, None] - x)
    length = 3958.8 * float(np.arccos(np.clip(c, -1, 1)).max())
    area = float((d * d * np.cos(np.radians(lats[J]))).sum())
    return {"length_miles": int(round(length, -1)), "mean_width_miles": int(round(area / max(length, d), -1)), "reaches_map_edge": bool(J.min() == 0 or I.min() == 0 or J.max() == on.shape[0] - 1 or I.max() == on.shape[1] - 1)}


# ---- one valid time ------------------------------------------------------------------------------------------------
def moisture_flux(f):
    p = np.array(sorted(IVT_LEVELS), float)
    q, u, v = (np.stack([f[(n, f"{int(k)} mb")] for k in p]) for n in ("SPFH", "UGRD", "VGRD"))
    trap = lambda y: ((y[1:] + y[:-1]) / 2 * np.diff(p * 100)[:, None, None]).sum(0) / 9.80665
    return trap(q * u), trap(q * v)


def coast_axis(ivt, lats, lons):
    """Where the plume crosses the West Coast: the latitude of the strongest IVT on 124W, 32-50N. None when it is under 250."""
    j = np.where((lats >= 32) & (lats <= 50))[0]
    c = ivt[j, np.argmin(abs(lons + 124))]
    return round(float(lats[j[np.argmax(c)]]), 1) if c.max() >= 250 else None


def drivers(f, lats, lons):
    """Why the weather changes: signs and sizes of the processes over Northern California, from one GFS file."""
    a, d = 6.371e6, math.radians(lons[1] - lons[0])
    dx, dy = a * np.cos(np.radians(lats))[:, None] * d, a * d
    ddx, ddy = lambda g: np.gradient(g, axis=1) / dx, lambda g: -np.gradient(g, axis=0) / dy
    w = lambda p: (f[("UGRD", p)], f[("VGRD", p)])
    box = lambda g: float(g[np.ix_((lats >= 36.5) & (lats <= 40), (lons >= -125) & (lons <= -121))].mean())
    val = lambda g, p=BAY: at(g, lats, lons, p)
    T = {k: f[("TMP", k)] for k in ("2 m above ground", "1000 mb", "925 mb", "850 mb", "500 mb")}
    (u8, v8), (u5, v5), (u3, v3), (u1, v1) = w("850 mb"), w("500 mb"), w("300 mb"), w("10 m above ground")
    vort, sac = f[("ABSV", "500 mb")], POINTS["Sacramento"]
    bu, bv = val(u8), val(v8)
    # The coastal hills and the Sierra run northwest to southeast, so wind from about 235 degrees meets them head on.
    up = -(bu * math.sin(math.radians(235)) + bv * math.cos(math.radians(235))) * KT
    o = {"temp_advection_850_c_per_6h": round(box(-(u8 * ddx(T["850 mb"]) + v8 * ddy(T["850 mb"]))) * 21600, 1),
         "vertical_motion_700_pa_s": round(box(f[("VVEL", "700 mb")]), 2), "divergence_300_per_1e5s": round(box(ddx(u3) + ddy(v3)) * 1e5, 1),
         "vorticity_advection_500_1e9": round(box(-(u5 * ddx(vort) + v5 * ddy(vort))) * 1e9, 1),
         "bay_wind_850_kt": round(math.hypot(bu, bv) * KT), "bay_wind_850_from": compass(from_dir(bu, bv)), "upslope_850_kt": round(up),
         "freezing_level_ft": int(round(val(f[("HGT", "0C isotherm")]) * 3.28084, -2)), "boundary_layer_ft": int(round(val(f[("HPBL", "surface")]) * 3.28084, -2)),
         "rh_925_pct": round(val(f[("RH", "925 mb")])), "rh_700_pct": round(val(f[("RH", "700 mb")])),
         "lapse_850_500_c_per_km": round(val(T["850 mb"] - T["500 mb"]) / val(f[("HGT", "500 mb")] - f[("HGT", "850 mb")]) * 1000, 1), "cape_j_kg": round(box(f[("CAPE", "surface")])),
         "bay_925_minus_1000_temp_c": round(val(T["925 mb"] - T["1000 mb"]), 1), "bay_850_minus_925_temp_c": round(val(T["850 mb"] - T["925 mb"]), 1),
         "sacramento_925_minus_surface_temp_c": round(val(T["925 mb"] - T["2 m above ground"], sac), 1), "sacramento_surface_wind_kt": round(math.hypot(val(u1, sac), val(v1, sac)) * KT)}
    x = [("warm_advection", o["temp_advection_850_c_per_6h"] >= 0.5), ("cold_advection", o["temp_advection_850_c_per_6h"] <= -0.5), ("ascent", o["vertical_motion_700_pa_s"] <= -0.1),
         ("subsidence", o["vertical_motion_700_pa_s"] >= 0.05), ("divergence_aloft", o["divergence_300_per_1e5s"] >= 1), ("convergence_aloft", o["divergence_300_per_1e5s"] <= -1),
         ("positive_vorticity_advection", o["vorticity_advection_500_1e9"] >= 1), ("upslope_flow", up >= 15), ("downslope_flow", up <= -10),
         ("inversion", max(o["bay_925_minus_1000_temp_c"], o["bay_850_minus_925_temp_c"]) >= 1), ("valley_inversion", o["sacramento_925_minus_surface_temp_c"] >= 2 and o["sacramento_surface_wind_kt"] <= 6),
         ("instability", o["cape_j_kg"] >= 100 or o["lapse_850_500_c_per_km"] >= 6.8)]
    return {**o, "active": [n for n, yes in x if yes]}


def summarize(f, lats, lons):
    """The features of one valid time, in the units the maps use."""
    z, t = f[("HGT", "500 mb")], f[("TMP", "850 mb")] - 273.15
    u8, v8, u3, v3 = (f[(n, p)] for p in ("850 mb", "300 mb") for n in ("UGRD", "VGRD"))
    jet, pw, ms = np.hypot(u3, v3) * KT, f[("PWAT", COLUMN)] * IN, f[("PRMSL", "mean sea level")] / 100
    iu, iv = moisture_flux(f)
    ivt = np.hypot(iu, iv)
    val = lambda g, p: at(g, lats, lons, p)
    out = {}
    out["h500"] = {"height_dam": {n: round(val(z, p) / 10, 1) for n, p in POINTS.items()}, "wind_300mb_over_bay_kt": round(math.hypot(val(u3, BAY), val(v3, BAY)) * KT),
                   **wave_axes(z, lats, lons),
                   "closed_lows": [{"height_dam": round(v / 10), **w} for _, v, w in centers(z, lats, lons, True, 5, 40)[:4]]}
    wu, wv = val(u8, BAY), val(v8, BAY)
    out["t850"] = {"temp_c": {n: round(val(t, p), 1) for n, p in POINTS.items()}, "bay_wind_kt": round(math.hypot(wu, wv) * KT), "bay_wind_from": compass(from_dir(wu, wv))}
    m, w = peak(jet, lats, lons, 25, 60, -155, -105)
    c, cw = peak(jet, lats, lons, 32, 43, -130, -116)
    k = np.where((lats >= 25) & (lats <= 60))[0]
    off = k[np.argmax(jet[k, np.argmin(abs(lons + 130))])]
    out["jet300"] = {"map_max_kt": round(m), "map_max_at": w, "california_max_kt": round(c), "california_max_at": cw, "bay_kt": round(val(jet, BAY)),
                     "bay_wind_from": compass(from_dir(val(u3, BAY), val(v3, BAY))), "core_latitude_at_130w": round(float(lats[off])), "core_speed_at_130w_kt": round(float(jet[off, np.argmin(abs(lons + 130))]))}
    m, w = peak(ivt, lats, lons, 25, 60, -155, -105)
    c, cw = peak(ivt, lats, lons, 36, 42, -126, -121)
    bu, bv = val(iu, BAY), val(iv, BAY)
    out["ivt"] = {"map_max": round(m), "map_max_at": w, "norcal_coast_max": round(c), "norcal_coast_max_at": cw, "bay": round(math.hypot(bu, bv)), "bay_flow_from": compass(from_dir(bu, bv)),
                  "coast_axis_lat": coast_axis(ivt, lats, lons), "plume_250_reaching_norcal": plume(ivt, lats, lons, (36, 41, -126, -121))}
    m, w = peak(pw, lats, lons, 30, 45, -150, -122)
    out["pwat"] = {"inches": {n: round(val(pw, p), 2) for n, p in POINTS.items()}, "pacific_max_30_to_45n_in": round(m, 2), "pacific_max_at": w}
    out["mslp"] = {"thickness_dam": {n: round((val(z, p) - val(f[("HGT", "1000 mb")], p)) / 10) for n, p in POINTS.items()},
                   "mb": {n: round(val(ms, p), 1) for n, p in POINTS.items() if n != "Lake Tahoe"}, "lows": [{"mb": round(v), **w} for _, v, w in centers(ms, lats, lons, True, 5, 3)[:4]],
                   "highs": [{"mb": round(v), **w} for _, v, w in centers(ms, lats, lons, False, 5, 3)[:3]]}
    return out


def stamp(d):
    return d.strftime("%Y-%m-%dT%H:00Z")


def gfs_run(cycle, steps=STEPS, res="1p00", workers=16):
    """{valid time: features} for one run. Raises unless every step is there."""
    def one(h):
        return stamp(cycle + timedelta(hours=h)), summarize(*load(GFS.format(d=cycle, h=h, res=res), WANT))
    with ThreadPoolExecutor(workers) as pool:
        return dict(pool.map(one, steps))


def driver_run(cycle, workers=16):
    with ThreadPoolExecutor(workers) as pool:
        return dict(pool.map(lambda h: (stamp(cycle + timedelta(hours=h)), drivers(*load(GFS.format(d=cycle, h=h, res="1p00"), DRIVER_WANT))), DRIVER_STEPS))


def ecmwf_latest(now):
    """The newest 00Z or 12Z ECMWF run whose day-5 file is out."""
    c = now.replace(hour=now.hour // 12 * 12, minute=0, second=0, microsecond=0)
    for k in range(4):
        if exists(ECMWF.format(d=c, h=120) + ".index"):
            return c
        c -= timedelta(hours=12)


def ecmwf_run(cycle, steps=DRIVER_STEPS, workers=8):
    """As gfs_run, from ECMWF's own model, on every fourth point so both models are compared on a 1 degree grid."""
    import json

    def one(h):
        url, out = ECMWF.format(d=cycle, h=h), {}
        for x in map(json.loads, get(url + ".index").decode().strip().split("\n")):
            p = x["param"]
            key = (EC_NAMES.get(p), {"msl": "mean sea level", "tcwv": COLUMN}.get(p, f"{x.get('levelist')} mb"))
            if key in WANT and key not in out:
                g, la, lo = decode(get(url + ".grib2", {"Range": f"bytes={x['_offset']}-{x['_offset'] + x['_length'] - 1}"}))
                out[key], lats, lons = g[::4, ::4], la[::4], lo[::4]
        if len(out) != len(WANT):
            raise ValueError("ECMWF fields missing")
        sane(out)
        return stamp(cycle + timedelta(hours=h)), summarize(out, lats, lons)
    with ThreadPoolExecutor(workers) as pool:
        return dict(pool.map(one, steps))


def gefs_run(cycle, workers=8):
    """GEFS ensemble mean and spread (standard deviation) over the Bay Area, one row per day."""
    def one(h):
        row = {}
        for kind, name in (("geavg", "mean"), ("gespr", "spread")):
            url = GEFS.format(d=cycle, h=h, kind=kind)
            f, la, lo = load(url, ENS_WANT) if kind == "geavg" else load_raw(url)
            a = lambda k: at(f[k], la, lo, BAY)
            k0 = 273.15 if kind == "geavg" else 0
            row[name] = {"h500_dam": round(a(ENS_WANT[1]) / 10, 1), "t850_c": round(a(ENS_WANT[2]) - k0, 1), "pwat_in": round(a(ENS_WANT[3]) * IN, 2), "mslp_mb": round(a(ENS_WANT[0]) / 100, 1)}
        return stamp(cycle + timedelta(hours=h)), row
    with ThreadPoolExecutor(workers) as pool:
        return dict(pool.map(one, ENS_STEPS))


def load_raw(url):
    """As load(), for spread files, whose values are small and not checked against ordinary ranges."""
    lines = [x.split(":") for x in get(url + ".idx").decode().strip().split("\n")]
    out, la, lo = {}, None, None
    for k, x in enumerate(lines):
        if (x[3], x[4]) in ENS_WANT:
            end = int(lines[k + 1][1]) - 1 if k + 1 < len(lines) else ""
            out[(x[3], x[4])], la, lo = decode(get(url, {"Range": f"bytes={x[1]}-{end}"}))
    return out, la, lo
