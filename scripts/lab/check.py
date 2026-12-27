#!/usr/bin/env python3
"""Check Lab analyses against the package they were written from (docs/LAB.md). Standard library only.

  python scripts/lab/check.py package.json lab-intelligence.json [hypotheses.json]

Prints each problem in plain words and exits 1 if there are any. Nothing that fails is ever shown on the site.
"""
import json
import re
import sys
from datetime import timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

sys.path.insert(0, str(Path(__file__).resolve().parent))
import hypotheses as H  # noqa: E402

DAYS = "Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday"
BANNED = [r"buckle up", r"mother nature", r"stay tuned", r"in store", r"brace (?:for|yourself)", r"wild ride", r"rollercoaster", r"dramatic", r"historic", r"unprecedented", r"monster", r"bomb cyclone", r"catastroph", r"\bas an ai\b", r"umbrella", r"soggy", r"\bnasty\b",
          r"this (?:chart|map|image|graphic) (?:shows|displays|depicts|illustrates)", r"it(?:'s| is) (?:important|worth) (?:to note|noting)", r"confidence (?:is|remains) (?:high|low|moderate)", r"—"]
# (pattern, plain-words problem) for claims this package can never support.
NEVER = [(r"\b(?:unusual(?:ly)?|anomal\w+|record(?:-\w+)?|climatolog\w+|(?:above|below|near)[- ](?:normal|average)|for (?:late |early |mid-?)?(?:January|February|March|April|May|June|July|August|September|October|November|December))\b", "compares with climatology, which the package does not have"),
         (r"\b(?:GFS|ECMWF|European|GEFS|EPS|ICON|GEM|newest|latest)\b[^.]{0,60}\b(?:best|most accurate|more accurate|more reliable|superior|outperform\w*|should be trusted)\b", "calls one model better than another"),
         (r"\bruns?\b[^.]{0,80}\b(?:confirm\w*|prove\w*|verif\w+|independent\w*)", "treats one model repeating itself as independent evidence"),
         (r"\b(?:satellite|radar|water vapor imagery|infrared)\b", "describes imagery the package has no numbers for"),
         (r"\b(?:guarantee\w*|certain(?:ly)? (?:to|will)|will definitely|no doubt)\b", "states a forecast as certain")]
UNITS = [("dam", r"(?:dam|decameters?)\b"), ("kt", r"(?:kt|kts|knots?)\b"), ("c", r"(?:°\s?C\b|degrees C(?:elsius)?\b)"), ("f", r"(?:°\s?F\b|°(?!\s?[CNSEW])|degrees F(?:ahrenheit)?\b|degrees\b(?! (?:C|north|south|east|west)))"),
         ("mb", r"(?:mb|millibars?|hPa)\b"), ("in", r"(?:inch(?:es)?|in\.|″)"), ("pct", r"(?:%|percent\b)"), ("ft", r"(?:feet|foot|ft)\b"), ("lat", r"(?:°\s?N\b|degrees north\b)"), ("miles", r"miles?\b"), ("hours", r"hours?\b"), ("ivt", r"kg\b")]
TOL = {"dam": 1, "kt": 4, "c": 0.6, "f": 1.1, "mb": 1, "pct": 2, "hours": 1, "ft": 600, "lat": 1}
LEVELS = {1000, 925, 850, 700, 500, 300}
IVT_UNIT = r"kg\s?(?:/m/s|m⁻¹\s?s⁻¹)"
# A process may be named only where the drivers show it, and only for the time being discussed.
PROCESS = [(r"warm(?:[- ]air)?[- ]advection", ["warm_advection"]), (r"cold(?:[- ]air)?[- ]advection", ["cold_advection"]), (r"\b(?:large-scale|synoptic|dynamic(?:al)?|broad) (?:lift|ascent)|rising motion|\bascent\b", ["ascent"]),
           (r"\bsubsid\w+|sinking (?:air|motion)", ["subsidence"]), (r"(?:upper-level|jet-level) divergence|divergence aloft|\bdiffluen\w+", ["divergence_aloft"]), (r"convergence aloft", ["convergence_aloft"]),
           (r"vorticity advection", ["positive_vorticity_advection"]), (r"\bupslope\b|\borographic\w*", ["upslope_flow"]), (r"\bdownslope\b|offshore flow", ["downslope_flow"]),
           (r"\binversion\b|marine layer|\bstratus\b|valley fog|tule fog", ["inversion", "valley_inversion"]), (r"\binstability\b|\bunstable\b|\bconvecti\w+", ["instability"])]
