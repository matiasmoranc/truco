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
 const pay=await service.startPayment({uid:'u1',name:'Ana'},{tid:'t1'});
 assert.equal(pay.url,'https://mp/pay');
 assert.equal(db.data.tournamentEntries.t1.u1.status,'pending');
 await assert.rejects(service.startPayment({uid:'u2',name:'Bea'},{tid:'t1'}),/acceso/);
 await service.paymentNotice('55');
 assert.equal(db.data.tournamentEntries.t1.u1.status,'paid');
 assert.deepEqual(Object.fromEntries(Object.entries(db.data.tournaments.t1.players).map(([u,x])=>[u,{name:x.name}])),{u1:{name:'Ana'}});assert.ok(Number.isInteger(db.data.tournaments.t1.players.u1.seat),'a seat taken');
 assert.deepEqual((await service.startPayment({uid:'u1',name:'Ana'},{tid:'t1'})),{paid:true});
});

test('Starting draws the bracket with the people who paid and opens the table',async()=>{
 const db=memoryDb({tournaments:{t1:{name:'Copa',price:10,size:4,targetPoints:10,status:'open',startsAt:0,players:{u1:{name:'Ana',seat:0},u2:{name:'Bea',seat:3}}}},tournamentIndex:{t1:'open'},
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

// ---- Grupos + Copa ----
function playAll(t,pick=m=>m.a.uid,limit=400){
 const results={};let open=core.advance(t,results,1000,seq());
 for(let guard=0;guard<limit&&t.status==='playing';guard++){
  if(!open.length)break;
  for(const m of open)results[m.key]={winner:pick(m),reason:'played',points:{[m.a.uid]:30,[m.b.uid]:12}};
  open=core.advance(t,results,2000,seq());
 }
 return results;
}
test('Groups: everyone plays everyone once, one match per player per fecha',()=>{
 const groups=core.buildGroups(people(10),4,seq());
 assert.deepEqual(groups.map(g=>g.players.length).sort(),[3,3,4]);
 for(const g of groups){
  const n=g.players.length;assert.equal(g.matches.length,n*(n-1)/2);
  const pairs=new Set(g.matches.map(m=>[m.a.uid,m.b.uid].sort().join('-')));assert.equal(pairs.size,g.matches.length);
  for(const f of new Set(g.matches.map(m=>m.fecha))){const ids=g.matches.filter(m=>m.fecha===f).flatMap(m=>[m.a.uid,m.b.uid]);assert.equal(new Set(ids).size,ids.length);}
 }
});
test('Groups: a player only gets the next fecha once both are free',()=>{
 const t={status:'playing',format:'groups',phase:'groups',qualify:2,targetPoints:30,groups:core.buildGroups(people(4),4,seq())};
 const open=core.advance(t,{},0,seq());
 assert.equal(open.length,2);assert.ok(open.every(m=>m.fecha===0));
 const [m0]=open;
 const next=core.advance(t,{[m0.key]:{winner:m0.a.uid,reason:'played',points:{[m0.a.uid]:30,[m0.b.uid]:10}}},0,seq());
 assert.ok(next.every(m=>m.fecha===0),'fecha 2 waits: each fecha 2 match has a player still busy in fecha 1');
 const g=t.groups[0];assert.equal(g.table[0].uid,m0.a.uid);assert.equal(g.table[0].tf,30);
});
test('Groups + Copa with 40 players: 10 groups, 20 to the cup, cross-group first round, a champion',()=>{
 const t={status:'playing',format:'groups',phase:'groups',qualify:2,targetPoints:30,groups:core.buildGroups(people(40),4,seq())};
 assert.equal(t.groups.length,10);
 playAll(t,m=>m.a.uid<m.b.uid?m.a.uid:m.b.uid);
 assert.equal(t.phase,'cup');assert.equal(t.status,'done');assert.ok(t.champion?.uid);
 const first=t.rounds[0];assert.equal(first.length,16);
 const real=first.filter(m=>m.a&&m.b);assert.equal(real.length,4);
 for(const m of real)assert.notEqual(m.a.from.split(' ')[1],m.b.from.split(' ')[1]);
 assert.equal(t.rounds.length,5);
});
test('Groups with 4 players and 1 qualifier is a league: the group winner is the champion',()=>{
 const t={status:'playing',format:'groups',phase:'groups',qualify:1,targetPoints:30,groups:core.buildGroups(people(4),4,seq())};
 playAll(t,m=>m.a.uid<m.b.uid?m.a.uid:m.b.uid);
 assert.equal(t.status,'done');assert.equal(t.champion.uid,'u0');assert.equal(t.rounds,undefined);
});
test('Groups with 4 players and 2 qualifiers ends in a final between the top two',()=>{
 const t={status:'playing',format:'groups',phase:'groups',qualify:2,targetPoints:30,groups:core.buildGroups(people(4),4,seq())};
 playAll(t,m=>m.a.uid<m.b.uid?m.a.uid:m.b.uid);
 assert.equal(t.rounds.length,1);assert.deepEqual([t.rounds[0][0].a.uid,t.rounds[0][0].b.uid].sort(),['u0','u1']);
 assert.equal(t.champion.uid,'u0');
});
test('Table: wins first, then tantos difference; a walkover counts as a win by the full score',()=>{
 const g={players:people(3),matches:[
  {key:'g0m0',fecha:0,a:{uid:'u0'},b:{uid:'u1'},status:'done',winner:'u0',points:{u0:30,u1:28}},
  {key:'g0m1',fecha:1,a:{uid:'u1'},b:{uid:'u2'},status:'done',winner:'u1',points:{u1:30,u2:5}},
  {key:'g0m2',fecha:2,a:{uid:'u2'},b:{uid:'u0'},status:'done',winner:'u2',points:{u2:30,u0:29}}]};
 const table=core.standings(g);
 assert.deepEqual(table.map(r=>r.uid),['u1','u0','u2']);assert.equal(table[0].pg,1);
 const t={status:'playing',format:'groups',phase:'groups',qualify:1,targetPoints:20,groups:core.buildGroups(people(2),4,seq())};
 const open=core.advance(t,{},0,seq());
 core.advance(t,{[open[0].key]:{winner:open[0].b.uid,reason:'walkover'}},0,seq());
 assert.equal(t.groups[0].matches[0].points[open[0].b.uid],20);assert.equal(t.champion.uid,open[0].b.uid);
});
test('Starting a groups tournament draws groups and opens the fecha 1 tables',async()=>{
 const entries={};for(let i=0;i<8;i++)entries['u'+i]={name:'P'+i,status:'paid'};
 const db=memoryDb({tournaments:{t1:{name:'Liga',price:10,size:8,targetPoints:10,status:'open',startsAt:0,format:'groups',groupSize:4,qualify:2}},tournamentIndex:{t1:'open'},tournamentEntries:{t1:entries}});
 const opened=[];
 const fetchImpl=async(url,init)=>{opened.push(JSON.parse(init.body));return {ok:true,json:async()=>({ok:true})};};
 const service=createTournamentService({db,mpToken:()=>'TEST',liveSecret:()=>'s',webhookUrl:'https://hook',fetchImpl,now:()=>5000});
 await service.clock();
 const t=db.data.tournaments.t1;
 assert.equal(t.phase,'groups');assert.equal(t.groups.length,2);assert.equal(opened.length,4);
 assert.ok(opened.every(o=>/^g\d+m\d+$/.test(o.key)));
 assert.ok(t.groups.every(g=>g.matches.filter(m=>m.status==='ready').length===2));
 await service.decide('t1',opened[0].key,opened[0].players[0].uid);
 assert.equal(db.data.tournamentResults.t1[opened[0].key].winner,opened[0].players[0].uid);
});
test('The form: cupo 4 to 64; groups: how many (3 to 8 each) and 1 to 4 qualifiers',()=>{
 const base={name:'Copa',rules:'x',prize:'y',price:100,targetPoints:30,startsAt:Date.UTC(2027,0,1)};
 assert.equal(core.cleanTournament({...base,size:40}).format,'knockout');
 assert.throws(()=>core.cleanTournament({...base,size:3}),/cupo/);
 assert.throws(()=>core.cleanTournament({...base,size:65}),/cupo/);
 const g=core.cleanTournament({...base,size:40,format:'groups',groupCount:10,qualify:2});assert.equal(g.groupCount,10);assert.equal(g.qualify,2);
 const one=core.cleanTournament({...base,size:6,format:'groups',groupCount:1,qualify:4});assert.equal(one.groupCount,1);assert.equal(one.qualify,4);
 assert.throws(()=>core.cleanTournament({...base,size:12,format:'groups',groupCount:5,qualify:1}),/menos de 3/);
 assert.throws(()=>core.cleanTournament({...base,size:12,format:'groups',groupCount:1,qualify:1}),/Máximo 8/);
 assert.throws(()=>core.cleanTournament({...base,size:12,format:'groups',groupCount:4,qualify:3}),/Pasan/);
});
test('Bases is optional: hidden unless the admin turns it on, and then the text is required',()=>{
 const base={name:'Copa',prize:'',price:0,size:4,targetPoints:30,startsAt:Date.UTC(2027,0,1)};
 assert.equal(core.cleanTournament({...base,rules:''}).showRules,false);
 assert.equal(core.cleanTournament({...base,rules:'x',showRules:true}).showRules,true);
 assert.throws(()=>core.cleanTournament({...base,rules:'',showRules:true}),/bases/);
});
test('Empezar ahora without 2 paid keeps it open; a canceled one can be reopened with a new hour',async()=>{
 const db=memoryDb({tournaments:{t1:{name:'Copa',rules:'x',prize:'y',price:10,size:4,targetPoints:10,status:'open',startsAt:9e12,format:'knockout'}},tournamentIndex:{t1:'open'},tournamentEntries:{t1:{u1:{name:'Ana',status:'pending'}}}});
 const service=createTournamentService({db,mpToken:()=>'T',liveSecret:()=>'s',webhookUrl:'h',fetchImpl:async()=>({ok:true,json:async()=>({})}),now:()=>Date.UTC(2026,5,1)});
 await assert.rejects(service.startNow('t1'),/sigue abierto/);
 assert.equal(db.data.tournaments.t1.status,'open');
 Object.assign(db.data.tournaments.t1,{status:'canceled',cancelReason:'Menos de 2 inscriptos.'});db.data.tournamentIndex.t1='canceled';
 const input={id:'t1',name:'Copa',rules:'x',prize:'y',price:10,size:4,targetPoints:10,format:'knockout'};
 await assert.rejects(service.save({...input,startsAt:Date.UTC(2026,1,1)}),/todavía no pasaron/);
 await service.save({...input,startsAt:9e12});
 assert.equal(db.data.tournaments.t1.status,'open');assert.equal(db.data.tournamentIndex.t1,'open');assert.equal(db.data.tournaments.t1.cancelReason,undefined);
});
test('A free tournament: Inscribirme signs up without Mercado Pago, no phone asked even with a prize, and you can leave',async()=>{
 const base={name:'Copa',rules:'x',price:0,size:4,targetPoints:30,startsAt:Date.UTC(2027,0,1)};
 const clean=core.cleanTournament({...base,prize:''});assert.equal(clean.price,0);assert.equal(clean.prize,'');
 assert.throws(()=>core.cleanTournament({...base,price:-1}),/monto/);
 const db=memoryDb({tournaments:{t1:{...clean,status:'open',startsAt:9e12}},tournamentAccess:{t1:{u1:{name:'Ana'}}}});
 let calls=0;
 const service=createTournamentService({db,mpToken:()=>'T',liveSecret:()=>'s',webhookUrl:'h',fetchImpl:async()=>{calls++;return {ok:true,json:async()=>({})};},now:()=>1000});
 assert.deepEqual(await service.startPayment({uid:'u1',name:'Ana'},{tid:'t1'}),{joined:true});
 assert.equal(calls,0);assert.equal(db.data.tournamentEntries.t1.u1.status,'paid');assert.deepEqual(Object.fromEntries(Object.entries(db.data.tournaments.t1.players).map(([u,x])=>[u,{name:x.name}])),{u1:{name:'Ana'}});assert.ok(Number.isInteger(db.data.tournaments.t1.players.u1.seat),'a seat taken');
 await service.leave({uid:'u1'},'t1');
 assert.equal(db.data.tournamentEntries.t1.u1,undefined);assert.equal(db.data.tournaments.t1.players.u1,undefined);
 db.data.tournaments.t1.prize='Una medialuna';
 assert.deepEqual(await service.startPayment({uid:'u1',name:'Ana'},{tid:'t1'}),{joined:true});
});
test('Bots: two bots never get a table (drawn at once); a bot against a person gets one',()=>{
 const bots=core.BOT_NAMES.slice(0,3).map(name=>({uid:core.botUid(name),name}));
 const t={status:'playing',format:'groups',phase:'groups',qualify:2,targetPoints:30,groups:core.buildGroups([...bots,{uid:'u1',name:'Ana'}],4,seq())};
 const open=core.advance(t,{},0,seq());
 assert.ok(open.every(m=>[m.a.uid,m.b.uid].includes('u1')),'only the matches with the person need a table');
 assert.ok(t.groups[0].matches.filter(m=>m.status==='done').every(m=>core.isBot(m.a)&&core.isBot(m.b)&&m.points[m.winner]===30));
 assert.equal(core.botUid('Bot Inés'),'house_Bot_In_s');
});
test('The admin fills free seats with bots and can take one out',async()=>{
 const db=memoryDb({tournaments:{t1:{name:'Copa',price:0,size:4,targetPoints:10,status:'open',startsAt:9e12}},tournamentEntries:{t1:{u1:{name:'Ana',status:'paid'}}}});
 const service=createTournamentService({db,mpToken:()=>'T',liveSecret:()=>'s',webhookUrl:'h',fetchImpl:async()=>({ok:true,json:async()=>({})}),now:()=>1000});
 assert.equal(await service.addBots('t1',10),3);
 const bots=Object.entries(db.data.tournamentEntries.t1).filter(([,e])=>e.bot);
 assert.equal(bots.length,3);assert.equal(Object.keys(db.data.tournaments.t1.players).length,3);
 await assert.rejects(service.addBots('t1',1),/completo/);
 await service.removeBot('t1',bots[0][0]);
 assert.equal(db.data.tournamentEntries.t1[bots[0][0]],undefined);
 await assert.rejects(service.removeBot('t1','u1'),/no es un bot/);
});
test('The cruces show from the first sign-up, keep each seat, and the start plays them; the champion is listed',async()=>{
 const db=memoryDb({tournaments:{t1:{name:'Copa',price:0,size:4,targetPoints:10,status:'open',startsAt:9e12,players:{u1:{name:'Ana'}}}},tournamentIndex:{t1:'open'},
  tournamentEntries:{t1:{u1:{name:'Ana',status:'paid'}}}});
 let clock=1000;
 const service=createTournamentService({db,mpToken:()=>'T',liveSecret:()=>'s',webhookUrl:'h',fetchImpl:async()=>({ok:true,json:async()=>({})}),now:()=>clock});
 await service.addBots('t1',2);
 const seatsOf=()=>Object.fromEntries(Object.entries(db.data.tournaments.t1.players).map(([u,x])=>[u,x.seat]));
 const draw=db.data.tournaments.t1.draw;
 assert.equal(draw?.rounds?.[0]?.length,2,'3 of 4: the semifinals already show');
 assert.equal(draw.rounds[0].flatMap(m=>[m.a,m.b]).filter(x=>x?.free).length,1,'with one Lugar libre');
 const before=seatsOf();
 const bot=Object.keys(db.data.tournaments.t1.players).find(u=>u!=='u1');
 await service.removeBot('t1',bot);
 assert.equal(db.data.tournaments.t1.draw.rounds[0].flatMap(m=>[m.a,m.b]).filter(x=>x?.free).length,2,'a freed seat shows as free');
 for(const [u,seat] of Object.entries(seatsOf()))assert.equal(seat,before[u],'the others keep their seat');
 await service.addBots('t1',2);
 const again=structuredClone(db.data.tournaments.t1.draw);assert.ok(again.rounds);
 db.data.tournaments.t1.startsAt=0;clock=5000;
 await service.clock();
 const t=db.data.tournaments.t1;
 assert.equal(t.status,'playing');assert.equal(t.draw,undefined);
 assert.deepEqual(t.rounds[0].map(m=>[m.a.uid,m.b.uid]),again.rounds[0].map(m=>[m.a.uid,m.b.uid]),'the start plays the cruces shown');
 // Finish it by hand: the champion goes to the public list.
 for(const m of t.rounds[0])db.data.tournamentResults={...db.data.tournamentResults,t1:{...db.data.tournamentResults?.t1,[m.key]:{winner:m.a.uid,reason:'admin'}}};
 await service.step('t1');
 const final=db.data.tournaments.t1.rounds[1][0];
 if(db.data.tournaments.t1.status!=='done'){db.data.tournamentResults.t1[final.key]={winner:final.a.uid,reason:'admin'};await service.step('t1');}
 assert.equal(db.data.tournaments.t1.status,'done');
 assert.equal(db.data.tournamentChampions.t1.champion.uid,db.data.tournaments.t1.champion.uid);
 assert.equal(db.data.tournamentChampions.t1.players,4);
});
test('Groups: the chosen number of groups, the fixture fixed by seat while it fills up, empty seats out at the start',()=>{
 const t={status:'open',format:'groups',groupCount:2,qualify:2,size:8,players:Object.fromEntries(Array.from({length:3},(_,i)=>['u'+i,{name:'P'+i}]))};
 const a=core.drawNow(t,seq());assert.equal(a.groups.length,2);
 assert.equal(a.groups.reduce((n,g)=>n+g.matches.length,0),12,'every seat in the fixture: 6 matches a group of 4');
 t.draw=a;assert.equal(core.drawNow(t,seq()),a,'same seats, same draw');
 const mine=a.groups.flatMap(g=>g.matches).filter(m=>m.a.uid==='u0'||m.b.uid==='u0').map(m=>m.key+':'+m.fecha);
 t.players.u7={name:'P7'};const b=core.drawNow(t,seq());
 assert.deepEqual(b.groups.flatMap(g=>g.matches).filter(m=>m.a.uid==='u0'||m.b.uid==='u0').map(m=>m.key+':'+m.fecha),mine,'a new sign-up does not move anyone');
 const played=core.seatDraw(t,{start:true});
 assert.ok(played.groups.every(g=>g.players.every(p=>!p.free)&&g.matches.every(m=>m.a&&m.b&&!m.a.free&&!m.b.free)));
 const one={status:'open',format:'groups',groupCount:1,size:5,players:{a:{name:'A'},b:{name:'B'}}};
 assert.equal(core.drawNow(one,seq()).groups.length,1,'a single group');
 const old={status:'open',format:'groups',groupSize:4,size:8,players:{a:{name:'A'}}};
 assert.equal(core.drawNow(old,seq()).groups.length,2,'older tournaments: about size/groupSize groups');
});
test('Knockout not full at the start: empty seats are byes and the player goes on',()=>{
 const t={status:'open',format:'knockout',size:8,players:{a:{name:'A',seat:0},b:{name:'B',seat:2},c:{name:'C',seat:1}}};
 const played=core.seatDraw(t,{start:true});
 const game={status:'playing',targetPoints:10,rounds:played.rounds};
 core.advance(game,{},1000,seq());
 const r0=game.rounds[0];
 assert.ok(r0.filter(m=>m.reason==='bye').length>=2&&r0.some(m=>m.reason==='none'));
 assert.ok(game.rounds.flat().some(m=>m.status==='pending-table'),'the real players get a table');
});
test('Borrar torneo: only a finished or canceled one; it leaves the index, Campeones and everyone\'s list',async()=>{
 const db=memoryDb({tournaments:{t1:{status:'done',players:{a:{name:'A'}}},t2:{status:'open'}},tournamentIndex:{t1:'done',t2:'open'},
  tournamentChampions:{t1:{name:'X'}},tournamentAccess:{t1:{b:{name:'B'}}},myTournaments:{a:{t1:true},b:{t1:true,t2:true}},tournamentEntries:{t1:{a:{status:'paid'}}}});
 const service=createTournamentService({db,mpToken:()=>'TEST',liveSecret:()=>'s',webhookUrl:'https://hook',fetchImpl:async()=>({ok:true,json:async()=>({})}),now:()=>1});
 await assert.rejects(service.remove('t2'));
 await service.remove('t1');
 const v=async p=>(await db.ref(p).get()).val();
 assert.equal(await v('tournaments/t1'),null);assert.equal(await v('tournamentIndex/t1'),null);assert.equal(await v('tournamentChampions/t1'),null);
 assert.equal(await v('myTournaments/a/t1'),null);assert.equal(await v('myTournaments/b/t1'),null);assert.equal(await v('myTournaments/b/t2'),true);
 assert.deepEqual(await v('tournamentEntries/t1/a'),{status:'paid'});
});

test('Avisale a: a player at the table tells the rival to come, once a minute, only in their own match',async()=>{
 const match={key:'r0m0',code:'ABC12',status:'ready',deadline:9000,a:{uid:'u1',name:'Ana'},b:{uid:'u2',name:'Bea'}};
 const db=memoryDb({tournaments:{t1:{name:'Copa',status:'playing',rounds:{0:{0:match,1:{key:'r0m1',code:'DEF34',status:'ready',a:{uid:'u3',name:'Cris'},b:{uid:'house_Pepe',name:'Bot Pepe'}}}}}}});
 let clock=1000;const pushed=[];
 const service=createTournamentService({db,mpToken:()=>'TEST',liveSecret:()=>'s',webhookUrl:'https://hook',push:async(uid,msg)=>{pushed.push([uid,msg]);return 1;},now:()=>clock});
 const result=await service.nudge({uid:'u1',name:'Ana'},{tid:'t1',code:'ABC12'});
 assert.deepEqual(result,{notified:true,rival:'Bea'});
 assert.equal(pushed[0][0],'u2');assert.equal(pushed[0][1].data.type,'tournament-turn');assert.match(pushed[0][1].body,/Ana te está esperando/);
 assert.deepEqual((await db.ref('tournamentNudges/u2/t1').get()).val(),{from:'u1',fromName:'Ana',code:'ABC12',tournament:'Copa',deadline:9000,at:1000});
 await assert.rejects(service.nudge({uid:'u1',name:'Ana'},{tid:'t1',code:'ABC12'}),/Ya le avisaste a Bea/);
 clock+=61000;await service.nudge({uid:'u1',name:'Ana'},{tid:'t1',code:'ABC12'});assert.equal(pushed.length,2);
 await assert.rejects(service.nudge({uid:'u3',name:'Cris'},{tid:'t1',code:'ABC12'}),/No tenés un partido/);
 await assert.rejects(service.nudge({uid:'u3',name:'Cris'},{tid:'t1',code:'DEF34'}),/bot/);
});

test('Open tournament: a win adds to the streak, a loss resets it, winsNeeded in a row is a champion (each result once)',()=>{
 const t={kind:'open',winsNeeded:3,name:'Diario'};
 const game=(w,l,at)=>({winner:w.uid,players:[w,l],at});
 const ana={uid:'a',name:'Ana'},bea={uid:'b',name:'Bea'},cris={uid:'c',name:'Cris'};
 assert.equal(core.applyOpenResult(t,'k1',game(ana,bea,1)),null);
 assert.equal(core.applyOpenResult(t,'k1',game(ana,bea,1)),null);assert.equal(t.streaks.a.wins,1);
 core.applyOpenResult(t,'k2',game(bea,ana,2));assert.equal(t.streaks.a.wins,0);assert.equal(t.streaks.b.wins,1);
 core.applyOpenResult(t,'k3',game(ana,cris,3));core.applyOpenResult(t,'k4',game(ana,bea,4));
 assert.deepEqual(core.applyOpenResult(t,'k5',game(ana,cris,5)),{uid:'a',name:'Ana'});
 assert.ok(t.champions.a);assert.equal(t.streaks.b.wins,0);
 // Nobody came: nothing changes. A champion beaten later keeps the cup.
 core.applyOpenResult(t,'k6',{winner:null,players:[cris],at:6});assert.equal(t.streaks.c.wins,0);
 core.applyOpenResult(t,'k7',game(bea,ana,7));assert.ok(t.champions.a);assert.equal(t.streaks.b.wins,1);
 const line=core.championLine({...t,closesAt:10});assert.equal(line.kind,'open');assert.deepEqual(line.champions,[{uid:'a',name:'Ana'}]);
});
test('Open and daily tournaments: what the administrator types, and the next day\'s copy',()=>{
 const start=Date.UTC(2027,0,5,0,0);
 const o=core.cleanTournament({kind:'open',name:'Abierto',targetPoints:20,startsAt:start,duration:60,winsNeeded:4,daily:true});
 assert.equal(o.kind,'open');assert.equal(o.closesAt,start+3600000);assert.equal(o.public,true);assert.equal(o.daily,true);
 assert.throws(()=>core.cleanTournament({kind:'open',name:'Abierto',targetPoints:20,startsAt:start,duration:7,winsNeeded:4}),/cuánto dura/);
 assert.throws(()=>core.cleanTournament({kind:'open',name:'Abierto',targetPoints:20,startsAt:start,duration:60,winsNeeded:1}),/victorias seguidas/);
 const next=core.nextEdition({...o,status:'playing',streaks:{a:{wins:2}}},start+2*86400000+5);
 assert.equal(next.startsAt,start+3*86400000);assert.equal(next.closesAt,start+3*86400000+3600000);assert.equal(next.streaks,undefined);
 const s=core.cleanTournament({name:'Copa',price:0,size:8,targetPoints:30,startsAt:start,daily:true,public:true});
 assert.equal(s.kind,'signup');assert.equal(s.daily,true);assert.equal(s.public,true);
});
test('Open tournament service: it opens and closes by the clock, counts the games, gives cups and makes tomorrow\'s',async()=>{
 let clock=Date.UTC(2027,0,5,0,0);
 const db=memoryDb({tournamentSection:{everyone:false},tournamentViewers:{a:{name:'Ana'}},profiles:{a:{name:'Ana'}},usernames:{bea:'b'}});
 const service=createTournamentService({db,mpToken:()=>'',liveSecret:()=>'',webhookUrl:'',now:()=>clock});
 const tid=await service.save({kind:'open',name:'Abierto',targetPoints:20,startsAt:clock+60000,duration:60,winsNeeded:2,daily:true});
 assert.equal(db.data.publicTournaments[tid],'open');
 await assert.rejects(service.startPayment({uid:'a',name:'Ana'},{tid}),/no tiene inscripción/);
 clock+=61000;await service.clock();
 assert.equal(db.data.tournaments[tid].status,'playing');assert.equal(db.data.publicTournaments[tid],'playing');
 const next=db.data.tournaments[tid].nextId;assert.ok(next);assert.equal(db.data.tournaments[next].startsAt,db.data.tournaments[tid].startsAt+86400000);
 assert.equal(db.data.publicTournaments[next],'open');
 await service.clock();assert.equal(Object.keys(db.data.tournaments).length,2);
 const ana={uid:'a',name:'Ana'},bea={uid:'b',name:'Bea'};
 db.data.tournamentResults={[tid]:{o1:{winner:'a',players:[ana,bea],at:clock},o2:{winner:'a',players:[ana,bea],at:clock+1}}};
 await service.step(tid);
 assert.ok(db.data.tournaments[tid].champions.a);assert.equal(db.data.cups.a[tid].name,'Abierto');
 clock+=3600000;await service.clock();
 assert.equal(db.data.tournaments[tid].status,'done');assert.deepEqual(db.data.tournamentChampions[tid].champions,[{uid:'a',name:'Ana'}]);
 // Who sees the section.
 assert.equal(await service.seesSection('a'),true);assert.equal(await service.seesSection('b'),false);
 await service.setViewer({username:'@Bea'},true);assert.equal(await service.seesSection('b'),true);
 await service.setSectionEveryone(true);assert.equal(await service.seesSection('zz'),true);
 // Stop repeating: no more copies after the next one.
 await service.setDaily(next,false);clock=db.data.tournaments[next].startsAt+1;await service.clock();
 assert.equal(db.data.tournaments[next].status,'playing');assert.equal(db.data.tournaments[next].nextId,undefined);
});
test('A public tournament with sign-up: everyone who sees the section can sign up, nobody else',async()=>{
 const clock=Date.UTC(2027,0,5);
 const db=memoryDb({tournamentViewers:{a:{name:'Ana'}}});
 const service=createTournamentService({db,mpToken:()=>'',liveSecret:()=>'',webhookUrl:'',now:()=>clock});
 const tid=await service.save({name:'Copa',price:0,size:8,targetPoints:30,startsAt:clock+86400000,public:true});
 assert.deepEqual(await service.startPayment({uid:'a',name:'Ana'},{tid}),{joined:true});
 await assert.rejects(service.startPayment({uid:'z',name:'Zoe'},{tid}),/No tenés acceso/);
});
