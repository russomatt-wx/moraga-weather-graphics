#!/usr/bin/env python3
"""Write the twice-daily Weather Outlook automatically with Gemini.

ChatGPT's scheduled task has never published on its own: every chatgpt-outlooks
commit is a manual prompt from the owner. This job reads the forecast package
GitHub already builds, asks Gemini for the same ChatGPT-style outlook file the
site already knows how to show, and writes public/auto-outlooks.json. The site
keeps showing the current text until a newer edition arrives.

Needs GEMINI_API_KEY. If the key is missing or empty, or the API call fails,
the job fails and leaves the current outlook file unchanged.

  python scripts/publish_auto_outlooks.py
  python scripts/publish_auto_outlooks.py --force --edition morning
"""
from __future__ import annotations

import argparse
import json
import os
import re
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "public" / "auto-outlooks.json"
PACKAGE_URL = "https://raw.githubusercontent.com/russomatt-wx/moraga-weather-graphics/forecast-package/forecast-package.json"
PT = ZoneInfo("America/Los_Angeles")
MODEL = os.environ.get("GEMINI_MODEL") or "gemini-3.5-flash-lite"
# Tried in order when a model is overloaded (HTTP 503) or rate-limited (HTTP 429).
FALLBACKS = ["gemini-3.1-flash-lite", "gemini-2.5-flash", "gemini-2.0-flash"]
RETRY_WAITS = (8, 20, 40)
UA = {"User-Agent": "DiabloWeatherLab-auto-outlooks/1.0"}
BATCH = 4
SHOW_H = 36

SYSTEM = """You are the meteorological writer for a neighborhood weather site in the San Francisco Bay Area.
Write the same Weather Outlook and What to Wear card that ChatGPT publishes for this site.
Tell the weather story; do not recite the forecast. Audience: ordinary residents.

For each location return headline, full_narrative, and attire.

Outlook:
- Find the most significant development in the seven days, even if it is days away. If an alert is active, the first paragraph must say so plainly.
- headline: at most 85 characters, no closing period, the main weather story, not a single detail.
- full_narrative: exactly three paragraphs separated by a blank line, 130-150 words.
- Plain text only. No HTML, no tags such as <div> or <p>, no markdown, no asterisks, no code fences, and no lists. Use a blank line, never a tag, between paragraphs.
  1) the developing story and the next 24-36 hours
  2) the following two or three days
  3) the week ahead
- Explain why the weather is changing, in plain words. Name the location's place. Write every location independently. Do not reuse sentences.
- Use a number only when it matters. No routine highs and lows.
- Use only the supplied forecast. Do not invent rain amounts, wind, or days.
- No model or agency names. No phrases about forecast confidence. No cliches.
- Name an atmospheric river, jet stream, flooding, or thunderstorms only when the supplied discussion or alert says so.

What to Wear:
- attire.for_date must be the date given in the request. Dress for feels-like temperature.
- attire.headline at most 60 characters, no closing period. attire.narrative 25-45 words.
- layers.icon one of: tshirt, long-sleeve, sweater, light-jacket, windbreaker, rain-jacket, warm-coat
- footwear.icon one of: everyday, breathable, water-resistant, waterproof
- umbrella.use one of: bring, optional, too-windy, none. If none, omit umbrella.text.
- accessories: at most two, icons from sunglasses, sun-hat, sunscreen, beanie, gloves, scarf, water-bottle
- Gusts of 25 mph or more while it rains: umbrella too-windy, never bring.
- Dry day: umbrella none, no rain gear.
- Each attire text at most 24 characters and understandable alone.
"""


def iso(dt: datetime) -> str:
    return dt.astimezone(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def load_json(path: Path, default=None):
    try:
        return json.loads(path.read_text())
    except (OSError, ValueError):
        return default


def fetch_json(url: str):
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=60) as res:
        return json.loads(res.read().decode())


def pacific_now(now: datetime | None = None) -> datetime:
    return (now or datetime.now(timezone.utc)).astimezone(PT)


