#!/usr/bin/env python3
"""Ten-day adaptive learning: what each source gets wrong at each lead time in each weather pattern. SHADOW ONLY.

For every issue day and each of its ten rows: correct each source's high and low by how it missed on past days that looked
like this one *at the same lead time*, as strongly as that has been helping lately, then combine the corrected sources with weights learned for
that lead time, then mix with the published forecast. With little evidence every step falls back toward the published
forecast. Only outcomes at least LAG_DAYS old at the issue day are used. Inputs: scripts/ten_day_archive.py.
"""
import json
import sys
from datetime import date, timedelta
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
import adaptive_temps as at  # noqa: E402
import ten_day_archive as arc  # noqa: E402

VERSION = "ten-day-1"
ROWS, LAG_DAYS, MIN_DAYS = arc.ROWS, at.LAG_DAYS, 20
SOURCES = ("noaa_gefs", "noaa_gfs", "ecmwf_open", "nws")
SEASON_DAYS = 45
# width: how alike a past day must be; region / local: days of evidence to trust half of each part. See docs/TEN_DAY.md.
TUNING = {"width": .5, "region": 1, "local": 3}
FIELDS = arc.FIELDS

REGIMES = {"river": "Atmospheric river", "front": "Frontal passage", "rain": "Other rain", "offshore": "Offshore flow", "inversion": "Calm, clear inversion",
           "marine": "Marine influence", "ridge": "Ridge", "trough": "Trough", "mixed": "No dominant pattern"}


def shift(d, k):
    return (date.fromisoformat(d) + timedelta(days=k)).isoformat()


def regimes(table):
    """One forecast weather pattern per location from the predictors [location][field]. First match wins."""
    f = dict(zip(FIELDS, np.asarray(table, float).T))
    n = len(f["rain"])
    out = np.full(n, "mixed", object)
    known = np.isfinite(f["ridge"]) & np.isfinite(f["rain"])
    dry = f["rain"] < 1
    out[f["ridge"] <= -40] = "trough"
    out[f["ridge"] >= 40] = "ridge"
    out[dry & (f["onshore"] >= 6) & (f["offshore_gradient"] < 4)] = "marine"
    out[dry & (f["night_cloud"] < 35) & (f["night_wind"] < 5)] = "inversion"
    out[dry & (f["offshore_gradient"] >= 6) & (f["humidity"] < 70)] = "offshore"
    out[f["rain"] >= 2.5] = "rain"
    out[(f["rain"] >= 2.5) & (np.abs(f["t850_change"]) >= 3)] = "front"
    out[(f["rain"] >= 5) & (f["pwat"] >= 25) & (f["vapor_flux"] >= 350)] = "river"     # moisture and wind together, never either alone
    out[~known] = "mixed"
    return out


class Memory:
    """All saved issues as arrays: fc[source][phase] and pattern fields by [issue][row][location]."""

    def __init__(self, days, ids, obs, records=None):
        self.days, self.ids = days, ids
        n, m = len(days), len(ids)
        self.fc = {s: np.full((2, n, ROWS, m), np.nan) for s in SOURCES + arc.FEED_MODELS}
        self.pat = np.full((n, ROWS, m, len(FIELDS)), np.nan)
        self.obs = np.full((2, n, ROWS, m), np.nan)
        for a, d in enumerate(days):
            r = (records or {}).get(d) or arc.read(d)
            at_ = [r["ids"].index(i) if i in r["ids"] else None for i in ids]
            pick = lambda rows: [[row[k] if k is not None else None for k in at_] for row in rows]
            for s, t in r["models"].items():
                for p, ph in enumerate(("high", "low")):
                    self.fc[s][p, a] = np.array(pick(t[ph]), float)
            if "predictors" in r:
                blank = [None] * len(FIELDS)
                self.pat[a] = np.array([[row[k] if k is not None else blank for k in at_] for row in r["predictors"]], float)
            for q in range(ROWS):
                o = obs.get(shift(d, q), {})
                self.obs[:, a, q] = np.array([o.get(i, [None, None]) for i in ids], float).T
        self.own = ids.index("moraga") if "moraga" in ids else None

    def known(self, a, q):
        """Earlier issues whose row q was observed by the time issue a was made."""
        t = at.ordinal(self.days[a])
        return [b for b in range(a) if at.ordinal(self.days[b]) + q <= t - LAG_DAYS]

    def corrected(self, s, p, a, q, tuning=TUNING):
        """Source s, phase p, issue a, row q with its learned error removed: (values, correction, days of evidence)."""
        now, k = self.fc[s][p, a, q], self.known(a, q)
        if len(k) < MIN_DAYS or not np.isfinite(now).any():
            return now, np.zeros(len(now)), np.zeros(len(now))
        err, past, cur = self.fc[s][p, k, q] - self.obs[p, k, q], self.pat[k, q], self.pat[a, q]
        if tuning is None or not np.isfinite(cur).all(1).any():
            tuning, past, cur = {**(tuning or TUNING), "width": 1e6}, np.zeros_like(past), np.zeros_like(cur)
        drop = ~np.isfinite(past).any((0, 1))                 # a field no past day has
        past, cur = past[..., ~drop], np.nan_to_num(cur[..., ~drop])
        c, n = at.pattern_correction(err, past, [shift(self.days[b], q) for b in k], cur, shift(self.days[a], q), self.own, **tuning)
        return now - c, c, n


