#!/usr/bin/env python3
"""Northern California temperature map data (hourly job).

Takes the newest NOAA Real-Time Mesoscale Analysis (RTMA rapid update: 2.5 km, every 15 minutes,
public domain), cuts out the box covered by the site's basemap, resamples it to a regular lat/lon grid
and writes one small JSON file the map page colors in the browser:

  map-data/norcal_temp.json  {valid_utc, south, west, north, east, step, nx, ny, t: [whole deg F ...],
                              fl: feels-like, coarse: {5 km grid: td, ws, wg, wd, cc, vis}}

Rows run north to south, columns west to east. Also samples the analysis at a list of reference cities
so the zoomed-out map has labels across the region.
"""
import json
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
from scipy.spatial import cKDTree

sys.path.insert(0, str(Path(__file__).resolve().parent))
from nowcast_test import BUCKET, fetch, latest_analysis  # noqa: E402  (same RTMA source and helpers)

import tempfile  # noqa: E402
import xarray as xr  # noqa: E402

ROOT = Path(__file__).resolve().parents[1]
SOUTH, WEST, NORTH, EAST = 36.4, -124.6, 42.05, -119.2   # basemap/norcal.pmtiles extent
STEP = 0.025                                              # ~2.5 km, the analysis' own spacing
CITIES = [("Redding", 40.5865, -122.3917), ("Chico", 39.7285, -121.8375), ("Eureka", 40.8021, -124.1637),
          ("Ukiah", 39.1502, -123.2078), ("Santa Rosa", 38.4405, -122.7144), ("Napa", 38.2975, -122.2869),
          ("Sacramento", 38.5816, -121.4944), ("Davis", 38.5449, -121.7405), ("Stockton", 37.9577, -121.2908),
          ("Modesto", 37.6391, -120.9969), ("Merced", 37.3022, -120.4830), ("Fresno", 36.7378, -119.7871),
          ("San Francisco", 37.7749, -122.4194), ("Oakland", 37.8044, -122.2712), ("San Jose", 37.3382, -121.8863),
          ("Santa Cruz", 36.9741, -122.0308), ("Monterey", 36.6002, -121.8947), ("Half Moon Bay", 37.4636, -122.4286),
          ("Walnut Creek", 37.9101, -122.0652), ("Livermore", 37.6819, -121.7680), ("Vallejo", 38.1041, -122.2566),
          ("Petaluma", 38.2324, -122.6367), ("Auburn", 38.8966, -121.0769), ("Placerville", 38.7296, -120.7985),
          ("South Lake Tahoe", 38.9399, -119.9772), ("Truckee", 39.3280, -120.1833), ("Yosemite Valley", 37.7456, -119.5936),
          ("Sonora", 37.9841, -120.3822), ("Grass Valley", 39.2191, -121.0611), ("Oroville", 39.5138, -121.5564),
          ("Yuba City", 39.1404, -121.6169), ("Red Bluff", 40.1785, -122.2358), ("Mount Shasta", 41.3099, -122.3106),
          ("Fort Bragg", 39.4457, -123.8053), ("Lakeport", 39.0430, -122.9158), ("Woodland", 38.6785, -121.7733),
          ("Lodi", 38.1302, -121.2724), ("Tracy", 37.7397, -121.4252), ("Gilroy", 37.0058, -121.5683),
          ("Salinas", 36.6777, -121.6555), ("Hollister", 36.8525, -121.4016), ("Crescent City", 41.7558, -124.2026),
          ("Susanville", 40.4163, -120.6530), ("Quincy", 39.9368, -120.9472), ("Mammoth Lakes", 37.6485, -118.9721)]


FIELDS = {  # idx record prefix -> cfgrib shortName
    "t": ("TMP:2 m above ground", "2t"), "td": ("DPT:2 m above ground", "2d"),
    "wd": ("WDIR:10 m above ground", "10wdir"), "ws": ("WIND:10 m above ground", "10si"),
    "wg": ("GUST:10 m above ground", "i10fg"), "vis": ("VIS:surface", "vis"),
    "cc": ("TCDC:entire atmosphere", "tcc")}
