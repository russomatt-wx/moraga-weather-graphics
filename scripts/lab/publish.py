#!/usr/bin/env python3
"""Check new Lab analyses and put them, and the hypothesis archive, in a checkout of the lab-intelligence branch.

  python scripts/lab/publish.py package.json draft.json <dir>
  python scripts/lab/publish.py package.json - <dir> --brief     what the writer needs, and nothing else

--brief lists the charts whose numbers changed since the last publication (only those need new text), the open hypotheses
scored on the new data, and the rest of the package without its bulk.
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
        a.update({f: pkg["charts"][k][f] for f in ("title", "valid_local", "source_time") if pkg["charts"][k].get(f)})
    doc["charts"] = {**carried(pkg, last), **doc["charts"]}
    s = draft["synoptic_intelligence"]
    # One text of the whole, for readers of the older format.
    doc["synoptic_intelligence"] = {**s, "analysis": "\n\n".join([s["synopsis"], *(x["text"] for x in s["sections"])])}
    doc.update(gfs_run=pkg["gfs_run"], ecmwf_run=pkg["model_series"].get("ecmwf_run"))
    h = draft["working_hypothesis"]
    arc = H.update(archive, pkg, h)
    live = next(x for x in arc["items"] if x["id"] == h["id"])
    doc["working_hypothesis"] = {**{k: h[k] for k in ("id", "title", "statement", "mechanism", "strengthen", "weaken", "tests")}, **{k: live[k] for k in ("created_at", "status", "basis", "settled")}, "decided_at": max(t["to"] for t in h["tests"])}
    # The one before, with its verdict, so the page can say how the last idea fared.
    doc["earlier_hypotheses"] = [{k: x[k] for k in ("id", "title", "created_at", "status", "basis", "settled")} for x in reversed(arc["items"]) if x["id"] != h["id"]][:3]
    return doc, arc, found


def brief(pkg, last=None, archive=None):
    same = carried(pkg, last)
    slim = lambda r: {k: {a: b for a, b in x.items() if a != "by_run"} for k, x in r.items() if isinstance(x, dict)}
    skip = ("charts", "gfs_analyses", "run_to_run_by_day", "nws_discussion", "schema_version")
    fresh = {k: c for k, c in pkg["charts"].items() if c.get("write") and k not in same}
    return {"write": list(fresh), "unchanged": list(same), "previous_synoptic": (last or {}).get("synoptic_intelligence"),
            "hypotheses": [{**{k: h[k] for k in ("id", "title", "statement", "mechanism", "strengthen", "weaken", "tests")}, **H.assess(h, pkg)} for h in (archive or {}).get("items", []) if not h.get("settled")],
            "charts": {k: {**c, "run_to_run": slim(c.get("run_to_run") or {})} for k, c in fresh.items()},
            # The synoptic discussion still needs the rain and upper-air tables when their own text is unchanged.
            "tables": {k: pkg["charts"][k]["data"] for k in ("rain_14day", "upper_air_10day") if k in pkg["charts"] and k not in fresh},
            "run_to_run_by_day": {d: slim(x) for d, x in pkg.get("run_to_run_by_day", {}).items()}, **{k: v for k, v in pkg.items() if k not in skip}}


def main():
    pkg, out = json.loads(Path(sys.argv[1]).read_text()), Path(sys.argv[3])
    load = lambda f: json.loads((out / f).read_text()) if (out / f).exists() else None
    last, archive = load("lab-intelligence.json"), load("hypotheses.json")
    if "--brief" in sys.argv:
        print(json.dumps(brief(pkg, last, archive), separators=(",", ":"), ensure_ascii=False).replace('},"', '},\n"'))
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
