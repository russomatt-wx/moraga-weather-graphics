#!/usr/bin/env python3
"""Save the short-range models' next-day high and low at every location, for scoring only.

Candidates: HRRR (3 km) and the National Blend of Models (NBM, 2.5 km), read straight from NOAA's public
archives on AWS (free, public domain, no Open-Meteo requests), and RRFS (3 km). RRFS has no public archive,
so it comes from one Open-Meteo request for all locations and only ever for tomorrow. Nothing here changes
a forecast: scripts/forecast_vs_nws.py scores these beside what the site showed (docs/MODELING.md).

For local day D, HRRR and NBM come from the 00 UTC run of D, which is the late-afternoon run the day before: the same
evening the site's and NWS's forecasts for D are saved. High and low are the extremes of the hourly 2 m
temperatures over the local calendar day, as in the NOAA observations they are scored against (NBM: its own
daytime maximum).

  python scripts/short_range_archive.py              tomorrow, plus any of the last 4 days still missing
  python scripts/short_range_archive.py --days 35    fill in older days (the archives keep them)

Writes verification/short_range_archive.json: {location: {YYYY-MM-DD: {HRRR: [high, low], NBM: ..., RRFS: ...}}}
"""
import argparse
import json
import sys
import time
import urllib.parse
import urllib.request
from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
import locations  # noqa: E402

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "verification" / "short_range_archive.json"
TZ = ZoneInfo("America/Los_Angeles")
KEEP_DAYS = 180
URLS = {"HRRR": "https://noaa-hrrr-bdp-pds.s3.amazonaws.com/hrrr.{d}/conus/hrrr.t00z.wrfsfcf{h:02d}.grib2",
        "NBM": "https://noaa-nbm-grib2-pds.s3.amazonaws.com/blend.{d}/00/core/blend.t00z.core.f{h:03d}.co.grib2"}
_near = {}


def get(url, headers=None, tries=3):
    for k in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "DiabloWeatherLab-verification/1.0", **(headers or {})}), timeout=60) as r:
                return r.read()
        except Exception as exc:
            if k == tries - 1 or getattr(exc, "code", None) in (403, 404):
                raise
            time.sleep(3 * (k + 1))


def message(model, day, hour, field=None):
    """One 2 m field alone, by byte range: the temperature, unless another index entry is named."""
    url = URLS[model].format(d=day.strftime("%Y%m%d"), h=hour)
    lines = get(url + ".idx").decode().strip().split("\n")
    i = next(i for i, x in enumerate(lines) if (field or f":TMP:2 m above ground:{hour} hour fcst:") in x and "std dev" not in x)
    start, end = int(lines[i].split(":")[1]), int(lines[i + 1].split(":")[1]) - 1 if i + 1 < len(lines) else ""
    return get(url, {"Range": f"bytes={start}-{end}"})


def at_points(model, blob, pts):
    import eccodes as ec
    h = ec.codes_new_from_message(blob)
    try:
        if model not in _near:
            la, lo = ec.codes_get_array(h, "latitudes"), (ec.codes_get_array(h, "longitudes") + 180) % 360 - 180
            _near[model] = [int(np.argmin((la - y) ** 2 + ((lo - x) * np.cos(np.radians(y))) ** 2)) for y, x in pts]
        v = ec.codes_get_values(h)
        if ec.codes_get(h, "alternativeRowScanning"):
            # NBM stores every other row right to left and ecCodes returns it that way, while its coordinates run
            # left to right. Turn those rows round, but only if that makes neighbouring rows agree (a later
            # ecCodes may do it itself).
            g = v.reshape(ec.codes_get(h, "Ny"), ec.codes_get(h, "Nx"))
            t = g.copy()
            t[1::2] = t[1::2, ::-1]
            if np.nanmean(np.abs(np.diff(t, axis=0))) < np.nanmean(np.abs(np.diff(g, axis=0))):
                v = t.ravel()
        return (v[_near[model]] - 273.15) * 1.8 + 32
    finally:
        ec.codes_release(h)


