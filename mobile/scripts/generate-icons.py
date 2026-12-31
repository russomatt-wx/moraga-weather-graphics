#!/usr/bin/env python3
"""Render Diablo Labs app icons and splash screens from the existing SVG mark."""
from pathlib import Path
import shutil
import cairosvg
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
REPO = ROOT.parent
WWW = ROOT / "www" / "assets"
RES = ROOT / "resources"
ICON_SVG = REPO / "app-icon.svg"
MARK_SVG = REPO / "diablo-header-transparent.svg"

NAVY = (3, 26, 48, 255)


def png_from_svg(svg: Path, dest: Path, size: int) -> None:
    dest.parent.mkdir(parents=True, exist_ok=True)
    cairosvg.svg2png(url=str(svg), write_to=str(dest), output_width=size, output_height=size)


def splash(dest: Path, w: int, h: int, mark: Image.Image) -> None:
    canvas = Image.new("RGBA", (w, h), NAVY)
    target = int(min(w, h) * 0.38)
    ratio = target / max(mark.size)
    sized = mark.resize((max(1, int(mark.size[0] * ratio)), max(1, int(mark.size[1] * ratio))), Image.Resampling.LANCZOS)
    x = (w - sized.size[0]) // 2
    y = (h - sized.size[1]) // 2
    canvas.paste(sized, (x, y), sized)
    dest.parent.mkdir(parents=True, exist_ok=True)
    canvas.convert("RGB").save(dest, "PNG")


def main() -> None:
    RES.mkdir(parents=True, exist_ok=True)
    WWW.mkdir(parents=True, exist_ok=True)
    icon_1024 = RES / "icon.png"
    png_from_svg(ICON_SVG, icon_1024, 1024)
    shutil.copy(icon_1024, WWW / "icon.png")
    png_from_svg(ICON_SVG, WWW / "icon-192.png", 192)
    png_from_svg(ICON_SVG, RES / "icon-512.png", 512)

    mark_png = RES / "mark.png"
    # Header mark is wide; render at a large width then keep transparency.
    cairosvg.svg2png(url=str(MARK_SVG), write_to=str(mark_png), output_width=900)
    mark = Image.open(mark_png).convert("RGBA")
    shutil.copy(MARK_SVG, WWW / "mark.svg")
    shutil.copy(ICON_SVG, WWW / "icon.svg")

    splash(RES / "splash.png", 2732, 2732, mark)
    splash(RES / "splash-dark.png", 2732, 2732, mark)
    splash(WWW / "splash.png", 1284, 2778, mark)
    print("wrote icons and splash screens")


if __name__ == "__main__":
    main()