# Publisher windows are wider than the 6 AM / 4 PM targets so a late GitHub cron
# still lands. Watchdog recovery waits until 6:15 AM / 4:15 PM Pacific.
MORNING_OPEN = 5 * 60 + 20
MORNING_CLOSE = 10 * 60
AFTERNOON_OPEN = 15 * 60 + 20
AFTERNOON_CLOSE = 20 * 60
DAY_END = 24 * 60
WATCHDOG_MORNING = 6 * 60 + 15
WATCHDOG_AFTERNOON = 16 * 60 + 15
RECOVERY_COOLDOWN = timedelta(minutes=25)
ACTIVE_RUN_STATUSES = ("queued", "in_progress", "waiting", "pending", "requested")


def published_today_edition(previous: dict | None, now: datetime) -> str | None:
    """Return today's published morning/afternoon edition in Pacific time, else None."""
    if not previous or not previous.get("generated_at"):
        return None
    try:
        stamp = datetime.fromisoformat(str(previous["generated_at"]).replace("Z", "+00:00")).astimezone(PT)
    except ValueError:
        return None
    if stamp.date() != pacific_now(now).date():
        return None
    edition = previous.get("edition")
    return edition if edition in ("morning", "afternoon") else None


def edition_for(now: datetime, previous: dict | None, force: bool = False, forced: str | None = None) -> str | None:
    """Return morning/afternoon when this run should publish, else None.

    Windows are wider than the 6 AM and 4 PM targets so a late GitHub cron still
    lands in the right edition. Catch-up covers a missed slot later the same day,
    including a watchdog dispatch after 4:15 PM Pacific through 11:59 PM.
    """
    local = pacific_now(now)
    minutes = local.hour * 60 + local.minute
    published = published_today_edition(previous, now)

    if forced in ("morning", "afternoon"):
        edition = forced
    elif MORNING_OPEN <= minutes < MORNING_CLOSE:
        edition = "morning"
    elif AFTERNOON_OPEN <= minutes < AFTERNOON_CLOSE:
        edition = "afternoon"
    elif force or (MORNING_OPEN <= minutes < AFTERNOON_OPEN and published != "morning"):
        edition = "morning" if minutes < AFTERNOON_OPEN else "afternoon"
    elif AFTERNOON_OPEN <= minutes < DAY_END and published != "afternoon":
        edition = "afternoon"
    else:
        return None

    if not force and published == edition:
        return None
    return edition


def required_watchdog_edition(now: datetime) -> str | None:
    """Edition the public file must already hold, or None outside recovery hours.

    From 6:15 AM Pacific until the afternoon recovery window, today's morning
    (or afternoon) edition is enough. From 4:15 PM through 11:59 PM, today's
    afternoon edition is required.
    """
    minutes = pacific_now(now).hour * 60 + pacific_now(now).minute
    if minutes < WATCHDOG_MORNING:
        return None
    if minutes < WATCHDOG_AFTERNOON:
        return "morning"
    return "afternoon"


def outlook_edition_current(previous: dict | None, now: datetime) -> bool:
    needed = required_watchdog_edition(now)
    if needed is None:
        return True
    published = published_today_edition(previous, now)
    if needed == "morning":
        return published in ("morning", "afternoon")
    return published == "afternoon"


def _run_started(run: dict) -> datetime | None:
    stamp = run.get("created_at") or run.get("run_started_at")
    if not stamp:
        return None
    try:
        return datetime.fromisoformat(str(stamp).replace("Z", "+00:00"))
    except ValueError:
        return None


def outlook_recovery_decision(now: datetime, previous: dict | None, runs: list | None, cooldown: timedelta = RECOVERY_COOLDOWN) -> dict:
    """Decide whether the watchdog should dispatch the outlook publisher.

    Health is the published edition, not whether a workflow run recently
    succeeded. A skipped off-window run therefore cannot suppress recovery.
    """
    needed = required_watchdog_edition(now)
    published = published_today_edition(previous, now)
    decision = {
        "needed": needed,
        "published": published,
        "dispatch": False,
        "edition": None,
        "reason": "",
    }
    if needed is None:
        decision["reason"] = "outside recovery hours"
        return decision
    if outlook_edition_current(previous, now):
        decision["reason"] = f"today's {published} edition is already published"
        return decision

    runs = list(runs or [])
    active = [run for run in runs if run.get("status") in ACTIVE_RUN_STATUSES]
    if active:
        decision["reason"] = f"publisher already {active[0].get('status')}"
        return decision

    recent = []
    for run in runs:
        started = _run_started(run)
        if started is not None and now - started < cooldown:
            recent.append(run)
    if recent:
        decision["reason"] = "publisher started within the retry cooldown"
        return decision

    decision["dispatch"] = True
    decision["edition"] = needed
    decision["reason"] = f"today's {needed} edition is missing"
    return decision


