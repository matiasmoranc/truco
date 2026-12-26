'use strict';
const crypto=require('node:crypto');
const {initializeApp}=require('firebase-admin/app');
const {getDatabase,ServerValue}=require('firebase-admin/database');
const {onCall,HttpsError}=require('firebase-functions/v2/https');
const {onSchedule}=require('firebase-functions/v2/scheduler');
const {createTable,joinTable,tableOperation,publicTable,privateTableHand,passwordHash,tableFor}=require('./table-service.cjs');
const {recordHistory}=require('./history-service.cjs');
const {validateAccounting}=require('./accounting-guard.cjs');
const {loadedTransaction}=require('./loaded-transaction.cjs');
const {tryLiveAction,withMatchPreload}=require('./live-match.cjs');
const {hasStartedMatch}=require('./match-start.cjs');
const {reservationAlerts,repairReservation,personalHistory}=require('./player-service.cjs');
const {usersBlockEachOther}=require('./user-blocks.cjs');
initializeApp();const sdkDb=getDatabase();
const {AsyncLocalStorage}=require('node:async_hooks'),gameDatabase=new AsyncLocalStorage();
const restDb=require('./rest-database.cjs').createRestDatabase({baseUrl:require('firebase-admin/app').getApp().options.databaseURL||sdkDb.ref().toString(),getAccessToken:()=>require('firebase-admin/app').getApp().options.credential.getAccessToken()});
const gameTransport=process.env.TRUCO_GAME_TRANSPORT==='rest'?restDb:sdkDb;
const ledgerWarmup=require('./database-warmup.cjs').createLedgerWarmup(sdkDb);
const warmGameDatabase=()=>gameTransport===sdkDb?ledgerWarmup.warm():Promise.resolve();
const db=new Proxy(sdkDb,{get(target,key){const selected=gameDatabase.getStore()||target,value=selected[key];return typeof value==='function'?value.bind(selected):value;}});
const {defineSecret}=require('firebase-functions/params');
const liveInternalSecret=defineSecret('LIVE_INTERNAL_SECRET');
// Every callable can reach the Cloudflare credit bank through the table server.
const instagramToken=defineSecret('INSTAGRAM_TOKEN');
const storyEnv=()=>({token:instagramToken.value(),imageUrl:(key,ext='jpg')=>'https://us-central1-'+process.env.GCLOUD_PROJECT+'.cloudfunctions.net/divisionPostImage/'+key+'.'+ext});
const options={region:'us-central1',maxInstances:5,timeoutSeconds:30,secrets:[liveInternalSecret]};
const creditStore=require('./credit-store.cjs').createCreditStore({db:sdkDb,secret:()=>liveInternalSecret.value()});
const {closeLiveTable}=require('./live-server.cjs');
// Ad rewards credit Firebase wallets; they stay off once credits live in the bank.
const rewardIdentity=async request=>{if(await creditStore.isActive())throw new HttpsError('failed-precondition','Las recompensas no están disponibles.');return identity(request);};
Object.assign(exports,require('./ad-rewards.cjs').createRewardFunctions({db,identity:rewardIdentity,rateLimit,options}));
// Friends and table invitations with push notifications.
Object.assign(exports,require('./social.cjs').createSocialFunctions({db,identity,rateLimit,options,readLedger:()=>creditStore.readLedger(),playerLedger:uid=>creditStore.playerLedger(uid),usersBlockEachOther}));
async function identity(request){
 const auth=request.auth,provider=auth?.token?.firebase?.sign_in_provider;
 if(!auth||!['google.com','apple.com','password'].includes(provider))throw new HttpsError('unauthenticated','Iniciá sesión con tu cuenta.');
 const [access,snap]=await Promise.all([db.ref('userAccess/'+auth.uid+'/blocked').once('value'),db.ref('profiles/'+auth.uid+'/name').once('value')]);
 if(access.val()===true)throw new HttpsError('permission-denied','Tu cuenta está bloqueada.');
 const name=snap.val();
 if(typeof name!=='string'||!name)throw new HttpsError('failed-precondition','Guardá tu nombre de usuario primero.');return {uid:auth.uid,name};
}
async function actionIdentity(request){
 const auth=request.auth,provider=auth?.token?.firebase?.sign_in_provider;
 if(!auth||!['google.com','apple.com','password'].includes(provider))throw new HttpsError('unauthenticated','Iniciá sesión con tu cuenta.');
 if((await db.ref('userAccess/'+auth.uid+'/blocked').once('value')).val()===true)throw new HttpsError('permission-denied','Tu cuenta está bloqueada.');
 // Names and credit eligibility were checked when joining this match.
 return {uid:auth.uid};
}
async function rateLimit(uid,limit=15,bucket='tables'){const now=Date.now();const r=await loadedTransaction(db.ref('creditRateLimits/'+uid+'/'+bucket),current=>{if(!current||now-current.start>=60000)return {start:now,count:1};if(current.count>=limit)return undefined;return {...current,count:current.count+1};});if(!r.committed)throw new HttpsError('resource-exhausted','Esperá un minuto antes de volver a intentar.');}
async function mutate(update,allowEmpty=false,context={}){
 let failure=null;
 try{
  if(await creditStore.isActive()){
   const result=await creditStore.patchBank(current=>{
    failure=null;if(!Object.keys(current).length&&!allowEmpty)return undefined;
    try{return validateAccounting(current,recordHistory(current,update(current),Date.now()));}catch(error){failure=error;return undefined;}
   });
   if(!result.committed)throw failure||new Error('No hay créditos disponibles.');
   return result.value;
  }
  const result=await loadedTransaction(db.ref('creditEconomy'),current=>{
   failure=null;if(current===null&&!allowEmpty)return undefined;
   try{return validateAccounting(current,recordHistory(current,update(current),Date.now()));}catch(error){failure=error;return undefined;}
  });
  if(!result.committed||!result.snapshot.val())throw failure||new Error('No hay créditos disponibles.');
  return result.snapshot.val();
 }catch(error){console.error('Accounting operation rejected',{...context,error:error.message});throw new HttpsError('failed-precondition',error.message||'La mesa cambió. Volvé a intentar.');}
}
// Tables run on the Cloudflare table server once credits live in the bank;
// these functions only serve app versions from before that switch.
async function refuseOldTables(){if(await creditStore.isActive())throw new HttpsError('failed-precondition','Actualizá el juego para jugar en línea.');}
function measured(stages,key,task){const at=Date.now();return Promise.resolve(task).finally(()=>{stages[key]=Date.now()-at;});}
async function publish(ledger,code){
 const m=tableFor(ledger,code),room=publicTable(m);
 let collision=false;
 const publicWrite=loadedTransaction(db.ref('rooms/'+code+'/public'),current=>{
  collision=!!(current&&!current.managedCredits);if(collision)return undefined;
  if(current?.managedCredits&&Number(current.revision)>=m.revision)return undefined;
  return {...room,...(current?.connectionPresence?{connectionPresence:current.connectionPresence}:{})};
 });
 const handWrites=Object.entries(m.players).map(async([player,person])=>{
  if(!person)return;
  const data=privateTableHand(m,player);
  await loadedTransaction(db.ref('hands/'+code+'/'+person.uid),current=>Number(current?.revision)>=m.revision?undefined:data);
 });
 const [published]=await Promise.all([publicWrite,...handWrites]);
 if(collision&&!published.committed)throw new Error('Ese código ya está en uso.');
 return {code,room,player1:m.player1,player2:m.player2};
}
async function createTableRequest(request){
 await refuseOldTables();
 const started=Date.now(),stages={};
 const [user]=await Promise.all([measured(stages,'identityMs',identity(request)),request.auth?measured(stages,'rateLimitMs',rateLimit(request.auth.uid)):Promise.resolve()]);
 const {stake,targetPoints,visibility,password,mode='1v1'}=request.data||{};
 if(!['public','password'].includes(visibility))throw new HttpsError('invalid-argument','Elegí mesa pública o con clave.');
 let secret;try{secret=visibility==='password'?passwordHash(password):null;}catch(e){throw new HttpsError('invalid-argument',e.message);}
 const alphabet='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';const code=Array.from({length:5},()=>alphabet[crypto.randomInt(alphabet.length)]).join('');
 if((await db.ref('rooms/'+code+'/public').once('value')).exists())throw new HttpsError('aborted','Volvé a intentar crear la mesa.');
 const id=crypto.randomUUID(),now=Date.now();
 const ledger=await measured(stages,'accountingMs',mutate(current=>createTable(current,{...user,code,id,stake,targetPoints,mode,secret,now})));
 try{const result=await measured(stages,'projectionMs',publish(ledger,code));return {...result,privateHand:privateTableHand(tableFor(ledger,code),'player1'),timing:{...stages,totalMs:Date.now()-started}};}catch(error){
  // Recover a reservation if a legacy room claimed the same code before publish.
  // Retain the receipt and let a later create choose a different code.
  if(error.message==='Ese código ya está en uso.')await mutate(current=>{
   const record=current.matches?.[id];if(!record||record.status!=='waiting')return current;
   const refunded=tableOperation(current,{code,uid:user.uid,command:{kind:'cancel'},now:Date.now()});
   delete refunded.tables[code];return refunded;
  });
  throw new HttpsError('aborted','No pudimos confirmar la mesa. Revisá el lobby antes de volver a intentar.');
 }finally{console.info('Table entry timing',{kind:'create',...stages,totalMs:Date.now()-started});}
}
exports.creditCreateTable=onCall(options,request=>gameDatabase.run(gameTransport,()=>createTableRequest(request)));
async function joinTableRequest(request){
 await refuseOldTables();
 const started=Date.now(),stages={}, {code,password,team}=request.data||{};
 if(!request.auth)await identity(request);
 if(typeof code!=='string'||!/^[A-Z2-9]{5}$/.test(code))throw new HttpsError('invalid-argument','Mesa inválida.');
 const readTable=async()=>{const id=(await db.ref('creditEconomy/tables/'+code).once('value')).val();if(typeof id!=='string')throw new HttpsError('failed-precondition','La mesa ya no está disponible.');const match=(await db.ref('creditEconomy/matches/'+id).once('value')).val();return tableFor({tables:{[code]:id},matches:{[id]:match}},code);};
 try{
  const [user,,table]=await Promise.all([measured(stages,'identityMs',identity(request)),request.auth?measured(stages,'rateLimitMs',rateLimit(request.auth.uid)):Promise.resolve(),measured(stages,'lookupMs',readTable())]);
  if((await measured(stages,'blocksMs',Promise.all(Object.values(table.players||{}).filter(person=>person?.uid).map(person=>usersBlockEachOther(db,user.uid,person.uid))))).some(Boolean))throw new HttpsError('failed-precondition','No pueden entrar a la misma mesa porque uno bloqueó al otro.');
  const friends=table.mode!=='2v2'&&!!table.player1&&table.player1!==user.uid&&!!(await db.ref('friends/'+user.uid+'/'+table.player1).once('value').catch(()=>null))?.val();
  const ledger=await measured(stages,'accountingMs',mutate(current=>joinTable(current,{...user,code,password,team,friends,now:Date.now()})));
  const result=await measured(stages,'projectionMs',publish(ledger,code)),m=tableFor(ledger,code),seat=Object.keys(m.players).find(p=>m.players[p]?.uid===user.uid);
  return {...result,privateHand:seat?privateTableHand(m,seat):null,timing:{...stages,totalMs:Date.now()-started}};
 }finally{console.info('Table entry timing',{kind:'join',...stages,totalMs:Date.now()-started});}
}
exports.creditJoinTable=onCall(options,request=>gameDatabase.run(gameTransport,()=>joinTableRequest(request)));
async function tableActionRequest(request){
 await refuseOldTables();
 return withMatchPreload(db,request,()=>tableActionCore(request));
}
async function tableActionCore(request){
 const started=Date.now(),stages={};const {code,command,requestId,expectedMatchId}=request.data||{};
 if(!command||typeof command.kind!=='string'||!requestId||['__proto__','constructor','prototype'].includes(requestId)||!/^[a-zA-Z0-9_-]{1,100}$/.test(requestId)){await identity(request);await rateLimit(request.auth.uid,120,'actions');throw new HttpsError('invalid-argument','Jugada inválida.');}
 const [user,presenceSnapshot]=await Promise.all([measured(stages,'identityMs',actionIdentity(request)),command.kind==='tick'?db.ref('rooms/'+code+'/public/connectionPresence').once('value'):Promise.resolve(null)]);
 if(command.kind==='rematch'){
  let currentMatch;try{currentMatch=tableFor((await db.ref('creditEconomy').once('value')).val()||{},code);}catch(error){throw new HttpsError('failed-precondition',error.message||'La partida ya no está disponible.');}
  const people=Object.values(currentMatch.players||{});for(let a=0;a<people.length;a++)for(let b=a+1;b<people.length;b++)if(await usersBlockEachOther(db,people[a].uid,people[b].uid))throw new HttpsError('failed-precondition','No pueden iniciar una revancha porque hay jugadores bloqueados.');
 }
 // Membership and match identity are checked atomically by tableOperation,
 // including ticks; do not pre-read the entire historical ledger for a tick.
 const now=Date.now(),presence=presenceSnapshot?.val();
 const parameters={code,uid:user.uid,command,requestId:command.kind==='tick'?null:requestId,expectedMatchId,presence,now,enforceRateLimit:true};
 let live;try{live=await tryLiveAction(db,parameters);}catch(error){if(error.code==='resource-exhausted')throw new HttpsError(error.code,error.message);throw error;}
 // Ordinary moves share their abuse counter with the atomic match update.
 // Invalid moves and accounting transitions retain the global limiter.
 if(!live)await measured(stages,'rateLimitMs',rateLimit(user.uid,command.kind==='tick'?60:120,command.kind==='tick'?'ticks':'actions'));
 const ledger=live||await mutate(current=>tableOperation(current,parameters),false,{code,uid:user.uid,kind:command.kind,requestId});
 const saved=Date.now(),m=tableFor(ledger,code);
 const result=ledger.liveUnchanged?{code,room:publicTable(m),player1:m.player1,player2:m.player2}:await publish(ledger,code);
 if(command.kind!=='tick')console.info('Game action timing',{kind:command.kind,path:live?'match':'accounting',...stages,validationMs:now-started,transactionMs:saved-now,projectionMs:Date.now()-saved,totalMs:Date.now()-started});
 const seat=Object.keys(m.players).find(p=>m.players[p]?.uid===user.uid);
 return {...result,privateHand:seat?privateTableHand(m,seat):null};
}
exports.creditTableAction=onCall(options,request=>gameDatabase.run(gameTransport,()=>tableActionRequest(request)));
exports.creditGame=onCall({...options,concurrency:16,memory:'512MiB'},request=>gameDatabase.run(gameTransport,async()=>{
 const auth=request.auth,provider=auth?.token?.firebase?.sign_in_provider;
 if(!auth||!['google.com','apple.com','password'].includes(provider))throw new HttpsError('unauthenticated','Iniciá sesión con tu cuenta.');
 const operation=request.data?.operation;
 if(operation==='warm'){await Promise.all([actionIdentity(request),warmGameDatabase()]);return {ready:true};}
 const handlers={creditCreateTable:createTableRequest,creditJoinTable:joinTableRequest,creditTableAction:tableActionRequest};
 if(!Object.hasOwn(handlers,operation))throw new HttpsError('invalid-argument','Operación inválida.');
 if(operation!=='creditTableAction')void warmGameDatabase().catch(error=>console.warn('Entry cache warmup failed',error.message));
 return handlers[operation]({...request,auth:request.auth,data:request.data.payload});
}));
exports.creditExpireTables=onSchedule({schedule:'every 1 minutes',region:'us-central1',maxInstances:1,secrets:[liveInternalSecret]},async()=>{
 // The table server expires its own tables; never touch the frozen copy.
 if(await creditStore.isActive().catch(()=>true))return;
 const now=Date.now();let changed=[];
 const rooms=(await db.ref('rooms').once('value')).val()||{};
 const r=await loadedTransaction(db.ref('creditEconomy'),current=>{
  if(!current)return undefined;let next=current;changed=[];
  for(const code of Object.keys(current.tables||{})){
   const old=tableFor(next,code);if(!['waiting','reserved'].includes(old.status)||old.live==='cloudflare')continue;
   const before=JSON.stringify(old);next=tableOperation(next,{code,uid:old.player1,command:{kind:'tick'},presence:rooms[code]?.public?.connectionPresence,now});if(before!==JSON.stringify(tableFor(next,code)))changed.push(code);
  }return validateAccounting(current,recordHistory(current,next,now));
 });
 if(r.committed&&r.snapshot.val())await Promise.all(changed.map(code=>publish(r.snapshot.val(),code)));
});

