#!/usr/bin/env python3
"""Adaptive next-day highs and lows, in SHADOW MODE: saved and scored beside the published forecast, never shown as it.

Idea: a model's error depends on the weather pattern. For tomorrow's pattern (taken from an HRRR run that was already
published), look up past days with a similar pattern, average the model's signed errors on them (closer matches count
more), pull that average toward zero when there are few of them, and take it off. Highs and lows, and every location and
model, are learned separately. The corrected models are then mixed with the published forecast. Moraga is learned against
its own station with its own rules. Method, tests and limits: docs/ADAPTIVE.md.

The rule that keeps this honest: every input must have been public by the cutoff, the moment the published forecast for
that day was saved (`issued` in dwl_forecast_archive.json). `check_cutoff` refuses anything newer. Errors are learned only
from days at least LAG_DAYS before the target day.

  python scripts/adaptive_temps.py                     one shadow forecast for every target day not yet in the ledger,
                                                       outcomes for finished days, and verification/performance.json
  python scripts/adaptive_temps.py --predictors A B    fill the HRRR predictors for local days A..B (NOAA archive, free)

Writes (all under verification/):
  adaptive/predictors.json      the HRRR run used for each day and its pattern, per location
  adaptive/observed.json        observed highs and lows kept for learning (the main archives keep only 120-180 days)
  adaptive/ledger/YYYY-MM.jsonl append-only: one line per target day, as issued, chained by hash. Never rewritten.
  adaptive/outcomes.jsonl       append-only: what happened, and whether each correction helped
  performance.json              the public Forecast Performance page (performance.html)
"""
import argparse
import hashlib
import json
import re
import sys
from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
import short_range_archive as sra  # noqa: E402

ROOT = Path(__file__).resolve().parents[1]
V = ROOT / "verification"
A = V / "adaptive"
VERSION = "adaptive-1"
UPGRADE = "2026-12-10"          # NWS blend went live: the published method being compared starts here
LAG_DAYS = 3                    # a day's observations are complete and published before this
FEEDS = ("ECMWF", "GFS", "ICON", "GEM")
# Chosen on days before Dec 10, 2026 only. width: how alike a past day must be; region/local: days of evidence it takes to
# trust half of the regional and the location's own part of a correction.
TUNING = {"HRRR": ({"width": .5, "region": 1, "local": 2}, {"width": .7, "region": 1, "local": 2}),
          "feed": ({"width": .8, "region": 3, "local": 4},) * 2}
SEASON_DAYS = 45
MIX = {"HRRR": .25, "feed": .25}   # the rest is the published forecast
MIN_DAYS = 15
FIELDS = ["high", "low", "night_cloud", "am_low", "mid_low", "sun", "night_wind", "day_wind", "onshore", "inversion", "t925", "airmass", "rain", "dew_gap"]
PATTERN = FIELDS[2:]
HRRR = "https://noaa-hrrr-bdp-pds.s3.amazonaws.com/hrrr.{d}/conus/hrrr.t06z.wrfsfcf{h:02d}.grib2"
_near = None


def load(path, default):
    try:
        return json.loads(Path(path).read_text())
    except (OSError, ValueError):
        return default


def when(s):
    return datetime.fromisoformat(s.replace("Z", "+00:00"))


def iso(t):
    return t.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%MZ")


def places():
    return json.loads((ROOT / "locations.json").read_text())["locations"]


# ---------------------------------------------------------------- HRRR predictors
# Run: 06 UTC the day before (11 PM PDT / 10 PM PST two evenings before the day), public about 08 UTC. Hours are forecast
# hours: 26 = local midnight (PST), 33 = 7 AM, 38 = noon, 40 = 2 PM, 48 = 10 PM. The last hour of the day is beyond the run.
WANT = {h: ["TMP:2 m above ground"] for h in range(26, 49)}
for _h in (28, 31, 33, 35, 37, 38, 40):
    WANT[_h].append("LCDC:low cloud layer")
