#!/usr/bin/env python3
"""Section header icons (icons/header/*.svg): one family, one palette, light from the upper left.

Each icon is its own file and is shown with <img>, so gradient ids never clash between icons on a page.
viewBox 48x48, drawn for 24 px: main strokes 3 units (1.5 px), small details no finer than 2.4 units.
They name sections and say nothing about the weather; the full-color icons in weather-icons/ do that.
Use DWL.headerIcon(name) in scripts, or <img class="dwl-hic" src="icons/header/NAME.svg" alt=""> in markup."""
from pathlib import Path

OUT = Path(__file__).resolve().parents[1] / "icons/header"
DEFS = ('<defs>'
        '<linearGradient id="f" gradientUnits="userSpaceOnUse" x1="12" y1="4" x2="32" y2="45"><stop stop-color="#8DEBFA"/><stop offset=".38" stop-color="#39C5E8"/><stop offset=".72" stop-color="#168DBD"/><stop offset="1" stop-color="#075078"/></linearGradient>'
        '<linearGradient id="e" gradientUnits="userSpaceOnUse" x1="8" y1="4" x2="38" y2="45"><stop stop-color="#D0F8FF"/><stop offset=".5" stop-color="#6FDDF5"/><stop offset="1" stop-color="#2BA9D6"/></linearGradient>'
        '<linearGradient id="d" x1=".2" y1="0" x2=".7" y2="1"><stop stop-color="#8DEBFA"/><stop offset=".4" stop-color="#39C5E8"/><stop offset=".75" stop-color="#168DBD"/><stop offset="1" stop-color="#0B6A9A"/></linearGradient>'
        '</defs>')
F = 'fill="url(#f)"'
E = 'stroke="url(#e)" stroke-linecap="round" stroke-linejoin="round"'


def line(d, w=3, extra=""):
    return f'<path d="{d}" fill="none" {E} stroke-width="{w}"{extra}/>'


def solid(d, w=1.6, extra=""):
    return f'<path d="{d}" {F} {E} stroke-width="{w}"{extra}/>'


def body(d, w):
    """A rounded solid shaded over its own height (cloud, drop)."""
    return solid(d, w).replace('url(#f)', 'url(#d)', 1)


def cloud(x, y, k, w=1.6):
    return f'<g transform="translate({x} {y}) scale({k})">' + body("M9.2 26h22.3a7.7 7.7 0 0 0 1-15.3A11.6 11.6 0 0 0 10.4 8.2 9 9 0 0 0 9.2 26Z", w / k) + "</g>"


def drop(x, y, k):
    # tip at (x, y); k = 1 is 24 wide, 34 tall
    return f'<g transform="translate({x} {y}) scale({k})">' + body("M0 0C2.6 5.4 12 14.6 12 22a12 12 0 0 1-24 0C-12 14.6-2.6 5.4 0 0Z", 1.6 / k) + f'<path d="M-7 22.5a7 7 0 0 0 4.6 6.6" fill="none" stroke="#D0F8FF" stroke-opacity=".75" stroke-width="{2 / k:.2f}" stroke-linecap="round"/></g>'