// Admin permissions are server-only. Clients cannot write administrators.
const {getAuth}=require('firebase-admin/auth');
const adminMessages=require('./admin-messages.cjs');
const alertAdmin=require('./social.cjs').adminAlerter(db);
const pushToPlayer=require('./social.cjs').pushSender(db);
const {pastWins,finishedTables,lastPlayed,tableEvents,tableInList,packJson,requireAdmin,adminLedgerChange,validKey,prepareUserDeletion,finishUserDeletion,legacyTableActive,closeLegacyTable,adminTableListed,adminTableCurrent,adminSetPoints}=require('./admin-service.cjs');
async function adminIdentity(request){
 const uid=request.auth?.uid;
 if(!uid)throw new HttpsError('unauthenticated','Iniciá sesión primero.');
 const [role,user]=await Promise.all([db.ref('administrators/'+uid).get(),getAuth().getUser(uid)]);
 try{requireAdmin(request.auth,role.val()===true&&!user.disabled);}catch{throw new HttpsError('permission-denied','Tu cuenta no tiene acceso de administrador.');}
 await rateLimit(uid,60,'admin');return uid;
}
const {prepareSelfDeletion,prepareAdminPrivacyDeletion,prepareDeletion,completeDeletion,loadPrepareState}=require('./self-deletion.cjs');
// Deletion reads and writes only this player's branches (never the whole database).
async function completeSelfDeletion(uid,job){
 await completeDeletion({db,creditStore,uid,job,now:Date.now()});
 try{await getAuth().deleteUser(uid);}catch(e){if(e.code!=='auth/user-not-found')throw e;}
 await db.ref('accountDeletionJobs/'+uid).remove();
}
exports.deleteMyAccount=onCall({...options,timeoutSeconds:120},async request=>{
 const uid=request.auth?.uid,data=request.data||{};
 if(!uid||!['google.com','apple.com','password'].includes(request.auth.token?.firebase?.sign_in_provider))throw new HttpsError('unauthenticated','Iniciá sesión con tu cuenta.');
 if(!['check','delete'].includes(data.action))throw new HttpsError('invalid-argument','Acción inválida.');
 await rateLimit(uid,6,'account-deletion');
 const existing=(await db.ref('accountDeletionJobs/'+uid).get()).val();
 if(existing){await completeSelfDeletion(uid,existing);return {ok:true};}
 const requestId=crypto.randomUUID();
 if(data.action==='check'){
  try{const [state,ledger]=await Promise.all([loadPrepareState(db,uid),creditStore.readLedger()]);prepareSelfDeletion({...state,creditEconomy:ledger},{uid,requestId,now:Date.now()});}catch(e){throw new HttpsError('failed-precondition',e.message);}
  return {ok:true};
 }
 if(!Number.isFinite(Number(request.auth.token.auth_time))||Date.now()/1000-Number(request.auth.token.auth_time)>300)throw new HttpsError('unauthenticated','Verificá tu identidad nuevamente.');
 const job={anonymousId:'deleted_'+crypto.randomUUID(),requestId,at:Date.now()};
 try{
  await prepareDeletion({db,creditStore,uid,requestId,prepare:root=>prepareSelfDeletion(root,{uid,requestId,now:job.at}),
   extraUpdates:state=>({['accountDeletionJobs/'+uid]:{...job,...(state.profiles?.[uid]?.name?{name:state.profiles[uid].name}:{})}})});
 }catch(e){throw new HttpsError('failed-precondition',e.message||'No se pudo preparar la eliminación.');}
 try{await completeSelfDeletion(uid,job);}catch(e){console.error('Account deletion pending',e.code||e.message||'internal');throw new HttpsError('internal','Tu eliminación está en proceso. La completaremos automáticamente.');}
 return {ok:true};
});
exports.finishAccountDeletions=onSchedule({schedule:'every 5 minutes',region:'us-central1',timeoutSeconds:120,maxInstances:1,secrets:[liveInternalSecret]},async()=>{
 for(const [uid,job] of Object.entries((await db.ref('accountDeletionJobs').get()).val()||{})){
  try{await completeSelfDeletion(uid,job);}catch(e){console.error('Account deletion retry failed',{uid,error:e.message});}
 }
});
exports.adminConsole=onCall({...options,memory:'1GiB',timeoutSeconds:120,secrets:[liveInternalSecret,instagramToken]},async request=>{
 const actor=await adminIdentity(request),data=request.data||{},action=data.action;
 if(action==='tasks'||action==='task-change'){
  // The admin's own task list (adminTasks): read all, or change one task and answer with the new list.
  const {applyTask,taskList,validId}=require('./admin-tasks.cjs');
  if(action==='task-change'){
   const op=data.op||{},id=op.kind==='create'?crypto.randomUUID().replace(/-/g,'').slice(0,20):op.id;
   if(!validId(id))throw new HttpsError('invalid-argument','Tarea inválida.');
   const token=request.auth.token||{},who={uid:actor,name:String(token.name||String(token.email||'').split('@')[0]||'Admin').slice(0,40)};
   let failure=null;
   const result=await require('./loaded-transaction.cjs').loadedTransaction(db.ref('adminTasks/'+id),current=>{failure=null;try{return applyTask(current,op,{now:Date.now(),who});}catch(error){failure=error.message;return;}});
   if(failure||!result.committed)throw new HttpsError('failed-precondition',failure||'No se pudo guardar la tarea.');
  }
  return {tasks:taskList((await db.ref('adminTasks').get()).val())};
 }
 if(action==='repair-reservation'){
  if(!validKey(data.uid))throw new HttpsError('invalid-argument','Usuario inválido.');
  const repairId=crypto.randomUUID();
  const ledger=await mutate(current=>{const now=Date.now(),next=repairReservation(current,{uid:data.uid,now});next.adminAudit??={};next.adminAudit[repairId]={actor,action:'repair-reservation',uid:data.uid,reason:'Resolver una reserva vencida o pendiente de liquidación',at:now};return next;});
  for(const m of Object.values(ledger.matches||{}).filter(m=>Object.values(m.players||{}).some(p=>p.uid===data.uid)&&ledger.tables?.[m.code]===m.id))await publish(ledger,m.code);
  return {ok:true};
 }
 if(action==='devices'){
  // Where players play: each player active in the last days counted once, by the device they used last.
  const days=[7,30,90].includes(Number(data.days))?Number(data.days):30,now=Date.now(),from=uruguayDate(now-(days-1)*86400000).day;
  const [recent,stored,tests]=await Promise.all([db.ref('adminMetrics/days').orderByKey().startAt(from).get(),db.ref('adminMetrics/lastPlatform').get(),db.ref('adminConfig/testUsers').get()]);
  const list=recent.val()||{},testSet=new Set(Object.keys(tests.val()||{}));
  const uids=[...new Set(Object.values(list).flatMap(d=>Object.keys(d?.users||{})))].filter(uid=>!testSet.has(uid));
  const found=require('./activity-service.cjs').lastPlatforms({stored:stored.val()||{},days:Object.fromEntries(Object.entries(list).map(([d,v])=>[d,v?.platforms||{}])),uids});
  const counts={},versions={};for(const uid of uids){const f=found[uid],p=f?.platform||'unknown';counts[p]=(counts[p]||0)+1;
   // App players by installed version; "old" = an app from before 1.0.11, which does not say it.
   if(p.startsWith('app-')){const v=f.version||'old';versions[p]??={};versions[p][v]=(versions[p][v]||0)+1;}}
  return {days,players:uids.length,counts,versions};
 }
 if(action==='retention'){
  // Whether registered players are playing (finished online games), for any range of days,
  // compared with another one; plus the time spent per visit (kept for the last 90 days).
  const {report,finishedGames,cleanRange}=require('./retention-report.cjs');
  const {sessionSummary,SESSION_DAYS}=require('./session-service.cjs');
  const now=Date.now(),today=uruguayDate(now).day;
  const main=cleanRange(data.from,data.to,today);if(!main)throw new HttpsError('invalid-argument','Fechas inválidas.');
  const other=data.compareFrom||data.compareTo?cleanRange(data.compareFrom,data.compareTo,today):null;
  if((data.compareFrom||data.compareTo)&&!other)throw new HttpsError('invalid-argument','Fechas de comparación inválidas.');
  const accounts=[];let token;
  do{const page=await getAuth().listUsers(1000,token);for(const u of page.users)if(u.providerData.some(p=>['google.com','apple.com','password'].includes(p.providerId)))accounts.push({uid:u.uid,at:Date.parse(u.metadata.creationTime)||0});token=page.pageToken;}while(token);
  // Entries with the account are kept for VISIT_DAYS; sessions for SESSION_DAYS.
  const entryFrom=uruguayDate(now-(VISIT_DAYS-1)*86400000).day,sessionFrom=uruguayDate(now-(SESSION_DAYS-1)*86400000).day;
  const timeFrom=main.from<sessionFrom?sessionFrom:main.from,timeTo=main.to;
  const [tests,activity,sessions,ledger]=await Promise.all([db.ref('adminConfig/testUsers').get(),db.ref('adminMetrics/days').orderByKey().startAt(entryFrom).get(),
   timeTo>=timeFrom?db.ref('sessionLog').orderByKey().startAt(timeFrom).endAt(timeTo).get():null,creditStore.recentLedger()]);
  const exclude=new Set(Object.keys(tests.val()||{}));
  const entered=Object.fromEntries(Object.entries(activity.val()||{}).map(([d,v])=>[d,Object.keys(v?.users||{})]));
  const firstEntry=Object.keys(entered).sort()[0]||null;
  const result=report({accounts,games:finishedGames(ledger.matches,exclude),entered,entryFrom:firstEntry&&firstEntry>entryFrom?firstEntry:entryFrom,today,...main,
   compareFrom:other?.from,compareTo:other?.to,group:data.group,exclude});
  // Names of the players in the lists.
  const uids=[...new Set([...result.main.top,...result.main.stopped].map(p=>p.uid))];
  const names=await Promise.all(uids.map(uid=>db.ref('profiles/'+uid+'/name').get()));
  result.names=Object.fromEntries(uids.map((uid,i)=>[uid,names[i].val()||'']));
  result.time=timeTo>=timeFrom?{from:timeFrom,to:timeTo,...sessionSummary(sessions?.val()||{},timeFrom,timeTo)}:null;
  return result;
 }
 // The Lobby Virtual: people who came in per day (last 30 days) and per hour of one day, and tables opened from it.
 // How often the house bots beat people, by the person's level (see house-bot-stats.cjs).
 if(action==='house-bot'){
  const stats=require('./house-bot-stats.cjs');
  const [tests,ledger,levels]=await Promise.all([db.ref('adminConfig/testUsers').get(),creditStore.recentLedger(),db.ref('levels').get()]);
  const rows=stats.houseGames(ledger.matches,new Set(Object.keys(tests.val()||{})));
  const minLevel=Math.max(1,Math.min(60,Math.floor(Number(data.minLevel)||1)));
  return stats.summary(rows,levels.val()||{},{minLevel,includeQuits:data.includeQuits===true});
 }
 if(action==='divisions'){
  // The Divisionales tab: every player's divisional record, with their name and level points (the panel does the numbers).
  const [divs,tests,rules,plans]=await Promise.all([db.ref('divisions').get(),db.ref('adminConfig/testUsers').get(),db.ref('divisionRules').get(),db.ref('divisionPlan').get()]);
  const all=divs.val()||{},test=tests.val()||{},uids=Object.keys(all).filter(validKey).slice(0,3000);
  const info=await Promise.all(uids.map(uid=>Promise.all([db.ref('profiles/'+uid+'/name').get(),db.ref('levels/'+uid+'/points').get()])));
  return {now:Date.now(),rules:rules.val()||null,players:uids.map((uid,i)=>{const r=all[uid]||{};return {uid,name:info[i][0].val()||'',points:Number(info[i][1].val())||0,test:!!test[uid],
   div:r.div,games:typeof r.games==='string'?r.games:'',need:r.need||null,full:r.full===true,plan:plans.val()?.[uid]||null,best:r.best,season:r.season,cups:Object.keys(r.cups||{}).length,event:r.event||null,updatedAt:r.updatedAt||0};})};
 }
 // The daily images (functions/division-post.cjs: divisionales; wins-post.cjs: who won the most yesterday): see one,
 // choose its hour, hide someone, and publish it as an Instagram story (functions/division-publish.cjs), by itself every
 // day or right now.
 // The video of the comeback (comeback-post.cjs) is seen and published by comebackStudio: it takes minutes to make.
 const post=/^(division|wins)-post(-config|-publish)?$/.exec(action)||/^(comeback)-post(-config)?$/.exec(action);
 if(post){
  const posts=require('./division-post.cjs'),kind=post[1]==='comeback'?require('./comeback-post.cjs').COMEBACK:post[1]==='wins'?require('./wins-post.cjs').WINS:posts.DIVISION;
  if(post[2]==='-config'){
   if(data.hour!==undefined){if(!posts.validHour(data.hour))throw new HttpsError('invalid-argument','Hora inválida.');await db.ref(kind.config+'/hour').set(data.hour);}
   if(data.uid!==undefined){if(!validKey(data.uid))throw new HttpsError('invalid-argument','Usuario inválido.');await db.ref(kind.config+'/hidden/'+data.uid).set(data.hide===true?true:null);}
   if(data.publish!==undefined){if(typeof data.publish!=='boolean')throw new HttpsError('invalid-argument','Valor inválido.');await db.ref(kind.config+'/publish').set(data.publish);}
  }
  if(post[2]==='-publish'){
   const {publishNow,StoryError}=require('./division-publish.cjs');
   try{await publishNow(db,storyEnv(),Date.now(),kind);}catch(e){if(e instanceof StoryError)throw new HttpsError('failed-precondition',e.message);throw e;}
  }
  return posts.panelData(db,Date.now(),kind);
 }
 // A person's games of the last days, hand by hand (functions/hand-log.cjs), for the problem reports.
 if(action==='hand-games'){
  if(!validKey(data.uid))throw new HttpsError('invalid-argument','Usuario inválido.');
  const {HAND_LOG_DAYS}=require('./hand-log.cjs'),now=Date.now(),days=Array.from({length:HAND_LOG_DAYS},(_,i)=>uruguayDate(now-i*86400000).day);
  const found=await Promise.all(days.map(day=>db.ref('handIndex/'+day+'/'+data.uid).get()));
  const games=[];days.forEach((day,i)=>{for(const [id,g] of Object.entries(found[i].val()||{}))games.push({day,id,...g});});
  return {games:games.sort((a,b)=>b.at-a.at).slice(0,200)};
 }
 if(action==='hand-log'){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(String(data.day||''))||!validKey(data.id))throw new HttpsError('invalid-argument','Partida inválida.');
  const game=(await db.ref('handLog/'+data.day+'/'+data.id).get()).val();
  if(!game)throw new HttpsError('not-found','No hay registro de esa partida (se guardan 7 días).');
  return {game};
 }
 if(action==='division-rules'){
  // The wins each divisional asks for (see division-admin.cjs). Everyone at once; a season already going keeps the rules
  // it began with. Each change is kept in divisionRulesLog.
  if(!validKey(data.requestId))throw new HttpsError('invalid-argument','Solicitud inválida.');
  const log=db.ref('divisionRulesLog/'+data.requestId),done=(await log.get()).val();
  if(done){if(done.actor!==actor)throw new HttpsError('failed-precondition','Solicitud reutilizada.');return {ok:true,rules:done.after};}
  const {rulesRecord}=require('./division-admin.cjs');
  let next,before=null,stale=false;
  try{next=rulesRecord(data.rules);}catch(error){throw new HttpsError('invalid-argument',error.message);}
  const r=await db.ref('divisionRules').transaction(current=>{
   before=current;stale=(Number(current?.at)||0)!==(Number(data.expectedAt)||0);
   return stale?(current===null?null:undefined):next;
  });
  if(!r.committed||stale)throw new HttpsError('failed-precondition','Las reglas cambiaron mientras las mirabas. Actualizá y probá de nuevo.');
  await log.set({actor,before,after:next,at:next.at});
  return {ok:true,rules:next};
 }
 if(action==='division-edit'){
  // Fix a player's divisional season after a game failure (see division-admin.cjs); kept in adminUserAudit.
  if(!validKey(data.uid)||!validKey(data.requestId))throw new HttpsError('invalid-argument','Usuario inválido.');
  const receipt=(await db.ref('adminUserAudit/'+data.requestId).get()).val();
  if(receipt){if(receipt.actor!==actor||receipt.uid!==data.uid||receipt.action!=='division')throw new HttpsError('failed-precondition','Solicitud reutilizada.');return {ok:true};}
  const {cleanRules,editDivision,divisionState}=require('./division-admin.cjs'),rules=cleanRules((await db.ref('divisionRules').get()).val()),plan=(await db.ref('divisionPlan/'+data.uid).get()).val();
  let failure,record;
  const r=await db.ref('divisions/'+data.uid).transaction(current=>{
   failure=null;record=null;
   try{
    const now=Date.now(),before=divisionState(current),next=editDivision(current,{op:data.op,index:data.index,expected:data.expected,now,rules,plan});
    record={actor,uid:data.uid,action:'division',op:String(data.op),index:Number.isInteger(data.index)?data.index:null,div:before.div,before:before.games,after:next.div===before.div&&next.season===before.season?next.games:'(temporada cerrada: '+(next.event?.kind||'')+')',at:now};
    return next;
   }catch(error){failure=error.message;return current===null?null:undefined;}
  });
  if(!r.committed||!record)throw new HttpsError('failed-precondition',failure||'No se pudo cambiar la divisional.');
  await db.ref('adminUserAudit/'+data.requestId).set(record);
  const saved=r.snapshot.val()||{};
  return {ok:true,div:saved.div,games:saved.games||'',need:saved.need||null,season:saved.season,event:saved.event||null};
 }
 if(action==='bar-stats'){
  const dayOf=at=>new Date(at-3*3600000).toISOString().slice(0,10),now=Date.now();
  const days=Array.from({length:30},(_,i)=>dayOf(now-(29-i)*86400000)),day=/^\d{4}-\d{2}-\d{2}$/.test(String(data.day||''))?String(data.day):days.at(-1);
  const [visits,tests,ledger]=await Promise.all([db.ref('barVisits').orderByKey().startAt(days[0]<day?days[0]:day).get(),db.ref('adminConfig/testUsers').get(),creditStore.recentLedger()]);
  const exclude=data.includeTest?new Set():new Set(Object.keys(tests.val()||{}));
  const stats=require('./bar-stats.cjs');
  return {days,day,...stats.barVisitStats(visits.val()||{},{days,day,exclude}),tables:stats.tablesByOrigin(ledger,{days,dayOf})};
 }
 if(action==='chat-log'){
  const days=Math.min(CHAT_LOG_DAYS,Math.max(1,Math.floor(Number(data.days)||7)));
  const from=chatDay(Date.now()-(days-1)*86400000);
  const stored=(await db.ref('chatLog').orderByKey().startAt(from).get()).val()||{};
  const messages=chatLogList(stored);
  // Grouped by table, with everyone who sat there (the credit ledger knows each game's players).
  const ledger=messages.length?await creditStore.recentLedger():null;
  return {days,messages,groups:require('./chat-log.cjs').chatLogGroups(messages,ledger?.matches)};
 }
 if(action==='metrics'){
  const registeredUids=[],signups=[];let token;
  do{const page=await getAuth().listUsers(1000,token);const real=page.users.filter(u=>u.providerData.some(p=>['google.com','apple.com','password'].includes(p.providerId)));registeredUids.push(...real.map(u=>u.uid));for(const u of real)signups.push({uid:u.uid,email:u.email||'',at:Date.parse(u.metadata.creationTime)||0});token=page.pageToken;}while(token);
  const now=Date.now(),cutoff=uruguayDate(now-29*86400000).day;
  const visitStart=uruguayDate(now-(VISIT_DAYS-1)*86400000).day;
  const [days,presence,start,visits,testVisits,testUsers]=await Promise.all([db.ref('adminMetrics/days').orderByKey().startAt(cutoff).get(),db.ref('adminMetrics/presence').get(),db.ref('adminMetrics/startedAt').get(),db.ref('adminMetrics/visits').orderByKey().startAt(visitStart).get(),db.ref('adminMetrics/visitsTest').orderByKey().startAt(visitStart).get(),db.ref('adminConfig/testUsers').get()]);
  // Guests ("Jugar sin cuenta") are marked on their visit details.
  const guestLog=(await db.ref('adminMetrics/visitLog').orderByKey().startAt(visitStart).get()).val()||{};
  const testUids=Object.keys(testUsers.val()||{}),include=data.includeTest===true;
  // Without test data: test accounts leave the totals and test visits stay in their own counters.
  const activity=include?{days:days.val()||{},presence:presence.val()||{}}:withoutTestActivity({days:days.val()||{},presence:presence.val()||{}},new Set(testUids));
  const counted=include?registeredUids:registeredUids.filter(uid=>!testUids.includes(uid));
  const visitCounters=include?mergeVisitCounters(visits.val()||{},testVisits.val()||{}):visits.val()||{};
  // Who signed up each day of the visits window, with their game name.
  const windowStart=Date.parse(visitStart+'T03:00:00Z'),recent=signups.filter(s=>s.at>=windowStart&&(include||!testUids.includes(s.uid)));
  // The platform a player signed up on: their first visit with the account (or the last one before it).
  const visitsByUid={};for(const list of Object.values(guestLog))for(const v of Object.values(list||{}))if(v?.uid&&v.platform&&Number.isFinite(v.at))(visitsByUid[v.uid]??=[]).push(v);
  const signupPlatform=(uid,at)=>{const own=(visitsByUid[uid]||[]).sort((a,b)=>a.at-b.at);return (own.find(v=>v.at>=at-60000)||own.at(-1))?.platform||null;};
  const signupNames=await Promise.all(recent.map(s=>db.ref('profiles/'+s.uid+'/name').get()));
  const registrations={};recent.forEach((s,i)=>{const day=uruguayDate(s.at).day;(registrations[day]??=[]).push({uid:s.uid,name:signupNames[i].val()||'',email:s.email,at:s.at,platform:signupPlatform(s.uid,s.at)});});
  for(const list of Object.values(registrations))list.sort((a,b)=>a.at-b.at);
  const record=(await db.ref('adminMetrics/concurrentRecord/'+(include?'all':'real')).get()).val()||null;
  // Accounts that existed at the end of each of the last 30 days (total) and how many of them were created that day (fresh),
  // for the share of registered players who played each day. Deleted accounts are not counted on any day.
  const keep=new Set(counted),signupDay=signups.filter(s=>keep.has(s.uid)).map(s=>uruguayDate(s.at).day).sort(),registeredByDay={};
  for(let i=29,k=0;i>=0;i--){const day=uruguayDate(now-i*86400000).day;let fresh=0;while(k<signupDay.length&&signupDay[k]<=day){if(signupDay[k]===day)fresh++;k++;}registeredByDay[day]={total:k,fresh};}
  return {registrations,registeredByDay,concurrentRecord:record,...activitySummary({registeredUids:counted,now,concurrentKey:include?'all':'real',signupDays:Object.fromEntries(signups.map(s=>[s.uid,uruguayDate(s.at).day])),metrics:{...activity,startedAt:start.val()}}),visits:visitSummary({visits:visitCounters,guests:guestDays(guestLog,{includeTest:include}),users:userDays(guestLog,{exclude:include?null:new Set(testUids)}),now,days:VISIT_DAYS}),testUids,includeTest:include};
 }
 if(action==='visitors'){
  let range;try{range=visitRange({...data,now:Date.now()});}catch(e){throw new HttpsError('invalid-argument',e.message);}
  const [log,activity]=await Promise.all(['visitLog','days'].map(key=>db.ref('adminMetrics/'+key).orderByKey().startAt(range.from).endAt(range.to).get()));
  const testUids=data.includeTest===true?null:new Set(Object.keys((await db.ref('adminConfig/testUsers').get()).val()||{}));
  const result=visitorsInRange({log:log.val()||{},activity:activity.val()||{},platform:range.platform,page:range.page,hour:range.hour,guest:range.guest,signed:range.signed,exclude:testUids});
  result.players=result.players.slice(0,300);
  const names=await Promise.all(result.players.map(p=>db.ref('profiles/'+p.uid+'/name').get()));
  result.players=result.players.map((p,i)=>({...p,name:names[i].val()||''}));
  return result;
 }
 if(action==='usage'){
  let range;try{range=visitRange({...data,platform:'all',page:null,hour:null,now:Date.now()});}catch(e){throw new HttpsError('invalid-argument',e.message);}
  const [log,usage,testUsage]=await Promise.all(['visitLog','usage','usageTest'].map(key=>db.ref('adminMetrics/'+key).orderByKey().startAt(range.from).endAt(range.to).get()));
  const include=data.includeTest===true,exclude=include?null:new Set(Object.keys((await db.ref('adminConfig/testUsers').get()).val()||{}));
  return usageSummary({log:log.val()||{},usage:include?mergeUsage(usage.val()||{},testUsage.val()||{}):usage.val()||{},from:range.from,to:range.to,exclude});
 }
 if(action==='test-user'){
  if(!validKey(data.uid)||typeof data.test!=='boolean')throw new HttpsError('invalid-argument','Usuario inválido.');
  await db.ref('adminConfig/testUsers/'+data.uid).set(data.test||null);
  // Their visits already logged move to (or back from) the test counters.
  const log=(await db.ref('adminMetrics/visitLog').get()).val()||{},moved=[],flags={};
  for(const [day,records] of Object.entries(log))for(const [id,r] of Object.entries(records||{}))if(r?.uid===data.uid&&Number.isFinite(r.at)&&!!r.test!==data.test){moved.push(r);flags['visitLog/'+day+'/'+id+'/test']=data.test||null;}
  if(moved.length)await db.ref('adminMetrics').update({...moveVisitsUpdates(moved,data.test,ServerValue.increment),...flags});
  return {ok:true,moved:moved.length};
 }
 if(action==='delete'){
  if(!validKey(data.uid)||!validKey(data.requestId))throw new HttpsError('invalid-argument','Usuario o solicitud inválidos.');
  let failure,next;
  const anonymousId='deleted_'+crypto.randomUUID();
  try{next=await prepareDeletion({db,creditStore,uid:data.uid,requestId:data.requestId,prepare:root=>prepareAdminPrivacyDeletion(root,{...data,actor,anonymousId,now:Date.now()})});}
  catch(e){failure=e.message;}
  if(!next)throw new HttpsError('failed-precondition',failure||'No se pudo preparar la eliminación.');
  const job=next.accountDeletionJobs?.[data.uid];
  if(!job&&next.userAccess?.[data.uid]?.deletionRequestId===data.requestId)return {ok:true};
  try{await completeSelfDeletion(data.uid,job);}catch(e){console.error('Admin account deletion pending',e.code||'internal');throw new HttpsError('internal','La eliminación está en proceso. Se completará automáticamente.');}
  return {ok:true};
 }
 // Messages to players: send one, list the conversations, mark a player's answers as seen.
 // Starting levels from the wins already played (only for people without a level yet).
 if(action==='levels-backfill'){
  const wins=pastWins(await creditStore.readLedger()),now=Date.now();let seeded=0;
  for(const [uid,count] of Object.entries(wins)){const r=await db.ref('levels/'+uid).transaction(current=>current?undefined:{points:count*10,wins:count,seededAt:now});if(r.committed)seeded++;}
  return {players:Object.keys(wins).length,seeded};
 }
 if(action==='send-message'){
  if(!validKey(data.uid))throw new HttpsError('invalid-argument','Usuario inválido.');
  let text;try{text=adminMessages.cleanText(data.text);}catch(e){throw new HttpsError('invalid-argument',e.message);}
  try{await getAuth().getUser(data.uid);}catch{throw new HttpsError('not-found','No encontramos a ese jugador.');}
  const id=crypto.randomUUID(),now=Date.now();
  await db.ref().update(adminMessages.sendUpdates({uid:data.uid,id,text,now,actor}));
  await pushToPlayer(data.uid,{title:'Mensaje del administrador',body:text.length>120?text.slice(0,117)+'…':text,data:{type:'admin-message',messageId:id}}).catch(()=>0);
  return {ok:true,id};
 }
 if(action==='messages'){
  const threads=(await db.ref('adminThreads').get()).val()||{},uids=Object.keys(threads);
  const names=Object.fromEntries(await Promise.all(uids.map(async uid=>[uid,(await db.ref('profiles/'+uid+'/name').get()).val()||''])));
  return {threads:adminMessages.threadList(threads,names)};
 }
 if(action==='messages-seen'){
  if(!validKey(data.uid))throw new HttpsError('invalid-argument','Usuario inválido.');
  const thread=(await db.ref('adminThreads/'+data.uid).get()).val()||{},updates={};
  for(const [id,m] of Object.entries(thread))if(m?.from==='player'&&m.seen===false)updates['adminThreads/'+data.uid+'/'+id+'/seen']=true;
  if(Object.keys(updates).length)await db.ref().update(updates);
  return {ok:true};
 }
 if(action==='users'){
  let page;
  if(data.scope&&data.scope!=='all'){
   if(!['active','today'].includes(data.scope))throw new HttpsError('invalid-argument','Filtro inválido.');
   const now=Date.now(),scope=data.scope;
   const snapshot=await db.ref(scope==='active'?'adminMetrics/presence':'adminMetrics/days/'+uruguayDate(now).day+'/users').get();
   const metrics=scope==='active'?{presence:snapshot.val()||{}}:{days:{[uruguayDate(now).day]:{users:snapshot.val()||{}}}};
   const ids=require('./activity-service.cjs').activityUserIds({scope,metrics,now});
   const offset=data.pageToken?Number(data.pageToken):0;
   if(!Number.isSafeInteger(offset)||offset<0)throw new HttpsError('invalid-argument','Página inválida.');
   const batch=ids.slice(offset,offset+100);
   const result=batch.length?await getAuth().getUsers(batch.map(uid=>({uid}))):{users:[]};
   page={users:result.users,pageToken:offset+100<ids.length?String(offset+100):null};
  }else page=await getAuth().listUsers(100,data.pageToken||undefined);
  const ledger=await creditStore.recentLedger(),finished=finishedTables(ledger),wins=pastWins(ledger),played=lastPlayed(ledger);
  // The device each one played on last (app or web, iPhone, Android or computer).
  const uids=page.users.map(u=>u.uid),now=Date.now();
  const [storedPlatforms,...recentDays]=await Promise.all([db.ref('adminMetrics/lastPlatform').get(),...Array.from({length:30},(_,i)=>db.ref('adminMetrics/days/'+uruguayDate(now-i*86400000).day+'/platforms').get())]);
  const dayPlatforms=Object.fromEntries(recentDays.map((s,i)=>[uruguayDate(now-i*86400000).day,s.val()||{}]));
  const devices=require('./activity-service.cjs').lastPlatforms({stored:storedPlatforms.val()||{},days:dayPlatforms,uids});
  const users=await Promise.all(page.users.filter(u=>!u.providerData.every(p=>!['google.com','apple.com','password'].includes(p.providerId))).map(async u=>{
   const [profile,wallet,points]=await Promise.all([db.ref('profiles/'+u.uid).get(),Promise.resolve({val:()=>ledger.wallets?.[u.uid]??null}),db.ref('levels/'+u.uid+'/points').get()]);
   return {uid:u.uid,email:u.email||'',name:profile.val()?.name||'',disabled:u.disabled,createdAt:u.metadata.creationTime,balance:wallet.val()?.balance??0,locked:wallet.val()?.locked??0,points:Number(points.val())||0,finished:finished[u.uid]||0,wins:wins[u.uid]||0,lastPlayedAt:played[u.uid]||null,lastSeenAt:u.metadata.lastRefreshTime||u.metadata.lastSignInTime||null,device:devices[u.uid]||null};
  }));
  return {users,pageToken:page.pageToken||null};
 }
 if(action==='tables'){
  const ledger=await creditStore.recentLedger();
  const userAudit=(await db.ref('adminUserAudit').get()).val()||{};
  const reports=(await db.ref('problemReports').get()).val()||{};
  const rooms=(await db.ref('rooms').get()).val()||{};
  const legacy=Object.entries(rooms).filter(([code,entry])=>!ledger.tables?.[code]&&legacyTableActive(entry?.public,Date.now())).map(([code,{public:room}])=>({code,status:room.status,stake:0,targetPoints:room.targetPoints||30,players:Object.values(room.players||{}).map(p=>p.name||p.uid),createdAt:room.createdAt||null,finishedAt:room.matchResult?.at||null}));
  const now=Date.now(),tables=[],archivedTables=[...legacy.map(m=>({...m,status:'Sistema anterior'}))];
  for(const [id,m] of Object.entries(ledger.matches||{})){
   const code=m.code||Object.entries(ledger.tables||{}).find(([,value])=>value===id)?.[0]||id;
   const current=ledger.tables?.[code]===id&&adminTableCurrent(m,now);
   if(!adminTableListed(m,current,hasStartedMatch(m)))continue;
   const entry={id,code,matchNumber:m.matchNumber||1,rawStatus:m.status,closedAt:m.closedAt||null,stake:m.stake,targetPoints:m.targetPoints,players:Object.values(m.players||{}).map(p=>p.name),createdAt:m.createdAt||null,finishedAt:m.settledAt||m.refundedAt||m.closedAt||null,scores:m.session?.room?.scores||null,winnerName:Object.values(m.players||{}).find(p=>p.uid===m.winner)?.name||null,reason:m.session?.room?.matchResult?.reason||m.closeReason||null};
   if(current)tables.push({...entry,status:m.status==='waiting'?'Esperando rival':'En juego'});
   else archivedTables.push({...entry,status:m.status==='settled'?'Terminada':m.status==='refunded'?'Créditos devueltos':m.closedAt?'Cerrada':m.status==='waiting'?'Vencida':'Finalizando'});
  }
  // Per day, last 30 days: tables created by players and games finished between players or against the house.
  const daily=require('./table-stats.cjs').tableDailyStats(ledger,{now,dayOf:at=>uruguayDate(at).day});
  // People who played or finished a game, per day, without test users.
  const people=require('./table-stats.cjs').tablePlayerStats(ledger,{dayOf:at=>uruguayDate(at).day,exclude:new Set(Object.keys((await db.ref('adminConfig/testUsers').get()).val()||{}))});
  return {daily,people,tables,archivedTables:archivedTables.filter(t=>tableInList(t,now)),eventsPacked:packJson(tableEvents(ledger,now)),alerts:reservationAlerts(ledger,now),reports:Object.entries(reports).map(([id,r])=>({id,...r})).sort((a,b)=>b.at-a.at),
   audit:[...Object.values(ledger.adminAudit||{}),...Object.values(userAudit)].sort((a,b)=>b.at-a.at).slice(0,100)};
 }
 if(action==='close-table'&&!validKey(data.code))throw new HttpsError('invalid-argument','Mesa inválida.');
 const tableLedger=action==='close-table'?await creditStore.readLedger():null;
 if(action==='close-table'&&!tableLedger.tables?.[String(data.code)]){
  let failure;const result=await loadedTransaction(db.ref(),root=>{failure=null;if(!root)return undefined;try{return closeLegacyTable(root,{...data,actor,now:Date.now()});}catch(error){failure=error.message;return undefined;}});
  if(!result.committed)throw new HttpsError('failed-precondition',failure||'No se pudo cerrar la mesa.');
  return {ok:true};
 }
 if(action==='close-table'){
  const id=tableLedger.tables?.[data.code];
  const live=id&&tableLedger.matches?.[id]?.live==='cloudflare';
  if(live){
   let outcome;
   try{outcome=await closeLiveTable({code:data.code,actor,requestId:data.requestId,reason:data.reason,secret:liveInternalSecret.value()});}
   catch(error){throw new HttpsError('unavailable',error.message);}
   if(outcome.closed)return {ok:true};
  }
 }
 if(['credits','close-table'].includes(action)){
  if(action==='credits'){if(!validKey(data.uid))throw new HttpsError('invalid-argument','Usuario inválido.');await getAuth().getUser(data.uid);}
  const ledger=await mutate(current=>adminLedgerChange(current,{...data,actor,now:Date.now()}),true);
  if(action==='close-table')await publish(ledger,data.code);
  return {ok:true};
 }
 if(action==='rename'){
  if(!validKey(data.uid)||!validKey(data.requestId)||typeof data.name!=='string'||!/^[A-Za-zÁÉÍÓÚÜÑáéíóúüñ0-9._-]{1,18}$/.test(data.name)||typeof data.reason!=='string'||data.reason.trim().length<3||data.reason.length>200)throw new HttpsError('invalid-argument','Nombre o motivo inválido.');
  await getAuth().getUser(data.uid);
  // Only the paths involved are read and written (never the whole database).
  const receipt=(await db.ref('adminUserAudit/'+data.requestId).get()).val();
  if(receipt){if(receipt.actor!==actor||receipt.uid!==data.uid||receipt.after!==data.name)throw new HttpsError('failed-precondition','Solicitud reutilizada.');return {ok:true};}
  const access=(await db.ref('userAccess/'+data.uid).get()).val();
  if(access?.deleting||access?.deletedAt)throw new HttpsError('failed-precondition','La cuenta está siendo eliminada.');
  const key=data.name.toLowerCase().replaceAll('.','%2E');
  // The new name is claimed atomically; another owner keeps it.
  const claim=await loadedTransaction(db.ref('usernames/'+key),owner=>owner&&owner!==data.uid?undefined:data.uid);
  if(!claim.committed)throw new HttpsError('failed-precondition','Ese nombre ya está en uso.');
  const old=(await db.ref('profiles/'+data.uid+'/name').get()).val(),updates={['profiles/'+data.uid+'/name']:data.name};
  if(typeof old==='string'&&old){const oldKey=old.toLowerCase().replaceAll('.','%2E');if(oldKey!==key&&(await db.ref('usernames/'+oldKey).get()).val()===data.uid)updates['usernames/'+oldKey]=null;}
  updates['adminUserAudit/'+data.requestId]={actor,uid:data.uid,action:'rename',before:old||null,after:data.name,reason:data.reason,at:Date.now()};
  // If the account started being deleted meanwhile, or the write fails, the claimed name is given back.
  const release=()=>db.ref('usernames/'+key).transaction(owner=>owner===data.uid&&key!==(typeof old==='string'?old.toLowerCase().replaceAll('.','%2E'):'')?null:undefined).catch(()=>{});
  const still=(await db.ref('userAccess/'+data.uid).get()).val();
  if(still?.deleting||still?.deletedAt){await release();throw new HttpsError('failed-precondition','La cuenta está siendo eliminada.');}
  try{await db.ref().update(updates);}catch(error){await release();throw error;}
  return {ok:true};
 }
 if(action==='level'){
  if(!validKey(data.uid)||!validKey(data.requestId))throw new HttpsError('invalid-argument','Usuario inválido.');
  await getAuth().getUser(data.uid);
  const access=(await db.ref('userAccess/'+data.uid).get()).val();
  if(access?.deleting||access?.deletedAt)throw new HttpsError('failed-precondition','La cuenta está siendo eliminada.');
  const receipt=(await db.ref('adminUserAudit/'+data.requestId).get()).val();
  if(receipt){if(receipt.actor!==actor||receipt.uid!==data.uid||receipt.action!=='level'||receipt.points!==data.points)throw new HttpsError('failed-precondition','Solicitud reutilizada.');return {ok:true};}
  // Only this player's level is locked; the first pass may not know the stored value yet,
  // so the "points changed meanwhile" check waits for the real one.
  let failure,record;
  const r=await db.ref('levels/'+data.uid).transaction(current=>{
   failure=null;
   try{const next=adminSetPoints({levels:{[data.uid]:current}},{...data,expected:current===null?undefined:data.expected,actor,now:Date.now()});record=next.adminUserAudit[data.requestId];return next.levels[data.uid];}
   catch(error){failure=error.message;return undefined;}
  });
  if(!r.committed)throw new HttpsError('failed-precondition',failure||'No se pudo cambiar el nivel.');
  await db.ref('adminUserAudit/'+data.requestId).set(record);return {ok:true};
 }
 if(action==='block'){
  if(!validKey(data.uid)||typeof data.disabled!=='boolean'||typeof data.reason!=='string'||data.reason.trim().length<3||data.reason.length>200||!validKey(data.requestId))throw new HttpsError('invalid-argument','Usuario o motivo inválido.');
  if(data.uid===actor||(await db.ref('administrators/'+data.uid).get()).val()===true)throw new HttpsError('failed-precondition','No podés bloquear una cuenta administradora.');
  if((await db.ref('userAccess/'+data.uid).get()).val()?.deleting)throw new HttpsError('failed-precondition','La cuenta está siendo eliminada.');
  const updateAccess=async blocked=>{const changed=await db.ref('userAccess/'+data.uid).transaction(current=>current?.deleting||current?.deletedAt?undefined:{...current,blocked});if(!changed.committed)throw new HttpsError('failed-precondition','La cuenta está siendo eliminada.');};
  if(data.disabled)await updateAccess(true);
  await getAuth().updateUser(data.uid,{disabled:data.disabled});
  if(!data.disabled)await updateAccess(false);
  if(data.disabled)await getAuth().revokeRefreshTokens(data.uid);
  await db.ref('adminUserAudit/'+data.requestId).set({actor,uid:data.uid,action:'block',after:data.disabled,reason:data.reason,at:Date.now()});return {ok:true};
 }
 throw new HttpsError('invalid-argument','Acción inválida.');
});

