'use strict';
const crypto=require('node:crypto');
const {createReferee,newSession}=require('./game-referee.cjs');
const {settleVerifiedMatch,refundCanceledMatch,reserveStakes}=require('./credit-ledger.cjs');
const {blockedChatReason}=require('./chat-moderation.cjs');
const WAIT_MS=600000;
// A house table (opened by the lobby) waits longer for someone to sit down.
const HOUSE_WAIT_MS=10*60000;
const waitFor=m=>m?.house?HOUSE_WAIT_MS:WAIT_MS;
const teams=require('./team-table-service.cjs');
const {isHouseUid,houseUid}=require('./bot-seat.cjs');
// The bot that sits down when nobody else joins a table ("Buscar gente en línea").
const BOT_NAMES=['Bot Juan','Bot Pepe','Bot Nacho','Bot Caro','Bot Lucho','Bot Vale','Bot Seba','Bot Sofi'];
function fail(message){throw new Error(message);}
function validCode(code){if(typeof code!=='string'||!/^[A-Z2-9]{5}$/.test(code))fail('Mesa inválida.');return code;}
function passwordHash(password){if(typeof password!=='string'||password.trim().length<4||password.length>64)fail('La clave debe tener entre 4 y 64 caracteres.');const salt=crypto.randomBytes(16).toString('hex');return {salt,hash:crypto.scryptSync(password,salt,32).toString('hex')};}
function passwordMatches(password,secret){if(!secret)return true;if(typeof password!=='string'||password.length>64)return false;const actual=crypto.scryptSync(password,secret.salt,32);return crypto.timingSafeEqual(actual,Buffer.from(secret.hash,'hex'));}
// A table without stake (stake 0) never touches a wallet.
function checkWallet(ledger,uid,stake){if(stake===0)return null;const w=ledger.wallets?.[uid];if(w?.deleting||w?.deletedAt)fail('La cuenta fue eliminada.');if(!w||!Number.isSafeInteger(w.balance)||!Number.isSafeInteger(w.locked))fail('Reclamá tus créditos antes de crear o entrar a una mesa.');if(w.locked!==0)fail('Ya tenés créditos reservados en otra mesa.');if(!Number.isSafeInteger(stake)||stake<1||stake>w.balance)fail('No tenés créditos suficientes para esta apuesta.');return w;}
function tableFor(ledger,code){validCode(code);const id=ledger.tables?.[code],m=id&&ledger.matches?.[id];if(!m)fail('La mesa ya no está disponible.');return m;}
function findPlayer(m,uid){return Object.keys(m.players||{}).find(p=>m.players[p]?.uid===uid)||null;}
// via: 'bar' when the table was opened from the Lobby Virtual (admin statistics); otherwise from the lobby.
// diamond: a table of the Diamante room in the Lobby Virtual (only level 30 or more sits there; the caller checks).
// minLevel: 6 for a table "Nivel 6+" (only level 6 or more sits there; the caller checks).
function createTable(ledger,{code,id,uid,name,stake,targetPoints,mode='1v1',secret=null,house=false,via=null,diamond=false,minLevel=0,now}){
 if(!['1v1','2v2'].includes(mode))fail('Modalidad inválida.');
 validCode(code);if(![10,20,30,40,50,60].includes(targetPoints))fail('Puntaje inválido.');
 const next=structuredClone(ledger||{});if(next.tables?.[code])fail('La mesa cambió. Volvé a intentar.');
 // A house table (opened by the lobby) has a host without a wallet.
 if(house){if(mode!=='1v1'||!isHouseUid(uid)||!Number.isSafeInteger(stake)||stake<0)fail('Mesa inválida.');}
 else{const wallet=checkWallet(next,uid,stake);if(wallet){wallet.balance-=stake;wallet.locked=stake;}}
 next.matches??={};next.tables??={};next.tables[code]=id;
 next.matches[id]={id,code,mode,player1:uid,player2:null,stake,targetPoints,status:'waiting',createdAt:now,secret,revision:1,players:{player1:{uid,name,online:true}},requests:{},matchNumber:1,...(house?{house:'player1'}:{}),...(via==='bar'?{via:'bar'}:{}),...(diamond===true&&mode==='1v1'?{diamond:true}:{}),...(minLevel===6?{minLevel:6}:{})};return next;
}
// friends: the person joining and the one who created the table are friends (read by the caller).
// A house table taken from the Lobby Virtual counts as played from there (via 'bar').
function joinTable(ledger,{code,uid,name,password='',team,friends=false,via=null,now}){
 const next=structuredClone(ledger),m=tableFor(next,code);
 if(findPlayer(m,uid))return next;
 if(m.status!=='waiting'||now-m.createdAt>=waitFor(m))fail('La mesa ya no está disponible.');
 if(!passwordMatches(password,m.secret))fail('La clave no es correcta.');
 if(m.mode==='2v2')return teams.join(next,m,{uid,name,team,now});
 const wallet=checkWallet(next,uid,m.stake),host=next.wallets[m.player1];
 if(!m.house&&m.stake>0&&host?.locked!==m.stake)fail('La reserva de la mesa no es válida.');
 if(wallet){wallet.balance-=m.stake;wallet.locked=m.stake;}m.player2=uid;m.players.player2={uid,name,online:true};m.status='reserved';
 // friends: two people at a 1 vs 1, or a person and a bot of the house who already finished a game: the notebook opens the game.
 if(friends===true)m.friends=true;
 if(m.house&&via==='bar')m.via='bar';
 m.session=newSession(code,m.players,m.targetPoints,{id:m.id,stake:m.stake,pot:m.stake*2,hasPassword:!!m.secret,matchNumber:1,...(m.friends?{friends:true}:{})},now);m.revision++;return next;
}
function cancelWaiting(ledger,m,now,reason='waiting-canceled'){if(!m.house&&m.stake>0){const wallet=ledger.wallets[m.player1];if(wallet.locked!==m.stake)fail('La reserva cambió.');wallet.balance+=m.stake;wallet.locked=0;}m.status='refunded';m.closedAt=now;m.closeReason=reason;m.revision++;}
function finishAccounting(ledger,m,now){
 const room=m.session.room;
 if(!m.startedAt&&room.status==='started'&&Number(room.handNumber)>0)m.startedAt=now;
 if((m.house||m.stake===0)&&m.status==='reserved'&&(room.status==='closed'||room.status==='complete'&&room.endReveal?.done))return houseAccounting(ledger,m,room,now);
 if(room.status==='closed'&&m.status==='reserved'){const next=refundCanceledMatch(ledger,{id:m.id,now});next.matches[m.id].revision++;return next;}
 if(room.status==='complete'&&room.endReveal?.done&&m.status==='reserved'){
  const winner=room.matchResult?.winner||['player1','player2'].find(p=>room.scores[p]>=room.targetPoints);
  if(!winner)fail('No hay resultado válido.');const next=settleVerifiedMatch(ledger,{id:m.id,winner:m.players[winner].uid,now});next.matches[m.id].revision++;return next;
 }return ledger;
}
// Against the house, or without stake, only the people's wallets can move: a refund returns
// the stake, a win pays twice the stake, a loss keeps nothing. Without stake nothing moves.
function houseAccounting(ledger,m,room,now){
 const people=['player1','player2'].filter(p=>p!==m.house),wallets=m.stake>0?people.map(p=>ledger.wallets[m.players[p].uid]):[];
 for(const wallet of wallets)if(wallet.locked!==m.stake)fail('La reserva cambió.');
 if(room.status==='closed'){for(const wallet of wallets){wallet.balance+=m.stake;wallet.locked=0;}Object.assign(m,{status:'refunded',refundedAt:now});m.revision++;return ledger;}
 const winner=room.matchResult?.winner||['player1','player2'].find(p=>room.scores[p]>=room.targetPoints);if(!winner)fail('No hay resultado válido.');
 people.forEach((p,i)=>{const wallet=wallets[i];if(!wallet)return;if(p===winner)wallet.balance+=2*m.stake;wallet.locked=0;});
 Object.assign(m,{status:'settled',winner:m.players[winner].uid,settledAt:now});m.revision++;return ledger;
}
const {cardsSeen}=require('./cards-seen.cjs');
// Someone leaving or dropping out before both saw their cards: the table closes with no winner.
function closeBeforeStart(room,now){Object.assign(room,{status:'closed',closeReason:'left-before-start',closedAt:now,turn:null,turnClock:null,pendingBet:null,pendingNextHand:null,resolvingTrick:false});}
function tableOperation(ledger,{code,uid,command,requestId,expectedMatchId,presence,now}){
 let next=structuredClone(ledger),m=tableFor(next,code),player=findPlayer(m,uid);
 if(!player)fail('No pertenecés a esta mesa.');
 if(m.mode==='2v2')return teams.operation(next,m,{uid,command,requestId,expectedMatchId,presence,now});
 m.requests??={};
 if(expectedMatchId&&expectedMatchId!==m.id)fail('La partida cambió. Esperá la actualización.');
 if(requestId&&Object.hasOwn(m.requests||{},requestId))return next;
 if(command.kind==='abandon'){
  if(m.status==='settled'||m.status==='refunded')return next;
  if(m.status!=='reserved'||!m.session)fail('La partida no está en juego.');
  const room=m.session.room;
  if(room.status==='complete'||Math.max(...Object.values(room.scores||{}))>=m.targetPoints){createReferee(m.session,{now}).advance();return finishAccounting(next,m,now);}
  if(room.status==='drawing'){
   room.status='closed';room.closeReason='draw-left';room.closedAt=now;
  }else if(!cardsSeen(room,now)){
   closeBeforeStart(room,now);
  }else{
   const winner=player==='player1'?'player2':'player1';
   Object.assign(room,{status:'complete',scores:{...room.scores,[winner]:m.targetPoints},matchResult:{winner,loser:player,reason:'abandon'},endReveal:{done:true},turn:null,turnClock:null,turnTimeout:null,pendingBet:null,pendingNextHand:null,resolvingTrick:false,resolutionEndsAt:null,rematch:null});
  }
  m.revision++;if(requestId)m.requests[requestId]=true;
  return finishAccounting(next,m,now);
 }
 if(command.kind==='cancel'){
  if(m.status==='waiting'){if(player!=='player1')fail('No podés cerrar esta mesa.');cancelWaiting(next,m,now);return next;}
  if(m.status==='settled'||m.status==='refunded'){m.closedAt=now;if(m.session){m.session.room.status='closed';m.session.room.closeReason??='match-left';}m.revision++;return next;}
  if(command.reason==='draw-cancel'&&m.session?.room.status==='drawing'){m.session.room.status='closed';m.session.room.closeReason='draw-cancel';return finishAccounting(next,m,now);}
  fail('La partida está en juego. Podés irte al mazo.');
 }
 // While waiting, the creator may change the points of the table, or have a bot take the other seat.
 if(m.status==='waiting'&&command.kind==='set-points'){if(player!=='player1')fail('Solo quien creó la mesa puede cambiar los puntos.');if(![10,20,30,40,50,60].includes(command.value))fail('Puntaje inválido.');if(m.targetPoints!==command.value){m.targetPoints=command.value;m.revision++;}return next;}
 if(m.status==='waiting'&&command.kind==='add-bot'){
  if(player!=='player1'||m.house)fail('Solo quien creó la mesa puede sumar un bot.');
  if(now-m.createdAt>=waitFor(m))fail('La mesa ya no está disponible.');
  // A tournament names its bot (Bot + a name); otherwise one is picked at random.
  const name=typeof command.botName==='string'&&/^Bot [A-Za-zÀ-ÿ]{2,14}$/.test(command.botName)?command.botName:BOT_NAMES[crypto.randomInt(BOT_NAMES.length)],uid=houseUid(name);
  m.player2=uid;m.players.player2={uid,name,online:true};m.house='player2';m.status='reserved';
  m.session=newSession(code,m.players,m.targetPoints,{id:m.id,stake:m.stake,pot:m.stake*2,hasPassword:!!m.secret,matchNumber:1},now);m.revision++;if(requestId)m.requests[requestId]=true;return next;
 }
 if(m.status==='waiting'){const host=presence?.player1;if(now-m.createdAt>=waitFor(m))cancelWaiting(next,m,now);else if(!m.house&&host?.uid===m.player1&&host.online===false&&Number.isFinite(host.disconnectedAt)&&now-host.disconnectedAt>=120000)cancelWaiting(next,m,now,'creator-left');return next;}
 if(!m.session)fail('La mesa está cerrada.');
 if(command.kind==='chat'||command.kind==='mute'){
  const room=m.session.room;
  if(command.kind==='mute'){room.chatPreferences={...(room.chatPreferences||{}),[player]:{uid,muted:command.value===true}};}
  else{
   if(typeof command.text!=='string'||!command.text.trim()||command.text.length>40)fail('El mensaje debe tener hasta 40 caracteres.');
   if(blockedChatReason(command.text))fail('El mensaje no se puede enviar porque contiene lenguaje ofensivo o una amenaza.');
   if(room.chatPreferences?.[player]?.muted)fail('Bloqueaste el chat con este jugador durante la partida.');
   const other=player==='player1'?'player2':'player1';if(room.chatPreferences?.[other]?.muted)fail('El rival ha silenciado los mensajes.');
   room.chatMessages??={};room.chatMessages[requestId]={sender:player,text:command.text.trim(),at:now};
  }
  m.revision++;if(requestId){m.requests[requestId]=true;const ids=Object.keys(m.requests);if(ids.length>100)delete m.requests[ids[0]];}return next;
 }
 if(presence&&m.status==='reserved'&&['started','revealing','timed-out'].includes(m.session.room.status)){
  const disconnected=Object.entries(presence).filter(([p,v])=>m.players[p]?.uid===v?.uid&&v.matchNumber===m.matchNumber&&v.online===false&&Number.isFinite(v.disconnectedAt)&&now-v.disconnectedAt>=45000).sort((a,b)=>a[1].disconnectedAt-b[1].disconnectedAt);
  // Gone before both saw their cards: nobody wins.
  if(disconnected.length&&!cardsSeen(m.session.room,disconnected[0][1].disconnectedAt)){closeBeforeStart(m.session.room,now);m.revision++;return finishAccounting(next,m,now);}
  if(disconnected.length){const loser=disconnected[0][0],winner=loser==='player1'?'player2':'player1';Object.assign(m.session.room,{status:'complete',scores:{...m.session.room.scores,[winner]:m.targetPoints},matchResult:{winner,loser,reason:'disconnect'},endReveal:{done:true},turn:null,turnClock:null,pendingBet:null,pendingNextHand:null,resolvingTrick:false});m.revision++;return finishAccounting(next,m,now);}
 }
 const before=JSON.stringify(m.session);const referee=createReferee(m.session,{now});referee.advance();
 next=finishAccounting(next,m,now);m=tableFor(next,code);
 if(command.kind==='rematch'){
  if(m.status!=='settled')fail('Primero debe terminar la partida.');
  // The house host has no wallet: only the person's stake is checked and reserved (as when they sat down).
  const r=m.session.room;if(['request','accept'].includes(command.value)&&player!==m.house)checkWallet(next,uid,m.stake);if(command.value==='request'&&!r.rematch){r.rematch={id:requestId,requester:player,status:'pending'};}
  else if(r.rematch?.status==='pending'&&r.rematch.requester!==player&&['request','accept'].includes(command.value)){
   const newId=code+'_'+now+'_m'+(m.matchNumber+1);let funded;
   if(m.house){
    funded={...next,matches:{...next.matches,[newId]:{player1:m.player1,player2:m.player2,stake:m.stake,status:'reserved',reservedAt:now}}};
    if(m.stake>0){const person=m.house==='player1'?'player2':'player1',w=checkWallet(funded,m.players[person].uid,m.stake);w.balance-=m.stake;w.locked=m.stake;}
   }else funded=m.stake>0?reserveStakes(next,{id:newId,player1:m.player1,player2:m.player2,stake:m.stake,now}):{...next,matches:{...next.matches,[newId]:{player1:m.player1,player2:m.player2,stake:0,status:'reserved',reservedAt:now}}};
   // A rematch is at least their second game: it starts with their notebook (against the house too).
   const met=true;
   const record=funded.matches[newId];Object.assign(record,{id:newId,code,players:m.players,targetPoints:m.targetPoints,secret:m.secret??null,createdAt:now,revision:m.revision+1,requests:{},matchNumber:m.matchNumber+1,...(m.house?{house:m.house}:{}),...(met?{friends:true}:{}),...(m.via?{via:m.via}:{})});
   record.session=newSession(code,m.players,m.targetPoints,{id:newId,stake:m.stake,pot:m.stake*2,hasPassword:!!m.secret,matchNumber:record.matchNumber,...(met?{friends:true}:{})},now);
   record.session.room.sessionResults={...(r.sessionResults||{}),[m.matchNumber]:{winner:r.matchResult?.winner||['player1','player2'].find(p=>r.scores[p]>=r.targetPoints),scores:r.scores}};
   funded.tables[code]=newId;return funded;
  }else if(command.value==='decline'&&r.rematch?.status==='pending'&&r.rematch.requester!==player){r.rematch={...(r.rematch||{}),status:'declined'};}else fail('La revancha cambió.');
 }else if(command.kind!=='tick'){
  if(m.status!=='reserved')fail('La partida ya terminó.');
  createReferee(m.session,{now}).action(player,command);
 }
 if(before!==JSON.stringify(m.session))m.revision++;
 if(requestId){m.requests[requestId]=true;const ids=Object.keys(m.requests);if(ids.length>100)delete m.requests[ids[0]];}
 next=finishAccounting(next,m,now);return next;
}
function publicTable(m){const room=publicTableOf(m);if(room&&m.diamond)room.diamond=true;
 // The flowers each one was dealt stay private until the match ends.
 if(room?.status==='complete'&&m.session?.florCount)room.florCount={...m.session.florCount};if(room&&m.minLevel)room.minLevel=m.minLevel;return room;}
