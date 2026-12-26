#!/usr/bin/env python3
"""Build the Lab analysis package: the numbers behind the Lab's charts, in one small JSON (docs/LAB.md).

  python scripts/lab/build.py <dir> --plan   prints none, light (nothing to download) or grib (needs numpy + eccodes)
  python scripts/lab/build.py <dir>          writes <dir>/package.json and <dir>/runs/<cycle>.json

<dir> is a checkout of the lab-data branch. Reads the chart products already in this repository, so every entry
carries the run and valid time of the chart that is actually on the site. It never changes a forecast.
"""
import hashlib
import json
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

sys.path.insert(0, str(Path(__file__).resolve().parent))
ROOT, UTC, PT = Path(__file__).resolve().parents[2], timezone.utc, ZoneInfo("America/Los_Angeles")
COMPARE_H, KEEP, RUN_FORMAT = [6, 12, 18, 24, 48], 20, 2
UPPER = {"h500": ("500 mb heights and vorticity", "gfs_h500_vorticity"), "t850": ("850 mb temperature and wind", "gfs_t850_wind"),
         "jet300": ("300 mb jet stream", "gfs_jet300"), "ivt": ("Moisture transport (IVT)", "gfs_ivt")}
# Smallest total change worth calling a trend, and how each run-to-run figure is read from a run.
METRICS = {"bay_height_dam": (3, lambda s: s["h500"]["height_dam"]["Bay Area"]), "bay_temp_c": (2, lambda s: s["t850"]["temp_c"]["Bay Area"]),
           "bay_ivt": (100, lambda s: s["ivt"]["bay"]), "norcal_coast_max_ivt": (100, lambda s: s["ivt"]["norcal_coast_max"]),
           "bay_pwat_in": (0.15, lambda s: s["pwat"]["inches"]["Bay Area"]), "bay_pressure_mb": (3, lambda s: s["mslp"]["mb"]["Bay Area"]),
           "california_jet_kt": (15, lambda s: s["jet300"]["california_max_kt"])}
# Both models carry these every 6 hours. Two values closer than the first figure count as agreement.
SERIES = {"bay_height_dam": (3, METRICS["bay_height_dam"][1]), "bay_temp850_c": (2, METRICS["bay_temp_c"][1]), "bay_ivt": (100, METRICS["bay_ivt"][1]), "norcal_coast_max_ivt": (150, METRICS["norcal_coast_max_ivt"][1]),
          "plume_latitude_at_coast": (2, lambda s: s["ivt"]["coast_axis_lat"]), "bay_pwat_in": (0.15, METRICS["bay_pwat_in"][1]), "bay_pressure_mb": (3, METRICS["bay_pressure_mb"][1]), "california_jet_kt": (15, METRICS["california_jet_kt"][1])}
CHART_METRICS = {"h500": ["bay_height_dam"], "t850": ["bay_temp_c"], "jet300": ["california_jet_kt"], "ivt": ["bay_ivt", "norcal_coast_max_ivt"], "pwat": ["bay_pwat_in"], "mslp": ["bay_pressure_mb"]}


def read(path, default=None):
    try:
        return json.loads(Path(path).read_text())
    except (OSError, ValueError):
        return default


def when(s):
    d = datetime.fromisoformat(s.replace("Z", "+00:00"))
    return (d if d.tzinfo else d.replace(tzinfo=UTC)).astimezone(UTC)


def stamp(d):
    return d.strftime("%Y-%m-%dT%H:00Z")


def local(d):
    d = d.astimezone(PT)
    return f"{d:%A} {d.hour % 12 or 12} {'AM' if d.hour < 12 else 'PM'}"


def local_key(d):
    return d.astimezone(PT).strftime("%Y-%m-%dT%H:00")


def displayed(root):
    """The run of the upper-air maps, and {chart id: (feature, title, image, run or None, valid time)} for every GFS map on the site."""
    man, pw, syn = read(root / "manifest.json", {}), read(root / "gfs_pwat.json", {}), read(root / "pacific_synoptic.json", {})
    cycle, out = when(man["initialized_utc"]), {}
    for key, (title, img) in UPPER.items():
        for h in (12, 36):
            out[f"{key}_f{h:03d}"] = (key, title, f"{img}_f{h:03d}.png", cycle, cycle + timedelta(hours=h))
    for h, x in (pw.get("maps") or {}).items():
        out[f"pwat_f{h}"] = ("pwat", "Precipitable water", f"gfs_pwat_f{h}.png", when(x["run_utc"]), when(x["valid_utc"]))
    if syn.get("gfs_valid_utc"):
        out["pacific_surface"] = ("mslp", "Pacific surface pressure and thickness", "pacific_synoptic.png", None, when(syn["gfs_valid_utc"]))
    return cycle, out


