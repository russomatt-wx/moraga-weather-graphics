#!/usr/bin/env python3
"""Score rainfall amounts every day: the radar rainfall this site shows, a possible correction, and the forecasts.

1. Radar rainfall. NOAA's MRMS 24-hour total (radar corrected with gauges) at midnight Pacific is compared with real
   gauges: the owner's Moraga station (climate_ledger_latest.json) and airport gauges (hourly NWS reports).
   Three versions are scored side by side:
     radar      the estimate as published by NOAA (what the site shows)
     corrected  the same, scaled by how far off it was at airport gauges, nearer airports counting more. Each airport is
                scored with its own gauge left out. The Moraga station never feeds the correction, so it is an independent check.
     airport    the nearest other airport's gauge (what most locations showed before Dec 26, 2026)
2. Rain forecasts. Tomorrow's rain as saved each evening by dwl_forecast_snapshot.js and nws_forecast_archive.py, against the
   radar total at each location (the gauge at Moraga).
3. Rainy-day scorecard at Moraga (the Lab's card). Day-ahead rain from ECMWF, GFS, ICON and GEM (Open-Meteo's archive of
   earlier runs), Diablo Labs and NWS, against the Moraga gauge. A day is rainy from 0.10 inch, so dew and drip do not count.

Nothing here changes what the site shows. NWS keeps about 7 days of airport reports, so this fills in the last week on
every run and keeps everything already scored. Writes verification/rain_accuracy.json.
"""
import json
import math
import sys
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

sys.path.insert(0, str(Path(__file__).resolve().parent))
import rain_today  # noqa: E402

ROOT = Path(__file__).resolve().parents[1]
V = ROOT / "verification"
OUT = V / "rain_accuracy.json"
PT = ZoneInfo("America/Los_Angeles")
DAILY = "MultiSensor_QPE_24H_Pass2_00.00"
# Airports within about 75 miles whose automated reports include hourly rain.
AIRPORTS = "KOAK KSFO KCCR KLVK KSJC KNUQ KAPC KSAC KSTS KHAF KSUU KVCB KMHR KSMF KSCK KWVI".split()
WET = 0.10          # a day counts as rainy when the gauge has at least a tenth of an inch
MODELS = {"ECMWF": "ecmwf_ifs025", "GFS": "gfs_seamless", "ICON": "icon_seamless", "GEM": "gem_seamless"}
CARD_DAYS = 60      # the scorecard looks back this far
REACH_MI, STEADY = 25, 0.1   # correction: distance weighting, and inches of "no correction" that keep light days stable


def load(path, default):
    try:
        return json.loads(path.read_text())
    except (OSError, ValueError):
        return default


def midnight_after(day):
    return datetime.combine(day + timedelta(days=1), datetime.min.time(), PT).astimezone(timezone.utc)


def airport_day(args):
    """(id, [lat, lon], inches) for one Pacific day, or None when too many hourly reports are missing."""
    sid, day = args
    a, b = midnight_after(day - timedelta(days=1)), midnight_after(day)
    url = f"https://api.weather.gov/stations/{sid}/observations?start={a:%Y-%m-%dT%H:%M:%SZ}&end={b:%Y-%m-%dT%H:%M:%SZ}&limit=500"
    req = urllib.request.Request(url, headers={"User-Agent": "DiabloWeatherLab-verification/1.0", "Accept": "application/geo+json"})
    for k in range(3):
        try:
            feats = json.loads(urllib.request.urlopen(req, timeout=40).read())["features"]
            break
        except Exception:
            feats = []
    hours, xy = {}, None
    for f in feats:
        p, t = f["properties"], datetime.fromisoformat(f["properties"]["timestamp"])
        if t.minute < 45:                      # the routine report near :53 carries the full hour
            continue
        xy = f["geometry"]["coordinates"]
        k = (t + timedelta(minutes=20)).replace(minute=0, second=0)
        hours[k] = max(hours.get(k, 0), ((p.get("precipitationLastHour") or {}).get("value") or 0) / 25.4)
    return (sid, [xy[1], xy[0]], round(sum(hours.values()), 2)) if len(hours) >= 18 else None


def miles(a, b):
    return math.hypot((a[0] - b[0]) * 69.0, (a[1] - b[1]) * 69.0 * math.cos(math.radians(a[0])))


def corrected(radar, at, gauges, skip=None):
    g = r = STEADY
    for sid, xy, gauge, est in gauges:
        if sid != skip:
            w = math.exp(-(miles(at, xy) / REACH_MI) ** 2 / 2)
            g, r = g + w * gauge, r + w * est
    return round(radar * min(2, max(0.4, g / r)), 2)