for _h in (28, 31):
    WANT[_h].append("TCDC:entire atmosphere")
for _h in (28, 31, 33, 38, 40):
    WANT[_h] += ["UGRD:10 m above ground", "VGRD:10 m above ground"]
for _h in (38, 40):
    WANT[_h].append("DSWRF:surface")
for _h in (26, 33, 38, 48):
    WANT[_h].append("TMP:925 mb")
for _h in (26, 48):
    WANT[_h].append("APCP:surface")
WANT[31].append("DPT:2 m above ground")


def clear_sky(day, hour, lat, lon):
    """Clear-sky sunlight (Haurwitz), W/m2, at each location for a forecast hour of that day's run."""
    t = datetime.fromisoformat(day + "T06:00+00:00") - timedelta(days=1) + timedelta(hours=hour)
    g = 2 * np.pi / 365 * (t.timetuple().tm_yday - 1 + (t.hour - 12) / 24)
    de = .006918 - .399912 * np.cos(g) + .070257 * np.sin(g) - .006758 * np.cos(2 * g) + .000907 * np.sin(2 * g)
    eq = 229.18 * (7.5e-5 + .001868 * np.cos(g) - .032077 * np.sin(g) - .014615 * np.cos(2 * g) - .040849 * np.sin(2 * g))
    ha = np.radians((t.hour * 60 + eq + 4 * lon) / 4 - 180)
    c = np.maximum(np.sin(np.radians(lat)) * np.sin(de) + np.cos(np.radians(lat)) * np.cos(de) * np.cos(ha), .05)
    return 1098 * c * np.exp(-.059 / c)


def summarize(day, v, lat, lon):
    """Raw HRRR fields -> the FIELDS table [location][field]."""
    m = lambda *k: np.mean([v[x] for x in k], 0)
    sp = lambda h: np.hypot(v[f"UGRD_{h}"], v[f"VGRD_{h}"]) * 2.237
    t = (np.array([v[f"TMP_{h}"] for h in range(26, 49)]) - 273.15) * 1.8 + 32
    sun = np.clip((v["DSWRF_38"] + v["DSWRF_40"]) / (clear_sky(day, 38, lat, lon) + clear_sky(day, 40, lat, lon)), 0, 1.1) * 100
    return np.stack([t.max(0), t.min(0), m("TCDC_28", "TCDC_31"), m("LCDC_31", "LCDC_33", "LCDC_35"), m("LCDC_37", "LCDC_38", "LCDC_40"), sun,
                     np.mean([sp(28), sp(31), sp(33)], 0), (sp(38) + sp(40)) / 2, m("UGRD_38", "UGRD_40") * 2.237, v["TMP925_33"] - v["TMP_33"],
                     v["TMP925_38"] - 273.15, v["TMP925_48"] - v["TMP925_26"], np.maximum(v["APCP_48"] - v["APCP_26"], 0), v["TMP_31"] - v["DPT_31"]], 1)


