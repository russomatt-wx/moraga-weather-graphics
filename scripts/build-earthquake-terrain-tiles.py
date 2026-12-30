"""Rebuild the detailed Earthquake Watch terrain tiles for California and nearby.

Development-only, like build-earthquake-topography.py, whose tint and shading this repeats so the
layers match. Downloads public USGS and Natural Earth data; no job runs it. The tiles are 512 px
pictures drawn at 256 CSS px, numbered as ordinary web map tiles. All-ocean tiles are left out.
"""
import argparse, json, math, shutil, time, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import gaussian_filter

parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
parser.add_argument('--input-dir', type=Path, required=True, help='Folder for the raw downloads, reused when present')
parser.add_argument('--output-dir', type=Path, help='Output folder (defaults to earthquakes-data)')
args = parser.parse_args()
root = Path(__file__).resolve().parents[1]
data, out, cache = root / 'earthquakes-data', args.output_dir or root / 'earthquakes-data', args.input_dir
cache.mkdir(parents=True, exist_ok=True)

LOW, HIGH, TILE = 7, 9, 512
X0, X1, Y0, Y1 = 19, 24, 47, 52          # Zoom 7 tiles, the last of each left out: 126.6W-112.5W, 31.9N-42.0N or a little more
R = 20037508.342789244
SPAN, CHUNK = 2 * R / 2 ** LOW, TILE * 2 ** (HIGH - LOW)
PAD, FEATHER = 16, 500                   # Pixels: overlap for the shading, and the fade into the statewide picture
W, H = (X1 - X0) * CHUNK, (Y1 - Y0) * CHUNK
left, top = -R + X0 * SPAN, R - Y0 * SPAN
METERS = SPAN / CHUNK                    # Web Mercator meters per pixel
RELIEF = 'https://basemap.nationalmap.gov/arcgis/rest/services/USGSShadedReliefOnly/MapServer'
ELEVATION = 'https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer'
LAND = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_land.geojson'

def download(url, target):
    for attempt in range(4):
        if target.exists(): return target
        try:
            with urllib.request.urlopen(url, timeout=180) as reply: body = reply.read()
            if body[:1] == b'{' and target.suffix != '.json': raise OSError(body[:200])
            target.write_bytes(body)
        except OSError:
            if attempt == 3: raise
            time.sleep(4 * (attempt + 1))
    return target

def chunk(cell):
    x, y = cell
    box = f'{left + (x - X0) * SPAN},{top - (y - Y0 + 1) * SPAN},{left + (x - X0 + 1) * SPAN},{top - (y - Y0) * SPAN}'
    common = {'bbox': box, 'bboxSR': 3857, 'imageSR': 3857, 'size': f'{CHUNK},{CHUNK}', 'f': 'image'}
    download(RELIEF + '/export?' + urllib.parse.urlencode({**common, 'format': 'png32', 'transparent': 'false'}), cache / f'relief-{x}-{y}.png')
    download(ELEVATION + '/exportImage?' + urllib.parse.urlencode({**common, 'format': 'tiff', 'pixelType': 'F32', 'interpolation': 'RSP_BilinearInterpolation', 'renderingRule': '{"rasterFunction": "None"}'}), cache / f'dem-{x}-{y}.tif')

cells = [(x, y) for y in range(Y0, Y1) for x in range(X0, X1)]
with ThreadPoolExecutor(4) as pool: list(pool.map(chunk, cells))

