#!/usr/bin/env python3
"""Score the Lab's working hypotheses from the package's numbers (docs/LAB.md). Standard library only.

A hypothesis carries tests, so its status is worked out here and never by the writer:
  {"metric": "bay_ivt", "from": utc, "to": utc, "stat": "max" | "min" | "mean", "supports": [">=", 600], "opposes": ["<", 400]}

While its window is open, both models' forecasts are read. After it closes, the GFS analyses decide and the verdict is final.
  supported     open: both models now meet every test.   closed: the analyses did.
  weakened      the models have moved against it since the last look, and have not come back.
  contradicted  open: both models oppose a test.         closed: the analyses opposed one.
  unresolved    anything else, including too few analyses to judge.
"""
from datetime import datetime, timedelta

OPS = {">=": lambda a, b: a >= b, "<=": lambda a, b: a <= b, ">": lambda a, b: a > b, "<": lambda a, b: a < b}
STATS = {"max": max, "min": min, "mean": lambda v: sum(v) / len(v)}
STATUSES = ("supported", "weakened", "contradicted", "unresolved")


def when(s):
    return datetime.fromisoformat(s.replace("Z", "+00:00"))


def reading(test, series):
    """(value, supports | opposes | neutral) or None when the window is not fully covered."""
    a, b = when(test["from"]), when(test["to"])
    n = int((b - a).total_seconds() // 21600) + 1
    v = [x for t, x in (series.get(test["metric"]) or {}).items() if a <= when(t) <= b and x is not None]
    if len(v) < max(1, n - 1):
        return None
    x = STATS[test["stat"]](v)
    return round(x, 2), "supports" if OPS[test["supports"][0]](x, test["supports"][1]) else "opposes" if OPS[test["opposes"][0]](x, test["opposes"][1]) else "neutral"


def verdicts(h, series):
    """One source's view of a hypothesis: supports only if every test does, opposes if any test does."""
    r = [reading(t, series) for t in h["tests"]]
    if any(x is None for x in r):
        return None, r
    k = [x[1] for x in r]
    return ("opposes" if "opposes" in k else "supports" if set(k) == {"supports"} else "neutral"), r


def assess(h, pkg):
    """{status, basis, settled, readings} for one hypothesis against one package."""
    now, end = when(pkg["generated_at"]), max(when(t["to"]) for t in h["tests"])
    if now > end:
        v, r = verdicts(h, pkg["gfs_analyses"])
        if v:
            return {"status": {"supports": "supported", "opposes": "contradicted"}.get(v, "unresolved"), "basis": "GFS analyses", "settled": True, "readings": {"analysis": r}}
        # Give the last analyses two days to arrive.
        return {"status": "unresolved", "basis": "not enough analyses", "settled": now > end + timedelta(hours=48), "readings": {}}
    views, reads = {}, {}
    for m in ("GFS", "ECMWF"):
        # Hours already past come from the analyses; the rest is forecast.
        s = {k: {**{t: x for t, x in pkg["gfs_analyses"].get(k, {}).items() if when(t) < now}, **v} for k, v in (pkg["model_series"].get(m) or {}).items()}
        v, r = verdicts(h, s)
        if v:
            views[m], reads[m] = v, r
    # How far each model moved since the last look: supports 1, neutral 0, opposes -1.
    rank, before = {"supports": 1, "neutral": 0, "opposes": -1}, (h.get("history") or [{}])[-1].get("views") or {}
    moved = [rank[v] - rank[before[m]] for m, v in views.items() if m in before]
    vals = list(views.values())
    if len(vals) == 2 and set(vals) == {"opposes"}:
        status = "contradicted"
    elif len(vals) == 2 and set(vals) == {"supports"}:
        status = "supported"
    elif min(moved, default=0) < 0 and sum(moved) < 0 or h.get("status") == "weakened" and sum(moved) <= 0:
        status = "weakened"
    else:
        status = "unresolved"
    return {"status": status, "basis": "forecasts", "settled": False, "views": views, "readings": reads}


def problems(h, pkg):
    """What is wrong with a new hypothesis' tests."""
    bad, now = [], when(pkg["generated_at"])
    if not 1 <= len(h.get("tests") or []) <= 3:
        return ["needs 1 to 3 tests"]
    for t in h["tests"]:
        try:
            if t["metric"] not in pkg["model_series"]["GFS"]:
                bad.append(f"{t['metric']} is not a measured quantity")
            elif t["stat"] not in STATS or when(t["to"]) < when(t["from"]) or when(t["from"]).hour % 6 or when(t["to"]).hour % 6:
                bad.append("a test has a bad window or stat")
            elif when(t["to"]) < now + timedelta(hours=12):
                bad.append("a test is already over, or nearly")
            else:
                (a, x), (b, y) = t["supports"], t["opposes"]
                if a[0] == b[0] or (x < y if a[0] == ">" else x > y):
                    bad.append("a test can be supported and opposed at once")
                elif reading(t, pkg["model_series"]["GFS"]) is None:
                    bad.append("a test's window is beyond the data")
        except (KeyError, TypeError, ValueError, IndexError):
            bad.append("a test is malformed")
    if not bad:
        a = assess({**h, "history": []}, pkg)
        if a["status"] in ("supported", "contradicted"):
            bad.append(f"is not an open question: both models already {'support' if a['status'] == 'supported' else 'oppose'} it")
    return bad


def update(archive, pkg, new=None):
    """The archive after one cycle: every unsettled hypothesis reassessed, a new one added. Nothing is ever removed."""
    items = [dict(h) for h in (archive or {}).get("items", [])]
    if new and new["id"] not in [h["id"] for h in items]:
        items.append({**new, "created_at": pkg["generated_at"], "history": []})
    for h in items:
        if h.get("settled") or (h["history"] and h["history"][-1]["package_id"] == pkg["package_id"]):
            continue
        a = assess(h, pkg)
        h.update({k: a[k] for k in ("status", "basis", "settled")})
        h["history"] = h["history"] + [{"at": pkg["generated_at"], "package_id": pkg["package_id"], "gfs_run": pkg["gfs_run"], "ecmwf_run": pkg["model_series"].get("ecmwf_run"), "status": a["status"], "views": a.get("views", {}), "readings": a["readings"]}]
    return {"schema_version": 1, "updated_at": pkg["generated_at"], "items": items}


if __name__ == "__main__":
    import json
    import sys
    pkg, arc = (json.load(open(p)) for p in sys.argv[1:3])
    for h in arc["items"]:
        a = {k: h[k] for k in ("status", "basis", "settled")} if h.get("settled") else assess(h, pkg)
        print(h["id"], a["status"], f"({a['basis']}{', final' if a['settled'] else ''})", h["title"], a.get("readings", ""))
