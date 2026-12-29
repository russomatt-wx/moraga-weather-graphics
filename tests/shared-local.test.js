const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
const boot=source.match(/<script>(\/\* Shared Local design:[\s\S]*?)<\/script>/)[1];
function mode(search='',{standalone=false,userAgent='Chrome',oldPreference=null}={}){
  const classes=new Set();
  const document={documentElement:{classList:{toggle(name,active){if(active)classes.add(name);else classes.delete(name);}}}};
  vm.runInNewContext(boot,{location:{search},document,navigator:{standalone,userAgent},window:{matchMedia:()=>({matches:standalone})},localStorage:{getItem:()=>oldPreference,setItem(){throw Error('Must not persist a diagnostic switch');}}});
  return classes.has('v2');
}
test('shared design defaults to v2 on desktop, mobile browser, Home Screen and native',()=>{
  assert.equal(mode(),true);
  assert.equal(mode('',{userAgent:'Mobile Safari'}),true);
  assert.equal(mode('',{standalone:true}),true);
  assert.equal(mode('',{userAgent:'DiabloWeatherApp'}),true);
  assert.equal(mode('',{oldPreference:'0'}),true);
});
test('explicit diagnostic query disables v2 for only that URL',()=>{
  assert.equal(mode('?city=Moraga&v2=0'),false);
  assert.equal(mode('?v2=0&city=Moraga',{standalone:true}),false);
  assert.equal(mode('?v2=1'),true);
  assert.equal(mode('?v2=01'),true);
  assert.equal(mode('?other=v2=0'),true);
  assert.equal(mode(),true);
});
