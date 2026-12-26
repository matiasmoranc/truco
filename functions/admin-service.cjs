'use strict';
const {refundCanceledMatch}=require('./credit-ledger.cjs');
const {tableFor,tableOperation}=require('./table-service.cjs');
const validKey=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(value)&&!['__proto__','constructor','prototype'].includes(value);
function requireAdmin(auth,enabled){if(!auth?.uid||enabled!==true)throw new Error('Solo administradores.');}
function adminLedgerChange(ledger,{actor,action,uid,balance,expectedBalance,code,requestId,reason,now}){
 if(!validKey(actor)||!validKey(requestId)||typeof reason!=='string'||reason.trim().length<3||reason.length>200)throw new Error('Completá el motivo del cambio.');
 let next=structuredClone(ledger||{});next.adminAudit??={};
 const old=next.adminAudit[requestId];
 if(old){if(old.actor!==actor||old.action!==action||old.uid!==(uid||null)||old.code!==(code||null)||old.after!==(action==='credits'?balance:null)||old.reason!==reason.trim())throw new Error('Solicitud reutilizada.');return next;}
 let before=null,after=null;
 if(action==='credits'){
  if(!validKey(uid)||!Number.isSafeInteger(balance)||balance<0||balance>1000000000)throw new Error('Saldo inválido.');
  next.wallets??={};const wallet=next.wallets[uid]||{balance:0,locked:0};
  if(wallet.deleting||wallet.deletedAt)throw new Error('La cuenta está siendo eliminada o ya fue eliminada.');
  if(wallet.balance!==expectedBalance)throw new Error('El saldo cambió. Actualizá antes de guardar.');
  before=wallet.balance;after=balance;next.wallets[uid]={...wallet,balance};
 }else if(action==='close-table'){
  const m=tableFor(next,code);
  if(m.status==='waiting')next=tableOperation(next,{code,uid:m.player1,command:{kind:'cancel'},now});
  else if(m.status==='reserved')next=refundCanceledMatch(next,{id:m.id,now});
  const updated=tableFor(next,code);updated.closedAt=now;updated.closeReason='admin';updated.revision++;
  if(updated.session)updated.session.room.status='closed';
 }else throw new Error('Acción inválida.');
 next.adminAudit??={};next.adminAudit[requestId]={actor,action,uid:uid||null,code:code||null,before,after,reason:reason.trim(),at:now};
 return next;
}
// Tables created by players and games played to the end over the last 90 days, one
// entry each with its Uruguay day, so the panel counts and lists any period.
// Games against the lobby's house players are marked apart.
function tableEvents(ledger,now,days=90){
 const day=t=>new Date(t-10800000).toISOString().slice(0,10),since=day(now-(days-1)*86400000);
 const created=[],finished=[];
 for(const [id,m] of Object.entries(ledger?.matches||{})){
  if(!m)continue;
  const players=Object.values(m.players||{}).map(p=>p?.name||'').filter(Boolean);
  const base={id,code:m.code||'',players,stake:Number(m.stake)||0,targetPoints:Number(m.targetPoints)||null,mode:m.mode||'1v1',house:!!m.house,via:m.via==='bar'?'bar':'lobby'};
  if(!m.house&&(m.matchNumber||1)===1&&Number.isFinite(m.createdAt)&&day(m.createdAt)>=since)created.push({...base,at:m.createdAt,day:day(m.createdAt),status:m.status});
  const at=Number(m.settledAt)||null;
  if(m.status==='settled'&&at&&day(at)>=since){const winner=Object.values(m.players||{}).find(p=>p?.uid===m.winner)?.name||'';const scores=m.session?.room?.scores||null;finished.push({...base,at,day:day(at),winner,scores,reason:m.session?.room?.matchResult?.reason||null});}
 }
 return {created:created.sort((x,y)=>y.at-x.at),finished:finished.sort((x,y)=>y.at-x.at)};
}
// Wins already played, per person, to start the levels: 1 point (10 tenths) each.
function pastWins(ledger){
 const wins={},person=uid=>typeof uid==='string'&&!uid.startsWith('bot:')&&!uid.startsWith('house_');
 for(const m of Object.values(ledger?.matches||{})){if(m?.status!=='settled')continue;for(const uid of Array.isArray(m.winners)?m.winners:[m.winner])if(person(uid))wins[uid]=(wins[uid]||0)+1;}
 return wins;
}
// Finished games per person (won or lost), counting each match of a table once.
function finishedTables(ledger){
 const count={},person=uid=>typeof uid==='string'&&!uid.startsWith('bot:')&&!uid.startsWith('house_');
 for(const m of Object.values(ledger?.matches||{})){if(m?.status!=='settled')continue;for(const uid of new Set(Object.values(m.players||{}).map(p=>p?.uid)))if(person(uid))count[uid]=(count[uid]||0)+1;}
 return count;
}
// When each person last finished a game (the newest settled match they played).
function lastPlayed(ledger){
 const last={},person=uid=>typeof uid==='string'&&!uid.startsWith('bot:')&&!uid.startsWith('house_');
 for(const m of Object.values(ledger?.matches||{})){if(m?.status!=='settled')continue;const at=Number(m.settledAt)||0;for(const p of Object.values(m.players||{}))if(person(p?.uid)&&at>(last[p.uid]||0))last[p.uid]=at;}
 return last;
}
// An answer of the panel may weigh 32 MB at most, and the games of all time no longer fit (24/12/2026).
// The list of tables only shows the last days, and the 90 days of events travel compressed
// (admin.js opens them).
const TABLE_LIST_DAYS=7;
const tableInList=(entry,now)=>(Number(entry.finishedAt||entry.createdAt)||0)>=now-TABLE_LIST_DAYS*86400000-3600000;
const packJson=value=>require('node:zlib').gzipSync(JSON.stringify(value)).toString('base64');
module.exports={tableInList,packJson,pastWins,finishedTables,lastPlayed,tableEvents,requireAdmin,adminLedgerChange,validKey};

