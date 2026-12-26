// One Durable Object per table code. Players hold a WebSocket to it; every
// action is validated in memory and the new state is pushed to all seats.
import {DurableObject} from 'cloudflare:workers';
import tableService from '../../functions/table-service.cjs';
import {createTableEngine,CodeTakenError} from './table-engine.js';
import {createDatabase,createDevDatabase,verifyIdToken,playerIdentity,usersBlockEachOther} from './firebase.js';
import {createFirebaseBank} from './firebase-bank.js';
import {lobbyStub,bankStub} from './routing.js';
import {levelAwards,levelFor,DIAMOND_TENTHS,TABLE_MIN_TENTHS} from '../../levels.js';
import {weekKey} from './bar-core.js';
import {applyResult,cleanRules,divisionPlayers,DIVISION_LEVEL} from '../../divisions.js';
import chatLog from '../../functions/chat-log.cjs';
import handLog from '../../functions/hand-log.cjs';
import {openRefusal,busyElsewhere} from './open-tourney.js';
import botSeat from '../../functions/bot-seat.cjs';
import {inviteRefusal,createCall,answerCall,endReason,voiceDeadline,callView,iceServers} from './voice-call.js';
const {isHouseUid}=botSeat;

const {passwordHash}=tableService;
const CLEANUP_MS=30*60*1000;
// A finished game left open (no rematch, nobody closed it) is removed after this long.
const SETTLED_CLEANUP_MS=2*60*60*1000;
const ACTIONS_PER_MINUTE=120,SEATINGS_PER_MINUTE=15;
const send=(ws,message)=>{try{ws.send(JSON.stringify(message));}catch{}};

export class TableRoom extends DurableObject{
 constructor(ctx,env){
  super(ctx,env);
  this.db=env.DEV_MODE==='1'?createDevDatabase(()=>lobbyStub(env)):createDatabase(env);
  // Credits: the Bank Durable Object, or creditEconomy in Firebase (see CREDITS_BACKEND).
  // maintenance: while credits are copied, no table may move them anywhere.
  this.bank=env.CREDITS_BACKEND==='bank'?{prefetch:()=>null,apply:spec=>bankStub(env).apply(spec),playedTogether:(a,b)=>bankStub(env).playedTogether(a,b)}
   :env.CREDITS_BACKEND==='maintenance'?{prefetch:()=>null,apply:async()=>{throw new Error('Estamos actualizando los créditos. Volvé a intentar en unos minutos.');}}
   :createFirebaseBank(this.db);
  this.queue=Promise.resolve();
  this.identities=new Map();
  this.limits=new Map();
  this.code=null;this.engine=null;this.lastLobby='null';
  ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping','pong'));
  ctx.blockConcurrencyWhile(async()=>{
   const saved=await ctx.storage.get('state');
   this.voice=(await ctx.storage.get('voice'))||null;
   if(saved?.code){this.setCode(saved.code);this.engine.load(saved);this.lastLobby=saved.lastLobby||'null';this.awarded=saved.awarded||null;this.tournament=saved.tournament||null;this.handTrack=saved.handTrack||null;}
  });
 }
 setCode(code){
  if(this.code===code)return;
  this.code=code;
  this.engine=createTableEngine({code,bank:this.bank});
 }
 serial(task){const run=this.queue.then(task,task);this.queue=run.catch(()=>{});return run;}

