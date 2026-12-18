"""Learn where the ensemble forecast runs warm or cold, by place and time of day.

The map's forecast after the first hours is the ECMWF ensemble mean (a ~25 km grid) adjusted to the 2.5 km
terrain with a fixed lapse rate. That misses things the coarse grid can't see: sheltered inland valleys that
heat up by day, cold pools at night, the marine layer hugging the coast. This script measures that error
against NOAA's 2.5 km analysis (RTMA) and keeps a running average of it:

  * on a 0.1-degree grid (about 10 km; each value is the mean over its block of 2.5 km pixels)
  * in four times of day (centred on 1 AM, 7 AM, 1 PM and 7 PM Pacific), blended linearly between them
  * as an exponentially decaying average (each new comparison moves the estimate 20% of the way), so the
    correction follows the season and forgets old weather within a week or two

map.js adds the learned correction to the ensemble part of the forecast.

Modes
  python scripts/eps_bias.py              one update: the published ensemble forecast vs the latest analysis
  python scripts/eps_bias.py --backfill N seed from the last N days: for each 3-hour slot, the 00z/12z run at
                                          6-15 h lead vs the analysis at that time (about 27 MB per slot)

Writes map-eps/eps_bias.json. Also records, for every update, the mean absolute error of the ensemble over
California before and after the correction that was in place at the time, so its value can be checked.
"""
import json
import os
import sys
import tempfile
import time
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
RAW = "https://raw.githubusercontent.com/russomatt-wx/moraga-weather-graphics"
PT = ZoneInfo("America/Los_Angeles")
LAPSE = 0.0117          # deg F per metre, the same terrain adjustment map.js uses
BLK = 4                 # 4 x 0.025 deg = 0.1 deg blocks
ALPHA = 0.2             # weight of each new comparison
CENTRES = [1, 7, 13, 19]  # Pacific hours the four time-of-day buckets represent
CLIP = 15.0             # ignore block errors beyond this (bad data, not climate)


def get(url, tries=4):
    for k in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "weather-map-builder"}), timeout=60) as r:
                return r.read()
        except Exception:
            if k == tries - 1:
                raise
            time.sleep(2 + 3 * k)


def load_json(local, remote):
    p = ROOT / local
    if p.exists():
        return json.loads(p.read_text())
    try:
        return json.loads(get(remote))
    except Exception:
        return None


# ---------- grids ----------
TER = json.loads((ROOT / "basemap/california_terrain.json").read_text())
NX, NY, STEP, NORTH, WEST = TER["nx"], TER["ny"], TER["step"], TER["north"], TER["west"]
Z = np.array(TER["z"], dtype=float).reshape(NY, NX)
EN = TER["ens"]
ZS = np.array(EN["zs"], dtype=float).reshape(EN["ny"], EN["nx"])
BY, BX = (NY + BLK - 1) // BLK, (NX + BLK - 1) // BLK
LAT = NORTH - np.arange(NY) * STEP
LON = WEST + np.arange(NX) * STEP
LA, LO = np.meshgrid(LAT, LON, indexing="ij")


def bilinear(arr, north, west, step, lat, lon):
    ny, nx = arr.shape
    fy = np.clip((north - lat) / step, 0, ny - 1)
    fx = np.clip((lon - west) / step, 0, nx - 1)
    y0, x0 = np.floor(fy).astype(int), np.floor(fx).astype(int)
    y1, x1 = np.minimum(y0 + 1, ny - 1), np.minimum(x0 + 1, nx - 1)
    dy, dx = fy - y0, fx - x0
    return (arr[y0, x0] * (1 - dx) * (1 - dy) + arr[y0, x1] * dx * (1 - dy)
            + arr[y1, x0] * (1 - dx) * dy + arr[y1, x1] * dx * dy)


ZS_MAP = bilinear(ZS, EN["north"], EN["west"], EN["step"], LA, LO)


def downscale(ens_t, north, west, step):
    """Ensemble mean temperature on the 2.5 km map grid, terrain-adjusted exactly as map.js does."""
    return bilinear(ens_t, north, west, step, LA, LO) + LAPSE * (ZS_MAP - Z)


def block_mean(a):
    """Mean over 4 x 4 blocks centred on every 4th pixel; NaN where fewer than 40% of pixels have data."""
    pad = np.full((BY * BLK + BLK, BX * BLK + BLK), np.nan)
    h = BLK // 2
    pad[h:h + NY, h:h + NX] = a
    w = pad[:BY * BLK, :BX * BLK].reshape(BY, BLK, BX, BLK)
    n = np.isfinite(w).sum((1, 3))
    with np.errstate(invalid="ignore"):
        m = np.nanmean(w, (1, 3))
    m[n < 0.4 * BLK * BLK] = np.nan
    return m


