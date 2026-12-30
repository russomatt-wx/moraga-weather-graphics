#!/usr/bin/env python3
"""Checks for the ten-day learning engine: no look-ahead, safe fallbacks, immutable records. python scripts/ten_day_test.py"""
import json
import subprocess
import sys
import tempfile
import warnings
from datetime import date, timedelta
from pathlib import Path

import numpy as np

warnings.filterwarnings("ignore")
sys.path.insert(0, str(Path(__file__).resolve().parent))
import forecast_vs_nws as fvn  # noqa: E402
import nws_forecast_archive as nfa  # noqa: E402
import ten_day_archive as arc  # noqa: E402
import ten_day_learning as L  # noqa: E402
import ten_day_report as rep  # noqa: E402

passed = 0


def check(name, ok):
    global passed
    if not ok:
        sys.exit(f"FAILED: {name}")
    passed += 1


IDS, N = ["moraga", "a", "b", "c"], 60
DAYS = [(date(2026, 1, 1) + timedelta(days=k)).isoformat() for k in range(N)]


def world(bias=3.0, seed=0, sources=L.SOURCES):
    """Every source runs `bias` warm; truth is a slow wave."""
    rng = np.random.default_rng(seed)
    truth = lambda d: 60 + 8 * np.sin(date.fromisoformat(d).toordinal() / 9)
    obs = {(date(2026, 1, 1) + timedelta(days=k)).isoformat(): None for k in range(N + 12)}
    obs = {d: {i: [truth(d), truth(d) - 18] for i in IDS} for d in obs}
    recs = {}
    for d in DAYS:
        t = [[truth(L.shift(d, q)) for _ in IDS] for q in range(L.ROWS)]
        rows = lambda off: (np.array(t) + off + rng.normal(0, .3, (L.ROWS, len(IDS)))).tolist()
        recs[d] = {"ids": IDS, "models": {s: {"high": rows(bias), "low": rows(bias - 18)} for s in sources}, "predictors": [[[np.sin(date.fromisoformat(L.shift(d, q)).toordinal() / 3 + f) for f in range(len(L.FIELDS))] for _ in IDS] for q in range(L.ROWS)]}
    return recs, obs


def run(recs, obs, a, original):
    M = L.Memory(DAYS, IDS, obs, recs)
    cor, ev = L.learn(M, range(a + 1))
    val, trust = L.checked(M, cor)
    return (*L.forecast(M, val, ev, a, original), M, cor, trust)


recs, obs = world()
a = N - 1
truth = np.array([[[obs[L.shift(DAYS[a], q)][i][p] for i in IDS] for q in range(L.ROWS)] for p in (0, 1)])
orig = truth + 2
out, guide, used, M, cor, trust = run(recs, obs, a, orig)
check("learns a steady warm bias at every lead time", np.abs(guide - truth).mean() < 1 and np.abs(out - truth).mean() < np.abs(orig - truth).mean())
check("weights add to one", all(abs(sum(w.values()) - 1) < .05 for z in used.values() for ph in z.values() for w in ph))
check("only finished target days are used", all(DAYS[b] <= L.shift(DAYS[a], -L.LAG_DAYS - q) for q in range(L.ROWS) for b in M.known(a, q)))
check("longer leads have fewer finished cases", len(M.known(a, 9)) == len(M.known(a, 0)) - 9)

# no look-ahead: scramble everything not yet observed at the issue, and everything issued later
b = 45
late = {d: ({i: [999.0, -999.0] for i in IDS} if d > L.shift(DAYS[b], -L.LAG_DAYS) else v) for d, v in obs.items()}
recs2 = {d: (r if d <= DAYS[b] else world(40, 9)[0][d]) for d, r in recs.items()}
t45 = np.zeros((2, L.ROWS, len(IDS))) + np.array([60, 42])[:, None, None]
one, two = run(recs, obs, b, t45), run(recs2, late, b, t45)
check("later observations and issues change nothing", np.allclose(one[0], two[0]) and np.allclose(one[4][:, :, :b + 1], two[4][:, :, :b + 1], equal_nan=True))

