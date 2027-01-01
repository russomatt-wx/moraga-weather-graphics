/* NOAA public imagery. No server, credentials, workflow or proxy required. */
(function(root){'use strict';
const ROOT='https://cdn.star.nesdis.noaa.gov/GOES18/ABI/SECTOR/';
const BANDS={GEOCOLOR:['Visible','True color by day. After dark, infrared clouds over fixed city lights.'],13:['Infrared','Cloud-top temperature, day and night. Colors mark the coldest, highest tops.'],'09':['Water vapor','Moisture around 20,000 ft. Dark areas are dry air.'],'08':['Upper water vapor','Moisture near jet-stream level. Dark areas are dry air.'],'10':['Lower water vapor','Moisture around 10,000 to 15,000 ft.']};
const SIZES={wus:['1000x1000','500x500'],psw:['1200x1200','600x600'],pnw:['1200x1200','600x600'],np:['1800x1080','900x540']},DETAIL={wus:'2000x2000',psw:'2400x2400',pnw:'2400x2400',np:'3600x2160'};
// NOAA prints a caption strip along the bottom of every picture; the page shows the time itself, so the strip is trimmed.
const KEEP=.973;
function utcStamp(s){if(!/^\d{11}$/.test(s))return null;const y=+s.slice(0,4),day=+s.slice(4,7),h=+s.slice(7,9),m=+s.slice(9,11);if(day<1||day>366||h>23||m>59)return null;const d=new Date(Date.UTC(y,0,day,h,m));return d.getUTCFullYear()===y?d:null;}
function parseFrames(html,sector,band,limit,small){return allFrames(html,sector,band,small).slice(-Math.min(Math.max(1,limit),48));}
function allFrames(html,sector,band,small){if(!SIZES[sector]||!BANDS[band])return [];const sizes=SIZES[sector],preferred=small?sizes.slice().reverse():sizes;
 const links=new Set([...String(html).matchAll(/href\s*=\s*["']([^"'?#]+)["']/gi)].map(m=>m[1].split('/').pop()));let selected=[];
 const detailSuffix='_GOES18-ABI-'+sector+'-'+band+'-'+DETAIL[sector]+'.jpg';
 for(const size of preferred){const suffix='_GOES18-ABI-'+sector+'-'+band+'-'+size+'.jpg';const byTime=new Map();
 for(const name of links){if(!name.endsWith(suffix))continue;const stamp=name.slice(0,-suffix.length),date=utcStamp(stamp);if(date){const f={url:ROOT+sector+'/'+band+'/'+name,date};if(links.has(stamp+detailSuffix))f.detailUrl=ROOT+sector+'/'+band+'/'+stamp+detailSuffix;byTime.set(date.getTime(),f);}}
 selected=[...byTime.values()].sort((a,b)=>a.date-b.date);if(selected.length)break;}
 return selected;}
// Evenly spaced frames from the last `hours`, always ending on the newest one.
function thin(frames,max){const step=Math.max(1,Math.ceil((frames.length-1)/(max-1)));return frames.filter((f,i)=>(frames.length-1-i)%step===0);}
function spanFrames(frames,hours,max){if(!frames.length)return [];const end=frames[frames.length-1].date.getTime();return thin(frames.filter(f=>end-f.date.getTime()<=hours*36e5),max);}
// Height of the sun, in degrees, over the middle of the West Coast view.
function sunHeight(d,lat=40,lon=-125){const R=Math.PI/180,n=d.getTime()/864e5-10957.5,g=(357.528+.9856003*n)*R,l=(280.46+.9856474*n+1.915*Math.sin(g)+.02*Math.sin(2*g))*R,e=23.439*R,ra=Math.atan2(Math.cos(e)*Math.sin(l),Math.cos(l)),dec=Math.asin(Math.sin(e)*Math.sin(l)),H=((18.697374558+24.06570982441908*n)*15+lon)*R-ra;return Math.asin(Math.sin(lat*R)*Math.sin(dec)+Math.cos(lat*R)*Math.cos(dec)*Math.cos(H))/R;}
// The most recent stretch of daylight with at least two hours in it: today's, or yesterday's before mid-morning.
function dayFrames(frames,max){let runs=[],last=0;for(const f of frames){if(sunHeight(f.date)<4)continue;const t=f.date.getTime();if(!runs.length||t-last>3*36e5)runs.push([]);runs[runs.length-1].push(f);last=t;}runs=runs.filter(a=>a[a.length-1].date-a[0].date>=72e5);return runs.length?thin(runs[runs.length-1],max):[];}
function imageLoad(url,ms=12000){return new Promise((resolve,reject)=>{const image=new Image(),timer=setTimeout(()=>{image.onload=null;image.onerror=null;reject(Error('Frame timed out'));},ms);image.onload=()=>{clearTimeout(timer);resolve(image)};image.onerror=()=>{clearTimeout(timer);reject(Error('Frame unavailable'))};image.src=url;});}

// Coordinates are CSS pixels relative to the stage center. Fit never stretches the image.
const clamp=(n,lo,hi)=>Math.max(lo,Math.min(hi,n));
function fitSize(w,h,iw,ih){if(!w||!h||!iw||!ih)return {w:0,h:0};const r=Math.min(w/iw,h/ih);return {w:iw*r,h:ih*r};}
function constrain(v,fit,w,h){const z=clamp(v.z,1,6),mx=Math.max(0,(fit.w*z-w)/2),my=Math.max(0,(fit.h*z-h)/2);return {z,x:clamp(v.x,-mx,mx),y:clamp(v.y,-my,my)};}
function zoomAt(v,z,from,to,fit,w,h){z=clamp(z,1,6);const r=z/v.z;return constrain({z,x:to.x-(from.x-v.x)*r,y:to.y-(from.y-v.y)*r},fit,w,h);}
function pinchStart(points,v){const [a,b]=points;return {v:{...v},center:{x:(a.x+b.x)/2,y:(a.y+b.y)/2},distance:Math.max(1,Math.hypot(a.x-b.x,a.y-b.y))};}
function pinchView(start,points,fit,w,h){const p=pinchStart(points,start.v);return zoomAt(start.v,start.v.z*p.distance/start.distance,start.center,p.center,fit,w,h);}
if(typeof module!=='undefined'&&module.exports){module.exports={allFrames,spanFrames,dayFrames,sunHeight,parseFrames,utcStamp,fitSize,constrain,zoomAt,pinchStart,pinchView};return;}

const $=id=>document.getElementById(id),speed=$('speed'),slider=$('scrub'),play=$('play'),previous=$('previous'),next=$('next'),status=$('status'),viewer=$('viewer'),surface=$('pan-surface'),content=$('frame-content'),expand=$('expand'),zoomin=$('zoom-in'),zoomout=$('zoom-out'),fitButton=$('fit');
let frame=$('frame'),band='GEOCOLOR',span='3',sector='wus',generation=0,list=[],index=0,timer=0,playing=false,touched=false;
const asked=new URLSearchParams(location.search).get('region');if(SIZES[asked])sector=asked;
let view={z:1,x:0,y:0},fit={w:0,h:0},area={w:0,h:0},expanded=false,detailTimer=0,detailToken=0,detail=null,detailPending='',expandedFocus=null,oldInert=[];
const points=new Map();let gesture=null,drag=null;
const format=d=>d?new Intl.DateTimeFormat('en-US',{weekday:'short',month:'short',day:'numeric',hour:'numeric',minute:'2-digit',timeZone:'America/Los_Angeles'}).format(d):'Latest image';
function timeShort(d){return d?new Intl.DateTimeFormat('en-US',{hour:'numeric',minute:'2-digit',timeZone:'America/Los_Angeles'}).format(d):'';}
function controls(){const enabled=list.length>1;[slider,play,previous,next].forEach(x=>x.disabled=!enabled);slider.max=Math.max(0,list.length-1);slider.value=index;play.innerHTML=playing?'Ⅱ <span>Pause</span>':'▶ <span>Play</span>';play.setAttribute('aria-label',playing?'Pause loop':'Play loop');}
function updateTransform(){view=constrain(view,fit,area.w,area.h);content.style.width=fit.w+'px';content.style.height=fit.h+'px';content.style.transform='translate3d(calc(-50% + '+view.x+'px),calc(-50% + '+view.y+'px),0) scale('+view.z+')';surface.classList.toggle('can-pan',view.z>1);surface.dataset.zoom=view.z.toFixed(2);$('zoom-level').textContent=Math.round(view.z*100)+'%';const available=!!(frame.naturalWidth&&frame.naturalHeight);zoomin.disabled=!available||view.z>=6;zoomout.disabled=!available||view.z<=1;fitButton.disabled=!available||view.z===1;}
function resize(){const r=surface.getBoundingClientRect(),w=r.width,h=r.height;if(!w||!h)return;const old=fit,nextFit=fitSize(w,h,frame.naturalWidth||(sector==='np'?5:1),(frame.naturalHeight||(sector==='np'?3:1))*KEEP);if(old.w&&old.h){view.x*=nextFit.w/old.w;view.y*=nextFit.h/old.h;}fit=nextFit;area={w,h};updateTransform();}
function swapImage(image){if(frame!==image){image.id='frame';image.draggable=false;frame.replaceWith(image);frame=image;}frame.alt='NOAA GOES-West '+BANDS[band][0]+' satellite imagery';resize();}
function cancelDetail(clear=true){clearTimeout(detailTimer);detailToken++;detailPending='';if(clear)detail=null;}
function showBase(){const f=list[index];if(f?.image)swapImage(f.image);}
function scheduleDetail(){clearTimeout(detailTimer);const f=list[index];if(playing||view.z<1.4||!f?.detailUrl||detail?.url===f.detailUrl||detailPending===f.detailUrl)return;
 detailTimer=setTimeout(async()=>{if(playing||view.z<1.4||list[index]!==f)return;const token=++detailToken;detailPending=f.detailUrl;try{const image=await imageLoad(f.detailUrl,20000);if(token!==detailToken||playing||view.z<1.4||list[index]!==f)return;detail={url:f.detailUrl,image};swapImage(image);}catch(e){}finally{if(token===detailToken)detailPending='';}},400);}
function zoom(z,at={x:0,y:0}){if(!frame.naturalWidth)return;view=zoomAt(view,z,at,at,fit,area.w,area.h);updateTransform();if(view.z<1.4){cancelDetail();showBase();}else scheduleDetail();}
function resetView(){view={z:1,x:0,y:0};cancelDetail();showBase();updateTransform();}
function stop(){playing=false;clearTimeout(timer);controls();scheduleDetail();}
function show(i){if(!list.length)return;const selected=(i+list.length)%list.length,changed=selected!==index;index=selected;const f=list[index];if(changed)cancelDetail();if(detail&&detail.url===f.detailUrl&&detail.image&&!playing)swapImage(detail.image);else if(f.image)swapImage(f.image);
 $('stamp').textContent=format(f.date);slider.value=index;slider.setAttribute('aria-valuetext',format(f.date)+', frame '+(index+1)+' of '+list.length);scheduleDetail();}
function tick(){if(!playing)return;show(index+1);timer=setTimeout(tick,index===list.length-1?Math.max(1200,+speed.value*3):+speed.value);}
function start(){if(list.length<2)return;cancelDetail();showBase();playing=true;controls();timer=setTimeout(tick,+speed.value);}
const press=(name,value)=>document.querySelectorAll('button[data-'+name+']').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset[name]===value)));
function source(){$('imagebox').dataset.sector=sector;$('banddesc').textContent=BANDS[band][1];$('official').href='https://www.star.nesdis.noaa.gov/GOES/sector_band.php?sat=G18&sector='+sector+'&band='+band+'&length=12';const vapor=band==='08'||band==='09'||band==='10';press('band',vapor?'09':band);press('level',band);$('wv').hidden=!vapor;press('sector',sector);press('span',span);}
async function refresh(){const gen=++generation;stop();cancelDetail();list=[];index=0;controls();source();const s=sector,b=band,phone=root.matchMedia('(max-width:600px)').matches;const dir=ROOT+s+'/'+b+'/';status.textContent='Loading…';$('stamp').textContent='Loading…';$('start').textContent='';$('end').textContent='';slider.removeAttribute('aria-valuetext');$('imagebox').classList.add('is-loading');resize();let found=[];
 try{const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),20000);try{const r=await fetch(dir,{signal:controller.signal,cache:'no-cache'});if(!r.ok)throw Error('Archive unavailable');const every=allFrames(await r.text(),s,b,phone&&s==='np'),most=phone?13:25;found=span==='day'?dayFrames(every,most):spanFrames(every,+span,most);}finally{clearTimeout(timeout);}}catch(e){}
 if(gen!==generation)return;
 if(found.length){status.textContent='Loading…';const loaded=[];let cursor=0;const queue=found.slice().reverse();await Promise.all(Array.from({length:Math.min(5,found.length)},async()=>{while(cursor<queue.length&&gen===generation){const f=queue[cursor++];try{f.image=await imageLoad(f.url,22000);if(gen!==generation)return;loaded.push(f);if(loaded.length===1){list=[f];show(0);controls();$('imagebox').classList.remove('is-loading');}$('bar').style.width=Math.round(loaded.length/found.length*100)+'%';}catch(e){}}}));if(gen!==generation)return;
 list=loaded.sort((a,b)=>a.date-b.date);if(list.length){index=list.length-1;show(index);controls();$('start').textContent=timeShort(list[0].date);$('end').textContent=timeShort(list[index].date);const age=Math.max(0,Math.round((Date.now()-list[index].date)/60000));$('bar').style.width='0';status.textContent=span==='day'?'Daylight, '+new Intl.DateTimeFormat('en-US',{weekday:'long',timeZone:'America/Los_Angeles'}).format(list[index].date):age<60?'Updated '+age+' min ago':'Last image '+(age/60).toFixed(age<600?1:0)+' hours ago';
 if(!document.hidden&&!touched&&!root.matchMedia('(prefers-reduced-motion:reduce)').matches)start();return;}}
 // Cross-origin directory access or frame retention may fail; do not fake a loop.
 const latest=dir+'latest.jpg';try{const im=await imageLoad(latest+'?t='+Math.floor(Date.now()/300000));if(gen!==generation)return;list=[{url:im.src,date:null,image:im}];$('imagebox').classList.remove('is-loading');show(0);controls();status.textContent='Only the latest image is available right now';}catch(e){if(gen!==generation)return;status.textContent='NOAA’s images aren’t loading right now';$('stamp').textContent='Unavailable';}}

