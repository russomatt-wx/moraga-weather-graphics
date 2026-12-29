// Today's rain total: own station first, then the town MRMS estimate, then a nearby gauge.
export function finiteRain(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 && n < 30 ? Math.round(n * 100) / 100 : null;
}

export function pickDailyRain(candidates) {
  for (const c of candidates || []) {
    const inches = finiteRain(c && c.inches);
    if (inches === null) continue;
    return {
      inches,
      source: c.source || null,
      station: c.station || null,
      estimated: !!c.estimated,
      through: c.through || null
    };
  }
  return null;
}

export function rainFields(picked) {
  if (!picked) return {};
  return {
    daily_precipitation_in: picked.inches,
    daily_precipitation_source: picked.source,
    daily_precipitation_estimated: !!picked.estimated,
    rain_station: picked.station,
    rain_through_utc: picked.through
  };
}
