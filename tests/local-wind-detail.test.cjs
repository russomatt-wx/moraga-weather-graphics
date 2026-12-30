const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const index=fs.readFileSync(require('node:path').join(__dirname,'../index.html'),'utf8');
const f=index.slice(index.indexOf(' function v2Panel(o)'),index.indexOf(' function v2Close(host'));
const compass=deg=>['N','NE','E','SE','S','SW','W','NW'][Math.round(((deg%360)+360)%360/45)%8];
function render(slots,view='w',unit='mph'){const c=vm.createContext({v2View:view,v2Temp:()=> '#aaa',v2Hr:h=>h+' AM',v2Esc:String,windNum:Math.round,windUnit:()=>unit,rain:a=>String(a),compassOf:compass});vm.runInContext(f,c);return c.v2Panel({m:{},story:'Example',slots});}
test('southerly wind displays from-direction triangle, S 20 and G 43',()=>{const h=render([{h:9,t:55,ws:20,wd:180,wg:43,icon:'RAIN'}]);assert.match(h,/rotate\(180deg\)/);assert.match(h,/>S 20<\/b>/);assert.match(h,/>G 43<\/small>/);assert.match(h,/mph · G = gust/);});
test('arrow has correct bearing and disappears for calm and unavailable direction',()=>{const h=render([{h:7,t:50,ws:10,wd:90,wg:16,icon:'RAIN'},{h:8,t:50,ws:0,wd:180,wg:0,icon:'RAIN'},{h:9,t:50,ws:7,wg:8,icon:'RAIN'}]);assert.equal((h.match(/rotate\(/g)||[]).length,1);assert.match(h,/rotate\(90deg\)/);assert.match(h,/>E 10<\/b>/);assert.match(h,/>Calm<\/b>/);});
test('temp and rain modes retain weather icons, and note respects selected units',()=>{const h=render([{h:7,t:50,ws:10,wd:90,wg:16,icon:'RAIN'}],'t','kt');assert.match(h,/data-view="t"/);assert.match(h,/>RAIN<\/span>/);assert.match(h,/kt · G = gust/);});
