#!/usr/bin/env python3
"""Score Diablo Labs vs the National Weather Service on next-day highs and lows, per location.

Truth: NOAA URMA observed daily high/low at each location (verification/town_observed_noaa.json).
Only days where both forecasts were saved and the observation is complete are scored, so the
comparison is like-for-like.

Writes verification/forecast_vs_nws.json.
"""
import json
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
V = ROOT / "verification"


def load(name):
    try:
        return json.loads((V / name).read_text())
    except (OSError, ValueError):
        return {}


def station_truth():
    """Moraga is scored against the site owner's own station (KCAMORAG71, minute data published by
    the private repo as climate_ledger_latest.json). NOAA's 2.5 km grid smooths out Moraga's valley
    climate (afternoons 4-8 degrees warmer, nights 4-8 colder), which rewarded forecasts that were
    too flat there. Only near-complete days (>= 1300 of 1440 minutes) are used."""
    try:
        days = json.loads((ROOT / "climate_ledger_latest.json").read_text()).get("days", {})
    except (OSError, ValueError):
        return {}
    return {"moraga": {d: {"high_f": v["sampled_high_f"], "low_f": v["sampled_low_f"], "samples": 24}
                       for d, v in days.items() if v.get("samples", 0) >= 1300 and v.get("sampled_high_f") is not None}}


STATION_TRUTH_NOTE = {"moraga": "KCAMORAG71 (our own station)"}


def nws_archive():
    """The saved NWS forecasts, with the right night's low on days when the wrong one was saved (nws_low_corrections.json)."""
    nws = load("nws_forecast_archive.json")
    for town, days in load("nws_low_corrections.json").get("towns", {}).items():
        for d, fix in days.items():
            if d in nws.get(town, {}):
                nws[town][d]["low_f"] = fix["low_f"]
    return nws


def main():
    obs, nws, dwl = load("town_observed_noaa.json"), nws_archive(), load("dwl_forecast_archive.json")
    for town, days in station_truth().items():
        if len(days) >= 7:
            obs[town] = days
    names = {l["id"]: l.get("short") or l["neighborhood"] for l in json.loads((ROOT / "locations.json").read_text())["locations"]}
    towns, all_rows, all_rows_by_town = {}, [], {}
    for t in sorted(set(nws) & set(dwl) & set(obs)):
        rows = []
        for d, o in obs[t].items():
            a, b = dwl[t].get(d), nws[t].get(d)
            if not a or not b or o.get("samples", 0) < 22:
                continue
            r = {"date": d, "obs_high": o["high_f"], "obs_low": o["low_f"], "dwl_high": a["high_f"], "dwl_low": a["low_f"], "nws_high": b["high_f"], "nws_low": b.get("low_f"),
                 "raw_high": a.get("raw_high_f", a["high_f"]), "raw_low": a.get("raw_low_f", a["low_f"])}
            rows.append(r)
        if not rows:
            continue
        mae = lambda k, ob: round(sum(abs(r[k] - r[ob]) for r in rows if r[k] is not None) / max(1, sum(1 for r in rows if r[k] is not None)), 2)
        towns[t] = {"name": names.get(t, t), "days": len(rows), "truth": STATION_TRUTH_NOTE.get(t, "NOAA URMA"),
                    "dwl_high_mae": mae("dwl_high", "obs_high"), "nws_high_mae": mae("nws_high", "obs_high"),
                    "dwl_low_mae": mae("dwl_low", "obs_low"), "nws_low_mae": mae("nws_low", "obs_low"),
                    "dwl_wins": sum(1 for r in rows if abs(r["dwl_high"] - r["obs_high"]) + abs(r["dwl_low"] - r["obs_low"]) < abs(r["nws_high"] - r["obs_high"]) + abs((r["nws_low"] if r["nws_low"] is not None else r["obs_low"]) - r["obs_low"]))}
        # Learned NWS blend weight for this location (what the site uses): the weight that best combines our
        # own models (before any NWS blend) with NWS, shrunk toward the tested defaults while data is thin.
        for phase, raw_k, nws_k, obs_k, default in (("high", "raw_high", "nws_high", "obs_high", 0.65), ("low", "raw_low", "nws_low", "obs_low", 0.5)):
            pts = [r for r in rows if r[raw_k] is not None and r[nws_k] is not None]
            if pts:
                best = min((sum(abs(w * r[nws_k] + (1 - w) * r[raw_k] - r[obs_k]) for r in pts), w) for w in [i / 20 for i in range(21)])[1]
                towns[t][f"nws_weight_{phase}"] = round((len(pts) * best + 10 * default) / (len(pts) + 10), 2)
        all_rows += rows
        all_rows_by_town[t] = rows
    out = {"generated_utc": datetime.now(timezone.utc).isoformat(timespec="minutes"), "truth": "NOAA URMA observed daily high/low",
           "lead": "next day (forecasts saved the evening before)", "towns": towns}
    if all_rows:
        n = len(all_rows)
        out["overall"] = {"location_days": n,
                          "dwl_high_mae": round(sum(abs(r["dwl_high"] - r["obs_high"]) for r in all_rows) / n, 2),
                          "nws_high_mae": round(sum(abs(r["nws_high"] - r["obs_high"]) for r in all_rows) / n, 2),
                          "dwl_low_mae": round(sum(abs(r["dwl_low"] - r["obs_low"]) for r in all_rows) / n, 2),
                          "nws_low_mae": round(sum(abs(r["nws_low"] - r["obs_low"]) for r in all_rows if r["nws_low"] is not None) / max(1, sum(1 for r in all_rows if r["nws_low"] is not None)), 2)}
    (V / "forecast_vs_nws.json").write_text(json.dumps(out, indent=1) + "\n")
    write_scorecard(all_rows_by_town, names)
    print(json.dumps(out.get("overall", {"location_days": 0})))


