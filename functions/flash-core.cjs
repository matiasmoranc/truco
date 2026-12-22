'use strict';
// Torneo relámpago (kind 'flash'): the rules, without the database.
// People sign up before startsAt; at startsAt the list closes. Until closesAt a player touches «Jugar» and is
// paired with any other signed-up player who is also looking (queue). Each game is a tournament table of its
// own (key f1, f2…). A win is worth 2 points; after 2 wins in a row each win is worth 3, until a loss puts it
// back to 2. At closesAt nobody new is paired; the games being played still count, and the tournament ends
// when the last one does (or CLOSE_GRACE_MS after closesAt at the latest).
// tournaments/{tid}: {kind:'flash',name,prize,targetPoints,startsAt,closesAt,status:'open'|'playing'|'closing'|'done'|'canceled',
//   players:{uid:{name,at}}, queue:{uid:{name,at}}, live:{uid:{code,key,rival,at}}, games:{key:{a,b,code,at,status}},
//   board:{uid:{name,pj,g,pts,streak,at}}, applied:{key:true}, seq, champion}
const POINTS=[10,20,30];
const MIN_MINUTES=5,MAX_MINUTES=6*60;
// Both players pressed «Jugar»: they have this long to sit down, or the one who came wins.
const SIT_MS=2*60000;
// The games still being played when it closes count; after this the tournament ends anyway.
const CLOSE_GRACE_MS=45*60000;
const KEY=/^f\d{1,6}$/;
// Someone looking for a game says so again every 20 s; a place in the queue not renewed in this long is skipped
// (the person closed the game), so nobody is paired with someone who is gone.
const QUEUE_FRESH_MS=45000;

function fail(message){const error=new Error(message);error.code='invalid-argument';throw error;}
const text=(value,max)=>String(value??'').replace(/\r\n/g,'\n').trim().slice(0,max);

// What the administrator typed, checked. startsAt and closesAt: milliseconds.
function cleanFlash(input={}){
 const name=text(input.name,60);if(name.length<3)fail('Poné un nombre de al menos 3 letras.');
 const prize=text(input.prize,200);
 const targetPoints=Number(input.targetPoints);if(!POINTS.includes(targetPoints))fail('Las partidas deben ser a 10, 20 o 30 puntos.');
 const startsAt=Number(input.startsAt);if(!Number.isFinite(startsAt)||startsAt<Date.UTC(2026,0,1))fail('Elegí el día y la hora de inicio.');
 const closesAt=Number(input.closesAt);if(!Number.isFinite(closesAt))fail('Elegí la hora en que termina.');
 const minutes=(closesAt-startsAt)/60000;
 if(minutes<MIN_MINUTES)fail('Tiene que durar al menos '+MIN_MINUTES+' minutos.');
 if(minutes>MAX_MINUTES)fail('Puede durar como máximo 6 horas.');
 // Its own bases are optional: empty shows the automatic ones (bases.js).
 return {kind:'flash',name,prize,rules:text(input.rules,8000),targetPoints,startsAt,closesAt,price:0,public:false};
}
const isFlash=t=>t?.kind==='flash';

// What the next win is worth with this many wins in a row: 2, or 3 from the third in a row on.
const winValue=streak=>(Number(streak)||0)>=2?3:2;

// One finished game: both play one more; the winner adds 2 or 3 and the streak goes up; the loser's streak goes
// back to 0. A game with no winner (nobody came) counts for nobody. Each result counts once (applied/{key}).
// Returns true when it changed the board.
function applyFlashResult(t,key,result,now=Date.now()){
 if(!t||t.applied?.[key])return false;
 t.applied={...(t.applied||{}),[key]:true};
 const game=t.games?.[key];
 const players=game?[game.a,game.b].filter(p=>p?.uid):Array.isArray(result?.players)?result.players.filter(p=>p?.uid):[];
 if(game)t.games={...t.games,[key]:{...game,status:'done',winner:result?.winner||null,doneAt:Number(result?.at)||now}};
 const winner=players.find(p=>p.uid===result?.winner);
 if(!winner||players.length!==2)return true;
 const loser=players.find(p=>p.uid!==winner.uid);
 const board={...(t.board||{})};
 const row=uid=>({name:'Jugador',pj:0,g:0,pts:0,streak:0,at:0,...(board[uid]||{})});
 const w=row(winner.uid),l=row(loser.uid),at=Number(result?.at)||now;
 w.name=winner.name||w.name;l.name=loser.name||l.name;
 w.pj++;w.g++;w.pts+=winValue(w.streak);w.streak++;w.at=at;
 l.pj++;l.streak=0;
 board[winner.uid]=w;board[loser.uid]=l;t.board=board;
 return true;
}

