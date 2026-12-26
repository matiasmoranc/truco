'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
// howto-demos.js is a browser module: load its text as one.
const load=()=>import('data:text/javascript,'+encodeURIComponent(fs.readFileSync(path.join(__dirname,'..','howto-demos.js'),'utf8')));
const memory=()=>{const m=new Map();return {getItem:k=>m.has(k)?m.get(k):null,setItem:(k,v)=>m.set(k,String(v))};};

test('"Funcionalidades" shows after two games of the day, once a day, until its last video is reached',async()=>{
 const {featureTour}=await load();
 let day='2026-12-04';const storage=memory(),tour=featureTour(storage,()=>day);
 assert.equal(tour.shouldShow(),false);
 tour.recordGame('a');tour.recordGame('a');
 assert.equal(tour.shouldShow(),false,'the same game counts once');
 tour.recordGame('b');
 assert.equal(tour.shouldShow(),true);
 tour.markShown();
 assert.equal(tour.shouldShow(),false,'only once a day');
 day='2026-12-05';
 assert.equal(tour.shouldShow(),false,'yesterday\'s games do not count');
 tour.recordGame('c');tour.recordGame('d');
 assert.equal(tour.shouldShow(),true,'closed before the end: it comes back the next day');
 tour.markDone();
 day='2026-12-06';tour.recordGame('e');tour.recordGame('f');
 assert.equal(tour.shouldShow(),false,'after reaching the last video it never shows again');
});

test('"Funcionalidades" closed before the end shows 3 times at most, counting the one from before the times were kept',async()=>{
 const {featureTour}=await load();
 for(const [before,left] of [[null,3],[{shownDay:'2026-12-01'},2]]){
  let day='',shows=0;const storage=memory(),tour=featureTour(storage,()=>day);if(before)storage.setItem('truco-features-tour',JSON.stringify(before));
  for(let i=5;i<15;i++){day='2026-12-'+String(i).padStart(2,'0');tour.recordGame('a'+i);tour.recordGame('b'+i);if(tour.shouldShow()){shows++;tour.markShown();}}
  assert.equal(shows,left);
 }
});