def wear_date(edition: str, now: datetime) -> str:
    local = pacific_now(now)
    day = local.date() if edition == "morning" else local.date() + timedelta(days=1)
    return day.isoformat()


def words(text: str) -> int:
    return len(str(text or "").split())


def clip(text: str, n: int) -> str:
    text = re.sub(r"\s+", " ", str(text or "")).strip()
    return text if len(text) <= n else text[: n - 1].rstrip() + "…"


def attire_ok(attire: dict, for_date: str) -> bool:
    if not isinstance(attire, dict) or attire.get("for_date") != for_date:
        return False
    layers = {"tshirt", "long-sleeve", "sweater", "light-jacket", "windbreaker", "rain-jacket", "warm-coat"}
    footwear = {"everyday", "breathable", "water-resistant", "waterproof"}
    umbrella = {"bring", "optional", "too-windy", "none"}
    accessories = {"sunglasses", "sun-hat", "sunscreen", "beanie", "gloves", "scarf", "water-bottle"}
    if not (5 <= len(str(attire.get("headline") or "")) <= 60):
        return False
    narrative = str(attire.get("narrative") or "").strip()
    if not (60 <= len(narrative) <= 400 and 25 <= words(narrative) <= 45):
        return False
    if attire.get("layers", {}).get("icon") not in layers or not (1 < len(str(attire.get("layers", {}).get("text") or "")) <= 24):
        return False
    if attire.get("footwear", {}).get("icon") not in footwear or not (1 < len(str(attire.get("footwear", {}).get("text") or "")) <= 24):
        return False
    use = attire.get("umbrella", {}).get("use")
    if use not in umbrella:
        return False
    if use != "none" and not (1 < len(str(attire.get("umbrella", {}).get("text") or "")) <= 24):
        return False
    extra = attire.get("accessories") or []
    if not isinstance(extra, list) or len(extra) > 2:
        return False
    return all(item.get("icon") in accessories and 1 < len(str(item.get("text") or "")) <= 24 for item in extra)


BLOCK_TAG = re.compile(r"</?(?:div|p|br|li|ul|ol|h[1-6]|section|article|blockquote)\b[^>]*>", re.I)
ANY_TAG = re.compile(r"</?[A-Za-z][^>]*>")
ESCAPED_TAG = re.compile(r"&lt;/?[A-Za-z][^&]*&gt;", re.I)
FENCE = re.compile(r"```[^\n`]*")


def plain_text(text: str, paragraphs: bool = False) -> str:
    """Drop HTML, markdown, and code fences. Outlook copy must stay plain text."""
    text = str(text or "").replace("\r\n", "\n").replace("\r", "\n")
    text = FENCE.sub("", text)
    text = BLOCK_TAG.sub("\n\n", text)
    text = ANY_TAG.sub("", text)
    text = ESCAPED_TAG.sub("", text)
    text = text.replace("**", "").replace("__", "").replace("`", "")
    text = re.sub(r"^#{1,6}\s*", "", text, flags=re.M)
    text = re.sub(r"[ \t]+\n", "\n", text)
    text = re.sub(r"\n{3,}", "\n\n", text)
    if paragraphs:
        parts = [re.sub(r"[ \t]+", " ", part).strip() for part in re.split(r"\n\s*\n", text)]
        return "\n\n".join(part for part in parts if part)
    return re.sub(r"\s+", " ", text).strip()


def sanitize_attire(attire: dict | None) -> dict | None:
    if not isinstance(attire, dict):
        return attire
    cleaned = dict(attire)
    for field in ("headline", "narrative"):
        if field in cleaned:
            cleaned[field] = plain_text(cleaned.get(field) or "")
    for field in ("layers", "footwear", "umbrella"):
        item = cleaned.get(field)
        if isinstance(item, dict) and "text" in item:
            cleaned[field] = {**item, "text": plain_text(item.get("text") or "")}
    extra = cleaned.get("accessories")
    if isinstance(extra, list):
        cleaned["accessories"] = [
            {**item, "text": plain_text(item.get("text") or "")} if isinstance(item, dict) else item
            for item in extra
        ]
    return cleaned