function legacyTableActive(room,now){
 if(!room||room.managedCredits||room.closedAt||!['waiting','drawing','started','revealing','timed-out'].includes(room.status))return false;
 const target=Number(room.targetPoints);
 if(room.matchResult?.winner||Number.isFinite(target)&&target>0&&Object.values(room.scores||{}).some(score=>Number(score)>=target))return false;
 // A stale legacy status is not proof that a game is still being played.
 const activity=[room.createdAt,room.updatedAt,room.lastActivityAt,room.turnClock?.startedAt,room.resolutionEndsAt,room.pendingNextHand?.endsAt,room.endReveal?.endsAt,...Object.values(room.feed||{}).map(entry=>entry?.time||entry?.at),...Object.values(room.connectionPresence||{}).flatMap(entry=>[entry.connectedAt,entry.disconnectedAt,entry.lastSeenAt])].map(Number).filter(value=>Number.isFinite(value)&&value>0);
 // Legacy rooms were written by clients, so a forged room could claim someone else's
 // uid. Without any timestamp, or with one far in the future, it cannot be a real
 // game and must not block that person's account deletion. Legacy rooms are closed
 // to client writes, so real timestamps can only age out.
 if(!activity.length||Math.max(...activity)>now+300000)return false;
 if(now-Math.max(...activity)>=3600000)return false;
 if(room.status==='waiting'&&!(room.players?.player1&&room.players?.player2)&&Number.isFinite(room.createdAt)&&now-room.createdAt>=600000)return false;
 return true;
}
function adminTableCurrent(match,now){
 if(!match||match.closedAt)return false;
 if(match.status==='waiting')return Number.isFinite(match.createdAt)&&now-match.createdAt<600000;
 return match.status==='reserved'&&!['complete','closed'].includes(match.session?.room?.status);
}
module.exports.adminTableCurrent=adminTableCurrent;
// The admin lists matches that were played, plus every table still open: waiting for a rival, or in play
// although the credit records never saw it start (a 2v2 table filled with bots starts with the opening draw).
function adminTableListed(match,current,started){return !!(started||current);}
module.exports.adminTableListed=adminTableListed;
function closeLegacyTable(root,{code,actor,requestId,reason,now}){
 if(!validKey(code)||!validKey(actor)||!validKey(requestId)||typeof reason!=='string'||reason.trim().length<3||reason.length>200)throw new Error('Mesa o motivo inválido.');
 const next=structuredClone(root||{});next.adminUserAudit??={};
 const receipt=next.adminUserAudit[requestId];
 if(receipt){if(receipt.actor!==actor||receipt.action!=='close-legacy-table'||receipt.code!==code||receipt.reason!==reason.trim())throw new Error('Solicitud reutilizada.');return next;}
 const room=next.rooms?.[code]?.public;
 if(!room||room.managedCredits||next.creditEconomy?.tables?.[code])throw new Error('La mesa cambió. Actualizá el panel.');
 room.status='closed';room.closedAt=now;room.closeReason='admin';
 next.adminUserAudit[requestId]={actor,action:'close-legacy-table',code,reason:reason.trim(),at:now};
 return next;
}
module.exports.legacyTableActive=legacyTableActive;
module.exports.closeLegacyTable=closeLegacyTable;

