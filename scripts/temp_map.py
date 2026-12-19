#!/usr/bin/env python3
"""California weather map data (half-hourly job).

Takes the newest NOAA Real-Time Mesoscale Analysis (RTMA rapid update: 2.5 km, every 15 minutes,
public domain), cuts out the box covered by the site's basemap, resamples it to a regular lat/lon grid
and writes one small JSON file the map page colors in the browser:

  map-data/norcal_temp.json  {valid_utc, south, west, north, east, step, nx, ny, t: [whole deg F ...],
                              fl: feels-like, coarse: {5 km grid: td, ws, wg, wd, cc, vis}}

Rows run north to south, columns west to east. Also samples the analysis at a list of reference cities
so the zoomed-out map has labels across the region.
"""
import json
import sys
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

import numpy as np
from scipy.spatial import cKDTree

sys.path.insert(0, str(Path(__file__).resolve().parent))
from nowcast_test import BUCKET, fetch, latest_analysis  # noqa: E402  (same RTMA source and helpers)

import tempfile  # noqa: E402
import xarray as xr  # noqa: E402

ROOT = Path(__file__).resolve().parents[1]
SOUTH, WEST, NORTH, EAST = 32.4, -124.6, 42.05, -114.0   # basemap/california.pmtiles extent (all of California)
STEP = 0.025                                              # ~2.5 km, the analysis' own spacing
# Marker tiers (the map's hierarchy): 1 = statewide reference points, one per climate region; 2 = shown from
# regional zoom; anything else (3) from closer in, typically a place within ~20 km of a larger one.
TIER = {n: 1 for n in ("Crescent City", "Eureka", "Redding", "Mount Shasta", "Alturas", "Ukiah", "Chico", "Susanville",
                       "Santa Rosa", "Sacramento", "South Lake Tahoe", "San Francisco", "San Jose", "Monterey", "Modesto",
                       "Yosemite Valley", "Fresno", "Bishop", "Paso Robles", "Bakersfield", "Death Valley", "Santa Barbara",
                       "Los Angeles", "Barstow", "Palm Springs", "San Diego", "El Centro", "Needles")}
TIER.update({n: 2 for n in ("Oakland", "Stockton", "Merced", "Visalia", "Truckee", "Mammoth Lakes", "Lone Pine", "Ridgecrest",
                            "Lancaster", "Riverside", "Twentynine Palms", "Blythe", "Big Bear Lake", "Long Beach",
                            "San Luis Obispo", "Santa Maria", "Ventura", "Santa Cruz", "Napa", "Fort Bragg", "Yreka",
                            "Weaverville", "Quincy", "Red Bluff", "Grass Valley", "Placerville", "Coalinga", "Kernville",
                            "Tehachapi", "Bridgeport", "Big Sur", "King City", "Oceanside", "Temecula", "Indio", "Victorville",
                            "Baker", "Julian", "Borrego Springs", "Garberville", "Chester", "Walnut Creek", "Half Moon Bay",
                            "Livermore", "Lakeport", "Sonora", "Los Banos", "Lompoc")})
