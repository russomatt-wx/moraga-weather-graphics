"""Blend rules for quantities that must not simply be averaged (see docs/MODELING.md).

Averaging hourly rain across models smears it: a 0.30" burst at 3 AM in one model and at 7 AM in another
becomes light rain from 3 to 7 AM that no model forecast. Totals average fine, timing does not. So:

  rain_with_model_timing  keeps the blended total but spreads it over the hours using one real model's
                          timeline (HRRR first, then RRFS, then the highest-weight model with rain).
  weighted_median         for cloud cover, so one clear and one overcast model don't make a "partly cloudy"
                          that neither forecast.
"""

TIMING_ORDER = ("HRRR", "RRFS")   # high-resolution models lead the timing when they have rain
MIN_RAIN = 0.01                   # inches over the window for a model to count as "has rain"


def weighted_median(entries):
    """Weighted median of [(value, weight), ...]; None when empty."""
    entries = sorted((v, w) for v, w in entries if w > 0)
    if not entries:
        return None
    half, acc = sum(w for _, w in entries) / 2, 0.0
    for v, w in entries:
        acc += w
        if acc >= half - 1e-12:
            return v
    return entries[-1][0]


def rain_with_model_timing(blended, series, weights):
    """Redistribute a blended hourly rain series in time using one model's own timeline.

    blended:  list of hourly blended amounts (weighted means; None where no model had data).
    series:   {model: list of that model's hourly amounts aligned to the same hours (None where missing)}.
    weights:  {model: blend weight}.
    Returns (new_series, timing_model or None). The total over the hours the timing model covers is kept
    exactly; hours it does not cover keep their blended value.
    """
    def covered(m):
        return [i for i, v in enumerate(series.get(m) or []) if isinstance(v, (int, float)) and blended[i] is not None]

    blend_total = sum(v for v in blended if v is not None)

    def wet(m):
        # A model leads the timing only if it covers the window and carries a real share of the rain,
        # so a trace in HRRR can't pull a later ECMWF storm onto the wrong hours.
        idx = covered(m)
        own = sum(series[m][i] for i in idx)
        return len(idx) >= max(6, len(blended) // 2) and own >= max(MIN_RAIN, 0.25 * blend_total)

    lead = next((m for m in TIMING_ORDER if m in series and wet(m)), None)
    if lead is None:
        others = sorted((m for m in series if m not in TIMING_ORDER and wet(m)), key=lambda m: -weights.get(m, 0))
        lead = others[0] if others else None
    if lead is None:
        return list(blended), None
    idx = covered(lead)
    total = sum(blended[i] for i in idx)
    shape = sum(max(0.0, series[lead][i]) for i in idx)
    if total <= 0 or shape <= 0:
        return list(blended), None
    out = list(blended)
    for i in idx:
        out[i] = round(total * max(0.0, series[lead][i]) / shape, 3)
    # Rounding can move the total by a few thousandths; put the difference on the wettest hour.
    diff = round(total - sum(out[i] for i in idx), 3)
    if diff:
        k = max(idx, key=lambda i: out[i])
        out[k] = round(max(0.0, out[k] + diff), 3)
    return out, lead
