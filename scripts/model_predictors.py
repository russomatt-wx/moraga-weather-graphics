#!/usr/bin/env python3
"""Archive what the models predicted the evening before, for every location (fog/inversion research).

For each day: the GFS/HRRR forecast issued the day before (Open-Meteo previous-runs archive,
"previous_day1") of next-morning low cloud, humidity, dew point and wind, midday sunshine, and the
forecast high/low. Paired later with the observed high/low (verification/town_observed_noaa.json) to
learn when the models' sunny warm-up fails (fog, low cloud, inversions).

Writes verification/model_predictors.json: {location_id: {YYYY-MM-DD: {...}}}, last 120 days.
The first run fills the last 30 days; later runs add the newest days.
"""
import json
import time
import urllib.parse
import urllib.request
from datetime import datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "verification" / "model_predictors.json"
TZ = ZoneInfo("America/Los_Angeles")
VARS = ["temperature_2m", "relative_humidity_2m", "dew_point_2m", "cloud_cover_low", "wind_speed_10m", "shortwave_radiation"]


def fetch(chunk, past_days):
    q = {"latitude": ",".join(str(l["lat"]) for l in chunk), "longitude": ",".join(str(l["lon"]) for l in chunk),
         "hourly": ",".join(v + "_previous_day1" for v in VARS), "models": "gfs_seamless",
         "temperature_unit": "fahrenheit", "wind_speed_unit": "mph", "timezone": "America/Los_Angeles",
         "past_days": past_days, "forecast_days": 1}
    url = "https://previous-runs-api.open-meteo.com/v1/forecast?" + urllib.parse.urlencode(q)
    for attempt in range(4):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "DiabloWeatherLab/1.0"}), timeout=120) as r:
                d = json.load(r)
            return d if isinstance(d, list) else [d]
        except Exception as exc:
            print("chunk failed", attempt, type(exc).__name__, exc)
            time.sleep(20 * (attempt + 1))
    return None


def summarize(h):
    """Per-day aggregates from one location's hourly previous_day1 series."""
    key = lambda v: v + "_previous_day1"
    days = {}
    for i, t in enumerate(h["time"]):
        d, hr = t[:10], int(t[11:13])
        g = days.setdefault(d, {"morning": [], "midday": [], "all": []})
        row = {v: h.get(key(v), [None] * (i + 1))[i] for v in VARS}
        g["all"].append(row)
        if 5 <= hr <= 10:
            g["morning"].append(row)
        if 11 <= hr <= 15:
            g["midday"].append(row)
    out = {}
    mean = lambda rows, v: (lambda x: round(sum(x) / len(x), 1) if x else None)([r[v] for r in rows if r[v] is not None])
    for d, g in days.items():
        temps = [r["temperature_2m"] for r in g["all"] if r["temperature_2m"] is not None]
        if len(temps) < 20:
            continue
        out[d] = {"model_high_f": round(max(temps), 1), "model_low_f": round(min(temps), 1),
                  "am_low_cloud_pct": mean(g["morning"], "cloud_cover_low"), "am_rh_pct": mean(g["morning"], "relative_humidity_2m"),
                  "am_dew_f": mean(g["morning"], "dew_point_2m"), "am_wind_mph": mean(g["morning"], "wind_speed_10m"),
                  "midday_sun_wm2": mean(g["midday"], "shortwave_radiation"), "midday_low_cloud_pct": mean(g["midday"], "cloud_cover_low")}
    return out


def main():
    try:
        arch = json.loads(OUT.read_text())
    except (OSError, ValueError):
        arch = {}
    locs = json.loads((ROOT / "locations.json").read_text())["locations"]
    past = 30 if not arch else 5
    added = 0
    for i in range(0, len(locs), 20):
        chunk = locs[i:i + 20]
        data = fetch(chunk, past)
        if not data:
            continue
        for l, d in zip(chunk, data):
            for day, v in summarize(d["hourly"]).items():
                arch.setdefault(l["id"], {})[day] = v
                added += 1
        time.sleep(15)
    cutoff = (datetime.now(TZ) - timedelta(days=120)).date().isoformat()
    arch = {k: {d: v for d, v in sorted(days.items()) if d >= cutoff} for k, days in sorted(arch.items())}
    OUT.write_text(json.dumps(arch, indent=1) + "\n")
    print(f"model predictors: {len(arch)} locations, {added} location-days written")


if __name__ == "__main__":
    main()