const {uruguayDate,activityUpdates,activitySummary,requestPlatform,PLATFORMS,onlineUids,higherPeak}=require('./activity-service.cjs');
// The most players connected at once, per day and the all-time record, with and without
// test accounts. Checked at most every 30 seconds per server instance.
let lastPeakCheck=0;
async function recordConcurrentPeak(now){
 if(now-lastPeakCheck<30000)return;lastPeakCheck=now;
 const [presence,tests]=await Promise.all([db.ref('adminMetrics/presence').get(),db.ref('adminConfig/testUsers').get()]);
 const online=onlineUids(presence.val()||{},now),testSet=new Set(Object.keys(tests.val()||{}));
 const counts={all:online.length,real:online.filter(uid=>!testSet.has(uid)).length},day=uruguayDate(now).day;
 await Promise.all(Object.entries(counts).flatMap(([key,count])=>[
  db.ref('adminMetrics/days/'+day+'/concurrent/'+key).transaction(current=>higherPeak(current,count,now)),
  db.ref('adminMetrics/concurrentRecord/'+key).transaction(current=>higherPeak(current,count,now))]));
}
exports.playerActivity=onCall({...options,maxInstances:3},async request=>{
 const user=await identity(request);await rateLimit(user.uid,10,'activity');
 const now=Date.now();let updates;
 try{updates=activityUpdates({uid:user.uid,sessionId:request.data?.sessionId,visible:request.data?.visible,platform:PLATFORMS.includes(request.data?.platform)?request.data.platform:requestPlatform({origin:request.rawRequest?.headers?.origin,userAgent:request.rawRequest?.headers?.['user-agent']}),appVersion:request.data?.appVersion,now});}catch(e){throw new HttpsError('invalid-argument',e.message);}
 await db.ref('adminMetrics').update(updates);
 await db.ref('adminMetrics/startedAt').transaction(current=>current||now);
 // The visit that opened this page belongs to this player (only an unclaimed, recent one).
 const testUser=(await db.ref('adminConfig/testUsers/'+user.uid).get()).val()===true;
 await recordConcurrentPeak(now).catch(error=>console.error('concurrent peak',error));
 const visit=visitClaimPath(request.data);
 if(visit){
  const entry=db.ref(visit),record=(await entry.get()).val();
  if(Number.isFinite(record?.at)&&now-record.at<12*3600000&&!record.uid){
   await entry.child('uid').transaction(current=>current||user.uid);
   // A test account's visit moves to the test counters.
   if(testUser&&!record.test)await db.ref('adminMetrics').update({...moveVisitUpdates(record,true,ServerValue.increment),[visit.slice('adminMetrics/'.length)+'/test']:true});
  }
 }
 // The page marks its device as a test device, so later visits count apart too.
 return {ok:true,testDevice:testUser};
});
// Anonymous visit counters for the admin panel. No login and no stored
// identifiers; a per-instance limit keeps one address from inflating them.
const {visitUpdates,visitSummary,guestDays,userDays,visitRecord,visitRange,visitorsInRange,visitClaimPath,deviceFacts,dedupeVisit,rememberDevice,VISIT_DAYS,robotDevice,inRanges}=require('./visit-service.cjs');
// Google's address list, read at most once a day per server; without it only the known robot devices are caught.
let googleRanges={at:0,prefixes:[]};
async function googleAddresses(now){
 if(now-googleRanges.at<86400000)return googleRanges.prefixes;
 googleRanges.at=now;
 try{const r=await fetch('https://www.gstatic.com/ipranges/goog.json',{signal:AbortSignal.timeout(3000)});const j=await r.json();googleRanges.prefixes=(j.prefixes||[]).map(p=>p.ipv4Prefix||p.ipv6Prefix).filter(Boolean);}
 catch(error){console.error('google ranges',error.message);googleRanges.at=now-86400000+600000;}
 return googleRanges.prefixes;
}
const {moveVisitUpdates,moveVisitsUpdates,mergeVisitCounters,withoutTestActivity}=require('./test-data.cjs');
const {usageUpdates,mergeUsage,usageSummary}=require('./usage-service.cjs');
const visitLimits=new Map(),visitDevices=new Map();
exports.siteVisit=onCall({region:'us-central1',maxInstances:3,timeoutSeconds:10,cors:true},async request=>{
 const now=Date.now(),ip=String(request.rawRequest?.ip||'');
 const recent=(visitLimits.get(ip)||[]).filter(at=>now-at<60000);
 if(recent.length>=20)throw new HttpsError('resource-exhausted','Demasiadas visitas.');
 recent.push(now);visitLimits.set(ip,recent);
 if(visitLimits.size>5000)for(const [key,list] of visitLimits)if(list.every(at=>now-at>=60000))visitLimits.delete(key);
 const {day}=uruguayDate(now),data={...(request.data||{})},agent=request.rawRequest?.headers?.['user-agent'];
 const facts=deviceFacts(agent),key=[ip,data.platform,facts.os,facts.model,facts.browser].join('|');
 const repeat=dedupeVisit({seen:visitDevices,key,day,page:data.page,now});
 if(repeat.duplicateOf)return {ok:true,id:repeat.duplicateOf,day,duplicate:true};
 if(repeat.known)data.first=false;
 let updates;
 try{updates=visitUpdates({...data,now,increment:ServerValue.increment});}catch(e){throw new HttpsError('invalid-argument',e.message);}
 const record=visitRecord({...data,now,userAgent:agent});
 // Visits from Google's own addresses (its test robots) count with the test visits.
 if(!record.test&&inRanges(ip,await googleAddresses(now))){record.test=true;record.robot=true;}
 const entry=db.ref('adminMetrics/visitLog/'+day).push();
 rememberDevice({seen:visitDevices,key,day,page:data.page,now,id:entry.key});
 // Devices flagged as test devices count apart from the real visits.
 await Promise.all([db.ref(record.test?'adminMetrics/visitsTest':'adminMetrics/visits').update(updates),entry.set(record)]);
 // The page hands this id to the player's first signal after signing in.
 return {ok:true,id:entry.key,day};
});
// A visitor chose "Jugar sin cuenta": the page marks its own visit (recent, not yet a guest one).
const guestLimits=new Map();
exports.guestVisit=onCall({region:'us-central1',maxInstances:3,timeoutSeconds:10,cors:true},async request=>{
 const now=Date.now(),ip=String(request.rawRequest?.ip||'');
 const recent=(guestLimits.get(ip)||[]).filter(at=>now-at<60000);
 if(recent.length>=20)throw new HttpsError('resource-exhausted','Demasiadas visitas.');
 recent.push(now);guestLimits.set(ip,recent);
 if(guestLimits.size>5000)for(const [key,list] of guestLimits)if(list.every(at=>now-at>=60000))guestLimits.delete(key);
 const path=visitClaimPath(request.data);
 if(!path)throw new HttpsError('invalid-argument','Visita inválida.');
 const entry=db.ref(path),record=(await entry.get()).val();
 if(!Number.isFinite(record?.at)||now-record.at>12*3600000||record.guest===true)return {ok:false};
 await entry.update({guest:true,...(request.data?.first===true?{guestFirst:true}:{})});
 return {ok:true};
});
// What was used in the scorer and the learning section, and what came after a first landing.
const usageLimits=new Map();
exports.siteUsage=onCall({region:'us-central1',maxInstances:3,timeoutSeconds:10,cors:true},async request=>{
 const now=Date.now(),ip=String(request.rawRequest?.ip||'');
 const recent=(usageLimits.get(ip)||[]).filter(at=>now-at<60000);
 if(recent.length>=40)throw new HttpsError('resource-exhausted','Demasiados registros.');
 recent.push(now);usageLimits.set(ip,recent);
 if(usageLimits.size>5000)for(const [key,list] of usageLimits)if(list.every(at=>now-at>=60000))usageLimits.delete(key);
 const data=request.data||{};let updates;
 try{updates=usageUpdates({...data,now,increment:ServerValue.increment});}catch(e){throw new HttpsError('invalid-argument',e.message);}
 // Test devices and Google's own addresses (its test robots) count apart, like their visits.
 const test=data.test===true||inRanges(ip,await googleAddresses(now));
 await db.ref(test?'adminMetrics/usageTest':'adminMetrics/usage').update(updates);
 return {ok:true};
});
// Time spent: a tick at start and every 30 seconds while the page is on screen.
const sessionLimits=new Map();
exports.siteSession=onCall({region:'us-central1',maxInstances:3,timeoutSeconds:10,cors:true},async request=>{
 const now=Date.now(),ip=String(request.rawRequest?.ip||'');
 const recent=(sessionLimits.get(ip)||[]).filter(at=>now-at<60000);
 if(recent.length>=30)throw new HttpsError('resource-exhausted','Demasiados registros.');
 recent.push(now);sessionLimits.set(ip,recent);
 if(sessionLimits.size>5000)for(const [key,list] of sessionLimits)if(list.every(at=>now-at>=60000))sessionLimits.delete(key);
 const data=request.data||{};let updates;
 try{updates=require('./session-service.cjs').sessionUpdates({...data,now,increment:ServerValue.increment});}catch(e){throw new HttpsError('invalid-argument',e.message);}
 const test=data.test===true||inRanges(ip,await googleAddresses(now));
 await db.ref(test?'sessionLogTest':'sessionLog').update(updates);
 return {ok:true};
});
// Views and taps of each ad (the lobby banner and the ad wall of the Lobby Virtual). See ad-stats.cjs.
const adEventLimits=new Map();
exports.adEvent=onCall({region:'us-central1',maxInstances:3,timeoutSeconds:10,cors:true},async request=>{
 const now=Date.now(),ip=String(request.rawRequest?.ip||'');
 const recent=(adEventLimits.get(ip)||[]).filter(at=>now-at<60000);
 if(recent.length>=30)throw new HttpsError('resource-exhausted','Demasiados registros.');
 recent.push(now);adEventLimits.set(ip,recent);
 if(adEventLimits.size>5000)for(const [key,list] of adEventLimits)if(list.every(at=>now-at>=60000))adEventLimits.delete(key);
 const data=request.data||{};let updates;
 try{updates=require('./ad-stats.cjs').adEventUpdates({events:data.events,now,increment:ServerValue.increment});}catch(e){throw new HttpsError('invalid-argument',e.message);}
 const test=data.test===true||inRanges(ip,await googleAddresses(now));
 await db.ref(test?'adsStatsTest/daily':'adsStats/daily').update(updates);
 return {ok:true};
});
// The images of each day (divisionales and who won the most yesterday), kept at the hour chosen in the panel and, only
// when the panel says so, published as Instagram stories. One failing does not stop the other.
exports.divisionPostDaily=onSchedule({schedule:'0,30 * * * *',timeZone:'America/Montevideo',region:'us-central1',maxInstances:1,memory:'1GiB',timeoutSeconds:300,secrets:[instagramToken]},async()=>{
 const {DIVISION,dailyTick}=require('./division-post.cjs'),{storyTick}=require('./division-publish.cjs'),now=Date.now();
 for(const kind of [DIVISION,require('./wins-post.cjs').WINS]){
  try{await dailyTick(db,now,kind);}catch(e){console.error('Daily post not kept',kind.store,e.message);}
  try{await storyTick(db,storyEnv(),now,kind);}catch(e){console.error('Daily story failed',kind.store,e.message);}
 }
});
// "La remontada del día": at its hour, the video of the best comeback of the day before is made and, only when the panel
// says so, published as a story. It has its own function because it needs a bigger machine for a few minutes.
const comebackMachine={region:'us-central1',maxInstances:1,cpu:4,memory:'4GiB',concurrency:1};
exports.comebackDaily=onSchedule({...comebackMachine,schedule:'0,30 * * * *',timeZone:'America/Montevideo',timeoutSeconds:1500,secrets:[instagramToken]},async()=>{
 const {dailyTick}=require('./division-post.cjs'),{storyTick}=require('./division-publish.cjs'),{COMEBACK}=require('./comeback-post.cjs'),now=Date.now();
 try{await dailyTick(db,now,COMEBACK);}catch(e){console.error('Comeback not chosen',e.message);}
 try{await storyTick(db,storyEnv(),now,COMEBACK);}catch(e){console.error('Comeback story failed',e.message);}
});
// For the Redes tab: see the video (of today or of a kept day) and publish it now.
exports.comebackStudio=onCall({...comebackMachine,timeoutSeconds:900,secrets:[instagramToken]},async request=>{
 await adminIdentity(request);
 const {action,day}=request.data||{},{COMEBACK}=require('./comeback-post.cjs'),posts=require('./division-post.cjs'),now=Date.now();
 if(action==='video'){
  const post=/^\d{4}-\d\d-\d\d$/.test(day||'')?(await db.ref(COMEBACK.store+'/'+day).get()).val():await COMEBACK.current(db,await posts.readConfig(db,COMEBACK),now);
  if(!post?.rows?.length)throw new HttpsError('failed-precondition',COMEBACK.empty);
  try{return {mp4:(await COMEBACK.video(db,post)).toString('base64')};}catch(e){console.error('Comeback video failed',e.message);throw new HttpsError('internal','No se pudo armar el video.');}
 }
 if(action==='publish'){
  const {publishNow,StoryError}=require('./division-publish.cjs');
  try{await publishNow(db,storyEnv(),now,COMEBACK);}catch(e){if(e instanceof StoryError)throw new HttpsError('failed-precondition',e.message);throw e;}
  return posts.panelData(db,Date.now(),COMEBACK);
 }
 throw new HttpsError('invalid-argument','Acción inválida.');
});
exports.divisionPostImage=require('firebase-functions/v2/https').onRequest({region:'us-central1',maxInstances:2,timeoutSeconds:20},(req,res)=>require('./division-publish.cjs').serveImage(db,req,res));
exports.activityCleanup=onSchedule({schedule:'every day 04:00',timeZone:'America/Montevideo',region:'us-central1',maxInstances:1},async()=>{
 const now=Date.now();
 // Table invitations and their answers older than a day are not useful anymore.
 for(const root of ['tableInvites','tableInviteReplies']){const all=(await db.ref(root).get()).val()||{},gone={};for(const [uid,list] of Object.entries(all))for(const [id,v] of Object.entries(list||{}))if(!(now-(v?.at||0)<86400000))gone[root+'/'+uid+'/'+id]=null;if(Object.keys(gone).length)await db.ref().update(gone);}
 // Session times are kept for SESSION_DAYS.
 {const {SESSION_DAYS}=require('./session-service.cjs'),cut=uruguayDate(now-(SESSION_DAYS-1)*86400000).day;for(const root of ['sessionLog','sessionLogTest']){const old=(await db.ref(root).orderByKey().endBefore(cut).get()).val()||{},gone={};for(const day of Object.keys(old))gone[root+'/'+day]=null;if(Object.keys(gone).length)await db.ref().update(gone);}}
 // Ad views and taps are kept for STATS_DAYS.
 {const {STATS_DAYS}=require('./ad-stats.cjs'),cut=uruguayDate(now-(STATS_DAYS-1)*86400000).day;for(const root of ['adsStats/daily','adsStatsTest/daily']){const old=(await db.ref(root).orderByKey().endBefore(cut).get()).val()||{},gone={};for(const day of Object.keys(old))gone[root+'/'+day]=null;if(Object.keys(gone).length)await db.ref().update(gone);}}
 // Hand-by-hand game records are kept for HAND_LOG_DAYS. The days are removed by name (no need to download them):
 // the 30 days before the oldest one kept.
 {const {HAND_LOG_DAYS}=require('./hand-log.cjs'),gone={};for(let i=HAND_LOG_DAYS;i<HAND_LOG_DAYS+30;i++){const day=uruguayDate(now-i*86400000).day;gone['handLog/'+day]=null;gone['handIndex/'+day]=null;}await db.ref().update(gone);}
 // Chat copies are kept for CHAT_LOG_DAYS.
 {const old=(await db.ref('chatLog').orderByKey().endBefore(chatDay(now-(CHAT_LOG_DAYS-1)*86400000)).get()).val()||{},gone={};for(const day of Object.keys(old))gone['chatLog/'+day]=null;if(Object.keys(gone).length)await db.ref().update(gone);}
 await db.ref('adminMetrics').transaction(metrics=>{
  if(!metrics)return undefined;
  // Visits from the robots' known device that never signed in move to the test counters.
  const robots=[];
  for(const [day,list] of Object.entries(metrics.visitLog||{}))for(const r of Object.values(list||{}))if(r&&!r.test&&!r.uid&&Number.isFinite(r.at)&&robotDevice(r)){robots.push({...r});r.test=true;r.robot=true;}
  if(robots.length){const moves=moveVisitsUpdates(robots,true,n=>n);for(const [path,n] of Object.entries(moves)){const keys=path.split('/');let node=metrics;for(const k of keys.slice(0,-1))node=node[k]??={};const last=keys.at(-1);node[last]=Math.max(0,(Number(node[last])||0)+n);}}
  // Daily activity, counters and visit details are kept for VISIT_DAYS.
  const visitCutoff=uruguayDate(now-(VISIT_DAYS-1)*86400000).day;
  for(const key of ['days','visits','visitsTest','visitLog','usage','usageTest'])for(const day of Object.keys(metrics[key]||{}))if(day<visitCutoff)delete metrics[key][day];
  for(const [uid,sessions] of Object.entries(metrics.presence||{})){
   for(const [id,session] of Object.entries(sessions))if(now-session.at>=90000)delete sessions[id];
   if(!Object.keys(sessions).length)delete metrics.presence[uid];
  }
  return metrics;
 });
});

