# Weather Outlook editorial engine (OpenAI)

OpenAI writes the Weather Outlook narrative; everything else (data, models, publishing, layout) is unchanged.

## How it works

```
forecast jobs ──> *_forecast_10day.json, *_short_range_24h.json, upper air, pressure gradients
site cards ─────> widget-data branch (exactly what the 10-day cards show)
NWS (free) ─────> wind and gust grid, alerts, forecast discussion
        │
        ▼
scripts/editorial/package.js   one normalized forecast package; stale or missing inputs are left out and listed
scripts/editorial/run.js       has the forecast changed meaningfully? if not, stop (no API call)
scripts/editorial/openai.js    Responses API, strict JSON schema, instructions
scripts/editorial/checks.js    every number, day and weather feature checked against the package
        │
        ▼
public/editorial-outlooks.json ──> index.html Weather Outlook card (full_narrative)
verification/editorial_state.json  what each outlook was based on, failures, daily usage and cost
```

It is one step in `coordinated-pages.yml` ("Coordinated weather site publication"), which already runs after every
forecast job, so there is no new workflow and no extra workflow run.

## Settings (GitHub: Settings > Secrets and variables > Actions)

| Name | Kind | Default | Purpose |
|---|---|---|---|
| `OPENAI_API_KEY` | Secret | none: engine off | Key from platform.openai.com. Billed separately from ChatGPT. |
| `OPENAI_MODEL` | Variable | `gpt-6.1-sol` | Any model that supports Structured Outputs in the Responses API |
| `OPENAI_REASONING_EFFORT` | Variable | `low` | `off` leaves the setting out, for models without it |
| `OPENAI_OUTLOOK_LOCATIONS` | Variable | `Moraga` | Comma list of location keys, or `all` |
| `OPENAI_OUTLOOK_DAILY_LIMIT` | Variable | `6` | Most editions per location per day |

The key is used only in that workflow step. It is never written to a file, a log or the site.

## When a new outlook is written

First outlook; new day (after 4 AM); 12 hours old; a day's rain changes by 0.35 in and 30%, or by two size classes; a
high changes by 5 degrees; gusts change by 12 mph (days 2-4, when 30 mph or more); the next rain period appears or moves by
6 hours; a new NWS alert; or the instructions change (`EDITORIAL_VERSION`). Otherwise nothing is sent. A new observation
alone never triggers one, and changes within 2 hours of the last edition wait.

Manual: Actions > Coordinated weather site publication > Run workflow > tick "Write new OpenAI Weather Outlooks now".

## Checks before publishing

Temperatures, rain amounts and totals, wind and gusts, percentages, and rain times must be in the package, and for the
day named. Days called wet or dry must agree with the cards. Fronts, ridges, troughs, jet stream, atmospheric rivers,
flooding, thunderstorms and similar are allowed only if the NWS discussion or our own data shows them. Style checks cover
length, paragraphs, the 3-7 day discussion, clichés, and model names. A draft that fails is returned once with the list
of problems; if it fails again it is not published. The checks are pattern-based: they catch wrong facts stated plainly,
not every possible misreading.

## When something goes wrong

- No answer, server error or rejected draft: the last outlook stays, with its real time. Retry after 0.5, 1, 2, 4, then 6 hours.
- Bad key, no credit or unknown model: all calls stop for 6 hours. After fixing it, use the manual run to retry at once.
- The forecast has moved so far that the saved outlook would contradict the cards: it is marked `superseded` and the site
  stops showing it. It also stops after 16 hours.
- The card then uses, in order: the Gemini outlook, Moraga's rule-based outlook, the older feeds.

## Output, per location

`headline`, `immediate_outlook`, `weekend_outlook` (may be empty), `week_ahead`, `full_narrative`, `generated_at`,
`forecast_valid_through`, `editorial_version`, plus `status`, `reason`, `model`, `forecast_data` (time of every source) and
`usage`. The times and version are stamped by the engine, not by the model, which cannot know them.

## Data not available today

Integrated vapor transport, precipitable water and jet stream are published only as map images, so no values are passed.
The writer may mention them only as described in the NWS discussion. NAM 3 km is not in the pipeline. Upper-air data and
pressure gradients are collected for Moraga and used as regional context for other locations.

## Cost

About 5,500 tokens in and 1,000-1,500 out per call: roughly 2 to 3 cents at $2 in / $10 out per million tokens, double if a
draft has to be corrected. `verification/editorial_state.json` records the real usage each day. The dollar figures there
use those prices; set `OPENAI_PRICE_INPUT` / `OPENAI_PRICE_OUTPUT` in the workflow step if the model changes.

## Testing (no key, no cost)

```
node scripts/editorial/test.js                         fixtures: a storm sequence and a dry spell; API failures simulated
node scripts/editorial/run.js --package Moraga         print today's package
node scripts/editorial/run.js --check Moraga my.json   check a narrative against today's forecast
```
