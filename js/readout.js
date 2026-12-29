/* Presentation only: the published full narrative stays in #public-discussion. */
(function(root){
  'use strict';
  function firstSentence(value){
    const text=String(value??'').trim();
    if(!text)return '';
    const paragraph=text.split(/\n\s*\n/)[0];
    if(typeof Intl.Segmenter==='function'){
      const first=new Intl.Segmenter('en',{granularity:'sentence'}).segment(paragraph)[Symbol.iterator]().next();
      if(!first.done)return first.value.segment.trim();
    }
    // A sentence boundary must be followed by whitespace, never inside a decimal.
    // Without Segmenter retain a whole paragraph rather than risk chopping an abbreviation.
    return paragraph.trim();
  }
  function render(full,value){
    const text=String(value??'');
    const doc=full.ownerDocument;
    const preview=doc.getElementById('public-discussion-preview');
    const button=doc.getElementById('public-outlook-disclosure');
    full.textContent=text;
    if(!preview||!button)return;
    const excerpt=firstSentence(text);
    const hasMore=excerpt.length<text.trim().length;
    const expanded=hasMore&&button.getAttribute('aria-expanded')==='true';
    preview.textContent=excerpt;
    function sync(open){
      full.hidden=hasMore&&!open;
      preview.hidden=!hasMore||open;
      button.hidden=!hasMore;
      button.setAttribute('aria-expanded',String(hasMore&&open));
      button.textContent=open?'Show less':'Read full outlook';
    }
    sync(expanded);
    button.onclick=()=>sync(button.getAttribute('aria-expanded')!=='true');
  }
  const api={firstSentence,render};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  else root.DWLReadout=api;
})(typeof window!=='undefined'?window:this);