def fetch_day(job):
    """(day, {"run", "published", "v"}) for one local day, or (day, None)."""
    global _near
    import eccodes as ec
    day, pts = job
    lat, lon = np.array(pts).T
    run = date.fromisoformat(day) - timedelta(days=1)

    def hour(h):
        url = HRRR.format(d=run.strftime("%Y%m%d"), h=h)
        lines, out = sra.get(url + ".idx").decode().strip().split("\n"), []
        for w in WANT[h]:
            hits = [i for i, x in enumerate(lines) if f":{w}:" in x]
            i = next((i for i in hits if "APCP" not in w or re.search(r":0-", lines[i])), hits[0])   # rain since the run began
            end = int(lines[i + 1].split(":")[1]) - 1 if i + 1 < len(lines) else ""
            out.append((w.split(":")[0] + ("925" if "925" in w else "") + f"_{h}", sra.get(url, {"Range": f"bytes={lines[i].split(':')[1]}-{end}"})))
        return out
    try:
        import urllib.request
        with urllib.request.urlopen(urllib.request.Request(HRRR.format(d=run.strftime("%Y%m%d"), h=48), method="HEAD"), timeout=60) as r:
            published = parsedate_to_datetime(r.headers["Last-Modified"])
        with ThreadPoolExecutor(8) as pool:
            blobs = [x for part in pool.map(hour, WANT) for x in part]
        v = {}
        for k, b in blobs:
            g = ec.codes_new_from_message(b)
            if _near is None:
                la, lo = ec.codes_get_array(g, "latitudes"), (ec.codes_get_array(g, "longitudes") + 180) % 360 - 180
                _near = [int(np.argmin((la - y) ** 2 + ((lo - x) * np.cos(np.radians(y))) ** 2)) for y, x in pts]
            v[k] = ec.codes_get_values(g)[_near]
            ec.codes_release(g)
        table = summarize(day, v, lat, lon)
        if not np.isfinite(table).all() or table[:, 0].max() > 135 or table[:, 1].min() < -40:
            raise ValueError("values out of range")
        return day, {"run": f"{run}T06:00Z", "published": iso(published), "v": [[round(float(x), 1) for x in row] for row in table]}
    except Exception as exc:
        print(f"HRRR {day}: skipped ({type(exc).__name__}: {str(exc)[:90]})")
        return day, None


def add_predictors(store, days, locs, workers=2):
    pts = [(l["lat"], l["lon"]) for l in locs]
    ids = [l["id"] for l in locs]
    if store.get("ids") and store["ids"] != ids:      # a location was added or moved in the list: realign, blank where unknown
        at = {i: k for k, i in enumerate(store["ids"])}
        for d in store["days"].values():
            d["v"] = [d["v"][at[i]] if i in at else [None] * len(FIELDS) for i in ids]
    store.update({"ids": ids, "fields": FIELDS})
    store.setdefault("days", {})
    todo = [d for d in days if d not in store["days"]]
    with ProcessPoolExecutor(workers) as pool:
        for d, r in pool.map(fetch_day, [(d, pts) for d in todo]):
            if r:
                store["days"][d] = r
    store["days"] = dict(sorted(store["days"].items()))
    return store


# ---------------------------------------------------------------- weather patterns
NIGHT = {"front": "Frontal passage", "rain": "Widespread rain", "stratus": "Marine stratus or fog", "windy": "Windy or mixed air", "inversion": "Clear, calm inversion night", "mixed": "No dominant pattern"}
DAY = {"front": "Frontal passage", "rain": "Widespread rain", "stratus": "Marine stratus or fog", "windy": "Windy or mixed air", "heating": "Sunny inland heating", "mixed": "No dominant pattern"}


def regimes(table):
    """(day pattern, night pattern) per location, from the forecast fields alone. table: [location][PATTERN]."""
    f = dict(zip(PATTERN, np.asarray(table, float).T))
    n = len(f["rain"])
    day, night = np.full(n, "mixed", object), np.full(n, "mixed", object)
    dry = f["rain"] < 1                                   # mm over the day
    day[dry & (f["sun"] >= 75) & (f["mid_low"] < 25) & (f["onshore"] < 6)] = "heating"
    night[dry & (f["night_cloud"] < 40) & (f["night_wind"] < 6) & (f["inversion"] >= 0)] = "inversion"
    day[dry & (f["day_wind"] >= 14)] = "windy"
    night[dry & (f["night_wind"] >= 10)] = "windy"
    day[dry & (f["mid_low"] >= 50)] = "stratus"
    night[dry & (f["am_low"] >= 60)] = "stratus"
    for out in (day, night):
        out[~dry] = "rain"
        out[~dry & (np.abs(f["airmass"]) >= 5)] = "front"   # rain and the air 2,500 ft up changing by 9 F or more in the day
    return day, night