// The table: points, then wins, then fewer games, then who got there first. Everyone signed up is in it.
function ranking(t){
 const rows=new Map();
 for(const [uid,p] of Object.entries(t?.players||{}))if(p)rows.set(uid,{uid,name:p.name||'Jugador',pj:0,g:0,pts:0,streak:0,at:0});
 for(const [uid,r] of Object.entries(t?.board||{}))if(r)rows.set(uid,{...(rows.get(uid)||{uid}),...r,uid,name:r.name||rows.get(uid)?.name||'Jugador'});
 const list=[...rows.values()].sort((a,b)=>b.pts-a.pts||b.g-a.g||a.pj-b.pj||(a.at||Infinity)-(b.at||Infinity)||a.name.localeCompare(b.name,'es'));
 return list.map((r,i)=>({...r,pos:i+1}));
}

// Somebody touches «Jugar»: paired with whoever waits longest (not themselves), or left waiting.
// Changes t. Returns {paired:{key,a,b}} or {waiting:true}. Throws when this person cannot look for a game now.
function seek(t,user,now=Date.now()){
 if(!isFlash(t))fail('Ese torneo no existe.');
 if(t.status==='open')fail('El torneo todavía no empezó.');
 if(t.status!=='playing'||now>=Number(t.closesAt))fail('El torneo ya no arma partidas nuevas.');
 if(!t.players?.[user.uid])fail('No estás anotado en este torneo.');
 if(t.live?.[user.uid])fail('Ya tenés una partida del torneo.');
 const queue={...(t.queue||{})};
 for(const [uid,q] of Object.entries(queue))if(!(now-(Number(q?.seen)||Number(q?.at)||0)<QUEUE_FRESH_MS))delete queue[uid];
 const rival=Object.entries(queue).filter(([uid])=>uid!==user.uid&&!t.live?.[uid]).sort((a,b)=>(a[1].at||0)-(b[1].at||0))[0];
 if(!rival){queue[user.uid]={name:user.name||'Jugador',at:queue[user.uid]?.at||now,seen:now};t.queue=queue;return {waiting:true};}
 delete queue[rival[0]];delete queue[user.uid];t.queue=queue;
 const seq=(Number(t.seq)||0)+1,key='f'+seq;t.seq=seq;
 const a={uid:rival[0],name:rival[1].name||'Jugador'},b={uid:user.uid,name:user.name||'Jugador'};
 t.games={...(t.games||{}),[key]:{a,b,at:now,status:'pairing'}};
 t.live={...(t.live||{}),[a.uid]:{key,rival:b.name,at:now},[b.uid]:{key,rival:a.name,at:now}};
 return {paired:{key,a,b}};
}

// The table of a game was opened (code) or could not be (null: both are free again).
function tableOpened(t,key,code,now=Date.now()){
 const game=t?.games?.[key];if(!game)return;
 const live={...(t.live||{})};
 if(code){t.games={...t.games,[key]:{...game,code,status:'ready',deadline:now+SIT_MS}};for(const p of [game.a,game.b])if(live[p.uid]?.key===key)live[p.uid]={...live[p.uid],code};}
 else{t.games={...t.games,[key]:{...game,status:'failed'}};for(const p of [game.a,game.b])if(live[p.uid]?.key===key)delete live[p.uid];}
 t.live=live;
}

// Frees the players of the games that are over (their result was counted).
function freePlayers(t){
 const live={...(t.live||{})};let changed=false;
 for(const [uid,l] of Object.entries(live)){const g=t.games?.[l?.key];if(!g||g.status==='done'||g.status==='failed'){delete live[uid];changed=true;}}
 if(changed)t.live=live;
 return changed;
}

// Games still being played (not over).
const playing=t=>Object.values(t?.games||{}).filter(g=>g&&g.status!=='done'&&g.status!=='failed').length;

// The clock: open -> playing at startsAt; playing -> closing at closesAt (the queue empties); closing -> done
// once no game is left (or the grace time is over). Returns the new status when it changes.
function tick(t,now=Date.now()){
 if(!isFlash(t))return null;
 if(t.status==='open'&&now>=Number(t.startsAt)){t.status='playing';t.startedAt=now;return 'playing';}
 if(t.status==='playing'&&now>=Number(t.closesAt)){t.status='closing';t.queue=null;return 'closing';}
 if(t.status==='closing'&&(playing(t)===0||now>=Number(t.closesAt)+CLOSE_GRACE_MS)){
  t.status='done';t.finishedAt=now;
  const first=ranking(t)[0];
  if(first&&first.pts>0)t.champion={uid:first.uid,name:first.name,pts:first.pts};
  return 'done';
 }
 return null;
}

module.exports={QUEUE_FRESH_MS,POINTS,SIT_MS,CLOSE_GRACE_MS,KEY,cleanFlash,isFlash,winValue,applyFlashResult,ranking,seek,tableOpened,freePlayers,playing,tick};