 async fetch(request){
  const code=request.headers.get('x-table-code');
  if(!/^[A-Z2-9]{5}$/.test(code||''))return new Response('Mesa inválida.',{status:400});
  if(!this.code)this.setCode(code);
  const url=new URL(request.url);
  if(url.pathname.endsWith('/admin-close')&&request.method==='POST'){
   const body=await request.json();
   try{
    await this.serial(async()=>{await this.engine.adminClose(body);await this.commit();});
    return Response.json({ok:true});
   }catch(error){return Response.json({ok:false,error:error.message},{status:409});}
  }
  // The lobby opening a table hosted by a house player (only from inside the worker).
  if(url.pathname==='/house-create'&&request.method==='POST'){
   if(!this.env.INTERNAL_SECRET||request.headers.get('x-internal-secret')!==this.env.INTERNAL_SECRET)return new Response('No autorizado.',{status:401});
   const {uid,name,stake,targetPoints}=await request.json();
   try{
    await this.serial(async()=>{await this.engine.create({uid,name},{id:crypto.randomUUID(),stake,targetPoints,mode:'1v1',secret:null,house:true,initial:await this.bank.prefetch()});await this.commit();});
    return Response.json({ok:true});
   }catch(error){return Response.json({ok:false,error:error?.message||'error',code:error instanceof CodeTakenError||error?.message==='code-taken'?'code-taken':null},{status:409});}
  }
  // A tournament match (from the Cloud Functions): only these two may sit here; the first one in opens the table.
  if(url.pathname==='/tournament'&&request.method==='POST'){
   if(!this.env.INTERNAL_SECRET||request.headers.get('x-internal-secret')!==this.env.INTERNAL_SECRET)return new Response('No autorizado.',{status:401});
   const body=await request.json();
   return this.serial(async()=>{
    const t=this.tournament;
    if(t&&t.tid===body.tid&&t.key===body.key)return Response.json({ok:true});
    const m=this.engine.match;
    if(t&&!t.reported||m&&!this.engine.isFinished()&&m.status!=='settled')return Response.json({ok:false,code:'code-taken'},{status:409});
    const players=(body.players||[]).slice(0,2).map(p=>({uid:String(p?.uid||''),name:String(p?.name||'').slice(0,40)}));
    if(players.length!==2||players.some(p=>!p.uid)||!/^[A-Za-z0-9_-]{1,40}$/.test(String(body.tid||''))||!/^(r\d+m\d+|g\d+m\d+|f\d{1,6})$/.test(String(body.key||'')))return Response.json({ok:false,error:'Datos inválidos.'},{status:400});
    this.tournament={tid:body.tid,key:body.key,name:String(body.name||'').slice(0,60),players,targetPoints:[10,20,30,40,50,60].includes(body.targetPoints)?body.targetPoints:30,deadline:Number(body.deadline)||Date.now()+600000,result:null,reported:false};
    if(m)this.engine.load(null);
    await this.commit();return Response.json({ok:true});
   });
  }
  if(request.headers.get('upgrade')!=='websocket')return new Response('Se esperaba WebSocket.',{status:426});
  const pair=new WebSocketPair();
  this.ctx.acceptWebSocket(pair[1]);
  pair[1].serializeAttachment({uid:null});
  return new Response(null,{status:101,webSocket:pair[0]});
 }

 async webSocketMessage(ws,raw){
  let message;try{message=JSON.parse(raw);}catch{return;}
  if(!message||typeof message.t!=='string')return;
  const reply=(ok,payload)=>send(ws,ok?{t:'res',id:message.id,ok:true,data:payload}:{t:'res',id:message.id,ok:false,error:payload});
  try{
   const data=await this.serial(()=>this.handle(ws,message));
   reply(true,data);
  }catch(error){
   // Bank RPC errors arrive as plain errors with the same message.
   if(error instanceof CodeTakenError||error?.message==='code-taken'){send(ws,{t:'res',id:message.id,ok:false,error:'code-taken',code:'code-taken'});return;}
   reply(false,error?.message||'No pudimos procesar la jugada.');
  }
 }

