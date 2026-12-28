# Lab atmospheric intelligence

Numbers first, then words. The Lab's charts are turned into one small package of numbers; a writer (a scheduled Claude
session, not an API) writes from that package only; a checker rejects anything the numbers do not support. Nothing here
changes a forecast, a weight or a bias correction.

Analyses are written twice a day, kept on the `lab-intelligence` branch, and shown in the Lab.

| Piece | Where |
|---|---|
| Fields and features | `scripts/lab/fields.py` |
| Package builder | `scripts/lab/build.py`, last step of `.github/workflows/widget_feed.yml` |
| Package and run history | `lab-data` branch: `package.json`, `runs/<cycle>.json` (last 20 runs) |
| Checker | `scripts/lab/check.py package.json analyses.json` |
| Hypothesis scoring | `scripts/lab/hypotheses.py package.json hypotheses.json` |
| Publisher | `scripts/lab/publish.py package.json draft.json <dir>`; `--brief` prints what the writer needs |
| Edition script | `scripts/lab/edition.sh` |
| Display | `js/lab-intel.js`, end of `css/site.css` |
| Tests | `python scripts/lab/test.py` |

## Package
- `charts`: one entry per Lab chart, with the **run and valid time of the image on the site**, `data`, `run_to_run`, `write`
  and `fingerprint`. `write: false` means do not write about it: the map's valid time has passed, or its data is old.
- `drivers`: every 6 hours, the processes over Northern California (850 mb temperature advection, vertical motion, divergence aloft,
  vorticity advection, terrain-facing wind, stability, freezing level), with those strong enough to name listed in `active`.
- `model_series`: GFS and ECMWF side by side every 6 hours, `times_apart`, and the GFS run that started with the ECMWF run.
- `surface_lows_near_coast`, `gfs_analyses` (hour zero of recent runs), `rain_chances_moraga`, `bay_area_timeline`,
  `moisture_episodes_norcal` (and `_ecmwf`), `run_to_run_by_day`, `gefs_bay_area`, `verification`, `limits`, `quality`.
- `package_id` changes when any chart, its data or the code changes.

## Method
- GFS from NOAA's public AWS archive; ECMWF open data (CC BY 4.0, credit ECMWF) from its Google Cloud mirror, 00Z and 12Z. The maps' own
  times are read at 0.25 degrees, the maps' grid. Runs and models are compared at 1 degree, like with like (1 degree clips peaks by about 10%).
- **Consistency is not agreement.** `run_to_run` is one model repeating itself. Agreement means GFS and ECMWF within `agree_within`.
  ECMWF is often the older run, so a gap may only be newer data; `GFS_run_that_started_with_ecmwf` shows which.
- IVT: trapezoidal integral over 1000, 925, 850, 700, 500 and 300 mb, as on the map. An estimate, not the full column.
- Trend: at least four runs within 24 hours, every change the same way, and a total that matters (3 dam, 2 C, 100 IVT, 0.15 in, 3 mb, 15 kt).
- Atmospheric river wording: IVT of 250 or more reaching the Northern California coast (36-42N, east of 126W) in a plume at least
  1250 miles long and twice as long as wide, for 12 hours or more.
- The 10-day upper-air chart's GFS line comes from Open-Meteo. When it strays more than 3 C from NOAA's file, the package says so and drops it.

## Writing
The reader should learn what the atmosphere is doing, why, how it is changing, and what would change our minds. The voice is an experienced
research meteorologist explaining the atmosphere: no chart description, no consumer forecast, no drama.

- **Charts (60-100 words, at most 7 figures).** A headline that states the finding. Then the physical reason, using a few figures as evidence.
  Then, where the drivers support it, what that means near the ground: terrain, marine influence, valleys, mixing. Never a list of places.
- **Synoptic Intelligence.** An article for technically informed weather enthusiasts, at most 10 figures in all:
  - `headline`: a prominent, engaging finding, never a chart name.
  - `synopsis` (40-60 words): the dominant pattern and the most consequential development or uncertainty. It adds to the headline, never restates it.
  - `sections` (2-5, 150-250 words in all): each has a `period` that names its day or days ("Tuesday into early Wednesday") and flowing `text`,
    with a blank line between paragraphs. This is the deeper reasoning: mechanisms, how the models compare, and why they differ. Follow the evolution
    and end on the forecast question that matters most. Do not repeat the synopsis.
  - Write the uncertainty into the weather story. Never mention the hypothesis, its status or its tests here.