def run_file(out, c):
    return out / "runs" / f"{c:%Y%m%d%H}.json"


def usable(out, c):
    """A stored run in the current format, or None."""
    x = read(run_file(out, c))
    return x if x and x.get("format") == RUN_FORMAT else None


def table(times):
    """{metric: {valid time: value}} at 6-hourly times."""
    return {m: {k: f(s) for k, s in sorted(times.items()) if when(k).hour % 6 == 0} for m, (_, f) in SERIES.items()}


def wanted(out, cycle, charts):
    """Runs still to download, and (run, valid time) maps still to read at the maps' own 0.25 degree grid."""
    runs = [c for c in [cycle] + [cycle - timedelta(hours=h) for h in COMPARE_H] if not usable(out, c)]
    fine = (usable(out, cycle) or {}).get("fine", {})
    maps = sorted({(run or cycle, v) for _, _, _, run, v in charts.values()} - {(when(k.split("|")[0]), when(k.split("|")[1])) for k in fine})
    return runs, [m for m in maps if 0 <= (m[1] - m[0]).total_seconds() <= 120 * 3600]


def signature(root, charts):
    src = ["moraga_ensemble_range.json", "moraga_rainfall_10day.json", "moraga_extended_outlook.json", "moraga_upper_air_10day.json", "moraga_marine_diagnostics_96h.json"]
    code = b"".join(p.read_bytes() for p in sorted(Path(__file__).parent.glob("*.py")))
    text = json.dumps([[k, str(c[3]), str(c[4])] for k, c in sorted(charts.items())] + [(read(root / f, {}) or {}).get("generated_utc") for f in src])
    return hashlib.sha256(text.encode() + code).hexdigest()[:16]


def compare(runs, cycle, valid, names=None):
    """One valid time across runs, oldest first, with the changes already worked out."""
    v, rows = stamp(valid), []
    for c, r in runs:
        if c <= cycle and v in r["times"]:
            rows.append((c, r["times"][v]))
    out = {}
    for name in names or METRICS:
        least, f = METRICS[name]
        series = [(c, f(s)) for c, s in rows]
        if len(series) < 2 or series[-1][0] != cycle:
            continue
        ago = {round((cycle - c).total_seconds() / 3600): x for c, x in series}
        x, item = series[-1][1], {"by_run": {f"{c:%b %d %HZ}": y for c, y in series}}
        for h in (6, 12, 24, 48):
            if h in ago:
                item[f"change_from_{h}h_older_run"] = round(x - ago[h], 2)
        # A trend needs four runs spanning 18 hours or more, every change the same way, and a total that matters.
        last = [(c, y) for c, y in series if (cycle - c) <= timedelta(hours=24)]
        d = [b[1] - a[1] for a, b in zip(last, last[1:])]
        item["sustained_trend"] = bool(len(last) >= 4 and (all(q > 0 for q in d) or all(q < 0 for q in d)) and abs(last[-1][1] - last[0][1]) >= least)
        out[name] = item
    return out


def moisture_episodes(times):
    """Unbroken spells of IVT >= 250 on the Northern California coast, and whether the plume has an atmospheric river's shape."""
    keys, spells, cur = sorted(times), [], []
    for k in keys + [None]:
        if k and times[k]["ivt"]["norcal_coast_max"] >= 250:
            cur.append(k)
            continue
        if cur:
            river = [t for t in cur if (p := times[t]["ivt"]["plume_250_reaching_norcal"]) and p["length_miles"] >= 1250 and p["length_miles"] >= 2 * p["mean_width_miles"]]
            top = max(cur, key=lambda t: times[t]["ivt"]["norcal_coast_max"])
            spells.append({"start_utc": cur[0], "end_utc": cur[-1], "start": local(when(cur[0])), "end": local(when(cur[-1])),
                           "duration_hours": round((when(cur[-1]) - when(cur[0])).total_seconds() / 3600), "peak_ivt": times[top]["ivt"]["norcal_coast_max"], "peak_time": local(when(top)),
                           "peak_ivt_bay": max(times[t]["ivt"]["bay"] for t in cur), "starts_before_forecast": cur[0] == keys[0], "continues_past_day_5": cur[-1] == keys[-1],
                           # Long, narrow and lasting: 2000 km, twice as long as wide, for 12 hours or more.
                           "atmospheric_river_wording_supported": bool(len(river) >= 2 and (when(river[-1]) - when(river[0])).total_seconds() >= 12 * 3600)})
            cur = []
    return spells


