#!/usr/bin/env python3
"""Rain icons that differ at row size: drizzle, showers, steady rain, heavy rain, heavy showers, thunderstorm.

Built from the forecast set's own clean artwork (overcast / partly cloud, sun and moon in weather-icons/v5), so cloud
shape, light direction and proportions stay the same. Only the cloud's shading and the rain below it change:
lighter cloud and few fine drops for drizzle, a darker cloud and dense long drops for heavy rain, separate
shafts with gaps for showers. Writes 240x168 PNGs to weather-icons/v5 and weather-icons/v5/night."""
import random
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

V5 = Path(__file__).resolve().parents[1] / "weather-icons/v5"
W, H, S = 240, 168, 4                      # final size, supersampling
CLOUD_BASE = 104                           # y of the cloud's underside; the rain starts just above it
SLANT = -0.36                              # every drop falls the same way


def art(name):
    im = Image.open(V5 / name).convert("RGBA")
    return im.crop(im.getbbox())


def shade(im, k, sun_safe):
    """Darken (k<1) or lighten the cloud; warm sun/moon pixels keep their color."""
    a = np.asarray(im).astype(float)
    rgb = a[..., :3]
    warm = np.clip((rgb[..., 0] - rgb[..., 2] - 12) / 22, 0, 1) if sun_safe else np.zeros(rgb.shape[:2])
    out = rgb * k if k <= 1 else 255 - (255 - rgb) / k
    if k < 0.8:                            # rain clouds are blue-gray, not brown-gray
        out = out * np.array([0.93, 1.0, 1.12])
    if k < 1:                              # storm clouds lose light mostly from below
        y = np.linspace(0, 1, a.shape[0])[:, None, None]
        out = out * (1.08 - 0.16 * y)
    a[..., :3] = out * (1 - warm[..., None]) + rgb * warm[..., None]
    return Image.fromarray(np.clip(a, 0, 255).astype("uint8"))


def drop(layer, x, y, length, width, color, alpha):
    """One falling drop: thin tail, round head, a light edge on the sun side."""
    d = ImageDraw.Draw(layer)
    n = 26
    for i in range(n):
        t = i / (n - 1)
        px, py = (x + SLANT * length * t) * S, (y + length * t) * S
        r = width * S / 2 * (0.28 + 0.72 * t)
        d.ellipse([px - r, py - r, px + r, py + r], fill=(*color, int(alpha * (0.25 + 0.75 * t))))
    r = width * S * 0.17
    px, py = (x + SLANT * length * 0.86 - width * 0.16) * S, (y + length * 0.86) * S
    d.ellipse([px - r, py - r, px + r, py + r], fill=(236, 251, 255, alpha))


def rain(shafts, rows, length, width, gap, seed, far=False):
    """Drops in one or more shafts (x0, x1), in staggered rows."""
    rng = random.Random(seed)
    near, back = (Image.new("RGBA", (W * S, H * S)) for _ in range(2))
    top, bottom = CLOUD_BASE - 2, 163
    step = (bottom - top - length) / max(1, rows - 1) if rows > 1 else 0
    for x0, x1 in shafts:
        for r in range(rows):
            y = top + step * r
            x = x0 + (9 if r == 0 else 2) + (gap / 2 if r % 2 else 0)
            end = x1 + (9 if r == 0 else 2)
            while x <= end:
                drop(near, x + rng.uniform(-2, 2), min(bottom - length, y + rng.uniform(-1, 7) * (1 - r / max(1, rows - 1)) - rng.uniform(0, 5) * (r > 0)), length * rng.uniform(.9, 1), width, (92, 205, 250), 255)
                if far:
                    drop(back, x + gap / 2, min(bottom - length * .7, y + length * .35), length * .7, width * .7, (58, 140, 205), 210)
                x += gap
    out = Image.alpha_composite(back, near).resize((W, H), Image.LANCZOS)
    return out


def bolt(im):
    k = lambda pts: [(x * S, y * S) for x, y in pts]
    b = Image.new("RGBA", (W * S, H * S)); d = ImageDraw.Draw(b)
    shape = [(126, 92), (100, 131), (118, 131), (106, 165), (146, 119), (126, 119), (141, 92)]
    d.polygon(k(shape), fill=(255, 190, 40, 255))
    d.polygon(k([(128, 94), (106, 128), (121, 128), (113, 152), (134, 122), (120, 122), (134, 94)]), fill=(255, 236, 130, 255))
    b = b.resize((W, H), Image.LANCZOS)
    glow = b.filter(ImageFilter.GaussianBlur(4)); glow.putalpha(glow.getchannel("A").point(lambda v: v * 0.45))
    return Image.alpha_composite(Image.alpha_composite(im, glow), b)


def build(out, cloud, k, falling, lightning=False, sun=False):
    im = art(cloud)
    height = 104 if sun else 98
    im = im.resize((round(im.width * height / im.height), height), Image.LANCZOS)
    if im.width > 214:
        im = im.resize((214, round(im.height * 214 / im.width)), Image.LANCZOS)
    im = shade(im, k, sun)
    canvas = Image.alpha_composite(Image.new("RGBA", (W, H)), falling)
    if lightning:
        canvas = bolt(canvas)
    top = Image.new("RGBA", (W, H)); top.paste(im, ((W - im.width) // 2, CLOUD_BASE + 5 - im.height))
    canvas = Image.alpha_composite(canvas, top)
    canvas.save(V5 / out, optimize=True)


FINE = lambda s: rain([(52, 176)], 2, 15, 4.4, 31, s)
SHOWER = lambda s: rain([(50, 84), (138, 172)], 2, 23, 6.2, 19, s)
STEADY = lambda s: rain([(44, 184)], 2, 25, 6.4, 22, s)
HEAVY = lambda s: rain([(34, 196)], 2, 31, 7.6, 18, s, far=True)
POUR = lambda s: rain([(40, 88), (134, 184)], 2, 31, 7.6, 16, s, far=True)

if __name__ == "__main__":
    build("drizzle.png", "overcast.png", 1.18, FINE(1))
    build("rain.png", "overcast.png", 0.86, STEADY(3))
    build("heavyRain.png", "overcast.png", 0.60, HEAVY(4))
    build("showersCloud.png", "overcast.png", 0.95, SHOWER(2))
    build("heavyShowers.png", "overcast.png", 0.66, POUR(5))
    build("storm.png", "overcast.png", 0.58, rain([(38, 82), (150, 184)], 2, 27, 6.8, 18, 6), lightning=True)
    for folder in ("", "night/"):
        for name in ("showersSun", "showers", "slightRain", "chance"):
            build(f"{folder}{name}.png", f"{folder}partly.png", 1.0, SHOWER(2), sun=True)
        build(f"{folder}heavyShowersSun.png", f"{folder}partly.png", 0.74, POUR(5), sun=True)
    build("night/storm.png", "overcast.png", 0.52, rain([(38, 82), (150, 184)], 2, 27, 6.8, 18, 6), lightning=True)
