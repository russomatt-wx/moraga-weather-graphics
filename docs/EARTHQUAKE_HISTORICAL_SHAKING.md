# Large historical quakes

Code: `js/shake-history.js`. Order: official ShakeMap, published USGS contours, rupture model, or a reason why there is no map.
Every entry is listed by hand from a source. Nothing is inferred from an epicenter being near a fault.

| Quake | Shown | Source |
|---|---|---|
| 1838 San Andreas | Model, three ruptures | SF to near Santa Clara, M6.8 (Bakun 1999; USGS OFR 03-214); to Hazel Dell, M7.1 (Streig et al. 2014); to San Juan Bautista, M7.4 (Toppozada et al. 2002) |
| 1868 Hayward | Model, four cases | San Leandro to Warm Springs, 32 km seen (PP 1527), or to Berkeley, 52 km (USGS fault report 55b); M6.5 to 7.0 (Hough & Martin 2015; USGS; CGS) |
| 1892 Laguna Salada | Model, M7.1 to 7.3 | Mapped trace, about 40 km. Rockwell et al. 2015 argue for 58 km; no published endpoints were available to us |
| 1857 Fort Tejon | Model, M7.9, two ruptures | Parkfield to Wrightwood, about 340 km (PP 1527; USGS), or on to San Bernardino (Sieh 1978) |
| 1872 Owens Valley | Published contours V to IX | PP 1527, fig. 14; lines across Nevada are inferred by USGS |
| Dec 8 and Dec 21, 1812 | No map | Which faults broke is debated or unknown |

**Model.** MMI = 6.6072 + 0.5313 (M - 7) - 1.3411 ln(r/20) + 0.1078 r/100 - 0.5006 ln(Vs30/450), r = sqrt(d^2 + 8^2), d in km to the rupture.
Fitted to 18 quakes of M6.4 to 7.9 with mapped ruptures and at least 60 reports. Left-out miss against single reports 0.68 (0.67 at M6.9+).
Reports then adjust each case as in `EARTHQUAKE_SHAKING_ESTIMATE.md`; cases start equal and are weighted by how well they fit the reports.
The range shown covers the disagreement between cases as well.

**1838** has four reports: San Francisco, San Jose, Santa Clara (NOAA, VIII each) and Monterey VI (USGS OFR 03-214). They favor the longer ruptures only slightly (0.21, 0.34, 0.44).
NOAA's intensity X for "San Francisco region" is left out: it has no town.
**1857** used to show USGS's printed map (PP 1527, fig. 13), which has only two bands, II-VI and VII-IX. It now uses the rupture and 14 NOAA reports.
Five of those reports read higher than USGS's own later map allows (San Diego VIII, San Francisco VII, Santa Barbara VIII, San Bernardino VII, Visalia VII): they are lowered to the
printed zone, 6, or 6.5 within 20 km of its line. Fort Tejon's XI is taken as IX, the maximum in PP 1527. San Diego, Santa Barbara and Fort Yuma are moved from county centers to the town.
Checked against Agnew and Sieh (1978), not used in building it: metropolitan southern California VI to VII (ours 6.1 to 7), southern San Joaquin Valley VI to VIII (6.6 to 8.2),
along the fault IX or more (8.9 to 9.1). On a 10 km grid, 99% of the area outside the printed VII-IX zone is below VII on ours, and 73% of the area inside it is VII or more.
Left-out miss against single reports 0.74. The reports are few, so the size of the quake itself is not tested by them (Hough et al. 2020).

**Edges.** Estimated maps fade out toward the weakest shaking along the frame. A tap outside the color still gives a value.

**1892** report sites Carrizo and Paradise Valley are placed by us from the account in PP 1527.
Fault lines: UCERF3 and Villegas traces from the GEM Global Active Faults database (CC BY-SA 4.0); Hayward from the California Geological Survey.
**Tracing.** Contours were read by hand off the printed maps with their latitude/longitude grid; cities land within about 5 km.
