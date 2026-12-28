"""python3 scripts/rain_scorecard_test.py - the Lab's rainy-day scorecard, with made-up days."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from rain_accuracy import daily_rain, scorecard  # noqa: E402

times = [f"2026-12-{d:02d}T{h:02d}:00" for d in (1, 2, 3) for h in range(24)]
rain = [0.0] * 72
rain[24] = 0.5                 # midnight at the start of the 2nd: rain that fell on the 1st
gap = list(rain)
gap[30] = gap[31] = None       # two hours missing on the 2nd
got = daily_rain({"time": times, "precipitation_previous_day1_ecmwf_ifs025": rain, "precipitation_previous_day1_gfs_seamless": gap})
assert got["2026-12-01"]["ECMWF"] == 0.5 and got["2026-12-02"] == {"ECMWF": 0.0}, got

days = {"2026-12-01": {"moraga": {"gauge": 0.50}, "models": {"ECMWF": 0.40, "GFS": 0.02}},
        "2026-12-02": {"moraga": {"gauge": 0.01}, "models": {"ECMWF": 0.0, "GFS": 0.30}},   # dew, not a rainy day
        "2026-12-03": {"moraga": {"gauge": 0.20}, "models": {"ECMWF": 0.40}},
        "2026-12-04": {"models": {"ECMWF": 1.0}}}                                          # no gauge: not scored
c = scorecard(days, {"2026-12-03": {"rain_in": 0.25}}, {"2026-12-03": {"high_f": 50}})
assert (c["days"], c["rainy"]) == (3, 2)
assert c["sources"]["ECMWF"] == {"days": 3, "rainy": 2, "seen": 2, "false_alarms": 0, "miss": 0.15}, c
assert c["sources"]["GFS"] == {"days": 2, "rainy": 1, "seen": 0, "false_alarms": 1, "miss": 0.48}, c
assert c["sources"]["Diablo Labs"]["miss"] == 0.05 and c["sources"]["NWS"]["miss"] is None
assert [r["day"] for r in c["rainy_days"]] == ["2026-12-03", "2026-12-01"]
print("ok   rainy-day scorecard")
