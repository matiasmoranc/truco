'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const load=import('data:text/javascript,'+encodeURIComponent(fs.readFileSync(path.join(__dirname,'../screen-awake.js'),'utf8')));
const settle=()=>new Promise(r=>setTimeout(r,5));
function phone(){
 const on={},target=()=>({addEventListener:(k,f)=>{(on[k]??=[]).push(f);}}),p={held:0,asked:0,refuse:false,locks:[]};
 const document={...target(),visibilityState:'visible'},navigator={wakeLock:{request:async()=>{p.asked++;if(p.refuse)throw new Error('NotAllowedError');let off;const lock={addEventListener:(k,f)=>{off=f;},release:async()=>{if(lock.gone)return;lock.gone=true;p.held--;off?.();}};p.held++;p.locks.push(lock);return lock;}}};
 return Object.assign(p,{document,navigator,window:target(),fire:async k=>{for(const f of on[k]||[])f();await settle();},see:async v=>{document.visibilityState=v?'visible':'hidden';await p.fire('visibilitychange');}});
}
test('Screen: stays on from the start, is let go in the background and asked for again when coming back',async()=>{
 const {keepScreenAwake}=await load,p=phone();keepScreenAwake(p);await settle();assert.equal(p.held,1);
 await p.fire('pointerdown');await p.fire('pageshow');assert.equal(p.asked,1);
 await p.see(false);assert.equal(p.held,0);await p.fire('pointerdown');assert.equal(p.held,0);await p.see(true);assert.equal(p.held,1);
});
test('Screen: when the phone refuses or takes it back, the next touch asks again',async()=>{
 const {keepScreenAwake}=await load,p=phone();p.refuse=true;keepScreenAwake(p);await settle();assert.equal(p.held,0);assert.equal(p.asked,1);
 p.refuse=false;await p.fire('pointerdown');assert.equal(p.held,1);await p.locks[0].release();await p.fire('pointerdown');assert.equal(p.held,1);
 const old=phone();old.navigator={};assert.doesNotThrow(()=>keepScreenAwake(old));await old.fire('pointerdown');
});
test('Screen: the game and the Lobby Virtual use it, and both go in the apps',()=>{
 const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
 for(const f of ['app.js','bar3d/bar3d.js'])assert.match(read(f),/^keepScreenAwake\(\);/m);
 assert.match(read('scripts/build-mobile.cjs'),/'screen-awake\.js',.*[\s\S]*www\/screen-awake\.js/);
});
