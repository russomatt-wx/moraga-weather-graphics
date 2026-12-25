#!/usr/bin/env python3
"""Build the public station history used by station.html from the private KCAMORAG71 archive.

Reads files only; makes no weather API calls.
  python3 scripts/station_history.py <path-to-moraga-weather-checkout> [output-dir]

Writes  recent.json  10-minute means, last 9 days
        hourly.json  hourly means, whole archive
        daily.json   one row per day, plus rain events and coverage

Rules: a missing reading stays null, never 0. Bins with no samples are left out, so charts show a gap.
The archive's precip_observation_in is a rain RATE (in/hr): integrated over a day it reproduces the gauge's
daily total. It is used for timing; bin amounts are scaled so that each day adds up to the gauge total.
"""
import csv, json, math, re, sys
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

PT = ZoneInfo("America/Los_Angeles")
LIMITS = {"temperature_f": (-30, 130), "dew_point_f": (-60, 100), "humidity_pct": (0, 100), "wind_speed_mph": (0, 150),
          "wind_gust_mph": (0, 200), "wind_direction_deg": (0, 360), "pressure_inhg": (27, 32), "precip_observation_in": (0, 20)}
COLS = ["t", "temp", "dew", "rh", "wind", "gust", "dir", "press", "rate", "rain"]
EVENT_GAP_MIN = 12 * 60


def num(row, key):
    try:
        v = float(row.get(key) or "nan")
    except ValueError:
        return None
    lo, hi = LIMITS[key]
    return v if math.isfinite(v) and lo <= v <= hi else None


def mean(vals, digits):
    vals = [v for v in vals if v is not None]
    return round(sum(vals) / len(vals), digits) if vals else None


def peak(vals):
    vals = [v for v in vals if v is not None]
    return max(vals) if vals else None


def load(path, default):
    try:
        return json.loads(Path(path).read_text())
    except (OSError, ValueError):
        return default