def sanitize_outlook(entry: dict) -> dict:
    cleaned = dict(entry)
    cleaned["headline"] = plain_text(entry.get("headline") or "")
    cleaned["full_narrative"] = plain_text(entry.get("full_narrative") or "", paragraphs=True)
    if "attire" in cleaned:
        cleaned["attire"] = sanitize_attire(cleaned.get("attire"))
    return cleaned


def outlook_ok(entry: dict) -> bool:
    headline = str(entry.get("headline") or "").strip()
    narrative = str(entry.get("full_narrative") or "").strip()
    if not headline or len(narrative) < 200 or len(narrative) > 2500:
        return False
    if "<" in headline or "<" in narrative or "```" in headline or "```" in narrative:
        return False
    count = words(narrative)
    return 80 <= count <= 240


def day_comfort(location: dict, for_date: str) -> dict:
    for day in location.get("comfort") or []:
        if day.get("date") == for_date:
            return day
    return (location.get("comfort") or [{}])[0] if location.get("comfort") else {}


def attire_precipitation(location: dict, for_date: str) -> tuple[int, int]:
    """Wetness (0 dry, 1 shower risk, 2 wet) and gusts for the target day."""
    day = next((d for d in location.get("comfort") or [] if d.get("date") == for_date), {})
    parts = [day[k] for k in ("morning", "afternoon", "evening") if isinstance(day.get(k), dict)]
    rain = sum(float(p.get("rain_in") or 0) for p in parts)
    pop = max([int(p.get("rain_chance_pct") or 0) for p in parts] or [0])
    gust = max([int(p.get("gust_mph") or 0) for p in parts] or [0])
    daily = next((d for d in location.get("days") or [] if d.get("date") == for_date), {})
    # The daily chance covers a whole future day, but today's total may include
    # rain that has already fallen. Never let it override available waking-hour
    # guidance for a morning edition.
    future_day = daily.get("when") == "tomorrow" or (
        bool(location.get("now_local")) and for_date > str(location["now_local"])[:10]
    )
    daily_pop = int(daily.get("rain_chance_pct") or 0) if future_day or not parts else 0
    daily_rain = float(daily.get("rain_in") or 0) if future_day or not parts else 0
    if not parts and isinstance(daily.get("wind"), dict):
        gust = max(gust, int(daily["wind"].get("gust_mph") or 0))
    if rain >= 0.1 or pop >= 50 or (not parts and daily_rain >= 0.1):
        level = 2
    elif (pop >= 30 and rain >= 0.01) or daily_pop >= 60 or daily_rain >= 0.1:
        level = 1
    else:
        level = 0
    return level, gust


def attire_matches_weather(attire: dict, location: dict, for_date: str) -> bool:
    if not attire_ok(attire, for_date):
        return False
    level, gust = attire_precipitation(location, for_date)
    use = attire["umbrella"]["use"]
    gear = use in {"bring", "optional", "too-windy"} or attire["layers"]["icon"] == "rain-jacket" or attire["footwear"]["icon"].startswith("water")
    prose = (attire["headline"] + " " + attire["narrative"]).lower()
    dry_claim = bool(re.search(r"\bdry day\b|\bno need for rain gear\b|\brain gear can stay home\b", prose))
    if level and (not gear or dry_claim or (gust >= 25 and use in {"bring", "optional"})):
        return False
    return True


