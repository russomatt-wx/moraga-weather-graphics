#!/usr/bin/env python3
"""Check Lab analyses against the package they were written from (docs/LAB.md). Standard library only.

  python scripts/lab/check.py package.json lab-intelligence.json

Prints each problem in plain words and exits 1 if there are any. Nothing that fails is ever shown on the site.
"""
import json
import re
import sys

DAYS = "Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday"
BANNED = [r"buckle up", r"mother nature", r"stay tuned", r"in store", r"brace (?:for|yourself)", r"wild ride", r"rollercoaster", r"dramatic", r"historic", r"unprecedented", r"monster", r"bomb cyclone", r"catastroph", r"\bas an ai\b",
          r"this (?:chart|map|image|graphic) (?:shows|displays|depicts|illustrates)", r"it(?:'s| is) (?:important|worth) (?:to note|noting)", r"confidence (?:is|remains) (?:high|low|moderate)", r"—"]
# (pattern, plain-words problem) for claims this package can never support.
NEVER = [(r"\b(?:unusual(?:ly)?|anomal\w+|record(?:-\w+)?|climatolog\w+|(?:above|below|near)[- ](?:normal|average)|for (?:late |early |mid-?)?(?:January|February|March|April|May|June|July|August|September|October|November|December))\b", "compares with climatology, which the package does not have"),
         (r"\b(?:GFS|ECMWF|European|GEFS|EPS|ICON|GEM|newest|latest)\b[^.]{0,60}\b(?:best|most accurate|more accurate|more reliable|superior|outperform\w*|should be trusted)\b", "calls one model better than another"),
         (r"\b(?:satellite|radar|water vapor imagery|infrared)\b", "describes imagery the package has no numbers for"),
         (r"\b(?:guarantee\w*|certain(?:ly)? (?:to|will)|will definitely|no doubt)\b", "states a forecast as certain")]
UNITS = [("dam", r"(?:dam|decameters?)\b"), ("kt", r"(?:kt|kts|knots?)\b"), ("c", r"(?:°\s?C\b|degrees C(?:elsius)?\b)"), ("f", r"(?:°\s?F\b|°(?!\s?[CNSEW])|degrees F(?:ahrenheit)?\b|degrees\b(?! (?:C|north|south|east|west)))"),
         ("mb", r"(?:mb|millibars?|hPa)\b"), ("in", r"(?:inch(?:es)?|in\.|″)"), ("pct", r"(?:%|percent\b)"), ("miles", r"miles?\b"), ("hours", r"hours?\b"), ("ivt", r"(?:kg|units)\b")]
TOL = {"dam": 1, "kt": 4, "c": 0.6, "f": 1.1, "mb": 1, "in": 0.06, "pct": 2, "hours": 1}
LEVELS = {1000, 925, 850, 700, 500, 300}
NUM = r"(?<![\w.])([-−]?\d[\d,]*(?:\.\d+)?)"


def unit_of(path):
    key, full = path[-1], "/".join(map(str, path))
    for unit, pat in (("miles", r"miles"), ("hours", r"hours"), ("pct", r"pct"), ("ivt", r"ivt"), ("dam", r"dam|height"), ("kt", r"_kt|jet"), ("in", r"pwat|inches|_in\b"), ("mb", r"/mb|_mb|mslp|pressure"), ("c", r"temp_c|850_c|t850"), ("f", r"_f\b")):
        if re.search(pat, key) or re.search(pat, full):
            return unit
    return None


def pools(node, path=(), out=None):
    """Every number in a piece of the package, by unit. Distances written in words count too."""
    out = {} if out is None else out
    if isinstance(node, dict):
        for k, v in node.items():
            if k not in ("lat", "lon", "core_latitude_at_130w"):
                pools(v, path + (str(k),), out)
    elif isinstance(node, list):
        for v in node:
            pools(v, path, out)
    elif isinstance(node, bool) or node is None:
        pass
    elif isinstance(node, (int, float)):
        u = unit_of(path) if path else None
        if u:
            out.setdefault(u, set()).add(float(node))
    elif isinstance(node, str) and path and path[-1] == "where":
        for m in re.findall(r"(\d+) miles", node):
            out.setdefault("miles", set()).add(float(m))
    return out


