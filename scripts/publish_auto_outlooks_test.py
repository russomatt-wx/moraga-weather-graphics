#!/usr/bin/env python3
"""Offline checks for the automatic outlook publisher. No network and no API key."""
from datetime import datetime, timezone
from zoneinfo import ZoneInfo

import os
from publish_auto_outlooks import attire_ok, edition_for, gemini_key, model_chain, outlook_ok, plain_text, publish, rule_attire, sanitize_outlook, wear_date

PT = ZoneInfo("America/Los_Angeles")


def utc(stamp: str) -> datetime:
    return datetime.fromisoformat(stamp).replace(tzinfo=timezone.utc)


def main():
    # 6:00 AM PST is 14:00 UTC; 6:00 AM PDT is 13:00 UTC.
    assert edition_for(utc("2026-12-29T14:05:00"), None) == "morning"
    assert edition_for(utc("2026-07-29T13:05:00"), None) == "morning"
    # 4:00 PM PST is 00:00 UTC next day; 4:00 PM PDT is 23:00 UTC.
    assert edition_for(utc("2026-12-30T00:05:00"), None) == "afternoon"
    assert edition_for(utc("2026-07-29T23:05:00"), None) == "afternoon"
    # A late morning cron still publishes if that edition is missing.
    assert edition_for(utc("2026-12-29T19:00:00"), None) == "morning"  # 11:00 AM PST
    # Already published this morning: skip.
    prev = {"generated_at": "2026-12-29T14:10:00Z", "edition": "morning"}
    assert edition_for(utc("2026-12-29T16:00:00"), prev) is None
    # Overnight: do nothing.
    assert edition_for(utc("2026-12-29T10:00:00"), None) is None  # 2:00 AM PST
    # Manual dispatch can force an edition.
    assert edition_for(utc("2026-12-29T10:00:00"), None, force=True, forced="morning") == "morning"

    morning = datetime(2026, 12, 29, 6, 0, tzinfo=PT).astimezone(timezone.utc)
    afternoon = datetime(2026, 12, 29, 16, 0, tzinfo=PT).astimezone(timezone.utc)
    assert wear_date("morning", morning) == "2026-12-29"
    assert wear_date("afternoon", afternoon) == "2026-12-30"

    wet = {
        "comfort": [{
            "date": "2026-12-29",
            "uv_index_max": 1,
            "morning": {"rain_in": 0.4, "rain_chance_pct": 90, "gust_mph": 32, "feels_like_f": [44, 46]},
            "afternoon": {"rain_in": 0.3, "rain_chance_pct": 80, "gust_mph": 28, "feels_like_f": [46, 48]},
        }]
    }
    attire = rule_attire(wet, "2026-12-29")
    assert attire_ok(attire, "2026-12-29")
    assert attire["umbrella"]["use"] == "too-windy"
    assert attire["layers"]["icon"] == "rain-jacket"

    dry = {
        "comfort": [{
            "date": "2026-12-29",
            "uv_index_max": 4,
            "morning": {"rain_in": 0, "rain_chance_pct": 0, "gust_mph": 8, "feels_like_f": [48, 52]},
            "afternoon": {"rain_in": 0, "rain_chance_pct": 5, "gust_mph": 10, "feels_like_f": [58, 62]},
        }]
    }
    attire = rule_attire(dry, "2026-12-29")
    assert attire_ok(attire, "2026-12-29")
    assert attire["umbrella"]["use"] == "none"

    story = (
        "A High Wind Warning is active for Danville as the next storm arrives this afternoon. "
        "Rain will turn heavy by evening and the strongest gusts may bring down small branches.\n\n"
        "Midweek stays unsettled, with another round of showers and soggy ground across the neighborhood. "
        "A short break is possible later, but the hills will stay damp.\n\n"
        "The weekend brings one more wet system, so travel plans should leave extra time and avoid standing water. "
        "Keep checking local warnings through the weekend, because the ground will already be saturated."
    )
    assert outlook_ok({"headline": "A wet week settles in", "full_narrative": story})
    assert not outlook_ok({"headline": "Too short", "full_narrative": "Rain."})
    dirty = story.replace("\n\nMidweek", "\n<div></div>\nMidweek")
    cleaned = sanitize_outlook({"headline": "Storms **ahead**", "full_narrative": "```\n" + dirty + "\n```"})
    assert "<" not in cleaned["full_narrative"] and "div" not in cleaned["full_narrative"]
    assert cleaned["headline"] == "Storms ahead"
    assert cleaned["full_narrative"].count("\n\n") == 2
    assert outlook_ok(cleaned)
    assert not outlook_ok({"headline": "Storms ahead", "full_narrative": dirty})
    assert plain_text("Rain <b>soon</b>.", paragraphs=False) == "Rain soon."
    chain = model_chain()
    assert chain[0]
    assert len(chain) == len(set(chain))
    assert any("flash" in name for name in chain[1:])
    # A later morning catch-up still publishes if the 6 AM edition never landed.
    assert edition_for(utc("2026-12-29T16:15:00"), None) == "morning"  # 8:15 AM PST

    previous = os.environ.get("GEMINI_API_KEY")
    try:
        os.environ["GEMINI_API_KEY"] = "   "
        assert gemini_key() == ""
        before = None
        from publish_auto_outlooks import OUT
        if OUT.exists():
            before = OUT.read_text()
        code = publish(force=True, forced_edition="morning", now=utc("2026-12-29T14:05:00"))
        assert code == 1
        if before is not None:
            assert OUT.read_text() == before
    finally:
        if previous is None:
            os.environ.pop("GEMINI_API_KEY", None)
        else:
            os.environ["GEMINI_API_KEY"] = previous
    print("ok")


if __name__ == "__main__":
    main()