MS_TO_MPH = 2.23694


def analysis_fields():
    """Download only the byte ranges of the fields we draw (about 6 MB each)."""
    key = latest_analysis()
    idx = fetch(f"{BUCKET}/{key}.idx").decode().splitlines()
    rows = [line.split(":") for line in idx]
    out, valid, lat, lon = {}, None, None, None
    for name, (prefix, short) in FIELDS.items():
        for i, r in enumerate(rows):
            if (r[3] + ":" + r[4]).startswith(prefix):
                end = int(rows[i + 1][1]) - 1 if i + 1 < len(rows) else ""
                blob = fetch(f"{BUCKET}/{key}", {"Range": f"bytes={int(r[1])}-{end}"})
                break
        else:
            if name == "t":
                raise SystemExit("No 2 m temperature in " + key)
            print("missing field", name)
            continue
        tmp = tempfile.NamedTemporaryFile(suffix=".grb2", delete=False)
        tmp.write(blob)
        tmp.close()
        ds = xr.open_dataset(tmp.name, engine="cfgrib", backend_kwargs={"filter_by_keys": {"shortName": short}, "indexpath": ""})
        var = list(ds.data_vars)[0]
        if lat is None:
            valid = np.datetime_as_string(ds["valid_time"].values if "valid_time" in ds else ds["time"].values, unit="m")
            lat = ds.latitude.values
            lon = np.where(ds.longitude.values > 180, ds.longitude.values - 360, ds.longitude.values)
        out[name] = ds[var].values.astype(float)
        Path(tmp.name).unlink(missing_ok=True)
    return key, str(valid) + "Z", lat, lon, out


def feels_like(t, td, wind):
    """NWS apparent temperature: wind chill when cold and breezy, heat index when hot, else the air temperature."""
    fl = t.copy()
    wc = (t <= 50) & (wind > 3)
    v = np.power(np.maximum(wind, 0), 0.16)
    fl[wc] = (35.74 + 0.6215 * t + (-35.75 + 0.4275 * t) * v)[wc]
    hot = t >= 80
    if hot.any():
        tc, tdc = (t - 32) * 5 / 9, (td - 32) * 5 / 9
        rh = np.clip(100 * np.exp(17.625 * tdc / (243.04 + tdc)) / np.exp(17.625 * tc / (243.04 + tc)), 0, 100)
        hi = (-42.379 + 2.04901523 * t + 10.14333127 * rh - .22475541 * t * rh - .00683783 * t * t
              - .05481717 * rh * rh + .00122874 * t * t * rh + .00085282 * t * rh * rh - .00000199 * t * t * rh * rh)
        fl[hot] = np.maximum(t, hi)[hot]
    return fl


def regrid(tree, src, LA, LO, c, idw=True):
    dist, ii = tree.query(np.column_stack([LA.ravel(), LO.ravel() * c]), k=4 if idw else 1)
    if idw:
        w = 1 / np.maximum(dist, 1e-4) ** 2
        g = (src[ii] * w).sum(1) / w.sum(1)
        g[dist[:, 0] > 0.06] = np.nan
    else:
        g = src[ii].astype(float)
        g[dist > 0.06] = np.nan
    return g


def ints(a, scale=1):
    return np.where(np.isfinite(a), np.round(a * scale), -9999).astype(int).ravel().tolist()


