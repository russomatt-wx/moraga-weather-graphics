const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const html=fs.readFileSync(require('node:path').join(__dirname,'../index.html'),'utf8');
const js=fs.readFileSync(require('node:path').join(__dirname,'../js/dwl-components.js'),'utf8');
test('Lab begins with clearly named direct destinations while preserving section anchors',()=>{
 const nav=html.match(/<main><nav aria-label="Weather dashboard sections">(.+?)<\/nav>/)[1];
 const links=[...nav.matchAll(/<a href="([^"]+)"[^>]*>([^<]+)<\/a>/g)].map(m=>[m[1],m[2]]);
 assert.deepEqual(links.slice(0,4),[['satellite-viewer.html','Satellites'],['performance.html','Accuracy'],['#regional','Regional'],['#forecast','Forecast']]);
 assert.deepEqual(links.slice(4).map(x=>x[0]),['./hrrr.html','#marine','#pattern','#satellite','#cpc-outlook','#westcoast','#accuracy','#chatgpt-accuracy','#climate','./scorecard.html','./estimate.html']);
 assert.ok(links.some(x=>x[0]==='#satellite'&&x[1]==='Satellite stills'));
 assert.ok(links.some(x=>x[0]==='#accuracy'&&x[1]==='Model skill'));
 for(const href of ['satellite-viewer.html','performance.html']) assert.ok(html.slice(html.indexOf('</nav>')).includes('href="'+href+'"'));
});
test('first active Lab section does not scroll direct page links out of view',()=>{
 const offsets=[],links=['#regional','#forecast','#accuracy'].map((href,i)=>({getAttribute:()=>href,offsetLeft:220+i*110,offsetWidth:100,classList:{toggle(){}}}));
 const nav={scrollWidth:1000,clientWidth:320,querySelectorAll:()=>links,scrollTo:arg=>offsets.push(arg.left)};
 let notify;
 const document={addEventListener:(evt,fn)=>fn(),querySelector:()=>nav,getElementById(id){return {id}}};
 const IntersectionObserver=class{constructor(cb){notify=cb;}observe(){}};
 const marker=js.indexOf('  // Section tabs: highlight the tab');
 assert.ok(marker>0);
 const code=js.slice(marker,js.lastIndexOf('})();'));
 vm.runInNewContext(code,{document,window:{IntersectionObserver},IntersectionObserver});
 assert.equal(offsets[0],0);
 notify([{isIntersecting:true,target:{id:'forecast'}}]);assert.ok(offsets.at(-1)>0);
 notify([{isIntersecting:true,target:{id:'regional'}}]);assert.equal(offsets.at(-1),0);
});