ICONS = {
    # sun half behind a cloud; both in the family's blue
    "current": line("M29.5 2.6v4.2M40.4 7.1l-2.9 3M45 18h-4.2M41.6 28.6l-3-2.7M18.6 7.1l2.9 3", 2.8)
    + f'<circle cx="29.500" cy="18.500" r="8.400" {F} {E} stroke-width="1.600"/>' + cloud(1.4, 18.6, 1),
    "forecast": f'<path d="M5 18v-3a6.500 6.500 0 0 1 6.500-6.500h25A6.500 6.500 0 0 1 43 15v3Z" {F}/>'
    + f'<rect x="5" y="8.500" width="38" height="34.500" rx="7" fill="none" {E} stroke-width="3"/>' + line("M15 4.200v7.600M33 4.200v7.600", 3.6)
    + "".join(f'<rect x="{x}" y="{y}" width="6" height="5.600" rx="1.500" {F}/>' for y in (22.8, 31.6) for x in (11.6, 21, 30.4)),
    # written analysis: a speech bubble with an AI sparkle, two lines of text and a wave of air below
    "outlook": f'<path d="M5.500 30.500c5 .8 8-7.500 14-7.500 5.200 0 6.800 5 11.500 5 4 0 6-4 11.500-3.600V31a5.500 5.500 0 0 1-5.500 5.500H11A5.500 5.500 0 0 1 5.500 31Z" {F}/>'
    + line("M11.500 5.500h25a7.500 7.500 0 0 1 7.500 7.500v16.500a7.500 7.500 0 0 1-7.500 7.500H19.500L11 43.500V37a7.300 7.300 0 0 1-7-7.500V13a7.500 7.500 0 0 1 7.500-7.500Z")
    + '<path d="M15 9.600c.9 4 1.900 5 5.900 5.900-4 .9-5 1.900-5.900 5.900-.9-4-1.900-5-5.900-5.900 4-.9 5-1.900 5.900-5.900Z" fill="#D0F8FF"/>' + line("M25.500 13h12M25.500 18.800h8.500", 2.6),
    "hourly": f'<circle cx="24" cy="24" r="19" fill="url(#f)" fill-opacity=".22" {E} stroke-width="3"/>'
    + line("M24 9.800v2.400M24 35.800v2.400M9.800 24h2.400M35.800 24h2.400", 2.4) + line("M24 24v-7.500M24 24l7.400-5", 3) + '<circle cx="24" cy="24" r="2.900" fill="#8DEBFA"/>',
    "wear": solid("M17 5.500c1 3.400 3.600 5.300 7 5.300s6-1.900 7-5.300l5.600 1.900c1 .35 1.900 1 2.500 1.900l5.200 7.900-6.500 5.600-3.300-2.600V40a3 3 0 0 1-3 3h-15a3 3 0 0 1-3-3V20.200l-3.300 2.600-6.500-5.600 5.200-7.900c.6-.9 1.500-1.550 2.500-1.900Z", 2),
    "rain": drop(16.6, 4, 1.13) + drop(38.4, 21.5, .66),
    "blend": "".join(f'<path d="M24 {y}c.6 0 1.200.13 1.700.4l16.600 8c1.200.6 1.200 1.800 0 2.400l-16.600 8a4 4 0 0 1-3.400 0l-16.600-8c-1.200-.6-1.200-1.800 0-2.400l16.600-8c.5-.27 1.100-.4 1.700-.4Z" {F} fill-opacity="{o}" {E} stroke-width="1.800"/>' for y, o in ((24.4, .55), (14.6, .7), (4.8, 1))),
    "atmosphere": line("M17.500 4.500h13M20 5v12.500L6.900 37.300A4.300 4.300 0 0 0 10.500 44h27a4.300 4.300 0 0 0 3.600-6.700L28 17.500V5") + cloud(12.2, 23.2, .56, 1.2),
    "station": line("M11 5.500a14 14 0 0 0 0 17M37 5.500a14 14 0 0 1 0 17M16.600 9.600a7.600 7.600 0 0 0 0 8.800M31.400 9.600a7.600 7.600 0 0 1 0 8.800", 2.8)
    + line("M23 19 14.500 43.500M25 19l8.500 24.500M20 28.500l11 8M28 28.500l-11 8", 2.6) + f'<circle cx="24" cy="14" r="4" {F} {E} stroke-width="1.600"/>',
    "verify": f'<circle cx="24" cy="24" r="15.500" fill="url(#f)" fill-opacity=".2" {E} stroke-width="3"/>' + line("M24 3.500v8M24 36.500v8M3.500 24h8M36.500 24h8") + line("M17.200 24.600l4.800 4.700 9-9.600", 3.8),
    # three more in the same family, for sections the approved sheet does not cover
    "marine": line("M3.500 16.500c5-6.500 9.300-6.500 13.700-2.600s8.900 3.900 13.600 0 9.200-3.900 13.700.6", 3.6) + line("M3.500 26.500c5-6.500 9.300-6.500 13.700-2.600s8.900 3.900 13.600 0 9.200-3.900 13.700.6", 3.6, ' opacity=".82"') + line("M3.500 36.500c5-6.500 9.300-6.500 13.700-2.600s8.900 3.900 13.600 0 9.200-3.900 13.700.6", 3.6, ' opacity=".6"'),
    "satellite": '<g transform="rotate(-45 24 21)">' + f'<rect x="18.500" y="14" width="11" height="14" rx="2.500" {F} {E} stroke-width="1.600"/><rect x="2.500" y="16" width="12" height="10" rx="1.800" {F} fill-opacity=".55" {E} stroke-width="2.200"/><rect x="33.500" y="16" width="12" height="10" rx="1.800" {F} fill-opacity=".55" {E} stroke-width="2.200"/>' + line("M14.500 21h4M29.500 21h4", 2.6) + "</g>" + line("M28 41.500a14 14 0 0 0 13.500-13.500M28 34.600a7.200 7.200 0 0 0 6.600-6.600", 2.8),
    "radar": f'<path d="M24 24 24 6a18 18 0 0 1 15.600 9Z" {F}/>' + f'<circle cx="24" cy="24" r="19" fill="none" {E} stroke-width="3"/><circle cx="24" cy="24" r="9.500" fill="none" {E} stroke-width="2.400" opacity=".75"/>' + line("M24 24l14-8", 2.8) + '<circle cx="24" cy="24" r="2.900" fill="#D0F8FF"/>',
}

if __name__ == "__main__":
    import re
    OUT.mkdir(parents=True, exist_ok=True)
    for name, body in ICONS.items():
        svg = f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48">{DEFS}{body}</svg>'
        svg = re.sub(r"(\.\d*?[1-9])0+(?=[^\d])|\.0+(?=[^\d])", lambda m: m[1] or "", svg)
        (OUT / f"{name}.svg").write_text(svg + "\n")
