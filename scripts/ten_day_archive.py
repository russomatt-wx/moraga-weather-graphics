#!/usr/bin/env python3
"""Forecast memory for the 10-day: one immutable file per issue day with everything known at the cutoff.

verification/ten_day/issues/YYYY-MM-DD.json.gz (the Pacific issue day; row 0 is that day, row 9 is nine days ahead):
  cutoff      the moment the site's own forecast was saved; nothing published later is allowed in
  sources     for every source: run, when it was published, status. A source that is missing or too new is left out, never zero
  models      {name: {"high": [row][location], "low": [row][location]}} in F, null where there is no forecast
                feed models (ECMWF, GFS, ICON, GEM, EPS, GEFS, WeatherNext) as published in this repository at the cutoff
                noaa_gfs, noaa_gefs, ecmwf_open, nws: the same runs read from public archives, which go back years
  spread      GEFS standard deviation of the high and low
  predictors  the weather pattern from the GEFS mean, [row][location][field]
  feed_rain   expected rain and chance of rain in the feed
All sources are free: NOAA (GFS, GEFS, NWS NDFD on AWS open data) and ECMWF open data (CC BY 4.0).

  python scripts/ten_day_archive.py                         save today's issue (after the nightly forecast snapshot)
  python scripts/ten_day_archive.py --training FROM TO      add past days without a saved site forecast (training only)
  python scripts/ten_day_archive.py --rebuilt FOLDER        rebuild past issues from the site's files as they stood at each cutoff
                                                            (FOLDER/cut.json {day: {cutoff, sha}} and FOLDER/DAY/<files from that commit>)
"""
import argparse
import gzip
import json
import re
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "verification" / "ten_day"
ROWS = 10
GEFS = "https://noaa-gefs-pds.s3.amazonaws.com/gefs.{d}/00/atmos/pgrb2ap5/{k}.t00z.pgrb2a.0p50.f{h:03d}"
GFS = "https://noaa-gfs-bdp-pds.s3.amazonaws.com/gfs.{d}/00/atmos/gfs.t00z.pgrb2.1p00.f{h:03d}"
EC = "https://storage.googleapis.com/ecmwf-open-data/{d}/00z/ifs/0p25/oper/{d}000000-{h}h-oper-fc"
NDFD = "https://noaa-ndfd-pds.s3.amazonaws.com/"
# Extra points for pressure gradients and the ridge/trough index: Winnemucca (offshore flow), Arcata, San Diego, 15 degrees west and east.
EXTRA = [(40.9, -117.8), (41.0, -124.1), (32.7, -117.2), (37.8, -137.0), (37.8, -107.0)]
FIELDS = ["humidity", "night_wind", "inversion", "night_cloud", "z500", "ridge", "t850", "onshore", "northerly", "day_cloud", "sun", "pwat", "offshore_gradient",
          "coast_gradient", "vapor_flux", "t850_change", "rain", "spread_high", "spread_low", "gfs_low_cloud"]
FEED_MODELS = ("ECMWF", "GFS", "ICON", "GEM", "EPS", "GEFS", "WeatherNext")
F = lambda k: (k - 273.15) * 1.8 + 32
_near = {}


def iso(t):
    return t.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%MZ")


def when(s):
    return datetime.fromisoformat(s.replace("Z", "+00:00"))


def get(url, headers=None, method="GET", tries=4):
    for k in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=headers or {}, method=method), timeout=60) as r:
                return r.headers if method == "HEAD" else r.read()
        except urllib.error.HTTPError as exc:
            if exc.code in (403, 404) or k == tries - 1:
                raise
        except OSError:
            if k == tries - 1:
                raise
        time.sleep(1.5 * (k + 1))


def published(url):
    return parsedate_to_datetime(get(url, method="HEAD")["Last-Modified"])


def at_points(blob, pts, grid):
    """Values of one GRIB message at the nearest grid points. `grid` names the grid so the lookup is done once."""
    import eccodes as ec
    g = ec.codes_new_from_message(blob)
    try:
        if grid not in _near:
            la, lo = ec.codes_get_array(g, "latitudes"), (ec.codes_get_array(g, "longitudes") + 180) % 360 - 180
            _near[grid] = [int(np.argmin((la - y) ** 2 + ((lo - x) * np.cos(np.radians(y))) ** 2)) for y, x in pts]
        missing = ec.codes_get(g, "missingValue")
        v = ec.codes_get_values(g)
        if ec.codes_get(g, "alternativeRowScanning"):       # NWS grids: every other row runs backwards; coordinates do not say so
            v = v.reshape(ec.codes_get(g, "Ny"), ec.codes_get(g, "Nx"))
            v[1::2] = v[1::2, ::-1].copy()
            v = v.ravel()
        v = v[_near[grid]]
        return np.where(v == missing, np.nan, v)
    finally:
        ec.codes_release(g)