HEDGED = r"\b(?:no|not|without|little|weak\w*|lack\w*|rather than|never|absent|instead of)\b"
TOPICS = [(r"\bplume|moisture|\bIVT\b|vapor", ["bay_ivt", "norcal_coast_max_ivt", "plume_latitude_at_coast"]), (r"\bheights?\b|\btrough|\bridge|500 mb|upper-air pattern", ["bay_height_dam"]), (r"\bjet\b", ["california_jet_kt"]), (r"pressure|surface low", ["bay_pressure_mb"]), (r"850 mb|temperature", ["bay_temp850_c"])]
FORWARD = r"\b(?:by|until|toward|ahead|later|next|before|after|into|on|from|through|follow\w*|return\w*|arriv\w*|begin\w*)\b"
PT = ZoneInfo("America/Los_Angeles")
NUM = r"(?<![\w.])([-−]?\d[\d,]*(?:\.\d+)?)"


def unit_of(path):
    key, full = path[-1], "/".join(map(str, path))
    for unit, pat in (("ft", r"_ft\b"), ("lat", r"latitude"), ("miles", r"miles"), ("hours", r"hours"), ("pct", r"pct"), ("ivt", r"ivt"), ("dam", r"dam|height"), ("kt", r"_kt|jet"), ("in", r"pwat|inches|_in\b"), ("mb", r"/mb|_mb|mslp|pressure"), ("c", r"temp_c|850_c|t850"), ("f", r"_f\b")):
        if re.search(pat, key) or re.search(pat, full):
            return unit
    return None


def pools(node, path=(), out=None):
    """Every number in a piece of the package, by unit. Distances written in words count too."""
    out = {} if out is None else out
    if isinstance(node, dict):
        for k, v in node.items():
            if k not in ("lat", "lon", "core_latitude_at_130w", "coast_axis_lat", "active", "utc"):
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


def sentences(text):
    return [s for s in re.split(r"(?<=[.!?])\s+", text) if s]


def days_in(s):
    return set(re.findall(rf"\b({DAYS})\b", s))


def local(u):
    return H.when(u).astimezone(PT)


def day_rows(pkg, days):
    """Everything in the package that belongs to these days."""
    hit = lambda u: f"{local(u):%A}" in days
    named = lambda k: k.split()[0] in days or any(d.startswith(k.split()[0]) for d in days)
    x = {"timeline": [r for r in pkg.get("bay_area_timeline", []) if hit(r["utc"])], "drivers": [r for r in pkg.get("drivers", {}).values() if hit(r["utc"])], "gefs": {k: v for k, v in pkg.get("gefs_bay_area", {}).items() if hit(k)},
         "runs": {k: v for k, v in pkg.get("run_to_run_by_day", {}).items() if named(k)}, "rain_chances": {k: v for k, v in pkg.get("rain_chances_moraga", {}).items() if named(k)},
         "series": {m: {n: [v for k, v in t.items() if hit(k)] for n, t in pkg["model_series"][m].items()} for m in ("GFS", "ECMWF")}}
    for c in ("rain_14day", "ensemble_temperature", "upper_air_10day"):
        d = pkg["charts"].get(c, {}).get("data", {})
        x[c] = [{k: v for k, v in part.items() if named(k)} for part in ([d] if c != "ensemble_temperature" else d.values())]
    x["lows"] = [[v for k, v in t.items() if k.split()[0] in days] for t in pkg.get("surface_lows_near_coast", {}).values()]
    x["gradients"] = {k: v["data"] for k, v in pkg["charts"].items() if k.startswith("gradient")}
    x["ivt"] = [e for e in pkg.get("moisture_episodes_norcal", []) + pkg.get("moisture_episodes_norcal_ecmwf", []) if days & span(e)]
    x["maps"] = [c["data"] for c in pkg["charts"].values() if c.get("valid_time") and hit(c["valid_time"])]
    return x


def span(e):
    a, b = local(e["start_utc"]), local(e["end_utc"])
    return {f"{a + timedelta(days=k):%A}" for k in range((b.date() - a.date()).days + 1)}


