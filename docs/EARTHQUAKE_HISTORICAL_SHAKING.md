# Shaking for historical M7+ quakes

Code: `js/shake-history.js`. Used only when USGS has no ShakeMap. Quakes below M7 use `docs/EARTHQUAKE_SHAKING_ESTIMATE.md`.
Order: official ShakeMap, then published intensity contours, then the finite-rupture model, then a reason why there is no map.
A quake gets a map only if it is listed by hand with a source. Nothing is inferred from an epicenter being near a fault.

| Quake | Shown | Source |
|---|---|---|
| 1838 San Andreas | Model, M7.1 (6.8-7.4), San Francisco to San Juan Bautista | Toppozada et al. 2002 (rupture); Felzer & Cao, OFR 2007-1437H (magnitudes, "very poorly constrained", under 5 intensity points) |
| 1857 Fort Tejon | Published map, bands II-VI and VII-IX | Stover & Coffman 1993, PP 1527, fig. 13 |
| 1872 Owens Valley | Published map, contours V to IX | PP 1527, fig. 14 |
| 1892 Laguna Salada | Model, M7.2 (7.1-7.3), mapped fault trace (about 40 km) | Rockwell et al. 2015 (magnitude, 58 km rupture); Hough & Elliot 2004 |
| Dec 8, 1812 Wrightwood | No map: extent and San Jacinto involvement debated | Lozos 2016; PP 1527 |
| Dec 21, 1812 Santa Barbara Channel | No map: fault not identified | PP 1527 |

**Tracing.** Contours were read by hand off the printed maps and placed with their latitude/longitude grid. Cities on the maps land within about 5 km
of their true positions. On the 1857 map the offshore edge is open; ours closes it along the coast. Between two contours the color blends; the reading is always the printed zone.

**Model.** With d the distance to the rupture line in km and r = sqrt(d^2 + 8^2):

    MMI = 6.618 + 0.6585 (M - 7) - 1.4546 ln(r/20) + 0.2785 r/100

Fitted to the 21 official ShakeMaps from M6.4 up that include a mapped rupture. With each quake left out in turn, ring averages missed by 0.22 at M7+,
and on average 94% of single spots were within 0.8.

**Range.** Down: 0.8, combined (root sum of squares) with the low magnitude and the shorter published rupture. Up: 1.5, combined with the high magnitude.
The upper side is wider because the model reads low against the two published historical maps. Along the line entering VII the model's median was 5.5 in 1857
and 4.6 in 1872, where 6.5 would match: about 1 and 2 levels low. Old maps follow the worst damage, often on soft ground and in weak adobe, so some of that gap
is expected, but it has not been separated out. 1.5 is the middle of the two; two quakes are not enough to calibrate it.

**1838 against reports.** The model gives VII at Mission Dolores and San Jose, VIII at Woodside, VII at Santa Cruz, VI at San Leandro and Monterey. Reports: cracked
walls in San Francisco and Monterey, a house shaken down in San Jose, adobes badly cracked at Woodside, an adobe destroyed at San Leandro. USGS's
maximum is VII. San Leandro looks low, inside the range. This is a rough check, not a score.
