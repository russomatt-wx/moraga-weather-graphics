import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const source = fs.readFileSync(new URL('../js/station.js', import.meta.url), 'utf8');
const charts = fs.readFileSync(new URL('../js/station-charts.js', import.meta.url), 'utf8');
function model(show = {}) {
  const names={temp:'Temperature',rh:'Relative humidity',dew:'Dew point'}, color={temp:'#0011ff',rh:'#00ffff',dew:'#00ff00'};
  const rows = [{t:0,temp:48,rh:90,dew:45},{t:10,temp:50,rh:96,dew:49},{t:20,temp:44,rh:91,dew:42}];
  const cx={set:{period:'24h',show}, S:{day:true}, COL:color, NAME:names, DASH:'—', ok:v=>typeof v==='number'&&Number.isFinite(v),
    win:()=>({rows,t0:0,t1:20,step:10,long:false}), current:()=>({fine:true,temp:44,rh:91,dew:42}),
    days:()=>[{d:'2026-12-29'}], inWindow:()=>[], midnight:()=>0, key:list=>list.join(','), windV:x=>x, Math};
  vm.createContext(cx);vm.runInContext(source.slice(source.indexOf('  var GROUPS ='),source.indexOf('  function drawGroup(')),cx);
  return cx;
}
test('default is only temperature, even with legacy exclusive setting',()=>{
  const c=model({th:'dew'}),r=c.reading('th');
  assert.equal(c.GROUPS.th.title,'Temp, RH, & DP');
  assert.deepEqual(Array.from(c.GROUPS.th.tabs,x=>x[1]),['Temp','RH','DP']);
  assert.deepEqual(Array.from(r.draw.series,s=>s.k),['temp']);
  const html=c.groupBody('th');assert.match(html,/data-m="temp" aria-pressed="true"/);
  assert.match(html,/data-m="rh" aria-pressed="false"/);
  assert.match(html,/data-m="dew" aria-pressed="false"/);
});
test('independent selectors allow all three, RH-only, and protect last active trace',()=>{
  const c=model();
  assert.equal(c.thToggle('temp'),null);
  c.set.show.thSeries=c.thToggle('rh');
  c.set.show.thSeries=c.thToggle('dew');
  let r=c.reading('th');
  assert.deepEqual(Array.from(r.draw.series,s=>s.k),['temp','rh','dew']);
  assert.equal(r.draw.series[1].axis,'right');assert.equal(r.draw.series[1].unit,'%');
  assert.equal(r.draw.series[0].unit,'°F');assert.equal(r.draw.rightAxis.max,100);
  assert.equal(r.stats[0][0],'Temp now');
  assert.equal([...c.groupBody('th').matchAll(/aria-pressed="true"/g)].length,3);
  c.set.show.thSeries=c.thToggle('temp');
  c.set.show.thSeries=c.thToggle('dew');r=c.reading('th');
  assert.deepEqual(Array.from(r.draw.series,s=>s.k),['rh']);assert.equal(r.draw.axisUnit,'%');
  assert.equal(r.draw.rightAxis,null);assert.equal(c.thToggle('rh'),null);
  assert.equal(c.thToggle('bogus'),null);
});
function view(rows,series,extra={}) {
  const svg={innerHTML:'',lastChild:{},getBoundingClientRect:()=>({left:0,width:320})},tip={innerHTML:'',className:'',style:{},offsetWidth:100,offsetHeight:25};
  const el={clientWidth:320,firstChild:svg,lastChild:tip,innerHTML:'',contains:()=>false};
  const cx={window:{},document:{addEventListener(){}},Intl,Date,Math,console};vm.createContext(cx);vm.runInContext(charts,cx);
  cx.window.StationCharts.lines(el,{rows,series,t0:0,t1:20,step:10,unit:'°F',axisUnit:'°F',span:10,label:'Test',h:220,...extra});
  return {el,svg,tip};
}
const supplied=[{k:'temp',name:'Temperature',color:'#1188ff',unit:'°F'},{k:'rh',name:'Relative humidity',color:'#00ffdd',axis:'right',digits:0,unit:'%'},{k:'dew',name:'Dew point',color:'#008844',unit:'°F'}];
const rows=[{t:0,temp:48,rh:100,dew:47},{t:10,temp:50,rh:0,dew:45},{t:20,temp:45,rh:75,dew:42}];
test('dual axes keep temperature and percentages separate and tooltip units accurate',()=>{
  const {el,svg,tip}=view(rows,supplied,{rightAxis:{min:0,max:100,unit:'%',color:'#00ffdd'}});
  assert.match(svg.innerHTML,/data-axis="rh"[^>]*>100%/);assert.match(svg.innerHTML,/data-axis="rh"[^>]*>0%/);
  assert.match(svg.innerHTML,/50°F/);assert.doesNotMatch(svg.innerHTML,/>100°F/);
  assert.match(svg.innerHTML,/data-series="temp"/);assert.match(svg.innerHTML,/data-series="rh"/);assert.match(svg.innerHTML,/data-series="dew"/);
  el.onpointermove({clientX:160});
  assert.match(tip.innerHTML,/Temperature[\s\S]*°F/);assert.match(tip.innerHTML,/Relative humidity[\s\S]*<small>%/);assert.match(tip.innerHTML,/Dew point[\s\S]*°F/);
  assert.doesNotMatch(tip.innerHTML,/Feels like/);
});
test('mixed selection falls back to a percentage scale when temperature and dew data are unavailable',()=>{
  const {svg}=view(rows.map(({t,rh})=>({t,rh})),supplied,{rightAxis:{min:0,max:100,unit:'%',color:'#00ffdd'}});
  assert.match(svg.innerHTML,/>100%</);assert.doesNotMatch(svg.innerHTML,/°F/);
  assert.doesNotMatch(svg.innerHTML,/data-axis="rh"/);assert.match(svg.innerHTML,/data-series="rh"/);
});
function big(o) {
  let svgHtml='';const svg={set innerHTML(v){svgHtml=v;},get innerHTML(){return svgHtml;},lastChild:{},getBoundingClientRect:()=>({left:0,width:320}),querySelectorAll:()=>[]};
  const el={clientWidth:320,firstChild:svg,lastChild:{},innerHTML:'',contains:()=>false};
  const cx={window:{},document:{addEventListener(){}},Intl,Date,Math,console};vm.createContext(cx);vm.runInContext(charts,cx);
  cx.window.StationCharts.stage(el,{t0:0,t1:100,step:10,h:300,label:'Test',...o});return {el,html:()=>svgHtml};
}
const temps=[0,10,20,30,40,80,90,100].map((t,i)=>({t,temp:48+i}));
test('large chart: a gap stays a gap and touching reports the exact reading',()=>{
  const seen=[],c=big({rows:temps,series:[{k:'temp',color:'#1188ff',shape:'line'}],onScrub:r=>seen.push(r&&r.temp)});
  assert.equal([...c.html().matchAll(/data-series="temp"/g)].length,2);
  c.el.onpointermove({clientX:0});assert.equal(seen.at(-1),48);
  c.el.onpointermove({clientX:319});assert.equal(seen.at(-1),55);
  assert.doesNotMatch(c.html(),/NaN|undefined/);
});
test('large chart: humidity keeps its own scale beside temperature',()=>{
  const c=big({rows:temps.map(r=>({...r,rh:90})),unit:'°F',series:[{k:'temp',color:'#18f'},{k:'rh',color:'#0fd',axis:'right'}],rightAxis:{min:0,max:100,unit:'%',color:'#0fd'}});
  assert.match(c.html(),/data-axis="rh"[^>]*>100%/);assert.doesNotMatch(c.html(),/>100°/);
});
test('large chart: no data says so',()=>{const c=big({rows:[],series:[{k:'temp',color:'#18f'}]});assert.equal(c.el.textContent,'No observations in this period.');});
test('graphs stay lines at every period: no bars, and a missing day breaks the line',()=>{
  const day=1440,rows=[0,1,2,4,5].map(i=>({t:i*day+720,v:i===1?0:i+.5})),c=big({t0:0,t1:6*day,step:day,daily:1,values:1,zero:1,rows,series:[{k:'v',color:'#18f',shape:'area',digits:2}]});
  assert.equal([...c.html().matchAll(/data-series="v"/g)].length,2);assert.match(c.html(),/>5\.50</);assert.doesNotMatch(c.html(),/NaN|undefined/);
  const d=big({t0:0,t1:40*day,rows:[],series:[{k:'temp',color:'#18f',tint:()=>'#18f'}],days:Array.from({length:40},(_,i)=>({t:i*day+720,hi:60+i%5,lo:40}))});
  assert.match(d.html(),/data-series="hi"/);assert.match(d.html(),/data-series="lo"/);
  assert.doesNotMatch(charts,/towers|shape === 'bars'/);
});