UPGRADE_DATE = "2026-12-10"  # NWS blend went live on the site


def summarize(rows):
    """Plain-language numbers for the public scorecard (rows need both forecasts)."""
    rows = [r for r in rows if r["nws_low"] is not None]
    n = len(rows)
    if not n:
        return None
    err = lambda k, o: [abs(r[k] - r[o]) for r in rows]
    dh, dl, nh, nl = err("dwl_high", "obs_high"), err("dwl_low", "obs_low"), err("nws_high", "obs_high"), err("nws_low", "obs_low")
    ours = [a + b for a, b in zip(dh, dl)]
    theirs = [a + b for a, b in zip(nh, nl)]
    r2 = lambda x: round(x, 2)
    bias = lambda k, o: r2(sum(r[k] - r[o] for r in rows) / n)
    return {"location_days": n, "days": len({r["date"] for r in rows}),
            # Every high and low together: the one overall number.
            "dwl_all": r2(sum(ours) / (2 * n)), "nws_all": r2(sum(theirs) / (2 * n)),
            "dwl_high_bias": bias("dwl_high", "obs_high"), "dwl_low_bias": bias("dwl_low", "obs_low"),
            "dwl_high": r2(sum(dh) / n), "nws_high": r2(sum(nh) / n), "dwl_low": r2(sum(dl) / n), "nws_low": r2(sum(nl) / n),
            "dwl_within3": r2(sum(1 for e in dh + dl if e <= 3) / (2 * n)), "nws_within3": r2(sum(1 for e in nh + nl if e <= 3) / (2 * n)),
            "wins": sum(1 for a, b in zip(ours, theirs) if a < b), "losses": sum(1 for a, b in zip(ours, theirs) if a > b),
            "ties": sum(1 for a, b in zip(ours, theirs) if a == b)}