function publicTableOf(m){
 if(m.mode==='2v2'){
  const room=m.session?structuredClone(m.session.room):{mode:'2v2',managedCredits:true,creditMatch:{id:m.id,stake:m.stake,pot:4*m.stake,hasPassword:!!m.secret},status:m.status==='waiting'?'waiting':'closed',matchNumber:m.matchNumber||1,deviceMode:'two',createdAt:m.createdAt,targetPoints:m.targetPoints,table:m.players.player1,players:m.players,scores:{player1:0,player2:0},handNumber:0,trickCards:[],feed:[],lobbyChat:m.lobbyChat||{}};
  // Who sings the next flower stays private until it is sung.
  // The table only learns that it must wait, until when.
  if(room.florFollow)room.florWaitUntil=room.florFollow.at;delete room.florFollow;
  room.revision=m.revision;if(m.closeReason&&!room.closeReason)room.closeReason=m.closeReason;if(m.closedAt||m.status==='refunded')room.status='closed';room.handCounts=Object.fromEntries(Object.keys(m.players).map(p=>[p,m.session?.hands?.[p]?.length||0]));room.creditResult=m.status==='settled'?{winnerUids:m.winners,pot:m.stake*4,payout:m.stake*2,stake:m.stake}:null;return room;
 }
 if(m.status==='waiting')return {...(m.house?{waitLimit:HOUSE_WAIT_MS}:{}),managedCredits:true,creditMatch:{id:m.id,stake:m.stake,pot:m.stake*2,hasPassword:!!m.secret},revision:m.revision,status:'waiting',matchNumber:m.matchNumber||1,deviceMode:'two',createdAt:m.createdAt,targetPoints:m.targetPoints,table:m.players.player1,players:m.players,scores:{player1:0,player2:0},handNumber:1,trickCards:[],feed:[]};
 const room=m.session?structuredClone(m.session.room):publicWaitingClosed(m);
 room.revision=m.revision;room.managedCredits=true;if(m.closedAt||m.status==='refunded')room.status='closed';
 room.handCounts=Object.fromEntries(['player1','player2'].map(p=>[p,m.session?.hands?.[p]?.length||0]));
 room.creditResult=m.status==='settled'?{winnerUid:m.winner,pot:m.stake*2,stake:m.stake}:null;return room;
}
function publicWaitingClosed(m){return {status:'closed',managedCredits:true,creditMatch:{id:m.id,stake:m.stake},players:m.players,createdAt:m.createdAt,...(m.closeReason?{closeReason:m.closeReason}:{})};}
function privateTableHand(m,player){
 const data={creditMatchId:m.id,revision:m.revision,handNumber:m.session?.room.handNumber||1,hand:m.session?.hands?.[player]||[]};
 if(m.mode==='2v2'){
  const partner={player1:'player3',player2:'player4',player3:'player1',player4:'player2'}[player];
  data.partnerHand=m.session?.hands?.[partner]||[];
 }
 return data;
}
module.exports={HOUSE_WAIT_MS,waitFor,privateTableHand,passwordHash,passwordMatches,createTable,joinTable,tableOperation,publicTable,tableFor};
