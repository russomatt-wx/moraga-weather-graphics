#!/usr/bin/env python3
"""Ten-day shadow forecasts, their scores, and verification/ten_day/performance.json for the public page.

  python scripts/ten_day_report.py --replay     the backtest: replay every rebuilt issue, freeze it in replay.json.gz, build the page file
  python scripts/ten_day_report.py              nightly: save today's issue with its frozen shadow forecast, then build the page file

Every score uses the same location, target day and row for each series. "Original" is the published forecast for that row
(rebuilt from the saved inputs with the site's own code), rounded as shown; adaptive is rounded the same way.
"""
import argparse
import gzip
import json
import sys
from concurrent.futures import ProcessPoolExecutor
from datetime import datetime, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
import adaptive_temps as at  # noqa: E402
import ten_day_archive as arc  # noqa: E402
import ten_day_learning as L  # noqa: E402

REPLAY = arc.OUT / "replay.json.gz"
SCORED_FROM = "2026-12-01"          # settings were chosen on issues before this
rnd = lambda x: np.floor(np.asarray(x, float) + .5)
_M = None


def issues():
    return sorted(p.name[:10] for p in (arc.OUT / "issues").glob("*.json.gz"))


def memory(days=None, records=None):
    return L.Memory(days or issues(), [l["id"] for l in at.places()], at.load(at.A / "observed.json", {"days": {}})["days"], records)


def _learn(chunk):
    return L.learn(_M, chunk)


def learn_all(M, wanted, workers=3):
    """Corrected values for the issues in `wanted` and the recent ones needed to weigh the sources."""
    global _M
    _M = M
    need = sorted({b for a in wanted for q in range(L.ROWS) for b in M.known(a, q)[-L.DEPTH:]} | set(wanted))
    parts = [need[k::workers * 6] for k in range(workers * 6) if need[k::workers * 6]]
    cor = ev = None
    with ProcessPoolExecutor(workers) as pool:                 # fork: children share M
        for idx, (c, e) in zip(parts, pool.map(_learn, parts)):
            if cor is None:
                cor, ev = c, e
            else:
                cor[:, :, idx], ev[:, :, idx] = c[:, :, idx], e[:, :, idx]
    return (*L.checked(M, cor), cor, ev)


def shadow(M, val, trust, cor, ev, a, rec):
    """The frozen shadow record for one issue."""
    k = [rec["ids"].index(i) if i in rec["ids"] else None for i in M.ids]
    base = np.array([[[row[j] if j is not None else None for j in k] for row in rec["original"][p]] for p in ("high", "low")], float)
    out, guide, used = L.forecast(M, val, ev, a, base)
    known = [M.days[b] for b in M.known(a, 0)]
    f = lambda x, d=1: arc.clean(x, d)
    return {"version": L.VERSION, "issue": M.days[a], "cutoff": rec["cutoff"], "ids": M.ids, "original": {"high": f(base[0], 2), "low": f(base[1], 2)}, "adaptive": {"high": f(out[0], 2), "low": f(out[1], 2)},
            "guidance": {"high": f(guide[0]), "low": f(guide[1])}, "weights": used, "patterns": [[str(x) for x in L.regimes(M.pat[a, q])] for q in range(L.ROWS)],
            "corrections": {s: {ph: f(-cor[i, p, a] * trust[i, p, a][:, None]) for p, ph in enumerate(("high", "low"))} for i, s in enumerate(L.SOURCES)},
            "trust": {s: {ph: f(trust[i, p, a], 2) for p, ph in enumerate(("high", "low"))} for i, s in enumerate(L.SOURCES)}, "similar_days": {ph: f(np.nanmax(ev[:, p, a], 0)) for p, ph in enumerate(("high", "low"))}, "learned_from": {"issues": len(known), "last": known[-1] if known else None}}


def save_today(now=None):
    """Freeze today's inputs, the published forecast and the shadow forecast in one file. Never rewritten; one a day."""
    now = now or datetime.now(timezone.utc)
    day = now.astimezone(ZoneInfo("America/Los_Angeles")).date().isoformat()
    if arc.path(day).exists():
        print(f"{day} is already saved")
        return None
    locs = at.places()
    feeds = {l["id"]: at.load(arc.ROOT / f"{l['id']}_forecast_10day.json", {}) for l in locs}
    rec = {**arc.build(day, locs, arc.iso(now), feeds), "kind": "live"}
    arc.original(rec, arc.ROOT)
    if "original" in rec:
        days = issues() + [day]
        M = memory(days, {day: rec})
        a = len(days) - 1
        rec["shadow"] = shadow(M, *learn_all(M, [a]), a, rec)
    arc.save(rec)
    print(f"{day} saved: " + ", ".join(f"{k} {s['status']}" for k, s in rec["sources"].items()) + ("" if "shadow" in rec else "; no shadow forecast (feeds missing)"))
    return rec


def zread(p):
    return json.loads(gzip.decompress(p.read_bytes())) if p.exists() else {}