def candidates(rows):
    """Models being tested (verification/short_range_archive.json): their own misses, and what an even mix with
    the forecast shown would have missed, always on the same location-days as the forecast shown.
    Days before the Dec 10 upgrade are left out: they would flatter every candidate."""
    arch, out = load("short_range_archive.json"), []
    for m in ("HRRR", "RRFS", "NBM"):
        got = [(r, arch.get(r["loc"], {}).get(r["date"], {}).get(m)) for r in rows]
        got = [(r, v) for r, v in got if v]
        n = len(got)
        avg = lambda f: round(sum(f(r, v) for r, v in got) / n, 2)
        out.append({"model": m, "location_days": n, "days": len({r["date"] for r, _ in got}), **({} if not n else {
            f"{who}_{p}": avg(lambda r, v, i=i, p=p, f=f: abs(f(r[f"dwl_{p}"], v[i]) - r[f"obs_{p}"]))
            for i, p in enumerate(("high", "low")) for who, f in (("shown", lambda a, b: a), ("model", lambda a, b: b), ("mix", lambda a, b: (a + b) / 2))})})
    return out


def write_scorecard(by_town, names):
    """verification/scorecard.json: the public "how did we do" page. Shows exactly what the site
    displayed the evening before each day, scored against NOAA's observed temperatures."""
    locs = {l["id"]: l for l in json.loads((ROOT / "locations.json").read_text())["locations"]}
    rows = [dict(r, loc=t) for t, rs in by_town.items() for r in rs]
    dates = sorted({r["date"] for r in rows})
    # Moraga's own station completes a day at midnight; NOAA's analysis for the other locations lands
    # hours later. Hold back trailing days that are mostly unscored, so "Latest" and the chart never
    # describe one location as if it were the whole day (Dec 21: 1 of 57 scored).
    count = {d: sum(1 for r in rows if r["date"] == d) for d in dates}
    while len(dates) > 1 and count[dates[-1]] < 0.8 * max(count[d] for d in dates[-8:-1]):
        dates.pop()
    rows = [r for r in rows if r["date"] <= dates[-1]] if dates else rows
    if not dates:
        return
    daily = []
    for d in dates[-60:]:
        s = summarize([r for r in rows if r["date"] == d])
        if s:
            daily.append(dict(s, date=d))
    win = lambda k: [r for r in rows if r["date"] in set(dates[-k:])]
    places = []
    for t, rs in sorted(by_town.items(), key=lambda kv: names.get(kv[0], kv[0])):
        rs = [r for r in rs if r["date"] <= dates[-1]]
        if not rs:
            continue
        recent = [r for r in rs if r["date"] in set(dates[-30:])]
        s = summarize(recent)
        if not s:
            continue
        last = max(rs, key=lambda r: r["date"])
        since = lambda k: [r for r in rs if r["date"] in set(dates[-k:])]
        l = locs.get(t, {})
        places.append({"id": t, "key": l.get("key"), "name": l.get("neighborhood") or names.get(t, t), "area": l.get("area"), "region": l.get("region"),
                       "last30": s, "yesterday": summarize(since(1)), "last7": summarize(since(7)),
                       "since_upgrade": summarize([r for r in rs if r["date"] >= UPGRADE_DATE]), "latest": {k: last[k] for k in ("date", "obs_high", "obs_low", "dwl_high", "dwl_low", "nws_high", "nws_low")},
                       "truth": STATION_TRUTH_NOTE.get(t)})
    card = {"generated_utc": datetime.now(timezone.utc).isoformat(timespec="minutes"),
            "truth": "NOAA URMA observed daily high and low at each location (Moraga: our own station)",
            "lead": "Next-day forecast as shown on the site the evening before",
            "competitor": "National Weather Service point forecast, saved at the same time",
            "upgrade_date": UPGRADE_DATE, "latest_date": dates[-1],
            "windows": {"yesterday": summarize(win(1)), "last7": summarize(win(7)), "last30": summarize(win(30)),
                        "since_upgrade": summarize([r for r in rows if r["date"] >= UPGRADE_DATE])},
            "daily": daily, "testing": candidates([r for r in win(30) if r["date"] >= UPGRADE_DATE]), "locations": places}
    (V / "scorecard.json").write_text(json.dumps(card, separators=(",", ":")) + "\n")


if __name__ == "__main__":
    main()
