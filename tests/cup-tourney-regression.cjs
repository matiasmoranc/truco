'use strict';
// Torneo de eliminación por rondas (byRound): holding a seat, the rounds together, and what the game shows.
const test=require('node:test'),assert=require('node:assert/strict');
const core=require('../functions/tournament-core.cjs');
const {createTournamentService}=require('../functions/tournament.cjs');
const source=require('node:fs').readFileSync(require('node:path').join(__dirname,'../cup-tourney.js'),'utf8').replace(/^import .*$/m,'const basesView=()=>null;');
const client=import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
const T0=Date.UTC(2026,11,24,23,0);
const cup=(extra={})=>({kind:'signup',byRound:true,format:'knockout',name:'Copa',price:0,size:8,targetPoints:20,status:'open',startsAt:T0,players:{},...extra});
const user=n=>({uid:'u'+n,name:'P'+n});
function memoryDb(data={}){
 const get=path=>path.split('/').filter(Boolean).reduce((o,k)=>o?.[k],data);
 const set=(path,value)=>{const keys=path.split('/').filter(Boolean),last=keys.pop();let o=data;for(const k of keys)o=o[k]??={};if(value==null)delete o[last];else o[last]=structuredClone(value);};
 const ref=(path='')=>({get:async()=>({val:()=>structuredClone(get(path)??null)}),set:async v=>set(path,v),remove:async()=>set(path,null),
  update:async v=>{for(const [k,x] of Object.entries(v))set(path?path+'/'+k:k,x);},
  transaction:async fn=>{let next=fn(null);if(get(path)!=null)next=fn(structuredClone(get(path)));if(next===undefined)return {committed:false,snapshot:{val:()=>get(path)}};set(path,next);return {committed:true,snapshot:{val:()=>structuredClone(next)}};}});
 return {data,ref};
}
function lab(t,now={at:T0-3600000}){
 const access=Object.fromEntries(Array.from({length:80},(_,i)=>['u'+i,{name:'P'+i}]));
 const db=memoryDb({tournaments:{t1:t},tournamentIndex:{t1:t.status},tournamentAccess:{t1:access}}),opened=[],pushed=[];
 const service=createTournamentService({db,mpToken:()=>'',liveSecret:()=>'s',webhookUrl:'x',push:async(uid,m)=>{pushed.push([uid,m]);return 1;},now:()=>now.at,
  fetchImpl:async(url,init)=>{opened.push(JSON.parse(init.body));return {ok:true,json:async()=>({ok:true})};}});
 return {db,service,opened,pushed,now,t:()=>db.data.tournaments.t1};
}

test('The administrator creates it for 8, 16, 32 or 64, free and without groups',()=>{
 const base={byRound:true,name:'Copa',price:0,size:64,targetPoints:20,startsAt:T0};
 assert.equal(core.cleanTournament(base).byRound,true);
 for(const bad of [{size:40},{size:4},{price:100},{size:16,format:'groups',groupCount:4,qualify:2}])assert.throws(()=>core.cleanTournament({...base,...bad}),/rondas/);
 assert.equal(core.cleanTournament({...base,byRound:undefined,size:40}).byRound,false);
});

test('Inscribirme holds the seat at once; yes keeps it, no frees it',async()=>{
 const l=lab(cup());
 const got=await l.service.seat(user(1),'t1','hold');
 assert.equal(got.until-l.now.at,core.HOLD_MS);assert.ok(l.t().players.u1.hold);assert.equal(l.db.data.tournamentEntries,undefined);
 await l.service.seat(user(1),'t1','accept');
 assert.equal(l.t().players.u1.hold,undefined);assert.equal(l.db.data.tournamentEntries.t1.u1.status,'paid');
 assert.equal((await l.service.seat(user(1),'t1','hold')).joined,true,'already in');
 await l.service.seat(user(2),'t1','hold');await l.service.seat(user(2),'t1','refuse');
 assert.deepEqual(Object.keys(l.t().players),['u1']);
 await l.service.seat(user(1),'t1','refuse').catch(()=>{});
 assert.ok(l.t().players.u1,'a late «no» never throws out somebody who accepted');
 await l.service.leave(user(1),'t1');assert.equal(l.t().players?.u1,undefined);
});

test('The last seat is for one; a hold that runs out frees it',async()=>{
 const l=lab(cup());
 for(let i=0;i<7;i++)await l.service.seat(user(i),'t1','accept');
 await l.service.seat(user(7),'t1','hold');
 await assert.rejects(l.service.seat(user(8),'t1','hold'),/completo/);
 l.now.at+=core.HOLD_MS+1;
 await l.service.seat(user(8),'t1','hold');
 await assert.rejects(l.service.seat(user(7),'t1','accept'),/completo/);
 l.now.at+=core.HOLD_MS+1;await l.service.clock();
 assert.equal(Object.keys(l.t().players).length,7);
 await assert.rejects(l.service.seat({uid:'zz',name:'Z'},'t1','hold'),/acceso/);
});

test('It starts at its hour with whoever accepted; a seat only held does not play and nobody enters after',async()=>{
 const l=lab(cup());
 for(let i=0;i<5;i++)await l.service.seat(user(i),'t1','accept');
 l.now.at=T0-1000;await l.service.seat(user(6),'t1','hold');
 l.now.at=T0+1;await l.service.clock();
 const t=l.t();assert.equal(t.status,'playing');assert.equal(Object.keys(t.players).length,5);
 assert.equal(t.rounds[0].filter(m=>m.reason==='bye').length,3);
 await assert.rejects(l.service.seat(user(6),'t1','accept'),/cerró/);
});

