#!/usr/bin/env python3
"""Archive the National Weather Service's forecast for tomorrow at every location (free, public domain).

Run each evening. Saves tomorrow's daytime high and tonight's low (the low that ends tomorrow morning)
from the NWS point forecast, so the accuracy report can compare NWS with Diablo Labs.

Writes verification/nws_forecast_archive.json: {location_id: {YYYY-MM-DD: {high_f, low_f, rain_in, rain_chance, issued}}}
"""
import json
import re
import sys
import time
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "verification" / "nws_forecast_archive.json"
TZ = ZoneInfo("America/Los_Angeles")
UA = {"User-Agent": "DiabloWeatherLab-verification/1.0", "Accept": "application/geo+json"}
sys.path.insert(0, str(Path(__file__).resolve().parent))
import locations  # noqa: E402


def get(url, tries=3):
    for k in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=40) as r:
                return json.loads(r.read())
        except Exception:
            if k == tries - 1:
                raise
            time.sleep(4 * (k + 1))


def rain_total(url, day):
    """NWS gridded rain amount (inches) for one Pacific day; amounts that cross midnight are split by time."""
    a = datetime.fromisoformat(day + "T00:00").replace(tzinfo=TZ).astimezone(timezone.utc)
    b = (datetime.fromisoformat(day + "T00:00") + timedelta(days=1)).replace(tzinfo=TZ).astimezone(timezone.utc)
    mm, covered = 0.0, 0.0
    for v in get(url)["properties"]["quantitativePrecipitation"]["values"]:
        start, length = v["validTime"].split("/")
        m = re.fullmatch(r"P(?:(\d+)D)?(?:T(?:(\d+)H)?)?", length)
        t0 = datetime.fromisoformat(start)
        t1 = t0 + timedelta(days=int(m[1] or 0), hours=int(m[2] or 0))
        share = max(0.0, (min(t1, b) - max(t0, a)).total_seconds()) / (t1 - t0).total_seconds()
        mm += (v["value"] or 0) * share
        covered += share * (t1 - t0).total_seconds()
    return round(mm / 25.4, 2) if covered >= 20 * 3600 else None


def tomorrow_low(periods, tomorrow):
    """The low of the night that ENDS tomorrow morning. After midnight the first night listed ("Overnight") ends today, so a
    night is chosen by when it ends. (Until Dec 30, 2026 it was chosen by its start, which saved the wrong night's low
    whenever this ran between midnight and 6 AM; see verification/nws_low_corrections.json.)"""
    return next((p["temperature"] for p in periods if not p["isDaytime"] and p["endTime"][:10] == tomorrow), None)


def main():
    try:
        arch = json.loads(OUT.read_text())
    except (OSError, ValueError):
        arch = {}
    now = datetime.now(TZ)
    today, tomorrow = now.date().isoformat(), (now + timedelta(days=1)).date().isoformat()
    ok = 0
    for l in locations.load():
        try:
            pt = get(f"https://api.weather.gov/points/{l['lat']:.4f},{l['lon']:.4f}")
            periods = get(pt["properties"]["forecast"])["properties"]["periods"]
            hi = next((p["temperature"] for p in periods if p["isDaytime"] and p["startTime"][:10] == tomorrow), None)
            lo = tomorrow_low(periods, tomorrow)
            if hi is not None:
                arch.setdefault(l["id"], {})[tomorrow] = {"high_f": hi, "low_f": lo, "issued": now.isoformat(timespec="minutes")}
                ok += 1
                try:                                            # rain is extra: a failure never loses the temperatures
                    pops = [p["probabilityOfPrecipitation"]["value"] or 0 for p in periods if p["startTime"][:10] == tomorrow]
                    arch[l["id"]][tomorrow].update(rain_in=rain_total(pt["properties"]["forecastGridData"], tomorrow), rain_chance=max(pops, default=None))
                except Exception as exc:
                    print(l["id"], "rain failed:", type(exc).__name__, exc)
        except Exception as exc:
            print(l["id"], "failed:", type(exc).__name__, exc)
        time.sleep(0.3)
    cutoff = (now - timedelta(days=180)).date().isoformat()
    arch = {k: {d: v for d, v in sorted(days.items()) if d >= cutoff} for k, days in sorted(arch.items())}
    OUT.write_text(json.dumps(arch, indent=1) + "\n")
    print(f"NWS: archived {ok} locations for {tomorrow}")


if __name__ == "__main__":
    main()
