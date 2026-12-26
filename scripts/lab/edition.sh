#!/usr/bin/env bash
# One edition of the Lab analyses (docs/LAB.md, "Writing an edition"):  edition.sh start | edition.sh publish
set -euo pipefail
cd "$(dirname "$0")/../.."
W="${LAB_EDITION_DIR:-${TMPDIR:-/tmp}/lab-edition}"
case "${1:-}" in
  start)
    git worktree remove --force "$W/site" 2>/dev/null || true
    rm -rf "$W"; mkdir -p "$W"; git worktree prune
    git fetch -q --depth 1 origin lab-data
    git show FETCH_HEAD:package.json > "$W/package.json"
    if git fetch -q origin lab-intelligence 2>/dev/null; then
      git worktree add -q --detach "$W/site" FETCH_HEAD
    elif [ -z "$(git ls-remote origin lab-intelligence)" ]; then
      git worktree add -q --detach "$W/site" && (cd "$W/site" && git checkout -q --orphan lab-intelligence-first && git rm -rfq .)
    else
      echo "could not read the lab-intelligence branch"; exit 1
    fi
    python3 - "$W" <<'P'
import json, sys
from datetime import datetime, timezone
from pathlib import Path
w = Path(sys.argv[1]); p = json.loads((w / "package.json").read_text())
age = (datetime.now(timezone.utc) - datetime.fromisoformat(p["gfs_run"].replace("Z", "+00:00"))).total_seconds() / 3600
f = w / "site/lab-intelligence.json"
print(f"package {p['package_id']}, written {p['generated_at']}, GFS run {p['gfs_run']} ({age:.0f} h old), quality {p['quality']['status']}")
if f.exists() and json.loads(f.read_text())["package_id"] == p["package_id"]: print("NOTHING NEW: this package is already published. Stop.")
elif age > 26: print("TOO OLD: do not write from this package. Stop and report it.")
P
    python3 scripts/lab/publish.py "$W/package.json" - "$W/site" --brief > "$W/brief.json"
    echo "read $W/brief.json, write $W/draft.json" ;;
  publish)
    python3 scripts/lab/publish.py "$W/package.json" "$W/draft.json" "$W/site"
    cd "$W/site"
    git add lab-intelligence.json hypotheses.json
    git -c user.name="Claude" -c user.email="noreply@anthropic.com" commit -q -m "Lab analyses $(date -u +%Y-%m-%dT%H:%MZ)" || { echo "no change"; exit 0; }
    for k in 1 2 3; do git push -q origin HEAD:refs/heads/lab-intelligence && echo "pushed to lab-intelligence" && exit 0; sleep $((k * 5)); done
    echo "PUSH FAILED"; exit 1 ;;
  *) echo "usage: edition.sh start | publish"; exit 2 ;;
esac
