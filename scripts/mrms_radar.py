"""Observed radar for the statewide map: NOAA MRMS radar mosaic, cropped to California.

MRMS (Multi-Radar/Multi-Sensor) merges every NEXRAD Doppler radar into one national grid every 2 minutes. This
takes the newest "reflectivity at lowest altitude" scan (what most radar apps show) and the matching
precipitation flag (rain / snow / hail), keeps the California box, and writes:

  map-radar/radar.png   red channel = reflectivity (dBZ x 3, 0 = no echo or no coverage),
                        green channel = type (1 rain, 2 snow, 3 hail or mixed), on a 0.02 degree grid
  map-radar/radar.json  valid time and grid description

  map-radar/radar_loop.png  the last hour as a loop: LOOP_FRAMES scans LOOP_STEP minutes apart, stacked top to
                        bottom (oldest first), same encoding; radar.json lists their times in "frames"

The map page decodes the PNGs, colors them, and shows them only at "Now", labelled as observed radar with scan times.
Source: NOAA MRMS on AWS Open Data (noaa-mrms-pds), public domain.
"""
import gzip
import json
import re
import tempfile
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

import eccodes
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
BUCKET = "https://noaa-mrms-pds.s3.amazonaws.com"
REFL = "ReflectivityAtLowestAltitude_00.50"
FLAG = "PrecipFlag_00.00"
SOUTH, WEST, NORTH, EAST = 31.0, -127.0, 43.5, -113.0     # same box as the forecast precipitation grid
STEP = 0.02
LOOP_FRAMES, LOOP_STEP = 7, 10                            # one hour: -60, -50, ... 0 minutes


def get(url, tries=4):
    for k in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "weather-map-builder"}), timeout=60) as r:
                return r.read()
        except Exception:
            if k == tries - 1:
                raise


def day_keys(product, day):
    xml = get(f"{BUCKET}/?list-type=2&prefix=CONUS/{product}/{day:%Y%m%d}/&max-keys=1000").decode()
    keys = re.findall(r"<Key>([^<]+\.grib2\.gz)</Key>", xml)
    while "<IsTruncated>true</IsTruncated>" in xml:          # a day has ~720 scans; listing pages hold 1000
        token = re.search(r"<NextContinuationToken>([^<]+)</NextContinuationToken>", xml).group(1)
        xml = get(f"{BUCKET}/?list-type=2&prefix=CONUS/{product}/{day:%Y%m%d}/&max-keys=1000&continuation-token="
                  + urllib.request.quote(token, safe="")).decode()
        keys += re.findall(r"<Key>([^<]+\.grib2\.gz)</Key>", xml)
    return keys


def recent_keys(product, now):
    """Scans from today and yesterday (UTC), oldest first: enough for the loop even just after midnight."""
    keys = []
    for day in (now - timedelta(days=1), now):
        try:
            keys += day_keys(product, day)
        except Exception as e:
            print("listing failed", product, day.date(), e)
    if not keys:
        raise SystemExit(f"no recent {product} scan")
    return sorted(keys)


def nearest(keys, t, tol=4):
    """The scan closest to time t, if one is within tol minutes."""
    best = min(keys, key=lambda k: abs((when(k) - t).total_seconds()))
    return best if abs((when(best) - t).total_seconds()) <= tol * 60 else None


def when(key):
    return datetime.strptime(re.search(r"_(\d{8}-\d{6})\.grib2", key).group(1), "%Y%m%d-%H%M%S").replace(tzinfo=timezone.utc)


def read(key):
    raw = gzip.decompress(get(f"{BUCKET}/{key}"))
    with tempfile.NamedTemporaryFile(suffix=".grib2") as tmp:
        tmp.write(raw)
        tmp.flush()
        with open(tmp.name, "rb") as fh:
            h = eccodes.codes_grib_new_from_file(fh)
            try:
                ni, nj = eccodes.codes_get(h, "Ni"), eccodes.codes_get(h, "Nj")
                la0 = eccodes.codes_get(h, "latitudeOfFirstGridPointInDegrees")
                lo0 = eccodes.codes_get(h, "longitudeOfFirstGridPointInDegrees")
                d = eccodes.codes_get(h, "iDirectionIncrementInDegrees")
                v = eccodes.codes_get_values(h).reshape(nj, ni)
            finally:
                eccodes.codes_release(h)
    lo0 = lo0 - 360 if lo0 > 180 else lo0
    y0, y1 = int(round((la0 - NORTH) / d)), int(round((la0 - SOUTH) / d)) + 1
    x0, x1 = int(round((WEST - lo0) / d)), int(round((EAST - lo0) / d)) + 1
    return v[y0:y1, x0:x1], d, la0 - y0 * d, lo0 + x0 * d


