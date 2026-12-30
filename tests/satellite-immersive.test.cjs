const test=require('node:test'),assert=require('node:assert/strict');
const {parseFrames,utcStamp,fitSize,constrain,zoomAt,pinchStart,pinchView}=require('../js/satellite-viewer.js');
const row=(stamp,sector,band,size)=>'<a href="'+stamp+'_GOES18-ABI-'+sector+'-'+band+'-'+size+'.jpg">image</a>';
test('NOAA archive sorts real timestamps, selects mobile/desktop sizes and only verified high resolution files',()=>{
 const times=['20263641230','20263641210','20263641220'];
 const html=times.map(t=>row(t,'psw','GEOCOLOR','600x600')+row(t,'psw','GEOCOLOR','1200x1200')).join('')+row(times[0],'psw','GEOCOLOR','2400x2400');
 const mobile=parseFrames(html,'psw','GEOCOLOR',2,true),desktop=parseFrames(html,'psw','GEOCOLOR',3,false);
 assert.equal(mobile.length,2);assert.equal(desktop.length,3);
 assert.equal(mobile[0].date.toISOString(),'2026-12-30T12:20:00.000Z');
 assert.match(mobile[0].url,/600x600\.jpg$/);assert.match(desktop[0].url,/1200x1200\.jpg$/);
 assert.equal(mobile[0].detailUrl,undefined);assert.match(mobile[1].detailUrl,/20263641230.*2400x2400\.jpg$/);
 assert.equal(utcStamp('20263661230'),null);
 const np=parseFrames(row(times[0],'np','09','900x540')+row(times[0],'np','09','3600x2160')+row(times[0],'np','09','7200x4320'),'np','09',12,true);
 assert.match(np[0].detailUrl,/3600x2160\.jpg$/);
});
test('frame counts 12 24 48 bounded, fallback size and invalid entries ignored',()=>{
 const html=Array.from({length:60},(_,i)=>row('202636412'+String(i).padStart(2,'0'),'psw','13','600x600')).join('');
 for(const n of [12,24,48])assert.equal(parseFrames(html,'psw','13',n,false).length,n);
 assert.equal(parseFrames(html,'psw','13',72,true).length,48);assert.deepEqual(parseFrames(html,'wrong','13',12,true),[]);
});
test('fit and constrain keep aspect ratio and never expose empty edges when zoomed',()=>{
 assert.deepEqual(fitSize(390,330,1200,1200),{w:330,h:330});
 assert.deepEqual(fitSize(900,700,1800,1080),{w:900,h:540});
 assert.deepEqual(constrain({z:2,x:999,y:-999},{w:300,h:300},400,300),{z:2,x:100,y:-150});
 assert.deepEqual(constrain({z:.5,x:70,y:90},{w:300,h:300},400,300),{z:1,x:0,y:0});
});
test('zoom stays anchored to the gesture midpoint and clamps to fit or max',()=>{
 const f={w:400,h:400},a={x:50,y:-30};
 assert.deepEqual(zoomAt({z:1,x:0,y:0},2,a,a,f,400,400),{z:2,x:-50,y:30});
 assert.deepEqual(zoomAt({z:2,x:-50,y:30},1,a,a,f,400,400),{z:1,x:0,y:0});
 assert.equal(zoomAt({z:2,x:0,y:0},9,a,a,f,400,400).z,6);
 const start=pinchStart([{x:0,y:0},{x:100,y:0}],{z:1,x:0,y:0});
 assert.deepEqual(pinchView(start,[{x:-30,y:10},{x:170,y:10}],f,400,400),{z:2,x:-30,y:10});
});
test('timeline captures the selected frame before stopping playback resets controls',()=>{
 const src=require('node:fs').readFileSync(require('node:path').join(__dirname,'../js/satellite-viewer.js'),'utf8');
 const handler=src.match(/slider\.oninput=(\(\)=>\{[^{}]+\})/)[1], slider={value:'7'}, shown=[];
 require('node:vm').runInNewContext('('+handler+')()',{slider,stop:()=>{slider.value='2'},show:i=>shown.push(i)});
 assert.deepEqual(shown,[7]);
});