def weights(valid):
    """Share of each time-of-day bucket for a moment, matching the browser's interpolation."""
    lt = valid.astimezone(PT)
    h = lt.hour + lt.minute / 60
    w = np.zeros(4)
    for i, c in enumerate(CENTRES):
        nxt = CENTRES[(i + 1) % 4] + (24 if i == 3 else 0)
        hh = h + (24 if i == 3 and h < c else 0)
        if c <= hh < nxt:
            f = (hh - c) / (nxt - c)
            w[i], w[(i + 1) % 4] = 1 - f, f
    return w


def update(state, valid, truth_map, ens_map):
    """One comparison: move the matching buckets toward the observed error."""
    e = block_mean(truth_map - ens_map)
    e[np.abs(e) > CLIP] = np.nan
    B = np.array(state["b"], dtype=float).reshape(4, BY, BX)
    w = weights(valid)
    pred = np.tensordot(w, B, 1)
    ok = np.isfinite(e)
    ca = ok & np.isfinite(block_mean(np.where(np.isfinite(truth_map), 1.0, np.nan)))
    raw = float(np.mean(np.abs(e[ca]))) if ca.any() else None
    cal = float(np.mean(np.abs(e[ca] - pred[ca]))) if ca.any() else None
    r = np.where(ok, e - pred, 0.0)
    for i in range(4):
        if w[i] > 0:
            B[i] += ALPHA * w[i] * r
    state["b"] = B.ravel().tolist()
    state["n"] = [n + (1 if w[i] > 0 else 0) for i, n in enumerate(state["n"])]
    state["last_valid"] = valid.strftime("%Y-%m-%dT%H:%MZ")
    state["history"] = (state.get("history", []) + [[state["last_valid"], round(raw, 2) if raw is not None else None,
                                                     round(cal, 2) if cal is not None else None]])[-120:]
    print(f"  {state['last_valid']}  blocks {int(ok.sum())}  MAE ensemble {raw:.2f}F -> with correction {cal:.2f}F" if raw is not None else "  no overlap")


def new_state():
    return {"about": "Learned correction to the ECMWF ensemble temperature (deg F x10), by 0.1-degree block and "
                     "Pacific time of day; scripts/eps_bias.py", "north": NORTH, "west": WEST, "step": STEP * BLK,
            "nx": BX, "ny": BY, "centres_pt": CENTRES, "alpha": ALPHA, "n": [0, 0, 0, 0], "b": [0.0] * (4 * BY * BX)}


