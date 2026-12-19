#!/usr/bin/env python3
"""Forecast-and-truth archive: the training data for Diablo Weather Lab's own forecast corrections.

Two things are saved, both on fixed grids over the map's California box:

  forecasts   fc/ecmwf-ens/YYYY/MM/DD/HH.json.gz
              Every ECMWF ensemble run (00/06/12/18 UTC), every step from 0 h to 126 h, exactly as
              scripts/eps_map.py summarises it for the map (mean, spread and rain probabilities per
              0.25-degree point). Past runs come from ECMWF's open-data archive on AWS (back to 2023).

  truth       truth/urma/YYYY/MM/DD/HH.npz
              NOAA's URMA, the after-the-fact 2.5 km analysis (RTMA re-run about 7 hours later with the
              late observations), averaged into 0.05-degree cells (about 5 km): 2 m temperature and dew
              point, 10 m wind and gust, cloud cover and visibility every hour, and the 6-hour
              precipitation analysis at 00/06/12/18 UTC. Public domain; URMA is archived on AWS.

Only public, commercially usable data goes in (ECMWF open data CC-BY 4.0, NOAA public domain). Third-party
personal weather stations are never part of the archive.

Storage: a Cloudflare R2 bucket when R2_ACCOUNT_ID, R2_ACCESS_KEY_ID and R2_SECRET_ACCESS_KEY are set
(bucket R2_BUCKET, default dwl-archive); otherwise a local folder (ARCHIVE_DIR, default ./archive) for
testing. Files that are already stored are skipped, so every mode can be re-run safely.

Usage
  python scripts/verify_archive.py recent                 last 2 days of URMA hours and ECMWF runs not yet stored
  python scripts/verify_archive.py urma 2026-12-01 2026-12-10 [--every 3]
  python scripts/verify_archive.py ecmwf 2026-12-01 2026-12-10 [--cycles 00,12]
  python scripts/verify_archive.py status
"""
import gzip
import io
import json
import os
import subprocess
import sys
import tempfile
import time
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
URMA = "https://noaa-urma-pds.s3.amazonaws.com"
ECMWF_AWS = "https://ecmwf-forecasts.s3.amazonaws.com"
SOUTH, WEST, NORTH, EAST = 32.25, -124.75, 42.25, -113.75      # same box as the map's ensemble grid
D = 0.05
NY, NX = int(round((NORTH - SOUTH) / D)) + 1, int(round((EAST - WEST) / D)) + 1
MISSING = -32768
# URMA field -> (archive name, converter to stored int16 units)
F = lambda k: (k - 273.15) * 9 / 5 + 32
FIELDS = {
    ("TMP", "2 m above ground"): ("t", lambda v: F(v) * 10),            # deg F x10
    ("DPT", "2 m above ground"): ("td", lambda v: F(v) * 10),           # deg F x10
    ("WIND", "10 m above ground"): ("ws", lambda v: v * 2.23694 * 10),  # mph x10
    ("GUST", "10 m above ground"): ("wg", lambda v: v * 2.23694 * 10),  # mph x10
    ("TCDC", "entire atmosphere (considered as a single layer)"): ("cc", lambda v: v),   # %
    ("VIS", "surface"): ("vis", lambda v: np.minimum(v / 1609.34, 30) * 10),            # miles x10
}


def get(url, rng=None, tries=4):
    for k in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "weather-archive"} | ({"Range": rng} if rng else {}))
            with urllib.request.urlopen(req, timeout=120) as r:
                return r.read()
        except urllib.error.HTTPError as e:
            if e.code in (403, 404):
                return None
            if k == tries - 1:
                raise
        except Exception:
            if k == tries - 1:
                raise
        time.sleep(3 + 5 * k)


