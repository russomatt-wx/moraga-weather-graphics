#!/usr/bin/env python3
"""5-day ECMWF ensemble (EPS) forecast for the weather map.

Source: ECMWF open data (CC-BY 4.0), the 50-member IFS ensemble at 0.25 degrees, read from the public
Google Cloud mirror (no key). For each step from about 3 hours ago to 126 hours ahead (every 3 hours for the
first ~2 days, then every 6 hours, since a day-4 forecast has no 3-hour detail worth the download), it downloads only the needed fields (2 m temperature and dew point, 10 m wind, gusts, total cloud, precipitation) by byte
range, cuts out California and averages the members. Temperature also gets the member spread
(10th and 90th percentile).

Output: map-eps/norcal_eps.json, small (about 45 x 41 points per step). The map page adds the forecast
CHANGE from now (ensemble mean at each step minus the ensemble mean at the analysis time) to NOAA's 2.5 km
analysis, so terrain detail is kept while the large-scale evolution comes from the ensemble.
"""
import json
import os
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path

import eccodes
import numpy as np

ROOT = Path(__file__).resolve().parents[1]
BASE = "https://storage.googleapis.com/ecmwf-open-data"
SOUTH, WEST, NORTH, EAST = 32.25, -124.75, 42.25, -113.75     # covers the map box (all of California) with one point to spare
PARAMS = ["2t", "2d", "10u", "10v", "10fg", "tcc", "tp"]
PAST_H, AHEAD_H, FINE_H = 3, 126, 51        # hours back, hours ahead, 3-hourly up to here
STEPS = list(range(0, 145, 3)) + list(range(150, 361, 6))   # what ECMWF publishes (06/18 UTC runs stop at 144)


def get(url, rng=None, tries=4):
    for k in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "weather-map-builder"} | ({"Range": rng} if rng else {}))
            with urllib.request.urlopen(req, timeout=60) as r:
                return r.read()
        except Exception:
            if k == tries - 1:
                raise
            time.sleep(2 + 3 * k)


def exists(url):
    try:
        urllib.request.urlopen(urllib.request.Request(url, method="HEAD", headers={"User-Agent": "weather-map-builder"}), timeout=30)
        return True
    except Exception:
        return False


def latest_run(now):
    """Newest run (00/06/12/18 UTC) whose files reach far enough ahead."""
    t = now.replace(minute=0, second=0, microsecond=0)
    t -= timedelta(hours=t.hour % 6)
    for _ in range(8):
        ahead = (now - t).total_seconds() / 3600 + AHEAD_H
        need = max(s for s in STEPS if s <= ahead)
        if exists(url_for(t, need, "index")):
            return t
        t -= timedelta(hours=6)
    raise SystemExit("No recent ECMWF ensemble run found")


def url_for(run, step, ext, stream="enfo"):
    d = run.strftime("%Y%m%d")
    kind = "ef" if stream == "enfo" else "fc"
    return f"{BASE}/{d}/{run:%H}z/ifs/0p25/{stream}/{d}{run:%H}0000-{step}h-{stream}-{kind}.{ext}"


def box(msg_bytes):
    h = eccodes.codes_new_from_message(msg_bytes)
    try:
        ni, nj = eccodes.codes_get(h, "Ni"), eccodes.codes_get(h, "Nj")
        la0, lo0 = eccodes.codes_get(h, "latitudeOfFirstGridPointInDegrees"), eccodes.codes_get(h, "longitudeOfFirstGridPointInDegrees")
        d = eccodes.codes_get(h, "iDirectionIncrementInDegrees")
        v = eccodes.codes_get_values(h).reshape(nj, ni)
    finally:
        eccodes.codes_release(h)
    lats = la0 - np.arange(nj) * d
    lons = ((lo0 + np.arange(ni) * d) + 180) % 360 - 180
    yi = np.where((lats <= NORTH + 1e-6) & (lats >= SOUTH - 1e-6))[0]
    xi = np.where((lons >= WEST - 1e-6) & (lons <= EAST + 1e-6))[0]
    xi = xi[np.argsort(lons[xi])]
    return v[np.ix_(yi, xi)], lats[yi], lons[xi]


def step_fields(run, step, params=None, stream="enfo"):
    params = params or PARAMS
    idx = [json.loads(l) for l in get(url_for(run, step, "index", stream)).decode().splitlines() if l.strip()]
    # Past 90 hours ECMWF names the gust field by its window ("10fg3", later "10fg6"); it is the same quantity.
    for d in idx:
        if str(d.get("param", "")).startswith("10fg"):
            d["param"] = "10fg"
    want = [d for d in idx if d.get("param") in params and d.get("levtype") == "sfc"]
    want.sort(key=lambda d: (d["param"], int(d.get("number", 0))))   # same member order at every step
    url = url_for(run, step, "grib2", stream)
    with ThreadPoolExecutor(16) as ex:
        blobs = list(ex.map(lambda d: get(url, f"bytes={d['_offset']}-{d['_offset'] + d['_length'] - 1}"), want))
    out, lat, lon = {}, None, None
    for d, b in zip(want, blobs):
        arr, lat, lon = box(b)
        out.setdefault(d["param"], []).append(arr)
    return {k: np.stack(v) for k, v in out.items()}, lat, lon


