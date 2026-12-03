'use strict';
// Private tournaments in the database:
// - tournaments/{tid}: details, players who paid ({uid:{name}}), groups and/or rounds once it starts (see tournament-core.cjs).
//   Readable only by the people the administrator added (tournamentAccess/{tid}/{uid}).
// - myTournaments/{uid}/{tid}: true, so the game shows the Torneo button to those people only.
// - tournamentEntries/{tid}/{uid}: {name,status:'pending'|'paid'|'refunded',paymentId,...}; the person
//   reads their own, the administrator all. No phone is asked.
// - tournamentResults/{tid}/{key}: written by the table server when a match ends.
// Payments go through Mercado Pago Checkout Pro: each person gets a payment of their own (external_reference
// tid:uid) and Mercado Pago tells mercadoPagoWebhook; the payment is read back from Mercado Pago before it counts.
const crypto=require('node:crypto');
const core=require('./tournament-core.cjs');
const {LIVE_SERVER_URL}=require('./live-server.cjs');
const MP_API='https://api.mercadopago.com';
const SITE='https://trucouruguayo.uy/';

function createTournamentService({db,mpToken,liveSecret,webhookUrl,fetchImpl=(...args)=>fetch(...args),now=()=>Date.now()}){
 const val=async path=>(await db.ref(path).get()).val();
 // The cruces of an open tournament follow its seats: drawn when the last seat is taken, gone when one is freed.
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

 // The person signs up: free, at once; paid, through a Mercado Pago payment of their own.
 async function startPayment(user,{tid}){
  if(typeof tid!=='string'||!/^[A-Za-z0-9_-]{1,40}$/.test(tid))throw new Error('Torneo inválido.');
  const [access,t,entry]=await Promise.all([val('tournamentAccess/'+tid+'/'+user.uid),val('tournaments/'+tid),val('tournamentEntries/'+tid+'/'+user.uid)]);
  if(!access||!t)throw new Error('No tenés acceso a este torneo.');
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
   if(t.status==='open'){await db.ref('tournaments/'+ref.tid+'/players/'+ref.uid).set({name});await syncDraw(ref.tid);}
   return {paid:true};
  }
  if(['refunded','charged_back','cancelled'].includes(payment.status)&&entry?.paymentId===String(paymentId)){
   await entryRef.update({status:'refunded',refundedAt:now()});
   if(t.status==='open'){await db.ref('tournaments/'+ref.tid+'/players/'+ref.uid).remove();await syncDraw(ref.tid);}
  }
  return {status:payment.status};
 }

 // Leaving a free tournament before it starts frees the seat.
 async function leave(user,tid){
  if(typeof tid!=='string'||!/^[A-Za-z0-9_-]{1,40}$/.test(tid))throw new Error('Torneo inválido.');
  const t=await val('tournaments/'+tid);
  if(!t||t.price>0)throw new Error('Solo podés salir de un torneo gratis.');
  if(t.status!=='open')throw new Error('El torneo ya empezó.');
  await db.ref().update({['tournamentEntries/'+tid+'/'+user.uid]:null,['tournaments/'+tid+'/players/'+user.uid]:null});
  await syncDraw(tid);
  return {left:true};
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
  for(const m of matches){
   const found=core.findMatch(t,m.key);if(!found)continue;
   const path='tournaments/'+tid+'/'+found.path;
   try{
    const res=await fetchImpl(LIVE_SERVER_URL+'/internal/tables/'+m.code+'/tournament',{method:'POST',headers:{'content-type':'application/json','x-internal-secret':liveSecret()},
     body:JSON.stringify({tid,key:m.key,name:t.name,players:[m.a,m.b],targetPoints:t.targetPoints,deadline:m.deadline})});
    if(res.ok){await db.ref(path).update({status:'ready',openedAt:now()});continue;}
    const body=await res.json().catch(()=>({}));
    if(body.code==='code-taken'){const fresh=core.newCode();await db.ref(path).update({code:fresh,deadline:now()+core.NO_SHOW_MS});}
    else console.error('tournament table',tid,m.key,res.status,body.error);
   }catch(error){console.error('tournament table',tid,m.key,error);}
  }
 }

 // Applies the results and opens what comes next. Safe to run again at any time.
 async function step(tid){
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
  if(after.status==='done'){await setStatus(tid,'done');await db.ref('tournamentChampions/'+tid).set(core.championLine(after));}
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
   if(players.length<2)return {...current,status:'canceled',canceledAt:now(),cancelReason:'Menos de 2 inscriptos.'};
   // The cruces everyone already saw (drawn when it filled up) are the ones played.
   const {draw,...rest}=current,same=draw?.key===core.drawKey(current,players.map(p=>p.uid));
   if(current.format==='groups')return {...rest,status:'playing',phase:'groups',startedAt:now(),groups:same&&draw.groups?draw.groups:core.buildGroups(players,current.groupSize||4)};
   return {...rest,status:'playing',startedAt:now(),rounds:same&&draw.rounds?draw.rounds:core.buildRounds(players)};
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
    if(status==='open'){const startsAt=await val('tournaments/'+tid+'/startsAt');if(Number(startsAt)<=now())await start(tid);else await syncDraw(tid);}
    else if(status==='playing')await step(tid);
   }catch(error){console.error('tournament clock',tid,error);}
  }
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
 async function save(input){
  const clean=core.cleanTournament(input);
  if(input.id){
   const tid=String(input.id);if(!/^[A-Za-z0-9_-]{1,40}$/.test(tid))throw new Error('Torneo inválido.');
   const t=await val('tournaments/'+tid);if(!t)throw new Error('Ese torneo no existe.');
   // A canceled tournament that never started can be opened again (with a new day and hour).
   const reopen=t.status==='canceled'&&!t.rounds&&!t.groups;
   if(t.status!=='open'&&!reopen)throw new Error('Solo se puede editar antes de que empiece.');
   if((reopen||clean.startsAt!==t.startsAt)&&clean.startsAt<=now())throw new Error('Elegí un día y una hora que todavía no pasaron.');
   if(reopen){await db.ref().update({['tournaments/'+tid+'/status']:'open',['tournaments/'+tid+'/canceledAt']:null,['tournaments/'+tid+'/cancelReason']:null,['tournamentIndex/'+tid]:'open'});}
   await db.ref('tournaments/'+tid).update(clean);await syncDraw(tid);return tid;
  }
  if(clean.startsAt<=now())throw new Error('Elegí un día y una hora que todavía no pasaron.');
  const tid='t'+now().toString(36)+crypto.randomBytes(3).toString('hex');
  await db.ref().update({['tournaments/'+tid]:{...clean,status:'open',createdAt:now()},['tournamentIndex/'+tid]:'open'});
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
  if(t.status==='open'){await db.ref('tournaments/'+tid+'/players/'+uid).set(paid?{name}:null);await syncDraw(tid);}
 }
 // Bots fill free seats: they count as signed up (they never pay) and play like any entrant.
 async function addBots(tid,count){
  const t=await val('tournaments/'+tid);if(!t)throw new Error('Ese torneo no existe.');
  if(t.status!=='open')throw new Error('Solo se pueden sumar bots antes de que empiece.');
  const entries=(await val('tournamentEntries/'+tid))||{};
  const taken=Object.values(entries).filter(e=>e?.status==='paid').length,free=t.size-taken;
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
 }
 async function cancel(tid){
  const t=await val('tournaments/'+tid);if(!t)throw new Error('Ese torneo no existe.');
  if(['done','canceled'].includes(t.status))return;
  await db.ref().update({['tournaments/'+tid+'/status']:'canceled',['tournaments/'+tid+'/canceledAt']:now(),['tournamentIndex/'+tid]:'canceled'});
 }
 // Deletes a finished or canceled tournament for good: it leaves the admin list, the Campeones tab and the
 // Torneo button of everyone who had it. Its entries (payments) are kept, as a record.
 async function remove(tid){
  const t=await val('tournaments/'+tid);
  if(t&&!['done','canceled'].includes(t.status))throw new Error('Solo se puede borrar un torneo terminado o cancelado.');
  const access=(await val('tournamentAccess/'+tid))||{},uids=new Set([...Object.keys(access),...Object.keys(t?.players||{})]);
  const patch={['tournaments/'+tid]:null,['tournamentIndex/'+tid]:null,['tournamentChampions/'+tid]:null,['tournamentAccess/'+tid]:null,['tournamentResults/'+tid]:null};
  for(const uid of uids)if(/^[A-Za-z0-9_-]{1,128}$/.test(uid))patch['myTournaments/'+uid+'/'+tid]=null;
  await db.ref().update(patch);
 }
 async function startNow(tid){
  const t=await val('tournaments/'+tid);if(t?.status!=='open')throw new Error('El torneo no está abierto.');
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

 return {addBots,removeBot,startPayment,leave,paymentNotice,refund,step,start,clock,list,save,setAccess,markPaid,setStatus,cancel,remove,startNow,decide};
}

module.exports={createTournamentService};
