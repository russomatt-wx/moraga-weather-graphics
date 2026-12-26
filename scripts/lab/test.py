#!/usr/bin/env python3
"""Tests for the Lab package and checker: python scripts/lab/test.py   (no network; the grid tests need numpy)

fixtures/package.json is a real package (GFS run of Dec 26 2026 00Z); fixtures/sample.json was written from it."""
import copy
import json
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import build  # noqa: E402
import check  # noqa: E402

PKG, DOC = (json.loads((HERE / "fixtures" / f).read_text()) for f in ("package.json", "sample.json"))
passed = failed = 0


def ok(name, cond, detail=""):
    global passed, failed
    passed, failed = passed + bool(cond), failed + (not cond)
    print(("ok   " if cond else "FAIL ") + name + ("" if cond else f"  {detail}"))


def adding(cid, text=None, **fields):
    d = copy.deepcopy(DOC)
    x = d["synoptic_intelligence"] if cid == "synoptic_intelligence" else d["charts"].setdefault(cid, {})
    if text:
        x["analysis"] = x["analysis"].rsplit(". ", 1)[0] + ". " + text
    x.update(fields)
    return check.check(PKG, d)


ok("the sample passes", check.check(PKG, DOC) == {}, check.check(PKG, DOC))
for name, cid, text, want in [
    ("wrong height", "h500_f036", "Heights reach 590 dam.", "590 dam"), ("wrong jet speed", "jet300_f036", "The core reaches 210 knots.", "210 knots"),
    ("wrong temperature sign", "t850_f036", "Los Angeles is at -10°C.", "-10°C"), ("wrong moisture", "pwat_f036", "The Bay has 1.90 inches.", "1.90 inches"),
    ("wrong IVT without a unit", "ivt_f036", "IVT reaches 1400 at the coast.", "1400"), ("wrong pressure", "pacific_surface", "The low is at 930 mb.", "930 mb"),
    ("wrong difference", "pacific_surface", "The Bay is 25 mb higher than Eureka.", "25 mb"), ("wrong rain", "rain_14day", "One model has 6.5 inches.", "6.5 inches"),
    ("another map's day", "h500_f036", "Rain returns Wednesday.", "names Wednesday"), ("climatology", "h500_f036", "Heights are well below normal.", "climatology"),
    ("record", "ivt_f036", "This is a record plume.", "climatology"), ("best model", "rain_14day", "The ECMWF is the most accurate here.", "better than another"),
    ("newest is best", "h500_f036", "The newest run is more reliable.", "better than another"), ("trend that is not there", "h500_f036", "Runs have trended lower.", "trend"),
    ("atmospheric river not supported", "pwat_f036", "An atmospheric river waits offshore.", "atmospheric river"), ("moisture called rain", "pwat_f012", "High precipitable water means heavy rain.", "as rain"),
    ("850 mb turned into a high", "t850_f036", "The 850 mb air supports highs near 4°C.", "surface temperature"), ("imagery", "pacific_surface", "Satellite confirms the low.", "imagery"),
    ("drama", "synoptic_intelligence", "This is a historic pattern.", "historic"), ("synoptic number", "synoptic_intelligence", "IVT hits 1500 by Thursday.", "1500"),
]:
    r = adding(cid, text)
    ok("catches: " + name, any(want in p for p in r.get(cid, [])), r)
ok("a real trend is allowed", not any("trend" in p for p in adding("pwat_f012", "Recent runs have trended wetter.").get("pwat_f012", [])))
for name, cid, f, want in [("a changed run", "ivt_f036", {"model_run": "2026-12-26T06:00Z"}, "model_run"), ("another valid time", "ivt_f036", {"valid_time": "2026-12-26T12:00Z"}, "valid_time"), ("old numbers", "ivt_f036", {"fingerprint": "x"}, "fingerprint"),
                           ("a map whose time has passed", "ivt_f012", {"analysis": "x"}, "valid time has passed"), ("an unknown chart", "tornado", {"analysis": "x"}, "not a chart"), ("too short", "ivt_f036", {"analysis": "Quiet."}, "words"),
                           ("an unknown source", "synoptic_intelligence", {"source_ids": ["nope"]}, "source_ids")]:
    ok("catches: " + name, any(want in p for p in adding(cid, **f).get(cid, [])))
ok("catches: another package", "file" in check.check(PKG, {**DOC, "package_id": "x"}))

