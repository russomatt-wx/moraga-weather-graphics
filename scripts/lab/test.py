#!/usr/bin/env python3
"""Tests for the Lab package and checker: python scripts/lab/test.py   (no network; the grid tests need numpy)

fixtures/package.json is a real package (GFS run of Dec 26 2026 12Z); fixtures/sample.json was written from it."""
import copy
import json
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import build  # noqa: E402
import check  # noqa: E402
import hypotheses as H  # noqa: E402
import publish  # noqa: E402

PKG, DOC = (json.loads((HERE / "fixtures" / f).read_text()) for f in ("package.json", "sample.json"))
passed = failed = 0


def ok(name, cond, detail=""):
    global passed, failed
    passed, failed = passed + bool(cond), failed + (not cond)
    print(("ok   " if cond else "FAIL ") + name + ("" if cond else f"  {detail}"))


def adding(cid, text=None, **fields):
    d = copy.deepcopy(DOC)
    x = d["synoptic_intelligence"] if cid == "synoptic_intelligence" else d["working_hypothesis"] if cid == "working_hypothesis" else d["charts"].setdefault(cid, {})
    if text and cid == "synoptic_intelligence":
        x["sections"][-1]["text"] += " " + text
    elif text:
        x["analysis"] = x["analysis"].rsplit(". ", 1)[0] + ". " + text
    x.update(fields)
    return check.check(PKG, d)


ok("the sample passes", check.check(PKG, DOC) == {}, check.check(PKG, DOC))
for name, cid, text, want in [
    ("wrong height", "h500_f036", "Heights reach 590 dam.", "590 dam"), ("wrong jet speed", "jet300_f036", "The core reaches 230 knots.", "230 knots"),
    ("wrong temperature sign", "t850_f036", "The Bay is at -10°C.", "-10°C"), ("wrong moisture", "pwat_f036", "The Bay has 1.90 inches.", "1.90 inches"),
    ("wrong IVT", "ivt_f036", "IVT reaches 1400 kg/m/s at the coast.", "1400"), ("wrong pressure", "pacific_surface", "The low is at 930 mb.", "930 mb"),
    ("wrong difference", "pacific_surface", "The Bay is 25 mb higher than Eureka.", "25 mb"), ("wrong rain", "rain_14day", "One model has 6.5 inches.", "6.5 inches"),
    ("a right number on the wrong day", "synoptic_intelligence", "On Sunday vapor transport over the Bay reaches 940 kg/m/s.", "940"), ("a wrong chance", "rain_14day", "Moraga has a 40 percent chance of half an inch on Wednesday.", "40 percent"),
    ("another map's day", "h500_f036", "Rain falls Wednesday.", "names Wednesday"), ("climatology", "h500_f036", "Heights are well below normal.", "climatology"),
    ("record", "ivt_f036", "This is a record plume.", "climatology"), ("best model", "rain_14day", "The ECMWF is the most accurate here.", "better than another"),
    ("newest is best", "h500_f036", "The newest run is more reliable.", "better than another"), ("trend that is not there", "h500_f036", "Runs have trended lower.", "trend"),
    ("moisture called rain", "pwat_f012", "High precipitable water means heavy rain.", "as rain"), ("850 mb turned into a high", "t850_f036", "The 850 mb air supports highs near 8°C.", "surface temperature"),
    ("imagery", "pacific_surface", "Satellite confirms the low.", "imagery"), ("drama", "synoptic_intelligence", "This is a historic pattern.", "historic"),
    ("cold advection that is not there", "h500_f036", "Cold advection dominates here.", "drivers do not show"), ("an inversion that is not there", "h500_f036", "A strong inversion caps the coast.", "drivers do not show"),
    ("offshore flow that is not there", "synoptic_intelligence", "Offshore flow dries the hills Tuesday.", "drivers do not show"), ("upslope on the wrong day", "synoptic_intelligence", "Upslope flow soaks the hills on Sunday.", "drivers do not show"),
    ("agreement that is not there", "synoptic_intelligence", "The models agree on Wednesday's plume.", "says the models agree"), ("disagreement that is not there", "h500_f036", "The models differ on heights.", "differ where they do not"),
    ("run consistency sold as proof", "h500_f036", "Four straight runs confirm the ridge.", "independent evidence"), ("too much precision", "h500_f036", "Heights reach 571.0 dam.", "more precise"),
    ("unrounded IVT", "ivt_f036", "Transport is 68 kg/m/s.", "nearest 10"), ("IVT without a unit", "jet300_f036", "IVT is near 820 there.", "without its unit"),
    ("a list of places", "h500_f036", "The Bay Area is at 571 dam, Sacramento 571 dam and Redding 567 dam.", "lists values"),
]:
    r = adding(cid, text)
    ok("catches: " + name, any(want in p for p in r.get(cid, [])), r)
