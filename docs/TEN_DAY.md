# Ten-day adaptive learning (shadow only)

Nothing here changes the published forecast. Code: `scripts/ten_day_archive.py` (memory), `ten_day_learning.py` (learning),
`ten_day_report.py` (nightly save, replay, scores), `production_blend.js` (the site's own blend, read out of index.html),
`ten_day_test.py`. Page: "Accuracy by day" on performance.html. Rainfall is not started; it waits for temperature to be validated.

## How it works
- **Memory.** One file a day in `verification/ten_day/issues/`, never rewritten: cutoff, each source's run and publication time,
  ten rows of highs and lows per source, 20 predictors per row and location, the original forecast, and (live days) the shadow forecast.
  Sources: NOAA GEFS mean, GFS, ECMWF open data, NWS gridded forecasts, and the site's own feeds. All free. Missing stays missing.
- **Learning.** Each source's signed error, by location, high/low and lead time, from past days with similar weather. Regional error
  first, then a shrunken local part; Moraga learns from KCAMORAG71 separately. A correction is used only as strongly (0-100%) as it
  would have helped over the last 15 finished forecasts at that lead time.
- **Blend.** Sources weighted by recent corrected skill at that lead time (each row pooled with its neighbors, so finer than the
  1-2 / 3-5 / 6-10 bands), mixed with the original: at most 50% for highs, 75% for lows, less when the weather is unfamiliar.
  With no evidence the original is kept. NWS has no weight beyond its own forecast.
- **No look-ahead.** Only target days at least 3 days old at the issue day. Tested by scrambling the future.

## Backtest
Settings were chosen on Nov 2025-Feb 2026 and Oct-Nov 2026, then December 2026 was scored once. 29 issue days, 58 locations.
Average miss, F (90% range of the gain from 4-day blocks):

| Day | Highs: original | adaptive | gain | NWS* | Lows: original | adaptive | gain | NWS* |
|---|---|---|---|---|---|---|---|---|
| 1 | 1.74 | 1.80 | -0.06 (-0.14 to 0.02) | - | 1.45 | 1.45 | 0.01 (-0.05 to 0.07) | - |
| 2 | 1.85 | 1.91 | -0.06 (-0.16 to 0.04) | 1.93 | 1.56 | 1.55 | 0.01 (-0.03 to 0.05) | 1.86 |
| 3 | 1.89 | 1.91 | -0.02 (-0.13 to 0.09) | 1.97 | 1.61 | 1.57 | 0.03 (-0.01 to 0.08) | 1.76 |
| 4 | 2.05 | 2.09 | -0.03 (-0.11 to 0.05) | 2.13 | 1.85 | 1.80 | 0.05 (-0.02 to 0.11) | 2.03 |
| 5 | 2.13 | 2.11 | 0.02 (-0.08 to 0.13) | 2.21 | 1.93 | 1.95 | -0.02 (-0.07 to 0.02) | 2.16 |
| 6 | 2.26 | 2.27 | -0.01 (-0.08 to 0.08) | 2.40 | 1.98 | 2.00 | -0.02 (-0.10 to 0.05) | 2.23 |
| 7 | 2.47 | 2.41 | 0.06 (-0.05 to 0.16) | 2.34 | 2.22 | 2.25 | -0.03 (-0.11 to 0.05) | 2.63 |
| 8 | 2.48 | 2.43 | 0.05 (-0.03 to 0.14) | - | 2.25 | 2.26 | -0.01 (-0.14 to 0.13) | - |
| 9 | 2.48 | 2.44 | 0.04 (-0.01 to 0.10) | - | 2.57 | 2.51 | 0.06 (-0.10 to 0.21) | - |
| 10 | 2.50 | 2.43 | 0.07 (0.01 to 0.32) | - | 2.92 | 2.66 | 0.27 (0.05 to 0.69) | - |

\* Shown only where NWS covers at least 90% of the same forecasts.

- **Across the region: no demonstrated gain on days 1-9.** Day-10 lows look better, on 18 overlapping days.
- **Moraga (KCAMORAG71) lows are better on days 2-10**, most on days 3-4 (3.2 to 2.5, 3.5 to 2.6). One station, one month.
- Some places get worse (Campolindo lows, days 5-8, by 0.3-0.4).
- Scored against public thermometers the regional answer is the same.

## Data gaps
- The 216 saved issues cover Nov-Feb and late Sep-Dec only: **no spring or summer**, so few marine-layer days.
- Atmospheric rivers, fronts and offshore flow have a handful of independent days each. No separate verdicts yet.
- The site's saved feeds start in Nov 2026, so GEM, ICON, EPS and WeatherNext are archived but not learned yet. EPS spread is absent.
- NWS ends at day 7 (sometimes 8). No comparison is made beyond it.
- Rebuilt days use the site's blend code as it is now. On days the site was using its own blend it matches the archived next-day
  forecast within 0.23 (highs) and 0.34 (lows).

## Problems found on the way
1. **NWS lows were saved for the wrong night** whenever the nightly job ran between midnight and 6 AM (24 saved days). That made
   NWS look worse than it is. Fixed in `nws_forecast_archive.py`; the archive is untouched and scoring uses `nws_low_corrections.json`.
   It also changes the learned NWS share for lows (median 0.365 to 0.54), so **merging this changes published lows**.
2. **Overnight fallback.** From midnight until the first feed of the new day (usually 2:30-4:20 AM) index.html rejected the feed,
   because it started on yesterday's date, and showed a plain model forecast blended with NWS (Moraga excepted). Fixed separately on Dec 30: feed days are matched by date, and only the last row keeps the plain forecast until the morning feed.
   On the nine such issue days Dec 17-27, next-day error was the same either way (1.70).

## Prospective plan
1. Save one frozen shadow issue a night. Settings stay fixed; any change is a new version with its own count.
2. Review after 30 live issues with days 1-5 finished, and 45 for days 6-10.
3. Propose a change for a lead time only if: the gain is at least 0.1; the 90% block range is above zero; public thermometers
   agree; and no pattern with 7 or more days is clearly worse. Moraga is judged on its own.
4. Activate only with the owner's approval. Then start rainfall (probability calibration and ensemble quantiles).
