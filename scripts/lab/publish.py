#!/usr/bin/env python3
"""Check new Lab analyses and put them, and the hypothesis archive, in a checkout of the lab-intelligence branch.

  python scripts/lab/publish.py package.json draft.json <dir> [--what-to-write]

--what-to-write lists the charts whose numbers changed since the last publication; only those need new text.
A chart that fails the checks is left out. If the synoptic discussion or the hypothesis fails, nothing is written and the last
good publication stays, with its own time on it. Standard library only.
"""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import check  # noqa: E402
import hypotheses as H  # noqa: E402


def carried(pkg, last):
    """Analyses still true: written earlier from the very same numbers."""
    return {k: a for k, a in ((last or {}).get("charts") or {}).items() if (c := pkg["charts"].get(k)) and c.get("write") and c["fingerprint"] == a.get("fingerprint")}


def merge(pkg, draft, last=None, archive=None):
    """(document, archive, problems). The document is None when it must not be published."""
    doc = {**draft, "charts": dict(draft.get("charts") or {})}
    found = check.check(pkg, doc, archive)
    for k in [k for k in found if k in doc["charts"]]:
        del doc["charts"][k]
    if {"file", "synoptic_intelligence", "working_hypothesis"} & set(found):
        return None, archive, found
    for k, a in doc["charts"].items():
        a.setdefault("generated_at", draft["generated_at"])
    doc["charts"] = {**carried(pkg, last), **doc["charts"]}
    h = draft["working_hypothesis"]
    arc = H.update(archive, pkg, h)
    live = next(x for x in arc["items"] if x["id"] == h["id"])
    doc["working_hypothesis"] = {**{k: h[k] for k in ("id", "title", "statement", "mechanism", "strengthen", "weaken", "tests")}, **{k: live[k] for k in ("created_at", "status", "basis", "settled")}}
    # The one before, with its verdict, so the page can say how the last idea fared.
    doc["earlier_hypotheses"] = [{k: x[k] for k in ("id", "title", "created_at", "status", "basis", "settled")} for x in reversed(arc["items"]) if x["id"] != h["id"]][:3]
    return doc, arc, found


def main():
    pkg, out = json.loads(Path(sys.argv[1]).read_text()), Path(sys.argv[3])
    load = lambda f: json.loads((out / f).read_text()) if (out / f).exists() else None
    last, archive = load("lab-intelligence.json"), load("hypotheses.json")
    if "--what-to-write" in sys.argv:
        same = carried(pkg, last)
        print(json.dumps({"write": [k for k, c in pkg["charts"].items() if c.get("write") and k not in same], "unchanged": list(same),
                          "hypotheses": [{"id": h["id"], "title": h["title"], **{k: v for k, v in H.assess(h, pkg).items()}} for h in (archive or {}).get("items", []) if not h.get("settled")]}, indent=1))
        return 0
    doc, arc, found = merge(pkg, json.loads(Path(sys.argv[2]).read_text()), last, archive)
    for k, v in found.items():
        for x in v:
            print(f"{k}: {x}")
    if not doc:
        print("not published")
        return 1
    out.mkdir(parents=True, exist_ok=True)
    for f, x in (("lab-intelligence.json", doc), ("hypotheses.json", arc)):
        (out / f).write_text(json.dumps(x, indent=1, ensure_ascii=False) + "\n")
    print("published", len(doc["charts"]), "charts;", doc["working_hypothesis"]["status"])
    return 0


if __name__ == "__main__":
    sys.exit(main())