def scoped_numbers(pkg, text, base, between=None):
    """Each sentence is checked against the days it names, or against `base` when it names none."""
    bad = []
    for s in sentences(text):
        d = days_in(s)
        pool = {k: set(v) for k, v in base.items()} if not d or between is not None else {}
        if d:
            pools(day_rows(pkg, d), ("x",), pool)
        bad += number_problems(s, pool, between)
    return bad


def style_problems(text, most):
    """Too many figures, more precision than the forecast has, or a list of places in place of an explanation."""
    bad, count = [], 0
    for s in sentences(text):
        figures = 0
        for unit, pat in UNITS:
            for m in re.finditer(NUM + r"\s*-?" + pat, s):
                v = m.group(1)
                if unit == "mb" and float(v.replace(",", "").replace("−", "-")) in LEVELS:
                    continue
                figures += unit != "hours"
                if "." in v and unit != "in":
                    bad.append(f"{m.group(0).strip()} is more precise than the forecast; round it")
                if unit == "in" and len(v.split(".")[-1]) > 2 and "." in v:
                    bad.append(f"{m.group(0).strip()} is more precise than the forecast; round it")
                if unit == "ivt" and float(v.replace(",", "")) % 10:
                    bad.append(f"{m.group(0).strip()}: round moisture transport to the nearest 10")
        count += figures
        places = len(re.findall(r"\b(?:Bay Area|North Coast|Eureka|Redding|Sacramento|Fresno|Tahoe|Los Angeles)\b", s))
        if places >= 3 and figures >= 3:
            bad.append("lists values by place instead of explaining them")
    if count > most:
        bad.append(f"has {count} figures; at most {most}")
    if re.search(r"\bIVT\b|(?:moisture|vapor) transport", text) and re.search(NUM + r"\s*units\b", text):
        bad.append("needs kg/m/s, not units")
    ivt = [m for s in sentences(text) if re.search(r"\bIVT\b|(?:moisture|vapor) transport", s) for m in re.findall(r"(?<![\w.])[1-9]\d{2,3}(?!\d| ?mb|-mb)\b", s)]
    if ivt and not re.search(IVT_UNIT, text):
        bad.append("gives moisture transport without its unit, kg/m/s")
    return bad


def physics_problems(pkg, text, valid=None):
    """Processes the drivers do not show, and agreement or disagreement between models the numbers do not show."""
    bad, rows, ser = [], list(pkg.get("drivers", {}).values()), pkg["model_series"]
    def inside(k, d):
        return f"{local(k):%A}" in d if d else not valid or abs(H.when(k) - H.when(valid)) <= timedelta(hours=6)

    for s in sentences(text):
        d = days_in(s)
        near = [x for x in rows if inside(x["utc"], d)]
        active = {a for x in near for a in x["active"]}
        for pat, names in PROCESS:
            m = re.search(pat, s, re.I)
            if m and not (active & set(names)) and not re.search(HEDGED, s, re.I):
                bad.append(f'names "{m.group(0)}", which the drivers do not show at that time')
        runs_only = re.search(r"\bruns?\b|\bcycles?\b", s) and not re.search(r"\bmodels\b|ECMWF|\bboth\b", s)
        agree = re.search(r"\b(?:agree(?!-)(?:s|d|ment)?|converge\w*|in step|same (?:solution|outcome|story))\b", s) and not re.search(r"\bdisagree|\bnot\b|\bno\b|\bbefore\b|\buntil\b|\bif\b|\bwould\b", s)
        apart = re.search(r"\b(?:disagree\w*|diverge(?!nce)\w*|split|part ways|differ(?:s|ed)?)\b", s)
        if not runs_only and (agree or apart) and re.search(r"\bmodels?\b|guidance|ECMWF|\bboth\b|independent", s) and not re.search(r"\brain\w*|amounts?|totals?|ensemble", s):
            if not ser.get("ECMWF"):
                bad.append("compares models, but there is no second model in the package")
                continue
            for m in next((m for pat, m in TOPICS if re.search(pat, s, re.I)), []):
                t = [abs(v - ser["ECMWF"][m][k]) >= ser["agree_within"][m] for k, v in ser["GFS"][m].items() if inside(k, d) and v is not None and ser["ECMWF"].get(m, {}).get(k) is not None]
                if agree and t and sum(t) > len(t) / 2:
                    bad.append(f"says the models agree, but {m} differs at most of those times")
                    break
            else:
                ms = next((m for pat, m in TOPICS if re.search(pat, s, re.I)), [])
                if apart and ms and not any(abs(v - ser["ECMWF"][m][k]) >= ser["agree_within"][m] for m in ms for k, v in ser["GFS"][m].items() if inside(k, d) and v is not None and ser["ECMWF"].get(m, {}).get(k) is not None):
                    bad.append("says the models differ where they do not")
    return bad


