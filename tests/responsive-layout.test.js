const test=require('node:test');
const assert=require('node:assert/strict');
const {scrollState,dashboard}=require('../js/responsive-layout.js');
class Node {
  constructor(name){this.name=name;this.children=[];this.parentNode=null;this.className='';}
  insertBefore(child,ref){if(child.parentNode)child.remove();const i=ref===null?this.children.length:this.children.indexOf(ref);if(i<0)throw Error('Reference missing');this.children.splice(i,0,child);child.parentNode=this;return child;}
  appendChild(child){return this.insertBefore(child,null);}
  remove(){if(this.parentNode){this.parentNode.children.splice(this.parentNode.children.indexOf(this),1);this.parentNode=null;}}
}
const doc={createElement:n=>new Node(n),createComment:n=>new Node('comment')};
test('overflow cues reflect real scroll position and disappear at either edge',()=>{
  assert.deepEqual(scrollState({scrollWidth:660,clientWidth:390,scrollLeft:0}),{left:false,right:true,max:270});
  assert.deepEqual(scrollState({scrollWidth:660,clientWidth:390,scrollLeft:120}),{left:true,right:true,max:270});
  assert.deepEqual(scrollState({scrollWidth:660,clientWidth:390,scrollLeft:270}),{left:true,right:false,max:270});
  assert.deepEqual(scrollState({scrollWidth:390,clientWidth:390,scrollLeft:0}),{left:false,right:false,max:0});
});
test('desktop groups nodes without cloning and restores exact mobile order on resize',()=>{
  const shell=new Node('shell');
  const original=['hero','hourly','wear','days','outlook','observations','map','radar','status'].map(n=>new Node(n));
  original.forEach(n=>shell.appendChild(n));
  const [hero,hourly,wear,days,outlook,observations,map,radar,status]=original;
  const mounted=dashboard(doc,shell,[days,observations],[radar,map,outlook,wear]);
  const grid=shell.children.find(n=>n.className==='readout-dashboard');
  assert.deepEqual(grid.children[0].children,[days,observations]);
  assert.deepEqual(grid.children[1].children,[radar,map,outlook,wear]);
  assert.equal(hero.parentNode,shell);assert.equal(hourly.parentNode,shell);assert.equal(status.parentNode,shell);
  mounted.unmount();assert.deepEqual(shell.children,original);
  const remounted=dashboard(doc,shell,[days,observations],[radar,map,outlook,wear]);remounted.unmount();
  assert.deepEqual(shell.children,original);
});
test('an incomplete or nested layout never moves forecast nodes',()=>{
  const shell=new Node('shell'),day=new Node('days'),nested=new Node('nested');shell.appendChild(day);day.appendChild(nested);
  assert.equal(dashboard(doc,shell,[day],[nested]),null);assert.equal(nested.parentNode,day);
});
