#!/usr/bin/env python3
"""Weather condition icons: one lit cloud family, sun, moon and precipitation, rendered to transparent WebP.

Clouds are heaps of spheres turned into a height field, then lit from the upper left (diffuse light, cast
shadow, crease shading) and colored on one ramp, so every icon shares texture, light and proportions.
Every icon is drawn on a square canvas and centered by what is visible, rain included.

  python3 scripts/make_weather_icons.py OUTDIR [name ...]
"""
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, shift

OUT = 288                    # final size: 6x a 48 px icon
N = 1152                     # working size
Y, X = (np.mgrid[0:N, 0:N].astype(np.float32) + .5) / N
SLANT = np.tan(np.radians(17))   # every drop falls toward the lower left at 17 degrees
hexc = lambda h: np.array([int(h[i:i + 2], 16) for i in (1, 3, 5)], np.float32) / 255


def ramp(t, stops):
    xs = [s[0] for s in stops]
    cs = np.array([hexc(s[1]) for s in stops])
    return np.stack([np.interp(t, xs, cs[:, k]) for k in range(3)], -1).astype(np.float32)


def over(dst, rgb, a):
    """Composite straight-alpha color over an RGBA float image."""
    da = dst[..., 3]
    out = a + da * (1 - a)
    k = np.where(out > 1e-6, a / np.maximum(out, 1e-6), 0)[..., None]
    dst[..., :3] = rgb * k + dst[..., :3] * (1 - k)
    dst[..., 3] = out


# ---- clouds -----------------------------------------------------------------------------------------------
# lobes: x, y, radius in units of cloud width (0..1); y runs down, 0 is the flat underside.
SHAPES = {
    'fair': [(.50, -.245, .185), (.29, -.150, .135), (.71, -.160, .140), (.155, -.095, .100), (.85, -.090, .095), (.42, -.120, .140), (.60, -.110, .140)],
    'broad': [(.42, -.270, .190), (.64, -.235, .170), (.24, -.160, .140), (.82, -.150, .125), (.10, -.080, .080), (.92, -.075, .075), (.50, -.130, .150), (.36, -.110, .130), (.68, -.110, .130)],
    'storm': [(.46, -.300, .200), (.66, -.270, .175), (.26, -.210, .165), (.82, -.180, .140), (.11, -.100, .100), (.90, -.095, .095), (.50, -.150, .160), (.34, -.125, .140), (.69, -.130, .145)],
    'puff': [(.50, -.260, .210), (.27, -.150, .150), (.74, -.155, .150), (.13, -.080, .085), (.88, -.080, .085), (.50, -.120, .150)],
}
DAY = [(0, '#3B536E'), (.22, '#5F7A97'), (.46, '#91A9C2'), (.70, '#C5D5E5'), (.90, '#F0F5FC'), (1, '#FBFDFF')]
NIGHT = [(0, '#364E6C'), (.22, '#567192'), (.46, '#839DBC'), (.70, '#B4C7DD'), (.90, '#E0E9F5'), (1, '#EEF4FC')]


