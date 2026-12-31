# Our shaking maps (quakes with no official USGS ShakeMap)

Code: `js/shake-estimate.js`, `js/shake-data.js`, `js/shake-history.js`. Research scripts, kept for reference (paths are from the session that ran them): `scripts/shaking/`.
An official USGS ShakeMap is shown when one exists, unless it was drawn more than 40 km from the quake's own USGS location or for a magnitude 0.8 or more away.
Checked Dec 31, 2026 on 1,374 quakes with maps: that passes over seven, all automatic atlas maps of old quakes. 1922 Parkfield (198 km, near Oxnard), two Mammoth Lakes quakes of
Sept 14, 1941 (128 and 114), an Excelsior Mountains aftershock (116), Aug 7, 1966 near the Gulf of California (96), 1954 Dixie Valley (53) and 1918 San Jacinto (45).
Town reports fit the quake location better than the map's in five of the six that have them; the 5.5 of 1941 slightly prefers the map's.
For 1922, NOAA's Antelope Valley (placed near Lancaster, VII) is left out: most likely the valley of that name near Cholame. It is built from instruments and reports of that quake, and ours is not meant to replace it.

## Method (M4 to below 7)
1. **Curve.** Intensity from magnitude, epicentral distance, depth and ground stiffness (Vs30). Fitted to 122 quakes, 53,166 reports and instrument readings.
   Softer ground raises it by about half a level between 800 and 200 m/s.
2. **Reports.** What people reported moves the curve: the whole quake up or down (sd 0.45), and each area (sd 0.4, fading over 30 km). A Gaussian process.
   One report counts with sd 0.7 (1.1 before 1932; 0.4 to 0.8 for Did You Feel It, by number of responses).
3. **Edge correction.** Towns that felt nothing did not write in, so reports from weakly shaken places read high. The expected excess is taken off;
   from intensity V up it is about zero.

## Data
- `earthquakes-data/shaking-reports.json`: 1,211 quakes, 30,639 reports. NOAA NCEI/WDS U.S. Earthquake Intensity Database 1638-1985 (public domain), matched on time
  and place, and USGS Did You Feel It for 157 later quakes. NOAA pins some towns to the middle of their county: 1,815 rows were moved to the town, 747 doubtful rows dropped.
- `earthquakes-data/shaking-ground.png`: Vs30 from the grids of 45 official ShakeMaps, 1/60 degree, 32 steps.

## Tests (quakes left out of the fit, neighbours kept together)
Average miss, in intensity levels, at spots where 10 or more people reported (45 modern quakes, only sparse reports given to the model):
previous version 0.50, new curve 0.46, with 5 reports 0.38, 15 reports 0.37, 30 reports 0.34.
Against instruments the gain is small: 0.61, 0.59, 0.55, 0.57, 0.56. Turning ground motion into intensity is itself uncertain.
Hidden reports of 680 quakes USGS never mapped: previous 1.19, now 0.65; within one level 45% then, 82% now. The 80% range held 84% of the time.
Much of that last gain is matching how old reports were written, so the first line is the fairer measure of better maps.
**Tried and dropped:** carrying local patterns from one quake to the next (no gain on held-out quakes); separate fading for the east side of the state.

## Limits
A quake below M7 is treated as a point, except 1868. Reports cluster in towns. Old epicenters can be tens of km off.