def rule_attire(location: dict, for_date: str) -> dict:
    day = day_comfort(location, for_date)
    parts = [day.get(k) for k in ("morning", "afternoon", "evening") if isinstance(day.get(k), dict)]
    feels = [v for p in parts for v in (p.get("feels_like_f") or []) if isinstance(v, (int, float))]
    low = min(feels) if feels else 55
    high = max(feels) if feels else 65
    level, gust = attire_precipitation(location, for_date)
    wet = level > 0
    windy = wet and gust >= 25
    if level == 2 and windy:
        layers, footwear, umbrella = ("rain-jacket", "Rain jacket"), ("waterproof", "Waterproof boots"), ("too-windy", "Hood, not umbrella")
        headline = "Hood up for a wet, windy day"
        narrative = "Wear a hooded rain jacket and waterproof shoes. Wind will make an umbrella useless, so keep the hood up and add a warmer layer if the morning still feels cold."
    elif level == 2:
        layers, footwear, umbrella = ("rain-jacket", "Rain jacket"), ("water-resistant", "Water-resistant shoes"), ("bring", "Bring an umbrella")
        headline = "Rain gear for a wet day"
        narrative = "Take a rain jacket and an umbrella, and wear shoes that can handle wet pavement. A sweater underneath will help if the rain keeps the air cool through the day."
    elif level == 1:
        layers = ("rain-jacket", "Light rain jacket")
        footwear = ("water-resistant", "Water-resistant shoes")
        umbrella = ("too-windy", "Hood, not umbrella") if windy else ("optional", "Umbrella handy")
        headline = "Pack a rain layer for possible showers"
        narrative = ("Keep a rain jacket handy for scattered showers, with a warm layer underneath if it feels chilly. "
                     + ("Use a hood rather than an umbrella in the gusty wind." if windy else "Water-resistant shoes and a small umbrella are useful if rain develops."))
    elif low <= 45:
        layers, footwear, umbrella = ("warm-coat", "Warm coat"), ("everyday", "Everyday shoes"), ("none", "")
        headline = "A warm coat for the cold hours"
        narrative = "Start in a warm coat and keep a sweater on if the afternoon stays cool. Closed shoes are enough, and there is no need for rain gear on this dry day."
    elif high >= 82:
        layers, footwear, umbrella = ("tshirt", "T-shirt"), ("breathable", "Breathable shoes"), ("none", "")
        headline = "Light clothes for a warm day"
        narrative = "A t-shirt and breathable shoes will be enough once the day warms up. Bring water, and add a light layer only if the morning still feels cool."
    else:
        layers, footwear, umbrella = ("light-jacket", "Light jacket"), ("everyday", "Everyday shoes"), ("none", "")
        headline = "A light jacket for the cooler hours"
        narrative = "A light jacket over a long-sleeve shirt will cover the cooler morning and evening. Everyday shoes are fine, and rain gear can stay home today."
    accessories = []
    uv = day.get("uv_index_max")
    if isinstance(uv, (int, float)) and uv >= 3 and not wet:
        accessories.append({"icon": "sunglasses", "text": "Sunglasses"})
    if low <= 45:
        accessories.append({"icon": "beanie", "text": "Beanie"})
    attire = {
        "for_date": for_date,
        "headline": clip(headline, 60),
        "narrative": narrative,
        "layers": {"icon": layers[0], "text": layers[1]},
        "footwear": {"icon": footwear[0], "text": footwear[1]},
        "umbrella": {"use": umbrella[0], **({"text": umbrella[1]} if umbrella[0] != "none" else {})},
        "accessories": accessories[:2],
    }
    return attire


def compact_location(key: str, location: dict, package: dict, for_date: str) -> dict:
    days = []
    for day in (location.get("days") or [])[:7]:
        days.append({
            "date": day.get("date"), "day": day.get("day"), "when": day.get("when"),
            "high_f": day.get("high_f"), "low_f": day.get("low_f"),
            "condition": day.get("condition"), "rain_chance_pct": day.get("rain_chance_pct"),
            "rain_in": day.get("rain_in"), "wind": day.get("wind"),
        })
    return {
        "key": key,
        "place": location.get("place") or location.get("name") or key,
        "alerts": [a.get("event") for a in (location.get("alerts") or []) if a.get("event")],
        "current": location.get("current"),
        "days": days,
        "rain_periods": location.get("rain_periods") or [],
        "next_7_days_rain_in": location.get("next_7_days_rain_in"),
        "comfort": day_comfort(location, for_date),
        "nws": ((package.get("regional") or {}).get("nws_discussions") or {}).get(location.get("nws_office") or "MTR"),
    }


def gemini_key() -> str:
    return (os.environ.get("GEMINI_API_KEY") or "").strip()