exports.playerConsole=onCall(options,async request=>{
 const user=await identity(request);await rateLimit(user.uid,20,'player-console');
 const data=request.data||{};
 if(data.action==='history')return personalHistory(await creditStore.playerLedger(user.uid),user.uid);
 if(data.action==='report'){
  if(typeof data.message!=='string'||data.message.trim().length<5||data.message.length>1000||!validKey(data.requestId))throw new HttpsError('invalid-argument','Escribí un mensaje de entre 5 y 1000 caracteres.');
  let match=null;
  if(data.matchId){
   if(!validKey(data.matchId))throw new HttpsError('invalid-argument','Partida inválida.');
   match=(await creditStore.playerLedger(user.uid)).matches?.[data.matchId]??null;
   if(!match||!Object.values(match.players||{}).some(p=>p.uid===user.uid))throw new HttpsError('permission-denied','No pertenecés a esa partida.');
  }
  if(data.localId&&!validKey(data.localId))throw new HttpsError('invalid-argument','Identificador inválido.');
  const report={uid:user.uid,name:user.name,message:data.message.trim(),matchId:match?.id||null,code:match?.code||null,localId:!match&&data.localId?data.localId:null,mode:match?'online':data.mode==='bot'?'bot':'general',at:Date.now()};
  const r=await db.ref('problemReports/'+user.uid+'_'+data.requestId).transaction(old=>old||report);
  if(r.committed&&r.snapshot.val()?.at===report.at)await alertAdmin('Reporte de '+(user.name||'un jugador'),report.message,{kind:'report'});
  return {ok:!!r.snapshot.val()};
 }
 throw new HttpsError('invalid-argument','Acción inválida.');
});
const {onValueWritten,onValueCreated}=require('firebase-functions/v2/database');
const {CHAT_LOG_DAYS,chatDay,chatLogRecord,chatLogList}=require('./chat-log.cjs');
// A new player: the first time an account saves its username.
// Tables kept in the database (older app versions) write chat there; a typed message is copied for the admin panel.
exports.chatLogCopy=onValueCreated({ref:'/rooms/{code}/public/chatMessages/{id}',region:'us-central1',maxInstances:2},async event=>{
 const message=event.data.val(),code=event.params.code;if(!message||typeof message.sender!=='string')return;
 // Clients can no longer write legacy rooms; still, only a real seat's message is logged,
 // under that seat's uid, and never with a date outside the log's window.
 if(!['player1','player2','player3','player4'].includes(message.sender))return;
 const room=(await db.ref('rooms/'+code+'/public').get()).val()||{},seat=room.players?.[message.sender]||{};
 if(!validKey(seat.uid))return;
 const now=Date.now(),at=Number.isFinite(message.at)&&message.at<=now+60000&&message.at>now-86400000?message.at:now;
 const record=chatLogRecord({at,code,uid:seat.uid,name:seat.name,text:message.text,mode:room.mode,id:event.params.id});
 if(record)await db.ref(record.path).set(record.value);
});
exports.newPlayerAlert=onValueCreated({ref:'/profiles/{uid}/name',region:'us-central1',maxInstances:2},async event=>{
 const name=event.data.val();if(typeof name!=='string'||!name)return;
 await alertAdmin('Nuevo jugador registrado',name+' se registró en Truco Uruguayo.',{kind:'signup'});
});
// Independent of creditEconomy: a deletion cannot erase its own evidence.
exports.creditAccountingAudit=onValueWritten({ref:'/creditEconomy',region:'us-central1',maxInstances:2},async event=>{
 const before=event.data.before.val()||{},after=event.data.after.val()||{};
 const changes=[];
 for(const uid of new Set([...Object.keys(before.wallets||{}),...Object.keys(after.wallets||{})])){
  const a=before.wallets?.[uid]||null,b=after.wallets?.[uid]||null;
  if(JSON.stringify(a)!==JSON.stringify(b)&&!(await db.ref('userAccess/'+uid+'/deletedAt').get()).exists())changes.push({uid,before:a,after:b});
 }
 const matches=[];
 for(const id of new Set([...Object.keys(before.matches||{}),...Object.keys(after.matches||{})])){
  const a=before.matches?.[id],b=after.matches?.[id];
  if(a?.status!==b?.status||(!a)!==(!b))matches.push({id,code:b?.code||a?.code||null,before:a?.status||null,after:b?.status||null});
 }
 if(!changes.length&&!matches.length)return;
 const deletedWallets=changes.filter(c=>c.before&&!c.after).length;
 const deletedMatches=matches.filter(c=>c.before&&!c.after).length;
 const entry={at:Date.parse(event.time)||Date.now(),changes,matches,deletedWallets,deletedMatches};
 if(deletedWallets||deletedMatches)console.error('Accounting deletion detected',{eventId:event.id,deletedWallets,deletedMatches});
 const key=crypto.createHash('sha256').update(event.id).digest('hex');
 await db.ref('creditAccountingAudit/'+key).set(entry);
});
exports.creditWalletHistory=onValueWritten({ref:'/creditEconomy/wallets/{uid}',region:'us-central1',maxInstances:2},async event=>{
 const before=event.data.before.val(),after=event.data.after.val();if(!after)return;
 const uid=event.params.uid,at=Date.parse(event.time)||Date.now();
 if((await db.ref('userAccess/'+uid).get()).val()?.deletedAt)return;
 const balance=Math.max(Number(before?.balance)||0,Number(after.balance)||0);
 await db.ref('creditEconomy/peaks/'+uid).transaction(old=>({balance:Math.max(old?.balance||0,balance),startedAt:Math.min(old?.startedAt||at,at)}));
 if(before?.balance===after.balance&&before?.locked===after.locked)return;
 const key=crypto.createHash('sha256').update(event.id).digest('hex');
 await db.ref('creditEconomy/walletMovements/'+uid+'/'+key).set({at,before:before?.balance||0,after:after.balance,reservedBefore:before?.locked||0,reservedAfter:after.locked});
});