def entry(title, model, run, valid, data, **more):
    return {"title": title, "model": model, "model_run": run and stamp(run), "valid_time": valid and stamp(valid), **({"valid_local": local(valid)} if valid else {}), **more, "data": data}


def local_charts(root, now):
    """Charts that already had numbers: Moraga guidance and pressure gradients. Trimmed to what a paragraph can use."""
    out, days = {}, lambda d: f"{datetime.fromisoformat(d):%a %b %d}"
    r = read(root / "moraga_rainfall_10day.json")
    if r:
        rows = {days(d): {"models_in": {m: v[i] for m, v in r["model_daily_inches"].items() if v[i] is not None}, "ensemble_chance_measurable_pct": r["ensemble_rain_probability_pct"].get(d)} for i, d in enumerate(r["dates"])}
        out["rain_14day"] = entry("14-day rainfall by model (Moraga)", "Several models", None, None, rows, source_time=r["generated_utc"], note="Single runs, ensemble means and the ensemble chance are different things; never present one as another.")
    r = read(root / "moraga_ensemble_range.json")
    if r:
        rows = {}
        for m, x in r["models"].items():
            by = {}
            for t, a, b, c in zip(x["time"], x["p10"], x["median"], x["p90"]):
                by.setdefault(t[:10], []).append((b, a, c))
            rows[m] = {days(d): {"high_f": dict(zip(("median", "p10", "p90"), max(v))), "low_f": dict(zip(("median", "p10", "p90"), min(v)))} for d, v in by.items() if len(v) >= 20}
        out["ensemble_temperature"] = entry("Ensemble temperature range (Moraga)", "GEFS and ECMWF ensembles", None, None, rows, source_time=r["generated_utc"], members={m: x["members"] for m, x in r["models"].items()}, note="p10-p90 holds about 8 of 10 members. The ends are not the likely outcome.")
    r = read(root / "moraga_extended_outlook.json")
    if r:
        out["extended_11_16"] = entry("Days 11-16 ensemble forecast (Moraga)", "GEFS and ECMWF ensembles", None, None,
                                      {days(d["date"]): {"high_f": {"median": round(d["temperature_f_median"]), "p10": round(d["temperature_f_p10"]), "p90": round(d["temperature_f_p90"])}, "low_f": {"median": round(d["temperature_low_f_median"])}, "members_with_rain_pct": round(100 * d["rain_member_fraction"])} for d in r["days"]},
                                      source_time=r["generated_utc"], note="Low skill at this range: describe tendencies, not days.")
    r = read(root / "moraga_upper_air_10day.json")
    if r:
        rows = {}
        for m, x in r["models"].items():
            for t, z, c in zip(x["time"], x["z500_m"], x["t850_c"]):
                if t.endswith("T12:00") and z is not None and c is not None:
                    rows.setdefault(days(t[:10]), {})[m] = {"height_dam": round(z / 10, 1), "temp_c": round(c, 1)}
        out["upper_air_10day"] = entry("Upper air, 10 days (Moraga, noon)", "ECMWF, GFS and their ensemble means", None, None, rows, source_time=r["generated_utc"])
    r = read(root / "moraga_marine_diagnostics_96h.json")
    if r:
        at = [(datetime.fromisoformat(t).replace(tzinfo=PT), i) for i, t in enumerate(r["time_local"])]
        nxt = [(t, i) for t, i in at if t >= now.astimezone(PT) - timedelta(hours=1)]
        for cid, key, title, sign in (("gradient_sfo_sac", "sfo_minus_sac_hpa", "SFO-Sacramento pressure gradient", "positive favors onshore flow"), ("gradient_sfo_wmc", "sfo_minus_wmc_hpa", "SFO-Winnemucca pressure gradient", "negative favors offshore flow"), ("gradient_acv_sfo", "acv_minus_sfo_hpa", "Arcata-SFO pressure gradient", "positive favors northerly coastal wind")):
            rows = [(r[key][i], t) for t, i in nxt if r[key][i] is not None]
            if rows:
                hi, lo = max(rows, key=lambda x: x[0]), min(rows, key=lambda x: x[0])
                out[cid] = entry(title, "Open-Meteo best match", None, None, {"now_mb": round(rows[0][0], 1), "highest_mb": round(hi[0], 1), "highest_at": local(hi[1]), "lowest_mb": round(lo[0], 1), "lowest_at": local(lo[1]), "hours_ahead": len(rows)}, source_time=r["generated_utc"], note=sign)
    return out


