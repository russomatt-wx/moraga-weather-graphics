#!/usr/bin/env python3
"""Northern California temperature map data (hourly job).

Takes the newest NOAA Real-Time Mesoscale Analysis (RTMA rapid update: 2.5 km, every 15 minutes,
public domain), cuts out the box covered by the site's basemap, resamples it to a regular lat/lon grid
and writes one small JSON file the map page colors in the browser:

  map-data/norcal_temp.json  {valid_utc, south, west, north, east, step, nx, ny, t: [whole deg F ...]}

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


def temperature_grid():
    key = latest_analysis()
    idx = fetch(f"{BUCKET}/{key}.idx").decode().splitlines()
    rows = [line.split(":") for line in idx]
    for i, r in enumerate(rows):
        if (r[3] + ":" + r[4]).startswith("TMP:2 m above ground"):
            end = int(rows[i + 1][1]) - 1 if i + 1 < len(rows) else ""
            blob = fetch(f"{BUCKET}/{key}", {"Range": f"bytes={int(r[1])}-{end}"})
            break
    else:
        raise SystemExit("No 2 m temperature in " + key)
    tmp = tempfile.NamedTemporaryFile(suffix=".grb2", delete=False)
    tmp.write(blob)
    tmp.close()
    ds = xr.open_dataset(tmp.name, engine="cfgrib", backend_kwargs={"filter_by_keys": {"shortName": "2t"}, "indexpath": ""})
    var = list(ds.data_vars)[0]
    valid = np.datetime_as_string(ds["valid_time"].values if "valid_time" in ds else ds["time"].values, unit="m")
    lat = ds.latitude.values
    lon = np.where(ds.longitude.values > 180, ds.longitude.values - 360, ds.longitude.values)
    tf = (ds[var].values - 273.15) * 9 / 5 + 32
    return key, str(valid) + "Z", lat, lon, tf


def main():
    key, valid, lat, lon, tf = temperature_grid()
    pad = 0.2
    keep = (lat >= SOUTH - pad) & (lat <= NORTH + pad) & (lon >= WEST - pad) & (lon <= EAST + pad) & np.isfinite(tf)
    src_lat, src_lon, src_t = lat[keep], lon[keep], tf[keep]
    # Nearest analysis point in an equal-distance space (longitude shrunk by cos(lat)), then a light
    # inverse-distance blend of the 4 nearest so the browser's bilinear upsampling stays smooth.
    c = np.cos(np.radians((SOUTH + NORTH) / 2))
    tree = cKDTree(np.column_stack([src_lat, src_lon * c]))
    ny = int(round((NORTH - SOUTH) / STEP)) + 1
    nx = int(round((EAST - WEST) / STEP)) + 1
    glat = NORTH - np.arange(ny) * STEP
    glon = WEST + np.arange(nx) * STEP
    LA, LO = np.meshgrid(glat, glon, indexing="ij")
    dist, ii = tree.query(np.column_stack([LA.ravel(), LO.ravel() * c]), k=4)
    w = 1 / np.maximum(dist, 1e-4) ** 2
    grid = (src_t[ii] * w).sum(1) / w.sum(1)
    grid[dist[:, 0] > 0.06] = np.nan  # outside the analysis domain
    t10 = np.where(np.isfinite(grid), np.round(grid), -9999).astype(int).tolist()
    cities = []
    for name, la, lo in CITIES:
        if SOUTH <= la <= NORTH and WEST <= lo <= EAST:
            d, j = tree.query([la, lo * c])
            if d < 0.05:
                cities.append({"name": name, "lat": la, "lon": lo, "t": round(float(src_t[j]), 1)})
    out = {"source": "NOAA RTMA rapid update (2.5 km analysis)", "file": key, "valid_utc": valid,
           "generated_utc": datetime.now(timezone.utc).isoformat(timespec="minutes"),
           "south": SOUTH, "west": WEST, "north": NORTH, "east": EAST, "step": STEP, "nx": nx, "ny": ny,
           "missing": -9999, "t": t10, "cities": cities}
    dest = ROOT / "map-data"
    dest.mkdir(exist_ok=True)
    (dest / "norcal_temp.json").write_text(json.dumps(out, separators=(",", ":")))
    print(valid, nx, "x", ny, "cities", len(cities), "range %.0f..%.0f F" % (np.nanmin(grid), np.nanmax(grid)))


if __name__ == "__main__":
    t0 = time.time()
    main()
    print("done in %.0fs" % (time.time() - t0))
