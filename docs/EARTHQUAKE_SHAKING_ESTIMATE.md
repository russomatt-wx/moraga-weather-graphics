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

**Large quakes with a known rupture.** Four M7+ quakes without an official map are measured from the fault that broke, not from a point:
1838 San Andreas (San Francisco Peninsula to San Juan Bautista; the north end is uncertain), 1857 Fort Tejon (Parkfield to Wrightwood),
1872 Owens Valley, and 1892 Laguna Salada (the mapped trace, about 40 km; one study argues for 58 km). With d the distance from the line and r = sqrt(d^2 + 8^2):

    MMI = 6.618 + 0.6585 (M - 7) - 1.4546 ln(r/20) + 0.2785 r/100

Fitted to the 21 official maps from M6.4 up that include a mapped rupture; ring averages for each quake left out in turn missed by 0.22 levels at M7+
and 0.30 below. Traces: UCERF3 and Villegas, simplified, from the GEM Global Active Faults database (Styron & Pagani 2020, CC BY-SA 4.0); that license
covers the coordinate table in `RUPTURES`.

**Not estimated.** Other M7+ quakes: too long to treat as a point. That leaves the two of December 1812 (Wrightwood and Santa Barbara Channel), where the fault
that broke is disputed or unknown. Below M4: not tested.

**Tap to read.** Estimates are calculated at the spot. Official maps are read back from the colors of USGS's own overlay image; on four maps checked
against the USGS grid, 95% of points were within about 0.1. Coastlines drawn on older maps are skipped.

**Older official maps** use `ii_overlay.png` and have no legend file. `parseShakeMap` accepts both formats.
