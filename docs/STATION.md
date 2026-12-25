# Station page

`station.html` with `css/station.css`, `js/station.js` (page), `js/station-charts.js` (charts), `js/station-intel.js` (Atmospheric Intelligence).

## Sources
| What | Where | Refresh |
|---|---|---|
| Latest reading | worker `/observations` (existing) and `/station/day` (new) | page polls every 5 min; edge cached 2 min |
| Today, all instruments incl. solar and UV | worker `/station/day` | shares the Weather Underground URLs `/observations` already reads |
| Daily peaks of gust, solar, UV | worker `/station/month?m=YYYY-MM` | only when Records opens; one request a month, cached 1 h or 1 day |
| History | `station-data/*.json` from `scripts/station_history.py` | every site publish, reads the private archive, no weather API calls |
| Forecast discussion | `moraga_outlook.json` from `scripts/moraga_outlook.js` | checked every publish, rewritten only on a meaningful change |

## Things to know
- The archive's `precip_observation_in` is a rain **rate** (in/hr). Integrated over a day it matches the gauge total.
- `hourly_conditions.*.precipitation_mm` in the forecast files holds **inches**. The outlook script checks this against the daily totals.
- Archive temperatures and winds are whole numbers, and archive gusts run below the console's peaks. Solar and UV are not archived.
- Ambient's "yearly" rain is the water year (from October 1). The page shows water year and calendar year separately.
- `null` means no reading and is never shown as 0. Readings older than 45 minutes are marked in amber.

## Weather Outlook writer
With the `ANTHROPIC_API_KEY` repository secret set, Claude writes the text (`ANTHROPIC_MODEL` variable to change model). Without it, rules write it. Either way each edition is rejected if it contains an amount, wind speed or weekday that is not in the guidance.

## Theme and navigation
The page uses the shared header (`js/site-nav.js`, `css/site-nav.css`) and follows the site's Navy, Black and Light setting (`dwl-theme`). Below 900px the site tabs are a bar fixed to the bottom of every page; `--dsn-bar-h` is the room it takes, which `css/map.css` adds to its bottom controls.
