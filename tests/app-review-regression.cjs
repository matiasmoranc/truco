const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const load=import('data:text/javascript;base64,'+Buffer.from(fs.readFileSync(path.join(__dirname,'../app-review.js'),'utf8')).toString('base64'));
const DAY=86400000;
function setup(){
 const store={},asked=[];let clock=Date.UTC(2026,10,1,15);
 const storage={getItem:k=>store[k]??null,setItem:(k,v)=>{store[k]=v;}};
 const native={isNative:true,requestReview:async()=>{asked.push(clock);}};
 return {storage,native,asked,now:()=>clock,tick:ms=>{clock+=ms;}};
}
test('Asks for a rating on the result screen after 5 games on 5 days, on the second win in a row, then not for 60 days',async()=>{
 const {installAppReview}=await load;const s=setup();
 const review=installAppReview({native:s.native,storage:s.storage,now:s.now,wait:async()=>{}});
 let n=0;const game=won=>review.record('g'+(++n),won);
 // Four days with wins in a row: not enough days yet.
 for(let d=0;d<4;d++){assert.equal(game(true),false);assert.equal(game(true),false);s.tick(DAY);}
 // Fifth day: a loss, then a win (streak 1), then a win (streak 2): asked.
 assert.equal(game(false),false);assert.equal(game(true),false);assert.equal(game(true),true);
 await new Promise(r=>setImmediate(r));assert.equal(s.asked.length,1);
 // The same game seen again does not count.
 assert.equal(review.record('g'+n,true),false);
 // Not again within 60 days, even with more wins in a row.
 s.tick(30*DAY);assert.equal(game(true),false);assert.equal(game(true),false);
 s.tick(31*DAY);assert.equal(game(true),true);await new Promise(r=>setImmediate(r));assert.equal(s.asked.length,2);
});
test('The web never asks',async()=>{
 const {installAppReview}=await load;const s=setup();
 const review=installAppReview({native:{isNative:false},storage:s.storage,now:s.now,wait:async()=>{}});
 for(let i=0;i<20;i++){review.record('w'+i,true);s.tick(DAY);}
 assert.equal(review.available(),false);
});
