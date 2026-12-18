#!/usr/bin/env python3
"""One-off: terrain heights for the weather map's forecast downscaling (basemap/california_terrain.json).

z:  surface height (m) on the map's 2.5 km grid, from the NOAA RTMA terrain field (same grid as norcal_temp.json).
zs: the same terrain averaged over each 0.25-degree ensemble grid box, standing in for the smoother terrain the
    25 km ensemble model sees. The map adds lapse-rate * (zs - z) to the ensemble temperature.
Rerun only if the map box or grids change.
"""
import json, sys, tempfile
from pathlib import Path
import numpy as np, xarray as xr
from scipy.spatial import cKDTree
sys.path.insert(0, str(Path(__file__).resolve().parent))
from nowcast_test import BUCKET, fetch, latest_analysis  # noqa: E402
from temp_map import SOUTH, WEST, NORTH, EAST, STEP  # noqa: E402
import eps_map  # noqa: E402

ROOT = Path(__file__).resolve().parents[1]
key = latest_analysis()
rows = [l.split(":") for l in fetch(f"{BUCKET}/{key}.idx").decode().splitlines()]
i = next(i for i, r in enumerate(rows) if r[3] == "HGT" and r[4] == "surface")
blob = fetch(f"{BUCKET}/{key}", {"Range": f"bytes={rows[i][1]}-{int(rows[i + 1][1]) - 1}"})
tmp = tempfile.NamedTemporaryFile(suffix=".grb2", delete=False); tmp.write(blob); tmp.close()
ds = xr.open_dataset(tmp.name, engine="cfgrib", backend_kwargs={"filter_by_keys": {"shortName": "orog"}, "indexpath": ""})
var = list(ds.data_vars)[0]
lat = ds.latitude.values; lon = np.where(ds.longitude.values > 180, ds.longitude.values - 360, ds.longitude.values); z = ds[var].values
keep = (lat > SOUTH - .5) & (lat < NORTH + .5) & (lon > WEST - .5) & (lon < EAST + .5) & np.isfinite(z)
c = np.cos(np.radians((SOUTH + NORTH) / 2))
tree = cKDTree(np.column_stack([lat[keep], lon[keep] * c])); zk = z[keep]
ny = int(round((NORTH - SOUTH) / STEP)) + 1; nx = int(round((EAST - WEST) / STEP)) + 1
LA, LO = np.meshgrid(NORTH - np.arange(ny) * STEP, WEST + np.arange(nx) * STEP, indexing="ij")
d, ii = tree.query(np.column_stack([LA.ravel(), LO.ravel() * c]), k=4)
w = 1 / np.maximum(d, 1e-4) ** 2; zf = (zk[ii] * w).sum(1) / w.sum(1)
# ensemble grid: average of all analysis points inside each 0.25 deg box
eny = int(round((eps_map.NORTH - eps_map.SOUTH) / .25)) + 1; enx = int(round((eps_map.EAST - eps_map.WEST) / .25)) + 1
zs = []
for y in range(eny):
    la = eps_map.NORTH - y * .25
    for x in range(enx):
        lo = eps_map.WEST + x * .25
        m = (np.abs(lat[keep] - la) <= .125) & (np.abs(lon[keep] - lo) <= .125)
        zs.append(int(round(float(zk[m].mean()))) if m.any() else 0)
out = {"source": "NOAA RTMA terrain (" + key + ")", "south": SOUTH, "west": WEST, "north": NORTH, "east": EAST, "step": STEP, "nx": nx, "ny": ny,
       "z": np.round(zf).astype(int).tolist(),
       "ens": {"north": eps_map.NORTH, "west": eps_map.WEST, "step": .25, "nx": enx, "ny": eny, "zs": zs}}
(ROOT / "basemap" / "california_terrain.json").write_text(json.dumps(out, separators=(",", ":")))
print(nx, ny, enx, eny, "z max", int(zf.max()), "zs max", max(zs))
