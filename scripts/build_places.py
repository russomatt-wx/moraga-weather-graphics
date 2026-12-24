#!/usr/bin/env python3
"""Build basemap/ca_places.json: California cities and towns for the weather map's labels.

Read once from the site's own base map (basemap/california.pmtiles, OpenStreetMap data), so names and positions match it.
Needs: pip install pmtiles mapbox_vector_tile. Rerun only when the base map file is replaced.
Output: [[name, lat, lon, population], ...], largest first.
"""
import gzip, json, math
from pathlib import Path
import mapbox_vector_tile as mvt
from pmtiles.reader import Reader, MmapSource

ROOT = Path(__file__).resolve().parents[1]
Z, N = 11, 2 ** 11
KEEP = {"city", "town", "village"}
RENAME = {"Town Center": "Mountain House"}  # the base map labels this town by its center


def inside(poly, lon, lat):
    hit = False
    for ring in poly:
        j = len(ring) - 1
        for i in range(len(ring)):
            a, b = ring[i], ring[j]
            if (a[1] > lat) != (b[1] > lat) and lon < (b[0] - a[0]) * (lat - a[1]) / (b[1] - a[1]) + a[0]:
                hit = not hit
            j = i
    return hit


def main():
    states = json.loads((ROOT / "basemap/ca_regions.json").read_text())["states"]
    ca = next(s["p"] for s in states if s["n"] == "California")
    ty = lambda la: int((1 - math.asinh(math.tan(math.radians(la))) / math.pi) / 2 * N)
    tx = lambda lo: int((lo + 180) / 360 * N)
    places = {}
    with open(ROOT / "basemap/california.pmtiles", "rb") as fh:
        reader = Reader(MmapSource(fh))
        for y in range(ty(42.1), ty(32.4) + 1):
            for x in range(tx(-124.6), tx(-114.0) + 1):
                blob = reader.get(Z, x, y)
                if not blob:
                    continue
                if blob[:2] == b"\x1f\x8b":
                    blob = gzip.decompress(blob)
                layer = mvt.decode(blob, default_options={"y_coord_down": True}).get("places")
                for f in (layer or {}).get("features", []):
                    p, g = f["properties"], f["geometry"]
                    if p.get("kind") != "locality" or p.get("kind_detail") not in KEEP or g["type"] != "Point":
                        continue
                    name, (px, py), ext = RENAME.get(p.get("name"), p.get("name")), g["coordinates"], layer["extent"]
                    if not name or not (0 <= px < ext and 0 <= py < ext):
                        continue
                    lon = (x + px / ext) / N * 360 - 180
                    lat = math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * (y + py / ext) / N))))
                    if any(inside(poly, lon, lat) for poly in ca):
                        places[(name, round(lat, 1), round(lon, 1))] = [name, round(lat, 4), round(lon, 4), int(p.get("population") or 0)]
    rows = sorted(places.values(), key=lambda r: (-r[3], r[0]))
    (ROOT / "basemap/ca_places.json").write_text(json.dumps(rows, ensure_ascii=False, separators=(",", ":")))
    print(len(rows), "places;", rows[:3])


if __name__ == "__main__":
    main()