// ---- Private tournaments (tournament.cjs): paid with Mercado Pago, played on tournament tables. ----
const mercadoPagoToken=defineSecret('MERCADOPAGO_ACCESS_TOKEN');
const {onRequest}=require('firebase-functions/v2/https');
const tournaments=require('./tournament.cjs').createTournamentService({db:sdkDb,mpToken:()=>mercadoPagoToken.value(),liveSecret:()=>liveInternalSecret.value(),push:pushToPlayer,
 webhookUrl:'https://us-central1-truco-6553d.cloudfunctions.net/mercadoPagoWebhook'});
const tournamentOptions={region:'us-central1',maxInstances:3,timeoutSeconds:60,secrets:[liveInternalSecret,mercadoPagoToken]};
const asHttps=error=>error instanceof HttpsError?error:new HttpsError(error?.code==='invalid-argument'?'invalid-argument':'failed-precondition',error?.message||'No se pudo completar.');
// The player: sign up (free) or start the payment of the entry; leave a free tournament.
exports.tournamentPlayer=onCall(tournamentOptions,async request=>{
 const user=await identity(request),data=request.data||{};
 // «Jugar» in a torneo relámpago: look for a game (repeated every 20 s while looking) or stop looking.
 if(data.action==='seek'||data.action==='stop-seek'){
  await rateLimit(user.uid,20,'flash');
  try{return data.action==='seek'?await tournaments.seekFlash(user,data.tid):await tournaments.stopSeeking(user,data.tid);}catch(error){throw asHttps(error);}
 }
 await rateLimit(user.uid,10,'tournament');
 if(data.action==='pay'){try{return await tournaments.startPayment(user,{tid:data.tid});}catch(error){throw asHttps(error);}}
 if(['hold','accept','refuse'].includes(data.action)){try{return await tournaments.seat(user,data.tid,data.action);}catch(error){throw asHttps(error);}}
 if(data.action==='leave'){try{return await tournaments.leave(user,data.tid);}catch(error){throw asHttps(error);}}
 if(data.action==='nudge'){try{return await tournaments.nudge(user,{tid:data.tid,code:data.code});}catch(error){throw asHttps(error);}}
 throw new HttpsError('invalid-argument','Acción inválida.');
});
// Mercado Pago's notices (webhook or IPN). Always answered 200 so it does not retry forever; the payment is read from Mercado Pago.
exports.mercadoPagoWebhook=onRequest({region:'us-central1',maxInstances:5,timeoutSeconds:30,secrets:[mercadoPagoToken]},async(req,res)=>{
 const q=req.query||{},body=typeof req.body==='object'&&req.body?req.body:{};
 const type=q.type||q.topic||body.type||body.topic;
 const id=q['data.id']||body.data?.id||(type==='payment'?q.id:null);
 if(type==='payment'&&id){try{const ad=await ads.paymentNotice(String(id));if(ad.ignored)await tournaments.paymentNotice(String(id));}catch(error){console.error('mercadopago notice',id,error);res.status(500).send('retry');return;}}
 res.status(200).send('ok');
});
// Every minute: tournaments that reach their hour start, and pending tables are retried.
exports.tournamentClock=onSchedule({schedule:'every 1 minutes',region:'us-central1',maxInstances:1,secrets:[liveInternalSecret,mercadoPagoToken]},()=>tournaments.clock());
// A match result from the table server moves the bracket on.
exports.tournamentResult=onValueCreated({ref:'/tournamentResults/{tid}/{key}',region:'us-central1',maxInstances:2,secrets:[liveInternalSecret,mercadoPagoToken]},event=>tournaments.step(event.params.tid));
// ---- Advertising (ads.cjs), first stage: only for the people added in the admin and the administrators. ----
// Registered players for the ads page: accounts signed in with Google, Apple or a password, without the test ones.
async function countRegistered(test){let count=0,token;do{const page=await getAuth().listUsers(1000,token);count+=page.users.filter(u=>!test.has(u.uid)&&u.providerData.some(p=>['google.com','apple.com','password'].includes(p.providerId))).length;token=page.pageToken;}while(token);return count;}
const ads=require('./ads.cjs').createAdsService({db:sdkDb,mpToken:()=>mercadoPagoToken.value(),dayOf:now=>uruguayDate(now).day,countRegistered,
 webhookUrl:'https://us-central1-truco-6553d.cloudfunctions.net/mercadoPagoWebhook'});
