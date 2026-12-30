#!/usr/bin/env python3
"""Regression tests for the shadow forecasts: no data from after the cutoff, nothing rewritten, sane corrections.
  python scripts/adaptive_temps_test.py        (numpy only, no network)
"""
import copy
import json
import sys
from datetime import date, timedelta
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
import adaptive_temps as at  # noqa: E402

n = 0


def ok(cond, what):
    global n
    assert cond, what
    n += 1


def refused(fn, what):
    try:
        fn()
    except ValueError:
        return ok(True, what)
    ok(False, what)


# A small made-up world: 4 places, HRRR 4 too warm on sunny days and right on cloudy ones; Moraga 6 too cool.
locs = [{"id": i} for i in ("moraga", "a", "b", "c")]
days = [(date(2026, 1, 1) + timedelta(days=k)).isoformat() for k in range(60)]
target = days[-1]
pred, obs = {"days": {}}, {}
for k, d in enumerate(days):
    sunny = k % 2 == 1
    row = [60, 40, 10 if sunny else 90, 10 if sunny else 90, 5 if sunny else 90, 95 if sunny else 20, 3, 6, 2, 1 if sunny else -2, 5, 0, 0, 5]
    pred["days"][d] = {"run": "r", "published": f"{days[max(k - 1, 0)]}T08:00Z", "v": [row for _ in locs]}
    obs[d] = {l["id"]: [66, 40] if l["id"] == "moraga" else [56 if sunny else 60, 40] for l in locs}
issued = f"{days[-2]}T10:00:00+00:00"
pub = {l["id"]: {"high_f": 60, "low_f": 40, "raw_high_f": 60, "raw_low_f": 41, "issued": issued} for l in locs}
run = lambda o=obs, p=pred, t=target: at.forecast(t, locs, p, o, {}, pub, {}, {}, issued)
e = run()

ok(e["locations"]["a"]["hrrr_correction"][0] < -3, "a sunny target day learns the sunny-day error, not the average of all days")
ok(e["locations"]["moraga"]["hrrr_correction"][0] > 3, "Moraga learns its own error, with the opposite sign")
ok(abs(e["locations"]["a"]["hrrr_correction"][1]) < .5, "lows are learned separately from highs")
o2 = copy.deepcopy(obs)
for d in days:
    o2[d]["moraga"] = [90, 10]
ok(run(o2)["locations"]["a"]["adaptive_exact"] == e["locations"]["a"]["adaptive_exact"], "Moraga's own station never changes another location")

# Nothing after the cutoff can matter.
o3 = copy.deepcopy(obs)
for d in days[-at.LAG_DAYS:]:
    o3[d] = {i: [120, -20] for i in o3[d]}
ok(run(o3)["locations"] == e["locations"], "observations from the last three days (and the target) are not used")
ok(e["learned_from"]["last"] == days[-1 - at.LAG_DAYS], "learning stops three days before the target")
p2 = copy.deepcopy(pred)
p2["days"][target]["published"] = f"{days[-2]}T10:01Z"
refused(lambda: run(p=p2), "an HRRR run published after the cutoff is refused")
refused(lambda: at.check_cutoff({"feeds": None}, issued), "an input with no publication time is refused")
refused(lambda: at.forecast(target, locs, pred, obs, {}, pub, {}, {m: {} for m in at.FEEDS}, issued, target + "T00:00Z"), "model feeds newer than the cutoff are refused")

# Small samples are pulled toward zero.
one = np.full((1, 3), 5.)
few = at.pattern_correction(one, np.zeros((1, 3, 2)), ["2026-01-01"], np.zeros((3, 2)), "2026-01-10", None, .5, 3, 4)[0]
many = at.pattern_correction(np.full((40, 3), 5.), np.zeros((40, 3, 2)), ["2026-01-01"] * 40, np.zeros((3, 2)), "2026-01-10", None, .5, 3, 4)[0]
ok(0 < few[0] < 2 < 4.5 < many[0] <= 5, "one similar day moves a forecast much less than forty")
ok(run(obs, {"days": {d: pred["days"][d] for d in days[-15:]}}) is None, "too little history gives no forecast")
ok(e["locations"]["a"]["original"] == [60, 40] and e["locations"]["a"]["published"] == [60, 40], "the original forecast is stored as issued")

# Patterns come from forecast fields only.
base = dict(night_cloud=10, am_low=0, mid_low=0, sun=95, night_wind=2, day_wind=5, onshore=1, inversion=3, t925=8, airmass=0, rain=0, dew_gap=5)
pat = lambda **k: tuple(str(x[0]) for x in at.regimes([[{**base, **k}[f] for f in at.PATTERN]]))
ok(pat() == ("heating", "inversion"), "clear and calm")
ok(pat(am_low=80, mid_low=70, sun=30) == ("stratus", "stratus"), "low cloud")
ok(pat(rain=10) == ("rain", "rain") and pat(rain=10, airmass=-6) == ("front", "front"), "rain and fronts")
ok(pat(day_wind=20, night_wind=12) == ("windy", "windy"), "wind")
ok(set(at.DAY) | set(at.NIGHT) == {"front", "rain", "stratus", "windy", "inversion", "heating", "mixed"}, "pattern names")

# The ledger only grows.
early = at.datetime(2026, 2, 28, 12, tzinfo=at.timezone.utc)
first = at.chain(e, [], early)
second = at.chain({**e, "target": "2026-03-02"}, [first], early)
refused(lambda: at.chain({**e, "target": "2026-02-28"}, [first], early), "a live forecast cannot be written after its day began")
at.verify_chain([first, second])
ok(second["previous"] == first["hash"], "lines are chained")
refused(lambda: at.chain(e, [first], early), "a day already saved cannot be saved again")
bad = copy.deepcopy(first)
bad["locations"]["a"]["original"][0] = 61
refused(lambda: at.verify_chain([bad, second]), "an edited line is detected")
o = at.outcome(first, {i: [57, 40] for i in ("moraga", "a", "b", "c")})
ok(o["locations"]["a"]["helped"][0] is True and o["locations"]["a"]["original_miss"][0] == 3, "the outcome records whether the correction helped")
ok(at.outcome(first, {"a": [57, 40]}) is None, "no outcome until most locations are in")

# The stored files.
at.verify_chain(at.read_ledger())
retro, dwl = at.load(at.A / "retrospective.json", {}), at.load(at.V / "dwl_forecast_archive.json", {})
for d, x in retro.items():
    at.check_cutoff({"HRRR": x["inputs"]["HRRR"]["published"], **({"feeds": x["inputs"]["feeds"]["published"]} if "feeds" in x["inputs"] else {})}, x["cutoff"])
    assert at.ordinal(x["learned_from"]["last"]) <= at.ordinal(d) - at.LAG_DAYS and x["kind"] == "retrospective"
    for i, r in x["locations"].items():
        a = dwl.get(i, {}).get(d)
        assert not a or [a["high_f"], a["low_f"]] == r["original"], f"{i} {d}: archive and replay disagree"
ok(True, "every stored replay day obeys the cutoff and matches the archive")
sc, pf = at.load(at.V / "scorecard.json", {}), at.load(at.V / "performance.json", {})
if pf and sc.get("latest_date") == pf["latest_date"]:
    ok(set(d["date"] for d in sc["daily"]) <= set(pf["dates"]), "the page covers the same days as the public scorecard")
print(f"{n} checks passed")