def gemini_chat(model: str, prompt: str) -> list:
    key = gemini_key()
    body = json.dumps({
        "systemInstruction": {"parts": [{"text": SYSTEM}]},
        "contents": [{"role": "user", "parts": [{"text": prompt}]}],
        "generationConfig": {"temperature": 0.6, "responseMimeType": "application/json"},
    }).encode()
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
    req = urllib.request.Request(url, data=body, headers={**UA, "Content-Type": "application/json", "x-goog-api-key": key})
    try:
        with urllib.request.urlopen(req, timeout=120) as res:
            payload = json.loads(res.read().decode())
    except urllib.error.HTTPError as exc:
        detail = exc.read().decode("utf-8", "replace")
        raise urllib.error.HTTPError(exc.url, exc.code, detail[:500], exc.headers, None) from exc
    text = payload["candidates"][0]["content"]["parts"][0]["text"]
    data = json.loads(text)
    if isinstance(data, dict) and "outlooks" in data:
        data = data["outlooks"]
    if isinstance(data, dict) and "items" in data:
        data = data["items"]
    if isinstance(data, dict):
        data = [{"key": k, **v} for k, v in data.items() if isinstance(v, dict)]
    if not isinstance(data, list):
        raise ValueError("Gemini reply was not a list of outlooks")
    return data


def model_chain() -> list[str]:
    models = [MODEL]
    for name in FALLBACKS:
        if name not in models:
            models.append(name)
    return models


def write_batch(items: list, edition: str, for_date: str) -> dict:
    prompt = (
        f"Write the {edition} outlook for each location. attire.for_date must be {for_date}. "
        "Return JSON only: {\"outlooks\": [{\"key\", \"headline\", \"full_narrative\", \"attire\"}, ...]}. "
        "headline and full_narrative must be plain text paragraphs. Do not include HTML tags, markdown, or code fences.\n"
        + json.dumps(items)
    )
    last_error = None
    best = {}
    for model in model_chain():
        for attempt, wait in enumerate(RETRY_WAITS):
            try:
                rows = gemini_chat(model, prompt)
                out = {}
                for row in rows:
                    key = row.get("key")
                    cleaned = sanitize_outlook(row) if key else None
                    if key and cleaned and outlook_ok(cleaned):
                        out[key] = cleaned
                if len(out) > len(best):
                    best = out
                if len(out) == len(items):
                    if model != MODEL:
                        print(f"Used fallback Gemini model {model} for {len(out)} outlooks.", flush=True)
                    return out
                last_error = ValueError(f"{model} returned {len(out)}/{len(items)} usable outlooks")
            except urllib.error.HTTPError as exc:
                last_error = exc
                print(f"::warning::Gemini {model} failed with HTTP {exc.code}: {exc.reason}", flush=True)
                if exc.code in (401, 403):
                    print("::error::Gemini rejected the API key. The current outlook was left unchanged.", flush=True)
                    return {}
                # Overload and rate limits: wait, then try this model again or the next flash model.
                if exc.code not in (429, 500, 503) and attempt == len(RETRY_WAITS) - 1:
                    break
            except (urllib.error.URLError, KeyError, ValueError, TimeoutError, json.JSONDecodeError) as exc:
                last_error = exc
            if attempt < len(RETRY_WAITS) - 1:
                print(f"Waiting {wait}s before retrying {model}.", flush=True)
                time.sleep(wait)
        print(f"::warning::{model} did not finish this batch; trying the next Gemini model.", flush=True)
    if best:
        print(f"::warning::Gemini batch kept {len(best)}/{len(items)} outlooks after validation.", flush=True)
        return best
    if last_error:
        print(f"::error::Gemini batch failed: {type(last_error).__name__}: {last_error}", flush=True)
    return {}