def noaa(url, wants, pts, grid):
    """{want: values} from a NOAA GRIB file with a .idx index; wants are 'TMAX:2 m above ground' style."""
    lines = get(url + ".idx").decode().strip().split("\n")
    out = {}
    for w in wants:
        i = next((i for i, x in enumerate(lines) if f":{w}:" in x and ("LCDC" not in w or " ave " in x)), None)
        if i is None:
            continue
        end = int(lines[i + 1].split(":")[1]) - 1 if i + 1 < len(lines) else ""
        out[w.split(":")[0] + (re.sub(r"\D", "", w.split(":")[1]) if " mb" in w else "")] = at_points(get(url, {"Range": f"bytes={lines[i].split(':')[1]}-{end}"}), pts, grid)
    return out


def run_all(pool, jobs):
    """{key: result} for {key: (fn, args)}; a failed piece is missing, not zero."""
    fut, out = {k: pool.submit(fn, *a) for k, (fn, a) in jobs.items()}, {}
    for k, f in fut.items():
        try:
            out[k] = f.result()
        except Exception:
            out[k] = None
    return out


def gefs(day, pts, pool):
    """GEFS mean highs, lows and weather pattern, and the ensemble's spread."""
    d, n = day.replace("-", ""), len(pts) - len(EXTRA)
    A12 = ["TMIN:2 m above ground", "RH:2 m above ground", "UGRD:10 m above ground", "VGRD:10 m above ground", "TMP:925 mb", "TMP:2 m above ground", "TCDC:entire atmosphere", "APCP:surface"]
    A24 = ["TMAX:2 m above ground", "HGT:500 mb", "TMP:850 mb", "UGRD:850 mb", "VGRD:850 mb", "PRMSL:mean sea level", "UGRD:10 m above ground", "VGRD:10 m above ground", "TCDC:entire atmosphere",
           "DSWRF:surface", "PWAT:entire atmosphere (considered as a single layer)", "APCP:surface"]
    jobs = {}
    for r in range(ROWS):
        for h, w in ((12, A12), (18, ["TMIN:2 m above ground", "APCP:surface"]), (24, A24), (30, ["APCP:surface"])):
            jobs["m", r, h] = (noaa, (GEFS.format(d=d, k="geavg", h=24 * r + h), w, pts, "gefs"))
        jobs["s", r, 12] = (noaa, (GEFS.format(d=d, k="gespr", h=24 * r + 12), ["TMIN:2 m above ground"], pts, "gefs"))
        jobs["s", r, 24] = (noaa, (GEFS.format(d=d, k="gespr", h=24 * r + 24), ["TMAX:2 m above ground"], pts, "gefs"))
    x = run_all(pool, jobs)
    nan = np.full(len(pts), np.nan)
    v = lambda k, r, h, name: (x[k, r, h] or {}).get(name, nan)
    hi = [F(v("m", r, 24, "TMAX"))[:n] for r in range(ROWS)]
    lo = [np.minimum(F(v("m", r, 12, "TMIN")), F(v("m", r, 18, "TMIN")))[:n] for r in range(ROWS)]
    rows = []
    for r in range(ROWS):
        a, b = (lambda q, h=12: v("m", r, h, q)), (lambda q: v("m", r, 24, q))
        slp, z, t850 = b("PRMSL") / 100, b("HGT500"), b("TMP850")
        rows.append(np.stack([a("RH")[:n], np.hypot(a("UGRD"), a("VGRD"))[:n] * 2.237, (a("TMP925") - a("TMP"))[:n], a("TCDC")[:n], z[:n], z[:n] - (z[n + 3] + z[n + 4]) / 2, t850[:n] - 273.15,
                              b("UGRD")[:n] * 2.237, -b("VGRD")[:n] * 2.237, b("TCDC")[:n], b("DSWRF")[:n], b("PWAT")[:n], slp[n] - slp[:n], np.full(n, slp[n + 1] - slp[n + 2]),
                              (b("PWAT") * np.hypot(b("UGRD850"), b("VGRD850")))[:n], np.zeros(n), sum(v("m", r, h, "APCP") for h in (12, 18, 24, 30))[:n],
                              v("s", r, 24, "TMAX")[:n] * 1.8, v("s", r, 12, "TMIN")[:n] * 1.8, np.full(n, np.nan)], 1))
    p = np.array(rows)
    k = FIELDS.index
    p[1:, :, k("t850_change")] = p[1:, :, k("t850")] - p[:-1, :, k("t850")]
    p[0, :, k("t850_change")] = p[1, :, k("t850_change")]
    return hi, lo, p


