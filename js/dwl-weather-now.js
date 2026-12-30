/* Weather Now: public-facing, evidence-led local weather update.
   Uses only existing public feeds and the existing Local observation request. No paid writer. */
(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.DWLWeatherNow=api.controller(root);
})(typeof window!=='undefined'?window:globalThis,function(){
  'use strict';
  const MIN=60000, HOUR=60*MIN, CHECK=10*MIN;
  const BASE='https://raw.githubusercontent.com/russomatt-wx/moraga-weather-graphics/';
  const finite=x=>typeof x==='number'&&Number.isFinite(x);
  const stamp=x=>typeof x==='string'?Date.parse(x):NaN;
  const fresh=(t,now,max)=>finite(t)&&t<=now+5*MIN&&now-t<=max;
  const pacific=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Los_Angeles',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
  const local=t=>{const p=Object.fromEntries(pacific.formatToParts(t).map(q=>[q.type,q.value]));return p.year+'-'+p.month+'-'+p.day+'T'+p.hour+':'+p.minute;};
  const clock=t=>new Intl.DateTimeFormat('en-US',{timeZone:'America/Los_Angeles',hour:'numeric',minute:'2-digit'}).format(t);
  const currentHour=t=>local(t).slice(0,13)+':00';
  const observed=(ob,now)=>{
    const at=stamp(ob?.observed_utc);
    // The public Local page also displays NOAA model-based estimates; never call these station observations.
    if(!fresh(at,now,75*MIN)||ob.station_selection==='estimate'||!finite(ob.temperature_f))return null;
    return {at,temp:ob.temperature_f,sky:typeof ob.sky?.text==='string'?ob.sky.text.toLowerCase():'',wind:finite(ob.wind_mph)?ob.wind_mph:null,gust:[ob.wind_gust_mph,ob.wind_gust_speed_mph,ob.gust_mph].find(finite)};
  };
  function radarAt(feed,id,now){
    const at=stamp(feed?.now?.utc), val=feed?.now?.towns?.[id];
    if(!fresh(at,now,25*MIN)||!Array.isArray(val)||!finite(val[0])||val[0]<0||val[0]>1||!finite(val[1])||val[1]<0||val[1]>20)return null;
    return {at,share:val[0],rate:val[1],wet:val[0]>=.25};
  }
  function outlook(short,loc,now){
    const at=stamp(short?.generated_utc),h=short?.hourly;
    if(!fresh(at,now,3*HOUR)||!finite(short?.latitude)||!finite(short?.longitude)||Math.abs(short.latitude-loc.lat)>.002||Math.abs(short.longitude-loc.lon)>.002||!Array.isArray(h?.time))return null;
    // Use complete *future* hours, not the partially elapsed current hour. Require unambiguous
    // local timestamps (the repeated fall-back hour is ignored) and contiguous coverage.
    const times=[1,2,3].map(i=>currentHour(now+i*HOUR));
    if(new Set(times).size!==3)return null;
    const slots=times.map(t=>{const i=h.time.indexOf(t);
      if(i<0||h.time.lastIndexOf(t)!==i)return null;
      const p=h.precipitation_probability?.[i],a=h.precipitation?.[i],c=h.cloud_cover?.[i],temp=h.temperature_2m?.[i];
      return {p:finite(p)&&p>=0&&p<=100?p:null,a:finite(a)&&a>=0&&a<=20?a:null,c:finite(c)&&c>=0&&c<=100?c:null,temp:finite(temp)&&temp>=-50&&temp<=140?temp:null};});
    if(slots.some(x=>!x))return null;
    const probs=slots.map(x=>x.p), amount=slots.map(x=>x.a), temps=slots.map(x=>x.temp), clouds=slots.map(x=>x.c);
    const all=x=>x.every(finite), max=x=>Math.max(...x);
    const likely=all(probs)&&probs.filter(p=>p>=60).length>=2;
    const wet=all(amount)&&amount.some(x=>x>=.01);
    const dry=all(probs)&&all(amount)&&max(probs)<30&&max(amount)<.01;
    const some=all(probs)&&max(probs)>=40;
    const cooling=all(temps)&&temps[2]-temps[0]<=-4, warming=all(temps)&&temps[2]-temps[0]>=4;
    const clearing=all(clouds)&&clouds[0]>=70&&clouds[2]<=40;
    return {at,likely,wet,dry,some,cooling,warming,clearing,temps,clouds,cloudy:all(clouds)&&clouds.every(c=>c>=75),clear:all(clouds)&&clouds.every(c=>c<=30)};
  }
  function frontContext(feed,loc,now){
    const regionalAt=stamp(feed?.generated_at),a=feed?.regional?.nws_discussions?.[loc.nws_office],at=stamp(a?.issued);
    if(!fresh(regionalAt,now,2*HOUR)||!fresh(at,now,6*HOUR)||local(at).slice(0,10)!==local(now).slice(0,10))return null;
    const s=typeof a.short_term==='string'?a.short_term.slice(0,1050).replace(/\s+/g,' '):'';
    const m=s.match(/\b((?:powerful|strong|vigorous)\s+)?cold front\b/i);if(!m)return null;
    const near=s.slice(Math.max(0,m.index-100),m.index+m[0].length+210);
    if(!/\b(?:will|is|continues to|expected to)\s+(?:push|move|cross|sweep|pass|advance|progress|track)/i.test(near)||!/\b(?:this afternoon|this evening|tonight|today|overnight)\b/i.test(near)||!/\b(?:our area|Bay Area|North Bay|East Bay|region|Valley)\b/i.test(near))return null;
    return {at,strong:!!m[1]};
  }
  function activeWindAlert(bundle,now){
    if(!bundle||!fresh(bundle.checked,now,15*MIN)||!Array.isArray(bundle.items))return null;
    const rank={'High Wind Warning':2,'Wind Advisory':1};
    const matches=bundle.items.filter(x=>{
      const p=x?.properties||x;
      const start=stamp(p?.onset||p?.effective||p?.sent),end=stamp(p?.ends||p?.expires);
      return !x?._nearby&&!x?._upcoming&&!!rank[p?.event]&&finite(start)&&start<=now&&finite(end)&&end>now&&p.status!=='Test'&&p.messageType!=='Cancel';
    }).map(x=>{
      const p=x.properties||x;
      return {event:p.event,rank:rank[p.event],end:stamp(p.ends||p.expires),at:stamp(p.sent||p.effective)||bundle.checked};
    }).sort((a,b)=>b.rank-a.rank||a.end-b.end);
    return matches[0]||null;
  }
  function alertUntil(end,now){
    const t=clock(end).replace(':00','');
    if(end-now<=12*HOUR)return t;
    return new Intl.DateTimeFormat('en-US',{timeZone:'America/Los_Angeles',weekday:'short'}).format(end)+' '+t;
  }
  function build(loc,feeds={},now=Date.now()){
    if(!loc?.id||!loc?.place||!finite(loc.lat)||!finite(loc.lon))return null;
    const place=loc.place,ob=observed(feeds.observation,now),r=radarAt(feeds.radar,loc.id,now),f=outlook(feeds.short,loc,now),alert=activeWindAlert(feeds.alerts,now);
    if(!ob&&!r&&!f&&!alert)return null;
    const obsWet=!!(ob&&/\brain\b|drizzl|shower|thunderstorm/.test(ob.sky));
    const obsFog=!!(ob&&/\bfog\b|mist/.test(ob.sky));
    const obsHeavy=!!(ob&&/heavy rain|heavy shower/.test(ob.sky));
    const obsWind=!!(ob&&((finite(ob.gust)&&ob.gust>=30)||(finite(ob.wind)&&ob.wind>=20)));
    const raining=!!(r?.wet||obsWet);
    const front=r?.wet&&r.share>=.5?frontContext(feeds.regional,loc,now):null;
    const parts=[], sources={};
    if(alert){
      const wind=alert.rank===2?'Strong, potentially damaging gusts':'Gusty winds';
      let lead=wind+' remain possible until '+alertUntil(alert.end,now)+' under the '+alert.event;
      if(ob&&finite(ob.wind)&&ob.wind<10&&!obsWind){
        lead+=', even though winds are light locally right now';sources.observations=ob.at;
      }
      parts.push(lead+'.');sources.alerts=alert.at;
    }
    if(raining){
      if(r?.wet){
        if(r.rate>=.3)parts.push('Radar shows heavy rain around '+place+'.');
        else if(obsHeavy)parts.push('Radar shows rain around '+place+', with heavy rain reported locally.');
        else if(r.share>=.7)parts.push('Radar shows widespread rain around '+place+'.');
        else parts.push('Radar shows rain around '+place+'.');
        sources.radar=r.at;
        if(obsHeavy&&ob)sources.observations=ob.at;
      }else{
        parts.push((obsHeavy?'Heavy rain':/drizzl/.test(ob.sky)?'Drizzle':'Rain')+' is being reported near '+place+'.');
        sources.observations=ob.at;
      }
      if(front){
        parts[parts.length-1]=parts[parts.length-1].replace(/\.$/,'')+' as a '+(front.strong?'strong ':'')+'cold front affects the region.';
        sources.discussion=front.at;
      }
    }else if(obsFog){
      parts.push('Fog or mist is being reported near '+place+', so visibility may be reduced.');
      sources.observations=ob.at;
    }else if(obsWind&&!alert){
      parts.push('Gusty winds are the main weather feature near '+place+' right now.');
      sources.observations=ob.at;
    }else if(ob&&/clear|sunny|cloud|overcast/.test(ob.sky)){
      const sky=/overcast|mostly cloudy/.test(ob.sky)?'Cloudy skies':/partly/.test(ob.sky)?'Partly cloudy skies':/clear|sunny/.test(ob.sky)?'Mostly clear skies':'Cloudy skies';
      parts.push(sky+' are being reported near '+place+'.');sources.observations=ob.at;
    }else if(r&&r.share>0){
      parts.push('Radar is picking up scattered precipitation around '+place+'.');sources.radar=r.at;
    }else if(r){
      parts.push('Radar shows little or no rain near '+place+' right now.');sources.radar=r.at;
    }
    if(f){
      let future='';
      if(f.likely)future=raining?'Rain remains likely over the next few hours, even if there are breaks between showers.':'Rain is likely during the next few hours.';
      else if(f.wet||f.some)future=raining?'Further showers remain possible over the next few hours.':'A passing shower is possible during the next few hours.';
      else if(f.dry)future=raining?'Rain may ease over the next few hours as the forecast turns drier.':'The next few hours look mainly dry.';
      if(future){parts.push(future);sources.forecast=f.at;}
      if(parts.join(' ').split(/\s+/).length<38){
        if(obsWind&&raining&&!alert){parts.push('Strong gusts are also being reported locally.');sources.observations=ob.at;}
        else if(!raining&&f.clearing){parts.push('Skies may brighten later on.');sources.forecast=f.at;}
        else if(f.cooling){parts.push('Temperatures are expected to drop a few degrees.');sources.forecast=f.at;}
        else if(f.warming){parts.push('Temperatures should climb a few degrees.');sources.forecast=f.at;}
        else if(!raining&&f.cloudy&&!parts.some(x=>/\bcloud/i.test(x))){parts.push('Clouds are expected to hang around.');sources.forecast=f.at;}
        else if(!raining&&f.clear&&!parts.some(x=>/\bclear/i.test(x))){parts.push('Skies are expected to stay mostly clear.');sources.forecast=f.at;}
      }
    }
    if(!parts.length&&ob){
      const temperature=ob.temp<=32?'near freezing':ob.temp>=90?'hot':ob.temp<=45?'chilly':null;
      if(temperature){parts.push('It is '+temperature+' around '+place+'.');sources.observations=ob.at;}
    }
    if(!parts.length)return null;
    return {text:parts.join(' '),sources,at:Math.max(...Object.values(sources))};
  }
  function controller(w){
    let active=null,seq=0,lastCheck=0,data={},obs={},warnings={},shared={};
    const doc=w.document;
    const card=()=>doc.getElementById('dwl-weather-now');
    function hide(){const c=card();if(c)c.hidden=true;}
    function paint(){
      if(!active||!card())return;
      const b=build(active,{...data,observation:obs[active.key],alerts:warnings[active.key]},Date.now());
      if(!b){hide();return;}
      const text=doc.getElementById('weather-now-text'),ts=doc.getElementById('weather-now-time'),source=doc.getElementById('weather-now-sources');
      if(text.textContent!==b.text)text.textContent=b.text;
      ts.textContent=clock(b.at);ts.dateTime=new Date(b.at).toISOString();
      const labels={radar:'Radar',observations:'Local readings',forecast:'Forecast',discussion:'Weather discussion',alerts:'Wind alert issued'};
      source.textContent=Object.entries(b.sources).map(([k,v])=>labels[k]+' '+clock(v)).join(' · ');
      const toggle=doc.getElementById('weather-now-source-toggle');
      if(toggle){const label=()=>toggle.setAttribute('aria-label','Weather update '+clock(b.at)+', '+(source.hidden?'show':'hide')+' source times');label();toggle.onclick=()=>{const open=source.hidden;source.hidden=!open;toggle.setAttribute('aria-expanded',String(open));label();};}
      card().hidden=false;
    }
    function read(url){
      const signal=typeof AbortSignal!=='undefined'&&AbortSignal.timeout?AbortSignal.timeout(7000):undefined;
      return w.fetch(url,{signal}).then(r=>r.ok?r.json():null).catch(()=>null);
    }
    // Share regional/radar requests across location changes; fetch from existing publications only.
    const once=(key,url,age=CHECK)=>{const e=shared[key];if(e&&Date.now()-e.at<age)return e.promise;
      const promise=read(url);shared[key]={at:Date.now(),promise};return promise;};
    function refresh(loc){
      if(!loc?.key||!loc.id||!card())return Promise.resolve();
      const changed=active?.key!==loc.key;
      if(changed){active=loc;data={};lastCheck=0;seq++;hide();const s=doc.getElementById('weather-now-sources'),t=doc.getElementById('weather-now-source-toggle');if(s)s.hidden=true;if(t)t.setAttribute('aria-expanded','false');}
      // Refresh whenever the Local page opens or changes location, and keep the nowcast
      // current while viewed. No separate job, no LLM calls, no modification to outlooks.
      if(Date.now()-lastCheck<CHECK){paint();return Promise.resolve();}
      lastCheck=Date.now();const my=++seq,bucket=Math.floor(Date.now()/CHECK);
      return Promise.all([once('radar',BASE+'map-radar/rain.json?t='+bucket),once('regional',BASE+'forecast-package/regional.json?t='+bucket),read(loc.id+'_short_range_24h.json?t='+bucket)]).then(([radar,regional,short])=>{
        if(my!==seq)return;data={radar,regional,short};paint();
      });
    }
    function observe(city,ob){if(!city||!ob)return;obs[city]=ob;if(active?.key===city)paint();}
    function alerts(city,items){if(!city)return;warnings[city]={checked:Date.now(),items:Array.isArray(items)?items:[]};if(active?.key===city)paint();}
    // The Local page already has a periodic refresh; this also ages out data if a
    // tab is backgrounded and returns without an otherwise successful refresh.
    if(w.addEventListener){w.addEventListener('pageshow',()=>{if(active)refresh(active);});doc.addEventListener('visibilitychange',()=>{if(!doc.hidden&&active)refresh(active);});}
    return {refresh,observe,alerts};
  }
  return {build,controller,radarAt,outlook,frontContext,activeWindAlert};
});