# ---------------------------------------------------------------- learning
def ordinal(d):
    return date.fromisoformat(d).toordinal()


def season_gap(a, b):
    x = np.abs(np.array([date.fromisoformat(d).timetuple().tm_yday for d in a]) - date.fromisoformat(b).timetuple().tm_yday)
    return np.minimum(x, 365 - x)


def usable(days, target):
    """Indices of days whose outcome was known when the forecast for `target` was issued."""
    return [i for i, d in enumerate(days) if ordinal(d) <= ordinal(target) - LAG_DAYS]


def pattern_correction(errors, past, days, now, target, own, width, region, local):
    """Signed error expected in this pattern, per location, and the weight of evidence behind it (in days).

    errors [day][location] (forecast minus observed), past [day][location][field], now [location][field]. A day's
    contribution is exp(-distance^2 / 2 width^2). The correction is a regional part (one value per day, because
    neighbours err together) plus each location's own departure from it, each shrunk by n / (n + strength).
    `own`: a location with a different kind of truth (Moraga), kept out of the regional part."""
    ok = np.isfinite(errors) & np.isfinite(past).all(2)
    e, x = np.where(ok, errors, 0), np.nan_to_num(past)
    spread = np.nanstd(past.reshape(-1, past.shape[2]), 0) + 1e-6
    dist = (((x - np.nan_to_num(now)[None]) / spread) ** 2).mean(2) + ((season_gap(days, target) / SEASON_DAYS) ** 2)[:, None]
    w = np.exp(-.5 * dist / width ** 2) * ok
    pool = np.ones(errors.shape[1], bool)
    if own is not None:
        pool[own] = False
    count = ok[:, pool].sum(1)
    day_mean = e[:, pool].sum(1) / np.maximum(count, 1)
    wr = w * (count > 0)[:, None]
    regional = (wr * day_mean[:, None]).sum(0) / (wr.sum(0) + region)
    base = np.repeat(day_mean[:, None], errors.shape[1], 1)
    if own is not None:
        regional[own], base[:, own] = 0, 0
    return regional + (w * (e - base)).sum(0) / (w.sum(0) + local), w.sum(0)


MORAGA_HIGH = ["am_low", "mid_low", "sun", "airmass"]        # daytime sunshine, low cloud and air-mass change
MORAGA_LOW = ["night_cloud", "night_wind", "inversion", "airmass", "rain", "dew_gap"]   # cold-air drainage


def moraga_correction(errors, past, days, now, target, cols, strength=20):
    """HRRR's expected error at Moraga's own station: a seasonal mean plus a ridge regression on a few drivers."""
    ok = np.isfinite(errors) & np.isfinite(past).all(1)
    k = [PATTERN.index(c) for c in cols]
    x, e = past[ok][:, k], errors[ok]
    w = np.exp(-.5 * (season_gap([d for d, g in zip(days, ok) if g], target) / 60) ** 2)
    mean = (w * e).sum() / (w.sum() + 2)
    mu, sd = x.mean(0), x.std(0) + 1e-6
    z = (x - mu) / sd
    beta = np.linalg.solve((z.T * w) @ z + strength * np.eye(len(k)), (z.T * w) @ (e - mean))
    return float(mean + np.clip((now[k] - mu) / sd, -2.5, 2.5) @ beta), float(w.sum())


def check_cutoff(inputs, cutoff):
    """Every input's publication time must be at or before the cutoff."""
    late = {k: t for k, t in inputs.items() if t is None or when(t) > when(cutoff)}
    if late:
        raise ValueError(f"inputs newer than the {cutoff} cutoff: {late}")