 async handle(ws,message){
  const attachment=ws.deserializeAttachment()||{};
  if(message.t==='auth'){
   const user=await verifyIdToken(message.token,this.env.FIREBASE_PROJECT_ID,this.env);
   ws.serializeAttachment({uid:user.uid});
   // A non-member is about to create or join: start the profile checks now.
   if(!this.engine.playerFor(user.uid))this.identity(user.uid).catch(()=>{});
   if(this.engine.setOnline(user.uid,true))await this.commit();
   else this.sendState(ws,user.uid);
   if(this.voice?.people.some(p=>p.uid===user.uid))send(ws,{t:'voice',call:callView(this.voice)});
   return {uid:user.uid};
  }
  const uid=attachment.uid;
  if(!uid)throw new Error('Iniciá sesión con tu cuenta.');
  if(message.t==='peek'){this.sendState(ws,uid);return {room:this.publicRoom()};}
  if(message.t==='create'){
   // A tournament table is opened only by its two players (join).
   if(this.tournament){if(!this.tournament.reported)throw new CodeTakenError();this.tournament=null;}
   if(message.tournament!=null)return this.createOpenTourney(uid,message.tournament);
   this.rateLimit(uid,'seat',SEATINGS_PER_MINUTE);
   const {stake,targetPoints,visibility,password,mode='1v1'}=message,diamond=message.diamond===true&&mode==='1v1',minLevel=message.minLevel===6?6:0;
   // A table of the Diamante room: only someone at level 30 or more opens it.
   if(diamond&&!(await this.diamondPlayer(uid)))throw new Error('Las mesas del salón Diamante son solo para nivel 30 o más.');
   // A table "Nivel 6+": only someone at level 6 or more opens it.
   if(minLevel&&!(await this.levelSixPlayer(uid)))throw new Error('Las mesas «Nivel 6+» son para nivel 6 o más.');
   if(!['public','password'].includes(visibility))throw new Error('Elegí mesa pública o con clave.');
   const secret=visibility==='password'?passwordHash(password):null;
   // Profile checks and the ledger read run together; the transaction reuses the read.
   const [user,initial]=await Promise.all([this.identity(uid),this.bank.prefetch()]);
   await this.engine.create(user,{id:crypto.randomUUID(),stake,targetPoints,mode,secret,via:message.via==='bar'?'bar':null,diamond,minLevel,initial});
   this.engine.setOnline(uid,true);
   // "Contra un bot": the bot sits down in the same step, so the table is never open for someone else to join.
   if(message.bot===true&&mode==='1v1'){await this.engine.act(uid,{command:{kind:'add-bot'},requestId:null});await this.botNotebook(uid);}
   await this.commit();return this.result(uid);
  }
  if(message.t==='join'){
   this.rateLimit(uid,'seat',SEATINGS_PER_MINUTE);
   const t=this.tournament;
   // An open tournament table waiting for a rival: whoever may play the tournament sits down.
   let guest=null;
   if(t?.open&&!t.result&&t.players.length===1&&t.players[0].uid!==uid){
    await this.openCheck(uid,t.tid);
    const m=this.engine.match;
    if(!m||this.engine.isFinished()||m.status!=='waiting')throw new Error('Esta mesa del torneo ya no está esperando rival.');
    guest={uid,name:(await this.identity(uid)).name||'Jugador'};
   }
   if(t&&!t.result){
    if(!guest&&!t.players.some(p=>p.uid===uid))throw new Error('Esta mesa es de un torneo: solo pueden entrar sus dos jugadores.');
    const m=this.engine.match;
    // The first of the two to arrive opens the table and waits; the other joins it.
    if(!m||this.engine.isFinished()){
     const [user,initial]=await Promise.all([this.identity(uid),this.bank.prefetch()]);
     await this.engine.create(user,{id:crypto.randomUUID(),stake:0,targetPoints:t.targetPoints,mode:'1v1',secret:null,initial});
     this.engine.setOnline(uid,true);
     // Against a tournament bot: the bot sits down at once and the game starts.
     const rival=t.players.find(p=>p.uid!==uid);
     if(rival&&isHouseUid(rival.uid))await this.engine.act(uid,{command:{kind:'add-bot',botName:rival.name},requestId:null});
     await this.commit();return this.result(uid);
    }
   }else if(t&&!t.reported&&!this.engine.playerFor(uid))throw new Error('Esta partida del torneo ya terminó.');
   const match=this.engine.match;
   if(!match)throw new Error('La mesa ya no está disponible.');
   if(!this.engine.playerFor(uid)){
    if(match.diamond&&!(await this.diamondPlayer(uid)))throw new Error('Esta mesa es del salón Diamante: solo para nivel 30 o más.');
    if(match.minLevel&&!(await this.levelSixPlayer(uid)))throw new Error('Esta mesa es para nivel 6 o más.');
    const [user,blocked,initial,friends]=await Promise.all([this.identity(uid),this.blockedWithPlayers(uid),this.bank.prefetch(),this.friendsWithHost(uid)]);
    if(blocked)throw new Error('No pueden entrar a la misma mesa porque uno bloqueó al otro.');
    await this.engine.join(user,{password:message.password||'',team:message.team,friends,via:message.via==='bar'?'bar':null,initial});
    if(guest)t.players.push(guest);
   }
   this.engine.setOnline(uid,true);
   await this.commit();return this.result(uid);
  }
  if(message.t==='act'){
   this.rateLimit(uid,'act',ACTIONS_PER_MINUTE);
   const {command,requestId,expectedMatchId}=message;
   if(!command||typeof command.kind!=='string'||(requestId!=null&&(typeof requestId!=='string'||!/^[a-zA-Z0-9_-]{1,100}$/.test(requestId))))throw new Error('Jugada inválida.');
   if(command.kind==='move-seat'&&this.tournament)throw new Error('En el torneo los lugares ya están asignados.');
   if(command.kind==='add-bot'&&this.tournament)throw new Error('En el torneo no se pueden sumar bots desde la mesa.');
   if(command.kind==='rematch'&&this.tournament)throw new Error(this.tournament.open?'En el torneo no hay revancha: volvé al torneo y buscá otra mesa.':'En el torneo no hay revancha: el ganador pasa a la siguiente ronda.');
   if(command.kind==='rematch'&&this.engine.match){
    const people=Object.values(this.engine.match.players||{}).filter(p=>p&&!p.bot);
    for(let a=0;a<people.length;a++)for(let b=a+1;b<people.length;b++)if(await usersBlockEachOther(this.db,people[a].uid,people[b].uid))throw new Error('No pueden iniciar una revancha porque hay jugadores bloqueados.');
   }
   // A blocked account can still leave, but not play or chat.
   if(!['cancel','abandon','tick'].includes(command.kind)&&await this.isBlocked(uid))throw new Error('Tu cuenta está bloqueada.');
   // A command that changes nothing (mostly a tick from a page that thinks a timer ran out) is
   // answered without saving: Cloudflare limits rows written per day.
   const before=JSON.stringify(this.engine.snapshot());
   await this.engine.act(uid,{command,requestId,expectedMatchId});
   if(command.kind==='add-bot')await this.botNotebook(uid);
   if(command.kind==='chat')this.logChat(uid,command.text,requestId);
   if(JSON.stringify(this.engine.snapshot())===before)return this.result(uid);
   await this.commit();return this.result(uid);
  }
  if(message.t==='voice')return this.voiceMessage(ws,uid,message);
  throw new Error('Mensaje desconocido.');
 }