CITIES = [("Redding", 40.5865, -122.3917), ("Chico", 39.7285, -121.8375), ("Eureka", 40.8021, -124.1637),
          ("Ukiah", 39.1502, -123.2078), ("Santa Rosa", 38.4405, -122.7144), ("Napa", 38.2975, -122.2869),
          ("Sacramento", 38.5816, -121.4944), ("Davis", 38.5449, -121.7405), ("Stockton", 37.9577, -121.2908),
          ("Modesto", 37.6391, -120.9969), ("Merced", 37.3022, -120.4830), ("Fresno", 36.7378, -119.7871),
          ("San Francisco", 37.7749, -122.4194), ("Oakland", 37.8044, -122.2712), ("San Jose", 37.3382, -121.8863),
          ("Santa Cruz", 36.9741, -122.0308), ("Monterey", 36.6002, -121.8947), ("Half Moon Bay", 37.4636, -122.4286),
          ("Walnut Creek", 37.9101, -122.0652), ("Livermore", 37.6819, -121.7680), ("Vallejo", 38.1041, -122.2566),
          ("Petaluma", 38.2324, -122.6367), ("Auburn", 38.8966, -121.0769), ("Placerville", 38.7296, -120.7985),
          ("South Lake Tahoe", 38.9399, -119.9772), ("Truckee", 39.3280, -120.1833), ("Yosemite Valley", 37.7456, -119.5936),
          ("Sonora", 37.9841, -120.3822), ("Grass Valley", 39.2191, -121.0611), ("Oroville", 39.5138, -121.5564),
          ("Yuba City", 39.1404, -121.6169), ("Red Bluff", 40.1785, -122.2358), ("Mount Shasta", 41.3099, -122.3106),
          ("Fort Bragg", 39.4457, -123.8053), ("Lakeport", 39.0430, -122.9158), ("Woodland", 38.6785, -121.7733),
          ("Lodi", 38.1302, -121.2724), ("Tracy", 37.7397, -121.4252), ("Gilroy", 37.0058, -121.5683),
          ("Salinas", 36.6777, -121.6555), ("Hollister", 36.8525, -121.4016), ("Crescent City", 41.7558, -124.2026),
          ("Susanville", 40.4163, -120.6530), ("Quincy", 39.9368, -120.9472), ("Mammoth Lakes", 37.6485, -118.9721),
          ("Alturas", 41.4871, -120.5424), ("Bishop", 37.3635, -118.3951), ("Lone Pine", 36.6060, -118.0629),
          ("Death Valley", 36.4616, -116.8656), ("Visalia", 36.3302, -119.2921), ("Bakersfield", 35.3733, -119.0187),
          ("Paso Robles", 35.6266, -120.6910), ("San Luis Obispo", 35.2828, -120.6596), ("Santa Maria", 34.9530, -120.4357),
          ("Santa Barbara", 34.4208, -119.6982), ("Ventura", 34.2746, -119.2290), ("Lancaster", 34.6868, -118.1542),
          ("Ridgecrest", 35.6225, -117.6709), ("Barstow", 34.8958, -117.0173), ("Needles", 34.8481, -114.6141),
          ("Los Angeles", 34.0522, -118.2437), ("Santa Monica", 34.0195, -118.4912), ("Pasadena", 34.1478, -118.1445),
          ("Long Beach", 33.7701, -118.1937), ("Anaheim", 33.8366, -117.9143), ("Irvine", 33.6846, -117.8265),
          ("Victorville", 34.5362, -117.2928), ("Big Bear Lake", 34.2439, -116.9114), ("San Bernardino", 34.1083, -117.2898),
          ("Riverside", 33.9806, -117.3755), ("Palm Springs", 33.8303, -116.5453), ("Indio", 33.7206, -116.2156),
          ("Twentynine Palms", 34.1356, -116.0542), ("Blythe", 33.6103, -114.5964), ("Temecula", 33.4936, -117.1484),
          ("Oceanside", 33.1959, -117.3795), ("Escondido", 33.1192, -117.0864), ("San Diego", 32.7157, -117.1611),
          ("El Centro", 32.7920, -115.5631), ("Borrego Springs", 33.2559, -116.3750),
          # Climate regions the list above left thin: Klamath/Trinity, Lost Coast, northern Sierra, foothills,
          # west side of the San Joaquin, southern Sierra, Kern, eastern Sierra, Big Sur, Lompoc, SoCal mountains, Mojave.
          ("Yreka", 41.7354, -122.6345), ("Weaverville", 40.7310, -122.9420), ("Garberville", 40.1001, -123.7953),
          ("Chester", 40.3063, -121.2319), ("Willows", 39.5243, -122.1936), ("Jackson", 38.3488, -120.7741),
          ("Mariposa", 37.4849, -119.9663), ("Los Banos", 37.0583, -120.8499), ("Coalinga", 36.1397, -120.3601),
          ("Three Rivers", 36.4388, -118.9045), ("Kernville", 35.7547, -118.4253), ("Tehachapi", 35.1322, -118.4490),
          ("Bridgeport", 38.2557, -119.2313), ("Big Sur", 36.2704, -121.8081), ("King City", 36.2127, -121.1260),
          ("Lompoc", 34.6391, -120.4579), ("Ojai", 34.4480, -119.2429), ("Idyllwild", 33.7400, -116.7189),
          ("Julian", 33.0786, -116.6020), ("Baker", 35.2650, -116.0731)]