def headline_problems(h, title=""):
    h = str(h or "")
    bad = [] if 4 <= words(h) <= 14 else [f"headline is {words(h)} words; 4 to 14 are wanted"]
    if h.endswith((".", "!", "?")):
        bad.append("headline ends with punctuation")
    w = set(re.findall(r"[a-z]{4,}", h.lower()))
    if w and w <= set(re.findall(r"[a-z]{4,}", title.lower())) | {"forecast", "analysis", "update", "overview", "outlook", "discussion", "pattern", "conditions", "northern", "california", "area"}:
        bad.append("headline names the chart instead of stating a finding")
    if sum(x[0].isupper() for x in h.split()[1:]) > max(3, 0.6 * words(h)):
        bad.append("headline should be in sentence case")
    return bad


def hypothesis_problems(pkg, h, archive, base, runs, river):
    if not h:
        return ["is missing"]
    bad = [f"{k} is missing" for k in ("id", "title", "statement", "mechanism", "strengthen", "weaken", "tests") if not h.get(k)]
    if bad:
        return bad
    old = next((x for x in (archive or {}).get("items", []) if x["id"] == h["id"]), None)
    if old and old.get("settled"):
        bad.append("is already settled; write a new one")
    elif old and any(old[k] != h[k] for k in ("statement", "tests")):
        bad.append("changes an archived hypothesis; its statement and tests are fixed")
    elif not old:
        bad += H.problems(h, pkg)
    text = " ".join(h[k] for k in ("statement", "mechanism", "strengthen", "weaken"))
    if not 60 <= words(text) <= 140:
        bad.append(f"is {words(text)} words; 60 to 140 are wanted")
    # The tests' own thresholds may be quoted.
    base = {k: set(v) for k, v in base.items()}
    for t in h["tests"]:
        u = unit_of((t["metric"],))
        base.setdefault(u, set()).update(float(t[k][1]) for k in ("supports", "opposes"))
    p = []
    for s in sentences(text):
        pool = {k: set(v) for k, v in base.items()}
        p += number_problems(s, pool)
    return bad + headline_problems(h["title"]) + p + style_problems(text, 6) + physics_problems(pkg, h["mechanism"]) + claim_problems(text, runs, river)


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
                    tol = TOL.get(unit, max(25, 0.12 * abs(v)) if unit == "miles" else max(0.06, 0.04 * abs(v)) if unit == "in" else max(15, 0.03 * abs(v)))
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
                if v >= 100 and v not in LEVELS and not any(abs(h - v) <= max(15, 0.03 * v) for h in pool.get("ivt", set())):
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