 // ---- Voice calls (voice-call.js): invitation, answers, hang up and the WebRTC messages between phones ----
 voiceMessage(ws,uid,message){
  const op=message.op,m=this.engine.match,call=this.voice;
  if(op==='ready'){
   // This socket can take calls (a page with microphone and WebRTC; the apps do not say so yet).
   ws.serializeAttachment({...(ws.deserializeAttachment()||{}),voice:true});
   return call?.people.some(p=>p.uid===uid)?this.voiceIce():{call:null};
  }
  if(op==='signal'){
   this.rateLimit(uid,'voice-signal',900);
   if(!call||call.status!=='active'||call.id!==message.callId)throw new Error('La llamada terminó.');
   const to=String(message.to||'');
   if(to===uid||!call.people.some(p=>p.uid===uid)||!call.people.some(p=>p.uid===to))throw new Error('Llamada inválida.');
   const text=JSON.stringify(message.data??null);if(text.length>20000)throw new Error('Mensaje de llamada muy largo.');
   for(const other of this.sockets())if(other.deserializeAttachment()?.uid===to)send(other,{t:'voice-signal',from:uid,callId:call.id,data:message.data});
   return {ok:true};
  }
  if(op==='invite'){
   this.rateLimit(uid,'voice-invite',6);
   const capable=person=>this.sockets().some(other=>{const a=other.deserializeAttachment();return a?.uid===person&&a.voice===true;});
   const refusal=inviteRefusal({match:m,finished:this.engine.isFinished(),uid,call:call?.status==='ended'?null:call,capable});
   if(refusal)throw new Error(refusal);
   return this.setVoice(createCall({match:m,uid,now:Date.now(),id:crypto.randomUUID()})).then(()=>this.voiceIce());
  }
  if(!call||call.id!==message.callId)throw new Error('Esa llamada ya terminó.');
  if(!call.people.some(p=>p.uid===uid))throw new Error('Esta llamada no es para vos.');
  if(op==='stats'){
   // How a call's audio travels (voice-call.js report): written to the worker logs to look into delays.
   this.rateLimit(uid,'voice-stats',4);
   const d=message.data&&typeof message.data==='object'?message.data:{},num=v=>Number.isFinite(Number(v))?Number(v):null,word=v=>typeof v==='string'?v.slice(0,40):null;
   console.log(JSON.stringify({voiceStats:{call:call.id,rtt:num(d.rtt),local:word(d.local),remote:word(d.remote),protocol:word(d.protocol),buffer:num(d.buffer),jitter:num(d.jitter),lost:num(d.lost),received:num(d.received),app:d.app===true,ua:typeof d.ua==='string'?d.ua.slice(0,160):null}}));
   return {ok:true};
  }
  if(op==='answer')return this.setVoice(answerCall(call,uid,message.accept===true,Date.now())).then(()=>message.accept===true?this.voiceIce():{ok:true});
  if(op==='end')return this.setVoice({...call,status:'ended',reason:message.left===true?'left':'hangup',endedBy:uid,endedAt:Date.now()}).then(()=>({ok:true}));
  throw new Error('Mensaje desconocido.');
 }
 async voiceIce(){return {call:callView(this.voice),iceServers:await iceServers(this.env)};}
 // Saves the call, tells its people and re-arms the alarm (a ringing call times out). An ended call is told once and dropped.
 async setVoice(call){
  for(const ws of this.sockets()){const a=ws.deserializeAttachment();if(a?.uid&&call.people.some(p=>p.uid===a.uid))send(ws,{t:'voice',call:callView(call)});}
  this.voice=call.status==='ended'?null:call;
  if(this.voice)await this.ctx.storage.put('voice',this.voice);else await this.ctx.storage.delete('voice');
  await this.arm();
 }
 // Ends the call when someone left the table, it closed, nobody answered or a connection stayed down.
 async voiceCheck(){
  const call=this.voice;if(!call)return;
  const reason=endReason(call,{match:this.engine?.match,finished:!this.engine||this.engine.isFinished(),presence:this.engine?.presence,now:Date.now()});
  if(reason)await this.setVoice({...call,status:'ended',reason,endedBy:null,endedAt:Date.now()});
 }