# ---------------------------------------------------------------- storage
class Store:
    def __init__(self):
        acct = os.environ.get("R2_ACCOUNT_ID")
        self.bucket = os.environ.get("R2_BUCKET", "dwl-archive")
        if acct and os.environ.get("R2_ACCESS_KEY_ID") and os.environ.get("R2_SECRET_ACCESS_KEY"):
            import boto3
            self.s3 = boto3.client("s3", endpoint_url=f"https://{acct}.r2.cloudflarestorage.com",
                                   aws_access_key_id=os.environ["R2_ACCESS_KEY_ID"],
                                   aws_secret_access_key=os.environ["R2_SECRET_ACCESS_KEY"], region_name="auto")
            self.where = f"R2 bucket {self.bucket}"
        else:
            if os.environ.get("REQUIRE_R2"):
                raise SystemExit("R2 storage is not configured: add the R2_ACCOUNT_ID, R2_ACCESS_KEY_ID and "
                                 "R2_SECRET_ACCESS_KEY repository secrets (see the workflow file).")
            self.s3 = None
            self.dir = Path(os.environ.get("ARCHIVE_DIR", ROOT / "archive"))
            self.where = f"local folder {self.dir}"
        self._keys = None

    def keys(self, prefix=""):
        if self.s3:
            out, tok = set(), None
            while True:
                kw = {"Bucket": self.bucket, "Prefix": prefix} | ({"ContinuationToken": tok} if tok else {})
                r = self.s3.list_objects_v2(**kw)
                out |= {o["Key"] for o in r.get("Contents", [])}
                if not r.get("IsTruncated"):
                    return out
                tok = r["NextContinuationToken"]
        base = self.dir
        return {str(p.relative_to(base)) for p in (base / prefix).rglob("*") if p.is_file()} if (base / prefix).exists() else set()

    def has(self, key):
        if self._keys is None:
            self._keys = self.keys()
        return key in self._keys

    def put(self, key, data):
        if self.s3:
            self.s3.put_object(Bucket=self.bucket, Key=key, Body=data)
        else:
            p = self.dir / key
            p.parent.mkdir(parents=True, exist_ok=True)
            p.write_bytes(data)
        if self._keys is not None:
            self._keys.add(key)


# ---------------------------------------------------------------- URMA truth
_bins = {}


def cell_index(h):
    """Map URMA's 2.5 km Lambert grid onto the 0.05-degree cells (computed once; the grid never changes)."""
    import eccodes
    n = eccodes.codes_get(h, "numberOfPoints")
    if n not in _bins:
        lat = eccodes.codes_get_array(h, "latitudes")
        lon = (eccodes.codes_get_array(h, "longitudes") + 180) % 360 - 180
        iy = np.rint((NORTH - lat) / D).astype(int)
        ix = np.rint((lon - WEST) / D).astype(int)
        ok = (iy >= 0) & (iy < NY) & (ix >= 0) & (ix < NX)
        _bins[n] = (np.where(ok)[0], (iy * NX + ix)[ok])
    return _bins[n]


def cell_mean(msg):
    import eccodes
    h = eccodes.codes_new_from_message(msg)
    try:
        sel, cell = cell_index(h)
        v = eccodes.codes_get_values(h)[sel]
        miss = eccodes.codes_get(h, "missingValue")
    finally:
        eccodes.codes_release(h)
    good = np.isfinite(v) & (v != miss) & (np.abs(v) < 1e19)
    s = np.bincount(cell[good], v[good], NY * NX)
    c = np.bincount(cell[good], None, NY * NX)
    with np.errstate(invalid="ignore", divide="ignore"):
        return np.where(c > 0, s / c, np.nan).reshape(NY, NX)


def idx_ranges(idx_text, size_hint=None):
    lines = [l.split(":") for l in idx_text.decode().splitlines() if l.strip()]
    out = []
    for i, p in enumerate(lines):
        end = int(lines[i + 1][1]) - 1 if i + 1 < len(lines) else ""
        out.append((p[3], p[4], int(p[1]), end))
    return out


def urma_hour(t):
    """One hour of URMA on the 0.05-degree grid, or None if it isn't published yet."""
    day = f"{URMA}/urma2p5.{t:%Y%m%d}"
    anl = f"{day}/urma2p5.t{t:%H}z.2dvaranl_ndfd.grb2_wexp"
    idx = get(anl + ".idx")
    if not idx:
        return None
    out = {}
    for var, lev, a, b in idx_ranges(idx):
        if (var, lev) in FIELDS:
            name, conv = FIELDS[(var, lev)]
            msg = get(anl, f"bytes={a}-{b}")
            out[name] = conv(cell_mean(msg))
    if "t" not in out:
        return None
    if t.hour % 6 == 0:                                    # 6-hour precipitation analysis ending at this hour
        # the file is named by the period's start and filed under the start's day
        p = f"{URMA}/urma2p5.{(t - timedelta(hours=6)):%Y%m%d}/urma2p5.{(t - timedelta(hours=6)):%Y%m%d%H}.pcp_06h.wexp.grb2"
        msg = get(p)
        if msg:
            out["ap6"] = cell_mean(msg) / 25.4 * 100        # inches x100 (APCP is kg/m2 = mm)
    return out


