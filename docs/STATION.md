# Station page

`station.html` with `css/station.css`, `js/station.js` (page), `js/station-charts.js` (charts), `js/station-intel.js` (Atmospheric Intelligence).

## Sources
| What | Where | Refresh |
|---|---|---|
| Latest reading | worker `/observations` (existing) and `/station/day` (new) | page polls every 5 min; edge cached 2 min |
| Today, all instruments incl. solar and UV | worker `/station/day` | shares the Weather Underground URLs `/observations` already reads |
| Daily peaks of gust, solar, UV | worker `/station/month?m=YYYY-MM` | only when Records opens; one request a month, cached 1 h or 1 day |
| History | `station-data/*.json` from `scripts/station_history.py` | every site publish, reads the private archive, no weather API calls |

The Weather Outlook is shown on the Local page only. Station does not load or display the forecast outlook. Its live Atmospheric Intelligence can add observed NOAA MRMS radar context from the existing `map-radar/rain.json` branch feed (max age 25 minutes) and explicitly sourced near-term NWS Bay Area discussion context from `forecast-package/regional.json` (max package age 90 minutes, discussion age six hours). Radar town samples are rain coverage and estimated rates, not station accumulations or radar motion. The regional discussion is not treated as proof of a local frontal passage. Missing or stale sources fall back to station-only analysis; historical discussions remain station-only. The browser reads these existing public feeds, with no new workflow, credentials, AI calls or paid service.

## Things to know
- The archive's `precip_observation_in` is a rain **rate** (in/hr). Integrated over a day it matches the gauge total.
- `hourly_conditions.*.precipitation_mm` in the forecast files holds **inches**. The outlook script checks this against the daily totals.
- Archive temperatures and winds are whole numbers, and archive gusts run below the console's peaks. Solar and UV are not archived.
- Ambient's "yearly" rain is the water year (from October 1). The page shows water year and calendar year separately.
- `null` means no reading and is never shown as 0. Readings older than 45 minutes are marked in amber.

## Theme and navigation
The page uses the shared header (`js/site-nav.js`, `css/site-nav.css`) and follows the site's Navy, Black and Light setting (`dwl-theme`). Below 900px the site tabs are a bar fixed to the bottom of every page; `--dsn-bar-h` is the room it takes, which `css/map.css` adds to its bottom controls.