 // A typed chat message is copied for the admin panel; a failure there never touches the table.
 logChat(uid,text,id){
  const m=this.engine.match,seat=Object.values(m?.players||{}).find(p=>p?.uid===uid);
  const record=chatLog.chatLogRecord({at:Date.now(),code:this.code,uid,name:seat?.name,text,mode:m?.mode,id});
  if(!record)return;
  const saved=this.db.put(record.path,record.value).catch(error=>console.warn('chat log',error.message));
  this.ctx.waitUntil?.(saved);
 }

 // Entry receipt: the caller gets its private hand with the room, so the table renders without another round trip.
 // The room as players see it; a tournament table says so (no rematch, back to the tournament).
 publicRoom(){const room=this.engine.publicRoom(),t=this.tournament;if(room&&t)room.tournament={name:t.name,tid:t.tid,deadline:Number(t.deadline)||null,players:(t.players||[]).map(p=>({uid:p.uid,name:p.name}))};return room;}
 // Level 30 or more (the Diamante room of the Lobby Virtual).
 async levelSixPlayer(uid){if(this.env.DEV_MODE==='1'&&/nivel6|diamante/i.test(uid))return true;try{return Number(await this.db.get('levels/'+uid+'/points'))>=TABLE_MIN_TENTHS;}catch{return false;}}
 async diamondPlayer(uid){if(this.env.DEV_MODE==='1'&&/diamante/i.test(uid))return true;try{return Number(await this.db.get('levels/'+uid+'/points'))>=DIAMOND_TENTHS;}catch{return false;}}
 result(uid){const m=this.engine.match;return {code:this.code,room:this.publicRoom(),privateHand:this.engine.handFor(uid),player1:m?.player1||null,player2:m?.player2||null};}

 // Whether an administrator blocked the account (cached a minute; a failed read never blocks anyone).
 async isBlocked(uid){
  const cached=this.blockedCache?.get(uid);if(cached&&Date.now()-cached.at<60000)return cached.blocked;
  let blocked=false;try{blocked=(await this.db.get('userAccess/'+uid+'/blocked'))===true;}catch{return cached?.blocked||false;}
  (this.blockedCache??=new Map()).set(uid,{blocked,at:Date.now()});return blocked;
 }
 identity(uid){
  const cached=this.identities.get(uid);
  if(cached&&Date.now()-cached.at<60000)return cached.promise;
  const promise=playerIdentity(this.db,uid);this.identities.set(uid,{promise,at:Date.now()});
  promise.catch(()=>this.identities.delete(uid));return promise;
 }
 // A 1 vs 1 between two people always starts with their notebook on the table (0 a 0 the first time).
 // Against a bot of the house only if they already finished a game. A failed read just skips it.
 async friendsWithHost(uid){
  const m=this.engine.match;if(!m||m.mode==='2v2'||!m.player1||m.player1===uid)return false;
  if(!isHouseUid(m.player1)&&!String(m.player1).startsWith('bot:')&&!isHouseUid(uid))return true;
  if(!this.bank.playedTogether)return false;
  try{return !!(await this.bank.playedTogether(uid,m.player1));}catch{return false;}
 }
 // A bot of the house just sat down at my table: if I already finished a game against that same bot
 // ("Bot Santi"), the game opens with our notebook, as between people (6 s, see game-referee.cjs).
 async botNotebook(uid){
  const m=this.engine.match,r=m?.session?.room,bot=m?.house&&m.players?.[m.house]?.uid;
  if(!bot||m.mode==='2v2'||m.status!=='reserved'||!r||r.introUntil||!this.bank.playedTogether)return;
  let met=false;try{met=!!(await this.bank.playedTogether(uid,bot));}catch{return;}
  if(!met||this.engine.match!==m)return;
  r.introUntil=Date.now()+6000;r.creditMatch={...(r.creditMatch||{}),friends:true};m.friends=true;
 }
 async blockedWithPlayers(uid){
  const people=Object.values(this.engine.match?.players||{}).filter(p=>p&&!p.bot);
  return (await Promise.all(people.map(p=>usersBlockEachOther(this.db,uid,p.uid)))).some(Boolean);
 }
 rateLimit(uid,bucket,limit){
  const key=uid+':'+bucket,now=Date.now(),entry=this.limits.get(key);
  if(!entry||now-entry.start>=60000){this.limits.set(key,{start:now,count:1});return;}
  if(++entry.count>limit)throw new Error('Demasiadas acciones seguidas. Esperá un momento.');
 }

 // now: the table's clock, so countdowns use the same time the deadlines were set with.
 sendState(ws,uid){send(ws,{t:'state',room:this.publicRoom(),hand:this.engine.handFor(uid),now:Date.now()});}
 sockets(){return this.ctx.getWebSockets();}