# Run-to-run changes and moisture spells.
C = datetime(2026, 1, 10, tzinfo=timezone.utc)
V = build.stamp(C + timedelta(hours=24))
feat = lambda h, i=0, plume=None: {"h500": {"height_dam": {"Bay Area": h}}, "ivt": {"bay": i, "norcal_coast_max": i, "plume_250_reaching_norcal": plume}}
runs = lambda v: [(C - timedelta(hours=6 * k), {"times": {V: feat(x)}}) for k, x in reversed(list(enumerate(reversed(v))))]
trend = lambda v: build.compare(runs(v), C, C + timedelta(hours=24), ["bay_height_dam"])["bay_height_dam"]
ok("four runs falling is a trend", trend([560, 558, 556, 555])["sustained_trend"])
ok("two runs are not a trend", not trend([560, 550])["sustained_trend"])
ok("a wobble is not a trend", not trend([560, 555, 557, 550])["sustained_trend"])
ok("a tiny drift is not a trend", not trend([560, 559.8, 559.5, 559.2])["sustained_trend"])
ok("changes are signed", trend([560, 558, 556, 555])["change_from_6h_older_run"] == -1)
ok("no comparison without the current run", "bay_height_dam" not in build.compare(runs([560, 558, 555])[:-1], C, C + timedelta(hours=24), ["bay_height_dam"]))
long, wide = {"length_miles": 1600, "mean_width_miles": 300}, {"length_miles": 1600, "mean_width_miles": 1100}
spell = lambda n, p: build.moisture_episodes({build.stamp(C + timedelta(hours=6 * k)): feat(560, 500 if 1 <= k <= n else 50, p) for k in range(n + 3)})
ok("a long, narrow, lasting plume may be called an atmospheric river", spell(4, long)[0]["atmospheric_river_wording_supported"])
ok("one strong value may not", not spell(1, long)[0]["atmospheric_river_wording_supported"])
ok("a broad blob may not", not spell(4, wide)[0]["atmospheric_river_wording_supported"])
ok("spell length", spell(4, long)[0]["duration_hours"] == 18)

try:
    import numpy as np
    import fields as F
except ImportError:
    print("skip grid tests (numpy not installed)")
else:
    la, lo = np.arange(65, 14, -1.0), np.arange(-180, -99, 1.0)
    X, Y = np.meshgrid(lo, la)
    ok("value at a point", abs(F.at(X + 2 * Y, la, lo, (37.8, -122.2)) - (-122.2 + 75.6)) < 1e-6)
    low = 1015 - 40 * np.exp(-((X + 140) ** 2 + (Y - 45) ** 2) / 40)
    c = F.centers(low, la, lo, True, 5, 3)
    ok("finds one low, in the right place", len(c) == 1 and (c[0][2]["lat"], c[0][2]["lon"]) == (45, -140), c)
    ok("no high where there is none", F.centers(low, la, lo, False, 5, 3) == [])
    w = F.wave_axes(5600 + 100 * np.cos((X + 140) / 40 * 2 * np.pi + np.pi), la, lo)
    ok("trough and ridge longitudes", any(abs(t["lon"] + 140) <= 2 for t in w["troughs"]) and any(abs(t["lon"] + 120) <= 2 for t in w["ridges"]), w)
    q = np.where((abs(Y - 38) <= 1.5) & (X <= -122) & (X >= -152), 600, 20)
    p = F.plume(q, la, lo, (36, 41, -126, -121))
    ok("plume length and width", 1500 < p["length_miles"] < 1800 and 150 < p["mean_width_miles"] < 260, p)
    ok("no plume away from the coast", F.plume(np.where(X < -140, 600, 20), la, lo, (36, 41, -126, -121)) is None)
    ok("wind direction names", F.compass(F.from_dir(10, 10)) == "southwest" and F.compass(F.from_dir(0, -5)) == "north")
    f = {(v, f"{k} mb"): np.full((2, 2), {"SPFH": 0.01, "UGRD": 10.0, "VGRD": 0.0}[v]) for v in ("SPFH", "UGRD", "VGRD") for k in F.IVT_LEVELS}
    ok("moisture transport integral", abs(F.moisture_flux(f)[0][0, 0] - 0.1 * 70000 / 9.80665) < 1e-6)
print(f"{passed} passed, {failed} failed")
sys.exit(bool(failed))