FIELDS = {  # idx record prefix -> cfgrib shortName
    "t": ("TMP:2 m above ground", "2t"), "td": ("DPT:2 m above ground", "2d"),
    "wd": ("WDIR:10 m above ground", "10wdir"), "ws": ("WIND:10 m above ground", "10si"),
    "wg": ("GUST:10 m above ground", "i10fg"), "vis": ("VIS:surface", "vis"),
    "cc": ("TCDC:entire atmosphere", "tcc")}
MS_TO_MPH = 2.23694

# California outline (lon, lat), simplified, from the PublicaMundi us-states GeoJSON (US Census boundaries).
# The map shows California plus coastal water within MARINE_DEG of it, so offshore fog and stratus stay visible
# while Nevada, Oregon and Mexico are left blank.
CA_OUTLINE = [(-123.233,42.006),(-122.379,42.012),(-121.037,41.995),(-120.002,41.995),(-119.996,40.265),(-120.002,38.999),(-118.715,38.101),(-117.499,37.219),(-116.540,36.502),(-115.850,35.971),(-114.634,35.001),(-114.634,34.875),(-114.470,34.711),(-114.333,34.448),(-114.136,34.306),(-114.257,34.174),(-114.415,34.108),(-114.536,33.933),(-114.498,33.698),(-114.525,33.550),(-114.728,33.407),(-114.662,33.035),(-114.525,33.029),(-114.470,32.843),(-114.525,32.756),(-114.722,32.717),(-116.048,32.624),(-117.126,32.537),(-117.247,32.668),(-117.252,32.876),(-117.329,33.123),(-117.472,33.298),(-117.784,33.539),(-118.184,33.763),(-118.260,33.703),(-118.414,33.741),(-118.392,33.840),(-118.567,34.043),(-118.802,33.999),(-119.219,34.147),(-119.279,34.267),(-119.558,34.415),(-119.876,34.410),(-120.139,34.475),(-120.473,34.448),(-120.648,34.579),(-120.610,34.859),(-120.670,34.903),(-120.632,35.100),(-120.895,35.248),(-120.906,35.450),(-121.004,35.461),(-121.168,35.637),(-121.283,35.675),(-121.333,35.784),(-121.716,36.195),(-121.897,36.316),(-121.935,36.639),(-121.859,36.611),(-121.787,36.803),(-121.930,36.978),(-122.105,36.956),(-122.335,37.115),(-122.417,37.241),(-122.401,37.362),(-122.516,37.521),(-122.516,37.783),(-122.330,37.783),(-122.406,38.150),(-122.488,38.112),(-122.505,37.931),(-122.702,37.893),(-122.938,38.030),(-122.976,38.265),(-123.129,38.452),(-123.332,38.567),(-123.441,38.698),(-123.737,38.956),(-123.688,39.032),(-123.825,39.366),(-123.765,39.553),(-123.852,39.832),(-124.110,40.106),(-124.362,40.259),(-124.411,40.440),(-124.159,40.878),(-124.110,41.026),(-124.159,41.141),(-124.066,41.442),(-124.148,41.716),(-124.257,41.782),(-124.214,42.001),(-123.233,42.006)]
MARINE_DEG = 0.35


def in_polygon(lon, lat, poly):
    """Even-odd ray casting, vectorised over numpy arrays of points."""
    inside = np.zeros(lon.shape, bool)
    xs, ys = np.array([p[0] for p in poly]), np.array([p[1] for p in poly])
    for i in range(len(poly)):
        x1, y1, x2, y2 = xs[i - 1], ys[i - 1], xs[i], ys[i]
        cross = ((y1 > lat) != (y2 > lat)) & (lon < (x2 - x1) * (lat - y1) / np.where(y2 == y1, 1e-12, y2 - y1) + x1)
        inside ^= cross
    return inside