 // Persist, push the new state to every seat, refresh the lobby and re-arm the timer.
 async commit(){
  for(const ws of this.sockets()){const uid=ws.deserializeAttachment()?.uid;if(uid)this.sendState(ws,uid);}
  // The lobby gets the open table (or null) and, for the BAR, the table in play (or null).
  // A tournament table stays out of the lobby (and out of the bar's own room); its finished game is its result.
  const t=this.tournament,tm=this.engine.match;
  if(t&&!t.result&&tm?.status==='settled'&&t.players.some(p=>p.uid===tm.winner)){
   // points: each player's tantos by uid (player1 is whoever sat first, not the bracket's side a).
   const scores=tm.session?.room?.scores||null,points={};
   for(const seat of ['player1','player2'])if(tm.players?.[seat]?.uid)points[tm.players[seat].uid]=Number(scores?.[seat])||0;
   t.result={winner:tm.winner,reason:'played',scores,points,players:t.players.map(p=>({uid:p.uid,name:p.name})),at:Date.now()};
  }
  // An open tournament table closed before its game began (the host left): no result, it leaves the list.
  if(t?.open&&!t.result&&tm&&this.engine.isFinished()&&!this.tournamentStarted())t.result={winner:null,reason:'none',players:t.players.map(p=>({uid:p.uid,name:p.name})),at:Date.now()};
  if(t?.open)this.ctx.waitUntil(this.syncOpenListing());
  // A tournament table shows only in the tournament room of the BAR (its live entry says which tournament and match).
  // Before its game starts it is there too, waiting for its two players (who sat down, and until when).
  const own=this.engine.liveEntry(),lobbyRoom=t?null:this.engine.lobbyEntry();
  const live=t&&own?{...own,tournament:{tid:t.tid,key:t.key}}:t&&!t.result?this.engine.tourneyWaitEntry(t):own,entry=JSON.stringify({room:lobbyRoom,live});
  const previousLobby=this.lastLobby,lobbyChanged=entry!==previousLobby;this.lastLobby=entry;
  const m=this.engine.match,award=m?.status==='settled'&&m.id!==this.awarded?m:null;if(award)this.awarded=m.id;
  // The game hand by hand, for the admin panel (functions/hand-log.cjs); stored once it ends. A failure there never touches the table.
  let handRecord=null;
  try{const tracked=handLog.trackHands(this.handTrack||null,m);this.handTrack=tracked.track;handRecord=tracked.record;}catch(error){console.warn('hand log',error.message);}
  await this.ctx.storage.put('state',{code:this.code,lastLobby:this.lastLobby,awarded:this.awarded||null,tournament:this.tournament||null,handTrack:this.handTrack||null,...this.engine.snapshot()});
  if(handRecord)this.ctx.waitUntil(this.db.patch('',handLog.handLogUpdates(handRecord)).catch(error=>console.warn('hand log save',this.code,error.message)));
  if(award)this.ctx.waitUntil(this.awardLevels(award).catch(error=>console.error('level award failed',this.code,error)));
  if(award)this.ctx.waitUntil(this.awardDivisions(award,!!t).catch(error=>console.error('division award failed',this.code,error)));
  if(t?.result&&!t.reported)this.ctx.waitUntil(this.reportTournament());
  // If the lobby did not get it, the next commit tries again (lastLobby goes back to what the lobby has).
  if(lobbyChanged)this.ctx.waitUntil(lobbyStub(this.env).fetch('https://lobby/update',{method:'POST',body:JSON.stringify({code:this.code,room:lobbyRoom,live})}).then(r=>{if(!r.ok)throw new Error('status '+r.status);}).catch(error=>{console.error('lobby update failed',error);if(this.lastLobby===entry)this.lastLobby=previousLobby;}));
  await this.voiceCheck();
  await this.arm();
 }
 // A finished game adds level points to each winning person (once per game, see levelAwards/{id}).
 async awardLevels(m){
  const people=Object.values(m.players||{}).map(p=>p?.uid).filter(uid=>typeof uid==='string'&&!uid.startsWith('bot:')&&!uid.startsWith('house_'));
  if(!people.length)return;
  const first=await this.db.transaction('levelAwards/'+m.id,current=>current?undefined:{at:Date.now(),code:this.code});
  if(!first.committed)return;
  const levels=Object.fromEntries(await Promise.all(people.map(async uid=>[uid,Number((await this.db.get('levels/'+uid+'/points'))||0)])));
  for(const [uid,points] of Object.entries(levelAwards(m,levels)))
  {await this.db.transaction('levels/'+uid,current=>({...(current||{}),points:(Number(current?.points)||0)+points,wins:(Number(current?.wins)||0)+1,updatedAt:Date.now()}));
   // This week's wins too, for the board in the BAR (weeklyWins/{monday}/{uid}).
   await this.db.transaction('weeklyWins/'+weekKey(Date.now())+'/'+uid,current=>(Number(current)||0)+1).catch(error=>console.error('weekly win',error));}
 }
 // Divisionales: a finished online 1 vs 1 between two people of level 10 or more adds the game to each one's season
 // (once per game, see divisionAwards/{id}; the rules are in divisions.js).
 async awardDivisions(m,tournament){
  const people=divisionPlayers(m,{tournament});if(!people)return;
  // Both must be level DIVISION_LEVEL (6) or more (their level before this game's points).
  const levels=await Promise.all(people.map(async p=>levelFor(Number(await this.db.get('levels/'+p.uid+'/points'))||0).level));
  if(levels.some(level=>level<DIVISION_LEVEL))return;
  // Today's rules, for a season that starts with this game (one retry: a failed read must not lose the game).
  const read=()=>this.db.get('divisionRules'),rules=cleanRules(await read().catch(read).catch(error=>{console.error('division rules',error);return null;}));
  // And what each one chose: always 10 games, or only the needed ones.
  const plans={};for(const {uid} of people){const plan=()=>this.db.get('divisionPlan/'+uid);plans[uid]=await plan().catch(plan).catch(error=>{console.error('division plan',error);return null;});}
  const first=await this.db.transaction('divisionAwards/'+m.id,current=>current?undefined:{at:Date.now(),code:this.code});
  if(!first.committed)return;
  const now=Date.now();
  // Each one against the other: after 2 games with that person in this divisional, the game does not count for them.
  for(const {uid,won} of people){const rival=people.find(p=>p.uid!==uid).uid;await this.db.transaction('divisions/'+uid,current=>applyResult(current,won,now,rival,rules,plans[uid]));}
 }
 async arm(){
  let at=this.engine.nextDeadline();
  const voiceAt=voiceDeadline(this.voice,this.engine.presence);if(voiceAt!=null)at=Math.min(at??Infinity,Math.max(voiceAt,Date.now()+50));
  const t=this.tournament;
  if(t&&!t.result&&!this.tournamentStarted())at=Math.min(at??Infinity,t.deadline);
  if(t?.result&&!t.reported)at=Math.min(at??Infinity,Date.now()+30000);
  if(this.engine.isFinished())at=Math.min(at??Infinity,Date.now()+CLEANUP_MS);
  // A settled game nobody closed is cleaned up later too (after the rematch window).
  const settledAt=this.engine.match?.status==='settled'?this.engine.match.settledAt:null;
  if(Number.isFinite(settledAt))at=Math.min(at??Infinity,Math.max(Date.now()+60000,settledAt+SETTLED_CLEANUP_MS));
  // After failed timer steps, wait longer each time instead of retrying every 50 ms.
  if(this.tickFailures)at=Math.max(at??0,Date.now()+Math.min(60000,1000*2**Math.min(this.tickFailures,6)));
  // The same alarm again is not written again (each set counts as a row written).
  const next=at!=null&&Number.isFinite(at)?at:null;
  if(next===this.alarmAt)return;
  if(next!=null)await this.ctx.storage.setAlarm(next);else await this.ctx.storage.deleteAlarm();
  this.alarmAt=next;
 }