def coarsen(a, f, how):
    ny, nx = (a.shape[0] // f) * f, (a.shape[1] // f) * f
    b = a[:ny, :nx].reshape(ny // f, f, nx // f, f)
    return how(how(b, axis=3), axis=1)


def frame(rk, flag_keys):
    """One scan as (red, green) uint8 arrays plus its grid: red = dBZ x 3, green = precipitation type."""
    dbz, d, n0, w0 = read(rk)
    f = max(1, int(round(STEP / d)))
    dbz = np.where(dbz < -50, np.nan, dbz)                      # -999 = no coverage, -99 = no echo
    dbz = coarsen(np.nan_to_num(dbz, nan=-99), f, np.max)          # keep the strongest echo in each 0.02 degree box
    typ = np.ones_like(dbz)
    fk = nearest(flag_keys, when(rk)) if flag_keys else None
    if fk:
        try:
            flag = coarsen(read(fk)[0], f, np.max)
            typ = np.select([flag == 3, np.isin(flag, [7]), flag > 0], [2, 3, 1], 0)
        except Exception as e:
            print("no precipitation flag:", e)
    r = np.where(dbz >= 5, np.clip(np.round(dbz * 3), 1, 255), 0).astype(np.uint8)   # weaker than 5 dBZ: not shown
    g = np.where(r > 0, typ, 0).astype(np.uint8)
    return r, g, d, f, n0, w0


def main():
    now = datetime.now(timezone.utc)
    refl = recent_keys(REFL, now)
    try:
        flags = recent_keys(FLAG, now)
    except SystemExit as e:
        print(e)
        flags = []
    rk = refl[-1]
    t = when(rk)
    r, g, d, f, n0, w0 = frame(rk, flags)
    out = ROOT / "map-radar"
    out.mkdir(exist_ok=True)
    Image.fromarray(np.dstack([r, g, np.zeros_like(r)]), "RGB").save(out / "radar.png", optimize=True)

    # The loop: scans 10 minutes apart ending with the newest. A missing scan is skipped rather than faked.
    frames, times = [], []
    for k in range(LOOP_FRAMES - 1, 0, -1):
        key = nearest(refl, t - timedelta(minutes=LOOP_STEP * k))
        if not key or key == rk:
            continue
        try:
            fr, fg = frame(key, flags)[:2]
        except Exception as e:
            print("loop frame skipped", key, e)
            continue
        if fr.shape != r.shape:
            continue
        frames.append(np.dstack([fr, fg, np.zeros_like(fr)]))
        times.append(when(key))
    frames.append(np.dstack([r, g, np.zeros_like(r)]))
    times.append(t)
    Image.fromarray(np.concatenate(frames, axis=0), "RGB").save(out / "radar_loop.png", optimize=True)

    meta = {"source": "NOAA MRMS radar mosaic (NEXRAD), reflectivity at lowest altitude; precipitation flag",
            "valid_utc": t.strftime("%Y-%m-%dT%H:%M:%SZ"), "generated_utc": now.strftime("%Y-%m-%dT%H:%M:%SZ"),
            "north": round(n0 - d * (f - 1) / 2, 4), "west": round(w0 + d * (f - 1) / 2, 4), "step": round(d * f, 4),
            "nx": int(r.shape[1]), "ny": int(r.shape[0]), "scale": 3,
            "frames": [x.strftime("%Y-%m-%dT%H:%M:%SZ") for x in times]}
    (out / "radar.json").write_text(json.dumps(meta, separators=(",", ":")))
    print("radar", meta["valid_utc"], r.shape, "echo cells", int((r > 0).sum()),
          "snow", int((g == 2).sum()), (out / "radar.png").stat().st_size // 1024, "KB;",
          "loop", len(times), "frames", (out / "radar_loop.png").stat().st_size // 1024, "KB")


if __name__ == "__main__":
    main()