def forecast(target, locs, pred, obs, train_feed, published, nws, feeds, cutoff, feed_published=None):
    """One shadow forecast. published/nws: {id: archive row}. feeds: {model: {id: [high, low]}} as published by the cutoff.
    Returns the ledger entry (without its chain hash), or None when HRRR or the published forecast is missing."""
    ids = [l["id"] for l in locs]
    today = pred["days"].get(target)
    if not today or not published:
        return None
    inputs = {"HRRR": today["published"]}
    if feeds:
        inputs["feeds"] = feed_published
    check_cutoff(inputs, cutoff)
    days = [d for d in pred["days"] if d < target and d in obs]
    days = [days[i] for i in usable(days, target)]
    if len(days) < MIN_DAYS:
        return None
    arr = lambda rows: np.array(rows, dtype=float)
    table, past = arr(today["v"]), arr([pred["days"][d]["v"] for d in days])
    seen = arr([[obs[d].get(i, [None, None]) for i in ids] for d in days])
    own = ids.index("moraga") if "moraga" in ids else None
    day_p, night_p = regimes(table[:, 2:])
    fixed, evidence, corr = [], [], []
    for p in (0, 1):
        c, n = pattern_correction(past[:, :, p] - seen[:, :, p], past[:, :, 2:], days, table[:, 2:], target, own, **TUNING["HRRR"][p])
        fixed.append(table[:, p] - c), evidence.append(n), corr.append(c)
    feed_fixed = []
    for p in (0, 1):
        got = []
        for m in FEEDS if feeds else ():
            hist = arr([[(train_feed.get(i, {}).get(d, {}).get(m) or {}).get(("high_f", "low_f")[p]) for i in ids] for d in days])
            now = arr([(feeds.get(m, {}).get(i) or [None, None])[p] for i in ids])
            c, _ = pattern_correction(hist - seen[:, :, p], past[:, :, 2:], days, table[:, 2:], target, own, **TUNING["feed"][p])
            got.append(now - c)
        got = np.array(got) if got else np.full((1, len(ids)), np.nan)
        enough = np.isfinite(got).sum(0) >= 3
        feed_fixed.append(np.where(enough, np.nansum(got, 0) / np.maximum(np.isfinite(got).sum(0), 1), np.nan))
    out = {}
    for k, i in enumerate(ids):
        row = published.get(i)
        if not row or not np.isfinite(table[k]).all():
            continue
        shown, raw = [row["high_f"], row["low_f"]], [row.get("raw_high_f", row["high_f"]), row.get("raw_low_f", row["low_f"])]
        used = [round(float(c[k]), 1) for c in corr]
        if i == "moraga":
            hc, n0 = moraga_correction(past[:, k, 0] - seen[:, k, 0], past[:, k, 2:], days, table[k, 2:], target, MORAGA_HIGH)
            lc, n1 = moraga_correction(past[:, k, 1] - seen[:, k, 1], past[:, k, 2:], days, table[k, 2:], target, MORAGA_LOW)
            # Low: the learned drainage correction makes HRRR far better but still not as good as our own models before
            # the NWS blend, so those stand. The correction is recorded so it can keep being scored.
            value, used, n = [.5 * raw[0] + .5 * (table[k, 0] - hc), float(raw[1])], [round(hc, 1), round(lc, 1)], [n0, n1]
            how = "moraga"
        else:
            value, n = [], [float(evidence[0][k]), float(evidence[1][k])]
            for p in (0, 1):
                f = feed_fixed[p][k]
                wf = MIX["feed"] if np.isfinite(f) else 0
                value.append((1 - MIX["HRRR"] - wf) * shown[p] + MIX["HRRR"] * fixed[p][k] + (wf * f if wf else 0))
            how = "region"
        b = nws.get(i) or {}
        out[i] = {"original": shown, "published": shown, "before_nws_blend": raw, "nws": [b.get("high_f"), b.get("low_f")],
                  "adaptive": [int(np.floor(x + .5)) for x in value], "adaptive_exact": [round(float(x), 2) for x in value],
                  "hrrr": [round(float(x), 1) for x in table[k, :2]], "hrrr_correction": [round(-x, 1) for x in used], "similar_days": [round(x, 1) for x in n],
                  "pattern": [str(day_p[k]), str(night_p[k])], "method": how, "issued": row["issued"]}
    noon = datetime.fromisoformat(target + "T20:00+00:00")
    return {"target": target, "version": VERSION, "cutoff": cutoff, "lead_hours_to_noon": round((noon - when(cutoff)).total_seconds() / 3600, 1),
            "inputs": {"HRRR": {"run": today["run"], "published": today["published"]}, **({"feeds": {"models": list(FEEDS), "published": feed_published}} if feeds else {})},
            "learned_from": {"days": len(days), "last": days[-1]}, "locations": out}


