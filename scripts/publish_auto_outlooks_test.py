#!/usr/bin/env python3
"""Offline checks for the automatic outlook publisher. No network and no API key."""
from datetime import datetime, timezone
from zoneinfo import ZoneInfo

import json
import os
from publish_auto_outlooks import (
    attire_ok,
    attire_matches_weather,
    merge_entry,
    edition_for,
    gemini_key,
    model_chain,
    outlook_edition_current,
    outlook_ok,
    outlook_recovery_decision,
    plain_text,
    publish,
    published_today_edition,
    required_watchdog_edition,
    rule_attire,
    sanitize_outlook,
    wear_date,
)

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

    # Dec 31 evening regression: tomorrow's daily chance is 70%, yet the
    # waking-hour rain amount is light and the peak chance only 40%.
    showery = {
        "now_local": "2026-12-31T18:00",
        "days": [{"date": "2027-01-01", "when": "tomorrow", "rain_chance_pct": 70, "rain_in": 0.03}],
        "comfort": [{"date": "2027-01-01",
                     "morning": {"rain_chance_pct": 40, "rain_in": 0.02, "gust_mph": 24, "feels_like_f": [38, 40]},
                     "afternoon": {"rain_chance_pct": 30, "rain_in": 0, "gust_mph": 17, "feels_like_f": [42, 47]},
                     "evening": {"rain_chance_pct": 0, "rain_in": 0, "gust_mph": 14, "feels_like_f": [41, 42]}}]
    }
    light = rule_attire(showery, "2027-01-01")
    assert attire_ok(light, "2027-01-01")
    assert light["umbrella"]["use"] == "optional" and light["layers"]["icon"] == "rain-jacket"
    assert attire_matches_weather(light, showery, "2027-01-01")
    dry_advice = dict(attire, for_date="2027-01-01")
    assert attire_ok(dry_advice, "2027-01-01") and not attire_matches_weather(dry_advice, showery, "2027-01-01")
    assert not attire_matches_weather(dict(light, narrative="This is a dry day and you do not need rain gear. Wear a warm coat and closed shoes during the cooler hours this afternoon."), showery, "2027-01-01")
    showery["comfort"][0]["morning"]["gust_mph"] = 25
    assert rule_attire(showery, "2027-01-01")["umbrella"]["use"] == "too-windy"
    assert not attire_matches_weather(light, showery, "2027-01-01")
    # Morning edition: a wet earlier overnight period shouldn't force rain gear
    # when the remaining comfort periods are genuinely dry.
    earlier_rain = dict(dry, now_local="2026-12-29T06:15",
                        days=[{"date": "2026-12-29", "when": "today", "rain_chance_pct": 90, "rain_in": 0.3}])
    assert rule_attire(earlier_rain, "2026-12-29")["umbrella"]["use"] == "none"
    
    story = (
        "A High Wind Warning is active for Danville as the next storm arrives this afternoon. "
        "Rain will turn heavy by evening and the strongest gusts may bring down small branches.\n\n"
        "Midweek stays unsettled, with another round of showers and soggy ground across the neighborhood. "
        "A short break is possible later, but the hills will stay damp.\n\n"
        "The weekend brings one more wet system, so travel plans should leave extra time and avoid standing water. "
        "Keep checking local warnings through the weekend, because the ground will already be saturated."
    )
    assert outlook_ok({"headline": "A wet week settles in", "full_narrative": story})
    corrected = merge_entry("Moraga", {"headline": "A wet week settles in", "full_narrative": story, "attire": dry_advice},
                            showery, "2027-01-01", None, utc("2027-01-01T02:08:39"))
    assert corrected["attire"]["umbrella"]["use"] == "too-windy"
    assert corrected["full_narrative"] == story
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
    # Off-window skip after the morning edition must not publish, and must not
    # be treated as a successful afternoon edition.
    morning = {"generated_at": "2026-12-29T16:40:11Z", "edition": "morning"}
    assert edition_for(utc("2026-12-29T22:41:00"), morning) is None  # 2:41 PM PST
    # A missed 4 PM slot still publishes later the same afternoon, including
    # after 4:15 PM and through 11:59 PM Pacific, in both PST and PDT.
    assert edition_for(utc("2026-12-30T00:22:00"), morning) == "afternoon"  # 4:22 PM PST
    assert edition_for(utc("2026-07-29T23:22:00"), {"generated_at": "2026-07-29T13:40:11Z", "edition": "morning"}) == "afternoon"
    assert edition_for(utc("2026-12-30T07:30:00"), morning) == "afternoon"  # 11:30 PM PST
    assert edition_for(utc("2026-12-30T07:59:00"), morning) == "afternoon"  # 11:59 PM PST
    assert edition_for(utc("2026-07-30T06:59:00"), {"generated_at": "2026-07-29T13:40:11Z", "edition": "morning"}) == "afternoon"
    # Dispatch after 4:15 PM with afternoon missing writes the afternoon edition.
    assert edition_for(utc("2026-12-30T00:22:00"), morning, force=True) == "afternoon"
    assert edition_for(utc("2026-12-30T07:30:00"), morning, force=True, forced="afternoon") == "afternoon"
    # Already-published afternoon is left alone unless the run is forced.
    afternoon = {"generated_at": "2026-12-30T00:20:00Z", "edition": "afternoon"}
    assert edition_for(utc("2026-12-30T00:22:00"), afternoon) is None
    assert published_today_edition(morning, utc("2026-12-29T22:41:00")) == "morning"
    assert published_today_edition(morning, utc("2026-12-30T08:00:00")) is None  # next Pacific day

    # Watchdog windows: 6:15 AM until 4:15 PM needs morning; 4:15 PM-11:59 PM needs afternoon.
    assert required_watchdog_edition(utc("2026-12-29T14:14:00")) is None  # 6:14 AM PST
    assert required_watchdog_edition(utc("2026-12-29T14:15:00")) == "morning"  # 6:15 AM PST
    assert required_watchdog_edition(utc("2026-07-29T13:15:00")) == "morning"  # 6:15 AM PDT
    assert required_watchdog_edition(utc("2026-12-30T00:14:00")) == "morning"  # 4:14 PM PST
    assert required_watchdog_edition(utc("2026-12-30T00:15:00")) == "afternoon"  # 4:15 PM PST
    assert required_watchdog_edition(utc("2026-07-29T23:15:00")) == "afternoon"  # 4:15 PM PDT
    assert required_watchdog_edition(utc("2026-12-30T07:59:00")) == "afternoon"  # 11:59 PM PST
    assert required_watchdog_edition(utc("2026-12-30T08:00:00")) is None  # 12:00 AM PST
    assert outlook_edition_current(morning, utc("2026-12-29T20:00:00"))  # noon PST, morning is enough
    assert outlook_edition_current(afternoon, utc("2026-12-29T20:00:00"))
    assert not outlook_edition_current(morning, utc("2026-12-30T00:22:00"))
    assert outlook_edition_current(afternoon, utc("2026-12-30T00:22:00"))

    skip_run = {
        "created_at": "2026-12-29T22:41:05Z",
        "status": "completed",
        "conclusion": "success",
    }
    missed = outlook_recovery_decision(utc("2026-12-30T00:22:00"), morning, [skip_run])
    assert missed["dispatch"] is True and missed["edition"] == "afternoon"
    current = outlook_recovery_decision(utc("2026-12-29T20:00:00"), morning, [skip_run])
    assert current["dispatch"] is False
    already = outlook_recovery_decision(utc("2026-12-30T00:22:00"), afternoon, [skip_run])
    assert already["dispatch"] is False
    overnight = outlook_recovery_decision(utc("2026-12-29T10:00:00"), morning, [])
    assert overnight["dispatch"] is False
    busy = outlook_recovery_decision(
        utc("2026-12-30T00:22:00"),
        morning,
        [{"created_at": "2026-12-30T00:20:00Z", "status": "in_progress"}],
    )
    assert busy["dispatch"] is False
    cooling = outlook_recovery_decision(
        utc("2026-12-30T00:22:00"),
        morning,
        [{"created_at": "2026-12-30T00:10:00Z", "status": "completed", "conclusion": "success"}],
    )
    assert cooling["dispatch"] is False
    cooled = outlook_recovery_decision(
        utc("2026-12-30T00:40:00"),
        morning,
        [{"created_at": "2026-12-30T00:10:00Z", "status": "completed", "conclusion": "failure"}],
    )
    assert cooled["dispatch"] is True and cooled["edition"] == "afternoon"
    morning_missing = outlook_recovery_decision(utc("2026-12-29T14:20:00"), None, [])
    assert morning_missing["dispatch"] is True and morning_missing["edition"] == "morning"
    pdt_afternoon = outlook_recovery_decision(
        utc("2026-07-29T23:22:00"),
        {"generated_at": "2026-07-29T13:40:11Z", "edition": "morning"},
        [{"created_at": "2026-07-29T21:41:05Z", "status": "completed", "conclusion": "success"}],
    )
    assert pdt_afternoon["dispatch"] is True and pdt_afternoon["edition"] == "afternoon"
    recent_pdt = outlook_recovery_decision(
        utc("2026-07-29T23:22:00"),
        {"generated_at": "2026-07-29T13:40:11Z", "edition": "morning"},
        [{"created_at": "2026-07-29T23:10:00Z", "status": "completed", "conclusion": "success"}],
    )
    assert recent_pdt["dispatch"] is False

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
        morning_file = json.dumps({"generated_at": "2026-12-29T16:40:11Z", "edition": "morning"}) + "\n"
        OUT.write_text(morning_file)
        # Off-window skip stays a no-op; a 4:22 PM recovery run tries to publish afternoon.
        assert publish(now=utc("2026-12-29T22:41:00")) == 0
        assert publish(now=utc("2026-12-30T00:22:00")) == 1
        assert publish(force=True, now=utc("2026-12-30T00:22:00")) == 1
        assert OUT.read_text() == morning_file
    finally:
        if before is None:
            if OUT.exists():
                OUT.unlink()
        else:
            OUT.write_text(before)
        if previous is None:
            os.environ.pop("GEMINI_API_KEY", None)
        else:
            os.environ["GEMINI_API_KEY"] = previous
    print("ok")


if __name__ == "__main__":
    main()
