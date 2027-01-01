const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const src=fs.readFileSync(require('node:path').join(__dirname,'../index.html'),'utf8');
const render=src.slice(src.indexOf(' function renderDays('),src.indexOf(' // 10-day',src.indexOf(' function renderDays(')));
// Evaluate exactly the production function, without running unrelated browser startup.
const fn=render.slice(0,render.indexOf('\n }')+3);
test('full-day daily guidance survives an already-wet morning and an almost-dry hourly outlook',()=>{
  let cards=[],datasets=[],summary,strip;
  const host={classList:{add(){}},replaceChildren(){cards=[];datasets=[];},insertAdjacentHTML(){this.lastElementChild={dataset:{}};datasets.push(this.lastElementChild.dataset);}};
  const dates=Array.from({length:10},(_,i)=>new Date(Date.UTC(2026,11,31+i)).toISOString().slice(0,10));
  const totals=[.618,.051,.004,1.024,.094,.488,.356,.465,.045,.390];
  const hourly={precipitation:[.03],precipitation_probability:[100]};
  const ctx={city:'Moraga',lastDaily:null,dayFix:null,lastHourly:{city:'Moraga',hourly,currentTime:0},applyNwsBlend(){},todayHL(){return {fixed:false}},el:()=>host,description:()=> 'Cloudy',fmt:String,rain:x=>x.toFixed(2)+'″',V2:true,v2Rows(){},v2Bind(){},v2Fold(){},renderHourly(h){strip=h;},DWL:{tonight:()=>false,timingPrefix:()=>'',modelPeriodAmounts:()=>null,periodAmounts:()=>null,timedCondition:c=>c,daySkyFromHourly:()=>null,applyRestOfToday(){throw Error('Daily cards must not use the remainder');},rainIcon:o=>o,traceIcon:o=>o,dayCard:o=>{cards.push({...o});return ''},rainSummary:(h,d,a)=>summary={dates:[...d],amounts:[...a]}}};
  vm.runInNewContext(fn,ctx);
  ctx.renderDays({time:dates,temperature_2m_max:dates.map(()=>55),temperature_2m_min:dates.map(()=>43),precipitation_probability_max:[100,72,56,100,73,84,82,93,59,81],precipitation_sum:totals,weather_code:dates.map(()=>61)},null,hourly);
  assert.equal(cards[0].today,true);assert.equal(cards[0].rainIn,.618);assert.equal(cards[0].pop,'100%');assert.equal(datasets[0].amt,.618);
  assert.deepEqual(summary.amounts,totals);assert.equal(summary.amounts.reduce((s,v)=>s+v,0).toFixed(1),'3.5');assert.equal(strip.precipitation[0],.03);
});
test('hourly rendering never overwrites daily totals, and today detail does not scale future rain to full-day total',()=>{
  assert.doesNotMatch(src,/barsToday|applyBarsToday/);
  assert.match(src,/scale=i===0\?1:total!==null/);
  assert.match(src,/left=i===0\?idx\.filter/);
});
test('in the evening the row is Tonight with only the rain left, and the 10-day total keeps the full day',()=>{
  let cards=[],datasets=[],summary;
  const host={classList:{add(){}},replaceChildren(){},insertAdjacentHTML(){this.lastElementChild={dataset:{}};datasets.push(this.lastElementChild.dataset);}};
  const ctx={city:'Moraga',lastDaily:null,dayFix:null,lastHourly:null,applyNwsBlend(){},todayHL(){return {fixed:false}},tonightLow:()=>42,hoursFromNow:h=>h,el:()=>host,description:()=>'Cloudy',fmt:String,rain:x=>x.toFixed(2)+'″',V2:true,v2Rows(){},v2Bind(){},v2Fold(){},renderHourly(){},DWL:{tonight:()=>true,timingPrefix:()=>'',modelPeriodAmounts:()=>null,periodAmounts:()=>null,timedCondition:c=>c,daySkyFromHourly:()=>null,applyRestOfToday:o=>Object.assign(o,{rest:true,pop:'',amount:'',rainIn:0,condition:'Mostly cloudy',iconCode:2.5}),rainIcon:o=>o,traceIcon:o=>o,dayCard:o=>{cards.push({...o});return ''},rainSummary:(h,d,a)=>summary=[...a]}};
  vm.runInNewContext(fn,ctx);
  ctx.renderDays({time:['2026-12-31','2027-01-01'],temperature_2m_max:[57,51],temperature_2m_min:[42,39],precipitation_probability_max:[100,70],precipitation_sum:[.45,.05],weather_code:[61,61]},null,{});
  assert.equal(cards[0].condition,'Mostly cloudy');assert.equal(datasets[0].pop,0);assert.equal(datasets[0].amt,0);
  assert.equal(cards[1].today,false);assert.equal(datasets[1].amt,.05);assert.equal(datasets[1].rest,undefined);
  assert.deepEqual(summary,[.45,.05]);
});