const adsOptions={region:'us-central1',maxInstances:3,timeoutSeconds:60,secrets:[mercadoPagoToken]};
// The publicidad.html page: places, prices and numbers; a business's request (pay now or be contacted); my requests.
exports.adsPlayer=onCall(adsOptions,async request=>{
 const user=await identity(request),data=request.data||{};
 await rateLimit(user.uid,20,'ads');
 try{
  if(data.action==='info')return await ads.info(user);
  if(data.action==='mine')return await ads.mine(user);
  if(data.action==='request')return await ads.request(user,data.request||{});
 }catch(error){throw asHttps(error);}
 throw new HttpsError('invalid-argument','Acción inválida.');
});
// The administrator panel's Publicidad tab.
exports.adminAds=onCall(adsOptions,async request=>{
 await adminIdentity(request);
 const data=request.data||{},id=typeof data.id==='string'&&/^[A-Za-z0-9_-]{1,40}$/.test(data.id)?data.id:null;
 try{
  if(data.action==='list')return await ads.adminList();
  if(data.action==='access'){await ads.setAccess({username:data.username,uid:data.uid},data.add!==false);return {ok:true};}
  if(data.action==='lobbyAd')return await ads.saveLobbyAd(id,data.ad||{});
  if(data.action==='lobbyAdRemove'){await ads.removeLobbyAd(id);return {ok:true};}
  if(data.action==='audience'){await ads.setAudience(String(data.place||''),String(data.mode||''));return {ok:true};}
  if(data.action==='price'){await ads.setPrice(String(data.slot||''),data.price);return {ok:true};}
  if(data.action==='discount'){await ads.setDiscount(String(data.slot||''),data.percent,data.until);return {ok:true};}
  if(data.action==='unseen')return {count:await ads.unseen()};
  if(data.action==='seen'){await ads.markSeen();return {ok:true};}
  if(data.action==='takeDown'){await ads.takeDown(String(data.slot||''));return {ok:true};}
  if(!id)throw new HttpsError('invalid-argument','Pedido inválido.');
  if(data.action==='approve'){await ads.approve(id);return {ok:true};}
  if(data.action==='reject'){await ads.reject(id);return {ok:true};}
  if(data.action==='removeRequest'){await ads.removeRequest(id);return {ok:true};}
 }catch(error){throw asHttps(error);}
 throw new HttpsError('invalid-argument','Acción inválida.');
});
// The administrator panel's Notificaciones tab: audience by filters, count, test, send, history.
const pushCampaigns=require('./push-campaigns.cjs').createPushCampaigns({db:sdkDb,getAuth,getMessaging:()=>require('firebase-admin/messaging').getMessaging(),
 readLedger:()=>creditStore.recentLedger(),lastPlayed,finishedTables});