 async alarm(){
  // A fired alarm is gone: the next arm sets one again.
  this.alarmAt=undefined;
  await this.serial(async()=>{
   if(!this.engine)return;
   await this.voiceCheck();
   if(await this.tournamentAlarm())return;
   const m=this.engine.match,staleSettled=m?.status==='settled'&&Number.isFinite(m.settledAt)&&Date.now()-m.settledAt>=SETTLED_CLEANUP_MS;
   if((this.engine.isFinished()||staleSettled)&&!this.sockets().some(ws=>ws.deserializeAttachment()?.uid)){
    const closedAt=staleSettled?0:m?.closedAt||m?.settledAt||m?.refundedAt||0;
    if(Date.now()-closedAt>=CLEANUP_MS){
     // Always tell the lobby, even if the last notice may have been lost.
     await lobbyStub(this.env).fetch('https://lobby/update',{method:'POST',body:JSON.stringify({code:this.code,room:null,live:null})}).catch(()=>{});
     await this.ctx.storage.deleteAll();this.engine.load(null);this.lastLobby='null';return;
    }
   }
   const before=JSON.stringify(this.engine.snapshot());
   try{await this.engine.tick();this.tickFailures=0;}catch(error){this.tickFailures=(this.tickFailures||0)+1;console.error('tick failed',this.code,this.tickFailures,error);}
   if(JSON.stringify(this.engine.snapshot())!==before)await this.commit();else await this.arm();
  });
 }