# ---------------------------------------------------------------- append-only ledger
def read_ledger():
    return [json.loads(x) for f in sorted((A / "ledger").glob("*.jsonl")) for x in f.read_text().splitlines() if x.strip()]


def digest(entry):
    return hashlib.sha256(json.dumps({k: v for k, v in entry.items() if k != "hash"}, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


def chain(entry, ledger, now=None):
    """Add a line after the last one. A target already in the ledger is refused: nothing is ever replaced."""
    if any(e["target"] == entry["target"] for e in ledger):
        raise ValueError(f"{entry['target']} is already in the ledger")
    now = now or datetime.now(timezone.utc)
    if now >= when(entry["target"] + "T08:00Z"):      # midnight PST: a "live" forecast must exist before its day begins
        raise ValueError(f"{entry['target']} has already begun: too late for a live forecast")
    entry = {**entry, "kind": "shadow", "written": iso(now), "previous": ledger[-1]["hash"] if ledger else None}
    entry["hash"] = digest(entry)
    return entry


def verify_chain(ledger):
    prev = None
    for e in ledger:
        if e["previous"] != prev or e["hash"] != digest(e):
            raise ValueError(f"ledger line for {e['target']} was changed after it was written")
        prev = e["hash"]


def append(path, entry):
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("a") as f:
        f.write(json.dumps(entry, separators=(",", ":")) + "\n")


# ---------------------------------------------------------------- observations and outcomes
def update_observed(store, town_obs, climate_days):
    """Keep every complete observed day: NOAA URMA (22+ hours), and for Moraga its own station (1,300+ minutes)."""
    days = store.setdefault("days", {})
    for i, rows in town_obs.items():
        if i == "moraga":
            continue
        for d, o in rows.items():
            if o.get("samples", 0) >= 22:
                days.setdefault(d, {})[i] = [o["high_f"], o["low_f"]]
    for d, o in climate_days.items():
        if o.get("samples", 0) >= 1300 and o.get("sampled_high_f") is not None:
            days.setdefault(d, {})["moraga"] = [o["sampled_high_f"], o["sampled_low_f"]]
    store["days"] = dict(sorted(days.items()))
    store["truth"] = {"default": "NOAA URMA 2.5 km analysis, 22 or more hours of the Pacific day", "moraga": "KCAMORAG71, our own station, 1,300 or more minutes of the day"}
    return store


def outcome(entry, seen):
    """What happened on a ledger day, and whether each correction helped. Waits for 80% of the locations."""
    locs = {i: r for i, r in entry["locations"].items() if i in seen}
    if len(locs) < .8 * len(entry["locations"]):
        return None
    out = {}
    for i, r in locs.items():
        miss = lambda k: [round(abs(r[k][p] - seen[i][p]), 1) for p in (0, 1)]
        a, b = miss("original"), miss("adaptive")
        out[i] = {"observed": seen[i], "original_miss": a, "adaptive_miss": b, "pattern": r["pattern"],
                  "helped": [None if r["adaptive"][p] == r["original"][p] else b[p] < a[p] for p in (0, 1)]}
    return {"target": entry["target"], "version": entry["version"], "ledger_hash": entry["hash"], "locations": out}


def feeds_now(locs):
    """The model feeds in this checkout: {model: {id: {day: [high, low]}}} and the time the newest was made."""
    out, newest = {m: {} for m in FEEDS}, None
    for l in locs:
        f = load(ROOT / f"{l['id']}_forecast_10day.json", {})
        if not f.get("generated_utc"):
            continue
        newest = max(newest or f["generated_utc"], f["generated_utc"], key=when)
        for m in FEEDS:
            t = (f.get("temperature_models") or {}).get(m) or {}
            out[m][l["id"]] = {d: [h, lo] for d, h, lo in zip(t.get("dates", []), t.get("high_f", []), t.get("low_f", [])) if h is not None and lo is not None}
    return out, newest


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--predictors", nargs=2, metavar=("FROM", "TO"))
    ap.add_argument("--workers", type=int, default=2)
    a = ap.parse_args()
    locs = places()
    A.mkdir(parents=True, exist_ok=True)
    pred = load(A / "predictors.json", {})
    save = lambda: (A / "predictors.json").write_text(json.dumps(pred, separators=(",", ":")).replace('"},"2', '"},\n"2').replace(']]},"2', ']]},\n"2') + "\n")
    if a.predictors:
        first, last = map(date.fromisoformat, a.predictors)
        days = [(first + timedelta(days=k)).isoformat() for k in range((last - first).days + 1)]
        for k in range(0, len(days), 20):
            add_predictors(pred, days[k:k + 20], locs, a.workers)
            save()
        print(f"predictors: {len(pred['days'])} days")
        return
    dwl, nws = load(V / "dwl_forecast_archive.json", {}), load(V / "nws_forecast_archive.json", {})
    obs = update_observed(load(A / "observed.json", {}), load(V / "town_observed_noaa.json", {}), load(ROOT / "climate_ledger_latest.json", {}).get("days", {}))
    (A / "observed.json").write_text(json.dumps(obs, separators=(",", ":")).replace(']},"2', ']},\n"2') + "\n")
    ledger = read_ledger()
    verify_chain(ledger)
    target = max(d for r in dwl.values() for d in r)
    if not any(e["target"] == target for e in ledger) and datetime.now(timezone.utc) < when(target + "T08:00Z"):
        yesterday = date.fromisoformat(target) - timedelta(days=1)
        add_predictors(pred, [(yesterday - timedelta(days=k)).isoformat() for k in range(4, -2, -1)], locs, a.workers)
        save()
        rows = {i: r[target] for i, r in dwl.items() if target in r}
        cutoff = min((r["issued"] for r in rows.values()), key=when)
        feeds, made = feeds_now(locs)
        if made is None or when(made) > when(cutoff):     # never use a feed newer than the forecast it is compared with
            print(f"model feeds from {made} are newer than the {cutoff} cutoff: left out")
            feeds, made = {}, None
        feeds = {m: {i: r[target] for i, r in x.items() if target in r} for m, x in feeds.items()}
        entry = forecast(target, locs, pred, obs["days"], load(V / "town_forecast_archive.json", {}), rows, {i: r.get(target) for i, r in nws.items()}, feeds, cutoff, made)
        if entry:
            entry = chain(entry, ledger)
            append(A / "ledger" / f"{target[:7]}.jsonl", entry)
            ledger.append(entry)
            print(f"shadow forecast saved for {target}: {len(entry['locations'])} locations, learned from {entry['learned_from']['days']} days")
    done = {json.loads(x)["target"] for x in (A / "outcomes.jsonl").read_text().splitlines()} if (A / "outcomes.jsonl").exists() else set()
    for e in ledger:
        if e["target"] not in done and (o := outcome(e, obs["days"].get(e["target"], {}))):
            append(A / "outcomes.jsonl", o)
    import adaptive_report
    adaptive_report.build()


if __name__ == "__main__":
    main()
