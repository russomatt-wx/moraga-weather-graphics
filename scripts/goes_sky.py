"""Cloud cover over every location from the GOES-18 satellite (map-radar/sky.json), refreshed with the radar job.

For each entry in locations.json, from the last three 5-minute scans together (so one passing cloud doesn't flip it):
  cover  percent of the ~10 km around the town that the clear-sky mask calls cloudy (nearest pixels count double)
  cod    cloud optical depth, median of the cloudy pixels (under ~3 is thin, high haze; 8 and up is a solid deck);
         null when it could not be retrieved
The observations Worker (live-observations/wu.js) combines this with the station's sunlight and airport reports.
Checked against 5 days of Bay Area airport reports: reliable by day; at night the mask often calls clear skies cloudy.
Source: NOAA GOES-18 on AWS Open Data (noaa-goes18), public domain.
"""
import json
import re
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

import netCDF4
import numpy as np

ROOT = Path(__file__).resolve().parents[1]
BUCKET = "https://noaa-goes18.s3.amazonaws.com/"
MASK, DEPTH = "ABI-L2-ACMC", "ABI-L2-CODC"
MAX_AGE_MIN = 40
SCANS = 3


def get(url, tries=3):
    for k in range(tries):
        try:
            with urllib.request.urlopen(url, timeout=40) as r:
                return r.read()
        except Exception:
            if k == tries - 1:
                raise


def scans(product, now):
    """{scan start 'YYYYJJJHHMM': key} for this hour and the last."""
    out = {}
    for h in (1, 0):
        prefix = f"{product}/{(now - timedelta(hours=h)):%Y/%j/%H}/"
        for key in re.findall(r"<Key>([^<]+)</Key>", get(f"{BUCKET}?list-type=2&prefix={prefix}").decode()):
            out[re.search(r"_s(\d{11})", key)[1]] = key
    return out


def pixel(ds, lat, lon):
    """Nearest (row, column) on the satellite's fixed grid (GOES-R Product User's Guide, vol. 5)."""
    g = ds["goes_imager_projection"]
    a, b = g.semi_major_axis, g.semi_minor_axis
    H = g.perspective_point_height + a
    la, dl = np.radians(lat), np.radians(lon - g.longitude_of_projection_origin)
    pc = np.arctan((b / a) ** 2 * np.tan(la))
    rc = b / np.sqrt(1 - (1 - (b / a) ** 2) * np.cos(pc) ** 2)
    sx, sy, sz = H - rc * np.cos(pc) * np.cos(dl), -rc * np.cos(pc) * np.sin(dl), rc * np.sin(pc)
    y, x = np.arctan(sz / sx), np.arcsin(-sy / np.sqrt(sx * sx + sy * sy + sz * sz))
    return int(np.abs(ds["y"][:] - y).argmin()), int(np.abs(ds["x"][:] - x).argmin())


def window(ds, name, lat, lon):
    j, i = pixel(ds, lat, lon)
    return np.ma.masked_invalid(ds[name][j - 2:j + 3, i - 2:i + 3])


def main():
    now = datetime.now(timezone.utc)
    masks, depths = scans(MASK, now), scans(DEPTH, now)
    if not masks:
        raise SystemExit("No GOES cloud mask found")
    stamps = sorted(set(masks) & set(depths) or set(masks))[-SCANS:]
    times = [datetime.strptime(t, "%Y%j%H%M").replace(tzinfo=timezone.utc) for t in stamps]
    valid = times[-1]
    stamps = [t for t, at in zip(stamps, times) if (valid - at).total_seconds() <= 20 * 60]
    if (now - valid).total_seconds() > MAX_AGE_MIN * 60:
        raise SystemExit(f"Newest GOES scan is old: {valid}")
    M = [netCDF4.Dataset("mask", memory=get(BUCKET + masks[t])) for t in stamps]
    D = [netCDF4.Dataset("depth", memory=get(BUCKET + depths[t])) for t in stamps if t in depths]
    near = np.ones((5, 5))
    near[1:4, 1:4] = 2
    sky = {}
    for loc in json.loads((ROOT / "locations.json").read_text())["locations"]:
        good = [m for m in (window(ds, "BCM", loc["lat"], loc["lon"]) for ds in M) if m.count() >= 13]
        if not good:
            continue
        cover = float(np.mean([np.ma.average(m, weights=near) for m in good]))
        cod = np.concatenate([window(ds, "COD", loc["lat"], loc["lon"]).compressed() for ds in D]) if D else []
        sky[loc["id"]] = {"cover": round(cover * 100),
                          "cod": round(float(np.median(cod)), 1) if len(cod) >= 3 else None}
    if not sky:
        raise SystemExit("No usable satellite pixels")
    out = ROOT / "map-radar"
    out.mkdir(exist_ok=True)
    (out / "sky.json").write_text(json.dumps({"valid_utc": valid.isoformat().replace("+00:00", "Z"), "source": "NOAA GOES-18", "sky": sky}, separators=(",", ":")))
    print(valid, len(sky), "locations; Moraga", sky.get("moraga"))


if __name__ == "__main__":
    main()