def nearest(at, gauges, skip=None):
    others = [q for q in gauges if q[0] != skip]
    return min(others, key=lambda q: miles(at, q[1]))[2] if others else None


def miss(rows, key, truth="gauge"):
    e = [r[key] - r[truth] for r in rows if r.get(key) is not None and r.get(truth) is not None]
    return {"n": len(e), "miss": round(sum(map(abs, e)) / len(e), 3), "bias": round(sum(e) / len(e), 3)} if e else None


def score_day(day, towns, ledger, with_airports):
    t = midnight_after(day)
    found = [a for a in ThreadPoolExecutor(8).map(airport_day, [(s, day) for s in AIRPORTS]) if a] if with_airports else []
    pts = [(l["id"], l["lat"], l["lon"]) for l in towns] + [("@" + s, xy[0], xy[1]) for s, xy, _ in found]
    grid = rain_today.sample(DAILY, t, pts)
    if grid is None:
        return None
    gauges = [(s, xy, g, grid["@" + s]) for s, xy, g in found if grid["@" + s] is not None]
    rec = {"towns": {l["id"]: None if grid[l["id"]] is None else round(grid[l["id"]], 2) for l in towns}}
    m = next(l for l in towns if l["id"] == "moraga")
    gauge = ledger.get(day.isoformat(), {}).get("daily_precipitation_in")
    if gauge is not None and grid["moraga"] is not None:
        rec["moraga"] = {"gauge": gauge, "radar": round(grid["moraga"], 2)}
        if len(gauges) >= 8:
            at = (m["lat"], m["lon"])
            rec["moraga"].update(corrected=corrected(grid["moraga"], at, gauges), airport=nearest(at, gauges))
    if len(gauges) >= 8:
        rec["airports"] = {s: {"gauge": g, "radar": round(r, 2), "corrected": corrected(r, xy, gauges, s), "airport": nearest(xy, gauges, s)}
                           for s, xy, g, r in gauges}
    return rec


def forecasts(days):
    """Next-day rain forecasts on days when both were saved, against the radar total (the gauge at Moraga)."""
    dwl, nws, rows = load(V / "dwl_forecast_archive.json", {}), load(V / "nws_forecast_archive.json", {}), []
    for d, rec in days.items():
        for town, radar in rec["towns"].items():
            a, b = dwl.get(town, {}).get(d, {}), nws.get(town, {}).get(d, {})
            truth = rec.get("moraga", {}).get("gauge") if town == "moraga" else radar
            if truth is not None and a.get("rain_in") is not None and b.get("rain_in") is not None:
                rows.append({"d": d, "gauge": truth, "dwl": a["rain_in"], "nws": b["rain_in"]})
    wet = [r for r in rows if r["gauge"] >= WET]
    return {"days": len({r["d"] for r in rows}), "wet_days": len({r["d"] for r in wet}), "all": {k: miss(rows, k) for k in ("dwl", "nws")},
            "wet": {k: miss(wet, k) for k in ("dwl", "nws")}}


def daily_rain(hourly):
    """{day: {model: inches}} from day-ahead hourly rain. Each value is the hour ending at its time, so midnight's belongs to
    the day before. Days with missing hours are left out, never counted as dry."""
    out = {}
    for name, model in MODELS.items():
        sums = {}
        for t, v in zip(hourly["time"], hourly.get(f"precipitation_previous_day1_{model}") or []):
            if v is not None:
                sums.setdefault((datetime.fromisoformat(t) - timedelta(hours=1)).date().isoformat(), []).append(v)
        for d, v in sums.items():
            if len(v) >= 23:                    # 23 on the day clocks go forward
                out.setdefault(d, {})[name] = round(sum(v), 2)
    return out


def model_rain(town, days):
    params = {"latitude": town["lat"], "longitude": town["lon"], "hourly": "precipitation_previous_day1", "models": ",".join(MODELS.values()),
              "precipitation_unit": "inch", "timezone": "America/Los_Angeles", "past_days": days, "forecast_days": 1}
    req = urllib.request.Request("https://previous-runs-api.open-meteo.com/v1/forecast?" + urllib.parse.urlencode(params), headers={"User-Agent": "DiabloWeatherLab/1.0"})
    try:
        return daily_rain(json.loads(urllib.request.urlopen(req, timeout=60).read())["hourly"])
    except Exception as e:                      # the next run asks again
        print("day-ahead model rain unavailable:", type(e).__name__)
        return {}