// Image gesture handling is scoped to the image surface, never the frame slider or page.
const localPoint=e=>{const r=surface.getBoundingClientRect();return {x:e.clientX-r.left-r.width/2,y:e.clientY-r.top-r.height/2};};
function restartGesture(){const a=[...points.values()];gesture=a.length>=2?pinchStart(a,view):null;drag=a.length===1?{p:a[0],v:{...view}}:null;}
surface.addEventListener('pointerdown',e=>{if(e.button!==0||!frame.naturalWidth)return;if(e.pointerType==='mouse')surface.focus({preventScroll:true});points.set(e.pointerId,localPoint(e));try{surface.setPointerCapture(e.pointerId)}catch(_){}restartGesture();surface.classList.toggle('dragging',view.z>1);});
surface.addEventListener('pointermove',e=>{if(!points.has(e.pointerId))return;points.set(e.pointerId,localPoint(e));const a=[...points.values()];if(a.length>=2&&gesture){view=pinchView(gesture,a,fit,area.w,area.h);updateTransform();}else if(a.length===1&&drag&&view.z>1){view=constrain({z:drag.v.z,x:drag.v.x+a[0].x-drag.p.x,y:drag.v.y+a[0].y-drag.p.y},fit,area.w,area.h);updateTransform();}});
function finishPointer(e){if(!points.has(e.pointerId))return;points.delete(e.pointerId);restartGesture();if(!points.size){surface.classList.remove('dragging');if(view.z<1.4){cancelDetail();showBase();}else scheduleDetail();}}
['pointerup','pointercancel','lostpointercapture'].forEach(n=>surface.addEventListener(n,finishPointer));
surface.addEventListener('dblclick',e=>{if(e.pointerType==='touch')return;zoom(view.z>1?1:2,localPoint(e));});
surface.addEventListener('wheel',e=>{if(!(e.ctrlKey||e.metaKey||expanded)||!frame.naturalWidth)return;e.preventDefault();zoom(view.z*Math.exp(-e.deltaY*(e.deltaMode===1?.05:.002)),localPoint(e));},{passive:false});
zoomin.onclick=()=>zoom(view.z*1.45);zoomout.onclick=()=>zoom(view.z/1.45);fitButton.onclick=resetView;