def display_mask(LA, LO, land):
    """True where the map should show colors: inside California, or water within MARINE_DEG of it."""
    inside = in_polygon(LO, LA, CA_OUTLINE)
    if land is None:
        return inside
    pts = np.column_stack([LA[inside], LO[inside] * np.cos(np.radians(LA[inside]))])
    d, _ = cKDTree(pts).query(np.column_stack([LA.ravel(), (LO * np.cos(np.radians(LA))).ravel()]))
    return inside | ((~land) & (d.reshape(LA.shape) <= MARINE_DEG))


def analysis_fields(key=None, only=None):
    """Download only the byte ranges of the fields we draw (about 6 MB each)."""
    key = key or latest_analysis()
    idx = fetch(f"{BUCKET}/{key}.idx").decode().splitlines()
    rows = [line.split(":") for line in idx]
    out, valid, lat, lon = {}, None, None, None
    for name, (prefix, short) in FIELDS.items():
        if only and name not in only:
            continue
        for i, r in enumerate(rows):
            if (r[3] + ":" + r[4]).startswith(prefix):
                end = int(rows[i + 1][1]) - 1 if i + 1 < len(rows) else ""
                blob = fetch(f"{BUCKET}/{key}", {"Range": f"bytes={int(r[1])}-{end}"})
                break
        else:
            if name == "t":
                raise SystemExit("No 2 m temperature in " + key)
            print("missing field", name)
            continue
        tmp = tempfile.NamedTemporaryFile(suffix=".grb2", delete=False)
        tmp.write(blob)
        tmp.close()
        ds = xr.open_dataset(tmp.name, engine="cfgrib", backend_kwargs={"filter_by_keys": {"shortName": short}, "indexpath": ""})
        var = list(ds.data_vars)[0]
        if lat is None:
            valid = np.datetime_as_string(ds["valid_time"].values if "valid_time" in ds else ds["time"].values, unit="m")
            lat = ds.latitude.values
            lon = np.where(ds.longitude.values > 180, ds.longitude.values - 360, ds.longitude.values)
        out[name] = ds[var].values.astype(float)
        Path(tmp.name).unlink(missing_ok=True)
    return key, str(valid) + "Z", lat, lon, out


def feels_like(t, td, wind):
    """Apparent temperature (Steadman / Australian BoM, as Open-Meteo uses): air temperature adjusted for
    humidity and wind at every temperature. t and td in °F, wind in mph at 10 m."""
    tc, tdc = (t - 32) * 5 / 9, (td - 32) * 5 / 9
    e = 6.105 * np.exp(17.27 * tdc / (237.7 + tdc))
    at = tc + 0.33 * e - 0.70 * np.maximum(wind, 0) / MS_TO_MPH - 4.0
    return np.where(np.isfinite(at), at * 9 / 5 + 32, t)


def regrid(tree, src, LA, LO, c, idw=True):
    dist, ii = tree.query(np.column_stack([LA.ravel(), LO.ravel() * c]), k=4 if idw else 1)
    if idw:
        w = 1 / np.maximum(dist, 1e-4) ** 2
        g = (src[ii] * w).sum(1) / w.sum(1)
        g[dist[:, 0] > 0.06] = np.nan
    else:
        g = src[ii].astype(float)
        g[dist > 0.06] = np.nan
    return g


def ints(a, scale=1):
    return np.where(np.isfinite(a), np.round(a * scale), -9999).astype(int).ravel().tolist()


def key_24h_before(key):
    """The analysis file for the same time one day earlier: rtma2p5_ru.YYYYMMDD/rtma2p5_ru.tHHMMz... ."""
    day = key.split("/")[0].split(".")[-1]
    prev = (datetime.strptime(day, "%Y%m%d") - timedelta(days=1)).strftime("%Y%m%d")
    return key.replace(day, prev)


PAST_URL = "https://raw.githubusercontent.com/russomatt-wx/moraga-weather-graphics/map-data/t_past.json"


