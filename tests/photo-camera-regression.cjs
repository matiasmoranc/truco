'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const load=import('data:text/javascript,'+encodeURIComponent(fs.readFileSync(path.join(__dirname,'../share-photo.js'),'utf8')));
async function phone({refuse=false,coarse=true}={}){
 const {installCamera}=await load,p={asked:[],live:0,photos:[],fallbacks:0,drawn:[],els:{}};
 const $=id=>p.els[id]??={hidden:true,open:false,on:{},classList:{toggle(k,v){this[k]=v;}},addEventListener(k,f){this.on[k]=f;},showModal(){this.open=true;},close(){this.open=false;this.on.close?.();},play:async()=>{}};
 globalThis.document={hidden:false,addEventListener:(k,f)=>{p.visibility=f;},createElement:()=>({getContext:()=>({drawImage:(...a)=>p.drawn.push(a)})})};
 const media={getUserMedia:async o=>{p.asked.push(o.video.facingMode.ideal);if(p.wait)await p.wait;if(refuse)throw new Error('NotAllowedError');p.live++;let on=true;return {getTracks:()=>[{stop(){if(on){on=false;p.live--;}}}]};}};
 const error=console.error;console.error=()=>{};p.done=()=>{console.error=error;};
 return Object.assign(p,{$,camera:installCamera({$,media,coarse:()=>coarse,onPhoto:x=>p.photos.push(x),fallback:()=>p.fallbacks++})});
}
test('Camera: opens the back one, turns around, takes a 9:16 photo and is let go',async()=>{
 const p=await phone();await p.camera.open();assert.deepEqual(p.asked,['environment']);assert.equal(p.$('photo-camera-shot').disabled,false);
 await p.$('photo-camera-flip').onclick();assert.deepEqual(p.asked,['environment','user']);assert.equal(p.live,1);
 Object.assign(p.$('photo-camera-video'),{videoWidth:1920,videoHeight:1080});p.$('photo-camera-shot').onclick();
 assert.equal(p.photos[0].width/p.photos[0].height,9/16);const [,x,y,w,h]=p.drawn[0];assert.deepEqual([x,y,w,h].map(Math.round),[656,0,608,1080]);
 assert.equal(p.live,0);assert.equal(p.$('photo-camera').open,false);p.done();
});
test('Camera: closing while the phone still asks, or leaving the page, never leaves it on',async()=>{
 const p=await phone();let go;p.wait=new Promise(r=>go=r);const opening=p.camera.open();p.$('photo-camera-close').onclick();go();await opening;assert.equal(p.live,0);
 p.wait=null;await p.camera.open();assert.equal(p.live,1);document.hidden=true;p.visibility();assert.equal(p.live,0);p.done();
});
test('Camera: without permission it offers the camera of the phone; computers do not use it',async()=>{
 const p=await phone({refuse:true});await p.camera.open();assert.equal(p.$('photo-camera-error').hidden,false);p.$('photo-camera-phone').onclick();assert.equal(p.fallbacks,1);p.done();
 assert.equal(p.camera.available(),true);
 const q=await phone({coarse:false});assert.equal(q.camera.available(),false);q.done();
 // The apps use it too.
 globalThis.trucoNative={platform:'android'};const app=await phone();assert.equal(app.camera.available(),true);app.done();delete globalThis.trucoNative;
});
test('Camera: the score card shows over it like a sticker, in the place it has on the photo',()=>{
 const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8'),js=read('share-photo.js');
 assert.match(read('index.html'),/<video id="photo-camera-video"[^>]*><\/video><img id="photo-camera-card"[^>]*hidden>/);
 assert.match(read('style.css'),/\.photo-camera-card\{[^}]*pointer-events:none/);
 assert.match(js,/function show\(\)\{lay\(cardImg,stage\);lay\(sticker,sticker\.parentElement\);\}/);
 assert.match(js,/'match-photo-retake'\)\.onclick=\(\)=>start\(currentScore,true\)/);
});