def second_model(cur, ec, runs, now, root):
    """GFS beside an independent model, what drives the weather, the recent GFS analyses, and Moraga's rain chances."""
    keep = lambda t: {m: {k: v for k, v in x.items() if when(k) >= now - timedelta(hours=6)} for m, x in t.items()}
    g, e = keep(table(cur["times"])), keep(table(ec["times"])) if ec else {}
    apart = {m: [local(when(k)) for k in x if k in e.get(m, {}) and x[k] is not None and e[m][k] is not None and abs(x[k] - e[m][k]) >= SERIES[m][0]] for m, x in g.items()}
    past = {}
    for c, r in runs:  # hour zero of each run: the closest thing to an observation of these fields
        for m, x in table({stamp(c): r["times"][stamp(c)]}).items():
            past.setdefault(m, {}).update(x)
    # The GFS run that started with the ECMWF run: shows whether a gap comes from the model or only from newer data.
    twin = next((r for c, r in runs if ec and c == when(ec["run_utc"]) and c != when(cur["run_utc"])), None)
    lows = lambda t: {local(when(k)): [{"utc": k, "mb": x["mb"], "where": x["where"]} for x in s["mslp"]["lows"] if 30 <= x["lat"] <= 50 and -145 <= x["lon"] <= -118] for k, s in sorted(t.items()) if when(k).hour % 6 == 0 and when(k) >= now - timedelta(hours=6)}
    lows = lambda t, f=lows: {k: v for k, v in f(t).items() if v}
    o, days = read(root / "moraga_outlook.json", {}) or {}, {}
    if o.get("written_utc") and when(o["written_utc"]) > now - timedelta(hours=12):
        days = {x["day"] + " " + x["date"][5:]: {"chance_measurable_pct": x.get("chance"), "chance_half_inch_pct": x.get("half_inch_chance")} for x in (o.get("digest") or {}).get("days", [])}
    return {"drivers": {local(when(k)): {"utc": k, **x} for k, x in sorted(cur.get("drivers", {}).items()) if when(k) >= now - timedelta(hours=6)},
            "model_series": {"GFS": g, "ECMWF": e, "ecmwf_run": ec and ec["run_utc"], "ecmwf_older_by_hours": ec and round((when(cur["run_utc"]) - when(ec["run_utc"])).total_seconds() / 3600), "agree_within": {m: x[0] for m, x in SERIES.items()}, "times_apart": apart if ec else {},
                             "GFS_run_that_started_with_ecmwf": keep(table(twin["times"])) if twin else {}},
            "surface_lows_near_coast": {"GFS": lows(cur["times"]), "ECMWF": lows(ec["times"]) if ec else {}, **({"GFS_run_that_started_with_ecmwf": lows(twin["times"])} if twin else {})},
            "moisture_episodes_norcal_ecmwf": [x for x in moisture_episodes(ec["times"]) if when(x["end_utc"]) >= now] if ec else [], "gfs_analyses": past, "rain_chances_moraga": days}