def elevation(path):
    """The service leaves empty blocks out of its uncompressed TIFFs, which Pillow can't read. They become NaN."""
    body, tags = path.read_bytes(), Image.open(path).tag_v2
    assert (tags[256], tags[257], tags[259], tags[258], tags[339]) == (CHUNK, CHUNK, 1, (32,), (3,)) and body[:2] == b'II', path
    size, whole = tags[322], np.full((CHUNK, CHUNK), np.nan, np.float32)
    assert size == tags[323] and CHUNK % size == 0
    for i, (at, length) in enumerate(zip(tags[324], tags[325])):
        if not length: continue
        y, x = divmod(i, CHUNK // size)
        whole[y * size:(y + 1) * size, x * size:(x + 1) * size] = np.frombuffer(body, '<f4', size * size, at).reshape(size, size)
    return whole

source, dem = np.empty((H, W), np.uint8), np.empty((H, W), np.float32)
for x, y in cells:
    part = np.s_[(y - Y0) * CHUNK:(y - Y0 + 1) * CHUNK, (x - X0) * CHUNK:(x - X0 + 1) * CHUNK]
    source[part] = np.asarray(Image.open(cache / f'relief-{x}-{y}.png').convert('L'))
    dem[part] = elevation(cache / f'dem-{x}-{y}.tif')

def pixel(lon, lat):
    lat = max(-85, min(85, lat))
    return (lon * R / 180 - left) / METERS, (top - R / math.pi * math.log(math.tan(math.pi / 4 + math.radians(lat) / 2))) / METERS
mask = Image.new('L', (W, H)); draw = ImageDraw.Draw(mask)
for feature in json.loads(download(LAND, cache / 'land.json').read_text())['features']:
    shape = feature['geometry']
    for polygon in shape['coordinates'] if shape['type'] == 'MultiPolygon' else [shape['coordinates']]:
        xs, ys = [p[0] for p in polygon[0]], [p[1] for p in polygon[0]]
        if max(xs) < -128 or min(xs) > -111 or max(ys) < 30 or min(ys) > 44: continue
        draw.polygon([pixel(*p[:2]) for p in polygon[0]], fill=255)
        for hole in polygon[1:]: draw.polygon([pixel(*p[:2]) for p in hole], fill=0)
land = np.asarray(mask) > 0

stops = np.array([0, 100, 350, 700, 1200, 1800, 2500, 3500, 4500], float)
colors = np.array([[51, 78, 72], [55, 83, 75], [66, 87, 77], [82, 97, 82], [101, 110, 94], [121, 120, 100], [143, 132, 112], [170, 156, 133], [190, 180, 159]], float)
OCEAN = (10, 28, 43)
picture = np.empty((H, W, 3), np.uint8)
for row in range(0, H, CHUNK):
    a, b = max(0, row - PAD), min(H, row + CHUNK + PAD)
    height, shore = dem[a:b].astype(float), land[a:b]
    valid = np.isfinite(height) & (height >= -100) & (height <= 4800) & shore
    safe = np.where(valid, np.clip(height, 0, 4500), 0)
    smooth = gaussian_filter(safe, .85) / (gaussian_filter(valid.astype(float), .85) + 1e-6)
    latitude = 2 * np.arctan(np.exp((top - (np.arange(a, b) + .5) * METERS) / 6378137)) - np.pi / 2
    ground = np.maximum(1, METERS * np.cos(latitude))[:, None]
    dy, dx = np.gradient(smooth); dx, dy = dx / ground * 1.4, dy / ground * 1.4
    shade = (.5 * dx + .5 * dy + .7071) / np.sqrt(1 + dx * dx + dy * dy)
    hill = np.clip((source[a:b].astype(float) - 209) / 46, 0, 1) ** .9
    factor = np.where(valid, np.clip(.56 + .68 * hill + .79 * (shade - .7071), .40, 1.49), .6 + .65 * hill)
    tint = np.stack([np.interp(safe, stops, colors[:, i]) for i in range(3)], axis=-1)
    tint = np.where(valid[:, :, None], tint, np.array([65, 79, 77.])[None, None])
    rgb = np.where(shore[:, :, None], np.clip(tint * factor[:, :, None], 0, 255), np.array(OCEAN, float)[None, None])
    picture[row:row + CHUNK] = rgb[row - a:row - a + CHUNK].astype(np.uint8)

# Fade the edges into the statewide picture, so the detail doesn't stop at a line.
wide = json.loads((data / 'relief.json').read_text())[0]
(south, west), (north, east) = wide['bounds']
image = Image.open(data / wide['file']).convert('RGB')
(wx0, wy0), (wx1, wy1) = pixel(west, north), pixel(east, south)
kx, ky = image.width / (wx1 - wx0), image.height / (wy1 - wy0)
under = image.transform((W, H), Image.Transform.AFFINE, (kx, 0, -wx0 * kx, 0, ky, -wy0 * ky), Image.Resampling.BICUBIC)
near = np.minimum(np.minimum(np.arange(W), np.arange(W)[::-1])[None, :], np.minimum(np.arange(H), np.arange(H)[::-1])[:, None])
fade = Image.fromarray((np.clip(near / FEATHER, 0, 1) * 255).astype(np.uint8))
level = Image.composite(Image.fromarray(picture), under, fade)

folder = out / 'terrain'
if folder.exists(): shutil.rmtree(folder)
names, shore = [], mask
for zoom in range(HIGH, LOW - 1, -1):
    k = 2 ** (zoom - LOW)
    for y in range(Y0 * k, Y1 * k):
        for x in range(X0 * k, X1 * k):
            box = ((x - X0 * k) * TILE, (y - Y0 * k) * TILE, (x - X0 * k + 1) * TILE, (y - Y0 * k + 1) * TILE)
            if not shore.crop(box).getbbox(): continue
            target = folder / str(zoom) / str(x) / f'{y}.webp'; target.parent.mkdir(parents=True, exist_ok=True)
            level.crop(box).save(target, quality=72, method=6); names.append(f'{zoom}/{x}/{y}')
    level, shore = (i.resize((i.width // 2, i.height // 2), Image.Resampling.LANCZOS if i.mode == 'RGB' else Image.Resampling.BOX) for i in (level, shore))
(out / 'terrain.json').write_text(json.dumps({
    'path': 'terrain/{z}/{x}/{y}.webp', 'minZoom': LOW, 'maxZoom': HIGH, 'source': RELIEF, 'elevationSource': ELEVATION,
    'attribution': wide['attribution'], 'tiles': sorted(names)}, separators=(',', ':')) + '\n')
size = sum(f.stat().st_size for f in folder.rglob('*.webp'))
print(len(names), 'tiles', round(size / 1e6, 1), 'MB', round(float(np.nanmax(np.where(land, dem, 0)))), 'm highest')
