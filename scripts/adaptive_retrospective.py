#!/usr/bin/env python3
"""Replay the adaptive forecast for past days, exactly as it would have been issued. A test, not a record of forecasts.

Uses the same code as the nightly shadow forecast (adaptive_temps.forecast), the forecast archive's own cutoff for each day,
and the model feeds as they stood in this repository at that cutoff (verification/adaptive/asof_feeds.json, rebuilt from git
history with --feeds). The result is frozen: a day already in retrospective.json is never replayed again.

  python scripts/adaptive_retrospective.py --feeds       rebuild asof_feeds.json (needs full git history)
  python scripts/adaptive_retrospective.py               replay days from the Dec 10 upgrade that are not there yet
"""
import argparse
import json
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import adaptive_temps as at  # noqa: E402

FEED = "_forecast_10day.json"


def git(*a):
    return subprocess.run(["git", "-C", str(at.ROOT), *a], check=True, capture_output=True, text=True).stdout


def cutoffs(dwl):
    days = sorted({d for r in dwl.values() for d in r if d >= at.UPGRADE})
    return {d: min((r[d]["issued"] for r in dwl.values() if d in r), key=at.when) for d in days}


def rebuild_feeds(dwl, locs):
    commits = sorted((int(t), sha) for sha, t in (x.split() for x in git("log", "--format=%H %ct", "--", locs[1]["id"] + FEED).splitlines()))
    out = {}
    for day, cut in cutoffs(dwl).items():
        limit, best = at.when(cut).timestamp(), None
        for t, sha in commits:
            if t <= limit:
                best = (t, sha)
        if not best:
            continue
        got = {m: {} for m in at.FEEDS}
        for l in locs:
            try:
                f = json.loads(git("show", f"{best[1]}:{l['id']}{FEED}"))
            except (subprocess.CalledProcessError, ValueError):
                continue
            for m in at.FEEDS:
                t = f.get("temperature_models", {}).get(m) or {}
                if day in t.get("dates", []):
                    k = t["dates"].index(day)
                    if t["high_f"][k] is not None and t["low_f"][k] is not None:
                        got[m][l["id"]] = [t["high_f"][k], t["low_f"][k]]
        out[day] = {"published": at.iso(datetime.fromtimestamp(best[0], timezone.utc)), "commit": best[1][:10], "models": got}
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--feeds", action="store_true")
    a = ap.parse_args()
    locs, dwl, nws = at.places(), at.load(at.V / "dwl_forecast_archive.json", {}), at.load(at.V / "nws_forecast_archive.json", {})
    path = at.A / "asof_feeds.json"
    if a.feeds:
        path.write_text(json.dumps(rebuild_feeds(dwl, locs), separators=(",", ":")) + "\n")
        return
    feeds, pred, obs = at.load(path, {}), at.load(at.A / "predictors.json", {}), at.load(at.A / "observed.json", {})["days"]
    train, out = at.load(at.V / "town_forecast_archive.json", {}), at.load(at.A / "retrospective.json", {})
    live = {e["target"] for e in at.read_ledger()}
    for day, cut in cutoffs(dwl).items():
        if day in out or day in live or day not in feeds or day not in obs:   # finished days only
            continue
        f = feeds[day]
        e = at.forecast(day, locs, pred, obs, train, {i: r[day] for i, r in dwl.items() if day in r}, {i: r.get(day) for i, r in nws.items()}, f["models"], cut, f["published"])
        if e:
            out[day] = {**e, "kind": "retrospective"}
    (at.A / "retrospective.json").write_text(json.dumps(out, separators=(",", ":")).replace('}},"2', '}},\n"2') + "\n")
    print(f"retrospective: {len(out)} days")


if __name__ == "__main__":
    main()