def weights(errs, prior=30):
    """Weights for sources from their corrected past misses [source][...]: inverse mean squared error, pulled toward equal by `prior` days."""
    out = []
    for e, days in errs:
        out.append((np.nanmean(e ** 2) if days else np.nan, days))
    mse = np.array([m for m, _ in out])
    n = min(d for _, d in out)
    if not np.isfinite(mse).all():
        return np.ones(len(mse)) / len(mse)
    w = 1 / np.maximum(mse, .5)
    return (n * w / w.sum() + prior / len(w)) / (n + prior)


MIX = {"high": .5, "low": .75}   # share of the corrected guidance where the pattern is familiar; the rest is the published forecast
FAMILIAR = 2                # days of similar evidence at which half of that share is used
WEIGHT_ISSUES = 120         # most recent finished issues used to weigh the sources
CHECK_ISSUES = 15           # most recent finished issues used to check that a correction is really helping
TRUST = np.array([0, .25, .5, .75, 1])
DEPTH = WEIGHT_ISSUES + 2 * CHECK_ISSUES


def learn(M, issues):
    """Full correction and evidence for every source, phase, issue and row: arrays [source][phase][issue][row][location]."""
    shape = (len(SOURCES), 2, len(M.days), ROWS, len(M.ids))
    cor, ev = np.full(shape, np.nan), np.zeros(shape)
    for i, s in enumerate(SOURCES):
        for a in issues:
            for q in range(ROWS):
                if len(M.known(a, q)) >= MIN_DAYS:
                    for p in (0, 1):
                        _, cor[i, p, a, q], ev[i, p, a, q] = M.corrected(s, p, a, q)
    return cor, ev


def checked(M, cor):
    """Turn each correction down (0 to 100%) to the strength that would have worked best over the last CHECK_ISSUES finished
    issues. A pattern learned in one kind of season (tule fog, say) can point the wrong way in the next; this notices.
    Returns (values, trust [source][phase][issue][row])."""
    val, trust = np.full(cor.shape, np.nan), np.zeros(cor.shape[:4])
    town = np.arange(len(M.ids)) != (M.own if M.own is not None else -1)
    if not town.any():
        town[:] = True
    for i, s in enumerate(SOURCES):
        for p in (0, 1):
            for q in range(ROWS):
                f, c = M.fc[s][p, :, q], cor[i, p, :, q]
                e = np.stack([np.nanmean(np.abs(f - g * c - M.obs[p, :, q])[:, town], 1) for g in TRUST], 1)
                for a in range(len(M.days)):
                    if not np.isfinite(c[a]).any():
                        continue
                    h = [b for b in M.known(a, q) if np.isfinite(e[b, 0])][-CHECK_ISSUES:]
                    trust[i, p, a, q] = TRUST[np.argmin(e[h].mean(0) + .1 * np.abs(TRUST - .5))] if len(h) >= 5 else 0
                    val[i, p, a, q] = f[a] - trust[i, p, a, q] * c[a]
    return val, trust


def source_weights(M, val, p, a, q, who):
    """{source: weight} for row q at issue a, from corrected misses already known then on rows q-1 to q+1 (the same rows for every
    source: NWS ends at day 7). who: which locations to judge by."""
    recent = lambda x: M.known(a, x)[-WEIGHT_ISSUES:]
    has = lambda i, x: any(np.isfinite(val[i, p, b, x]).any() for b in recent(x)[-5:])
    use = [i for i in range(len(SOURCES)) if np.isfinite(val[i, p, a, q]).any()]
    rows = [x for x in (q - 1, q, q + 1) if 0 <= x < ROWS and all(has(i, x) for i in use)]
    errs = []
    for i in use:
        e = [(val[i, p, recent(x), x] - M.obs[p, recent(x), x])[:, who].ravel() for x in rows]
        errs.append((np.concatenate(e) if e else np.array([np.nan]), len(recent(q)) if e else 0))
    return dict(zip(use, weights(errs))) if use else {}


def forecast(M, val, ev, a, original):
    """Adaptive highs and lows for issue a: (values [phase][row][location], guidance, weights). original: [phase][row][location]."""
    n = len(M.ids)
    base = np.array(original, float)
    out, guide = base.copy(), np.full((2, ROWS, n), np.nan)
    own = np.arange(n) == (M.own if M.own is not None else -1)
    used = {}
    for p, ph in enumerate(("high", "low")):
        for q in range(ROWS):
            for name, who in (("region", ~own), ("moraga", own)):
                if not who.any():
                    continue
                w = source_weights(M, val, p, a, q, who)
                num, den, seen = np.zeros(n), np.zeros(n), np.zeros(n)
                for i, x in w.items():
                    v = val[i, p, a, q]
                    ok = np.isfinite(v)
                    num[ok] += x * v[ok]
                    den[ok] += x
                    seen[ok] += x * ev[i, p, a, q][ok]
                have = who & (den > 0)
                guide[p, q, have] = num[have] / den[have]
                familiar = np.where(have, seen / np.maximum(den, 1e-9), 0)
                share = MIX[ph] * familiar / (familiar + FAMILIAR)
                ok = have & np.isfinite(base[p, q])
                out[p, q, ok] = (1 - share[ok]) * base[p, q, ok] + share[ok] * guide[p, q, ok]
                used.setdefault(name, {}).setdefault(ph, []).append({SOURCES[i]: round(float(x), 2) for i, x in w.items()})
    bad = out[0] < out[1] + 1                                    # a high must stay above its low: keep the published pair
    for p in (0, 1):
        out[p][bad] = base[p][bad]
    return out, guide, used