function prepareUserDeletion(root,{uid,actor,requestId,confirmName,reason,now,self=false}){
 if(!validKey(uid)||!validKey(actor)||!validKey(requestId)||typeof reason!=='string'||reason.trim().length<3||reason.length>200)throw new Error('Usuario o motivo inválido.');
 const next=structuredClone(root||{});
 if(!self&&(uid===actor||next.administrators?.[uid]===true))throw new Error('No podés eliminar administradores.');
 const existing=next.adminUserAudit?.[requestId];
 if(existing){if(existing.action!=='delete'||existing.uid!==uid||existing.actor!==actor||existing.confirmName!==confirmName)throw new Error('Solicitud reutilizada.');return next;}
 const expected=next.profiles?.[uid]?.name||uid;
 if(confirmName!==expected)throw new Error('Escribí el nombre del usuario exactamente para confirmar.');
 if((next.creditEconomy?.wallets?.[uid]?.locked||0)>0)throw new Error('Cerrá primero la mesa y devolvé los créditos reservados.');
 for(const id of Object.values(next.creditEconomy?.tables||{})){
  const m=next.creditEconomy.matches?.[id];
  if(m&&[m.player1,m.player2,...Object.values(m.players||{}).map(p=>p.uid)].includes(uid)&&!m.closedAt&&['waiting','reserved'].includes(m.status))throw new Error('El usuario tiene una mesa activa. Cerrala primero.');
 }
 for(const [code,entry] of Object.entries(next.rooms||{})){
  const room=entry?.public;
  if(!room||room.managedCredits||!Object.values(room.players||{}).some(p=>p?.uid===uid))continue;
  if(legacyTableActive(room,now))throw new Error('El usuario tiene la mesa '+code+' activa. Cerrala desde Mesas antes de eliminarlo.');
  if(room.status!=='closed'){room.status='closed';room.closedAt=now;room.closeReason='user-deleted';}
 }
 next.userAccess??={};next.userAccess[uid]={blocked:true,deleting:true};
 next.creditEconomy??={};next.creditEconomy.wallets??={};next.creditEconomy.wallets[uid]={...(next.creditEconomy.wallets[uid]||{balance:0,locked:0}),deleting:true};
 next.adminUserAudit??={};next.adminUserAudit[requestId]={actor,uid,action:'delete',confirmName,reason:reason.trim(),at:now,status:'pending',before:next.creditEconomy.wallets[uid].balance,after:0};
 return next;
}
function finishUserDeletion(root,{uid,requestId,now}){
 const next=structuredClone(root||{}),receipt=next.adminUserAudit?.[requestId];
 if(!receipt||receipt.uid!==uid||receipt.action!=='delete')throw new Error('Eliminación no preparada.');
 if(receipt.status==='complete')return next;
 const name=next.profiles?.[uid]?.name,key=name?.toLowerCase().replaceAll('.','%2E');
 if(key&&next.usernames?.[key]===uid)delete next.usernames[key];
 if(next.profiles)delete next.profiles[uid];
 if(next.adminMetrics?.presence)delete next.adminMetrics.presence[uid];
 next.userAccess[uid]={blocked:true,deletedAt:now};
 if(next.creditEconomy?.wallets?.[uid]){next.creditEconomy.wallets[uid].balance=0;next.creditEconomy.wallets[uid].deletedAt=now;}
 Object.assign(receipt,{status:'complete',completedAt:now});
 return next;
}
module.exports.prepareUserDeletion=prepareUserDeletion;
module.exports.finishUserDeletion=finishUserDeletion;

// Levels as the game counts them (points in tenths): 3 points a level up to 5, 5 up to 10,
// 8 up to 20, 12 up to 37 and more from 38 on; kept in step with levels.js.
const pointsForLevel=level=>level<=5?30:level<=10?50:level<=20?80:level<=37?120:level<=39?200:level<=49?300:level<=74?500:950;
function levelOfPoints(tenths){let level=1,left=tenths;while(left>=pointsForLevel(level)){left-=pointsForLevel(level);level++;}return level;}
const describePoints=tenths=>'Nivel '+levelOfPoints(tenths)+' · '+(tenths/10).toLocaleString('es-UY',{maximumFractionDigits:1})+' puntos';
// An administrator sets a player's total points (and so the level), with the reason on record.
// expected: the points the administrator saw, so a game finished meanwhile is not overwritten.
function adminSetPoints(root,{actor,uid,points,expected,requestId,reason,now}){
 if(!validKey(actor)||!validKey(uid)||!validKey(requestId))throw new Error('Usuario inválido.');
 if(typeof reason!=='string'||reason.trim().length<3||reason.length>200)throw new Error('Completá el motivo del cambio.');
 if(!Number.isSafeInteger(points)||points<0||points>10000000)throw new Error('Puntos inválidos.');
 const next=structuredClone(root||{}),receipt=next.adminUserAudit?.[requestId];
 if(receipt){if(receipt.actor!==actor||receipt.uid!==uid||receipt.action!=='level'||receipt.points!==points)throw new Error('Solicitud reutilizada.');return next;}
 if(next.userAccess?.[uid]?.deleting||next.userAccess?.[uid]?.deletedAt)throw new Error('La cuenta está siendo eliminada.');
 const current=Number(next.levels?.[uid]?.points)||0;
 if(expected!==undefined&&expected!==current)throw new Error('Los puntos cambiaron mientras editabas. Actualizá la lista y volvé a intentar.');
 next.levels??={};next.levels[uid]={...(next.levels[uid]||{}),points};
 next.adminUserAudit??={};next.adminUserAudit[requestId]={actor,uid,action:'level',before:describePoints(current),after:describePoints(points),points,reason:reason.trim(),at:now};
 return next;
}
module.exports.adminSetPoints=adminSetPoints;
module.exports.levelOfPoints=levelOfPoints;