def merge_entry(key: str, raw: dict | None, location: dict, for_date: str, previous: dict | None, now: datetime) -> dict | None:
    if raw:
        raw = sanitize_outlook(raw)
    if raw and outlook_ok(raw):
        attire = raw.get("attire") if attire_matches_weather(raw.get("attire") or {}, location, for_date) else rule_attire(location, for_date)
        narrative = str(raw["full_narrative"]).strip()
        if "\n\n" not in narrative:
            narrative = narrative.replace(". ", ".\n\n", 2)
        return {
            "headline": clip(str(raw["headline"]).rstrip(".!"), 85),
            "full_narrative": narrative,
            "attire": attire,
            "generated_at": iso(now),
        }
    old = (previous or {}).get("outlooks", {}).get(key)
    if old:
        old = sanitize_outlook(old)
    if old and outlook_ok(old):
        stamp = old.get("generated_at") or (previous or {}).get("generated_at")
        try:
            age = now - datetime.fromisoformat(str(stamp).replace("Z", "+00:00"))
        except ValueError:
            age = timedelta(hours=SHOW_H + 1)
        if age <= timedelta(hours=SHOW_H):
            return old
    return None


def publish(force: bool = False, forced_edition: str | None = None, now: datetime | None = None) -> int:
    now = now or datetime.now(timezone.utc)
    previous = load_json(OUT, {}) or {}
    edition = edition_for(now, previous, force=force, forced=forced_edition)
    if not edition:
        print("Outside the 6 AM / 4 PM Pacific windows, and this edition is already published.")
        return 0
    if not gemini_key():
        print("::error::GEMINI_API_KEY is missing or empty. The current outlook was left unchanged.", flush=True)
        return 1

    try:
        package = fetch_json(PACKAGE_URL)
    except (urllib.error.URLError, urllib.error.HTTPError, TimeoutError, json.JSONDecodeError, KeyError) as exc:
        print(f"::error::Could not read the forecast package: {type(exc).__name__}: {exc}. The current outlook was left unchanged.", flush=True)
        return 1
    age_h = (now - datetime.fromisoformat(package["generated_at"].replace("Z", "+00:00"))).total_seconds() / 3600
    if age_h > 4:
        print(f"::error::Forecast package is {age_h:.1f} hours old. The current outlook was left unchanged.", flush=True)
        return 1

    for_date = wear_date(edition, now)
    locations = package.get("locations") or {}
    keys = [k for k in locations if k not in (package.get("unavailable") or {})]
    written = {}
    for i in range(0, len(keys), BATCH):
        batch_keys = keys[i:i + BATCH]
        items = [compact_location(k, locations[k], package, for_date) for k in batch_keys]
        batch = write_batch(items, edition, for_date)
        if not batch:
            print("::error::Gemini did not return a complete outlook batch. The current outlook was left unchanged.", flush=True)
            return 1
        written.update(batch)
        time.sleep(1.5)

    failed = [key for key in keys if not outlook_ok(written.get(key) or {})]
    if failed:
        print(f"Regenerating {len(failed)} outlooks that failed plain-text validation.", flush=True)
        for i in range(0, len(failed), BATCH):
            batch_keys = failed[i:i + BATCH]
            items = [compact_location(k, locations[k], package, for_date) for k in batch_keys]
            written.update(write_batch(items, edition, for_date))
            time.sleep(1.5)

    outlooks = {}
    kept = []
    for key in keys:
        raw = written.get(key) if outlook_ok(written.get(key) or {}) else None
        entry = merge_entry(key, raw, locations[key], for_date, previous, now)
        if not entry:
            print(f"::error::No usable outlook for {key}. The current outlook was left unchanged.", flush=True)
            return 1
        if entry.get("generated_at") != iso(now):
            kept.append(key)
        outlooks[key] = entry
    if kept:
        print("Kept the previous outlook for: " + ", ".join(kept), flush=True)

    OUT.parent.mkdir(exist_ok=True)
    payload = {
        "schema_version": 1,
        "generated_at": iso(now),
        "forecast_package_generated_at": package.get("generated_at"),
        "edition": edition,
        "writer": "gemini-auto",
        "outlooks": outlooks,
    }
    OUT.write_text(json.dumps(payload, indent=1) + "\n")
    print(f"Wrote {len(outlooks)}/{len(keys)} {edition} outlooks to {OUT.relative_to(ROOT)}")
    return 0


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--force", action="store_true")
    parser.add_argument("--edition", choices=["morning", "afternoon"])
    args = parser.parse_args()
    force = args.force or os.environ.get("GITHUB_EVENT_NAME") == "workflow_dispatch"
    sys.exit(publish(force=force, forced_edition=args.edition))


if __name__ == "__main__":
    main()
