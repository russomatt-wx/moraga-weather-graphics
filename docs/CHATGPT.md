# Weather Outlooks written by ChatGPT

ChatGPT reads a forecast package from GitHub, writes the Weather Outlooks, and saves one JSON file. The site shows it as is.
No paid API, no extra GitHub Actions workflow, and publishing an outlook starts no Actions run.

| | Repository | Branch | Path |
|---|---|---|---|
| **Read** | `russomatt-wx/moraga-weather-graphics` | `forecast-package` | `forecast-package.json` (all 58 locations, about 0.5 MB) |
| Read, smaller pieces | same | `forecast-package` | `index.json`, `regional.json`, `regions/<group>.json` (up to 7 locations, about 60 KB each) |
| **Write** | same | `chatgpt-outlooks` | `weather-outlooks.json` |
| Result of the last check | same | `forecast-package` | `outlook-check.json` |
| Schemas and example | same | `main` | `chatgpt/forecast-package.schema.json`, `chatgpt/weather-outlooks.schema.json`, `chatgpt/weather-outlooks.example.json` |

Raw links: `https://raw.githubusercontent.com/russomatt-wx/moraga-weather-graphics/<branch>/<path>` (cached up to 5 minutes).

**ChatGPT writes only `weather-outlooks.json` on `chatgpt-outlooks`.** Never `main`, never `forecast-package`.

## Schedule (Pacific time)

| What | When |
|---|---|
| New 10-day forecast, Moraga | about every 3 hours |
| New 10-day forecast, other 57 locations | three times a day, usually finished by 5 AM, 1 PM and 7:30 PM (GitHub can run late) |
| Next-24-hour forecast | about hourly |
| Forecast package | checked every 30 minutes; rebuilt after a new forecast and at least about every 2 hours |
| **Suggested ChatGPT runs** | **5:30 AM and 7:45 PM**; add 1:15 PM when a storm is near |

If the package's `generated_at` is over 4 hours old, do not publish a new edition: the last one stays on the site.

## Steps for each run

1. Read `index.json` (locations and files), `regional.json`, then each file in `parts`. Or read `forecast-package.json` alone.
2. Write one outlook per location. Skip any location listed in `unavailable`.
3. Replace `weather-outlooks.json` on `chatgpt-outlooks` with the complete new file, in one commit.
4. On the next run, read `outlook-check.json` first and fix what it lists.

## Writing

- `full_narrative`: 2-4 paragraphs, about 120-200 words, blank line (`\n\n`) between paragraphs. Plain text. Cover the immediate
  forecast, the weekend when it is within reach, and the broader pattern for days 3-7 (required).
- Voice: an experienced local meteorologist. Explain the pattern and what changes. No day-by-day recital, no clichés, no
  model names, no statements about confidence. Name the location's `place`.
- `days` is what the reader sees on the site: temperatures, rain and wind must match it. Use `rain_periods` for timing.
  `model_guidance` covers whole calendar days, so for today it includes rain that has already fallen.
- Never state anything missing from the package. Name a front, ridge, trough, jet stream, atmospheric river, flooding or
  thunderstorms only if the NWS discussion or the package shows it.
- Nearby locations share weather, not wording: point to what differs, such as hills, bay, valley or coast.

## Output

```json
{
  "schema_version": 1,
  "generated_at": "2026-12-26T13:41:00Z",
  "forecast_package_generated_at": "2026-12-26T13:16:00Z",
  "edition": "morning",
  "outlooks": {
    "Moraga": {
      "headline": "...",
      "full_narrative": "First paragraph.\n\nSecond paragraph.",
      "immediate_outlook": "optional",
      "weekend_outlook": "optional",
      "week_ahead": "optional"
    }
  }
}
```

Keys are the `location_keys` in `index.json`, spelled exactly. `generated_at` is UTC and ends in `Z`: the site shows it as the
"Updated" time. If only some locations are ready, publish them; but include them again in the next commit if it comes within
the hour, because the file is replaced as a whole and the saved copy is made every 30 minutes.

## What the site does

- Shows `headline` and all of `full_narrative`, unshortened, within about 5-10 minutes of the commit.
- Shows an outlook only if it has a headline, at least 200 characters, and a time that is not in the future.
- Keeps the previous outlook, with its own time, when an edition is late, incomplete or broken: for up to 36 hours, since
  "tonight" and "tomorrow" are wrong after that. Then it falls back to the Gemini outlook, then the built-in text.
- `outlook-check.json` lists rejected and missing locations. `notes` compares numbers, days and features with the package at
  the time of the check. Notes are advice: they never hide an outlook, and can appear because the forecast has since changed.

## How it is built

`scripts/editorial/feed.js` runs as the last step of `widget_feed.yml`, which already ran every 30 minutes and reads each
location's cards. It publishes the `forecast-package` branch and only reads `chatgpt-outlooks`; no workflow writes there.
Tests: `node scripts/editorial/test.js`.

The package has no numbers for integrated vapor transport, precipitable water or the jet stream. `regional.json` links the map images
that exist. Upper-air data and ensemble temperatures are for Moraga and stand for the Bay Area.

## Instructions to paste into the ChatGPT automation

> Read docs/CHATGPT.md on the main branch of russomatt-wx/moraga-weather-graphics and follow it exactly. Read outlook-check.json,
> index.json, regional.json and every file listed in parts on the forecast-package branch. If the package is over 4 hours old,
> stop and tell me. Otherwise write a Weather Outlook for every location and replace weather-outlooks.json on the
> chatgpt-outlooks branch in one commit. Validate the JSON against chatgpt/weather-outlooks.schema.json first. Change no other
> file or branch. Then tell me how many locations you published.
