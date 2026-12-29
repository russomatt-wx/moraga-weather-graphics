/* Diablo Labs units: °F/°C and mph/knots, remembered on this device.
   Times shown to people use the single label PT. */
(function (root) {
  'use strict';
  var TEMP_KEY = 'dwl-units-temp', WIND_KEY = 'dwl-units-wind';
  function read(key, ok, fallback) {
    try { var v = localStorage.getItem(key); return ok.indexOf(v) >= 0 ? v : fallback; } catch (e) { return fallback; }
  }
  function write(key, v) { try { localStorage.setItem(key, v); } catch (e) { /* private browsing */ } }
  var api = {
    temp: function () { return read(TEMP_KEY, ['F', 'C'], 'F'); },
    wind: function () { return read(WIND_KEY, ['mph', 'kt'], 'mph'); },
    setTemp: function (v) { if (v === 'F' || v === 'C') { write(TEMP_KEY, v); api.announce(); } },
    setWind: function (v) { if (v === 'mph' || v === 'kt') { write(WIND_KEY, v); api.announce(); } },
    tempF: function (f) { return api.temp() === 'C' ? (f - 32) * 5 / 9 : f; },
    tempC: function (c) { return api.temp() === 'F' ? c * 9 / 5 + 32 : c; },
    windMph: function (mph) { return api.wind() === 'kt' ? mph / 1.150779 : mph; },
    windKt: function (kt) { return api.wind() === 'mph' ? kt * 1.150779 : kt; },
    tempUnit: function () { return api.temp() === 'C' ? '°C' : '°F'; },
    windUnit: function () { return api.wind() === 'kt' ? 'kt' : 'mph'; },
    roundTempF: function (f) { return Math.round(api.tempF(f)); },
    roundWindMph: function (mph) { return Math.round(api.windMph(mph)); },
    formatTempF: function (f, digits) {
      if (!isFinite(f)) return '—';
      var v = api.tempF(f);
      return (digits ? v.toFixed(digits) : Math.round(v)) + '°';
    },
    formatWindMph: function (mph, digits) {
      if (!isFinite(mph)) return '—';
      var v = api.windMph(mph);
      return (digits ? v.toFixed(digits) : Math.round(v)) + ' ' + api.windUnit();
    },
    stampPT: function (ms, opts) {
      var d = new Date(ms);
      if (!isFinite(d)) return '';
      var o = Object.assign({ timeZone: 'America/Los_Angeles', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }, opts || {});
      delete o.timeZoneName;
      return d.toLocaleString('en-US', o) + ' PT';
    },
    announce: function () {
      try { root.dispatchEvent(new CustomEvent('dwl-units')); } catch (e) { /* old browsers */ }
    },
    bindControls: function (box) {
      if (!box) return;
      var t = box.querySelector('[data-units-temp]'), w = box.querySelector('[data-units-wind]');
      if (t) { t.value = api.temp(); t.onchange = function () { api.setTemp(t.value); }; }
      if (w) { w.value = api.wind(); w.onchange = function () { api.setWind(w.value); }; }
    }
  };
  root.DWLUnits = api;
})(typeof window === 'undefined' ? this : window);
