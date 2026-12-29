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
BASE = os.environ.get("ECMWF_BASE", "https://storage.googleapis.com/ecmwf-open-data")   # AWS mirror (ecmwf-forecasts) keeps runs back to 2023
SOUTH, WEST, NORTH, EAST = 32.25, -124.75, 42.25, -113.75     # covers the map box (all of California) with one point to spare
# Precipitation, radar-style rate and upper air use a wider box, so rain offshore and over Oregon/Nevada/Mexico isn't cut
# off at the edge of California. Temperature stays on the box above (the terrain and calibration files are tied to it).
PSOUTH, PWEST, PNORTH, PEAST = 31.0, -127.0, 43.5, -113.0
UA = [("t", 850), ("gh", 500), ("gh", 1000), ("r", 700), ("u", 250), ("v", 250)]       # upper-air fields from the main run
PARAMS = ["2t", "2d", "10u", "10v", "10fg", "tcc", "tp"]
# 7 days ahead. Only the 00/12 UTC runs reach that far (06/18 stop at 144 h), so latest_run picks one of those.
PAST_H, AHEAD_H, FINE_H = 3, 174, 51        # hours back, hours ahead, 3-hourly up to here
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
    """Newest 00/12 UTC run whose opening files are already published.

    06/18 UTC ensembles stop at 144 h, so the 7-day map stays on 00/12. A new
    cycle is accepted as soon as the 0-hour index exists; later lead times can
    arrive afterwards. Waiting for a 180-hour file used to skip a run that was
    already usable, which left the map on the previous cycle.
    """
    t = now.replace(minute=0, second=0, microsecond=0)
    t -= timedelta(hours=t.hour % 12)
    for _ in range(8):
        if exists(url_for(t, 0, "index")):
            return t
        t -= timedelta(hours=12)
    raise SystemExit("No recent ECMWF ensemble run found")


def url_for(run, step, ext, stream="enfo"):
    d = run.strftime("%Y%m%d")
    kind = "ef" if stream == "enfo" else "fc"
    return f"{BASE}/{d}/{run:%H}z/ifs/0p25/{stream}/{d}{run:%H}0000-{step}h-{stream}-{kind}.{ext}"


def box(msg_bytes, bb=None):
    south, west, north, east = bb or (SOUTH, WEST, NORTH, EAST)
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
    yi = np.where((lats <= north + 1e-6) & (lats >= south - 1e-6))[0]
    xi = np.where((lons >= west - 1e-6) & (lons <= east + 1e-6))[0]
    xi = xi[np.argsort(lons[xi])]
    return v[np.ix_(yi, xi)], lats[yi], lons[xi]


def step_fields(run, step, params=None, stream="enfo", bb=None):
    params = params or PARAMS
    idx = [json.loads(l) for l in get(url_for(run, step, "index", stream)).decode().splitlines() if l.strip()]
    # Past 90 hours ECMWF names the gust field by its window ("10fg3", later "10fg6"); it is the same quantity.
    for d in idx:
        if str(d.get("param", "")).startswith("10fg"):
            d["param"] = "10fg"
    want = [d for d in idx if d.get("param") in params and d.get("levtype") == "sfc"]
    return fetch(run, step, stream, want, bb=bb)


def ua_fields(run, step):
    """Upper-air fields (pressure levels) from the main run."""
    idx = [json.loads(l) for l in get(url_for(run, step, "index", "oper")).decode().splitlines() if l.strip()]
    want = [d for d in idx if d.get("levtype") == "pl" and (d.get("param"), int(d.get("levelist", 0))) in UA]
    f, lat, lon = fetch(run, step, "oper", want, key=lambda d: f"{d['param']}{d['levelist']}", bb=WIDE)
    return {k: v[0] for k, v in f.items()}, lat, lon


WIDE = (PSOUTH, PWEST, PNORTH, PEAST)


def fetch(run, step, stream, want, key=lambda d: d["param"], bb=None):
    want.sort(key=lambda d: (d["param"], int(d.get("number", 0))))   # same member order at every step
    url = url_for(run, step, "grib2", stream)
    with ThreadPoolExecutor(16) as ex:
        blobs = list(ex.map(lambda d: get(url, f"bytes={d['_offset']}-{d['_offset'] + d['_length'] - 1}"), want))
    out, lat, lon = {}, None, None
    for d, b in zip(want, blobs):
        arr, lat, lon = box(b, bb)
        out.setdefault(key(d), []).append(arr)
    return {k: np.stack(v) for k, v in out.items()}, lat, lon


