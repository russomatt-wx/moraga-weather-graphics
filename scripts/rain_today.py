"""Rain since midnight (Pacific) at every location, from NOAA's radar-and-gauge rainfall estimate.

MRMS publishes one-hour rainfall every hour on a 0.01 degree grid. For each hour since midnight this uses the best
version available: MultiSensor Pass 2 (radar corrected with gauges, about 1-2 hours later), then Pass 1, then
radar only. Hours already read at the best version are kept from the copy published last time, so a run normally
downloads two or three files. No private weather stations are used.

  map-radar/rain.json  {date, valid_utc, missing_hours, towns: {id: inches}, hours: {end_utc: {tier, v: {id: inches}}}}

The live-observations worker shows towns[id] as today's rain, except where a place has its own gauge.
Runs with the observed radar job (.github/workflows/mrms_radar.yml). Source: NOAA MRMS on AWS Open Data, public domain.
"""
import gzip
import json
import tempfile
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

import eccodes

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "map-radar" / "rain.json"
LAST = "https://raw.githubusercontent.com/russomatt-wx/moraga-weather-graphics/map-radar/rain.json"
BUCKET = "https://noaa-mrms-pds.s3.amazonaws.com/CONUS"
PT = ZoneInfo("America/Los_Angeles")
TIERS = [(3, "MultiSensor_QPE_01H_Pass2_00.00"), (2, "MultiSensor_QPE_01H_Pass1_00.00"), (1, "RadarOnly_QPE_01H_00.00")]


def fetch(url, tries=3):
    """Bytes, or None when the file isn't there (not published yet)."""
    for k in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "weather-map-builder"}), timeout=60) as r:
                return r.read()
        except urllib.error.HTTPError as e:
            if e.code in (403, 404):
                return None
            if k == tries - 1:
                raise
        except Exception:
            if k == tries - 1:
                raise


def sample(product, t, points):
    """{id: inches} at the grid cell holding each (id, lat, lon), or None when the file isn't published."""
    raw = fetch(f"{BUCKET}/{product}/{t:%Y%m%d}/MRMS_{product}_{t:%Y%m%d-%H%M%S}.grib2.gz")
    if raw is None:
        return None
    with tempfile.NamedTemporaryFile(suffix=".grib2") as tmp:
        tmp.write(gzip.decompress(raw))
        tmp.flush()
        with open(tmp.name, "rb") as fh:
            h = eccodes.codes_grib_new_from_file(fh)
            try:
                ni = eccodes.codes_get(h, "Ni")
                la0 = eccodes.codes_get(h, "latitudeOfFirstGridPointInDegrees")
                lo0 = eccodes.codes_get(h, "longitudeOfFirstGridPointInDegrees")
                d = eccodes.codes_get(h, "iDirectionIncrementInDegrees")
                v = eccodes.codes_get_values(h)
            finally:
                eccodes.codes_release(h)
    out = {}
    for i, la, lo in points:
        mm = float(v[round((la0 - la) / d) * ni + round((lo % 360 - lo0) / d)])
        out[i] = round(mm / 25.4, 4) if mm >= 0 else None        # negative = missing or no radar coverage
    return out


def main(now=None):
    now = now or datetime.now(timezone.utc)
    local = now.astimezone(PT)
    midnight = local.replace(hour=0, minute=0, second=0, microsecond=0).astimezone(timezone.utc)
    points = [(l["id"], l["lat"], l["lon"]) for l in json.loads((ROOT / "locations.json").read_text())["locations"]]
    try:
        last = json.loads(fetch(LAST) or b"{}")
    except Exception as e:
        print("previous copy unreadable:", e)
        last = {}
    kept = last.get("hours", {}) if last.get("date") == local.date().isoformat() else {}
    hours, missing, t = {}, [], midnight + timedelta(hours=1)
    while t <= now:
        key = t.strftime("%Y-%m-%dT%H:%MZ")
        have = kept.get(key)
        if have and set(have["v"]) != {p[0] for p in points}:
            have = None                                           # a location was added: read the hour again
        for tier, product in TIERS:
            if have and have["tier"] >= tier:
                break
            v = sample(product, t, points)
            if v is not None:
                have = {"tier": tier, "v": v}
                break
        if have:
            hours[key] = have
        else:
            missing.append(key)
        t += timedelta(hours=1)
    valid = max(hours) if hours else midnight.strftime("%Y-%m-%dT%H:%MZ")
    towns = {}
    for i, _, _ in points:
        vals = [h["v"][i] for h in hours.values()]
        towns[i] = round(sum(vals), 2) if all(x is not None for x in vals) else None
    OUT.parent.mkdir(exist_ok=True)
    OUT.write_text(json.dumps({"date": local.date().isoformat(), "valid_utc": valid, "generated_utc": now.strftime("%Y-%m-%dT%H:%MZ"),
                               "source": "NOAA MRMS hourly rainfall, radar corrected with gauges",
                               "missing_hours": [m for m in missing if m < valid], "towns": towns, "hours": hours}, separators=(",", ":")))
    print(f"rain since midnight through {valid}: {len(hours)} hours, tiers {[h['tier'] for h in hours.values()]}, missing {missing}")
    print({k: towns[k] for k in ("moraga", "berkeleyhills", "danville") if k in towns})


if __name__ == "__main__":
    main()