def cloud(img, shape, x, base, w, seed, dark=0., night=False, fade=1.):
    """Draw a cloud whose left edge is x, underside is base, width is w (canvas units). Returns its coverage."""
    rng = np.random.default_rng(seed)
    balls = []
    for i, (lx, ly, r) in enumerate(SHAPES[shape]):
        c = np.array([x + lx * w, base + ly * w, (-.06 * (i == 0) + .13 * (i >= len(SHAPES[shape]) - 2)) * w])
        r *= w
        balls.append((c, r))
        kids = []
        for _ in range(420):                              # smaller billows on the lit side of each lobe
            v = rng.normal(size=3); v[2] = abs(v[2]) * .8; v /= np.linalg.norm(v)
            if v[1] > .55:
                continue
            k = r * rng.uniform(.40, .62)
            p = c + v * (r * .66)
            if p[1] + k * .5 > base or any(np.linalg.norm(p - q) < .86 * max(k, kk) + .10 * r for q, kk in kids):
                continue
            kids.append((p, k)); balls.append((p, k))
            if len(kids) >= 9:
                break
        for p, k in list(kids):                           # and a third, finer set
            for _ in range(3):
                v = rng.normal(size=3); v[2] = abs(v[2]) * .7; v[1] = -abs(v[1]); v /= np.linalg.norm(v)
                q = p + v * k * .70
                kk = k * rng.uniform(.36, .52)
                if v[1] < .4 and q[1] + kk * .6 < base:
                    balls.append((q, kk))
    z = np.full((N, N), -1., np.float32)
    for c, r in balls:
        x0, x1, y0, y1 = [int(np.clip(v * N, 0, N)) for v in (c[0] - r, c[0] + r + .002, c[1] - r, c[1] + r + .002)]
        if x1 <= x0 or y1 <= y0:
            continue
        d = r * r - (X[y0:y1, x0:x1] - c[0]) ** 2 - (Y[y0:y1, x0:x1] - c[1]) ** 2
        z[y0:y1, x0:x1] = np.maximum(z[y0:y1, x0:x1], np.where(d > 0, c[2] + np.sqrt(np.maximum(d, 0)), -1))
    # the underside: softly scalloped, rolled under and lost in shade rather than cut off
    u = (X - x) / w
    under = base + .012 * w * np.sin(u * 13 + seed) + .008 * w * np.sin(u * 27 + 2 * seed)
    under = under - .055 * w * np.clip((np.abs(u - .5) * 2 - .62) / .38, 0, 1) ** 2
    roll = np.clip((under - Y) / (.17 * w), 0, 1)
    round_ = np.sqrt(np.clip(1 - (1 - roll) ** 2, 0, 1))
    mask = (z > 0) & (Y < under)
    z = np.where(mask, z * (.12 + .88 * round_), 0)
    a = gaussian_filter(mask.astype(np.float32), 3.4)
    a = np.clip((a - .10) / .80, 0, 1)
    # billow texture, then soften the creases between spheres
    tex = sum(gaussian_filter(rng.normal(size=(N, N)).astype(np.float32), s) * s * g for s, g in ((22, .9), (11, .6), (6, .35)))
    zs = gaussian_filter(z, .0098 * N * w) + tex * .0016 * w * mask
    body = gaussian_filter(z, .034 * N * w)                # the cloud's overall form
    L = np.array([-.50, -.68, .54]); L = L / np.linalg.norm(L)

    def lit(f):
        gy, gx = np.gradient(f, 1 / N)
        return np.clip((-gx * L[0] - gy * L[1] + L[2]) / np.sqrt(gx ** 2 + gy ** 2 + 1) * .60 + .40, 0, 1)
    light = .58 * lit(zs) + .42 * lit(body)
    # cast shadow: march toward the light across the height field
    occ = np.zeros_like(z)
    for k in range(1, 15):
        s = k * .013 * w
        dx, dy = int(round(-L[0] * s * N)), int(round(-L[1] * s * N))
        far = np.zeros_like(z); far[dy:, dx:] = zs[:N - dy, :N - dx]
        occ = np.maximum(occ, far - zs - L[2] * s)
    shadow = gaussian_filter(np.clip(occ / (.045 * w), 0, 1), 5)
    crease = np.clip((gaussian_filter(zs, .020 * N * w) - zs) / (.030 * w), -.6, 1)
    h = np.clip((base - Y) / (.44 * w), 0, 1)             # brighter tops, deeper underside
    t = light * .86 + .10 - .22 * shadow - .20 * crease + .20 * (h - .42) - .17 * (1 - round_)
    t = t - dark * (.40 * (1 - h) ** 1.3 + .10)
    t = np.clip(.5 * (t + np.sqrt(t * t + .035)), 0, 1)     # shade eases into the darkest tone, no flat band
    rgb = ramp(t, NIGHT if night else DAY)
    over(img, rgb, a * fade)
    return a


# ---- sun, moon, lightning -----------------------------------------------------------------------------------
def sun(img, cx, cy, r, reach=1.86):
    d = np.hypot(X - cx, Y - cy) / r
    th = np.arctan2(Y - cy, X - cx)
    glow = np.exp(-np.maximum(d - .95, 0) * 3.4) * .50 * np.clip((reach + .1 - d) / .5, 0, 1)
    over(img, ramp(np.clip((d - 1) / .8, 0, 1), [(0, '#FFB62E'), (1, '#F28A12')]), glow)
    n = 24
    k = np.round(th / (2 * np.pi / n))
    off = np.abs(th - k * 2 * np.pi / n) * d              # distance from the ray's axis, in sun radii
    k = k.astype(int) % n
    length = np.choose(k % 4, [reach, 1.42, 1.64, 1.42]).astype(np.float32)
    v = np.clip((d - .9) / (length - .9), 0, 1)
    wid = .082 * (1 - v) ** .85
    ray = np.clip((wid - off) / .022 + .35, 0, 1) * (1 - v ** 1.8) * (d > .9)
    over(img, ramp(v, [(0, '#FFD04A'), (1, '#F79A1C')]), gaussian_filter(ray.astype(np.float32), 1.8) * .92)
    disc = np.clip((1 - d) * r * N / 2 + .5, 0, 1)
    lit = np.hypot(X - cx + .32 * r, Y - cy + .36 * r) / r
    over(img, ramp(np.clip(lit / 1.45, 0, 1), [(0, '#FFF3A6'), (.22, '#FFE05A'), (.55, '#FFC928'), (.82, '#FDAE1C'), (1, '#F4921A')]), disc)
    return disc