def past_analyses(valid, LA2, LO2, show_c, c):
    """Temperature analyses every 3 hours over the past day on the 5 km grid (map-data/t_past.json), so the
    page can show the 24-hour change for the next day's forecast hours against what actually happened.
    Reuses the previous file and downloads only missing hours (about 6 MB each)."""
    import urllib.request
    try:
        with urllib.request.urlopen(PAST_URL + "?t=%d" % time.time(), timeout=30) as r:
            prev = json.loads(r.read())
    except Exception:
        prev = {}
    have = prev.get("grids", {}) if prev.get("nx") == LA2.shape[1] and prev.get("ny") == LA2.shape[0] else {}
    v = datetime.strptime(valid, "%Y-%m-%dT%H:%MZ")
    last = v.replace(hour=v.hour - v.hour % 3, minute=0)
    grids = {}
    for k in range(8):
        t = last - timedelta(hours=3 * k)
        iso = t.strftime("%Y-%m-%dT%H:%MZ")
        if iso in have:
            grids[iso] = have[iso]
            continue
        key = t.strftime("rtma2p5_ru.%Y%m%d/rtma2p5_ru.t%H%Mz.2dvaranl_ndfd.grb2")
        try:
            _, _, la, lo, f = analysis_fields(key, only=("t",))
            tf = (f["t"] - 273.15) * 9 / 5 + 32
            kp = (la >= SOUTH - 0.2) & (la <= NORTH + 0.2) & (lo >= WEST - 0.2) & (lo <= EAST + 0.2) & np.isfinite(tf)
            g = regrid(cKDTree(np.column_stack([la[kp], lo[kp] * c])), tf[kp], LA2, LO2, c)
            g[~show_c] = np.nan
            grids[iso] = ints(g)
            print("past analysis", iso, "downloaded")
        except Exception as e:
            print("past analysis", iso, "unavailable:", e.__class__.__name__)
    return {"step": float(LA2[0, 0] - LA2[1, 0]), "nx": LA2.shape[1], "ny": LA2.shape[0], "north": NORTH, "west": WEST,
            "missing": -9999, "grids": grids}