def gfs(day, pts, pool):
    d, n = day.replace("-", ""), len(pts) - len(EXTRA)
    T, C = "2 m above ground", "LCDC:low cloud layer"
    x = run_all(pool, {(r, h): (noaa, (GFS.format(d=d, h=24 * r + h), w, pts, "gfs")) for r in range(ROWS) for h, w in ((12, [f"TMIN:{T}", C]), (18, [f"TMIN:{T}", C]), (24, [f"TMAX:{T}"]))})
    nan = np.full(len(pts), np.nan)
    v = lambda r, h, q: (x[r, h] or {}).get(q, nan)[:n]
    return [F(v(r, 24, "TMAX")) for r in range(ROWS)], [np.minimum(F(v(r, 12, "TMIN")), F(v(r, 18, "TMIN"))) for r in range(ROWS)], np.array([(v(r, 12, "LCDC") + v(r, 18, "LCDC")) / 2 for r in range(ROWS)])


def ec_file(url, params, pts):
    out = {}
    for line in get(url + ".index").decode().splitlines():
        j = json.loads(line)
        if j["param"] in params:
            a = j["_offset"]
            out[j["param"]] = at_points(get(url + ".grib2", {"Range": f"bytes={a}-{a + j['_length'] - 1}"}), pts, "ecmwf")
    return out


def ecmwf(day, pts, pool):
    d, n = day.replace("-", ""), len(pts) - len(EXTRA)
    jobs = {}
    for r in range(ROWS):
        w = 3 if 24 * r + 24 <= 144 else 6
        for h in ((12, 15, 21, 24) if w == 3 else (12, 18, 24)):
            jobs[r, h] = (ec_file, (EC.format(d=d, h=24 * r + h), {f"mx2t{w}"} if h >= 21 else {f"mn2t{w}"}, pts))
    x = run_all(pool, jobs)
    nan = np.full(len(pts), np.nan)

    def ext(r, hours, f):
        got = [next(iter((x.get((r, h)) or {}).values()), nan) for h in hours if (r, h) in x]
        return F(f(got))[:n]
    return [ext(r, (21, 24), lambda g: np.max(g, 0)) for r in range(ROWS)], [ext(r, (12, 15, 18), lambda g: np.min(g, 0)) for r in range(ROWS)]


def ndfd_file(prefix, day, limit):
    """Newest NDFD file of one kind published at or before the cutoff (searches the issue day, then the day before)."""
    for back in (0, 1):
        d = (date.fromisoformat(day) - timedelta(days=back)).strftime("%Y/%m/%d")
        xml = get(f"{NDFD}?list-type=2&prefix=wmo/{prefix.format(d=d)}").decode()
        got = [(when(t.replace(".000Z", "Z")), k) for k, t in re.findall(r"<Key>([^<]+)</Key><LastModified>([^<]+)</LastModified>", xml)]
        got = [g for g in got if g[0] <= limit]
        if got:
            return max(got)
    return None