def main():
    now = datetime.now(timezone.utc)
    run = latest_run(now)
    if os.environ.get("LAST_INIT") == run.strftime("%Y-%m-%dT%H:%MZ") and not os.environ.get("FORCE"):
        print("ECMWF run", run.isoformat(), "already published; nothing to do")
        return
    lead = lambda s: ((run + timedelta(hours=s)) - now).total_seconds() / 3600
    steps = [s for s in STEPS if -PAST_H <= lead(s) <= AHEAD_H and (lead(s) <= FINE_H or s % 6 == 0)]
    print("run", run.isoformat(), "steps", steps[0], "..", steps[-1], len(steps))
    K = lambda a: (a - 273.15) * 9 / 5 + 32
    MPH = 2.23694
    out_steps, lat, lon = [], None, None
    # Rain per period: ECMWF's total precipitation accumulates from the start of the run, so each period's amount
    # is this step minus the previous one, member by member, before averaging.
    prev = STEPS[STEPS.index(steps[0]) - 1] if steps[0] > 0 else None
    tp_prev = step_fields(run, prev, ["tp"])[0].get("tp") if prev is not None else None
    prev_h = prev if prev is not None else 0
    for s in steps:
        t0 = time.time()
        f, lat, lon = step_fields(run, s)
        t = K(f["2t"])
        row = {"h": s, "valid_utc": (run + timedelta(hours=s)).strftime("%Y-%m-%dT%H:%MZ"), "members": int(t.shape[0]),
               "t": np.round(t.mean(0) * 10).astype(int).ravel().tolist(),
               "t10": np.round(np.percentile(t, 10, axis=0) * 10).astype(int).ravel().tolist(),
               "t90": np.round(np.percentile(t, 90, axis=0) * 10).astype(int).ravel().tolist()}
        if "2d" in f:
            row["td"] = np.round(K(f["2d"]).mean(0) * 10).astype(int).ravel().tolist()
        if "10u" in f and "10v" in f:
            u, v = f["10u"] * MPH, f["10v"] * MPH
            row["u"] = np.round(u.mean(0) * 10).astype(int).ravel().tolist()
            row["v"] = np.round(v.mean(0) * 10).astype(int).ravel().tolist()
            row["ws"] = np.round(np.hypot(u, v).mean(0) * 10).astype(int).ravel().tolist()   # mean speed, not speed of the mean
        if "10fg" in f:
            row["wg"] = np.round(f["10fg"].mean(0) * MPH * 10).astype(int).ravel().tolist()
        if "tcc" in f:
            tc = f["tcc"].mean(0)
            row["cc"] = np.round(tc * (100 if np.nanmax(tc) <= 1.5 else 1)).astype(int).ravel().tolist()
        if "tp" in f:
            tp = f["tp"]
            per = np.maximum(0.0, tp - (tp_prev if tp_prev is not None and tp_prev.shape == tp.shape else 0.0)) * 39.37
            row["rh"] = int(s - prev_h)                                                  # hours in the period
            row["rp"] = np.round(np.median(per, axis=0) * 100).astype(int).ravel().tolist()  # median, hundredths of an inch
            row["ra"] = np.round(per.mean(0) * 100).astype(int).ravel().tolist()        # mean, hundredths of an inch
            row["r90"] = np.round(np.percentile(per, 90, axis=0) * 100).astype(int).ravel().tolist()
            row["pp"] = np.round((per >= 0.01).mean(0) * 100).astype(int).ravel().tolist()   # chance of 0.01"+ (%)
            tp_prev, prev_h = tp, s
        # Radar look: the main (single, higher-detail) run's precipitation rate at this moment and its type,
        # the same fields simulated-radar maps of ECMWF use. Not every step is published for every run.
        try:
            o = step_fields(run, s, ["tprate", "ptype"], "oper")[0]
            if "tprate" in o:
                rate = np.maximum(0.0, o["tprate"][0]) * 3600 / 25.4                      # inches per hour
                row["rr"] = np.round(rate * 1000).astype(int).ravel().tolist()         # thousandths of an inch per hour
                if "ptype" in o:
                    pt = np.round(o["ptype"][0]).astype(int)
                    ty = np.where(pt == 1, 1, np.where(np.isin(pt, [5, 6]), 2, np.where(np.isin(pt, [3, 4, 7, 8, 12]), 3, 0)))
                    row["ty"] = np.where(rate * 25.4 >= 0.1, np.where(ty == 0, 1, ty), 0).astype(int).ravel().tolist()   # 1 rain, 2 snow, 3 mix/ice
        except Exception as e:
            print(f"  +{s}h no main-run precipitation rate ({e.__class__.__name__})")
        out_steps.append(row)
        print(f"  +{s}h {row['members']} members {time.time() - t0:.0f}s  mean T {np.mean(row['t']) / 10:.1f}F"
              + (f"  max rain {max(row['rp']) / 100:.2f}in" if "rp" in row else ""))
    out = {"source": "ECMWF IFS ensemble (50 members, 0.25 deg), ECMWF open data, CC-BY 4.0",
           "init_utc": run.strftime("%Y-%m-%dT%H:%MZ"), "generated_utc": now.strftime("%Y-%m-%dT%H:%MZ"),
           "north": float(lat[0]), "south": float(lat[-1]), "west": float(lon[0]), "east": float(lon[-1]),
           "step": 0.25, "nx": int(len(lon)), "ny": int(len(lat)), "scale": 10, "steps": out_steps}
    dest = ROOT / "map-eps"
    dest.mkdir(exist_ok=True)
    (dest / "norcal_eps.json").write_text(json.dumps(out, separators=(",", ":")))
    print("wrote", len(out_steps), "steps", (dest / "norcal_eps.json").stat().st_size // 1024, "KB")


if __name__ == "__main__":
    main()
