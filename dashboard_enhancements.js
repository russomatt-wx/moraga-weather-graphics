(function(){
'use strict';
const $=id=>document.getElementById(id);
const ptDate=d=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Los_Angeles',year:'numeric',month:'2-digit',day:'2-digit'}).format(d);
const ptTime=d=>new Intl.DateTimeFormat('en-US',{timeZone:'America/Los_Angeles',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}).format(d)+' PT';
const escape=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function summary(){
 const root=$('weather-at-a-glance');if(!root)return;
 fetch('moraga_forecast_10day.json?summary='+Date.now(),{cache:'no-store'}).then(r=>{if(!r.ok)throw Error();return r.json()}).then(d=>{
 const dates=d.dates||[],today=ptDate(new Date());let i=dates.indexOf(today);if(i<0)i=dates.findIndex(x=>x>today);if(i<0)throw Error('No current forecast');
 const models=d.temperature_models||{};
 const weights=Object.entries(models).filter(([name,m])=>!/(EPS|GEFS)/i.test(name)&&Number.isFinite(m.high_f?.[i])&&Number.isFinite(m.low_f?.[i]));
 const avg=k=>weights.length?weights.reduce((sum,[,m])=>sum+m[k][i],0)/weights.length:null;
 const hi=avg('high_f'),lo=avg('low_f');
 const condition=d.daily_conditions?.[dates[i]]||{};
 const precip=Object.entries(d.model_daily_inches||{}).filter(([,a])=>Number.isFinite(a?.[i])).map(([,a])=>a[i]);
 const wet=precip.filter(v=>v>=0.05).length,agreement=precip.length?Math.round(100*wet/precip.length):null;
 const upcoming=dates.slice(i+1).map((date,j)=>({date,cond:d.daily_conditions?.[date],values:Object.values(d.model_daily_inches||{}).map(a=>a?.[i+1+j]).filter(Number.isFinite)}));
 const change=upcoming.find(x=>x.values.length&&x.values.filter(v=>v>=0.05).length>=Math.max(2,Math.ceil(x.values.length*.4)));
 const next=change?'Potential rain signal '+new Date(change.date+'T12:00:00').toLocaleDateString('en-US',{timeZone:'America/Los_Angeles',weekday:'short',month:'short',day:'numeric'}):'No strong multi-model rain signal in the next 10 days';
 const generated=d.generated_utc?ptTime(new Date(d.generated_utc)):'time unavailable';
 const value=v=>Number.isFinite(v)?Math.round(v)+'°':'—';
 root.innerHTML='<div class="glance-head"><strong>Moraga at a glance</strong><span>Model guidance · '+escape(dates[i])+'</span></div>'+
 '<div class="glance-grid">'+
 '<div><span>Temperature guidance</span><strong>'+value(hi)+' / '+value(lo)+'</strong><small>Unweighted model mean · high / low</small></div>'+
 '<div><span>Conditions</span><strong>'+escape((condition.icon||'')+' '+(condition.label||'Not available'))+'</strong><small>Published daily outlook</small></div>'+
 '<div><span>Rain signal</span><strong>'+(agreement===null?'—':agreement+'%')+'</strong><small>Models forecasting ≥0.05″ today ('+wet+'/'+precip.length+')</small></div>'+
 '<div><span>Marine influence</span><strong><a href="#marine">See marine tracker ↗</a></strong><small>No unverified live marine classification</small></div></div>'+
 '<p class="glance-next">'+escape(next)+'</p><p class="glance-source">Forecast dataset retrieved '+escape(generated)+'. Temperature mean is not the skill-weighted website forecast; see the <a href="#forecast">10-day forecast</a> for calibrated guidance. <a href="#observations">Station observations ↓</a></p>';
 }).catch(()=>{root.innerHTML='<p class="pending">Current summary is awaiting a valid published forecast. <a href="#forecast">Open the 10-day forecast</a>.</p>'});
}
function accuracy(){
 const el=$('skill-snapshot');if(!el)return;
 const article=el.closest('article');
 const title=article?.querySelector('h3');if(title)title.textContent='Daily high & low model bias';
 // Hide only the redundant hourly rankings; keep rainfall verification.
 for(const detail of article?.querySelectorAll(':scope > details.model-skill-details')||[]){
  if(detail.querySelector('#accuracy-results'))detail.hidden=true;
 }
 const intro=document.createElement('p');intro.className='skill-disclaimer';
 intro.textContent='High / low forecast bias · blue = cool, coral = warm';
 el.replaceChildren(intro);
 const fmt=v=>!Number.isFinite(v)?['—','#a9bdce']:Math.abs(v)<.5?['Near target','#50c6a5']:[Math.abs(v).toFixed(1)+'°F too '+(v>0?'warm':'cool'),v>0?'#ef9a91':'#8abef0'];
 fetch('model_daily_verification_latest.json?skill='+Date.now(),{cache:'no-store'})
 .then(r=>{if(!r.ok)throw Error();return r.json()}).then(data=>{
  const tabs=document.createElement('div');tabs.style.cssText='display:flex;gap:7px;flex-wrap:wrap;margin:13px 0';
  const area=document.createElement('div');
  const periods=[['7','7 days'],['30','30 days'],['90','90 days']];
  const buttons=[];
  function render(period){
   for(const [key,btn] of buttons){const active=key===period;btn.style.background=active?'#236f85':'#152b40';btn.style.borderColor=active?'#60d3e7':'#3b566d';btn.setAttribute('aria-pressed',String(active));}
   const latest=Date.parse(data.generated_utc);
   const anchor=Number.isFinite(latest)?latest:Date.now();
   const cutoff=anchor-Number(period)*86400000;
   const rows=Array.isArray(data.matches)?data.matches.filter(r=>{const t=Date.parse(r.valid_local_date+'T12:00:00Z');return Number.isFinite(t)&&t>=cutoff&&t<=anchor;}):null;
   const names=['ecmwf','gfs','icon','gem','rrfs','eps','gefs'];
   area.replaceChildren();
   const scored=names.map(name=>{
    const matches=rows?.filter(r=>r.model===name)||[];
    const score=data.model_scores?.[name];
    if(rows&&!matches.length)return null;
    if(!rows&&(!score||!score.verified_days))return null;
    const highMae=rows?matches.reduce((sum,r)=>sum+Math.abs(Number(r.high_error_f)),0)/matches.length:Number(score.high_mae_f);
    const lowMae=rows?matches.reduce((sum,r)=>sum+Math.abs(Number(r.low_error_f)),0)/matches.length:Number(score.low_mae_f);
    return {name,days:rows?matches.length:score.verified_days,mae:(highMae+lowMae)/2};
   }).filter(r=>r&&r.days>=3&&Number.isFinite(r.mae));
   const maxDays=Math.max(0,...scored.map(r=>r.days));
   const best=scored.filter(r=>r.days>=maxDays-2).sort((a,b)=>a.mae-b.mae)[0];
   const winner=document.createElement('div');
   winner.style.cssText='padding:8px 10px;margin:6px 0 8px;border:1px solid #38566b;border-radius:10px;background:#112a39;font-size:13px;color:#c6e2ed';
   winner.textContent=best?'🏆 Best overall, '+period+' days: '+best.name.toUpperCase()+' · '+best.mae.toFixed(1)+'°F average high/low error · '+best.days+' days':'Not enough comparable daily verification to rank models';
   area.append(winner);
   if(!rows){const p=document.createElement('p');p.className='skill-disclaimer';p.textContent='Historical daily records are awaiting publication. The current all-time averages are shown below.';area.append(p);}
   for(const name of names){
    const matches=rows?.filter(r=>r.model===name)||[];
    const score=data.model_scores?.[name];
    if(rows&&!matches.length)continue;
    if(!rows&&(!score||!score.verified_days))continue;
    const mean=key=>matches.length?matches.reduce((sum,r)=>sum+Number(r[key]),0)/matches.length:Number(score[key]);
    const high=fmt(mean(rows?'high_error_f':'high_bias_f')),low=fmt(mean(rows?'low_error_f':'low_bias_f'));
    const card=document.createElement('div');card.style.cssText='display:grid;grid-template-columns:62px minmax(0,1fr) minmax(0,1fr) 45px;align-items:center;gap:8px;border-bottom:1px solid #304b60;padding:10px 4px;background:transparent';
    const label=document.createElement('strong');label.textContent=name.toUpperCase()+(best&&name===best.name?' ★':'');label.style.cssText='font-size:13px;color:#e4f3fb';
    const count=document.createElement('small');count.textContent=(rows?matches.length:score.verified_days)+'d';count.style.cssText='font-size:11px;color:#9db8c9;text-align:right';
    const compact=(entry,caption)=>{const cell=document.createElement('div');cell.style.cssText='min-width:0';const cap=document.createElement('small');cap.textContent=caption;cap.style.cssText='display:block;font-size:10px;color:#9db8c9';const val=document.createElement('strong');val.textContent=entry[0].replace('°F too cool','° cool').replace('°F too warm','° warm').replace('Near target','≈0°');val.style.cssText='font-size:clamp(11px,2.9vw,14px);color:'+entry[1]+';white-space:nowrap';cell.append(cap,val);return cell};
    card.append(label,compact(high,'High bias'),compact(low,'Low bias'),count);area.append(card);

   }
   for(const name of ['rrfs','eps','gefs']){
    const matches=rows?.filter(r=>r.model===name)||[];
    const score=data.model_scores?.[name];
    if(matches.length || (score&&score.verified_days))continue;
    const card=document.createElement('div');
    card.style.cssText='display:grid;grid-template-columns:62px minmax(0,1fr) minmax(0,1fr) 45px;align-items:center;gap:8px;border-bottom:1px solid #304b60;padding:10px 4px';
    const label=document.createElement('strong');label.textContent=name.toUpperCase();label.style.cssText='font-size:13px;color:#e4f3fb';
    const status=document.createElement('span');status.textContent='Awaiting verified daily high/low history';status.style.cssText='grid-column:2 / 5;font-size:12px;color:#9db8c9';
    card.append(label,status);area.append(card);
   }
   if(!area.children.length){area.textContent='Not enough completed verification days in this period.';}
  }
  for(const [key,label] of periods){
   const btn=document.createElement('button');btn.type='button';btn.textContent=label;
   btn.style.cssText='border:1px solid #3b566d;border-radius:9px;padding:8px 12px;color:#e4f3fb;font-weight:700;cursor:pointer';
   btn.addEventListener('click',()=>render(key));buttons.push([key,btn]);tabs.append(btn);
  }
  el.replaceChildren(intro,tabs,area);
  const note=document.createElement('details');note.className='skill-disclaimer';const noteSummary=document.createElement('summary');noteSummary.textContent='Verification methodology';note.append(noteSummary);const noteText=document.createElement('p');noteText.textContent='7, 30 and 90 days are lookback windows, not guaranteed sample counts. Daily high/low matches currently begin October 19; earlier hourly observations are separate. Best model is ranked by average absolute high/low error, not bias, using models with comparable verified days. RRFS, EPS and GEFS remain unranked until verified daily high/low archives are published. Blue = too cool · Coral = too warm.';note.append(noteText);el.append(note);
  render('30');
 }).catch(()=>{el.textContent='Waiting for verified daily high and low data.'});
}
function groups(){
 const section=$('westcoast');if(!section||section.querySelector('.lab-tabbar'))return;
 const grid=section.querySelector(':scope > .grid');if(!grid)return;
 const cards=[...grid.querySelectorAll(':scope > article')];if(!cards.length)return;
 const definitions=[
  {title:'Surface & thickness',description:'Pacific synoptic composite and official surface analysis',match:/Pacific synoptic|Current Pacific surface fronts/i},
  {title:'Upper-air pattern',description:'500 hPa vorticity and 850 hPa temperature / wind',match:/upper-air model|500 hPa vorticity|850 hPa temperature/i},
  {title:'Jet stream',description:'300 hPa jet structure',match:/300 hPa jet/i},
  {title:'Atmospheric moisture',description:'Integrated vapor transport and moisture transport',match:/Integrated vapor transport/i}
 ];
 const grouped=new Set();
 for(const def of definitions){
  const members=cards.filter(card=>def.match.test(card.querySelector('h3')?.textContent||''));
  if(!members.length)continue;
  const details=document.createElement('details');details.className='pacific-group';details.open=true;
  const summary=document.createElement('summary');summary.innerHTML='<span><strong>'+escape(def.title)+'</strong><small>'+escape(def.description)+'</small></span><span aria-hidden="true" class="pacific-chevron">⌄</span>';
  details.append(summary);
  const body=document.createElement('div');body.className='pacific-group-grid';
  members.forEach(card=>{body.append(card);grouped.add(card)});
  details.append(body);grid.append(details);
 }
 for(const card of cards)if(!grouped.has(card))grid.append(card);
 grid.classList.add('pacific-organized');
}
summary();accuracy();groups();
})();
