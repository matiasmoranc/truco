'use strict';
// Private tournaments in the database:
// - tournaments/{tid}: details, players who paid ({uid:{name}}), groups and/or rounds once it starts (see tournament-core.cjs).
//   Readable only by the people the administrator added (tournamentAccess/{tid}/{uid}).
// - myTournaments/{uid}/{tid}: true, so the game shows the Torneo button to those people only.
// - tournamentEntries/{tid}/{uid}: {name,status:'pending'|'paid'|'refunded',paymentId,...}; the person
//   reads their own, the administrator all. No phone is asked.
// - tournamentResults/{tid}/{key}: written by the table server when a match ends.
// The Torneos section (still hidden): tournamentSection/everyone (true: every player sees it) and
// tournamentViewers/{uid} (the people the administrator lets see it meanwhile). A public tournament
// (publicTournaments/{tid}: status) is seen by everyone who sees the section, with no list of people.
// Open tournaments (kind 'open', see tournament-core.cjs) have no sign-up: the table server lists their tables in
// tournamentTables/{tid}/{code} and reports each game; whoever wins winsNeeded in a row is a champion.
// cups/{uid}/{tid}: {name,at,kind} for every tournament the person won (Mis estadísticas counts them).
// A daily tournament makes the next day's copy once it begins (nextId).
// Payments go through Mercado Pago Checkout Pro: each person gets a payment of their own (external_reference
// tid:uid) and Mercado Pago tells mercadoPagoWebhook; the payment is read back from Mercado Pago before it counts.
const crypto=require('node:crypto');
const core=require('./tournament-core.cjs');
const flash=require('./flash-core.cjs');
const {LIVE_SERVER_URL}=require('./live-server.cjs');
const MP_API='https://api.mercadopago.com';
const SITE='https://trucouruguayo.uy/';