exports.adminPush=onCall({region:'us-central1',maxInstances:2,timeoutSeconds:300,memory:'1GiB',secrets:[liveInternalSecret]},async request=>{
 const uid=await adminIdentity(request);
 try{return await pushCampaigns.handle(uid,request.data||{});}
 catch(error){if(error instanceof HttpsError)throw error;throw new HttpsError('failed-precondition',error?.message||'No se pudo completar.');}
});
// The administrator panel's Torneos tab.
exports.adminTournament=onCall(tournamentOptions,async request=>{
 await adminIdentity(request);
 const data=request.data||{},tid=typeof data.tid==='string'&&/^[A-Za-z0-9_-]{1,40}$/.test(data.tid)?data.tid:null;
 try{
  if(data.action==='list')return {tournaments:await tournaments.list(),section:await tournaments.section(),now:Date.now()};
  if(data.action==='section'){await tournaments.setSectionEveryone(data.everyone===true);return {ok:true};}
  if(data.action==='viewer'){await tournaments.setViewer({username:data.username,uid:typeof data.uid==='string'?data.uid:null},data.add!==false);return {ok:true};}
  if(data.action==='save')return {id:await tournaments.save(data.tournament||{})};
  if(!tid)throw new HttpsError('invalid-argument','Torneo inválido.');
  if(data.action==='access'){await tournaments.setAccess(tid,{username:data.username,uid:data.uid},data.add!==false);return {ok:true};}
  if(data.action==='paid'){if(typeof data.uid!=='string')throw new HttpsError('invalid-argument','Jugador inválido.');await tournaments.markPaid(tid,data.uid,data.paid===true);return {ok:true};}
  if(data.action==='refund'){if(typeof data.uid!=='string')throw new HttpsError('invalid-argument','Jugador inválido.');await tournaments.refund(tid,data.uid);return {ok:true};}
  if(data.action==='start'){await tournaments.startNow(tid);return {ok:true};}
  if(data.action==='bots'){return {added:await tournaments.addBots(tid,data.count)};}
  if(data.action==='removeBot'){if(typeof data.uid!=='string')throw new HttpsError('invalid-argument','Jugador inválido.');await tournaments.removeBot(tid,data.uid);return {ok:true};}
  if(data.action==='cancel'){await tournaments.cancel(tid);return {ok:true};}
  if(data.action==='remove'){await tournaments.remove(tid);return {ok:true};}
  if(data.action==='decide'){await tournaments.decide(tid,data.key,typeof data.winner==='string'?data.winner:null);return {ok:true};}
  if(data.action==='step'){await tournaments.step(tid);return {ok:true};}
  if(data.action==='rules'){await tournaments.setRules(tid,{rules:data.rules,showRules:data.showRules===true});return {ok:true};}
  if(data.action==='daily'){await tournaments.setDaily(tid,data.on===true);return {ok:true};}
 }catch(error){throw asHttps(error);}
 throw new HttpsError('invalid-argument','Acción inválida.');
});
// The Lobby Virtual's decorations, turned on for everyone from the admin panel (barDecor/{id}: true).
const BAR_DECOR_IDS=['navidad','findeano','carnaval','nostalgia','uruguay','pizarra','lluvia','gato','vitrina','confeti','globos'];
exports.adminBarDecor=onCall({region:'us-central1',maxInstances:2,timeoutSeconds:30},async request=>{
 await adminIdentity(request);const data=request.data||{};
 if(data.action==='list')return {on:(await db.ref('barDecor').get()).val()||{}};
 if(data.action==='set'){
  if(!BAR_DECOR_IDS.includes(data.id))throw new HttpsError('invalid-argument','Decoración inválida.');
  const on=data.on===true;
  await db.ref('barDecor/'+data.id).set(on||null);
  return {on:(await db.ref('barDecor').get()).val()||{}};
 }
 throw new HttpsError('invalid-argument','Acción inválida.');
});
