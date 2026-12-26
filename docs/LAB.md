# Lab atmospheric intelligence

Numbers first, then words. The Lab's charts are turned into one small package of numbers; a writer (a scheduled Claude
session, not an API) writes from that package only; a checker rejects anything the numbers do not support. Nothing here
changes a forecast, a weight or a bias correction.

**Status: phase 1.** The package, run history and checker exist. Nothing is written on a schedule or shown on the site yet.

| Piece | Where |
|---|---|
| Fields and features | `scripts/lab/fields.py` |
| Package builder | `scripts/lab/build.py`, last step of `.github/workflows/widget_feed.yml` |
| Package and run history | `lab-data` branch: `package.json`, `runs/<cycle>.json` (last 20 runs) |
| Checker | `scripts/lab/check.py package.json analyses.json` |
| Tests | `python scripts/lab/test.py` |

## Package
- `charts`: one entry per Lab chart, with the **run and valid time of the image on the site**, `data`, `run_to_run`, `write`
  and `fingerprint`. `write: false` means do not write about it: the map's valid time has passed, or its data is old.
- `bay_area_timeline` (six-hourly, 5 days), `moisture_episodes_norcal`, `run_to_run_by_day`, `gefs_bay_area` (ensemble mean and
  standard deviation), `verification`, `limits`, `quality`.
- `package_id` changes when any chart, its data or the code changes.

## Method
- GFS from NOAA's public AWS archive. The maps' own times are read at 0.25 degrees, the maps' grid. Runs are compared with each other at
  1 degree, always like with like (1 degree clips peaks by about 10%).
- IVT: trapezoidal integral over 1000, 925, 850, 700, 500 and 300 mb, as on the map. An estimate, not the full column.
- Trend: at least four runs within 24 hours, every change the same way, and a total that matters (3 dam, 2 C, 100 IVT, 0.15 in, 3 mb, 15 kt).
- Atmospheric river wording: IVT of 250 or more reaching the Northern California coast (36-42N, east of 126W) in a plume at least
  1250 miles long and twice as long as wide, for 12 hours or more.
- The 10-day upper-air chart's GFS line comes from Open-Meteo. When it strays more than 3 C from NOAA's file, the package says so and drops it.

## Analyses
`{schema_version: 1, package_id, generated_at, synoptic_intelligence: {headline, analysis, source_ids}, charts: {id: {analysis, model, model_run, valid_time, fingerprint, source_ids}}}`

Chart text 60-100 words, synoptic 150-250. `scripts/lab/fixtures/sample.json` is a full example that passes.

## Limits
No climatology for heights, IVT or precipitable water. GFS only for IVT, jet and precipitable water. Satellite, fronts and CPC charts are
images without numbers and get no text. The Pacific surface chart does not record its run.
