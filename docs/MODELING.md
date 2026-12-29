# Modeling principles

Notes that guide how Diablo Labs combines forecast models. Read before changing any blend.

## 1. Do not average what does not average (Jensen's inequality)

Averaging is only safe for quantities that behave linearly. For non-linear quantities, the average of
several forecasts is often a value no model predicted, and can be physically impossible.
(Background: Ryan Maue on NBM's December 2026 Seattle snow miss: blending non-linear terms "can lead to
poor and unphysical outcomes"; NBM was led astray while HRRR and RRFS had the event.)

| Quantity | Safe to average? | Do instead |
|---|---|---|
| Temperature, dew point, pressure | Yes | Weighted mean, then bias-correct locally |
| Wind | Only as u/v components, or speed per member | Never average direction in degrees; mean speed is the mean of member speeds, not the speed of the mean wind |
| Chance of rain | Yes, as a probability | Count members over a threshold (0.01", 0.10", 0.25") |
| Rain amount | No (timing and location shifts smear it into light, widespread rain) | Median and percentiles of members; for a "how much" number use the median, show the wetter end (90th percentile) separately |
| Hourly rain timing | No | Keep each model's own timing; show agreement, or take the timing from the best-scoring single model |
| Precipitation type (rain / snow / mix), snow level | Never | Take it from one physically consistent model run (high-resolution models such as HRRR/RRFS first), or vote across members; never from blended temperature |
| Cloud cover / sky icon | Partly | Blend with care; icons should come from a state some model actually produced |
| Thunder, fog | No | Weighted majority vote (already done in the 24-hour blend) |

## 2. Prefer local blends, weighted by local verification

National blends (NBM) are tuned for the whole country and can fail in complex terrain. Ours should be:

- **Local**: weights learned from our own stations and NOAA's 2.5 km analysis (RTMA/URMA), per location,
  variable, season and forecast lead time. The report card and `eps_bias.py` already collect this.
- **Lead-time aware**: high-resolution models (HRRR, RRFS) lead for the first 18-48 hours; ensembles
  (ECMWF EPS, GEFS, WeatherNext) take over after that.
- **Event aware**: when the high-resolution models show a high-impact event (heavy rain, snow, wind),
  do not let a smooth blend wash it out; surface it, with the disagreement.

NBM may be scored as one candidate, never adopted as the base forecast without beating our own blend locally.

**Being scored for next-day highs and lows** (scripts/short_range_archive.py, shown on the report card): HRRR, NBM and RRFS, each alone and
mixed evenly with the forecast shown. Adopt one only with a clear gain on days it was not chosen on, including fog days, and only with the
owner's approval. First look, Nov 23 - Dec 24, 2026 (highs): even NWS + HRRR missed by 1.45 before and 1.44 after Dec 10, against 1.66 for the
forecast shown after Dec 10. On the Dec 10 fog day HRRR missed by 2.8 where NWS and ours missed by over 7. HRRR did not help lows.

## 3. Where the site stands (December 2026 audit)

Already consistent with the above:
- Map (`scripts/eps_map.py`): rain amounts are member medians with 90th percentiles; chances of rain are
  member counts; wind speed is the mean of member speeds; the radar look and rain/snow type come from the
  single ECMWF main run, not a blend.
- Observed radar: rain/snow/hail from MRMS's own precipitation flag.
- 24-hour blend: thunder and fog by weighted majority, not averaged.

To fix:
1. **Done (Dec 2026): 24-hour blend (`scripts/public_short_range.py`, rules in `scripts/blend_rules.py`).**
   Hourly rain keeps the blended total but takes its timing from one real model: HRRR, then RRFS, then the
   highest-weight wet model, and only a model carrying at least a quarter of the total can lead. Cloud cover is
   the weighted median. The old averaged series is kept as `precipitation_mean` for verification.
2. **Done (Dec 2026): 10-day rain amounts (`scripts/rainfall_10day.py`, `pooled_rain` in `scripts/blend_rules.py`).**
   `expected_inches` is now the weighted median of one pooled set: EPS and GEFS members (each family an equal
   share) plus ECMWF/GFS/ICON/GEM, keeping the lead-time split (deterministic 75% days 1-3, 40% days 4-7,
   20% after). Also published: `wet_end_inches` (90th percentile), `if_wet_inches` (median of the wet outcomes)
   and `mean_inches` (the old mean of means, for verification).
3. **Weights**: the 24-hour weights (HRRR .40, RRFS .25, ...) are fixed. Learn them from verification by
   lead time and location.
4. **Precipitation type**: no forecast snow logic yet beyond the map's radar look. When added (Mt. Diablo,
   Sierra), take it from a single model run or member vote, never from a blended temperature.

## Sky icons for the next few hours (Dec 28, 2026)

The hourly icons start from the observed sky (the current-conditions report) and ease back to the forecast cloud cover:
75% observed one hour ahead, 50% at two, 25% at three (`easedCloud` in index.html). Used in Next 24 Hours and in today's
hourly detail. Without a report from the last 90 minutes the forecast is used as it is. Icons only: temperatures, rain
chances and rain amounts do not change.

## Radar decides "raining now" when gauges and airports miss it (Dec 28, 2026)

A gauge tips only after 0.01 inch, and the airports can be dry while a shower sits over town. The live-observations worker
(`radarSky`) also reads the newest MRMS precipitation-rate scan (`now` in map-radar/rain.json, refreshed about every 10 minutes)
and says it is raining when at least 25% of the 9x9 cells around the place (about 2.5 miles each way) have rain. The rate
overhead sets light (<0.1 in/hr), moderate, or heavy (0.3+). Scans over 25 minutes old are ignored, and rain or thunder already
reported is kept. Rain totals are not affected.

Tested against 12 Northern California airports' own reports, 6 days, 1,741 pairs (699 raining; rainy times deliberately
over-sampled, so the false-alarm share will differ on drier days): caught 91%, right in 88% of its calls. The single cell
overhead: 82% and 92%.

## Rain chances while it is raining (Dec 28, 2026)

`withObservedRain` in index.html. The hour in progress shows 100% while rain is observed, and stays there for the rest of that clock hour. The next hour
takes how often rain has lasted that long, or 100% if it starts within 20 minutes; hours two and three ease back to the
forecast (half, then a quarter of the gap). Measured from 18 Northern California airports, Dec 21-28, 2026 (one stormy week, so
worth repeating later): light or any rain still falling in 86 / 80 / 72% of cases after 1 / 2 / 3 hours; more than light, 96 / 89 / 81%.
Chances are only raised, never lowered. Rain amounts and temperatures do not change.
