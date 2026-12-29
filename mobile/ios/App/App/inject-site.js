/* Copied from www/js/inject-site.js for the iOS bundle. */
(function () {
  if (window.__dwlNativeInjected) return;
  if (!/russomatt-wx\.github\.io$/.test(location.hostname)) return;
  window.__dwlNativeInjected = true;
  try {
    var vp = document.querySelector('meta[name=viewport]');
    if (vp) vp.setAttribute('content', 'width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no,viewport-fit=cover');
    document.documentElement.classList.add('dwl-native-app');
    document.documentElement.style.touchAction = 'manipulation';
  } catch (e) {}

  var HOME = window.__DWL_APP_HOME || '';
  function goHome() {
    if (HOME) location.href = HOME;
  }

  function isInternal(url) {
    try {
      var u = new URL(url, location.href);
      if (u.protocol === 'capacitor:' || u.hostname === 'localhost') return true;
      return u.hostname === 'russomatt-wx.github.io';
    } catch (e) { return false; }
  }

  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a');
    if (!a || !a.href) return;
    if (/^https?:/i.test(a.href) && !isInternal(a.href)) {
      e.preventDefault();
      e.stopPropagation();
      if (window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.diabloNative) {
        window.webkit.messageHandlers.diabloNative.postMessage(a.href);
      } else if (window.DiabloNative && window.DiabloNative.openExternal) {
        window.DiabloNative.openExternal(a.href);
      } else {
        window.open(a.href, '_blank');
      }
    }
  }, true);

  function addHome() {
    if (!HOME || document.getElementById('dwl-app-home')) return;
    var b = document.createElement('button');
    b.id = 'dwl-app-home';
    b.type = 'button';
    b.textContent = 'App';
    b.setAttribute('aria-label', 'Back to Diablo Labs app home');
    b.style.cssText = 'position:fixed;z-index:99999;left:calc(env(safe-area-inset-left,0px) + 10px);top:calc(env(safe-area-inset-top,0px) + 8px);border:1px solid rgba(150,200,240,.35);background:rgba(3,26,48,.92);color:#fff;border-radius:999px;padding:6px 12px;font:600 13px/1 -apple-system,sans-serif;';
    b.onclick = goHome;
    document.body.appendChild(b);
  }
  if (document.body) addHome();
  else document.addEventListener('DOMContentLoaded', addHome);
})();