def check(pkg, doc, archive=None):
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
    heads = [str(a.get("headline")).lower() for a in (doc.get("charts") or {}).values()] + [str((doc.get("synoptic_intelligence") or {}).get("headline")).lower()]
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
        head = a.get("headline") or ""
        pool = pools({k: c.get(k) for k in ("data", "run_to_run")}, (cid,))
        if c.get("valid_time"):  # the drivers and both models within six hours of the map
            close = lambda k: abs(H.when(k) - H.when(c["valid_time"])) <= timedelta(hours=6)
            pools({"d": [x for x in pkg.get("drivers", {}).values() if close(x["utc"])], "s": {m: {n: [x for k, x in t.items() if close(k)] for n, t in pkg["model_series"][m].items()} for m in ("GFS", "ECMWF")}}, ("x",), pool)
        if cid.startswith("ivt"):
            pools(spells, ("ivt",), pool)
        v = c.get("valid_time")
        river = river_any and (not v or any(x["start_utc"] <= v <= x["end_utc"] and x["atmospheric_river_wording_supported"] for x in spells) or bool(set(re.findall(rf"\b({DAYS})\b", t)) & (river_days - {c["valid_local"].split()[0]})))
        both = f"{head}. {t}"
        p = headline_problems(head, c["title"]) + (["headline repeats another section's"] if heads.count(head.lower()) > 1 else [])
        p += scoped_numbers(pkg, both, pool, gaps(c.get("data"))) + style_problems(both, 7) + physics_problems(pkg, both, v) + claim_problems(both, list(c.get("run_to_run", {}).values()), river)
        if v:
            own = c["valid_local"].split()[0]
            for k, x in enumerate(sentences(both)):
                if days_in(x) - {own} and (k < 2 or not re.search(FORWARD, x)):
                    p.append(f"{'opens with' if k < 2 else 'names'} {', '.join(sorted(days_in(x) - {own}))}, but this map is for {c['valid_local']}")
        if p:
            add(cid, p)
    s = doc.get("synoptic_intelligence") or {}
    syn, parts = str(s.get("synopsis") or ""), [x for x in s.get("sections") or [] if isinstance(x, dict)]
    t = " ".join(str(x.get("text") or "") for x in parts)
    if not 40 <= words(syn) <= 60:
        add("synoptic_intelligence", f"synopsis is {words(syn)} words; 40 to 60 are wanted")
    if not 140 <= words(t) <= 265:
        add("synoptic_intelligence", f"sections are {words(t)} words in all; 150 to 250 are wanted")
    if not 2 <= len(parts) <= 5:
        add("synoptic_intelligence", f"has {len(parts)} sections; 2 to 5 are wanted")
    for x in parts:
        if not days_in(str(x.get("period"))) or len(str(x.get("period"))) > 40:
            add("synoptic_intelligence", f'period "{x.get("period")}" must name its day or days, in 40 characters or fewer')
    plain = lambda v: re.sub(r"[^a-z0-9 ]", "", v.lower()).strip()
    said = {plain(x) for x in sentences(t)}
    if any(plain(x) in said for x in sentences(syn)):
        add("synoptic_intelligence", "repeats a synopsis sentence in the discussion")
    head = set(re.findall(r"[a-z]{4,}", str(s.get("headline")).lower()))
    for x in sentences(syn):
        own = set(re.findall(r"[a-z]{4,}", x.lower()))
        if own and len(own & head) > 0.7 * len(own):
            add("synoptic_intelligence", "synopsis restates the headline instead of adding to it")
    if re.search(r"\bhypothes[ie]s\b", f"{syn} {t}", re.I):
        add("synoptic_intelligence", "mentions the hypothesis; put the uncertainty in the weather story")
    if headline_problems(s.get("headline")):
        add("synoptic_intelligence", headline_problems(s.get("headline")))
    unknown = [x for x in s.get("source_ids") or ["(none given)"] if x not in pkg["charts"]]
    if unknown:
        add("synoptic_intelligence", f"source_ids not in the package: {', '.join(unknown)}")
    pool = pools({k: v for k, v in pkg.items() if k not in ("moisture_episodes_norcal", "verification", "quality", "gfs_analyses", "limits")})
    pools(spells, ("ivt",), pool)
    runs = [x for d in pkg.get("run_to_run_by_day", {}).values() for x in d.values()] + [x for c in pkg["charts"].values() for x in c.get("run_to_run", {}).values()]
    both = f"{s.get('headline') or ''}. {syn} {t}"
    # Under a period heading, a sentence that names no day is about the heading's days.
    dated = " ".join([f"{s.get('headline') or ''}. {syn}"] + [q if days_in(q) else re.sub(r"([.!?]*)$", rf" ({', '.join(sorted(days_in(str(x.get('period')))))})\1", q, count=1) for x in parts for q in sentences(str(x.get("text") or ""))])
    whole = scoped_numbers(pkg, both, pool)  # a model's age in hours belongs to no day
    p = [x for x in scoped_numbers(pkg, dated, pool) if " hour" not in x or x in whole] + style_problems(both, 10) + physics_problems(pkg, dated) + claim_problems(both, runs, river_any)
    if p:
        add("synoptic_intelligence", p)
    p = hypothesis_problems(pkg, doc.get("working_hypothesis"), archive, pool, runs, river_any)
    if p:
        add("working_hypothesis", p)
    return out


if __name__ == "__main__":
    found = check(*(json.load(open(p)) for p in sys.argv[1:4]))
    for k, v in found.items():
        for x in v:
            print(f"{k}: {x}")
    print("OK" if not found else f"{sum(map(len, found.values()))} problems")
    sys.exit(bool(found))
