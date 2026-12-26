'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../live-tables.js'),'utf8');
// A phone with its own clock, a table server and a network that can die in silence (nothing arrives, no close event).
async function phone(t){
 t.mock.timers.enable({apis:['setTimeout','setInterval','Date'],now:1e12});
 const p={sockets:[],alive:true,delay:50,answers:true,pings:0,status:'started',seen:[]};
 class Socket{
  constructor(){this.readyState=0;p.sockets.push(this);const go=()=>{if(this.readyState===0){this.readyState=1;this.onopen?.();}};if(p.alive)setTimeout(go,p.delay);}
  get reach(){return p.alive&&this===p.sockets.at(-1);}
  say(x){if(this.reach)setTimeout(()=>this.onmessage?.({data:typeof x==='string'?x:JSON.stringify(x)}),p.delay);}
  send(x){if(x==='ping'){p.pings++;if(p.answers)this.say('pong');return;}const m=JSON.parse(x);if(m.t==='auth'){this.say({t:'res',id:m.id,ok:true});this.say({t:'state',room:{status:p.status,turn:p.turn},hand:null,now:Date.now()});}}
  // The confirmation of closing a dead socket never comes.
  close(){this.readyState=2;}
 }
 const was=globalThis.WebSocket;globalThis.WebSocket=Socket;const error=console.error;console.error=()=>{};t.after(()=>{globalThis.WebSocket=was;console.error=error;});
 const {createLiveTables}=await import('data:text/javascript,'+encodeURIComponent(source+'\n//'+Math.random()));
 const live=createLiveTables({url:'https://x',token:async()=>'t'});
 p.start=()=>live.watchTable('ABCDE',s=>p.seen.push([Date.now(),s.room.turn]));
 p.run=async ms=>{for(let i=0;i<ms;i+=50){t.mock.timers.tick(50);await Promise.resolve();await Promise.resolve();}};
 p.push=turn=>{p.turn=turn;p.sockets.at(-1).say({t:'state',room:{status:p.status,turn},hand:null,now:Date.now()});};
 p.start();await p.run(500);return p;
}
test('Cut in a game: the rival plays, the news never comes, and the table is back with most of the turn left',async t=>{
 const p=await phone(t);assert.equal(p.sockets.length,1);
 p.alive=false;await p.run(1000);const played=Date.now();p.turn='mine';
 // The old socket is dead for good, though the phone has network again.
 await p.run(3000);p.alive=true;p.sockets[0].send=()=>{};await p.run(15000);
 const news=p.seen.find(([,turn])=>turn==='mine');assert.ok(news,'reconnected');assert.ok(news[0]-played<=11500,'after '+(news[0]-played)+' ms');assert.equal(p.sockets.length,2);
});
test('A longer cut: attempts that hang are given up, and it returns soon after the network does',async t=>{
 const p=await phone(t);p.alive=false;await p.run(35000);assert.ok(p.sockets.length>=3);p.turn='mine';p.alive=true;const back=Date.now();
 await p.run(16000);const news=p.seen.find(([,turn])=>turn==='mine');assert.ok(news&&news[0]-back<=16000);
});
test('A working connection is never replaced, even slow or in silence; outside a game it asks rarely',async t=>{
 const p=await phone(t);p.delay=2500;await p.run(120000);assert.equal(p.sockets.length,1);assert.ok(p.pings>=15&&p.pings<=40,p.pings+' pings');
 p.status='waiting';p.push('x');await p.run(6000);p.pings=0;await p.run(120000);assert.equal(p.sockets.length,1);assert.ok(p.pings<=5,p.pings+' pings');
});
test('Waking from sleep asks again before giving the socket up, and a replaced socket is not listened to',async t=>{
 const p=await phone(t);p.answers=false;await p.run(6000);t.mock.timers.setTime(Date.now()+60000);p.answers=true;await p.run(4000);assert.equal(p.sockets.length,1);
 const old=p.sockets[0];p.alive=false;await p.run(14000);p.alive=true;await p.run(12000);assert.ok(p.sockets.length>1);
 const n=p.seen.length;old.onmessage({data:JSON.stringify({t:'state',room:{status:'started',turn:'old'}})});assert.equal(p.seen.length,n);
});
