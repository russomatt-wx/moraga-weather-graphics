const test=require('node:test');
const assert=require('node:assert/strict');
const {firstSentence,render}=require('../js/readout.js');
function fixture(){
  const preview={hidden:true,textContent:''};
  const button={hidden:true,textContent:'',attrs:{'aria-expanded':'false'},getAttribute(k){return this.attrs[k]},setAttribute(k,v){this.attrs[k]=v}};
  const full={textContent:'',hidden:false,ownerDocument:{getElementById(id){return id==='public-discussion-preview'?preview:button}}};
  return {full,preview,button};
}
test('complete first sentence and no decimal split',()=>{
  assert.equal(firstSentence('Up to 0.25 inches may fall. Skies clear later.'),'Up to 0.25 inches may fall.');
  assert.equal(firstSentence('Rain fades overnight.\n\nThe next system arrives Monday.'),'Rain fades overnight.');
});
test('full unchanged narrative remains accessible after expansion',()=>{
  const {full,preview,button}=fixture();
  const original='Rain fades overnight. Skies brighten.\n\nAnother system arrives Monday.';
  render(full,original);
  assert.equal(full.textContent,original); assert.equal(full.hidden,true);
  assert.equal(preview.textContent,'Rain fades overnight.'); assert.equal(preview.hidden,false);
  assert.equal(button.hidden,false); assert.equal(button.attrs['aria-expanded'],'false');
  button.onclick(); assert.equal(full.hidden,false); assert.equal(preview.hidden,true); assert.equal(button.attrs['aria-expanded'],'true');
  render(full,original); assert.equal(full.hidden,false);
  button.onclick(); assert.equal(full.hidden,true); assert.equal(full.textContent,original);
});
test('single sentence and loading status do not display disclosure and reset previous expansion',()=>{
  const {full,preview,button}=fixture();
  render(full,'Rain today. Dry tomorrow.');button.onclick();
  render(full,'Loading the local outlook…');
  assert.equal(button.hidden,true);assert.equal(full.hidden,false);assert.equal(preview.hidden,true);assert.equal(button.attrs['aria-expanded'],'false');
  render(full,'Rain today. Dry tomorrow.');assert.equal(full.hidden,true);
});