// A player tells the rival to come to their table at most once a minute (NUDGE_GAP_MS).
const NUDGE_GAP_MS=60000;
function createTournamentService({db,mpToken,liveSecret,webhookUrl,push=null,fetchImpl=(...args)=>fetch(...args),now=()=>Date.now()}){
 const val=async path=>(await db.ref(path).get()).val();
 // The cruces of an open tournament follow its seats: whoever signs up takes a free seat at random and the
 // cruces are made again, so everyone sees who they play while it fills up.
 async function syncDraw(tid){
  try{
   await db.ref('tournaments/'+tid).transaction(t=>{
    if(t===null)return null;
    if(t.status!=='open')return;
    const draw=core.drawNow(t);
    if(JSON.stringify(draw?.key||null)===JSON.stringify(t.draw?.key||null))return;
    if(draw)t.draw=draw;else delete t.draw;
    return t;
   });
  }catch(error){console.error('tournament draw',tid,error);}
 }
 async function mp(path,{method='GET',body,idempotency}={}){
  const token=mpToken();if(!token)throw new Error('Falta configurar Mercado Pago.');
  const res=await fetchImpl(MP_API+path,{method,headers:{authorization:'Bearer '+token,'content-type':'application/json',...(idempotency?{'x-idempotency-key':idempotency}:{})},body:body?JSON.stringify(body):undefined});
  const data=await res.json().catch(()=>({}));
  if(!res.ok)throw new Error('Mercado Pago respondió '+res.status+(data?.message?': '+data.message:''));
  return data;
 }

 // The Torneos section: everyone, or only the people the administrator added.
 async function seesSection(uid){
  const [everyone,viewer]=await Promise.all([val('tournamentSection/everyone'),val('tournamentViewers/'+uid)]);
  return everyone===true||!!viewer;
 }
 // The person signs up: free, at once; paid, through a Mercado Pago payment of their own.
 async function startPayment(user,{tid}){
  if(typeof tid!=='string'||!/^[A-Za-z0-9_-]{1,40}$/.test(tid))throw new Error('Torneo inválido.');
  const [access,t,entry]=await Promise.all([val('tournamentAccess/'+tid+'/'+user.uid),val('tournaments/'+tid),val('tournamentEntries/'+tid+'/'+user.uid)]);
  if(!t||!(access||t.public===true&&await seesSection(user.uid)))throw new Error('No tenés acceso a este torneo.');
  if(core.isOpen(t))throw new Error('Este torneo no tiene inscripción: entrá a una mesa cuando empiece.');
  if(flash.isFlash(t))return joinFlash(user,tid,t);
  if(t.byRound)return seat(user,tid,'accept');
  if(entry?.status==='paid')return {paid:true};
  if(t.status!=='open'||t.startsAt<=now())throw new Error('La inscripción ya cerró.');
  if(Object.keys(t.players||{}).length>=t.size)throw new Error('El torneo ya está completo.');
  // Free: signing up is enough, the entry counts like a paid one.
  if(!(t.price>0)){
   await db.ref().update({['tournamentEntries/'+tid+'/'+user.uid]:{name:user.name,status:'paid',free:true,paidAt:now()},['tournaments/'+tid+'/players/'+user.uid]:{name:user.name}});
   await syncDraw(tid);
   return {joined:true};
  }
  const back=SITE+'?torneo='+encodeURIComponent(tid);
  const preference=await mp('/checkout/preferences',{method:'POST',body:{
   items:[{id:tid,title:('Inscripción: '+t.name).slice(0,120),quantity:1,unit_price:t.price,currency_id:'UYU'}],
   external_reference:core.reference(tid,user.uid),notification_url:webhookUrl,
   back_urls:{success:back,pending:back,failure:back},auto_return:'approved',
   payment_methods:{installments:1},statement_descriptor:'TRUCO UY'}});
  await db.ref('tournamentEntries/'+tid+'/'+user.uid).update({name:user.name,status:entry?.status==='refunded'?'pending':entry?.status||'pending',preferenceId:preference.id||null,updatedAt:now()});
  return {url:preference.init_point};
 }

 // Mercado Pago's notice: the payment is read from Mercado Pago (never trusted from the notice).
 async function paymentNotice(paymentId){
  if(!/^\d{1,20}$/.test(String(paymentId||'')))return {ignored:true};
  const payment=await mp('/v1/payments/'+paymentId);
  const ref=core.parseReference(payment.external_reference);if(!ref)return {ignored:true};
  const t=await val('tournaments/'+ref.tid);if(!t)return {ignored:true};
  await db.ref('tournamentPayments/'+paymentId).set({tid:ref.tid,uid:ref.uid,status:payment.status||null,amount:Number(payment.transaction_amount)||0,currency:payment.currency_id||null,at:now()});
  const entryRef=db.ref('tournamentEntries/'+ref.tid+'/'+ref.uid),entry=await entryRef.get().then(s=>s.val());
  if(core.paymentCounts(payment,t.price)){
   if(entry?.status==='paid'&&entry.paymentId===String(paymentId))return {paid:true};
   const name=entry?.name||(await val('profiles/'+ref.uid+'/name'))||'Jugador';
   await entryRef.update({name,status:'paid',paymentId:String(paymentId),amount:Number(payment.transaction_amount),paidAt:now()});
   // A paid seat after the start (or over the limit) is still recorded: the administrator refunds it.
   if(t.status==='open'){await db.ref('tournaments/'+ref.tid+'/players/'+ref.uid).update({name});await syncDraw(ref.tid);}
   return {paid:true};
  }
  if(['refunded','charged_back','cancelled'].includes(payment.status)&&entry?.paymentId===String(paymentId)){
   await entryRef.update({status:'refunded',refundedAt:now()});
   if(t.status==='open'){await db.ref('tournaments/'+ref.tid+'/players/'+ref.uid).remove();await syncDraw(ref.tid);}
  }
  return {status:payment.status};
 }

 // Eliminación por rondas: hold a seat while the person decides, accept it, or give it back.
 async function seat(user,tid,step){
  if(typeof tid!=='string'||!/^[A-Za-z0-9_-]{1,40}$/.test(tid))throw new Error('Torneo inválido.');
  const [access,t]=await Promise.all([val('tournamentAccess/'+tid+'/'+user.uid),val('tournaments/'+tid)]);
  if(!t||!(access||t.public===true&&await seesSection(user.uid)))throw new Error('No tenés acceso a este torneo.');
  const who={uid:user.uid,name:user.name||'Jugador'};let result=null,failure=null;
  // One transaction over the tournament: two people never get the last seat, nor one after it started.
  await db.ref('tournaments/'+tid).transaction(x=>{
   if(x===null)return null;
   result=null;failure=null;
   try{
    if(step==='refuse'){result={left:true};return core.refuseSeat(x,who.uid)?x:undefined;}
    result=step==='accept'?core.acceptSeat(x,who,now()):core.holdSeat(x,who,now());return x;
   }catch(error){failure=error;}
  });
  if(failure)throw failure;
  if(!result)throw new Error('No pudimos completar la inscripción. Probá de nuevo.');
  if(result.joined)await db.ref('tournamentEntries/'+tid+'/'+who.uid).set({name:who.name,status:'paid',free:true,paidAt:now()});
  return {...result,now:now()};
 }

 // Leaving a free tournament before it starts frees the seat.
 async function leave(user,tid){
  if(typeof tid!=='string'||!/^[A-Za-z0-9_-]{1,40}$/.test(tid))throw new Error('Torneo inválido.');
  const t=await val('tournaments/'+tid);
  if(!t||t.price>0)throw new Error('Solo podés salir de un torneo gratis.');
  if(t.status!=='open')throw new Error('El torneo ya empezó.');
  if(flash.isFlash(t)){await db.ref().update({['tournamentEntries/'+tid+'/'+user.uid]:null,['tournaments/'+tid+'/players/'+user.uid]:null});return {left:true};}
  await db.ref().update({['tournamentEntries/'+tid+'/'+user.uid]:null,['tournaments/'+tid+'/players/'+user.uid]:null});
  await syncDraw(tid);
  return {left:true};
 }

 // A player at the table tells the rival to come: tournamentNudges/{rival}/{tid} (the game shows it) and a
 // notification on the rival's phone. Only for a match ready to be played, by one of its two players.
 async function nudge(user,{tid,code}){
  if(typeof tid!=='string'||!/^[A-Za-z0-9_-]{1,40}$/.test(tid)||typeof code!=='string'||!/^[A-Za-z0-9]{1,12}$/.test(code))throw new Error('Partido inválido.');
  const t=await val('tournaments/'+tid);
  if(t?.status!=='playing')throw new Error('El torneo no se está jugando.');
  const m=core.allMatches(t).find(x=>x?.code===code&&x.status==='ready'&&[x.a?.uid,x.b?.uid].includes(user.uid));
  if(!m)throw new Error('No tenés un partido esperando en esa mesa.');
  const rival=m.a.uid===user.uid?m.b:m.a;
  if(!rival?.uid||core.isBot(rival))throw new Error('Tu rival es un bot: entra solo.');
  const path='tournamentNudges/'+rival.uid+'/'+tid,last=await val(path);
  if(last?.code===code&&last.from===user.uid&&now()-last.at<NUDGE_GAP_MS)throw new Error('Ya le avisaste a '+rival.name+'. Podés volver a avisarle en un minuto.');
  const name=String(user.name||'Tu rival').slice(0,40),title=String(t.name||'el torneo').slice(0,60);
  await db.ref(path).set({from:user.uid,fromName:name,code,tournament:title,deadline:Number(m.deadline)||null,at:now()});
  const sent=push?await push(rival.uid,{title:'¡Te toca jugar!',body:name+' te está esperando en la mesa de '+title+'.',data:{type:'tournament-turn',tid}}).catch(()=>0):0;
  return {notified:sent>0,rival:rival.name};
 }

 async function refund(tid,uid){
  const entry=await val('tournamentEntries/'+tid+'/'+uid);
  if(entry?.status!=='paid')throw new Error('Esa persona no tiene un pago aprobado.');
  if(entry.paymentId)await mp('/v1/payments/'+entry.paymentId+'/refunds',{method:'POST',body:{},idempotency:'refund-'+entry.paymentId});
  await db.ref('tournamentEntries/'+tid+'/'+uid).update({status:'refunded',refundedAt:now()});
  const t=await val('tournaments/'+tid);if(t?.status==='open'){await db.ref('tournaments/'+tid+'/players/'+uid).remove();await syncDraw(tid);}
 }

 // Opens the tables the bracket asks for; a code already in use gets a new one next time.
 async function openTables(tid,t,matches){
  const called=[];
  const one=async m=>{
   const found=core.findMatch(t,m.key);if(!found)return;
   const path='tournaments/'+tid+'/'+found.path;
   try{
    const res=await fetchImpl(LIVE_SERVER_URL+'/internal/tables/'+m.code+'/tournament',{method:'POST',headers:{'content-type':'application/json','x-internal-secret':liveSecret()},
     body:JSON.stringify({tid,key:m.key,name:t.name,players:[m.a,m.b],targetPoints:t.targetPoints,deadline:m.deadline})});
    if(res.ok){await db.ref(path).update({status:'ready',openedAt:now()});if(t.byRound)called.push(tellRound(tid,t,m));return;}
    const body=await res.json().catch(()=>({}));
    if(body.code==='code-taken'){const fresh=core.newCode();await db.ref(path).update({code:fresh,deadline:now()+core.sitMs(t)});}
    else console.error('tournament table',tid,m.key,res.status,body.error);
   }catch(error){console.error('tournament table',tid,m.key,error);}
  };
  // A few at a time: a round of 32 matches opens at once for everyone.
  for(let i=0;i<matches.length;i+=8)await Promise.all(matches.slice(i,i+8).map(one));
  await Promise.all(called);
 }
 // By rounds: both players hear that their round is on.
 async function tellRound(tid,t,m){
  if(!push)return;
  const rounds=core.asList(t.rounds),r=Number(/^r(\d+)m/.exec(m.key)?.[1]),left=rounds.length-r;
  const name={1:'la final',2:'la semifinal',3:'4tos',4:'8vos',5:'16avos',6:'32avos'}[left]||'tu partido';
  await Promise.all([[m.a,m.b],[m.b,m.a]].filter(([p])=>p?.uid&&!core.isBot(p)).map(([p,rival])=>push(p.uid,{title:'¡Ya podés jugar '+name+'!',body:'Contra '+(rival?.name||'tu rival')+' en '+String(t.name||'el torneo').slice(0,60)+'. Tenés '+Math.round(core.sitMs(t)/60000)+' minutos para sentarte.',data:{type:'tournament-turn',tid}}).catch(()=>0)));
 }

 // An open tournament: every game not counted yet, in the order they ended. New champions get their cup.
 async function stepOpen(tid){
  const results=(await val('tournamentResults/'+tid))||{};
  const order=Object.entries(results).sort((a,b)=>(Number(a[1]?.at)||0)-(Number(b[1]?.at)||0));
  let crowned=[],name='';
  const outcome=await db.ref('tournaments/'+tid).transaction(t=>{
   if(t===null)return null;
   if(!core.isOpen(t)||t.status==='canceled')return;
   crowned=[];name=t.name||'Torneo';
   for(const [key,result] of order){const c=core.applyOpenResult(t,key,result,now());if(c)crowned.push(c);}
   return t;
  });
  if(!outcome.committed)return;
  for(const c of crowned)if(!core.isBot(c))await db.ref('cups/'+c.uid+'/'+tid).set({name,at:now(),kind:'open'});
 }
 // Applies the results and opens what comes next. Safe to run again at any time.
 async function step(tid){
  const kind=await val('tournaments/'+tid+'/kind');
  if(kind==='flash')return stepFlash(tid);
  if(kind==='open')return stepOpen(tid);
  const results=(await val('tournamentResults/'+tid))||{};
  let toOpen=[],after=null;
  // The Admin SDK runs a transaction first with no data (null) before it has the stored value: null must be
  // given back as is so it runs again with the real one; returning nothing would cancel it.
  const outcome=await db.ref('tournaments/'+tid).transaction(t=>{
   if(t===null)return null;
   if(t.status!=='playing')return;
   toOpen=core.advance(t,results,now());after=t;return t;
  });
  if(!outcome.committed||!after)return;
  if(after.status==='done'){await setStatus(tid,'done');await db.ref('tournamentChampions/'+tid).set(core.championLine(after));
   if(after.champion?.uid&&!core.isBot(after.champion))await db.ref('cups/'+after.champion.uid+'/'+tid).set({name:after.name||'Torneo',at:now(),kind:'signup'});}
  if(toOpen.length)await openTables(tid,after,toOpen);
 }

 // Draws the bracket with the people who paid. Fewer than 2: the tournament is canceled (refunds by hand).
 async function start(tid){
  const t=await val('tournaments/'+tid);if(t?.status!=='open')return;
  const entries=(await val('tournamentEntries/'+tid))||{};
  const players=Object.entries(entries).filter(([,e])=>e?.status==='paid').map(([uid,e])=>({uid,name:e.name||'Jugador'})).slice(0,t.size);
  const outcome=await db.ref('tournaments/'+tid).transaction(current=>{
   if(current===null)return null;
   if(current.status!=='open')return;
   // By rounds: whoever accepted their seat plays (the tournament itself knows; a seat only held does not count),
   // drawn now among them, so a cupo not full only gives byes in the first round.
   if(current.byRound){
    const {draw:_,...rest}=current,inside=Object.entries(current.players||{}).filter(([,p])=>p&&!p.hold);
    if(inside.length<2)return {...rest,status:'canceled',canceledAt:now(),cancelReason:'Menos de 2 inscriptos.'};
    return {...rest,players:Object.fromEntries(inside),status:'playing',startedAt:now(),rounds:core.buildRounds(inside.map(([uid,p])=>({uid,name:p.name||'Jugador'})))};
   }
   if(players.length<2)return {...current,status:'canceled',canceledAt:now(),cancelReason:'Menos de 2 inscriptos.'};
   // The cruces everyone saw while it filled up are the ones played: each player keeps their seat, empty seats
   // are byes (knockout) or out (groups).
   const {draw,...rest}=current,seated={...rest,players:{}};
   for(const p of players){const seat=current.players?.[p.uid]?.seat;seated.players[p.uid]={name:p.name,...(Number.isInteger(seat)?{seat}:{})};}
   core.assignSeats(seated);
   const played=core.seatDraw(seated,{start:true});
   if(current.format==='groups')return {...rest,players:seated.players,status:'playing',phase:'groups',startedAt:now(),groups:played.groups};
   return {...rest,players:seated.players,status:'playing',startedAt:now(),rounds:played.rounds};
  });
  const status=outcome.committed?outcome.snapshot.val()?.status:null;
  if(status)await setStatus(tid,status);
  if(status==='playing')await step(tid);
 }

 // Every minute: starts what is due and retries tables that could not be opened.
 async function clock(){
  const all=(await val('tournamentIndex'))||{};
  // Finished tournaments missing from the Campeones list (finished before it existed) are added once.
  const done=Object.entries(all).filter(([,status])=>status==='done').map(([tid])=>tid);
  if(done.length){const listed=(await db.ref('tournamentChampions').get()).val()||{};
   for(const tid of done)if(!listed[tid]){const t=await val('tournaments/'+tid);if(t?.status==='done')await db.ref('tournamentChampions/'+tid).set(core.championLine(t));}}
  for(const [tid,status] of Object.entries(all)){
   try{
    const kind=await val('tournaments/'+tid+'/kind');
    if(kind==='flash'){await clockFlash(tid,status);continue;}
    if(kind==='open')await clockOpen(tid,status);
    else if(status==='open'){const startsAt=await val('tournaments/'+tid+'/startsAt');if(Number(startsAt)<=now())await start(tid);else{await freeHolds(tid);await syncDraw(tid);}}
    else if(status==='playing')await step(tid);
    await nextDay(tid);
   }catch(error){console.error('tournament clock',tid,error);}
  }
 }
 // Seats held by someone who left without answering.
 async function freeHolds(tid){
  const players=(await val('tournaments/'+tid+'/players'))||{};
  if(!Object.values(players).some(p=>p?.hold&&p.hold<=now()))return;
  await db.ref('tournaments/'+tid).transaction(t=>{if(t===null)return null;if(t.status!=='open'||!core.dropHolds(t,now()))return;return t;});
 }
 // An open tournament: it begins at its hour and ends at closesAt (games still being played there count).
 async function clockOpen(tid,status){
  const t=await val('tournaments/'+tid);if(!t)return;
  if(status==='open'&&Number(t.startsAt)<=now()){await db.ref('tournaments/'+tid).update({status:'playing',startedAt:now()});await setStatus(tid,'playing');return;}
  if(status==='playing'){
   await stepOpen(tid);
   if(Number(t.closesAt)<=now()){
    const after=await val('tournaments/'+tid);
    await db.ref('tournaments/'+tid).update({status:'done',finishedAt:Number(t.closesAt)});await setStatus(tid,'done');
    await db.ref('tournamentChampions/'+tid).set(core.championLine({...after,status:'done'}));
   }
  }else if(status==='done'&&Number(t.closesAt)>now()-2*3600000)await stepOpen(tid);
 }
 // A daily tournament that already began (or was canceled, or ended) makes tomorrow's, once.
 async function nextDay(tid){
  if(await val('tournaments/'+tid+'/daily')!==true)return;
  const t=await val('tournaments/'+tid);
  if(!t?.daily||t.nextId||t.status==='open')return;
  const next='t'+now().toString(36)+crypto.randomBytes(3).toString('hex');
  const claim=await db.ref('tournaments/'+tid+'/nextId').transaction(current=>current?undefined:next);
  if(!claim.committed)return;
  const edition={...core.nextEdition(t,now()),status:'open',createdAt:now(),previousId:tid};
  const patch={['tournaments/'+next]:edition,['tournamentIndex/'+next]:'open'};
  if(edition.public)patch['publicTournaments/'+next]='open';
  else{const access=(await val('tournamentAccess/'+tid))||{};for(const [uid,a] of Object.entries(access)){patch['tournamentAccess/'+next+'/'+uid]=a;patch['myTournaments/'+uid+'/'+next]=true;}}
  await db.ref().update(patch);
 }

// ---- Torneo relámpago (flash-core.cjs) ----
 // Signing up before the start: free, at once. Only the people the administrator added see it.
 async function joinFlash(user,tid,t){
  if(t.status!=='open'||Number(t.startsAt)<=now())throw new Error('La inscripción ya cerró.');
  const name=String(user.name||'Jugador').slice(0,40);
  await db.ref().update({['tournamentEntries/'+tid+'/'+user.uid]:{name,status:'paid',free:true,paidAt:now()},['tournaments/'+tid+'/players/'+user.uid]:{name,at:now()}});
  return {joined:true};
 }
 // «Jugar»: paired with another player who is looking, or left waiting. A pair gets its table at once.
 async function seekFlash(user,tid){
  if(typeof tid!=='string'||!/^[A-Za-z0-9_-]{1,40}$/.test(tid))throw new Error('Torneo inválido.');
  let outcome=null,failure=null;
  const name=String(user.name||'Jugador').slice(0,40);
  const done=await db.ref('tournaments/'+tid).transaction(t=>{
   if(t===null)return null;
   outcome=null;failure=null;
   try{outcome=flash.seek(t,{uid:user.uid,name},now());}catch(error){failure=error;return;}
   return t;
  });
  if(failure)throw failure;
  if(!done.committed||!outcome)throw new Error('No se pudo buscar partida. Probá de nuevo.');
  if(outcome.paired)await openFlashTable(tid,outcome.paired);
  return outcome.paired?{paired:true}:{waiting:true};
 }
 // Stops looking for a game.
 async function stopSeeking(user,tid){
  if(typeof tid!=='string'||!/^[A-Za-z0-9_-]{1,40}$/.test(tid))throw new Error('Torneo inválido.');
  await db.ref('tournaments/'+tid+'/queue/'+user.uid).remove();
  return {ok:true};
 }
 // Opens the table of a pair (a new code if one is taken). If it cannot, both are free to look again.
 async function openFlashTable(tid,{key,a,b}){
  const t=await val('tournaments/'+tid);
  for(let attempt=0;attempt<4;attempt++){
   const code=core.newCode();
   try{
    const res=await fetchImpl(LIVE_SERVER_URL+'/internal/tables/'+code+'/tournament',{method:'POST',headers:{'content-type':'application/json','x-internal-secret':liveSecret()},
     body:JSON.stringify({tid,key,name:t?.name||'Torneo',players:[a,b],targetPoints:t?.targetPoints||10,deadline:now()+flash.SIT_MS})});
    if(res.ok){await db.ref('tournaments/'+tid).transaction(x=>{if(x===null)return null;flash.tableOpened(x,key,code,now());return x;});return code;}
    const body=await res.json().catch(()=>({}));
    if(body.code!=='code-taken'){console.error('flash table',tid,key,res.status,body.error);break;}
   }catch(error){console.error('flash table',tid,key,error);break;}
  }
  await db.ref('tournaments/'+tid).transaction(x=>{if(x===null)return null;flash.tableOpened(x,key,null,now());return x;});
  return null;
 }
 // Counts the finished games and frees their players; ends the tournament when it is time.
 async function stepFlash(tid){
  const results=(await val('tournamentResults/'+tid))||{};
  const order=Object.entries(results).filter(([key])=>flash.KEY.test(key)).sort((a,b)=>(Number(a[1]?.at)||0)-(Number(b[1]?.at)||0));
  let changed=null;
  const outcome=await db.ref('tournaments/'+tid).transaction(t=>{
   if(t===null)return null;
   if(!flash.isFlash(t)||t.status==='canceled'||t.status==='done')return;
   changed=null;
   for(const [key,result] of order)flash.applyFlashResult(t,key,result,now());
   flash.freePlayers(t);
   changed=flash.tick(t,now());
   return t;
  });
  if(outcome.committed&&changed)await afterFlashTick(tid,changed,outcome.snapshot.val());
 }
 async function afterFlashTick(tid,status,t){
  await setStatus(tid,status);
  if(status==='done'&&t?.champion?.uid&&!core.isBot(t.champion))await db.ref('cups/'+t.champion.uid+'/'+tid).set({name:t.name||'Torneo',at:now(),kind:'flash'});
 }
 // Every minute: start, close and end at their hour; results the trigger may have missed.
 async function clockFlash(tid,status){
  if(status==='done'||status==='canceled')return;
  await stepFlash(tid);
 }

 // ---- Administrator ----
 async function list(){
  const index=(await val('tournamentIndex'))||{};
  const out=[];
  for(const tid of Object.keys(index)){
   const [t,access,entries]=await Promise.all([val('tournaments/'+tid),val('tournamentAccess/'+tid),val('tournamentEntries/'+tid)]);
   if(t)out.push({id:tid,...t,access:access||{},entries:entries||{}});
  }
  return out.sort((a,b)=>(b.startsAt||0)-(a.startsAt||0));
 }
 // Who sees the Torneos section in the game.
 async function section(){
  const [everyone,viewers]=await Promise.all([val('tournamentSection/everyone'),val('tournamentViewers')]);
  return {everyone:everyone===true,viewers:viewers||{}};
 }
 async function setSectionEveryone(on){await db.ref('tournamentSection/everyone').set(on===true);}
 async function setViewer({username,uid:given},add){
  let uid=given;
  if(!uid){const key=String(username||'').trim().replace(/^@/,'').toLowerCase().replaceAll('.','%2E');if(!key)throw new Error('Escribí el nombre de usuario.');uid=await val('usernames/'+key);}
  if(typeof uid!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(uid))throw new Error('No encontré ese usuario.');
  if(!add){await db.ref('tournamentViewers/'+uid).remove();return;}
  const name=(await val('profiles/'+uid+'/name'))||String(username||'Jugador');
  await db.ref('tournamentViewers/'+uid).set({name,addedAt:now()});
 }
 // Turns the daily repeat of a tournament on or off (off: no more copies after this one).
 // The «Bases» can be corrected at any moment, also with the tournament already being played.
 async function setRules(tid,input){
  const t=await val('tournaments/'+tid);if(!t)throw new Error('Ese torneo no existe.');
  const {rules,showRules}=core.cleanRules(input);
  await db.ref('tournaments/'+tid).update(flash.isFlash(t)?{rules}:{rules,showRules});
 }
 async function setDaily(tid,on){
  const t=await val('tournaments/'+tid);if(!t)throw new Error('Ese torneo no existe.');
  await db.ref('tournaments/'+tid+'/daily').set(on===true);
 }
 async function save(input){
  const clean=input.kind==='flash'?flash.cleanFlash(input):core.cleanTournament(input);
  if(input.id){
   const tid=String(input.id);if(!/^[A-Za-z0-9_-]{1,40}$/.test(tid))throw new Error('Torneo inválido.');
   const t=await val('tournaments/'+tid);if(!t)throw new Error('Ese torneo no existe.');
   // A canceled tournament that never started can be opened again (with a new day and hour).
   const reopen=t.status==='canceled'&&!t.rounds&&!t.groups;
   if(t.status!=='open'&&!reopen)throw new Error('Solo se puede editar antes de que empiece.');
   if((reopen||clean.startsAt!==t.startsAt)&&clean.startsAt<=now())throw new Error('Elegí un día y una hora que todavía no pasaron.');
   if((t.kind||'signup')!==clean.kind)throw new Error('No se puede cambiar el tipo de un torneo ya creado.');
   if(reopen){await db.ref().update({['tournaments/'+tid+'/status']:'open',['tournaments/'+tid+'/canceledAt']:null,['tournaments/'+tid+'/cancelReason']:null,['tournamentIndex/'+tid]:'open'});}
   await db.ref('tournaments/'+tid).update(clean);
   await db.ref('publicTournaments/'+tid).set(clean.public?'open':null);
   if(clean.kind==='signup')await syncDraw(tid);return tid;
  }
  if(clean.startsAt<=now())throw new Error('Elegí un día y una hora que todavía no pasaron.');
  const tid='t'+now().toString(36)+crypto.randomBytes(3).toString('hex');
  await db.ref().update({['tournaments/'+tid]:{...clean,status:'open',createdAt:now()},['tournamentIndex/'+tid]:'open',...(clean.public?{['publicTournaments/'+tid]:'open'}:{})});
  return tid;
 }
 async function setAccess(tid,{username,uid:given},add){
  if(!(await val('tournaments/'+tid)))throw new Error('Ese torneo no existe.');
  let uid=given;
  if(!uid){const key=String(username||'').trim().toLowerCase().replaceAll('.','%2E');if(!key)throw new Error('Escribí el nombre de usuario.');uid=await val('usernames/'+key);}
  if(typeof uid!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(uid))throw new Error('No encontré ese usuario.');
  if(!add){await db.ref().update({['tournamentAccess/'+tid+'/'+uid]:null,['myTournaments/'+uid+'/'+tid]:null});return;}
  const name=(await val('profiles/'+uid+'/name'))||String(username||'Jugador');
  await db.ref().update({['tournamentAccess/'+tid+'/'+uid]:{name,addedAt:now()},['myTournaments/'+uid+'/'+tid]:true});
 }
 async function markPaid(tid,uid,paid){
  const t=await val('tournaments/'+tid);if(!t)throw new Error('Ese torneo no existe.');
  const entry=await val('tournamentEntries/'+tid+'/'+uid);
  const name=entry?.name||(await val('profiles/'+uid+'/name'))||'Jugador';
  await db.ref('tournamentEntries/'+tid+'/'+uid).update({name,status:paid?'paid':'pending',manual:true,updatedAt:now()});
  if(t.status==='open'){await (paid?db.ref('tournaments/'+tid+'/players/'+uid).update({name,hold:null}):db.ref('tournaments/'+tid+'/players/'+uid).remove());await syncDraw(tid);}
 }
 // Bots fill free seats: they count as signed up (they never pay) and play like any entrant.
 async function addBots(tid,count){
  const t=await val('tournaments/'+tid);if(!t)throw new Error('Ese torneo no existe.');
  if(t.status!=='open')throw new Error('Solo se pueden sumar bots antes de que empiece.');
  const entries=(await val('tournamentEntries/'+tid))||{};
  const taken=Object.values(entries).filter(e=>e?.status==='paid').length,free=t.size-(t.byRound?Math.max(taken,Object.keys(t.players||{}).length):taken);
  const n=Math.min(Number(count)||0,free);if(n<1)throw new Error(free<1?'El torneo ya está completo.':'Elegí cuántos bots sumar.');
  const used=new Set(Object.values(entries).map(e=>e?.name)),names=core.BOT_NAMES.filter(name=>!used.has(name)).slice(0,n);
  const update={};
  for(const name of names){const uid=core.botUid(name);update['tournamentEntries/'+tid+'/'+uid]={name,status:'paid',bot:true,paidAt:now()};update['tournaments/'+tid+'/players/'+uid]={name};}
  await db.ref().update(update);
  await syncDraw(tid);
  return names.length;
 }
 async function removeBot(tid,uid){
  if(!core.isBot({uid}))throw new Error('Ese jugador no es un bot.');
  const t=await val('tournaments/'+tid);if(t?.status!=='open')throw new Error('Solo se pueden quitar bots antes de que empiece.');
  await db.ref().update({['tournamentEntries/'+tid+'/'+uid]:null,['tournaments/'+tid+'/players/'+uid]:null});
  await syncDraw(tid);
 }
 async function setStatus(tid,status){
  await db.ref('tournamentIndex/'+tid).set(status);
  if(await val('tournaments/'+tid+'/public'))await db.ref('publicTournaments/'+tid).set(status);
 }
 async function cancel(tid){
  const t=await val('tournaments/'+tid);if(!t)throw new Error('Ese torneo no existe.');
  if(['done','canceled'].includes(t.status))return;
  await db.ref().update({['tournaments/'+tid+'/status']:'canceled',['tournaments/'+tid+'/canceledAt']:now(),['tournamentIndex/'+tid]:'canceled',...(t.public?{['publicTournaments/'+tid]:'canceled'}:{})});
 }
 // Deletes a finished or canceled tournament for good: it leaves the admin list, the Campeones tab and the
 // Torneo button of everyone who had it. Its entries (payments) are kept, as a record.
 async function remove(tid){
  const t=await val('tournaments/'+tid);
  if(t&&!['done','canceled'].includes(t.status))throw new Error('Solo se puede borrar un torneo terminado o cancelado.');
  const access=(await val('tournamentAccess/'+tid))||{},uids=new Set([...Object.keys(access),...Object.keys(t?.players||{})]);
  const patch={['tournaments/'+tid]:null,['tournamentIndex/'+tid]:null,['tournamentChampions/'+tid]:null,['tournamentAccess/'+tid]:null,['tournamentResults/'+tid]:null,['publicTournaments/'+tid]:null,['tournamentTables/'+tid]:null};
  for(const uid of uids)if(/^[A-Za-z0-9_-]{1,128}$/.test(uid))patch['myTournaments/'+uid+'/'+tid]=null;
  await db.ref().update(patch);
 }
 async function startNow(tid){
  const t=await val('tournaments/'+tid);if(t?.status!=='open')throw new Error('El torneo no está abierto.');
  if(flash.isFlash(t)){const length=Number(t.closesAt)-Number(t.startsAt);await db.ref('tournaments/'+tid).update({status:'playing',startedAt:now(),startsAt:now(),closesAt:now()+length});await setStatus(tid,'playing');return;}
  if(core.isOpen(t)){await db.ref('tournaments/'+tid).update({status:'playing',startedAt:now(),startsAt:Math.min(Number(t.startsAt),now()),closesAt:now()+Number(t.duration)*60000});await setStatus(tid,'playing');return;}
  // Starting by hand never cancels: with fewer than 2 paid it just says so and the tournament stays open.
  const entries=(await val('tournamentEntries/'+tid))||{};
  if(Object.values(entries).filter(e=>e?.status==='paid').length<2)throw new Error('Todavía no se puede empezar: hacen falta al menos 2 inscriptos que hayan pagado. El torneo sigue abierto.');
  await start(tid);
  const after=await val('tournaments/'+tid+'/status');
  if(after==='open')throw new Error('No se pudo iniciar el torneo. Probá de nuevo.');
  if(after==='canceled')throw new Error('Se canceló: hacen falta al menos 2 inscriptos que hayan pagado.');
 }
 // The administrator decides a match (a dispute, a table that failed): winner uid, or null for nobody.
 async function decide(tid,key,winner){
  if(!core.MATCH_KEY.test(String(key||'')))throw new Error('Partida inválida.');
  await db.ref('tournamentResults/'+tid+'/'+key).set({winner:winner||null,reason:'admin',at:now()});
  await step(tid);
 }

 return {seat,seekFlash,stopSeeking,stepFlash,section,setSectionEveryone,setViewer,setDaily,setRules,seesSection,stepOpen,nextDay,nudge,addBots,removeBot,startPayment,leave,paymentNotice,refund,step,start,clock,list,save,setAccess,markPaid,setStatus,cancel,remove,startNow,decide};
}

module.exports={createTournamentService};