def scorecard(days, dwl, nws):
    """How each day-ahead rain forecast did at the Moraga gauge over the last CARD_DAYS days."""
    rows = []
    for d in sorted(days)[-CARD_DAYS:]:
        gauge = (days[d].get("moraga") or {}).get("gauge")
        f = {**days[d].get("models", {}), "Diablo Labs": dwl.get(d, {}).get("rain_in"), "NWS": nws.get(d, {}).get("rain_in")}
        f = {k: v for k, v in f.items() if v is not None}
        if gauge is not None and f:
            rows.append({"day": d, "gauge": gauge, "forecast": f})
    out = {}
    for name in ["Diablo Labs", "NWS", *MODELS]:
        mine = [(r["gauge"], r["forecast"][name]) for r in rows if name in r["forecast"]]
        wet = [(g, f) for g, f in mine if g >= WET]
        out[name] = {"days": len(mine), "rainy": len(wet), "seen": sum(f >= WET for _, f in wet), "false_alarms": sum(f >= WET > g for g, f in mine),
                     "miss": round(sum(abs(f - g) for g, f in wet) / len(wet), 2) if wet else None}
    return {"days": len(rows), "from": rows[0]["day"] if rows else None, "to": rows[-1]["day"] if rows else None,
            "rainy": sum(r["gauge"] >= WET for r in rows), "sources": out, "rainy_days": [r for r in rows if r["gauge"] >= WET][::-1]}


def main():
    towns = json.loads((ROOT / "locations.json").read_text())["locations"]
    ledger = load(ROOT / "climate_ledger_latest.json", {}).get("days", {})
    days = load(OUT, {}).get("days", {})
    yesterday = datetime.now(PT).date() - timedelta(days=1)
    want = sorted({date.fromisoformat(d) for d in ledger if date.fromisoformat(d) <= yesterday} | {yesterday - timedelta(days=k) for k in range(6)})
    todo = [d for d in want if d.isoformat() not in days or (yesterday - d).days <= 1 or ((yesterday - d).days <= 5 and "airports" not in days[d.isoformat()])]
    with ThreadPoolExecutor(3) as ex:
        for d, rec in zip(todo, ex.map(lambda d: score_day(d, towns, ledger, (yesterday - d).days <= 5), todo)):
            if rec and not ("airports" in days.get(d.isoformat(), {}) and "airports" not in rec):
                days[d.isoformat()] = rec
    days = dict(sorted(days.items()))
    if not days:
        raise SystemExit("no rainfall days scored")
    have = sum(1 for d in list(days)[-CARD_DAYS:] if days[d].get("models"))
    for d, rain in model_rain(next(l for l in towns if l["id"] == "moraga"), 7 if have >= 30 else CARD_DAYS).items():
        if d in days and d <= yesterday.isoformat():
            days[d].setdefault("models", {}).update({k: v for k, v in rain.items() if k not in days[d]["models"]})
    mor = [r["moraga"] for r in days.values() if r.get("moraga")]
    both = [r for r in mor if r.get("corrected") is not None and r["gauge"] >= WET]
    air = [a for r in days.values() for a in r.get("airports", {}).values()]
    airwet = [a for a in air if a["gauge"] >= WET]
    ways = ("radar", "corrected", "airport")
    wet = [r for r in mor if r["gauge"] >= WET]
    summary = {
        "moraga_all": {"days": len(mor), "wet_days": len(wet), "gauge_total": round(sum(r["gauge"] for r in mor), 2), "radar_total": round(sum(r["radar"] for r in mor), 2),
                       "radar": miss(mor, "radar"), "radar_wet": miss(wet, "radar")},
        "moraga_compared": {"days": len(both), **{k: miss(both, k) for k in ways}},
        "airports_compared": {"days": sum(1 for r in days.values() if r.get("airports")), **{k: miss(airwet, k) for k in ways}},
        "forecasts": forecasts(days)}
    OUT.write_text(json.dumps({"generated_utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%MZ"), "latest_date": max(days), "wet_in": WET,
                               "summary": summary,
                               "scorecard": scorecard(days, load(V / "dwl_forecast_archive.json", {}).get("moraga", {}), load(V / "nws_forecast_archive.json", {}).get("moraga", {})),
                               "days": days}, separators=(",", ":")) + "\n")
    print(json.dumps(summary, indent=1))


if __name__ == "__main__":
    main()