def bins(samples, minutes):
    groups = defaultdict(list)
    for s in samples:
        groups[s["t"] // minutes * minutes].append(s)
    rows = []
    for t in sorted(groups):
        g = groups[t]
        x = y = 0.0
        for s in g:
            if s["dir"] is not None and s["wind"]:
                x += s["wind"] * math.sin(math.radians(s["dir"])); y += s["wind"] * math.cos(math.radians(s["dir"]))
        rain = [s["rain"] for s in g if s["rain"] is not None]
        rows.append([t, mean([s["temp"] for s in g], 1), mean([s["dew"] for s in g], 1), mean([s["rh"] for s in g], 0),
                     mean([s["wind"] for s in g], 1), peak([s["gust"] for s in g]),
                     round(math.degrees(math.atan2(x, y)) % 360) if math.hypot(x, y) > 1e-6 else None,
                     mean([s["press"] for s in g], 3), peak([s["rate"] for s in g]), round(sum(rain), 4) if rain else None])
    return rows


def main(src, out):
    src, out = Path(src), Path(out)
    here = Path(__file__).resolve().parent.parent
    summary = load(src / "observations/KCAMORAG71_daily_summary.json", {}).get("days", {})
    confirmed = load(src / "climate/rainfall_confirmations.json", {}).get("days", {})
    export = load(here / "ambient_climate_daily_2025_2026.json", {}).get("days", {})
    last_export = max(export, default="")
    by_day = {}
    for path in sorted((src / "observations").glob("KCAMORAG71_*.csv")):
        m = re.fullmatch(r"KCAMORAG71_(\d{4}-\d{2}-\d{2})\.csv", path.name)
        if not m:
            continue
        rows = []
        with path.open(newline="") as f:
            for r in csv.DictReader(f):
                try:
                    t = datetime.fromisoformat(r["timestamp_utc"].replace("Z", "+00:00"))
                except (KeyError, ValueError):
                    continue
                rows.append({"t": int(t.timestamp()) // 60, "temp": num(r, "temperature_f"), "dew": num(r, "dew_point_f"), "rh": num(r, "humidity_pct"),
                             "wind": num(r, "wind_speed_mph"), "gust": num(r, "wind_gust_mph"), "dir": num(r, "wind_direction_deg"),
                             "press": num(r, "pressure_inhg"), "rate": num(r, "precip_observation_in"), "rain": None})
        rows.sort(key=lambda s: s["t"])
        by_day[m.group(1)] = rows
    if not by_day:
        raise SystemExit("No station archive found; keeping the published history")

    daily, everything = [], []
    for day in sorted(set(export) | set(by_day)):
        rows, ex = by_day.get(day, []), export.get(day)
        rates = [s for s in rows if s["rate"] is not None]
        # The export's last day was cut off partway through, so the archive takes over from there.
        use_export = ex is not None and (day < last_export or not rows)
        rain = source = None
        if "daily_precipitation_in" in summary.get(day, {}):
            rain, source = summary[day]["daily_precipitation_in"], "gauge"
        elif ex is not None and ex.get("rain_in_export") is not None:
            rain, source = ex["rain_in_export"], "export"
        elif len(rates) >= 1000 and not any(s["rate"] for s in rates):
            rain, source = 0.0, "no rain sampled"
        floor = confirmed.get(day, {}).get("total_in")
        if floor is not None and (rain is None or rain < floor):
            rain, source = floor, "owner confirmed"
        # Rain per sample: rate x time since the previous sample, scaled to the day's gauge total.
        prev = None
        for s in rates:
            step = min(s["t"] - prev, 5) if prev is not None else 1
            s["rain"], prev = s["rate"] * step / 60, s["t"]
        total = sum(s["rain"] for s in rates)
        if total > 0 and rain is not None:
            for s in rates:
                s["rain"] *= rain / total
        temps = [s["temp"] for s in rows if s["temp"] is not None]
        gust = max((s for s in rows if s["gust"] is not None), key=lambda s: s["gust"], default=None)
        press = [s["press"] for s in rows if s["press"] is not None]
        rh = [s["rh"] for s in rows if s["rh"] is not None]
        daily.append({"d": day, "hi": ex["high_f"] if use_export else max(temps, default=None), "lo": ex["low_f"] if use_export else min(temps, default=None),
                      "mean": ex.get("mean_f") if use_export else mean(temps, 1), "rain": rain, "rain_src": source,
                      "gust": gust["gust"] if gust else None, "gust_t": gust["t"] if gust else None,
                      "pmax": max(press, default=None), "pmin": min(press, default=None), "rhmax": max(rh, default=None), "rhmin": min(rh, default=None),
                      "n": len(rows), "src": "export" if use_export else "archive"})
        everything += rows

    events, cur = [], None
    for s in everything:
        if not s["rain"]:
            continue
        if cur is None or s["t"] - cur["end"] > EVENT_GAP_MIN:
            cur = {"start": s["t"], "end": s["t"], "total": 0.0, "rate": 0.0}
            events.append(cur)
        cur["end"], cur["total"], cur["rate"] = s["t"], cur["total"] + s["rain"], max(cur["rate"], s["rate"])
    events = [{**e, "total": round(e["total"], 2)} for e in events if e["total"] >= 0.015]

    last = max(s["t"] for s in everything)
    head = {"station": "KCAMORAG71", "generated_utc": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            "last_observation_utc": datetime.fromtimestamp(last * 60, timezone.utc).isoformat()}
    out.mkdir(parents=True, exist_ok=True)
    save = lambda name, body: (out / name).write_text(json.dumps({**head, **body}, separators=(",", ":")) + "\n")
    save("recent.json", {"step_min": 10, "cols": COLS, "rows": bins([s for s in everything if s["t"] > last - 9 * 1440], 10)})
    save("hourly.json", {"step_min": 60, "cols": COLS, "rows": bins(everything, 60)})
    save("daily.json", {"days": daily, "events": events, "event_gap_hours": EVENT_GAP_MIN // 60, "archive_from": min(by_day), "samples": len(everything)})
    print(f"Station history: {len(daily)} days, {len(everything)} samples, {len(events)} rain events, through {head['last_observation_utc']}")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else "station-data")