few = run(recs, obs, 10, orig)
check("no evidence: the published forecast is kept", np.allclose(few[0], orig))
miss = json.loads(json.dumps(recs))
miss[DAYS[a]]["models"] = {}
check("no guidance today: the published forecast is kept", np.allclose(run(miss, obs, a, orig)[0], orig))
gap = orig.copy()
gap[0, 3, 1] = np.nan
check("a missing published value stays missing", np.isnan(run(recs, obs, a, gap)[0][0, 3, 1]))
short = json.loads(json.dumps(recs))
for r in short.values():
    for ph in ("high", "low"):
        for q in range(7, 10):
            r["models"]["nws"][ph][q] = [None] * len(IDS)
u = run(short, obs, a, orig)
check("NWS has no weight beyond its own forecast", all("nws" not in w for w in u[2]["region"]["high"][7:]) and "nws" in u[2]["region"]["high"][6] and np.isfinite(u[0]).all())
cross = np.zeros((len(L.SOURCES), 2, N, L.ROWS, len(IDS)))       # guidance with the low above the high
cross[:, 0], cross[:, 1] = 40, 50
close = np.zeros((2, L.ROWS, len(IDS))) + np.array([46, 44])[:, None, None]
check("a high never falls below its low", np.allclose(L.forecast(M, cross, cross * 0 + 100, a, close)[0], close))

flip = json.loads(json.dumps(recs))                           # the bias reverses for the last 25 days
for d in DAYS[-25:]:
    for s in L.SOURCES:
        for ph in ("high", "low"):
            flip[d]["models"][s][ph] = (np.array(flip[d]["models"][s][ph]) - 6).tolist()
f = run(flip, obs, a, orig)
check("a correction that stopped helping is turned down", f[5][:, 0, a, 1].mean() < trust[:, 0, a, 1].mean() and trust[:, 0, a, 1].min() >= .75)

field = dict.fromkeys(L.FIELDS, 0.0)
one_ = lambda **k: L.regimes([[{**field, "humidity": 80, "night_cloud": 80, "night_wind": 8, "day_cloud": 80, **k}[x] for x in L.FIELDS]])[0]
check("an atmospheric river needs moisture, wind and rain together", one_(rain=20, pwat=30, vapor_flux=500) == "river" and one_(rain=20, pwat=30) != "river" and one_(vapor_flux=500, rain=20) != "river" and one_(pwat=30, vapor_flux=500) != "river")
check("patterns", (one_(ridge=80), one_(ridge=-80), one_(rain=4), one_(rain=4, t850_change=-5), one_(night_cloud=5, night_wind=1), one_()) == ("ridge", "trough", "rain", "front", "inversion", "mixed"))
check("unknown weather is not given a pattern", one_(ridge=np.nan) == "mixed")

rec = {"issue": "2026-12-10", "ids": ["a"], "sources": {}, "models": {}}
feed = lambda t: {"a": {"generated_utc": t, "temperature_models": {"GFS": {"dates": ["2026-12-10"], "high_f": [60], "low_f": [40]}}}}
for t, ok in (("2026-12-10T09:00Z", True), ("2026-12-10T11:00Z", False), ("2026-12-08T09:00Z", False)):
    r = json.loads(json.dumps(rec))
    arc.add_feeds(r, feed(t), arc.when("2026-12-10T10:00Z"))
    check(f"feed made {t}", ("GFS" in r["models"]) == ok and (not ok or r["models"]["GFS"]["high"][1] == [None]))
with tempfile.TemporaryDirectory() as tmp:
    keep, arc.OUT = arc.OUT, Path(tmp)
    arc.save({"issue": "2026-12-10", "x": 1})
    try:
        arc.save({"issue": "2026-12-10", "x": 2})
        again = True
    except Exception:
        again = False
    check("a saved issue is never overwritten", not again and arc.read("2026-12-10")["x"] == 1)
    arc.OUT = keep

