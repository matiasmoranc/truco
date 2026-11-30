const {test}=require('node:test');
const assert=require('node:assert/strict');
const core=require('../functions/tournament-core.cjs');
const {createTournamentService}=require('../functions/tournament.cjs');
const people=n=>Array.from({length:n},(_,i)=>({uid:'u'+i,name:'P'+i}));
const seq=()=>{let i=0;return ()=>((i++*0.37)%1);};

test('A bracket of 5 gives byes in round 0 and reaches a champion',()=>{
 const t={status:'playing',rounds:core.buildRounds(people(5),seq())};
 assert.equal(t.rounds.length,3);assert.equal(t.rounds[0].length,4);
 let open=core.advance(t,{},1000,seq());
 assert.equal(open.length,2);
 assert.equal(t.rounds[0].filter(m=>m.reason==='bye').length,3);
 const results={};
 for(let guard=0;guard<10&&t.status==='playing';guard++){
  for(const m of open)results[m.key]={winner:m.a.uid,reason:'played'};
  open=core.advance(t,results,2000,seq());
 }
 assert.equal(t.status,'done');assert.ok(t.champion?.uid);
});
test('Nobody at a table: the match has no winner and the other side goes on',()=>{
 const t={status:'playing',rounds:core.buildRounds(people(4),seq())};
 const open=core.advance(t,{},0,seq());assert.equal(open.length,2);
 const [m0,m1]=t.rounds[0];
 const next=core.advance(t,{[m0.key]:{winner:null,reason:'none'},[m1.key]:{winner:m1.b.uid,reason:'walkover'}},0,seq());
 assert.equal(next.length,0);
 assert.equal(t.status,'done');assert.equal(t.champion.uid,m1.b.uid);assert.equal(t.rounds[1][0].reason,'walkover');
});
test('A result for someone not in the match is ignored',()=>{
 const t={status:'playing',rounds:core.buildRounds(people(2),seq())};
 core.advance(t,{},0,seq());
 core.advance(t,{r0m0:{winner:'stranger'}},0,seq());
 assert.notEqual(t.rounds[0][0].status,'done');
});
test('Only an approved payment in pesos for the full price counts',()=>{
 assert.ok(core.paymentCounts({status:'approved',currency_id:'UYU',transaction_amount:200},200));
 assert.ok(!core.paymentCounts({status:'pending',currency_id:'UYU',transaction_amount:200},200));
 assert.ok(!core.paymentCounts({status:'approved',currency_id:'USD',transaction_amount:200},200));
 assert.ok(!core.paymentCounts({status:'approved',currency_id:'UYU',transaction_amount:199},200));
 assert.deepEqual(core.parseReference('tabc:uid_1'),{tid:'tabc',uid:'uid_1'});
 assert.equal(core.parseReference('x:y:z'),null);
 assert.equal(core.phoneDigits('099 123 456'),'099 123 456');assert.equal(core.phoneDigits('abc'),null);
});

// A tiny in-memory database with the calls the service uses.
function memoryDb(data={}){
 const get=path=>path.split('/').filter(Boolean).reduce((o,k)=>o?.[k],data);
 const set=(path,value)=>{const keys=path.split('/').filter(Boolean),last=keys.pop();let o=data;for(const k of keys)o=o[k]??={};if(value==null)delete o[last];else o[last]=structuredClone(value);};
 const ref=(path='')=>({
  get:async()=>({val:()=>structuredClone(get(path)??null)}),
  set:async v=>set(path,v),remove:async()=>set(path,null),
  update:async v=>{for(const [k,x] of Object.entries(v)){if(path)set(path+'/'+k,x);else set(k,x);}},
  // Like the Admin SDK: the first run gets null; if the stored value differs, it runs again with it.
  transaction:async fn=>{let next=fn(null);if(get(path)!=null)next=fn(structuredClone(get(path)));if(next===undefined)return {committed:false,snapshot:{val:()=>get(path)}};set(path,next);return {committed:true,snapshot:{val:()=>structuredClone(next)}};}});
 return {data,ref};
}
test('A Mercado Pago notice marks the person as paid only after reading the payment back',async()=>{
 const db=memoryDb({tournaments:{t1:{name:'Copa',price:200,size:8,status:'open',startsAt:9e12}},tournamentAccess:{t1:{u1:{name:'Ana'}}},profiles:{u1:{name:'Ana'}}});
 const calls=[];
 const fetchImpl=async(url,init)=>{calls.push([url,init?.method||'GET']);
  if(url.endsWith('/checkout/preferences'))return {ok:true,json:async()=>({id:'pref1',init_point:'https://mp/pay'})};
  if(url.endsWith('/v1/payments/55'))return {ok:true,json:async()=>({status:'approved',currency_id:'UYU',transaction_amount:200,external_reference:'t1:u1'})};
  return {ok:false,status:404,json:async()=>({})};};
 const service=createTournamentService({db,mpToken:()=>'TEST',liveSecret:()=>'s',webhookUrl:'https://hook',fetchImpl,now:()=>1000});
 const pay=await service.startPayment({uid:'u1',name:'Ana'},{tid:'t1',phone:'099123456'});
 assert.equal(pay.url,'https://mp/pay');
 assert.equal(db.data.tournamentEntries.t1.u1.status,'pending');
 await assert.rejects(service.startPayment({uid:'u2',name:'Bea'},{tid:'t1',phone:'099123456'}),/acceso/);
 await service.paymentNotice('55');
 assert.equal(db.data.tournamentEntries.t1.u1.status,'paid');
 assert.deepEqual(db.data.tournaments.t1.players,{u1:{name:'Ana'}});
 assert.deepEqual((await service.startPayment({uid:'u1',name:'Ana'},{tid:'t1',phone:'099123456'})),{paid:true});
});

test('Starting draws the bracket with the people who paid and opens the table',async()=>{
 const db=memoryDb({tournaments:{t1:{name:'Copa',price:10,size:4,targetPoints:10,status:'open',startsAt:0}},tournamentIndex:{t1:'open'},
  tournamentEntries:{t1:{u1:{name:'Ana',status:'paid'},u2:{name:'Bea',status:'paid',manual:true},u3:{name:'Ceci',status:'pending'}}}});
 const opened=[];
 const fetchImpl=async(url,init)=>{opened.push(JSON.parse(init.body));return {ok:true,json:async()=>({ok:true})};};
 const service=createTournamentService({db,mpToken:()=>'TEST',liveSecret:()=>'s',webhookUrl:'https://hook',fetchImpl,now:()=>5000});
 await service.clock();
 const t=db.data.tournaments.t1;
 assert.equal(t.status,'playing');assert.equal(db.data.tournamentIndex.t1,'playing');
 assert.equal(opened.length,1);assert.deepEqual(opened[0].players.map(p=>p.uid).sort(),['u1','u2']);
 assert.equal(t.rounds[0][0].status,'ready');
 db.data.tournamentResults={t1:{r0m0:{winner:'u2',reason:'played'}}};
 await service.step('t1');
 const done=db.data.tournaments.t1;assert.equal(done.status,'done');assert.equal(done.champion.uid,'u2');assert.equal(db.data.tournamentIndex.t1,'done');
});