def main():
    key, valid, lat, lon, f = analysis_fields()
    tf = (f["t"] - 273.15) * 9 / 5 + 32
    pad = 0.2
    keep = (lat >= SOUTH - pad) & (lat <= NORTH + pad) & (lon >= WEST - pad) & (lon <= EAST + pad) & np.isfinite(tf)
    src_lat, src_lon, src_t = lat[keep], lon[keep], tf[keep]
    src = {k: v[keep] for k, v in f.items()}
    if "td" in src:
        src["td"] = (src["td"] - 273.15) * 9 / 5 + 32
    for k in ("ws", "wg"):
        if k in src:
            src[k] = src[k] * MS_TO_MPH
    if "vis" in src:
        src["vis"] = src["vis"] / 1609.34           # miles
    # Nearest analysis point in an equal-distance space (longitude shrunk by cos(lat)), then a light
    # inverse-distance blend of the 4 nearest so the browser's bilinear upsampling stays smooth.
    c = np.cos(np.radians((SOUTH + NORTH) / 2))
    tree = cKDTree(np.column_stack([src_lat, src_lon * c]))
    ny = int(round((NORTH - SOUTH) / STEP)) + 1
    nx = int(round((EAST - WEST) / STEP)) + 1
    glat = NORTH - np.arange(ny) * STEP
    glon = WEST + np.arange(nx) * STEP
    LA, LO = np.meshgrid(glat, glon, indexing="ij")
    grid = regrid(tree, src_t, LA, LO, c)
    try:
        from global_land_mask import globe
        land_f = globe.is_land(LA, LO)
    except Exception:
        land_f = None
    show_f = display_mask(LA, LO, land_f)
    grid[~show_f.ravel()] = np.nan
    out_fields = {}
    if "td" in src and "ws" in src:
        fl_src = feels_like(src_t, src["td"], src["ws"])
        flg = regrid(tree, fl_src, LA, LO, c)
        flg[~show_f.ravel()] = np.nan
        out_fields["fl"] = ints(flg)
    # Other layers on a 5 km grid (every other point): plenty for dew point, wind, cloud and fog.
    STEP2 = STEP * 2
    ny2, nx2 = (ny - 1) // 2 + 1, (nx - 1) // 2 + 1
    LA2, LO2 = np.meshgrid(NORTH - np.arange(ny2) * STEP2, WEST + np.arange(nx2) * STEP2, indexing="ij")
    coarse = {}
    show_c = show_f[::2, ::2].ravel()   # the 5 km grid is every other point of the 2.5 km grid
    def masked(g):
        g[~show_c] = np.nan
        return g
    for k, scale in (("td", 1), ("ws", 1), ("wg", 1), ("cc", 1), ("vis", 10)):
        if k in src:
            coarse[k] = ints(masked(regrid(tree, src[k], LA2, LO2, c)), scale)
    if "wd" in src:   # direction: nearest point (averaging angles across 0/360 would be wrong)
        coarse["wd"] = ints(masked(regrid(tree, src["wd"], LA2, LO2, c, idw=False)))
    try:   # land/water on the 5 km grid, so "warmest/coldest" callouts skip the open ocean
        from global_land_mask import globe
        coarse["land"] = "".join("1" if v else "0" for v in globe.is_land(LA2.ravel(), LO2.ravel()))
    except Exception as e:  # optional: the map works without it
        print("no land mask:", e)
    t10 = ints(grid)
    # 24-hour temperature change: the same analysis one day earlier (temperature only, about 6 MB more).
    d24, src_d24 = None, None
    try:
        _, valid24, lat24, lon24, f24 = analysis_fields(key_24h_before(key), only=("t",))
        t24 = (f24["t"] - 273.15) * 9 / 5 + 32
        k24 = (lat24 >= SOUTH - pad) & (lat24 <= NORTH + pad) & (lon24 >= WEST - pad) & (lon24 <= EAST + pad) & np.isfinite(t24)
        tree24 = cKDTree(np.column_stack([lat24[k24], lon24[k24] * c]))
        g24 = regrid(tree24, t24[k24], LA, LO, c)
        d24 = grid - g24
        d24[~show_f.ravel()] = np.nan
        out_fields["d24"] = ints(d24)
        out_fields["d24_from_utc"] = valid24
        _, j24 = tree24.query(np.column_stack([src_lat, src_lon * c]))
        src_d24 = src_t - t24[k24][j24]
    except Exception as e:  # optional layer: the rest of the map doesn't depend on it
        print("no 24-hour change:", e.__class__.__name__, e)
    cities = []
    for name, la, lo in CITIES:
        if SOUTH <= la <= NORTH and WEST <= lo <= EAST:
            d, j = tree.query([la, lo * c])
            if d < 0.05:
                row = {"name": name, "lat": la, "lon": lo, "tier": TIER.get(name, 3), "t": round(float(src_t[j]), 1)}
                for k in ("td", "ws", "wg", "wd", "cc", "vis"):
                    if k in src and np.isfinite(src[k][j]):
                        row[k] = round(float(src[k][j]), 1)
                if src_d24 is not None and np.isfinite(src_d24[j]):
                    row["d24"] = round(float(src_d24[j]), 1)
                if "td" in src and "ws" in src:
                    row["fl"] = round(float(feels_like(src_t[j:j + 1], src["td"][j:j + 1], src["ws"][j:j + 1])[0]), 1)
                cities.append(row)
    out = {"source": "NOAA RTMA rapid update (2.5 km analysis)", "file": key, "valid_utc": valid,
           "generated_utc": datetime.now(timezone.utc).isoformat(timespec="minutes"),
           "south": SOUTH, "west": WEST, "north": NORTH, "east": EAST, "step": STEP, "nx": nx, "ny": ny,
           "missing": -9999, "t": t10, **out_fields,
           "coarse": {"step": STEP2, "nx": nx2, "ny": ny2, "vis_scale": 10, **coarse}, "cities": cities}
    dest = ROOT / "map-data"
    dest.mkdir(exist_ok=True)
    try:
        past = past_analyses(valid, LA2, LO2, show_c, c)
        (dest / "t_past.json").write_text(json.dumps(past, separators=(",", ":")))
    except Exception as e:  # optional: only the near-term 24-hour change needs it
        print("no past analyses:", e)
    (dest / "norcal_temp.json").write_text(json.dumps(out, separators=(",", ":")))
    print(valid, nx, "x", ny, "cities", len(cities), "range %.0f..%.0f F" % (np.nanmin(grid), np.nanmax(grid)),
          "layers", sorted(out_fields) + sorted(coarse))


if __name__ == "__main__":
    t0 = time.time()
    main()
    print("done in %.0fs" % (time.time() - t0))