def moon(img, cx, cy, r):
    d = np.hypot(X - cx, Y - cy) / r
    e = np.hypot(X - cx - .46 * r, Y - cy + .24 * r) / r
    a = np.clip((1 - d) * r * N / 2 + .5, 0, 1) * np.clip((e - .86) * r * N / 3 + .5, 0, 1)
    over(img, np.broadcast_to(hexc('#A9C6EA'), (N, N, 3)), gaussian_filter(a, .030 * N) * .42)
    rng = np.random.default_rng(4)
    maria = gaussian_filter(rng.normal(size=(N, N)).astype(np.float32), 20) * 20
    t = np.clip(1.0 - .62 * np.clip((X - cx + .9 * r) / (1.4 * r), 0, 1) - .15 * np.clip((Y - cy) / r, 0, 1) + maria * .10, 0, 1)
    over(img, ramp(t, [(0, '#7F9CC2'), (.45, '#B3C8E2'), (.8, '#DCE8F6'), (1, '#F7FAFF')]), a)
    return a


def polygon(pts, soft=1.6):
    from PIL import ImageDraw
    im = Image.new('L', (N, N), 0)
    ImageDraw.Draw(im).polygon([(px * N, py * N) for px, py in pts], fill=255)
    return gaussian_filter(np.asarray(im).astype(np.float32) / 255, soft)


def bolt(img, x, y, h):
    p = [(.42, 0), (.04, .56), (.36, .56), (.16, 1), (.80, .38), (.46, .38), (.72, 0)]
    a = polygon([(x + px * h * .74, y + py * h) for px, py in p], 2.4)
    over(img, np.broadcast_to(hexc('#F7A21B'), (N, N, 3)), gaussian_filter(a, .016 * N) * .42)
    over(img, ramp(np.clip((Y - y) / h, 0, 1), [(0, '#FFF1A0'), (.45, '#FFD23C'), (1, '#F79E1B')]), a)


# ---- precipitation -------------------------------------------------------------------------------------------
def drop(img, x, y, length, wid, tone=0.):
    """A falling drop: a fine tail widening to a rounded head at the lower left. (x, y) is the head's center."""
    c, s = 1 / np.hypot(1, SLANT), SLANT / np.hypot(1, SLANT)
    dx, dy = X - x, Y - y
    along = (dx * s - dy * c) / length                     # 0 at the head, 1 at the tail
    across = dx * c + dy * s
    r = wid / 2
    body = r * np.sqrt(np.clip(1 - np.clip(along, 0, 1), 0, 1)) * (1 - .35 * np.clip(along, 0, 1))
    dist = np.where(along < 0, np.hypot(across, along * length) - r, np.abs(across) - body)
    a = np.clip(-dist * N / 2.4 + .5, 0, 1) * (along < 1)
    a = a * np.interp(along, [0, .45, 1], [1, .95, .30])
    t = np.clip(.62 - .55 * np.clip(along, 0, 1) - across / wid * .55 - tone, 0, 1)
    over(img, ramp(t, [(0, '#347BA9'), (.35, '#4195C5'), (.65, '#63B9E2'), (1, '#A4DDF5')]), a.astype(np.float32))


def rain(img, drops, x0, x1, y0, wid):
    """drops: (position 0..1 across, start below y0, length). The start is the tail, tucked under the cloud."""
    for i, (u, dy, ln) in enumerate(drops):
        tail = x0 + u * (x1 - x0)
        drop(img, tail - SLANT * ln, y0 + dy + ln, ln, wid * (1 if i % 3 else .88), .10 * (i % 2))


