# Adaptive temperatures: test results and proposal (December 30, 2026)

Status: **shadow only**. Nothing here changes the published forecast. Page: `performance.html`. Code: `scripts/adaptive_temps.py`.

## Results
Next-day forecasts, December 10 to 28, 2026: 19 days, 58 locations, 1,083 location-days. Same days, locations and observations for every column.

| Average miss (within 3°F) | Original | Adaptive | NWS |
|---|---|---|---|
| Highs | 1.86 (83%) | 1.71 (86%) | 1.96 (80%) |
| Lows | 1.70 (85%) | 1.49 (89%) | 3.04 (59%) |
| Both | 1.78 (84%) | 1.60 (87%) | 2.50 (70%) |
| Moraga highs, own station | 3.58 (47%) | 2.58 (68%) | 3.63 (47%) |
| Moraga lows, own station | 2.79 (58%) | 1.74 (79%) | 5.00 (32%) |

- Gain, with a 90% range from resampling whole days: highs 0.15 (0.06 to 0.25), closer on 15 of 19 days; lows 0.21 (0.14 to 0.28), 16 of 19.
- Highs were weaker later: closer on all of the first 10 days, 5 of the last 9.
- **Against public thermometers instead of NOAA's URMA analysis the gain is about half:** highs 2.07 to 1.98, lows 2.22 to 2.13. URMA starts from a short HRRR-type forecast, so it favors HRRR.
- The 1.5°F goal is met for lows (1.49), not for highs or overall.

## What was tried
- **Plain 50/50 HRRR, highs: no gain at issue time** (1.850 to 1.854 on 1,025 location-days). The 13% seen earlier (1.85 to 1.62) used an HRRR run about 14 hours newer than our forecast.
- Flat bias correction made HRRR highs worse (2.17 to 2.33). Matching similar weather helped (1.96), and helped lows more (2.29 to 1.93).
- Weights learned by location or by pattern did not reliably beat one fixed mix (highs 1.69 to 1.71 against 1.67, lows 1.45 to 1.47 against 1.48). Not used.
- Lead time: only next-day forecasts are archived, so weights by lead time cannot be tested yet.
- Moraga lows: the drainage correction cut HRRR's miss from 5.3 to about 2.5, still worse than our own blend before NWS (1.74), so that is the candidate. Production's learned NWS weight for Moraga has already fallen to about 0.1, so most of this gain is arriving by itself.

## Method
1. Cutoff = the moment the published forecast was saved. Inputs: HRRR 06 UTC of the day before, and the ECMWF, GFS, ICON and GEM feeds as they stood then. Anything newer is refused.
2. Past days are weighted by similarity in cloud, sun, wind, onshore flow, inversion, air mass, rain, dryness and season. Only days ending 3 or more days earlier are used.
3. Correction = regional part + the location's own part, each shrunk by n / (n + strength).
4. Mix: 50% published forecast, 25% corrected HRRR, 25% average of the corrected global models. Moraga highs: 50% our models before NWS, 50% HRRR corrected by a small regression on sun, low cloud and air-mass change.
5. Settings were chosen on days before December 10. The mix and the Moraga rules were compared on the test days too, so those scores may be slightly flattering. Live days are the clean test.

## Files (`verification/adaptive/`)
`ledger/YYYY-MM.jsonl` live forecasts, append-only and hash-chained; `outcomes.jsonl` result and whether each correction helped; `retrospective.json` the frozen 19-day replay; `asof_feeds.json` its model inputs with commit ids; `predictors.json`, `observed.json` learning data.

## Proposal
1. Run the shadow step inside the existing nightly forecast-vs-NWS job (no new schedule, free data) and publish the page.
2. Decide on the published blend after at least 30 live days. Suggested bar: gain of 0.1° or more with a 90% range above zero, also positive against public thermometers, and no pattern with 7 or more days clearly worse.

## Tests
`python scripts/adaptive_temps_test.py` (cutoff, 3-day lag, shrinkage, patterns, ledger) and `node scripts/performance_test.js` (matched samples, agreement with the public scorecard).