ok("agreement that is there", adding("h500_f036", "The models agree on heights.") == {}, adding("h500_f036", "The models agree on heights."))
ok("a hedged process is allowed", adding("h500_f036", "There is no inversion here.") == {})
for name, cid, f, want in [("a changed run", "ivt_f036", {"model_run": "2026-12-26T06:00Z"}, "model_run"), ("another valid time", "ivt_f036", {"valid_time": "2026-12-26T12:00Z"}, "valid_time"), ("old numbers", "ivt_f036", {"fingerprint": "x"}, "fingerprint"),
                           ("an unknown chart", "tornado", {"analysis": "x"}, "not a chart"), ("too short", "ivt_f036", {"analysis": "Quiet."}, "words"), ("a chart without a headline", "ivt_f036", {"headline": ""}, "headline"),
                           ("a headline that names the chart", "ivt_f036", {"headline": "Moisture transport analysis for Northern California"}, "names the chart"), ("a repeated headline", "ivt_f036", {"headline": DOC["charts"]["h500_f036"]["headline"]}, "repeats"),
                           ("a wrong number in a headline", "h500_f036", {"headline": "Heights of 595 dam build over the Bay"}, "595 dam"),
                           ("an unknown source", "synoptic_intelligence", {"source_ids": ["nope"]}, "source_ids")]:
    ok("catches: " + name, any(want in p for p in adding(cid, **f).get(cid, [])))
old = copy.deepcopy(PKG)
old["charts"]["ivt_f036"]["write"] = False
ok("catches: a map whose time has passed", any("valid time has passed" in p for p in check.check(old, DOC).get("ivt_f036", [])))
ok("catches: another package", "file" in check.check(PKG, {**DOC, "package_id": "x"}))

# Hypotheses: tests on a made-up quantity, scored through a whole life.
A0 = "2026-12-30T18:00Z"
HYP = {"id": "x", "title": "A stalled plume", "statement": "s", "mechanism": "m", "strengthen": "a", "weaken": "b",
       "tests": [{"metric": "bay_ivt", "from": A0, "to": "2026-12-31T00:00Z", "stat": "min", "supports": [">=", 600], "opposes": ["<", 450]}]}


def world(gfs, ecmwf, at="2026-12-28T12:00:00Z", seen=None, pid="p"):
    t = lambda v: {"bay_ivt": dict(zip((A0, "2026-12-31T00:00Z"), v))} if v else {}
    return {"package_id": pid, "generated_at": at, "gfs_run": "r", "model_series": {"GFS": t(gfs), "ECMWF": t(ecmwf), "ecmwf_run": "e"}, "gfs_analyses": t(seen)}


one = lambda *a, **k: H.assess({**HYP, "history": []}, world(*a, **k))
ok("models split: unresolved", one((820, 936), (493, 374))["status"] == "unresolved")
ok("one model alone cannot support it", one((820, 936), None)["status"] == "unresolved")
ok("both models meet it: supported, not final", (lambda a: a["status"] == "supported" and not a["settled"])(one((820, 936), (700, 650))))
ok("both models oppose it: contradicted, not final", (lambda a: a["status"] == "contradicted" and not a["settled"])(one((400, 300), (300, 200))))
arc = H.update(None, world((820, 936), (493, 520)), HYP)
arc = H.update(arc, world((820, 936), (493, 520)), HYP)
ok("one entry per package", len(arc["items"][0]["history"]) == 1)
split = H.update(H.update(None, world((820, 936), (493, 374)), HYP), world((800, 900), (480, 380), pid="q"))
ok("a split that has not changed stays unresolved", split["items"][0]["status"] == "unresolved" and len(split["items"][0]["history"]) == 2)
arc = H.update(arc, world((500, 500), (493, 520), pid="q"))
ok("losing a model's support weakens it", arc["items"][0]["status"] == "weakened", arc)
same = H.update(arc, world((500, 500), (493, 520), pid="r"))
ok("and it stays weakened until a model comes back", same["items"][0]["status"] == "weakened" and H.update(same, world((820, 900), (493, 520), pid="s"))["items"][0]["status"] == "unresolved")
late = world(None, None, at="2026-12-31T03:00:00Z", seen=(700, 640), pid="z")
arc = H.update(arc, late)
ok("the analyses settle it", (arc["items"][0]["status"], arc["items"][0]["settled"], arc["items"][0]["basis"]) == ("supported", True, "GFS analyses"))
ok("a settled verdict stays", H.update(arc, world((1, 1), (1, 1), pid="y"))["items"][0]["status"] == "supported")
ok("and against it", one(None, None, at="2026-12-31T03:00:00Z", seen=(700, 300))["status"] == "contradicted")
ok("missing analyses are waited for", not one(None, None, at="2026-12-31T03:00:00Z")["settled"])
ok("then left unresolved", (lambda a: a["settled"] and a["status"] == "unresolved")(one(None, None, at="2027-01-03T03:00:00Z")))
ok("the sample's hypothesis is an open question", H.assess({**DOC["working_hypothesis"], "history": []}, PKG)["status"] == "unresolved", H.assess({**DOC["working_hypothesis"], "history": []}, PKG))
T = DOC["working_hypothesis"]["tests"]
for name, t, want in [("a test both models already pass", {**T[0], "supports": [">=", 100], "opposes": ["<", 50]}, "not an open question"), ("a test that is over", {**T[0], "from": "2026-12-26T18:00Z", "to": "2026-12-26T18:00Z"}, "already over"),
                      ("a test nobody measures", {**T[0], "metric": "vibes"}, "not a measured"), ("overlapping thresholds", {**T[0], "opposes": ["<", 700]}, "at once"), ("a window past the data", {**T[0], "from": "2027-01-05T00:00Z", "to": "2027-01-05T00:00Z"}, "beyond the data")]:
    x = H.problems({**HYP, "tests": [t]}, PKG)
    ok("catches: " + name, any(want in p for p in x), x)

