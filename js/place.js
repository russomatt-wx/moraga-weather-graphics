/* Keep the neighborhood the reader picked while they move between Local, Map, Lab, Marine and Station. */
(function (root) {
  'use strict';
  var KEY = 'wx-selected-city';
  function known(key) {
    var list = root.DWL_LOCATIONS || [];
    if (!key) return false;
    if (!list.length) return true;
    return list.some(function (l) { return l.key === key; });
  }
  function get() {
    try {
      var q = new URLSearchParams(location.search);
      var fromUrl = q.get('city') || q.get('loc');
      if (known(fromUrl)) return fromUrl;
      var saved = localStorage.getItem(KEY);
      if (known(saved)) return saved;
      var fav = localStorage.getItem('wx-favorite-city');
      if (known(fav)) return fav;
    } catch (e) { /* private browsing */ }
    return 'Moraga';
  }
  function set(key) {
    if (!known(key)) return get();
    try { localStorage.setItem(KEY, key); } catch (e) { /* private browsing */ }
    return key;
  }
  root.DWLPlace = { get: get, set: set, key: KEY };
})(typeof window === 'undefined' ? this : window);
