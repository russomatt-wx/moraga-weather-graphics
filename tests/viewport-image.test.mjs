import test from 'node:test';import assert from 'node:assert/strict';import {visiblePart,drawRatio} from '../js/viewport-image.js';
const img={w:2200,h:1616},view={w:600,h:900};
test('only the part on screen is drawn, however far the map is zoomed in',()=>{const p=visiblePart(img,{x:-100000,y:-80000,w:221366,h:162604},view);assert.deepEqual([p.dx,p.dy,p.dw,p.dh],[0,0,600,900]);assert(p.sw<10&&p.sh<10);assert(Math.abs(p.sx-100000*2200/221366)<1e-6);});
test('an image inside the map is drawn whole',()=>{const p=visiblePart(img,{x:50,y:60,w:300,h:220},view);assert.deepEqual([p.sx,p.sy,p.sw,p.sh,p.dx,p.dy],[0,0,2200,1616,50,60]);});
test('nothing is drawn when the image is off screen',()=>assert.equal(visiblePart(img,{x:700,y:0,w:300,h:220},view),null));
test('extra resolution only while the image has detail for it',()=>{assert.equal(drawRatio(2200,1000,3),2);assert.equal(drawRatio(2200,2000,3),1.1);assert.equal(drawRatio(2200,221366,3),1);assert.equal(drawRatio(2200,500,1),1);});