// The fixed, safe-area-aware overlay also works on iOS without fullscreen support.
function setExpanded(on){if(expanded===on)return;expanded=on;viewer.classList.toggle('is-expanded',on);document.body.classList.toggle('satellite-expanded',on);expand.setAttribute('aria-expanded',String(on));expand.setAttribute('aria-label',on?'Close expanded satellite viewer':'Expand satellite viewer');expand.querySelector('span').textContent=on?'Close':'Expand';expand.querySelector('path').setAttribute('d',on?'M6 6l12 12M18 6 6 18':'M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5');
 if(on){expandedFocus=document.activeElement;oldInert=[...viewer.parentNode.children].filter(x=>x!==viewer&&x.tagName!=='SCRIPT').map(x=>[x,x.inert]);oldInert.forEach(([x])=>x.inert=true);viewer.setAttribute('role','dialog');viewer.setAttribute('aria-modal','true');}
 else{oldInert.forEach(([x,v])=>x.inert=v);oldInert=[];viewer.removeAttribute('role');viewer.removeAttribute('aria-modal');}
 requestAnimationFrame(()=>{resize();if(on)expand.focus({preventScroll:true});else (expandedFocus?.isConnected?expandedFocus:expand).focus({preventScroll:true});});}
function enterExpanded(){setExpanded(true);if(viewer.requestFullscreen){try{const p=viewer.requestFullscreen();if(p?.catch)p.catch(()=>{});}catch(_){}}}
function exitExpanded(){setExpanded(false);if(document.fullscreenElement===viewer&&document.exitFullscreen){try{const p=document.exitFullscreen();if(p?.catch)p.catch(()=>{});}catch(_){}}}
expand.onclick=()=>expanded?exitExpanded():enterExpanded();
document.addEventListener('fullscreenchange',()=>{if(expanded&&!document.fullscreenElement)exitExpanded();else resize();});
document.addEventListener('keydown',e=>{if(expanded&&e.key==='Escape'){e.preventDefault();exitExpanded();return;}if(expanded&&e.key==='Tab'){const focus=[...viewer.querySelectorAll('button:not([disabled]),select:not([disabled]),input:not([disabled]),[tabindex="0"]')].filter(x=>x.getClientRects().length);const i=focus.indexOf(document.activeElement);if(e.shiftKey&&i<=0){e.preventDefault();focus.at(-1)?.focus();}else if(!e.shiftKey&&i===focus.length-1){e.preventDefault();focus[0]?.focus();}}});
viewer.addEventListener('keydown',e=>{if(e.target.matches('input,select')||e.ctrlKey||e.metaKey||e.altKey)return;const key=e.key;if(e.shiftKey&&['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(key)){e.preventDefault();const dx=key==='ArrowLeft'?40:key==='ArrowRight'?-40:0,dy=key==='ArrowUp'?40:key==='ArrowDown'?-40:0;view=constrain({z:view.z,x:view.x+dx,y:view.y+dy},fit,area.w,area.h);updateTransform();return;}if(['ArrowLeft','ArrowRight'].includes(key)){e.preventDefault();stop();show(index+(key==='ArrowLeft'?-1:1));}else if(key==='+'||key==='='){e.preventDefault();zoom(view.z*1.45);}else if(key==='-'){e.preventDefault();zoom(view.z/1.45);}else if(key==='0'){e.preventDefault();resetView();}else if(key===' '&&e.target===surface){e.preventDefault();playing?stop():start();}});
if(root.ResizeObserver)new ResizeObserver(resize).observe(surface);else root.addEventListener('resize',resize);
document.querySelectorAll('[data-band]').forEach(b=>b.onclick=()=>{if(b.getAttribute('aria-pressed')!=='true'){band=b.dataset.band;touched=false;refresh();}});
document.querySelectorAll('[data-sector]').forEach(b=>{if(b.tagName==='BUTTON')b.onclick=()=>{if(b.dataset.sector!==sector){sector=b.dataset.sector;view={z:1,x:0,y:0};touched=false;refresh();}}});
document.querySelectorAll('[data-span]').forEach(b=>b.onclick=()=>{if(b.dataset.span!==span){span=b.dataset.span;touched=false;refresh();}});
document.querySelectorAll('[data-level]').forEach(b=>b.onclick=()=>{if(b.dataset.level!==band){band=b.dataset.level;touched=false;refresh();}});
$('refresh').onclick=refresh;play.onclick=()=>{touched=playing;playing?stop():start();};previous.onclick=()=>{stop();show(index-1)};next.onclick=()=>{stop();show(index+1)};slider.oninput=()=>{const selected=+slider.value;stop();show(selected)};speed.onchange=()=>{if(playing){clearTimeout(timer);timer=setTimeout(tick,+speed.value)}};document.addEventListener('visibilitychange',()=>{if(document.hidden)stop()});refresh();
})(typeof window!=='undefined'?window:this);
