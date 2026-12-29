/* Diablo Labs polish: overflow cues for horizontal strips and easier Lab jumping. */
(function () {
  'use strict';

  function updateFade(el) {
    if (!el) return;
    var max = el.scrollWidth - el.clientWidth;
    var left = el.scrollLeft > 4;
    var right = max > 4 && el.scrollLeft < max - 4;
    el.classList.toggle('is-fade-left', left);
    el.classList.toggle('is-fade-right', right);
    return { left: left, right: right, max: max };
  }

  function bindFade(el, onChange) {
    if (!el || el.dataset.fadeBound) return;
    el.dataset.fadeBound = '1';
    var run = function () {
      var state = updateFade(el);
      if (onChange) onChange(state || { left: false, right: false, max: 0 });
    };
    el.addEventListener('scroll', run, { passive: true });
    window.addEventListener('resize', run);
    if ('ResizeObserver' in window) new ResizeObserver(run).observe(el);
    run();
    setTimeout(run, 400);
    setTimeout(run, 1600);
  }

  function localDesktopLayout() {
    if (document.documentElement.classList.contains('v2')) return;
    var shell = document.getElementById('public-shell');
    var sofar = document.getElementById('public-sofar');
    var map = document.getElementById('public-temp-map');
    var radar = document.getElementById('public-radar');
    var status = document.getElementById('public-station-status');
    if (!shell || !map || !radar || !status) return;
    var side = shell.querySelector(':scope > .local-side');
    var wide = window.matchMedia('(min-width: 1100px)').matches;
    if (wide && !side) {
      side = document.createElement('div');
      side.className = 'local-side';
      map.parentNode.insertBefore(side, sofar || map);
      if (sofar) side.appendChild(sofar);
      side.appendChild(map);
      side.appendChild(radar);
    } else if (!wide && side) {
      if (sofar) status.parentNode.insertBefore(sofar, status);
      status.parentNode.insertBefore(map, status);
      status.parentNode.insertBefore(radar, status);
      side.remove();
    }
  }

  function hourlyCue() {
    var panel = document.querySelector('#public-shell .dwl-panel[aria-label="Next 24 hours"]');
    var strip = document.getElementById('public-hourly');
    if (!panel || !strip) return;
    if (!panel.querySelector('.hourly-scroll-cue')) {
      var cue = document.createElement('span');
      cue.className = 'hourly-scroll-cue';
      cue.setAttribute('aria-hidden', 'true');
      panel.appendChild(cue);
    }
    bindFade(strip, function (state) {
      panel.classList.toggle('can-scroll-right', !!state.right);
    });
    document.querySelectorAll('html.v2 .v2-strip').forEach(function (el) { bindFade(el); });
  }

  function labNav() {
    var nav = document.querySelector('main > nav[aria-label="Weather dashboard sections"]');
    if (!nav || nav.dataset.polishNav) return;
    nav.dataset.polishNav = '1';

    var tools = document.createElement('div');
    tools.className = 'lab-nav-tools';
    var prev = document.createElement('button');
    prev.type = 'button';
    prev.className = 'lab-nav-arrow';
    prev.setAttribute('aria-label', 'Show earlier Lab sections');
    prev.textContent = '‹';
    var jump = document.createElement('select');
    jump.className = 'lab-jump';
    jump.setAttribute('aria-label', 'Jump to a Lab section');
    var placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = 'Jump to section';
    jump.appendChild(placeholder);
    Array.prototype.forEach.call(nav.querySelectorAll('a'), function (a) {
      var opt = document.createElement('option');
      opt.value = a.getAttribute('href') || '';
      opt.textContent = a.textContent.trim();
      jump.appendChild(opt);
    });
    var next = document.createElement('button');
    next.type = 'button';
    next.className = 'lab-nav-arrow';
    next.setAttribute('aria-label', 'Show later Lab sections');
    next.textContent = '›';
    tools.appendChild(prev);
    tools.appendChild(jump);
    tools.appendChild(next);
    nav.parentNode.insertBefore(tools, nav);

    function syncTools() {
      var state = updateFade(nav) || { left: false, right: false, max: 0 };
      var wrapped = getComputedStyle(nav).flexWrap === 'wrap' && nav.scrollWidth <= nav.clientWidth + 4;
      tools.hidden = wrapped && window.matchMedia('(min-width: 1100px)').matches;
      prev.disabled = !state.left;
      next.disabled = !state.right;
      if (wrapped) {
        nav.classList.remove('is-fade-left', 'is-fade-right');
      }
    }
    prev.addEventListener('click', function () { nav.scrollBy({ left: -Math.max(180, nav.clientWidth * 0.7), behavior: 'smooth' }); });
    next.addEventListener('click', function () { nav.scrollBy({ left: Math.max(180, nav.clientWidth * 0.7), behavior: 'smooth' }); });
    jump.addEventListener('change', function () {
      var href = jump.value;
      if (!href) return;
      if (href.charAt(0) === '#') {
        var target = document.querySelector(href);
        if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
        var link = nav.querySelector('a[href="' + href + '"]');
        if (link) link.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
      } else {
        location.href = href;
      }
      jump.value = '';
    });
    bindFade(nav, syncTools);
    window.addEventListener('resize', syncTools);
    syncTools();
  }

  function labInnerStrips() {
    document.querySelectorAll('.rl-tabs-scroll, .rl-picker, .rl-tabs').forEach(function (el) { bindFade(el); });
  }

  function run() {
    localDesktopLayout();
    window.addEventListener('resize', localDesktopLayout);
    hourlyCue();
    labNav();
    labInnerStrips();
    // Lab tab bars and the regional site picker are created after first paint.
    setTimeout(labInnerStrips, 600);
    setTimeout(labInnerStrips, 1800);
    if ('MutationObserver' in window) {
      var watch = document.getElementById('regional-lab') || document.querySelector('main');
      if (watch) new MutationObserver(labInnerStrips).observe(watch, { childList: true, subtree: true });
      var main = document.querySelector('main');
      if (main && main !== watch) new MutationObserver(labInnerStrips).observe(main, { childList: true, subtree: true });
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run);
  else run();
})();