RAIN = {
    'drizzle': ([(.18, .035, .085), (.42, .095, .085), (.62, .030, .085), (.86, .090, .085)], .031),
    'light': ([(.10, .030, .125), (.27, .105, .125), (.45, .030, .135), (.62, .110, .125), (.80, .030, .125), (.96, .095, .115)], .036),
    'steady': ([(.05, .010, .150), (.17, .120, .135), (.29, .015, .165), (.41, .130, .140), (.53, .010, .160), (.65, .125, .145), (.77, .010, .160), (.88, .115, .135), (.99, .010, .140)], .038),
    'heavy': ([(.03, .000, .185), (.11, .150, .150), (.19, .000, .165), (.27, .125, .195), (.355, .000, .180), (.44, .145, .180), (.52, .000, .170), (.60, .130, .195), (.685, .000, .180), (.77, .145, .170), (.85, .000, .170), (.925, .120, .165), (1.0, .000, .165)], .039),
    'showers': ([(.16, .020, .130), (.33, .110, .125), (.60, .020, .135), (.77, .115, .130)], .038),
    'heavyShowers': ([(.02, .000, .175), (.115, .125, .185), (.21, .010, .150), (.305, .120, .200), (.58, .000, .165), (.67, .120, .200), (.77, .000, .185), (.865, .130, .165), (.97, .005, .150)], .040),
    'storm': ([(.05, .005, .150), (.17, .115, .145), (.29, .010, .150), (.74, .010, .150), (.86, .115, .145), (.98, .005, .150)], .038),
}


def flake(img, x, y, r):
    d = np.hypot(X - x, Y - y); th = np.arctan2(Y - y, X - x)
    a = np.zeros((N, N), np.float32)
    for k in range(3):
        q = k * np.pi / 3 + np.pi / 6
        al, ac = (X - x) * np.cos(q) + (Y - y) * np.sin(q), -(X - x) * np.sin(q) + (Y - y) * np.cos(q)
        a = np.maximum(a, np.clip((r * .13 - np.abs(ac)) * N / 2 + .5, 0, 1) * np.clip((r - np.abs(al)) * N / 2 + .5, 0, 1))
        for sg in (-1, 1):                                  # short side arms
            bx = np.abs(al) - r * .55
            ar = np.abs(sg * ac - bx)
            a = np.maximum(a, np.clip((r * .11 - ar * .72) * N / 2 + .5, 0, 1) * ((bx >= -.02 * r) & (bx < r * .30)))
    over(img, ramp(np.clip(.5 - (Y - y) / r * .5, 0, 1), [(0, '#B9D9F2'), (1, '#F4FAFF')]), a)


def bands(img, rows, night):
    for y, x0, x1, h, al in rows:
        d = np.hypot(np.maximum(np.maximum(x0 - X, X - x1), 0), Y - y)
        a = np.clip((h / 2 - d) * N / 9 + .5, 0, 1) * al
        ends = np.clip((X - x0 + h) / .34, 0, 1) * np.clip((x1 + h - X) / .34, 0, 1)
        ends = ends * ends * (3 - 2 * ends)
        over(img, ramp(np.clip((Y - y) / h + .5, 0, 1), [(0, '#DCE7F2'), (1, '#9DB4CC')] if not night else [(0, '#C6D5E8'), (1, '#8BA3C0')]), (a * ends).astype(np.float32))


# ---- the icons -------------------------------------------------------------------------------------------------
SUN_R = .165                 # one sun size wherever a cloud covers part of it


def behind(img, night, layer, a, cx, want, base, r=SUN_R):
    """Put the sun behind a finished cloud layer, at the height where `want` of its disc shows."""
    for cy in np.arange(0, 1, .004):                      # from above, down to the first height that hides enough
        d = np.hypot(X - cx, Y - cy) < r
        if d.any() and (Y[0, 0] <= cy - r) and ((1 - a) * d).sum() / d.sum() <= want:
            break
    sky(img, night, cx, cy, r)
    if want < .7:                                         # no light under the cloud, where rain falls
        img[..., 3] *= np.clip((base - .02 - Y) / .10, 0, 1)
    over(img, layer[..., :3], layer[..., 3])
    return f'{want:.0%} of the disc visible'


def sky(img, night, cx, cy, r=SUN_R):
    return moon(img, cx, cy, r * 1.08) if night else sun(img, cx, cy, r)