def nws(day, pts, pool, limit):
    """NWS official highs and lows (NDFD, 2.5 km) as issued: days 1-3 and 4-7 files. Lows belong to the morning they end."""
    import eccodes as ec
    n, newest = len(pts) - len(EXTRA), None
    out = {"maxt": np.full((ROWS, n), np.nan), "mint": np.full((ROWS, n), np.nan)}
    files = run_all(pool, {(v, z): (ndfd_file, (f"{v}/{{d}}/{'YG' if v == 'maxt' else 'YH'}UZ{z}", day, limit)) for v in out for z in (98, 97)})
    blobs = run_all(pool, {k: (get, (NDFD + f[1],)) for k, f in files.items() if f})
    for (v, z), blob in blobs.items():
        if not blob:
            continue
        newest = max(newest or files[v, z][0], files[v, z][0])
        pos = 0
        while (i := blob.find(b"GRIB", pos)) >= 0:
            size = int.from_bytes(blob[i + 8:i + 16], "big")
            msg, pos = blob[i:i + size], i + size
            g = ec.codes_new_from_message(msg)
            end = datetime(ec.codes_get(g, "yearOfEndOfOverallTimeInterval"), ec.codes_get(g, "monthOfEndOfOverallTimeInterval"), ec.codes_get(g, "dayOfEndOfOverallTimeInterval"), ec.codes_get(g, "hourOfEndOfOverallTimeInterval"), tzinfo=timezone.utc)
            ec.codes_release(g)
            r = ((end - timedelta(hours=8)).date() - date.fromisoformat(day)).days      # both windows end on the right Pacific day
            if 0 <= r < ROWS and np.isnan(out[v][r]).all():
                out[v][r] = F(at_points(msg, pts, "ndfd"))[:n]
    return list(out["maxt"]), list(out["mint"]), newest


def clean(rows, digits=1):
    """Lists with None for missing or impossible values."""
    a = np.asarray(rows, float)
    return [clean(x, digits) for x in a] if a.ndim > 1 else [None if not np.isfinite(x) or abs(x) > 1e5 else round(float(x), digits) for x in a]


def build(day, locs, cutoff, feeds=None):
    """The issue record for one Pacific day. feeds: {id: feed json} as published at the cutoff (or None)."""
    pts = [(l["lat"], l["lon"]) for l in locs] + EXTRA
    limit, d = when(cutoff), day.replace("-", "")
    rec = {"issue": day, "cutoff": cutoff, "ids": [l["id"] for l in locs], "fields": FIELDS, "sources": {}, "models": {}}
    checks = {"noaa_gefs": GEFS.format(d=d, k="geavg", h=246), "noaa_gfs": GFS.format(d=d, h=240), "ecmwf_open": EC.format(d=d, h=240) + ".grib2"}

    def use(name):
        try:
            t = published(checks[name])
        except Exception:
            rec["sources"][name] = {"status": "missing"}
            return False
        rec["sources"][name] = {"run": f"{day}T00:00Z", "published": iso(t), "status": "used" if t <= limit else "after cutoff"}
        return t <= limit
    with ThreadPoolExecutor(12) as pool:
        if use("noaa_gefs"):
            hi, lo, p = gefs(day, pts, pool)
            rec["models"]["noaa_gefs"] = {"high": clean(hi), "low": clean(lo)}
            if use("noaa_gfs"):
                gh, gl, cloud = gfs(day, pts, pool)
                rec["models"]["noaa_gfs"] = {"high": clean(gh), "low": clean(gl)}
                p[:, :, FIELDS.index("gfs_low_cloud")] = cloud
            rec["predictors"] = clean(p)
        if use("ecmwf_open"):
            eh, el = ecmwf(day, pts, pool)
            rec["models"]["ecmwf_open"] = {"high": clean(eh), "low": clean(el)}
        nh, nl, t = nws(day, pts, pool, limit)
        rec["sources"]["nws"] = {"published": iso(t), "status": "used"} if t else {"status": "missing"}
        if t:
            rec["models"]["nws"] = {"high": clean(nh), "low": clean(nl)}
    if feeds:
        add_feeds(rec, feeds, limit)
    return rec


def add_feeds(rec, feeds, limit):
    """The site's own model feeds, only those made before the cutoff and less than 24 hours old."""
    day0 = date.fromisoformat(rec["issue"])
    days = [(day0 + timedelta(days=r)).isoformat() for r in range(ROWS)]
    ok = {i: f for i, f in feeds.items() if f.get("generated_utc") and timedelta(0) <= limit - when(f["generated_utc"]) < timedelta(hours=24)}
    rec["sources"]["feeds"] = {"locations": len(ok), "newest": iso(max(when(f["generated_utc"]) for f in ok.values())), "status": "used",
                               "current": sum((f.get("dates") or [None])[0] == rec["issue"] for f in ok.values())} if ok else {"status": "missing"}   # current: begin on the issue day
    if not ok:
        return
    for m in FEED_MODELS:
        t = {i: (f.get("temperature_models") or {}).get(m) or {} for i, f in ok.items()}
        cell = lambda i, k, d: (lambda q: q[k][q["dates"].index(d)] if q and d in q.get("dates", []) else None)(t.get(i))
        table = {p: [[cell(i, f"{p}_f", d) for i in rec["ids"]] for d in days] for p in ("high", "low")}
        if any(v is not None for row in table["high"] for v in row):
            rec["models"][m] = table
    g = lambda i, d: (ok.get(i, {}).get("rain_guidance") or {}).get(d) or {}
    rec["feed_rain"] = {k: [[g(i, d).get(k) for i in rec["ids"]] for d in days] for k in ("expected_inches", "wet_end_inches", "derived_pop_pct")}