def build(out, root=ROOT, now=None, fetch=True):
    now = now or datetime.now(UTC)
    cycle, charts = displayed(root)
    quality = {"status": "ok", "problems": []}
    runs_missing, maps_missing = wanted(out, cycle, charts)
    (out / "runs").mkdir(parents=True, exist_ok=True)
    if fetch and (runs_missing or maps_missing):
        import fields as F
        for c in runs_missing:
            try:
                run_file(out, c).write_text(json.dumps({"format": RUN_FORMAT, "model": "GFS 1.0 degree", "run_utc": stamp(c), "times": F.gfs_run(c)}, separators=(",", ":")))
                print("read", stamp(c))
            except Exception as exc:
                if c == cycle:
                    raise
                quality["problems"].append(f"earlier run {stamp(c)} unavailable ({type(exc).__name__})")
        cur = read(run_file(out, cycle))
        for run, v in maps_missing:
            h = round((v - run).total_seconds() / 3600)
            try:
                cur.setdefault("fine", {})[f"{stamp(run)}|{stamp(v)}"] = F.summarize(*F.load(F.GFS.format(d=run, h=h, res="0p25"), F.WANT))
            except Exception as exc:
                quality["problems"].append(f"map numbers {stamp(run)} +{h}h unavailable ({type(exc).__name__})")
        if "gefs" not in cur:
            try:
                cur["gefs"] = F.gefs_run(cycle)
            except Exception as exc:
                quality["problems"].append(f"GEFS unavailable ({type(exc).__name__})")
        if "drivers" not in cur:
            try:
                cur["drivers"] = F.driver_run(cycle)
            except Exception as exc:
                quality["problems"].append(f"drivers unavailable ({type(exc).__name__})")
        try:
            c = F.ecmwf_latest(now)
            if c and not (out / "ecmwf" / f"{c:%Y%m%d%H}.json").exists():
                (out / "ecmwf").mkdir(exist_ok=True)
                (out / "ecmwf" / f"{c:%Y%m%d%H}.json").write_text(json.dumps({"model": "ECMWF 0.25 degree, every fourth point", "run_utc": stamp(c), "times": F.ecmwf_run(c)}, separators=(",", ":")))
        except Exception as exc:
            quality["problems"].append(f"newest ECMWF unavailable ({type(exc).__name__})")
        run_file(out, cycle).write_text(json.dumps(cur, separators=(",", ":")))
    files = sorted((out / "runs").glob("*.json"))
    for p in files[:-KEEP]:
        p.unlink()
    runs = [(when(r["run_utc"]), r) for r in (read(p) for p in files[-KEEP:]) if r and r.get("format") == RUN_FORMAT]
    cur = next(r for c, r in runs if c == cycle)
    ec_files = sorted((out / "ecmwf").glob("*.json"))
    for p in ec_files[:-6]:
        p.unlink()
    ec = read(ec_files[-1]) if ec_files else None
    if ec and when(ec["run_utc"]) < now - timedelta(hours=30):
        ec = None
    if not ec:
        quality["problems"].append("no recent ECMWF run: say nothing about agreement between models")

    items = {}
    for cid, (key, title, img, run, v) in charts.items():
        data = cur.get("fine", {}).get(f"{stamp(run or cycle)}|{stamp(v)}")
        if not data:
            continue
        passed = v < now - timedelta(hours=1)
        items[cid] = entry(title, "GFS", run, v, data[key], image=img, valid_has_passed=passed, write=not passed, run_to_run=compare(runs, cycle, v, CHART_METRICS[key]) if run in (cycle, None) else {})
        if run is None:
            items[cid]["note"] = f"The chart does not record its run; these numbers are from the {stamp(cycle)} run at the same valid time."
    if not any(k.startswith("pwat") for k in charts):
        quality["problems"].append("precipitable water maps have no recorded valid time yet")
    for cid, x in local_charts(root, now).items():
        x["write"] = when(x["source_time"]) > now - timedelta(hours=18)
        items[cid] = x
    # The 10-day chart's GFS line comes from another provider. Where it strays from NOAA's own file, the writer must leave it out.
    ua = (read(root / "moraga_upper_air_10day.json", {}) or {}).get("models", {}).get("GFS")
    if ua and "upper_air_10day" in items:
        noaa = {local_key(when(k)): s["t850"]["temp_c"]["Bay Area"] for k, s in cur["times"].items()}
        gap = [(abs(c - noaa[t]), t) for t, c in zip(ua["time"], ua["t850_c"]) if t in noaa and c is not None]
        if gap and max(gap)[0] > 3:
            quality["problems"].append(f"10-day chart: GFS 850 mb temperature differs from NOAA's GFS by up to {max(gap)[0]:.1f} C (at {max(gap)[1]})")
            items["upper_air_10day"]["note"] = "Do not describe the GFS 850 mb temperatures on this chart: they do not match NOAA's own GFS files."
            for row in items["upper_air_10day"]["data"].values():
                row.get("GFS", {}).pop("temp_c", None)
    for x in items.values():
        x["fingerprint"] = hashlib.sha256(json.dumps([x["data"], x["model_run"], x["valid_time"]], sort_keys=True).encode()).hexdigest()[:12]

    times = {k: s for k, s in cur["times"].items() if when(k) >= now - timedelta(hours=3)}
    timeline = [{"time": local(when(k)), "utc": k, "height_dam": s["h500"]["height_dam"]["Bay Area"], "temp850_c": s["t850"]["temp_c"]["Bay Area"], "jet_california_kt": s["jet300"]["california_max_kt"], "ivt_bay": s["ivt"]["bay"],
                 "ivt_norcal_coast": s["ivt"]["norcal_coast_max"], "pwat_in": s["pwat"]["inches"]["Bay Area"], "pressure_mb": s["mslp"]["mb"]["Bay Area"], "troughs": s["h500"]["troughs"]} for k, s in sorted(times.items()) if when(k).hour % 6 == 0]
    changes = {}
    for k in sorted(times):
        if when(k).hour == 0:
            changes[local(when(k))] = {"utc": k, **compare(runs, cycle, when(k))}
    vs, day = read(root / "verification/forecast_vs_nws.json", {}), read(root / "previous_day_comparison.json", {})
    pkg = {"schema_version": 1, "package_id": signature(root, charts), "generated_at": now.strftime("%Y-%m-%dT%H:%M:%SZ"), "generated_local": local(now), "gfs_run": stamp(cycle), "runs_compared": [stamp(c) for c, _ in runs if c <= cycle],
           "charts": items, "bay_area_timeline": timeline, "moisture_episodes_norcal": [x for x in moisture_episodes(cur["times"]) if when(x["end_utc"]) >= now], "run_to_run_by_day": changes, "gefs_bay_area": cur.get("gefs", {}),
           "yesterday_moraga": {"date": day.get("target_local_date"), "rows": [{k: x.get(k) for k in ("label", "high_f", "low_f")} for x in day.get("rows", []) if x.get("high_f") is not None]},
           "verification": {"overall": vs.get("overall"), "note": "Next-day highs and lows only, all locations. Not evidence about upper-air skill or that one model is best."},
           "limits": ["IVT uses six levels from 1000 to 300 mb, as the map does; it is an estimate.", "No climatology for heights, IVT or precipitable water: never say unusual, record, or above or below normal for them.",
                      "850 mb temperature is about a mile up; never convert it to a surface temperature.", "High precipitable water is moisture available, not rain.", "runs_compared and run_to_run are one model (GFS) repeating itself: consistency, not agreement. Agreement means GFS against ECMWF in model_series.",
                      "drivers are GFS averages over Northern California (36.5-40N, 121-125W) on a 1 degree grid: name a process only while it is listed as active. They do not resolve hills, the marine layer's exact depth or fog.",
                      "When ecmwf_run is older than gfs_run, check GFS_run_that_started_with_ecmwf before calling a gap a disagreement between models: it may only be newer data, and the text must say so.",
                      "A plume_latitude_at_coast of 32 means 32N or farther south. It is the strongest moisture transport on 124W.",
                      "Sea-level pressure over the Rockies and Great Basin is adjusted from high ground and can read too high in cold air.", "Satellite, fronts and CPC images have no numbers in this package: do not describe them."],
           "nws_discussion": "regional.json on the forecast-package branch (reference only)", "quality": quality}
    pkg.update(second_model(cur, ec, runs, now, root))
    if quality["problems"]:
        quality["status"] = "partial"
    (out / "package.json").write_text(json.dumps(pkg, indent=1, ensure_ascii=False) + "\n")
    return pkg


def main():
    out = Path(sys.argv[1])
    if "--plan" in sys.argv:
        cycle, charts = displayed(ROOT)
        old = read(out / "package.json", {})
        print("grib" if any(wanted(out, cycle, charts)) else "none" if old.get("package_id") == signature(ROOT, charts) else "light")
        return
    p = build(out)
    print(p["gfs_run"], p["quality"], {k: x["write"] for k, x in p["charts"].items()}, (out / "package.json").stat().st_size, "bytes")


if __name__ == "__main__":
    main()