def score_file(shadows, M):
    """Sums by phase, row, location and pattern (see js/ten-day-skill.js for the cell layout)."""
    at_ = {d: a for a, d in enumerate(M.days)}
    n, out, scored = len(M.ids), {}, sorted(d for d in shadows if d in at_ and d >= SCORED_FROM)
    arr = lambda s, k, p: rnd(np.array(s[k][p], float))
    for p, ph in enumerate(("high", "low")):
        rows = []
        for q in range(L.ROWS):
            O, A, W, P = [], [], [], []
            for d in scored:
                s, ob = shadows[d], M.obs[p, at_[d], q]
                if not np.isfinite(ob).sum() >= .8 * n:             # wait until 80% of the locations are observed
                    continue
                o, a, w = arr(s, "original", ph)[q] - ob, arr(s, "adaptive", ph)[q] - ob, rnd(M.fc["nws"][p, at_[d], q]) - ob
                bad = ~(np.isfinite(o) & np.isfinite(a))
                o[bad] = a[bad] = w[bad] = np.nan
                O.append(o), A.append(a), W.append(w), P.append(s["patterns"][q])
            O, A, W, P = (np.array(x) if len(x) else np.empty((0, n)) for x in (O, A, W, P))

            def cell(m):
                o, a, w = O[m], A[m], W[m]
                g = np.isfinite(o)
                o, a, w = o[g], a[g], w[g]
                h, t = np.isfinite(w), lambda x: int(round(float(x) * 10))
                return [int(len(o)), t(np.abs(o).sum()), t(np.abs(a).sum()), t(o.sum()), t(a.sum()), int((np.abs(o) <= 3).sum()), int((np.abs(a) <= 3).sum()), int((np.abs(o) > 6).sum()), int((np.abs(a) > 6).sum()),
                        int(h.sum()), t(np.abs(o[h]).sum()), t(np.abs(a[h]).sum()), t(np.abs(w[h]).sum())]
            whole = np.ones(O.shape, bool)
            col = lambda k: whole & (np.arange(n) == k)[None]
            gain = lambda m: [float(np.mean(np.abs(O[i][m[i] & np.isfinite(O[i])]) - np.abs(A[i][m[i] & np.isfinite(O[i])]))) for i in range(len(O)) if (m[i] & np.isfinite(O[i])).any()]
            sides = lambda v: [sum(1 for x in v if x > 0), sum(1 for x in v if x < 0)]
            g = np.array(gain(whole))
            row = {"days": len(g), "better": int((g > 0).sum()), "worse": int((g < 0).sum()), "all": cell(whole), "locations": [cell(col(k)) + sides(gain(col(k))) for k in range(n)], "patterns": {}}
            if len(g) >= 5:                                        # neighbouring issues share weather: resample blocks of 4 days
                rng, b = np.random.default_rng(1), min(4, len(g))
                pick = (rng.integers(0, len(g), (3000, -(-len(g) // b)))[:, :, None] + np.arange(b)) % len(g)
                lo, hi = np.percentile(g[pick.reshape(3000, -1)[:, :len(g)]].mean(1), [5, 95])
                row["gain_range"] = [round(float(lo), 2), round(float(hi), 2)]
            for k in L.REGIMES:
                m = P == k if len(O) else whole
                c = cell(m)
                if c[0]:
                    x = np.array(gain(m))
                    per = {j: (cell(m & col(j)), sides(gain(m & col(j)))) for j in range(n)}
                    row["patterns"][k] = {"n": c[0], "original": c[1], "adaptive": c[2], "days": len(x), "better": int((x > 0).sum()), "worse": int((x < 0).sum()), "locations": {str(j): [y[0], y[1], y[2], *z] for j, (y, z) in per.items() if y[0]}}
            rows.append(row)
        out[ph] = rows
    kinds = [shadows[d].get("kind") for d in scored]
    md = lambda d: datetime.fromisoformat(d).strftime("%b ") + str(int(d[8:]))
    live = kinds.count("shadow")
    note = (f"{len(scored)} issue days, {md(scored[0])} to {md(scored[-1])}: {len(scored) - live} rebuilt from what was public at the time, {live} live. "
            "The original is the site's own blend, worked out by the site's own code for each saved day. Fewer days are finished for the longer ranges, and neighboring days share the same weather, so treat days 7 to 10 as an early look. This is a separate experiment from the next-day adaptive forecast above, which also uses a short-range model.") if scored else ""
    data = {"generated_utc": datetime.now(timezone.utc).isoformat(timespec="minutes"), "version": L.VERSION, "status": "experimental", "issues": scored, "note": note, "pattern_names": L.REGIMES,
            "locations": [{"id": l["id"], "name": l["neighborhood"], "area": l.get("area")} for l in at.places()], **out}
    (arc.OUT / "performance.json").write_text(json.dumps(data, separators=(",", ":")) + "\n")
    return data


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--replay", action="store_true")
    a = ap.parse_args()
    days = issues()
    if a.replay:
        recs = {d: arc.read(d) for d in days}
        M = memory(days, recs)
        want = [k for k, d in enumerate(days) if recs[d].get("kind") == "rebuilt" and "original" in recs[d] and d >= SCORED_FROM]
        learned = learn_all(M, want)
        done = {days[k]: {**shadow(M, *learned, k, recs[days[k]]), "kind": "rebuilt"} for k in want}
        REPLAY.write_bytes(gzip.compress(json.dumps(done, separators=(",", ":")).encode(), 9, mtime=0))
    else:
        try:
            save_today()
        except Exception as exc:                                # still score what is already saved
            print(f"today's issue was not saved: {type(exc).__name__}: {exc}")
        days = issues()
        M = memory(days)
    live = {d: {**r["shadow"], "kind": "shadow"} for d in days if (r := arc.read(d)).get("kind") == "live" and "shadow" in r}
    score_file({**zread(REPLAY), **live}, M)


if __name__ == "__main__":
    main()