doc, archive, found = publish.merge(PKG, DOC)
ok("publishes the sample", doc and len(doc["charts"]) == len(DOC["charts"]) and doc["working_hypothesis"]["status"] == "unresolved" and archive["items"][0]["history"], found)
bad = copy.deepcopy(DOC)
bad["charts"]["h500_f036"]["analysis"] += " Heights reach 590 dam."
ok("leaves out only the chart that fails", set(DOC["charts"]) - set(publish.merge(PKG, bad)[0]["charts"]) == {"h500_f036"})
bad["synoptic_intelligence"]["headline"] = ""
SYN = DOC["synoptic_intelligence"]
for name, f, want in [("a synopsis that is too short", {"synopsis": "Storms arrive."}, "40 to 60"), ("a period without a day", {"sections": [{**SYN["sections"][0], "period": "Next"}, *SYN["sections"][1:]]}, "must name its day"),
                      ("one long section", {"sections": [{"period": "Monday", "text": " ".join(x["text"] for x in SYN["sections"])}]}, "2 to 5"), ("a repeated synopsis sentence", {"sections": [*SYN["sections"], {"period": "Wednesday", "text": check.sentences(SYN["synopsis"])[0]}]}, "repeats"),
                      ("a synopsis that restates the headline", {"synopsis": SYN["headline"] + ". " + SYN["synopsis"]}, "restates"), ("a number from another period", {"sections": [{"period": "Sunday", "text": "Vapor transport over the Bay reaches 940 kg/m/s."}, *SYN["sections"]]}, "940")]:
    r = adding("synoptic_intelligence", **f)
    ok("catches: " + name, any(want in p for p in r.get("synoptic_intelligence", [])), r)
ok("one text for older readers", doc["synoptic_intelligence"]["analysis"].split("\n\n")[0] == SYN["synopsis"])
ok("publishes nothing when the synoptic part fails", publish.merge(PKG, bad)[0] is None)
less = {**DOC, "charts": {}, "generated_at": "later"}
ok("keeps unchanged charts with their own time", publish.merge(PKG, less, doc, archive)[0]["charts"]["ivt_f036"]["generated_at"] == DOC["generated_at"])
moved = copy.deepcopy(PKG)
moved["charts"]["ivt_f036"]["fingerprint"] = "new"
ok("drops a chart whose numbers changed", "ivt_f036" not in publish.carried(moved, doc) and "h500_f036" in publish.carried(moved, doc))
edited = copy.deepcopy(DOC)
edited["working_hypothesis"]["tests"][0]["supports"] = [">=", 500]
ok("an archived hypothesis cannot be rewritten", any("archived" in p for p in check.check(PKG, edited, archive).get("working_hypothesis", [])))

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
    g = {k: np.zeros(X.shape) for k in F.DRIVER_WANT}
    g.update({k: np.full(X.shape, 280.0) for k in g if k[0] == "TMP"})
    g[("HGT", "850 mb")], g[("HGT", "500 mb")] = g[("HGT", "850 mb")] + 1500, g[("HGT", "500 mb")] + 5600
    g[("UGRD", "850 mb")] += 10
    g[("TMP", "850 mb")] = 280 - 0.5 * (X + 123)  # colder to the east, wind from the west
    d = F.drivers(g, la, lo)
    ok("west wind from warm to cold is warm advection", "warm_advection" in d["active"] and 0.8 < d["temp_advection_850_c_per_6h"] < 1.6, d)
    ok("west wind is partly upslope", d["upslope_850_kt"] == 16, d)
    g[("UGRD", "850 mb")] *= -1
    d = F.drivers(g, la, lo)
    ok("and the other way round", "cold_advection" in d["active"] and "downslope_flow" in d["active"], d)
    ok("where the plume meets the coast", F.coast_axis(q, la, lo) in (37, 38, 39) and F.coast_axis(q * 0.1, la, lo) is None)
    f = {(v, f"{k} mb"): np.full((2, 2), {"SPFH": 0.01, "UGRD": 10.0, "VGRD": 0.0}[v]) for v in ("SPFH", "UGRD", "VGRD") for k in F.IVT_LEVELS}
    ok("moisture transport integral", abs(F.moisture_flux(f)[0][0, 0] - 0.1 * 70000 / 9.80665) < 1e-6)
print(f"{passed} passed, {failed} failed")
sys.exit(bool(failed))