def path(day):
    return OUT / "issues" / f"{day}.json.gz"


def save(rec):
    """Write once. An issue that exists is never changed."""
    p = path(rec["issue"])
    if p.exists():
        raise ValueError(f"{rec['issue']} is already saved")
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_bytes(gzip.compress(json.dumps(rec, separators=(",", ":")).encode(), 9, mtime=0))


def read(day):
    return json.loads(gzip.decompress(path(day).read_bytes()))


def original(rec, root):
    """Add the published forecast for all ten rows, worked out by the site's own code (scripts/production_blend.js) from the
    files in `root` and the NWS forecast in this record. Before rounding; raw_* is before the NWS blend."""
    day0 = date.fromisoformat(rec["issue"])
    nws_days = None
    if "nws" in rec["models"]:
        t = rec["models"]["nws"]
        nws_days = {i: {(day0 + timedelta(days=q)).isoformat(): {p: None if t[p][q][k] is None else int(np.floor(t[p][q][k] + .5)) for p in ("high", "low")} for q in range(ROWS)} for k, i in enumerate(rec["ids"])}
    with tempfile.NamedTemporaryFile("w", suffix=".json") as f:
        json.dump({"root": str(root), "now": rec["cutoff"], "issue": rec["issue"], "nws": nws_days}, f)
        f.flush()
        got = json.loads(subprocess.run(["node", str(ROOT / "scripts" / "production_blend.js"), f.name], check=True, capture_output=True, text=True).stdout)
    if got:
        rec["original"] = {k: [[None if (got.get(i) or {}).get(k, [None] * ROWS)[q] is None else round(got[i][k][q], 2) for i in rec["ids"]] for q in range(ROWS)] for k in ("high", "low", "raw_high", "raw_low")}


def rebuilt_day(job):
    day, info, folder, locs = job
    try:
        root = Path(folder) / day
        feeds = {l["id"]: json.loads((root / f"{l['id']}_forecast_10day.json").read_text()) for l in locs if (root / f"{l['id']}_forecast_10day.json").exists()}
        rec = {**build(day, locs, info["cutoff"], feeds), "kind": "rebuilt", "commit": info["sha"][:12]}
        original(rec, root)
        save(rec)
        return day, "original " + ("yes" if "original" in rec else "no (feeds missing)") + ", not used: " + (",".join(k for k, s in rec["sources"].items() if s["status"] != "used") or "none")
    except Exception as exc:
        return day, f"failed {type(exc).__name__}: {str(exc)[:200]}"


def training_day(job):
    day, locs = job
    try:
        rec = build(day, locs, f"{day}T10:00Z")
        rec["kind"] = "training"
        save(rec)
        return day, ",".join(k for k, s in rec["sources"].items() if s["status"] != "used") or "all sources"
    except Exception as exc:
        return day, f"failed {type(exc).__name__}: {str(exc)[:100]}"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--training", nargs=2, metavar=("FROM", "TO"))
    ap.add_argument("--rebuilt", metavar="FOLDER")
    ap.add_argument("--workers", type=int, default=3)
    a = ap.parse_args()
    locs = json.loads((ROOT / "locations.json").read_text())["locations"]
    if a.training:
        first, last = map(date.fromisoformat, a.training)
        days = [(first + timedelta(days=k)).isoformat() for k in range((last - first).days + 1)]
        with ProcessPoolExecutor(a.workers) as pool:
            for d, s in pool.map(training_day, [(d, locs) for d in days if not path(d).exists()]):
                print(d, s, flush=True)
    if a.rebuilt:
        cut = json.loads((Path(a.rebuilt) / "cut.json").read_text())
        with ProcessPoolExecutor(a.workers) as pool:
            for d, s in pool.map(rebuilt_day, [(d, c, a.rebuilt, locs) for d, c in sorted(cut.items()) if not path(d).exists()]):
                print(d, s, flush=True)


if __name__ == "__main__":
    main()