def main():
    key, valid, lat, lon, f = analysis_fields()
    tf = (f["t"] - 273.15) * 9 / 5 + 32
    pad = 0.2
    keep = (lat >= SOUTH - pad) & (lat <= NORTH + pad) & (lon >= WEST - pad) & (lon <= EAST + pad) & np.isfinite(tf)
    src_lat, src_lon, src_t = lat[keep], lon[keep], tf[keep]
    src = {k: v[keep] for k, v in f.items()}
    if "td" in src:
        src["td"] = (src["td"] - 273.15) * 9 / 5 + 32
    for k in ("ws", "wg"):
        if k in src:
            src[k] = src[k] * MS_TO_MPH
    if "vis" in src:
        src["vis"] = src["vis"] / 1609.34           # miles
    # Nearest analysis point in an equal-distance space (longitude shrunk by cos(lat)), then a light
    # inverse-distance blend of the 4 nearest so the browser's bilinear upsampling stays smooth.
    c = np.cos(np.radians((SOUTH + NORTH) / 2))
    tree = cKDTree(np.column_stack([src_lat, src_lon * c]))
    ny = int(round((NORTH - SOUTH) / STEP)) + 1
    nx = int(round((EAST - WEST) / STEP)) + 1
    glat = NORTH - np.arange(ny) * STEP
    glon = WEST + np.arange(nx) * STEP
    LA, LO = np.meshgrid(glat, glon, indexing="ij")
    grid = regrid(tree, src_t, LA, LO, c)
    out_fields = {}
    if "td" in src and "ws" in src:
        fl_src = feels_like(src_t, src["td"], src["ws"])
        out_fields["fl"] = ints(regrid(tree, fl_src, LA, LO, c))
    # Other layers on a 5 km grid (every other point): plenty for dew point, wind, cloud and fog.
    STEP2 = STEP * 2
    ny2, nx2 = (ny - 1) // 2 + 1, (nx - 1) // 2 + 1
    LA2, LO2 = np.meshgrid(NORTH - np.arange(ny2) * STEP2, WEST + np.arange(nx2) * STEP2, indexing="ij")
    coarse = {}
    for k, scale in (("td", 1), ("ws", 1), ("wg", 1), ("cc", 1), ("vis", 10)):
        if k in src:
            coarse[k] = ints(regrid(tree, src[k], LA2, LO2, c), scale)
    if "wd" in src:   # direction: nearest point (averaging angles across 0/360 would be wrong)
        coarse["wd"] = ints(regrid(tree, src["wd"], LA2, LO2, c, idw=False))
    try:   # land/water on the 5 km grid, so "warmest/coldest" callouts skip the open ocean
        from global_land_mask import globe
        coarse["land"] = "".join("1" if v else "0" for v in globe.is_land(LA2.ravel(), LO2.ravel()))
    except Exception as e:  # optional: the map works without it
        print("no land mask:", e)
    t10 = ints(grid)
    cities = []
    for name, la, lo in CITIES:
        if SOUTH <= la <= NORTH and WEST <= lo <= EAST:
            d, j = tree.query([la, lo * c])
            if d < 0.05:
                row = {"name": name, "lat": la, "lon": lo, "t": round(float(src_t[j]), 1)}
                for k in ("td", "ws", "wg", "wd", "cc", "vis"):
                    if k in src and np.isfinite(src[k][j]):
                        row[k] = round(float(src[k][j]), 1)
                if "td" in src and "ws" in src:
                    row["fl"] = round(float(feels_like(src_t[j:j + 1], src["td"][j:j + 1], src["ws"][j:j + 1])[0]), 1)
                cities.append(row)
    out = {"source": "NOAA RTMA rapid update (2.5 km analysis)", "file": key, "valid_utc": valid,
           "generated_utc": datetime.now(timezone.utc).isoformat(timespec="minutes"),
           "south": SOUTH, "west": WEST, "north": NORTH, "east": EAST, "step": STEP, "nx": nx, "ny": ny,
           "missing": -9999, "t": t10, **out_fields,
           "coarse": {"step": STEP2, "nx": nx2, "ny": ny2, "vis_scale": 10, **coarse}, "cities": cities}
    dest = ROOT / "map-data"
    dest.mkdir(exist_ok=True)
    (dest / "norcal_temp.json").write_text(json.dumps(out, separators=(",", ":")))
    print(valid, nx, "x", ny, "cities", len(cities), "range %.0f..%.0f F" % (np.nanmin(grid), np.nanmax(grid)),
          "layers", sorted(out_fields) + sorted(coarse))


if __name__ == "__main__":
    t0 = time.time()
    main()
    print("done in %.0fs" % (time.time() - t0))