test('A round opens only when the whole round before is over, all its tables together',async()=>{
 const l=lab(cup({size:16}));
 for(let i=0;i<16;i++)await l.service.seat(user(i),'t1','accept');
 l.now.at=T0;await l.service.clock();
 assert.equal(l.opened.length,8);assert.equal(l.pushed.length,16);assert.match(l.pushed[0][1].title,/8vos/);
 assert.equal(l.t().rounds[0][0].deadline-T0,core.ROUND_SIT_MS);
 l.db.data.tournamentResults={t1:{}};
 for(let i=0;i<7;i++){const m=l.t().rounds[0][i];l.db.data.tournamentResults.t1[m.key]={winner:m.a.uid,reason:'played'};await l.service.step('t1');}
 assert.equal(l.opened.length,8,'nobody plays 4tos yet');assert.ok(l.t().rounds[1].every(m=>m.status==='waiting'&&!m.a));
 const last=l.t().rounds[0][7];l.db.data.tournamentResults.t1[last.key]={winner:last.b.uid,reason:'played'};await l.service.step('t1');
 assert.equal(l.opened.length,12);assert.ok(l.t().rounds[1].every(m=>m.status==='ready'&&m.a&&m.b));
});

test('Tournaments of 2 to 64 people, with matches nobody came to, always reach an end, round by round',()=>{
 let seed=7;const random=()=>{seed=(seed*16807)%2147483647;return seed/2147483647;};
 for(let n=2;n<=64;n++)for(const absent of [0,.15]){
  const t=cup({status:'playing',rounds:core.buildRounds(Array.from({length:n},(_,i)=>user(i)),random)}),results={};let open=core.advance(t,results,0,random),turns=0;
  while(t.status==='playing'){
   assert.ok(open.length,'something to play with '+n);assert.equal(new Set(open.map(m=>m.key.split('m')[0])).size,1,'one round at a time');
   for(const m of open.sort(()=>random()-.5))results[m.key]=random()<absent?{winner:null,reason:'none'}:{winner:random()<.5?m.a.uid:m.b.uid,reason:'played'};
   open=core.advance(t,results,0,random);assert.ok(++turns<=6);
  }
  if(!absent)assert.ok(t.champion?.uid);
 }
});

test('What each one sees: play, locked until the round ends, out, champion',async()=>{
 const c=await client,t=cup({size:8,status:'playing',players:{},rounds:core.buildRounds(Array.from({length:8},(_,i)=>user(i)),()=>.5)}),results={};
 core.advance(t,results,0);t.rounds.flat().forEach(m=>{if(m.status==='pending-table')m.status='ready';});
 const m=t.rounds[0][0],me=m.a.uid,rival=m.b.uid;
 assert.equal(c.standing(t,me).kind,'play');assert.equal(c.playLabel(c.standing(t,me).r,3),'Jugar 4tos');
 results[m.key]={winner:me,reason:'played'};core.advance(t,results,0);
 const wait=c.standing(t,me);assert.deepEqual([wait.kind,wait.r,wait.now,wait.left],['wait',1,0,3]);
 assert.equal(c.standing(t,rival).kind,'out');assert.equal(c.standing(t,'otro').kind,'watch');
 while(t.status==='playing'){for(const x of t.rounds.flat())if(x.a&&x.b&&x.status!=='done')results[x.key]={winner:[x.a.uid,x.b.uid].includes(me)?me:x.a.uid,reason:'played'};core.advance(t,results,0);}
 assert.equal(c.standing(t,me).kind,'champion');
 assert.deepEqual([0,1,2,3,4,5].map(r=>c.playLabel(r,6)),['Jugar 32avos','Jugar 16avos','Jugar 8vos','Jugar 4tos','Jugar semifinal','Jugar la final']);
});

test('How long it says it lasts, and the seats shown',async()=>{
 const c=await client;
 assert.deepEqual(c.durationRange(64,20),[40,55]);assert.deepEqual(c.durationRange(16,30),[40,50]);
 assert.equal(c.durationText({size:16,targetPoints:20}),'entre 25 y 35 minutos');assert.equal(c.durationText({size:64,targetPoints:30}),'entre 1 h y 1 h 15 min');
 const list=c.seats({players:{a:{name:'A',at:2},b:{name:'B',at:1,hold:500},c:{name:'C',at:3,hold:50}}},100);
 assert.deepEqual(list.map(p=>[p.uid,p.held]),[['b',true],['a',false]]);
});

test('Watching a table never shows a card somebody still holds',async()=>{
 const c=await client,card=(rank,suit)=>({id:rank+suit,rank,suit});
 const room={status:'started',scores:{player1:3,player2:5},muestra:card(4,'♠'),handCounts:{player1:1,player2:2},
  tricks:[{winner:'player1',played:[{playerId:'player1',card:card(1,'♠')},{playerId:'player2',card:card(7,'♦')}]}],trickCards:[{playerId:'player1',card:card(3,'♥')}],feed:[{text:'P1 dice TRUCO',time:1}]};
 const v=c.tableView(room);
 assert.deepEqual(v.played.player1.map(x=>x.rank),[1,3]);assert.equal(v.played.player1[0].won,true);assert.equal(v.played.player2.length,1);
 assert.deepEqual(v.left,{player1:1,player2:2});assert.equal(v.over,false);assert.equal(c.tableView({...room,status:'complete'}).over,true);
});