 // A tournament match has begun once both sat down (the session exists).
 tournamentStarted(){const m=this.engine.match;return !!m&&['reserved','settled'].includes(m.status);}
 // Past the deadline with the game not begun: whoever is waiting at the table wins; nobody there, nobody wins.
 // Also retries a result the database did not take. Returns true when it handled the alarm.
 async tournamentAlarm(){
  const t=this.tournament;if(!t)return false;
  if(t.result){if(!t.reported){await this.reportTournament();await this.arm();return true;}return false;}
  if(this.tournamentStarted()||Date.now()<t.deadline)return false;
  const m=this.engine.match,waiting=m&&!this.engine.isFinished()&&m.status==='waiting'?m.players?.player1?.uid:null;
  if(waiting){try{await this.engine.adminClose({actor:'torneo',requestId:'t'+crypto.randomUUID().replaceAll('-',''),reason:'tournament-walkover'});}catch(error){console.error('tournament close',this.code,error);}}
  // Nobody came to a match against a tournament bot: the bot goes on.
  const bot=t.players.find(p=>isHouseUid(p.uid))?.uid||null,winner=t.open?null:t.players.some(p=>p.uid===waiting)?waiting:bot;
  t.result={winner,reason:winner?'walkover':'none',at:Date.now()};
  await this.commit();return true;
 }
 // ---- Open tournaments (open-tourney.js) ----
 // May this person open or join a table of the tournament now? Returns the tournament.
 async openCheck(uid,tid){
  const [t,everyone,viewer,tables]=await Promise.all([this.db.get('tournaments/'+tid),this.db.get('tournamentSection/everyone'),this.db.get('tournamentViewers/'+uid),this.db.get('tournamentTables/'+tid)]);
  const refusal=openRefusal({t,uid,now:Date.now(),everyone,viewer,busy:busyElsewhere(tables,uid,this.code)});
  if(refusal)throw new Error(refusal);
  return t;
 }
 // The person opens a table of an open tournament and waits there: the first one to sit down is the rival.
 async createOpenTourney(uid,tid){
  if(typeof tid!=='string'||!/^[A-Za-z0-9_-]{1,40}$/.test(tid))throw new Error('Torneo inválido.');
  if(this.engine.match&&!this.engine.isFinished())throw new CodeTakenError();
  this.rateLimit(uid,'seat',SEATINGS_PER_MINUTE);
  const t=await this.openCheck(uid,tid);
  const [user,initial]=await Promise.all([this.identity(uid),this.bank.prefetch()]);
  const targetPoints=[10,20,30,40,50,60].includes(Number(t.targetPoints))?Number(t.targetPoints):30;
  this.tournament={tid,key:'o'+Date.now().toString(36)+this.code,name:String(t.name||'').slice(0,60),players:[{uid,name:user.name||'Jugador'}],open:true,
   targetPoints,deadline:Number(t.closesAt),openedAt:Date.now(),result:null,reported:false};
  await this.engine.create(user,{id:crypto.randomUUID(),stake:0,targetPoints,mode:'1v1',secret:null,initial});
  this.engine.setOnline(uid,true);
  await this.commit();return this.result(uid);
 }
 // tournamentTables/{tid}/{code}: written only when it changes (null removes it).
 async syncOpenListing(){
  const t=this.tournament;if(!t?.open)return;
  const entry=this.engine.openListing(t),text=JSON.stringify(entry);
  if(text===this.openListed)return;
  try{await this.db.put('tournamentTables/'+t.tid+'/'+this.code,entry);this.openListed=text;}
  catch(error){console.error('open tournament listing',this.code,error);}
 }
 // The result goes to tournamentResults/{tid}/{key}; a Cloud Function moves the bracket on.
 async reportTournament(){
  const t=this.tournament;if(!t?.result||t.reported)return;
  try{
   await this.db.transaction('tournamentResults/'+t.tid+'/'+t.key,current=>current?undefined:{...t.result,code:this.code});
   t.reported=true;await this.ctx.storage.put('state',{code:this.code,lastLobby:this.lastLobby,awarded:this.awarded||null,tournament:t,...this.engine.snapshot()});
  }catch(error){console.error('tournament report',this.code,error);}
 }
 async webSocketClose(ws){await this.disconnected(ws);}
 async webSocketError(ws){await this.disconnected(ws);}
 async disconnected(ws){
  const uid=ws.deserializeAttachment()?.uid;if(!uid)return;
  await this.serial(async()=>{
   const stillHere=this.sockets().some(other=>other!==ws&&other.readyState===WebSocket.READY_STATE_OPEN&&other.deserializeAttachment()?.uid===uid);
   if(!stillHere&&this.engine.setOnline(uid,false))await this.commit();
  });
 }
}