def main():
    now = datetime.now(timezone.utc)
    # Archive mode (scripts/verify_archive.py): a fixed past run, every step from 0 h, ensemble only.
    archive = os.environ.get("RUN_INIT")
    run = datetime.strptime(archive, "%Y%m%d%H").replace(tzinfo=timezone.utc) if archive else latest_run(now)
    if archive:
        now = run
    if not archive and os.environ.get("LAST_INIT") == run.strftime("%Y-%m-%dT%H:%MZ") and not os.environ.get("FORCE"):
        print("ECMWF run", run.isoformat(), "already published; nothing to do")
        return
    lead = lambda s: ((run + timedelta(hours=s)) - now).total_seconds() / 3600
    steps = [s for s in STEPS if -PAST_H <= lead(s) <= AHEAD_H and (lead(s) <= FINE_H or s % 6 == 0)
             and exists(url_for(run, s, "index"))]
    if not steps:
        raise SystemExit("ECMWF run " + run.isoformat() + " has no published forecast steps yet")
    print("run", run.isoformat(), "steps", steps[0], "..", steps[-1], len(steps))
    K = lambda a: (a - 273.15) * 9 / 5 + 32
    MPH = 2.23694
    out_steps, ua_steps, lat, lon, plat, plon = [], [], None, None, None, None
    # Rain per period: ECMWF's total precipitation accumulates from the start of the run, so each period's amount
    # is this step minus the previous one, member by member, before averaging.
    prev = STEPS[STEPS.index(steps[0]) - 1] if steps[0] > 0 else None
    tp_prev = step_fields(run, prev, ["tp"], bb=WIDE)[0].get("tp") if prev is not None else None
    prev_h = prev if prev is not None else 0
    tp_base, ra_from = None, None      # running total: each member's rain since the first step (about now)
    for s in steps:
        t0 = time.time()
        f, plat, plon = step_fields(run, s, bb=WIDE)
        yi = np.where((plat <= NORTH + 1e-6) & (plat >= SOUTH - 1e-6))[0]
        xi = np.where((plon >= WEST - 1e-6) & (plon <= EAST + 1e-6))[0]
        lat, lon = plat[yi], plon[xi]
        tp_all = f.pop("tp", None)
        f = {k: v[:, yi][:, :, xi] for k, v in f.items()}                      # surface fields on the temperature box
        if tp_all is not None:
            f["tp"] = tp_all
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
            row["r90"] = np.round(np.percentile(per, 90, axis=0) * 100).astype(int).ravel().tolist()
            row["pp"] = np.round((per >= 0.01).mean(0) * 100).astype(int).ravel().tolist()   # chance of 0.01"+ (%)
            row["p10"] = np.round((per >= 0.10).mean(0) * 100).astype(int).ravel().tolist()  # chance of 0.10"+ (%)
            row["p25"] = np.round((per >= 0.25).mean(0) * 100).astype(int).ravel().tolist()  # chance of 0.25"+ (%)
            if tp_base is None or tp_base.shape != tp.shape:
                tp_base, ra_from = tp, row["valid_utc"]
            cum = np.maximum(0.0, tp - tp_base) * 39.37                                   # per member, inches
            row["ra"] = np.round(np.median(cum, axis=0) * 100).astype(int).ravel().tolist()   # median total, hundredths
            row["a90"] = np.round(np.percentile(cum, 90, axis=0) * 100).astype(int).ravel().tolist()
            tp_prev, prev_h = tp, s
        # Radar look: the main (single, higher-detail) run's precipitation rate at this moment and its type,
        # the same fields simulated-radar maps of ECMWF use. Not every step is published for every run.
        try:
            if archive:
                raise LookupError("archive mode: ensemble only")
            o = step_fields(run, s, ["tprate", "ptype"], "oper", bb=WIDE)[0]
            if "tprate" in o:
                rate = np.maximum(0.0, o["tprate"][0]) * 3600 / 25.4                      # inches per hour
                row["rr"] = np.round(rate * 1000).astype(int).ravel().tolist()         # thousandths of an inch per hour
                if "ptype" in o:
                    pt = np.round(o["ptype"][0]).astype(int)
                    ty = np.where(pt == 1, 1, np.where(np.isin(pt, [5, 6]), 2, np.where(np.isin(pt, [3, 4, 7, 8, 12]), 3, 0)))
                    row["ty"] = np.where(rate * 25.4 >= 0.1, np.where(ty == 0, 1, ty), 0).astype(int).ravel().tolist()   # 1 rain, 2 snow, 3 mix/ice
        except Exception as e:
            if not archive:
                print(f"  +{s}h no main-run precipitation rate ({e.__class__.__name__})")
        try:
            if archive:
                raise LookupError("archive mode: ensemble only")
            u, _, _ = ua_fields(run, s)
            ua = {"h": s, "valid_utc": row["valid_utc"]}
            if "t850" in u:
                ua["t850"] = np.round((u["t850"] - 273.15) * 10).astype(int).ravel().tolist()        # °C x10
            if "gh500" in u:
                ua["z500"] = np.round(u["gh500"] / 10 * 10).astype(int).ravel().tolist()            # dam x10
                if "gh1000" in u:   # 1000-500 hPa thickness (lower-atmosphere warmth; ~540 dam rain/snow line)
                    ua["th"] = np.round((u["gh500"] - u["gh1000"]) / 10 * 10).astype(int).ravel().tolist()   # dam x10
            if "r700" in u:
                ua["r700"] = np.round(np.clip(u["r700"], 0, 100)).astype(int).ravel().tolist()     # %
            if "u250" in u and "v250" in u:
                KT = 1.94384
                ua["w250"] = np.round(np.hypot(u["u250"], u["v250"]) * KT).astype(int).ravel().tolist()   # knots
                ua["d250"] = np.round((np.degrees(np.arctan2(-u["u250"], -u["v250"])) + 360) % 360).astype(int).ravel().tolist()
            if len(ua) > 2:
                ua_steps.append(ua)
        except Exception as e:
            if not archive:
                print(f"  +{s}h no upper-air fields ({e.__class__.__name__})")
        out_steps.append(row)
        print(f"  +{s}h {row['members']} members {time.time() - t0:.0f}s  mean T {np.mean(row['t']) / 10:.1f}F"
              + (f"  max rain {max(row['rp']) / 100:.2f}in" if "rp" in row else ""))
    out = {"source": "ECMWF IFS ensemble (50 members, 0.25 deg), ECMWF open data, CC-BY 4.0",
           "init_utc": run.strftime("%Y-%m-%dT%H:%MZ"), "generated_utc": now.strftime("%Y-%m-%dT%H:%MZ"),
           "north": float(lat[0]), "south": float(lat[-1]), "west": float(lon[0]), "east": float(lon[-1]),
           "step": 0.25, "nx": int(len(lon)), "ny": int(len(lat)), "scale": 10, "ra_from_utc": ra_from,
           # precipitation fields (rp, r90, pp, p10, p25, ra, a90, rr, ty) are on this wider grid
           "p": {"north": float(plat[0]), "west": float(plon[0]), "nx": int(len(plon)), "ny": int(len(plat)), "step": 0.25},
           "steps": out_steps}
    dest = Path(os.environ.get("OUT_DIR", ROOT / "map-eps"))
    dest.mkdir(exist_ok=True)
    (dest / "norcal_eps.json").write_text(json.dumps(out, separators=(",", ":")))
    print("wrote", len(out_steps), "steps", (dest / "norcal_eps.json").stat().st_size // 1024, "KB")
    if ua_steps:
        ua = {"source": "ECMWF IFS main run (0.25 deg), ECMWF open data, CC-BY 4.0", "init_utc": out["init_utc"],
              "generated_utc": out["generated_utc"], **out["p"], "steps": ua_steps}
        (dest / "norcal_ua.json").write_text(json.dumps(ua, separators=(",", ":")))
        print("wrote upper air", len(ua_steps), "steps", (dest / "norcal_ua.json").stat().st_size // 1024, "KB")


if __name__ == "__main__":
    main()