def build(name, night):
    img = np.zeros((N, N, 4), np.float32)
    seen = None
    c = lambda *a, **k: cloud(img, *a, night=night, **k)
    if name == 'sun':
        moon(img, .5, .5, .36) if night else sun(img, .5, .5, .262)
    elif name in ('mostlySun', 'partly', 'clearing', 'cloudy'):
        shape, x, w, cx, want, dark, seed = {'mostlySun': ('puff', .45, .43, .49, .80, 0, 3), 'partly': ('fair', .22, .62, .40, .52, 0, 9),
            'clearing': ('fair', .22, .62, .40, .52, 0, 9), 'cloudy': ('broad', .14, .74, .37, .24, .12, 8)}[name]
        layer = np.zeros_like(img)
        a = cloud(layer, shape, x, .80, w, seed, dark=dark, night=night)
        seen = behind(img, night, layer, a, cx, want, .80)
    elif name == 'overcast':
        c('broad', .14, .645, .84, 8, dark=.95); c('broad', .02, .80, .88, 30, dark=.30)
    elif name == 'fog':
        c('fair', .09, .60, .82, 9, dark=.10)
        bands(img, [(.665, .10, .84, .052, .95), (.765, .20, .92, .052, .85), (.865, .12, .74, .052, .70)], night)
    else:
        kind, shape, x, w, dark, sunny = {
            'drizzle': ('drizzle', 'fair', .11, .78, .02, 0), 'slightRain': ('light', 'fair', .08, .84, .16, 0),
            'chance': ('light', 'fair', .08, .84, .16, 0), 'rain': ('steady', 'broad', .04, .92, .46, 0),
            'heavyRain': ('heavy', 'storm', .01, .98, 1.10, 0), 'showers': ('showers', 'fair', .10, .84, .10, 1),
            'showersSun': ('showers', 'fair', .10, .84, .10, 1), 'showersCloud': ('showers', 'fair', .08, .84, .20, 0),
            'heavyShowers': ('heavyShowers', 'broad', .03, .94, .74, 0), 'heavyShowersSun': ('heavyShowers', 'broad', .05, .92, .44, 1),
            'storm': ('storm', 'storm', .01, .98, 1.15, 0), 'snow': (None, 'broad', .04, .92, .14, 0)}[name]
        base, f = (.60 if kind else .58), 1.
        if sunny:                                         # room for the sun's rays; the finished icon is scaled back up
            f = .74; x, w, base = .17, w * f, .62
        layer = np.zeros_like(img)
        a = cloud(layer, shape, x, base, w, {'fair': 9, 'broad': 8, 'storm': 17}[shape], dark=dark, night=night)
        if sunny:
            seen = behind(img, night, layer, a, .38, .45 if kind == 'showers' else .30, base)
        if kind:
            pts, wid = RAIN[kind]
            # inset: a slanted fall reaches further left than right
            dense = .055 if len(pts) > 7 else 0          # the lower row falls between the upper drops
            rain(img, [(u - dense * (dy > .08), dy * 1.10 * f, ln * 1.36 * f) for u, dy, ln in pts], x + w * .24, x + w * .95, base - .070 * f, wid * 1.08 * f)
        over(img, layer[..., :3], layer[..., 3])
        if name == 'storm':
            bolt(img, .375, .50, .43)
        if name == 'snow':
            for fx, fy, fr in ((.22, .70, .062), (.40, .82, .062), (.55, .69, .062), (.72, .82, .062), (.84, .69, .055)):
                flake(img, fx, fy, fr)
    # center what is visible on the canvas, and make every icon fill it to the same margin
    im = Image.fromarray((np.clip(np.dstack([img[..., :3] * img[..., 3:], img[..., 3]]), 0, 1) * 255 + .5).astype(np.uint8), 'RGBa')
    box = Image.fromarray((img[..., 3] > .10).astype(np.uint8) * 255).getbbox()
    bw, bh = box[2] - box[0], box[3] - box[1]
    fill = .80 if name == 'sun' and night else .965
    k = min(fill * OUT / bw, fill * OUT / bh)
    size = int(round(N * k))
    im = im.resize((size, size), Image.LANCZOS).convert('RGBA')
    out = Image.new('RGBA', (OUT, OUT))
    out.paste(im, (int(round(OUT / 2 - (box[0] + bw / 2) * k)), int(round(OUT / 2 - (box[1] + bh / 2) * k))))
    vis = seen or ''
    return out, f'{name}{" night" if night else ""}: {bw / N * k * N / OUT * 100:.0f}x{bh / N * k * N / OUT * 100:.0f} {vis}'


NAMES = ['sun', 'mostlySun', 'partly', 'cloudy', 'overcast', 'clearing', 'fog', 'drizzle', 'slightRain', 'chance', 'rain', 'heavyRain',
         'showersSun', 'showers', 'showersCloud', 'heavyShowersSun', 'heavyShowers', 'storm', 'snow']


def one(job):
    name, night, out = job
    im, note = build(name, night)
    p = Path(out) / ('night' if night else '') / (name + '.webp')
    p.parent.mkdir(parents=True, exist_ok=True)
    im.save(p, 'WEBP', quality=88, alpha_quality=95, method=6)
    return f'{note} {p.stat().st_size // 1024} KB'


if __name__ == '__main__':
    pick = sys.argv[2:] or NAMES
    with ProcessPoolExecutor(3) as ex:
        for line in ex.map(one, [(n, g, sys.argv[1]) for g in (False, True) for n in pick]):
            print(line)