def gaps(node, out=None):
    """Differences between two places on one map ("6 mb higher than Eureka"), by unit."""
    out = {} if out is None else out
    for k, v in (node.items() if isinstance(node, dict) else ()):
        u = {"mb": "mb", "temp_c": "c", "height_dam": "dam", "thickness_dam": "dam", "inches": "in"}.get(k)
        if u and isinstance(v, dict) and all(isinstance(x, (int, float)) for x in v.values()):
            out.setdefault(u, set()).update(abs(a - b) for a in v.values() for b in v.values())
        else:
            gaps(v, out)
    return out


def number_problems(text, pool, between=None):
    bad = []
    for s in re.split(r"(?<=[.!?])\s+", text):
        for unit, pat in UNITS:
            for m in re.finditer(NUM + r"(?:\s*(?:to|and|-|–)\s*" + NUM[NUM.index("("):].replace("(?<![\\w.])", "") + r")?\s*-?" + pat, s):
                for g in (m.group(1), m.group(2)):
                    if not g:
                        continue
                    v = float(g.replace(",", "").replace("−", "-"))
                    if unit == "mb" and v in LEVELS:
                        continue
                    have = pool.get(unit, set())
                    tol = TOL.get(unit, max(25, 0.12 * abs(v)) if unit == "miles" else max(15, 0.05 * abs(v)))
                    # Changes are stored signed and written as amounts ("fell 6 dam"); a written minus sign must be real.
                    if re.match(r"\s*(?:higher|lower|warmer|colder|cooler|more|less|drier)\b[^.]*\bthan\b", s[m.end():]) and any(abs(h - abs(v)) <= tol for h in (between or {}).get(unit, ())):
                        continue
                    if not any(abs(h - v) <= tol or (v >= 0 and unit != "c" and abs(abs(h) - v) <= tol) for h in have):
                        bad.append(f'{m.group(0).strip()} is not in the data for this section')
        # A moisture transport figure without its unit.
        if re.search(r"\bIVT\b|(?:moisture|vapor) transport", s):
            rest = s
            for _, pat in UNITS:
                rest = re.sub(NUM + r"\s*-?" + pat, " ", rest)
            for g in re.findall(NUM + r"(?!\s*(?:AM|PM|Z\b|mb))", rest):
                v = float(g.replace(",", ""))
                if v >= 100 and v not in LEVELS and not any(abs(h - v) <= max(15, 0.05 * v) for h in pool.get("ivt", set())):
                    bad.append(f"moisture transport of {g} is not in the data for this section")
    return bad


def claim_problems(text, runs, river):
    bad = [f'uses "{m.group(0)}"' for p in BANNED if (m := re.search(p, text, re.I))]
    bad += [f'{why} ("{m.group(0)}")' for p, why in NEVER if (m := re.search(p, text, re.I))]
    if not river and re.search(r"atmospheric river|\bAR\b", text, re.I if "atmospheric river" in text.lower() else 0):
        bad.append("calls this an atmospheric river, which the plume's length, shape and duration do not support")
    if re.search(r"\b(?:trend(?:ed|ing|s)?|consistently|run after run|successive runs|each (?:new )?run|steadily)\b[^.]*", text, re.I) and re.search(r"\bruns?\b|\bcycles?\b|\btrend", text, re.I):
        if not any(isinstance(x, dict) and x.get("sustained_trend") for x in runs):
            bad.append("claims a trend between model runs that the run history does not show")
    for s in re.split(r"(?<=[.!?])\s+", text):
        if re.search(r"precipitable water", s, re.I) and re.search(r"\b(?:means|so|guarantee\w*|will (?:bring|produce|fall as))\b[^.]*\brain", s, re.I):
            bad.append("treats precipitable water as rain")
        if re.search(r"850[- ]?(?:mb|hPa|millibar)", s) and re.search(r"\b(?:highs?|lows?|afternoon temperatures?|surface temperatures?)\b[^.]*\d", s):
            bad.append("turns an 850 mb temperature into a surface temperature")
    return bad


