/* Today's observed rainfall on the Local current-conditions card.
   Missing is not zero: null / undefined / '' stay missing, and 0 is a dry day. */
(function (root) {
  'use strict';
  function rainInches(ob) {
    if (!ob) return null;
    var raw = ob.daily_precipitation_in;
    if (raw === null || raw === undefined || raw === '') raw = ob.precip_today_in;
    if (raw === null || raw === undefined || raw === '') return null;
    var n = Number(raw);
    return Number.isFinite(n) && n >= 0 ? n : null;
  }
  function rainEstimated(ob) {
    if (!ob) return false;
    if (ob.daily_precipitation_estimated === true) return true;
    var src = String(ob.daily_precipitation_source || '') + ' ' + String(ob.rain_station || '');
    return /mrms|rtma|stage\s*iv|estimate|radar/i.test(src);
  }
  function formatRainToday(inches, estimated) {
    if (!Number.isFinite(inches) || inches < 0) return '—';
    return (estimated ? '≈' : '') + inches.toFixed(2) + '″';
  }
  function rainTodayLabel(ob) {
    var n = rainInches(ob);
    return formatRainToday(n, rainEstimated(ob) && Number.isFinite(n));
  }
  var api = { rainInches: rainInches, rainEstimated: rainEstimated, formatRainToday: formatRainToday, rainTodayLabel: rainTodayLabel };
  root.DWLRainToday = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