def one(job):
    """(model, ISO day) -> [[high, low] per location], or None when the run is incomplete."""
    model, iso, pts = job
    day = date.fromisoformat(iso)
    run = datetime(day.year, day.month, day.day, tzinfo=timezone.utc)
    midnight = datetime(day.year, day.month, day.day, tzinfo=TZ)
    first = round((midnight.astimezone(timezone.utc) - run).total_seconds() / 3600)
    try:
        with ThreadPoolExecutor(6) as pool:
            blobs = list(pool.map(lambda h: message(model, day, h), range(first, first + 24)))
        t = np.array([at_points(model, b, pts) for b in blobs])
        if not np.isfinite(t).all() or t.min() < -40 or t.max() > 135:
            raise ValueError("values out of range")
        # NBM forecasts the daytime maximum itself (4 AM-4 PM PST); its averaged hours read about 1 degree too cool.
        high = at_points(model, message(model, day, 24, ":TMAX:2 m above ground:12-24 hour max fcst:"), pts) if model == "NBM" else t.max(0)
        return model, iso, [[round(float(a), 1), round(float(b), 1)] for a, b in zip(high, t.min(0))]
    except Exception as exc:
        print(f"{model} {iso}: skipped ({type(exc).__name__}: {str(exc)[:90]})")
        return model, iso, None


def rrfs(day, pts):
    """RRFS for one local day at every location, or None. A failed night is simply not scored."""
    q = urllib.parse.urlencode({"latitude": ",".join(f"{y:.4f}" for y, _ in pts), "longitude": ",".join(f"{x:.4f}" for _, x in pts),
                                "hourly": "temperature_2m", "models": "ncep_rrfs_conus", "temperature_unit": "fahrenheit",
                                "timezone": "America/Los_Angeles", "start_date": day, "end_date": day}, safe=",")
    try:
        out = []
        for x in json.loads(get("https://api.open-meteo.com/v1/forecast?" + q)):
            t = [v for v in x["hourly"]["temperature_2m"] if v is not None]
            out.append([round(max(t), 1), round(min(t), 1)] if len(t) >= 23 else None)
        return out if len(out) == len(pts) else None
    except Exception as exc:
        print(f"RRFS {day}: skipped ({type(exc).__name__}: {str(exc)[:90]})")
        return None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--days", type=int, default=4)
    ap.add_argument("--workers", type=int, default=3)
    a = ap.parse_args()
    try:
        arch = json.loads(OUT.read_text())
    except (OSError, ValueError):
        arch = {}
    locs = locations.load()
    ids, pts = [l["id"] for l in locs], [(l["lat"], l["lon"]) for l in locs]
    tomorrow = datetime.now(TZ).date() + timedelta(days=1)
    days = [(tomorrow - timedelta(days=k)).isoformat() for k in range(a.days + 1)]
    jobs = [(m, d, pts) for d in days for m in URLS if any(m not in arch.get(i, {}).get(d, {}) for i in ids)]
    done = 0
    with ProcessPoolExecutor(a.workers) as pool:
        for model, iso, rows in pool.map(one, jobs):
            if rows:
                done += 1
                for i, v in zip(ids, rows):
                    arch.setdefault(i, {}).setdefault(iso, {})[model] = v
    if any("RRFS" not in arch.get(i, {}).get(days[0], {}) for i in ids):
        for i, v in zip(ids, rrfs(days[0], pts) or []):
            if v:
                arch.setdefault(i, {}).setdefault(days[0], {})["RRFS"] = v
    cutoff = (tomorrow - timedelta(days=KEEP_DAYS)).isoformat()
    arch = {i: {d: v for d, v in sorted(x.items()) if d >= cutoff} for i, x in sorted(arch.items())}
    OUT.write_text(json.dumps(arch, separators=(",", ":")).replace('},"', '},\n"') + "\n")
    print(f"Short-range models: saved {done} of {len(jobs)} model days for {len(ids)} locations")


if __name__ == "__main__":
    main()
