#!/usr/bin/env python3
"""verification/performance.json for the public Forecast Performance page (performance.html).

Holds one signed error per day, location and series, so every number on the page is worked out from the same matched
location-days. The rules for which days count are forecast_vs_nws.py's: both forecasts saved, a complete observation, and
trailing days held back until 80% of locations are in, so "original" and NWS agree with scorecard.json.

Series: original = the forecast the site published, before any adaptive correction. adaptive = the experimental forecast
(retrospective replay, then live shadow). nws = National Weather Service. before_blend = our own models before the NWS blend
(the comparable baseline for the Dec 10 upgrade).
"""
import json
import sys
from datetime import date, datetime, timezone
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
import adaptive_temps as at  # noqa: E402
import forecast_vs_nws as fvn  # noqa: E402

KEEP = 90
SERIES = ("original", "adaptive", "nws", "before_blend")


def swing_class(obs, i):
    """A location's typical day-to-night range, from its own observations: the page's microclimate filter."""
    r = [d[i][0] - d[i][1] for d in obs.values() if i in d]
    if len(r) < 60:
        return None, None
    m = sum(r) / len(r)
    return ("small" if m < 13 else "moderate" if m < 18 else "large"), round(m, 1)


def evidence(orig, adap):
    """Average gain with a 90% range from resampling whole days, and on how many days the adaptive forecast was closer."""
    g = np.array([np.nanmean(np.abs(a) - np.abs(b)) for a, b in zip(orig, adap)])
    if len(g) < 5:
        return None
    pick = np.random.default_rng(1).integers(0, len(g), (4000, len(g)))
    lo, hi = np.percentile(g[pick].mean(1), [5, 95])
    return {"days": len(g), "days_better": int((g > 0).sum()), "gain": round(float(g.mean()), 2), "low": round(float(lo), 2), "high": round(float(hi), 2)}


def build():
    locs = at.places()
    ids = [l["id"] for l in locs]
    obs, nws, dwl = fvn.load("town_observed_noaa.json"), fvn.load("nws_forecast_archive.json"), fvn.load("dwl_forecast_archive.json")
    for t, days in fvn.station_truth().items():
        if len(days) >= 7:
            obs[t] = days
    adaptive = {**at.load(at.A / "retrospective.json", {}), **{e["target"]: e for e in at.read_ledger()}}
    pred, seen = at.load(at.A / "predictors.json", {"days": {}})["days"], at.load(at.A / "observed.json", {"days": {}})["days"]
    dates = sorted({d for i in ids for d in obs.get(i, {}) if d in dwl.get(i, {}) and d in nws.get(i, {}) and obs[i][d].get("samples", 0) >= 22})
    count = {d: sum(1 for i in ids if obs.get(i, {}).get(d, {}).get("samples", 0) >= 22 and d in dwl.get(i, {}) and d in nws.get(i, {})) for d in dates}
    while len(dates) > 1 and count[dates[-1]] < .8 * max(count[d] for d in dates[-8:-1]):
        dates.pop()
    dates = [d for d in dates if at.ordinal(d) > at.ordinal(dates[-1]) - KEEP]
    err = {s: [[], []] for s in SERIES}
    patterns, kinds, station = [], [], []
    for d in dates:
        a, rows = adaptive.get(d), {s: ([], []) for s in SERIES}
        for i in ids:
            o, p, n = obs.get(i, {}).get(d), dwl.get(i, {}).get(d), nws.get(i, {}).get(d)
            good = o and p and n and o.get("samples", 0) >= 22 and n.get("low_f") is not None
            x = (a or {"locations": {}})["locations"].get(i)
            for k, (f, truth) in enumerate((("high", "high_f"), ("low", "low_f"))):
                put = lambda s, v: rows[s][k].append(None if not good or v is None else round((v - o[truth]) * 10))
                put("original", p and p[truth])
                put("nws", n and n[truth])
                put("before_blend", p and p.get(f"raw_{truth}"))
                put("adaptive", x and x["adaptive"][k])
                if x and good and x["original"][k] != p[truth]:
                    raise ValueError(f"{i} {d}: the archived forecast no longer matches the ledger")
        for s in SERIES:
            for k in (0, 1):
                err[s][k].append(rows[s][k])
        pat = at.regimes([r[2:] for r in pred[d]["v"]]) if d in pred and all(None not in r for r in pred[d]["v"]) else None
        patterns.append([[str(x) for x in part] for part in pat] if pat else None)
        kinds.append(a["kind"] if a else None)
        if a and "moraga" in a["locations"] and d in obs.get("moraga", {}):
            x, o = a["locations"]["moraga"], obs["moraga"][d]
            station.append({"date": d, "kind": a["kind"], "observed": [o["high_f"], o["low_f"]], **{k: x[k] for k in ("original", "adaptive", "nws", "before_nws_blend", "hrrr", "hrrr_correction", "similar_days", "pattern")}})
    codes = [list(at.DAY), list(at.NIGHT)]
    arr = lambda s, k: np.array([[np.nan if v is None else v / 10 for v in r] for r in err[s][k]], float)
    tested = [j for j, k in enumerate(kinds) if k]
    out = {"generated_utc": datetime.now(timezone.utc).isoformat(timespec="minutes"), "latest_date": dates[-1], "dates": dates, "kinds": kinds,
           "adaptive": {"version": at.VERSION, "status": "experimental", "retrospective_days": kinds.count("retrospective"), "live_days": kinds.count("shadow"),
                        "issued_not_scored": sorted(d for d, e in adaptive.items() if e["kind"] == "shadow" and d > dates[-1]),
                        "evidence": {f: evidence(arr("original", k)[tested], arr("adaptive", k)[tested]) for k, f in enumerate(("high", "low"))} if tested else None},
           "upgrades": [{"id": "nws-blend", "date": at.UPGRADE, "label": "NWS blend added", "status": "published", "baseline": "before_blend", "after": "original"}],
           "pattern_names": [at.DAY, at.NIGHT], "pattern_codes": codes,
           "patterns": [None if p is None else ["".join(str(codes[k].index(x)) for x in p[k]) for k in (0, 1)] for p in patterns],
           "locations": [{"id": l["id"], "key": l["key"], "name": l["neighborhood"], "area": l.get("area"), "region": l.get("region"),
                          **dict(zip(("swing", "swing_f"), swing_class(seen, l["id"]))), "truth": fvn.STATION_TRUTH_NOTE.get(l["id"], "NOAA URMA")} for l in locs],
           "errors_tenths_f": {s: {"high": err[s][0], "low": err[s][1]} for s in SERIES}, "station_days": station}
    (at.V / "performance.json").write_text(json.dumps(out, separators=(",", ":")) + "\n")
    return out


if __name__ == "__main__":
    build()
