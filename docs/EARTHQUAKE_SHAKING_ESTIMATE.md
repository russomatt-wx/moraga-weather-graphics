# Estimated shaking

Shown only when USGS has no ShakeMap for a quake, and always labeled "Estimated by Diablo Labs, not a USGS ShakeMap".
Code: `js/shake-estimate.js`. It is drawn to look the same as an official map; the label carries the difference. Range: M4.0 to below M7.0, out to 250 km.

**Equation.** The shape follows Allen, Wald & Worden (2012), *J. Seismology* 16, 409-433. With m = M - 5, r = distance from the
quake's focus in km, and L = ln(sqrt(r^2 + (6 e^(0.4 m))^2)):

    MMI = 8.5106 + 2.0992 m - 0.0679 m^2 - 1.3716 L - 0.1886 m L + 0.3898 r/100     (kept between 1 and 10)

Depth is limited to 2-25 km; 8 km is assumed, and said so, when it is missing or zero.

**Fit.** 124 official ShakeMaps in the History area (M4.0-7.9), compared as distance-ring averages. Tested on quakes left out of the fit
(10 groups): average miss 0.30 intensity levels, 97% of ring averages within one level. The published equation unadjusted: 0.60 and 87%.
These are ring averages. A single spot can differ more, since soft ground and the direction of the fault are not in it.
The comparison is with other modeled maps, mostly from modern quakes, not with recorded damage, and older quakes also have uncertain magnitudes and places.

**Not estimated here.** M7 and up: see `docs/EARTHQUAKE_HISTORICAL_SHAKING.md`. Below M4: not tested.

**Tap to read.** Estimates are calculated at the spot. Official maps are read back from the colors of USGS's own overlay image; on four maps checked
against the USGS grid, 95% of points were within about 0.1. Coastlines drawn on older maps are skipped.

**Older official maps** use `ii_overlay.png` and have no legend file. `parseShakeMap` accepts both formats.
