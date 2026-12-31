# Large historical quakes

Code: `js/shake-history.js`. Order: official ShakeMap, published USGS contours, rupture model, or a reason why there is no map.
Every entry is listed by hand from a source. Nothing is inferred from an epicenter being near a fault.

| Quake | Shown | Source |
|---|---|---|
| 1838 San Andreas | Model, three ruptures | SF to near Santa Clara, M6.8 (Bakun 1999; USGS OFR 03-214); to Hazel Dell, M7.1 (Streig et al. 2014); to San Juan Bautista, M7.4 (Toppozada et al. 2002) |
| 1868 Hayward | Model, four cases | San Leandro to Warm Springs, 32 km seen (PP 1527), or to Berkeley, 52 km (USGS fault report 55b); M6.5 to 7.0 (Hough & Martin 2015; USGS; CGS) |
| 1892 Laguna Salada | Model, M7.1 to 7.3 | Mapped trace, about 40 km. Rockwell et al. 2015 argue for 58 km; no published endpoints were available to us |
| 1857 Fort Tejon | Published bands II-VI, VII-IX | Stover & Coffman 1993, PP 1527, fig. 13. The ocean side is open in the original; the edge along the coast is ours |
| 1872 Owens Valley | Published contours V to IX | PP 1527, fig. 14; lines across Nevada are inferred by USGS |
| Dec 8 and Dec 21, 1812 | No map | Which faults broke is debated or unknown |

**Model.** MMI = 6.6072 + 0.5313 (M - 7) - 1.3411 ln(r/20) + 0.1078 r/100 - 0.5006 ln(Vs30/450), r = sqrt(d^2 + 8^2), d in km to the rupture.
Fitted to 18 quakes of M6.4 to 7.9 with mapped ruptures and at least 60 reports. Left-out miss against single reports 0.68 (0.67 at M6.9+).
Reports then adjust each case as in `EARTHQUAKE_SHAKING_ESTIMATE.md`; cases start equal and are weighted by how well they fit the reports.
The range shown covers the disagreement between cases as well.

**1838** has four reports: San Francisco, San Jose, Santa Clara (NOAA, VIII each) and Monterey VI (USGS OFR 03-214). They favor the longer ruptures only slightly (0.21, 0.34, 0.44).
NOAA's intensity X for "San Francisco region" is left out: it has no town.
**1892** report sites Carrizo and Paradise Valley are placed by us from the account in PP 1527.
Fault lines: UCERF3 and Villegas traces from the GEM Global Active Faults database (CC BY-SA 4.0); Hayward from the California Geological Survey.
**Tracing.** Contours were read by hand off the printed maps with their latitude/longitude grid; cities land within about 5 km.
