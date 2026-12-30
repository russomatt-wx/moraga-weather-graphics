#!/usr/bin/env python3
"""Restart the automatic outlook publisher when today's Pacific edition is missing.

GitHub often delays or drops the 6 AM / 4 PM crons. A later off-window run can
still succeed without writing a new outlook, so recovery is based on
public/auto-outlooks.json rather than the time of the last workflow run.
"""
from __future__ import annotations

import json
import os
import sys
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from publish_auto_outlooks import OUT, load_json, outlook_recovery_decision  # noqa: E402

WORKFLOW = "publish-auto-outlooks.yml"
UA = "DiabloWeatherLab-watchdog"


def github_headers(token: str) -> dict:
    return {
        "Authorization": "Bearer " + token,
        "Accept": "application/vnd.github+json",
        "User-Agent": UA,
    }


def list_runs(repo: str, token: str) -> list:
    url = f"https://api.github.com/repos/{repo}/actions/workflows/{WORKFLOW}/runs?per_page=10"
    req = urllib.request.Request(url, headers=github_headers(token))
    with urllib.request.urlopen(req, timeout=30) as response:
        return json.load(response).get("workflow_runs", [])


def dispatch(repo: str, token: str, edition: str) -> int:
    url = f"https://api.github.com/repos/{repo}/actions/workflows/{WORKFLOW}/dispatches"
    payload = json.dumps({"ref": "main", "inputs": {"edition": edition}}).encode()
    req = urllib.request.Request(
        url,
        data=payload,
        headers={**github_headers(token), "Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=30) as response:
        return response.status


def main() -> int:
    token = (os.environ.get("GH_TOKEN") or os.environ.get("GITHUB_TOKEN") or "").strip()
    repo = (os.environ.get("REPO") or os.environ.get("GITHUB_REPOSITORY") or "").strip()
    now = datetime.now(timezone.utc)
    previous = load_json(OUT, {}) or {}
    preview = outlook_recovery_decision(now, previous, [])
    if preview["needed"] is None:
        print("Automatic outlooks outside recovery hours;", preview["reason"])
        return 0
    if preview["reason"].endswith("already published"):
        print("Automatic outlooks current:", preview["reason"])
        return 0
    if not token or not repo:
        print("::warning::Missing GH_TOKEN or REPO; automatic outlook recovery unavailable")
        return 0

    try:
        runs = list_runs(repo, token)
    except (urllib.error.URLError, urllib.error.HTTPError, TimeoutError, json.JSONDecodeError, KeyError) as exc:
        print("::warning::Unable to list automatic outlook runs:", type(exc).__name__, exc)
        return 0

    decision = outlook_recovery_decision(now, previous, runs)
    print(
        "Automatic outlook recovery:",
        decision["reason"],
        f"(needed={decision['needed']}, published={decision['published']})",
    )
    if not decision["dispatch"]:
        return 0

    try:
        status = dispatch(repo, token, decision["edition"])
        print("::notice::Watchdog started overdue job", WORKFLOW, "edition", decision["edition"], "HTTP", status)
    except urllib.error.HTTPError as exc:
        print("::warning::Automatic outlook recovery dispatch rejected (HTTP", str(exc.code) + ")")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
