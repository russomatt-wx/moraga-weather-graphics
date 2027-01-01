import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const source=fs.readFileSync(new URL('../js/station.js',import.meta.url),'utf8');
function load({total=0.84,rate=0.35,stale=false,brief=true,wind=.5,dir=111,press=29.50,priorPress=29.61,priorTemp=48.7,DWL}={}) {
  const now=Date.parse('2026-12-30T02:25:00Z'), t=Math.floor(now/60000), reading=t-(stale?40:1);
  const C={ok:Number.isFinite,esc:s=>String(s),set24(){},theme(){},offset:()=>-480,fmt:()=> 'Dec 29',time:()=> '6:24 PM',compass:()=> 'ESE'};
  const window={DWL,StationCharts:C,StationIntel:{STALE_MIN:30,sunElevation:()=>-10,clearSky:()=>0},STATION_PREVIEW:{now:new Date(now).toISOString()}};
  const ctx=vm.createContext({window,DWL,document:{documentElement:{dataset:{}}},localStorage:{getItem:()=>null},console,Date});
  // Export the pure rendering functions for a fixture only; skip startup network/UI.
  const cut=source.indexOf('  if (PREVIEW) { $(\'preview\')');
  assert.ok(cut>0);
  vm.runInContext(source.slice(0,cut)+'\nwindow.__test={S, current, vOverview, vGraphs, vClimate, vRecords, days};})();',ctx);
  const api=window.__test,S=api.S;
  S.day={date:'2026-12-29',latest:{observed_utc:new Date(reading*60000).toISOString(),temp:50.2,dew:49.9,rh:99,press,wind,gust:1.1,dir,rate,total,solar:0,uv:0}};
  S.rows=[{t:reading-1440,temp:priorTemp},{t:reading-180,temp:50,dew:49.5,press:priorPress,wind:4,gust:16,rh:98,rain:.1,rate:.2,solar:188,uv:1,feels:50},{t:reading,temp:50.2,dew:49.9,press,wind,gust:1.1,dir,rh:99,rain:total==null?null:.2,rate,solar:0,uv:0,feels:50.2}];
  S.daily={days:[{d:'2026-12-28',hi:56,lo:45,rain:.25,gust:15,src:'archive'}],events:[],archive_from:'2026-12-28'};
  if(brief) S.brief={last:{through:reading,checked:reading,written:reading,figures:reading,change:'Rain',text:'Test observation discussion',evidence:[]},log:[]};
  return api;
}
test('overview puts rain inside current conditions and groups remaining information',()=> {
  const out=load().vOverview();
  assert.match(out,/aria-label="Rainfall today"/);
  assert.match(out,/Rain today<\/dt><dd>0\.84/);
  assert.match(out,/Rain rate now<\/dt><dd>0\.35/);
  assert.match(out,/Wind now/);
  assert.match(out,/Gust now/);
  assert.ok(out.indexOf('station-rain')<out.indexOf('Atmospheric Intelligence'));
  assert.ok(out.includes('Rain by hour today'));
  assert.equal((out.match(/data-c=/g)||[]).length,0);
  assert.ok(out.includes('Explore the station')&&out.includes('href="#graphs"')&&out.includes('href="#climate"'));
});
test('rain reports true zero distinctly from missing values and labels stale rate',()=>{
  const zero=load({total:0,rate:0}).vOverview();
  assert.match(zero,/Rain today<\/dt><dd>0\.00/);
  assert.match(zero,/Rain rate now<\/dt><dd>0\.00/);
  const missing=load({total:null,rate:null}).vOverview();
  assert.match(missing,/Rain today<\/dt><dd><span class="na"/);
  assert.match(missing,/Rain rate now<\/dt><dd><span class="na"/);
  assert.match(load({stale:true}).vOverview(),/Rain rate \(last reading\)/);
});
test('overview with no discussion still preserves rainfall and navigation',()=>{
  const out=load({brief:false}).vOverview();
  assert.match(out,/station-core-single/);
  assert.ok(out.includes('Rainfall')&&out.includes('Explore the station'));
});
test('dedicated Graphs and Climate retain chart entry points',()=>{
  const api=load();
  assert.deepEqual([...api.vGraphs().matchAll(/data-group="([^"]+)"/g)].map(x=>x[1]),['th','wind','press','rain','sun']);
  const climate=api.vClimate();
  for(const c of ['months2','daily','weekly','season','hilo']) assert.ok(climate.includes('data-c="'+c+'"'));
});

test('rainfall card prioritizes daily rain and preserves separate event total and chart',()=>{
 const out=load().vOverview(),rain=out.slice(out.indexOf('station-rain'),out.indexOf('Atmospheric Intelligence'));
 assert.match(rain,/class="rain-day"><p class="lbl">Rain today<\/p><p class="big num">0\.84<small>in<\/small>/);
 assert.ok(rain.indexOf('rain-day')<rain.indexOf('rain-storm'));
 assert.match(rain,/class="rain-storm"><p class="lbl">Current storm total/);
 assert.match(rain,/Rain by hour today/);
 assert.match(rain,/class="rain-graphs" href="#graphs"/);
 const zero=load({total:0}).vOverview();assert.match(zero,/class="rain-day"><p class="lbl">Rain today<\/p><p class="big num">0\.00/);
 const missing=load({total:null}).vOverview();assert.match(missing,/class="rain-day"><p class="lbl">Rain today<\/p><p class="big num"><span class="na"/);
});

test('climate profile opens with short introduction and native collapsed detail disclosure',()=>{
 const out=load().vClimate(),syn=out.slice(out.indexOf('card synopsis'),out.indexOf('Rainfall history'));
 assert.match(syn,/Moraga’s Microclimate/);assert.doesNotMatch(syn,/Two climates in one day/);
 assert.match(syn,/comparatively wet winters\.<\/p><details class="more climate-more"><summary>Read full climate profile<\/summary>/);
 assert.ok(syn.indexOf('Read full climate profile')<syn.indexOf('Marine air and daytime heat'));
 assert.ok(syn.indexOf('Seasonal extremes')<syn.indexOf('</details>'));
});

function heroFrom(opts){const out=load(opts).vOverview();return out.slice(out.indexOf('card hero'),out.indexOf('</article>'));}
test('hero groups yesterday comparison, pressure tendency, and wind readings',()=>{
 const out=heroFrom();
 assert.match(out,/Feels like.*?<p class="temp-change"><b>\+1\.5°F<\/b> <span>vs yesterday<\/span>/);
 assert.equal((out.match(/vs yesterday/g)||[]).length,1);
 assert.match(out,/<div class="hero-pressure"><dt>Pressure<\/dt><dd>29\.50 inHg<\/dd><dt class="hero-trend-label">Pressure trend<\/dt><dd class="hero-trend">↓ Falling <small>−0\.11 in 3 h<\/small>/);
 assert.match(out,/<div class="hero-wind"><dt>Wind now<\/dt><dd>0\.5 mph<span class="hero-vane">/);
 assert.match(out,/aria-label="Wind from ESE"/); assert.match(out,/<small class="wind-cardinal" aria-hidden="true">ESE<\/small>/); assert.match(out,/rotate\(111 65 65\)/);
 assert.match(out,/id="station-hero-needle-gradient"/); assert.match(out,/<dt>Gust now<\/dt><dd>1\.1 mph<\/dd>/);
});
test('pressure tendency retains steady and missing states; calm and missing direction have no arrow',()=>{
 const calm=heroFrom({wind:0,priorPress:29.50}); assert.match(calm,/Steady <small>0\.00 in 3 h<\/small>/);
 assert.match(calm,/<dt>Wind now<\/dt><dd>Calm/); assert.doesNotMatch(calm,/rotate\(|wind-cardinal/);
 const missing=heroFrom({wind:null,dir:null,priorPress:null,priorTemp:null}); assert.match(missing,/<p class="temp-change"><b><span class="na"/);
 assert.match(missing,/<dd class="hero-trend"><span class="na"/); assert.match(missing,/aria-label="No wind direction"/);
 assert.doesNotMatch(missing,/rotate\(|wind-cardinal/);
 const rising=heroFrom({priorPress:29.39}); assert.match(rising,/↑ Rising <small>\+0\.11 in 3 h<\/small>/);
});

test('conditions icon matches the Local page for every sky the feed can report',()=>{
  const ctx=vm.createContext({window:{},document:{addEventListener(){}},location:{href:'https://example.com/',origin:'https://example.com'}});
  vm.runInContext(fs.readFileSync(new URL('../js/dwl-components.js',import.meta.url),'utf8'),ctx);
  const src=h=>h.match(/src="(weather-icons[^"]+)"/)[1], DWL=ctx.window.DWL;
  for(const [code,text] of [[0,'Clear'],[1,'Mostly sunny'],[2,'Partly cloudy'],[2,'Mostly cloudy'],[3,'Cloudy'],[45,'Fog'],[51,'Drizzle'],[61,'Light rain'],[63,'Rain'],[65,'Heavy rain'],[80,'Showers'],[95,'Thunderstorms'],[71,'Snow']]) for(const is_day of [true,false]){
    const api=load({DWL}); api.S.live={observed_utc:'2026-12-30T02:24:00Z',temperature_f:50,sky:{code,text,is_day}};
    const out=api.vOverview(), cond=out.slice(out.indexOf('class="cond"'));
    const want=src(DWL.icon(text==='Mostly cloudy'?2.5:code,'is-large',!is_day));
    assert.equal(src(cond),want,text+(is_day?' day':' night'));
    assert.ok(fs.existsSync(new URL('../'+want.split('?')[0],import.meta.url)),want);
  }
});

test('whole-degree archive days take their tenths from the station summary, unless the two disagree',()=>{
  const api=load();api.S.months={'2026-12':{'2026-12-28':{hi:55.9,lo:39.4}}};api.S._days=null;
  const d=api.days().find(x=>x.d==='2026-12-28');
  assert.equal(d.hi,55.9);assert.equal(d.lo,45);
  assert.equal(api.S.daily.days[0].hi,56);
});

test('Records: rainfall by period totals the days and names the wettest',()=>{
  const out=load().vRecords(),card=out.slice(out.indexOf('Rainfall by period'),out.indexOf('Wind and sunlight by period'));
  assert.ok(out.includes('Wind and sunlight by period'));assert.doesNotMatch(out.slice(out.indexOf('Wind and sunlight by period')),/Rain<br>/);
  for(const name of ['Today','Yesterday','This week','This month','This year','Since Oct 1'])assert.ok(card.includes(name));
  assert.match(card,/0\.25<\/span>/); // yesterday
  assert.match(card,/1\.09<\/span>/); // yesterday and today together
  assert.match(card,/<td>2<\/td><td>12\/29<\/td><td>0\.84<\/td>/);
});
test('Records: a dry day shows no bar',()=>{
  const out=load({total:0}).vRecords(),card=out.slice(out.indexOf('Rainfall by period'));
  assert.match(card,/<span>Today<\/span><span class="bar"><\/span><span class="num">0\.00/);
});

test('Records: lowest light is the darkest finished day, never today',()=>{
  const api=load();api.S.daily.days=[{d:'2026-12-27',hi:56,lo:45,rain:0,src:'archive'},{d:'2026-12-28',hi:56,lo:45,rain:.25,src:'archive'}];
  api.S.months={'2026-12':{'2026-12-27':{solar:218.4,uv:2,gust:9},'2026-12-28':{solar:133.2,uv:1,gust:15}}};api.S._days=null;
  const out=api.vRecords(),rows=out.slice(out.indexOf('Wind and sunlight')).split('<tr>').slice(2);
  assert.match(rows[2],/133<small>12\/28/);          // this week
  assert.doesNotMatch(rows[0],/<small>/);             // today: one day, no dates
  assert.equal(rows[1].split('</td>').length,6);      // all five columns present
});

test('Records: temperature and rain both reach back to the first day',()=>{
  const api=load();api.S.daily.days=[{d:'2025-11-13',hi:99,lo:30,rain:3,src:'export'},...api.S.daily.days];api.S._days=null;
  const out=api.vRecords(),temp=out.slice(out.indexOf('Temperature range'),out.indexOf('Rainfall by period')),rain=out.slice(out.indexOf('Rainfall by period'),out.indexOf('Wind and sunlight'));
  assert.match(temp,/30\.0<small>11\/13\/25<\/small>/);assert.match(temp,/99\.0<small>11\/13\/25<\/small>/);
  assert.match(temp,/Today<\/span><span[^>]*>[\d.]+<\/span>/);
  assert.match(rain,/All time<small>2025–26<\/small>/); // 3.00 that season beats 1.09 so far in this one
  assert.match(rain,/2025–26<\/td><td>1<\/td><td>11\/13<\/td><td>3\.00/);
  assert.doesNotMatch(rain,/4\.09/);
});
test('today\'s high and low cover every reading, even when the day summary lags',()=>{
  const api=load();api.S.live={daily_date:'2026-12-29',daily_low_f:50.4,daily_high_f:52,observed_utc:'2026-12-30T02:20:00Z',temperature_f:50.2};api.S._days=null;
  const d=api.days().at(-1);assert.equal(d.lo,50);assert.equal(d.hi,52);
});