def words(t):
    return len(str(t or "").split())


def check(pkg, doc):
    """{section: [problems]}; sections without problems are left out."""
    out, add = {}, lambda k, p: out.setdefault(k, []).extend([p] if isinstance(p, str) else p)
    if doc.get("schema_version") != 1:
        add("file", "schema_version must be 1")
    if doc.get("package_id") != pkg["package_id"]:
        add("file", "written from a different package")
    if not doc.get("generated_at"):
        add("file", "generated_at is missing")
    spells = pkg.get("moisture_episodes_norcal", [])
    river_any = any(x["atmospheric_river_wording_supported"] for x in spells)
    river_days = set()  # days inside a spell that qualifies
    for x in spells:
        if x["atmospheric_river_wording_supported"]:
            d = DAYS.split("|")
            i, n = d.index(x["start"].split()[0]), x["duration_hours"] // 24 + 2
            river_days |= {d[(i + k) % 7] for k in range(n) if k == 0 or d[(i + k) % 7] == x["end"].split()[0] or k < n - 1}
    for cid, a in (doc.get("charts") or {}).items():
        c = pkg["charts"].get(cid)
        if not c:
            add(cid, "is not a chart in the package")
            continue
        if not c.get("write"):
            add(cid, "should not be written: its valid time has passed or its data is old")
        for k in ("model_run", "valid_time"):
            if a.get(k) != c.get(k):
                add(cid, f"{k} is {a.get(k)}, but the chart's is {c.get(k)}")
        if a.get("fingerprint") != c["fingerprint"]:
            add(cid, "fingerprint does not match the chart's numbers")
        t = a.get("analysis") or ""
        if not 50 <= words(t) <= 110:
            add(cid, f"is {words(t)} words; 60 to 100 are wanted")
        pool = pools({k: c.get(k) for k in ("data", "run_to_run")}, (cid,))
        if cid.startswith("ivt"):
            pools(spells, ("ivt",), pool)
        v = c.get("valid_time")
        river = river_any and (not v or any(x["start_utc"] <= v <= x["end_utc"] and x["atmospheric_river_wording_supported"] for x in spells) or bool(set(re.findall(rf"\b({DAYS})\b", t)) & (river_days - {c["valid_local"].split()[0]})))
        p = number_problems(t, pool, gaps(c.get("data"))) + claim_problems(t, list(c.get("run_to_run", {}).values()), river)
        if v:
            named = set(re.findall(rf"\b({DAYS})\b", t)) - {c["valid_local"].split()[0]}
            if named and not cid.startswith("ivt"):
                p.append(f"names {', '.join(sorted(named))}, but this map is for {c['valid_local']}")
        if p:
            add(cid, p)
    s = doc.get("synoptic_intelligence") or {}
    t = s.get("analysis") or ""
    if not 140 <= words(t) <= 265:
        add("synoptic_intelligence", f"is {words(t)} words; 150 to 250 are wanted")
    if not 3 <= words(s.get("headline")) <= 14:
        add("synoptic_intelligence", "headline must be 3 to 14 words")
    unknown = [x for x in s.get("source_ids") or ["(none given)"] if x not in pkg["charts"]]
    if unknown:
        add("synoptic_intelligence", f"source_ids not in the package: {', '.join(unknown)}")
    pool = pools({k: v for k, v in pkg.items() if k not in ("moisture_episodes_norcal", "verification", "quality")})
    pools(spells, ("ivt",), pool)
    runs = [x for d in pkg.get("run_to_run_by_day", {}).values() for x in d.values()] + [x for c in pkg["charts"].values() for x in c.get("run_to_run", {}).values()]
    both = f"{s.get('headline') or ''}. {t}"
    p = number_problems(both, pool) + claim_problems(both, runs, river_any)
    if p:
        add("synoptic_intelligence", p)
    return out


if __name__ == "__main__":
    found = check(*(json.load(open(p)) for p in sys.argv[1:3]))
    for k, v in found.items():
        for x in v:
            print(f"{k}: {x}")
    print("OK" if not found else f"{sum(map(len, found.values()))} problems")
    sys.exit(bool(found))
