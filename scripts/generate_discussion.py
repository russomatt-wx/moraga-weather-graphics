#!/usr/bin/env python3
"""Weather Outlook for every location, written by Gemini from each location's NWS point forecast.

For each location in locations.json: NWS points API -> that grid's forecast -> Gemini -> one
discussion. Locations that share a forecast grid and a city share one discussion, and each Gemini call writes
BATCH of them, so the whole run takes under two minutes and few requests. Writes
public/weather-discussion.json:

  {"updated_at", "period", "model",
   "locations": {outlook_key: {"city", "grid", "discussion", "updated_at"}}}

A location whose forecast or Gemini call fails keeps its previous discussion. The run fails
(and nothing is written) only if no location got a fresh discussion.

Needs the GEMINI_API_KEY repository secret. GEMINI_MODEL (repository variable) overrides the
model name; GEMINI_PAUSE (seconds between the start of one call
and the next) keeps the run under per-minute rate limits; calls overlap, so a slow answer doesn't hold up the
rest. Whatever is unfinished after GEMINI_DEADLINE seconds keeps its previous discussion.
"""
import json
import os
import re
import sys
import threading
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor, wait
from datetime import datetime, timezone
from pathlib import Path

from google import genai
from google.genai import types

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "public" / "weather-discussion.json"
# Flash-Lite: fast, and its free tier allows far more requests than the full Flash models (about 5 a minute, 20 a day).
# Anything the first model misses is retried on the second, which has its own quota.
MODEL = os.environ.get("GEMINI_MODEL") or "gemini-3.5-flash-lite"
BACKUP = "gemini-3.1-flash-lite"
PAUSE = float(os.environ.get("GEMINI_PAUSE") or 6.5)  # under 10 requests a minute
DEADLINE = float(os.environ.get("GEMINI_DEADLINE") or 105)
BATCH = 6
CALL_TIMEOUT_MS = 40_000
WORKERS = 8
UA = {"User-Agent": "DiabloWeatherLab-discussion/1.0", "Accept": "application/geo+json"}
sys.path.insert(0, str(Path(__file__).resolve().parent))
import locations  # noqa: E402

SYSTEM_PROMPT = """You are the lead editorial meteorologist for a premium consumer weather app. Write a punchy, plain-English weather discussion for mobile readers based on the provided forecast data.

Rules:
- Effortless, authoritative, and editorial. No filler greetings.
- Length: 130-150 words in total. Under 120 words is too short: add useful detail from the forecast data (temperatures,
  wind and gusts, rain timing and amounts, sky, how it will feel), never filler or anything the data doesn't say.
- Name the city exactly once, spelled as given, in the hook or the sentence right after it. Every discussion must name it.
- Focus on universal sensory cues (air feel, wind, light, clothing) rather than mentioning local parks, roads, or landmarks.
- Structure:
  1. Hook (1 bold sentence): Overall vibe or biggest shift.
  2. Immediate Window (3-4 sentences): Next 6-12 hours (temps, wind, sky, what to wear).
  3. Next Window (2-3 sentences): Transition to Tonight (for AM updates) or Tomorrow (for PM updates).
  4. Looking Ahead (1-2 sentences): 2-3 day trend takeaway."""


def get(url):
    req = urllib.request.Request(url, headers=UA)
    for attempt in range(3):
        try:
            with urllib.request.urlopen(req, timeout=40) as res:
                return json.loads(res.read().decode())
        except Exception:
            if attempt == 2:
                raise
            time.sleep(5 * (attempt + 1))


def forecast_for(lat, lon):
    """(grid id, forecast periods) for a point. Only the periods go to Gemini: the raw response
    is mostly map geometry and metadata."""
    point = get(f"https://api.weather.gov/points/{lat:.4f},{lon:.4f}")["properties"]
    grid = f"{point['gridId']} {point['gridX']},{point['gridY']}"
    props = get(point["forecast"])["properties"]
    keep = ("name", "startTime", "isDaytime", "temperature", "temperatureUnit", "windSpeed", "windDirection",
            "shortForecast", "detailedForecast")
    periods = []
    for p in props["periods"][:8]:  # about four days
        row = {k: p.get(k) for k in keep}
        row["chanceOfRain"] = (p.get("probabilityOfPrecipitation") or {}).get("value")
        periods.append(row)
    return grid, periods