- **Working Hypothesis (60-140 words in all; kept and scored in the archive, not shown on the site).** The most consequential open question, stated so it can be wrong: `title`, `statement`,
  `mechanism`, `strengthen`, `weaken`, and one to three `tests`. Keep the open one while it is still the best question.
- Round to what the forecast can support: whole dam, knots, mb and degrees; IVT to the nearest 10, in kg/m/s, with the unit.
- Name a process only while `drivers` lists it as active. Say "may" for anything the grid cannot resolve, such as fog or a rain shadow.
- Do not describe cloud or sunshine from upper-air data. Give a probability where the package has one.
- Compare the draft with `drivers`, `model_series` and `surface_lows_near_coast` once more before publishing. The checker cannot see everything.

## Writing an edition
A scheduled Claude session does this at 11:17 AM and 7:17 PM Pacific, just after the late-morning and evening maps.
Its schedule must have this repository attached, or it can write an edition but not push it.

1. `bash scripts/lab/edition.sh start` fetches the data and prints the folder it made. If it says there is nothing new, stop.
2. Read `brief.json` there. `write` lists the charts that need text; leave the ones in `unchanged` alone. `limits` are rules. Read
   `hypotheses`: they are already scored on the new data.
3. Write `draft.json` there: `schema_version` 1, `package_id` and `generated_at` (now, UTC, ending in Z), `synoptic_intelligence`,
   `working_hypothesis`, and `charts` with each chart's `model`, `model_run`, `valid_time` and `fingerprint` copied from the brief. Follow
   `scripts/lab/fixtures/sample.json` for the shape and the voice, never for the facts. To keep an open hypothesis, copy its seven fields exactly.
   When its window has closed, or it is no longer the most consequential question, write a new one with a new id (`YYYY-MM-DD-few-words`).
4. Read the draft against the brief once more, sentence by sentence. Is every cause supported? Is every value from the right place and hour?
5. `bash scripts/lab/edition.sh publish` checks it and pushes to `lab-intelligence`. Fix what it reports and run it again, up to four times. A chart that
   still fails is left out. Never change the checker, the package or the archive to get a draft through.

On the site every chart analysis and the synoptic article fold to their headlines, so headlines must stand on their own. The article opens to
its synopsis and sections. Above it sits the National Weather Service's own Bay Area discussion (`js/nws-discussion.js`), loaded live and unedited, without its aviation, marine and beaches sections.

The writer changes nothing else: no forecast, no workflow, no other branch. `js/lab-intel.js` shows the file on the site. A map's text shows
as current only while that exact run and hour is on the page; when a newer map arrives it folds away under its own time.

## Hypotheses
Each test names a quantity in `model_series`, a window, a statistic, and thresholds that support or oppose it. The code, not the writer, sets the status:

| Status | While the window is open | After it closes (GFS analyses, final) |
|---|---|---|
| supported | GFS and ECMWF both meet every test | the analyses met every test |
| weakened | the models have moved against it since the last look, and have not come back | - |
| contradicted | both models oppose it | the analyses opposed a test |
| unresolved | anything else, including one model alone | in between, or too few analyses |

A new hypothesis is refused if both models already support or oppose it. `hypotheses.json` keeps every one with its full history; statements and tests
cannot be edited later. The analyses are GFS hour-zero fields, the closest thing to an observation of these quantities, not a direct measurement.

## Files and cost
`lab-intelligence.json`: `{schema_version, package_id, generated_at, synoptic_intelligence: {headline, synopsis, sections: [{period, text}], analysis, source_ids}, working_hypothesis,
earlier_hypotheses, charts: {id: {headline, analysis, model, model_run, valid_time, fingerprint, generated_at, source_ids}}}`

The publisher makes `analysis` from the synopsis and sections, for older readers. Do not write it.

Only charts whose fingerprint changed are rewritten; the rest carry over with their own time. A chart that fails the checks is left out. If the synoptic
part or the hypothesis fails, nothing is published and the last good edition stays, with its own time. No paid API is called.
`scripts/lab/fixtures/sample.json` is a full example that passes.

## Limits
No climatology for heights, IVT or precipitable water. Drivers are GFS only, averaged over Northern California on a 1 degree grid: they do not resolve hills, fog or the marine layer's depth. Satellite, fronts and CPC charts are
images without numbers and get no text. The Pacific surface chart does not record its run.