def save(state):
    out = dict(state)
    out["b"] = [int(round(v * 10)) for v in state["b"]]
    out["scale"] = 10
    out["updated_utc"] = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%MZ")
    d = ROOT / "map-eps"
    d.mkdir(exist_ok=True)
    (d / "eps_bias.json").write_text(json.dumps(out, separators=(",", ":")))
    print("wrote map-eps/eps_bias.json", (d / "eps_bias.json").stat().st_size // 1024, "KB")


def load_state():
    s = load_json("map-eps/eps_bias.json", f"{RAW}/map-eps/eps_bias.json")
    if not s or s.get("nx") != BX or s.get("ny") != BY:
        return new_state()
    s["b"] = [v / s.get("scale", 10) for v in s["b"]]
    return s


# ---------- live update ----------
def live():
    state = load_state()
    eps = load_json("map-eps/norcal_eps.json", f"{RAW}/map-eps/norcal_eps.json")
    tm = json.loads(get(f"{RAW}/map-data/norcal_temp.json"))
    if not eps or tm["nx"] != NX or tm["ny"] != NY:
        print("missing or mismatched inputs; nothing to do")
        return save(state)
    valid = datetime.strptime(tm["valid_utc"], "%Y-%m-%dT%H:%MZ").replace(tzinfo=timezone.utc)
    if state.get("last_valid") and valid <= datetime.strptime(state["last_valid"], "%Y-%m-%dT%H:%MZ").replace(tzinfo=timezone.utc):
        print("analysis", tm["valid_utc"], "already used")
        return save(state)
    st = eps["steps"]
    ts = [datetime.strptime(s["valid_utc"], "%Y-%m-%dT%H:%MZ").replace(tzinfo=timezone.utc) for s in st]
    i = max((k for k in range(len(ts)) if ts[k] <= valid), default=None)
    if i is None or i + 1 >= len(ts):
        print("analysis time outside the forecast; nothing to do")
        return save(state)
    f = (valid - ts[i]).total_seconds() / (ts[i + 1] - ts[i]).total_seconds()
    sc = eps.get("scale", 10)
    shape = (eps["ny"], eps["nx"])
    ens = ((1 - f) * np.array(st[i]["t"]) + f * np.array(st[i + 1]["t"])).reshape(shape) / sc
    truth = np.array(tm["t"], dtype=float).reshape(NY, NX)
    truth[truth == tm["missing"]] = np.nan
    print("update from analysis", tm["valid_utc"], "and run", eps["init_utc"])
    update(state, valid, truth, downscale(ens, eps["north"], eps["west"], eps["step"]))
    save(state)


# ---------- backfill ----------
def rtma_t(valid):
    """NOAA 2.5 km analysis temperature at an exact hour, on the map grid (deg F)."""
    import temp_map
    import xarray as xr
    from scipy.spatial import cKDTree
    key = f"rtma2p5_ru.{valid:%Y%m%d}/rtma2p5_ru.t{valid:%H}00z.2dvaranl_ndfd.grb2"
    rows = [l.split(":") for l in get(f"{temp_map.BUCKET}/{key}.idx").decode().splitlines()]
    for j, r in enumerate(rows):
        if (r[3] + ":" + r[4]).startswith("TMP:2 m above ground"):
            end = int(rows[j + 1][1]) - 1 if j + 1 < len(rows) else ""
            req = urllib.request.Request(f"{temp_map.BUCKET}/{key}", headers={"Range": f"bytes={int(r[1])}-{end}", "User-Agent": "weather-map-builder"})
            blob = urllib.request.urlopen(req, timeout=120).read()
            break
    else:
        raise RuntimeError("no TMP in " + key)
    tmp = tempfile.NamedTemporaryFile(suffix=".grb2", delete=False)
    tmp.write(blob)
    tmp.close()
    ds = xr.open_dataset(tmp.name, engine="cfgrib", backend_kwargs={"filter_by_keys": {"shortName": "2t"}, "indexpath": ""})
    t = (ds[list(ds.data_vars)[0]].values.astype(float) - 273.15) * 9 / 5 + 32
    lat = ds.latitude.values
    lon = np.where(ds.longitude.values > 180, ds.longitude.values - 360, ds.longitude.values)
    Path(tmp.name).unlink(missing_ok=True)
    keep = (lat >= LAT[-1] - .2) & (lat <= NORTH + .2) & (lon >= WEST - .2) & (lon <= LON[-1] + .2) & np.isfinite(t)
    c = np.cos(np.radians((LAT[-1] + NORTH) / 2))
    tree = cKDTree(np.column_stack([lat[keep], lon[keep] * c]))
    return temp_map.regrid(tree, t[keep], LA, LO, c).reshape(NY, NX)


def backfill(days):
    import eps_map
    eps_map.PARAMS = ["2t"]
    state = new_state()
    mask = None
    tm = load_json("map-data/norcal_temp.json", f"{RAW}/map-data/norcal_temp.json")
    if tm and tm["nx"] == NX:
        mask = np.array(tm["t"]) == tm["missing"]
        mask = mask.reshape(NY, NX)
    now = datetime.now(timezone.utc)
    start = (now - timedelta(days=days)).replace(hour=0, minute=0, second=0, microsecond=0)
    jobs = []
    run = start
    while run + timedelta(hours=15) < now - timedelta(hours=1):
        for lead in (6, 9, 12, 15):
            jobs.append((run, lead))
        run += timedelta(hours=12)
    print(len(jobs), "comparisons from", start.date())
    for run, lead in jobs:
        valid = run + timedelta(hours=lead)
        try:
            f, lat, lon = eps_map.step_fields(run, lead)
            ens = ((f["2t"] - 273.15) * 9 / 5 + 32).mean(0)
            truth = rtma_t(valid)
        except Exception as ex:
            print("  skip", valid, ex)
            continue
        if mask is not None:
            truth[mask] = np.nan
        update(state, valid, truth, downscale(ens, float(lat[0]), float(lon[0]), 0.25))
    save(state)


if __name__ == "__main__":
    if len(sys.argv) > 2 and sys.argv[1] == "--backfill":
        backfill(int(sys.argv[2]))
    else:
        live()