def write_batch(client, model, items, period_label):
    """items: [(city, periods), ...] -> {index: discussion} for the ones that came back complete."""
    data = [{"id": str(i), "city": city, "periods": periods} for i, (city, periods) in enumerate(items)]
    response = client.models.generate_content(
        model=model,
        contents=f"Write the {period_label} update for each of these {len(data)} locations, using only that location's own "
                 "forecast data. Follow the rules in full for every one: each is 130-150 words and names its own city once. Vary the openings. Return a JSON array with "
                 'one {"id", "discussion"} object per location; keep the bold hook as **markdown** inside the text.\n'
                 + json.dumps(data),
        config=types.GenerateContentConfig(
            system_instruction=SYSTEM_PROMPT, temperature=0.7, response_mime_type="application/json",
            response_schema={"type": "ARRAY", "items": {"type": "OBJECT", "required": ["id", "discussion"],
                             "properties": {"id": {"type": "STRING"}, "discussion": {"type": "STRING"}}}}),
    )
    out = {}
    for row in json.loads(response.text or "[]"):
        text, i = str(row.get("discussion") or "").strip(), str(row.get("id"))
        if i.isdigit() and int(i) < len(items) and 60 <= len(re.findall(r"\S+", text)) <= 260:
            out[int(i)] = text
    return out


def meets_brief(text, city):
    return city in text and len(text.split()) >= 110


def main():
    if not os.environ.get("GEMINI_API_KEY"):
        sys.exit("GEMINI_API_KEY secret is not set; keeping the existing discussions.")
    client = genai.Client(api_key=os.environ["GEMINI_API_KEY"], http_options=types.HttpOptions(
        timeout=CALL_TIMEOUT_MS, retry_options=types.HttpRetryOptions(attempts=1)))
    began = time.monotonic()
    now = datetime.now(timezone.utc)
    period = "Morning Briefing" if 10 <= now.hour <= 18 else "Evening Update"
    try:
        old = json.loads(OUT.read_text()).get("locations", {})
    except (OSError, ValueError, AttributeError):
        old = {}

    locs = locations.load()
    def log(key, exc):
        print(f"{key}: {type(exc).__name__}: {str(exc)[:600]}", flush=True)

    def load(loc):
        try:
            return forecast_for(loc["lat"], loc["lon"])
        except Exception as exc:
            log(loc["key"], exc)
            return None

    with ThreadPoolExecutor(4) as pool:
        forecasts = list(pool.map(load, locs))
    # Locations on the same forecast grid with the same city name share one discussion.
    jobs, members = {}, {}
    for l, got in zip(locs, forecasts):
        if got:
            cache_key = (got[0], l.get("place") or l["neighborhood"])
            jobs[cache_key] = got[1]
            members.setdefault(cache_key, []).append(l.get("outlook_key") or l["key"])
    print(f"{len(locs)} locations, {len(jobs)} discussions to write", flush=True)

    # drafts: usable, but short or missing the city's name; replaced if the second round does better.
    written, drafts, gate, next_start = {}, {}, threading.Lock(), [time.monotonic()]

    def write(keys, model):
        with gate:  # one call starts every PAUSE seconds
            at = max(next_start[0], time.monotonic())
            next_start[0] = at + PAUSE
        if at - began > DEADLINE:
            return
        time.sleep(max(0, at - time.monotonic()))
        t = time.monotonic()
        try:
            got = write_batch(client, model, [(k[1], jobs[k]) for k in keys], period)
            good = {keys[i]: text for i, text in got.items() if meets_brief(text, keys[i][1])}
            for i, text in got.items():
                if keys[i] not in good:
                    drafts[keys[i]] = max(text, drafts.get(keys[i], ""), key=lambda t: (keys[i][1] in t, len(t)))
            written.update(good)
            print(f"{len(got)}/{len(keys)} written ({len(good)} to length and naming the city) by {model} in {time.monotonic() - t:.0f} s", flush=True)
        except Exception as exc:
            log(", ".join(k[1] for k in keys), exc)

    pool = ThreadPoolExecutor(WORKERS)
    for model in (MODEL, BACKUP):  # the second round retries only what is still missing
        todo = [k for k in jobs if k not in written]
        left = DEADLINE - (time.monotonic() - began)
        if not todo or left < 15:
            break
        wait([pool.submit(write, todo[i:i + BATCH], model) for i in range(0, len(todo), BATCH)], timeout=left)
    pool.shutdown(wait=False, cancel_futures=True)
    done = {**drafts, **written}
    fresh = {key: {"city": k[1], "grid": k[0], "discussion": text, "updated_at": now.isoformat()}
             for k, text in done.items() for key in members[k]}
    failed = [k for k in (l.get("outlook_key") or l["key"] for l in locs) if k not in fresh]

    print(f"{period}: {len(fresh)}/{len(locs)} locations, {len(done)} discussions, {time.monotonic() - began:.0f} s, failed: {failed or 'none'}")
    if not fresh:
        sys.exit("No discussions were written; keeping the existing ones.")
    merged = {k: v for k, v in old.items() if isinstance(v, dict)}
    merged.update(fresh)
    OUT.parent.mkdir(exist_ok=True)
    OUT.write_text(json.dumps({"updated_at": now.isoformat(), "period": period, "model": MODEL,
                               "locations": dict(sorted(merged.items()))}, indent=1) + "\n")


if __name__ == "__main__":
    code = 0
    try:
        main()
    except SystemExit as stop:
        print(stop.code)
        code = 1
    sys.stdout.flush()
    os._exit(code)  # don't wait for a call still hanging past the deadline
