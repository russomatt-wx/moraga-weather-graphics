/* Responsive Local dashboard and Lab navigation, adapted from #11.
   Only presentation: retain the same live forecast nodes and handlers. */
(function(root){
  'use strict';
  function scrollState(el){
    const max=Math.max(0,el.scrollWidth-el.clientWidth);
    return {left:el.scrollLeft>4,right:max>4&&el.scrollLeft<max-4,max};
  }
  function updateFade(el){
    if(!el)return {left:false,right:false,max:0};
    const state=scrollState(el);
    el.classList.toggle('is-fade-left',state.left);
    el.classList.toggle('is-fade-right',state.right);
    return state;
  }
  function bindFade(el,onChange){
    if(!el||el.dataset.fadeBound)return;
    el.dataset.fadeBound='1';
    const run=()=>{const state=updateFade(el);if(onChange)onChange(state);};
    el.addEventListener('scroll',run,{passive:true});
    root.addEventListener('resize',run);
    if('ResizeObserver' in root)new ResizeObserver(run).observe(el);
    if('MutationObserver' in root)new MutationObserver(run).observe(el,{childList:true,subtree:true});
    run();setTimeout(run,400);setTimeout(run,1600);
  }
  // Comment anchors are kept for every moved node; phone order and identity return exactly.
  function dashboard(doc,shell,left,right){
    if(!shell||!left.length||!right.length||[...left,...right].some(n=>n.parentNode!==shell))return null;
    const grid=doc.createElement('div'),primary=doc.createElement('div'),secondary=doc.createElement('div');
    grid.className='readout-dashboard';primary.className='readout-primary';secondary.className='readout-secondary';
    grid.appendChild(primary);grid.appendChild(secondary);
    const nodes=[...left,...right], anchors=nodes.map(node=>{
      const anchor=doc.createComment('Local responsive position');
      shell.insertBefore(anchor,node);
      return [anchor,node];
    });
    shell.insertBefore(grid,anchors[0][0]);
    left.forEach(node=>primary.appendChild(node));right.forEach(node=>secondary.appendChild(node));
    return {unmount(){
      anchors.forEach(([anchor,node])=>{shell.insertBefore(node,anchor);anchor.remove();});
      grid.remove();
    }};
  }
  let mounted=null;
  function localDesktopLayout(){
    const shell=document.getElementById('public-shell');
    if(!shell)return;
    if(!root.matchMedia('(min-width: 1100px)').matches){if(mounted){mounted.unmount();mounted=null;}return;}
    if(mounted)return;
    const select=(...selectors)=>selectors.map(s=>shell.querySelector(':scope > '+s)).filter(Boolean);
    const v2=document.documentElement.classList.contains('v2');
    const left=v2?select('.v2-days','.v2-out'):select('section[aria-label="10-day forecast"]','#public-sofar');
    const right=v2?select('.v2-cards','.v2-credit','.v2-side'):select('#public-radar','#public-temp-map','.public-outlook','#public-wear');
    // A partially initialized view must stay in its known original layout.
    if(!left.length||right.length<(v2?2:3))return;
    mounted=dashboard(document,shell,left,right);
  }
  function movement(){return root.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth';}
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
      // ResizeObserver also catches the Lab becoming visible and the sticky nav wrapping.
      var navHeight=nav.getBoundingClientRect().height;
      if(navHeight>0)nav.parentElement.style.setProperty('--readout-lab-nav-height',Math.ceil(navHeight)+'px');
      var state = updateFade(nav) || { left: false, right: false, max: 0 };
      var wrapped = getComputedStyle(nav).flexWrap === 'wrap' && nav.scrollWidth <= nav.clientWidth + 4;
      tools.hidden = wrapped && window.matchMedia('(min-width: 1100px)').matches;
      prev.disabled = !state.left;
      next.disabled = !state.right;
      if (wrapped) {
        nav.classList.remove('is-fade-left', 'is-fade-right');
      }
    }
    prev.addEventListener('click', function () { nav.scrollBy({ left: -Math.max(180, nav.clientWidth * 0.7), behavior: movement() }); });
    next.addEventListener('click', function () { nav.scrollBy({ left: Math.max(180, nav.clientWidth * 0.7), behavior: movement() }); });
    jump.addEventListener('change', function () {
      var href = jump.value;
      if (!href) return;
      if (href.charAt(0) === '#') {
        var target = document.querySelector(href);
        if (target) target.scrollIntoView({ behavior: movement(), block: 'start' });
        var link = nav.querySelector('a[href="' + href + '"]');
        if (link) link.scrollIntoView({ inline: 'center', block: 'nearest', behavior: movement() });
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


  function run(){
    localDesktopLayout();root.addEventListener('resize',localDesktopLayout);
    hourlyCue();labNav();labInnerStrips();
    setTimeout(labInnerStrips,600);setTimeout(labInnerStrips,1800);
    if('MutationObserver' in root){
      const main=document.querySelector('main');
      if(main)new MutationObserver(labInnerStrips).observe(main,{childList:true,subtree:true});
    }
  }
  if(typeof module!=='undefined'&&module.exports)module.exports={scrollState,dashboard};
  else if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',run);
  else run();
})(typeof window!=='undefined'?window:this);