P = lambda n, day, s, e, t: {"name": n, "isDaytime": day, "startTime": s + ":00-08:00", "endTime": e + ":00-08:00", "temperature": t}
night = [P("Overnight", False, "2026-12-29T01:00", "2026-12-29T06:00", 49), P("Tuesday", True, "2026-12-29T06:00", "2026-12-29T18:00", 58), P("Tuesday Night", False, "2026-12-29T18:00", "2026-12-30T06:00", 43)]
check("NWS low: after midnight, the night that ends tomorrow", nfa.tomorrow_low(night, "2026-12-30") == 43)
check("NWS low: in the evening, tonight", nfa.tomorrow_low(night[2:], "2026-12-30") == 43 and nfa.tomorrow_low(night[:1], "2026-12-30") is None)
fix = fvn.load("nws_low_corrections.json")["towns"]
t0, d0 = "alamo", next(iter(fix["alamo"]))
check("scoring uses the right night's low", fvn.nws_archive()[t0][d0]["low_f"] == fix[t0][d0]["low_f"])

# the original must be what the site itself showed for tomorrow, on days when the site was using its own blend (overnight, until the
# first feed of the new day, index.html falls back to a plain model forecast: see docs/TEN_DAY.md)
shown = fvn.load("dwl_forecast_archive.json")
replay = rep.zread(rep.REPLAY)
diff = {"high": [], "low": []}
for d, s in replay.items():
    f = arc.read(d)["sources"]["feeds"]
    if f["current"] < f["locations"]:
        continue
    for k, i in enumerate(s["ids"]):
        x = shown.get(i, {}).get(L.shift(d, 1))
        if x and "2026-12-10" <= L.shift(d, 1) <= "2026-12-30":
            for ph in diff:
                v = s["original"][ph][1][k]
                if v is not None and x.get(ph + "_f") is not None:
                    diff[ph].append(abs(v - x[ph + "_f"]))
print({k: (len(v), round(float(np.mean(v)), 2), round(float(np.mean(np.array(v) <= 1)), 3)) for k, v in diff.items()})
check("rebuilt original matches the archived site forecast", all(len(v) > 500 and np.mean(v) < .4 and np.mean(np.array(v) <= 1) > .93 for v in diff.values()))
check("replay learned only from finished days", all(s["learned_from"]["last"] <= L.shift(d, -L.LAG_DAYS) for d, s in replay.items()))
check("replay highs stay above lows", all(h > l for s in replay.values() for hr, lr in zip(s["adaptive"]["high"], s["adaptive"]["low"]) for h, l in zip(hr, lr) if h is not None and l is not None))

page = json.loads((arc.OUT / "performance.json").read_text())
for ph in ("high", "low"):
    for q, r in enumerate(page[ph]):
        check(f"{ph} day {q + 1}: locations and patterns add up", [sum(c[k] for c in r["locations"]) for k in (0, 5, 6, 9)] == [r["all"][k] for k in (0, 5, 6, 9)] and sum(p["n"] for p in r["patterns"].values()) == r["all"][0] and r["better"] + r["worse"] <= r["days"])
js = "const {cell,verdict}=require('./js/ten-day-skill.js');const c=cell([4,40,20,40,-20,4,4,0,0,2,20,10,30]);if(c.original!==1||c.adaptive!==.5||c.biasA!==-.5||c.nws!==1.5||c.nwsAll!==null||cell([0])!==null||verdict(.3,3,2)!=='few'||verdict(.3,8,2)!=='helped'||verdict(.05,8,2)!=='unclear'||verdict(-.3,2,8)!=='hurt'||verdict(.3,5,5)!=='unclear')process.exit(1)"
check("page arithmetic", subprocess.run(["node", "-e", js], cwd=arc.ROOT).returncode == 0)
print(f"{passed} checks passed")