def pack(fields, t):
    bio = io.BytesIO()
    arrs = {k: np.where(np.isfinite(v), np.clip(np.rint(v), -32767, 32767), MISSING).astype(np.int16) for k, v in fields.items()}
    meta = json.dumps({"valid_utc": t.strftime("%Y-%m-%dT%H:%MZ"), "source": "NOAA URMA 2.5 km analysis",
                       "north": NORTH, "west": WEST, "step": D, "nx": NX, "ny": NY, "missing": MISSING,
                       "units": {"t": "F x10", "td": "F x10", "ws": "mph x10", "wg": "mph x10", "cc": "%",
                                 "vis": "mi x10", "ap6": "in x100, 6 h ending at valid time"}})
    np.savez_compressed(bio, meta=np.frombuffer(meta.encode(), dtype=np.uint8), **arrs)
    return bio.getvalue()


def do_urma(store, start, end, every=1):
    t = start.replace(minute=0, second=0, microsecond=0)
    t -= timedelta(hours=t.hour % every)
    done = skipped = waiting = 0
    while t <= end:
        key = f"truth/urma/{t:%Y/%m/%d/%H}.npz"
        if store.has(key):
            skipped += 1
        else:
            t0 = time.time()
            f = urma_hour(t)
            if f is None:
                waiting += 1
            else:
                store.put(key, pack(f, t))
                done += 1
                print(f"  URMA {t:%Y-%m-%d %HZ}  {', '.join(sorted(f))}  {time.time() - t0:.0f}s", flush=True)
        t += timedelta(hours=every)
    print(f"URMA: stored {done}, already had {skipped}, not published yet {waiting}")


# ---------------------------------------------------------------- ECMWF forecasts
def ecmwf_published(run):
    d = run.strftime("%Y%m%d")
    return get(f"{ECMWF_AWS}/{d}/{run:%H}z/ifs/0p25/enfo/{d}{run:%H}0000-126h-enfo-ef.index", "bytes=0-100") is not None


def do_ecmwf(store, start, end, cycles=(0, 6, 12, 18)):
    run = start.replace(minute=0, second=0, microsecond=0)
    done = skipped = waiting = 0
    while run <= end:
        if run.hour in cycles:
            key = f"fc/ecmwf-ens/{run:%Y/%m/%d/%H}.json.gz"
            if store.has(key):
                skipped += 1
            elif not ecmwf_published(run):
                waiting += 1
            else:
                t0 = time.time()
                with tempfile.TemporaryDirectory() as tmp:
                    env = os.environ | {"RUN_INIT": run.strftime("%Y%m%d%H"), "OUT_DIR": tmp, "ECMWF_BASE": ECMWF_AWS}
                    r = subprocess.run([sys.executable, str(ROOT / "scripts" / "eps_map.py")], env=env,
                                       capture_output=True, text=True)
                    f = Path(tmp) / "norcal_eps.json"
                    if r.returncode or not f.exists():
                        print(f"  ECMWF {run:%Y-%m-%d %HZ} FAILED\n{r.stdout[-800:]}{r.stderr[-1500:]}", flush=True)
                    else:
                        store.put(key, gzip.compress(f.read_bytes(), 6))
                        done += 1
                        print(f"  ECMWF {run:%Y-%m-%d %HZ}  {f.stat().st_size // 1024} KB  {time.time() - t0:.0f}s", flush=True)
        run += timedelta(hours=6)
    print(f"ECMWF: stored {done}, already had {skipped}, not published yet {waiting}")


def day(s, end=False):
    t = datetime.strptime(s, "%Y-%m-%d").replace(tzinfo=timezone.utc)
    return t + timedelta(hours=23) if end else t


def main():
    a = sys.argv[1:]
    if not a:
        raise SystemExit(__doc__)
    store = Store()
    print("archive:", store.where)
    opt = lambda name, dflt: a[a.index(name) + 1] if name in a else dflt
    now = datetime.now(timezone.utc)
    if a[0] == "recent":
        do_urma(store, now - timedelta(hours=48), now)
        do_ecmwf(store, now - timedelta(hours=48), now)
    elif a[0] == "urma":
        do_urma(store, day(a[1]), min(day(a[2], True), now), int(opt("--every", 1)))
    elif a[0] == "ecmwf":
        do_ecmwf(store, day(a[1]), min(day(a[2], True), now), tuple(int(c) for c in opt("--cycles", "00,06,12,18").split(",")))
    elif a[0] == "status":
        for pre in ("truth/urma/", "fc/ecmwf-ens/"):
            k = sorted(store.keys(pre))
            print(f"{pre:16s} {len(k):6d} files" + (f"  {k[0]} .. {k[-1]}" if k else ""))
    else:
        raise SystemExit(__doc__)


if __name__ == "__main__":
    main()
