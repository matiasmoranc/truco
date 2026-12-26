// Torneo de eliminación por rondas in the game (byRound tournaments, see functions/tournament-core.cjs). Only the
// people the administrator added (myTournaments/{uid}) see it, or everyone in the Torneos section if it is public.
//  - Before: how many people it is for, day and hour, how long it lasts and the seats filling up. «Inscribirme»
//    holds a seat at once and asks whether the person has that time; no (or closing the notice) frees it.
//  - While it is on: «Jugar 16avos», «Jugar 8vos»… The next round's button stays locked until the round before is
//    over; meanwhile the matches being played show with their score, and a tap opens one in a window to watch.
//  - After each match the result stays 5 seconds and the game comes back here.
import {basesView} from './bases.js?v=1';
const ZONE='America/Montevideo',END_SECONDS=5,WATCH_END_MS=4000;
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const asList=value=>Array.isArray(value)?value:Object.keys(value||{}).sort((a,b)=>a-b).map(k=>value[k]);
const hour=ms=>new Date(ms).toLocaleTimeString('es-UY',{timeZone:ZONE,hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const cap=s=>s.charAt(0).toUpperCase()+s.slice(1);
const longDay=ms=>cap(new Date(ms).toLocaleDateString('es-UY',{timeZone:ZONE,weekday:'long',day:'numeric',month:'long'}).replace(',',''));
const shortDay=ms=>cap(new Date(ms).toLocaleDateString('es-UY',{timeZone:ZONE,weekday:'long',day:'numeric'}).replace(',',''));
const dayKey=ms=>new Date(ms).toLocaleDateString('es-UY',{timeZone:ZONE});
export function clock(ms){
 const left=Math.max(0,Math.ceil(ms/1000)),d=Math.floor(left/86400),h=Math.floor(left%86400/3600),m=Math.floor(left%3600/60),s=left%60,two=n=>String(n).padStart(2,'0');
 if(d)return d+(d===1?' día ':' días ')+two(h)+':'+two(m)+' h';
 return (h?two(h)+':':'')+two(m)+':'+two(s);
}

// ---- Rounds ----
const ROUND={1:'Final',2:'Semifinal',3:'4tos',4:'8vos',5:'16avos',6:'32avos'};
export const roundLabel=(r,total)=>ROUND[total-r]||'Ronda '+(r+1);
const ofRound=(r,total)=>total-r===1?'la final':total-r===2?'la semifinal':'los '+roundLabel(r,total);
export const playLabel=(r,total)=>'Jugar '+(total-r===1?'la final':total-r===2?'semifinal':roundLabel(r,total));
// How long it lasts, in minutes: each round waits for its slowest match (measured on real games, Dec 2026: at 20
// points 4,4 min on average and 1 in 10 over 6,5; at 30 points 6 and 9) plus the time to sit down.
const PER_ROUND={10:[4,6],20:[6.5,9],30:[10,12.5],40:[13,17],50:[16,21],60:[19,25]};
export function durationRange(size,points){
 const rounds=Math.max(1,Math.ceil(Math.log2(Math.max(2,Number(size)||2)))),[low,high]=PER_ROUND[points]||PER_ROUND[20],five=n=>Math.max(5,Math.round(n/5)*5);
 const from=five(rounds*low);return [from,Math.max(from+5,five(rounds*high))];
}
const minutes=n=>n<60?n+' min':Math.floor(n/60)+' h'+(n%60?' '+n%60+' min':'');
export const durationText=t=>{const [a,b]=durationRange(t?.size,t?.targetPoints);return b<60?'entre '+a+' y '+b+' minutos':'entre '+minutes(a)+' y '+minutes(b);};

// The people with a seat: accepted, or held by someone still deciding (a hold that ran out no longer counts).
export function seats(t,now=Date.now()){
 return Object.entries(t?.players||{}).filter(([,p])=>p&&!(p.hold&&p.hold<=now)).map(([uid,p])=>({uid,name:p.name||'Jugador',at:Number(p.at)||0,held:!!p.hold}))
  .sort((a,b)=>a.at-b.at||a.name.localeCompare(b.name,'es'));
}
const involves=(m,uid)=>!!m&&!!uid&&(m.a?.uid===uid||m.b?.uid===uid);
// The round being played: the first with a match not over.
export function roundNow(t){const rounds=asList(t?.rounds).map(asList),i=rounds.findIndex(r=>r.some(m=>m.status!=='done'));return i<0?Math.max(0,rounds.length-1):i;}
// Where the person stands: play | opening | wait | out | watch | champion | done.
export function standing(t,uid){
 const rounds=asList(t?.rounds).map(asList),total=rounds.length,now=roundNow(t),left=(rounds[now]||[]).filter(m=>m.status!=='done').length;
 if(t?.status==='done')return {kind:t.champion?.uid===uid?'champion':'done',total};
 for(let r=0;r<total;r++){const m=rounds[r].find(x=>involves(x,uid)&&x.status!=='done');if(m)return {kind:m.status==='ready'?'play':m.status==='pending-table'?'opening':'wait',match:m,rival:m.a?.uid===uid?m.b:m.a,r,total,now,left};}
 let last=-1;rounds.forEach((round,r)=>{if(round.some(m=>involves(m,uid)))last=r;});
 if(last<0)return {kind:'watch',total,now,left};
 const m=rounds[last].find(x=>involves(x,uid));
 if(m.winner===uid&&last+1<total)return {kind:'wait',r:last+1,total,now,left,bye:m.reason==='bye'};
 return {kind:'out',r:last,total,now,left,reason:m.reason};
}

const COLORS=['#e8c983','#9fd8b5','#f0a6a6','#a6c8f0','#c8a6f0','#f0d0a6','#a6f0e0','#f0a6d6','#d6f0a6'];
const colorOf=uid=>{let h=0;for(const c of String(uid))h=(h*31+c.charCodeAt(0))>>>0;return COLORS[h%COLORS.length];};
const face=(p,cls='')=>'<span class="flash-av '+cls+'" style="background:'+colorOf(p?.uid)+'">'+esc((String(p?.name||'?').replace(/^Bot /,'').trim()[0]||'?').toUpperCase())+'</span>';

// ---- The table being watched: only what everyone at it sees (never the cards somebody still holds) ----
export function tableView(room){
 const list=v=>Array.isArray(v)?v:Object.values(v||{}),tricks=list(room?.tricks),played={player1:[],player2:[]},seen=new Set();
 const add=(item,t)=>{const seat=item?.playerId,c=item?.card;if(!played[seat]||c?.rank==null||!c.suit)return;const key=seat+c.rank+c.suit;if(seen.has(key))return;seen.add(key);played[seat][t]={rank:c.rank,suit:c.suit,won:tricks[t]?.winner===seat};};
 tricks.forEach((trick,i)=>list(trick?.played||trick?.cards).forEach(x=>add(x,i)));
 list(room?.trickCards).forEach(x=>add(x,tricks.length));
 return {played,left:{player1:Number(room?.handCounts?.player1)||0,player2:Number(room?.handCounts?.player2)||0},
  muestra:room?.muestra?.rank!=null?{rank:room.muestra.rank,suit:room.muestra.suit}:null,said:String(list(room?.feed)[0]?.text||''),
  over:['complete','closed'].includes(room?.status)};
}

export function installCupTourney({$,showView,services,getState,api,liveTables,enterMatch,cardStyle,toast,leaveFinished,trackUsage=()=>{}}){
 const card=$('cup-entry'),view=$('cup-view'),body=$('cup-body');
 if(!card||!view||!body)return {follow:async()=>{},open(){},owns:()=>false,ended(){},pushed:(tid,other)=>other()};
 let followed=null,stops=[],mine={},pub={},data={},openTid=null,busy=false,showRound={},people=false,scoresOff=null;
 const uid=()=>getState().uid,isCup=t=>!!t&&t.byRound===true;
 const owns=tid=>isCup(data[tid]);

 // ---- Following ----
 async function follow(){
  const id=uid();if(id===followed)return;
  for(const s of stops.splice(0))try{s();}catch{}
  followed=id;mine={};pub={};data={};refresh();if(!id)return;
  const fb=await services(),inner=new Map();if(followed!==id)return;
  const sync=()=>{
   const want={...pub,...mine};
   for(const [tid,off] of inner)if(!want[tid]){off();inner.delete(tid);delete data[tid];}
   for(const tid of Object.keys(want))if(!inner.has(tid))inner.set(tid,fb.onValue(fb.ref(fb.db,'tournaments/'+tid),s=>{data[tid]=s.val();changed(tid);},()=>{delete data[tid];refresh();}));
   refresh();
  };
  stops.push(fb.onValue(fb.ref(fb.db,'myTournaments/'+id),s=>{mine=s.val()||{};sync();},()=>{}));
  // The public ones: readable only for whoever sees the Torneos section.
  stops.push(fb.onValue(fb.ref(fb.db,'publicTournaments'),s=>{pub=s.val()||{};sync();},()=>{}));
  stops.push(()=>{for(const off of inner.values())off();inner.clear();});
 }
 // My round just opened: say so wherever the person is (outside a table).
 const told=new Set();
 function changed(tid){
  const t=data[tid];
  if(isCup(t)&&t.status==='playing'){
   const s=standing(t,uid());
   if(s.kind==='play'&&!told.has(tid+s.match.key)){told.add(tid+s.match.key);if(!getState().roomCode&&!view.classList.contains('active'))toast('¡Ya podés jugar '+(s.total-s.r===1?'la final':s.total-s.r===2?'la semifinal':roundLabel(s.r,s.total))+'! Entrá al torneo.');}
  }
  refresh();
 }
 function current(){
  const now=Date.now(),list=Object.entries(data).filter(([,t])=>isCup(t)&&t.status!=='canceled');
  const by=(status,key)=>list.filter(([,t])=>t.status===status).sort((a,b)=>key(a[1])-key(b[1]))[0];
  const ended=list.filter(([,t])=>t.status==='done'&&now-(t.finishedAt||0)<12*3600000).sort((a,b)=>b[1].finishedAt-a[1].finishedAt)[0];
  return (by('playing',t=>t.startsAt)||by('open',t=>t.startsAt)||ended)?.[0]||null;
 }
 function refresh(){paintCard();render();}

 // ---- The lobby card ----
 function paintCard(){
  const tid=current(),t=tid&&data[tid];card.hidden=!t;if(!t)return;
  const now=Date.now(),me=t.players?.[uid()],signed=!!me&&!me.hold,count=seats(t,now).length;let label,right;
  if(t.status==='open'){label=(dayKey(t.startsAt)===dayKey(now)?'Hoy':shortDay(t.startsAt))+' '+hour(t.startsAt)+' hs';
   right=(signed?'<span class="flash-count-ok">✓ Estás adentro</span>':count>=t.size?'<span>completo</span>':'<b class="flash-count-cta">Inscribirse</b>')+'<span class="flash-count-in"><b>'+count+'</b> de '+t.size+'</span>';}
  else if(t.status==='playing'){const s=standing(t,uid());label='<i class="flash-live"></i>En vivo · '+roundLabel(s.now,s.total);right=s.kind==='play'?'<b class="flash-count-cta">¡Te toca!</b>':'<span>ver</span><b>partidos</b>';}
  else{label='Terminó';right='<span>ganó</span><b>'+esc(t.champion?.name||'—')+'</b>';}
  const html='<span class="flash-cup" aria-hidden="true">🏆</span><span class="flash-text"><span class="flash-when">'+label+'</span><span class="flash-name">'+esc(t.name)+'</span><span class="flash-sub">'+t.size+' jugadores · eliminación'+(t.prize?' · Premio: '+esc(t.prize):'')+'</span></span><span class="flash-count">'+right+'</span>';
  if(card.dataset.html!==html){card.innerHTML=html;card.dataset.html=html;}
  card.classList.toggle('is-live',t.status==='playing');card.classList.toggle('is-signup',t.status==='open'&&!signed);card.classList.toggle('is-signed',t.status==='open'&&signed);
 }
 card.addEventListener('click',()=>{const tid=current();if(tid)open(tid);});

 // ---- The screen ----
 function open(tid=current()){if(!tid)return;if(openTid!==tid)people=false;openTid=tid;showView('cup-view');watchScores();render();trackUsage('cup-open');}
 // Scores of the matches in play: the lobby's own list (one connection, however many matches there are).
 function watchScores(){if(scoresOff)return;scoresOff=liveTables().watchLobby(()=>{if(view.classList.contains('active'))render();});}
 new MutationObserver(()=>{if(!view.classList.contains('active')){scoresOff?.();scoresOff=null;closeWatch();}}).observe(view,{attributes:true,attributeFilter:['class']});
 $('cup-back')?.addEventListener('click',()=>{openTid=null;back=null;showView('welcome-view');});

 function paint(html){if(body.dataset.html===html)return;body.innerHTML=html;body.dataset.html=html;tick();}
 function render(){
  if(!openTid||!view.classList.contains('active'))return;
  const t=data[openTid];
  if(!isCup(t)||t.status==='canceled'){paint('<div class="flash-empty"><span>🏆</span><b>'+(t?'El torneo se canceló':'Este torneo ya no está disponible')+'</b>'+(t?.cancelReason?'<small>'+esc(t.cancelReason)+'</small>':'')+'</div>');return;}
  $('cup-title').textContent=t.name||'Torneo';
  $('cup-subtitle').textContent='Eliminación directa · '+t.size+' jugadores';
  paint(t.status==='open'?before(t):during(t));
  paintWatchNotice();
 }
 const until=(ms,cls='')=>'<b class="'+cls+'" data-until="'+ms+'"></b>';
 function tick(){for(const n of document.querySelectorAll('#cup-body [data-until],.cup-dialog [data-until]')){const text=clock(Number(n.dataset.until)-Date.now());if(n.textContent!==text)n.textContent=text;}}
 function before(t){
  const now=Date.now(),list=seats(t,now),me=t.players?.[uid()],signed=!!me&&!me.hold,full=list.length>=t.size,closed=t.startsAt<=now;
  const cells=Array.from({length:t.size},(_,i)=>{const p=list[i];return p?'<span class="cup-seat'+(p.held?' held':'')+(p.uid===uid()?' mine':'')+'" title="'+esc(p.name)+'">'+face(p)+'</span>':'<span class="cup-seat free"></span>';}).join('');
  const action=signed?'<div class="flash-ok"><span>✓</span><div><b>Estás adentro</b><small>El '+esc(longDay(t.startsAt).toLowerCase())+' a las '+hour(t.startsAt)+' entrá acá y tocá <em>Jugar</em>.</small></div></div>'
   :closed?'<button class="flash-btn is-locked" type="button" disabled>Está por empezar</button>'
   :full?'<button class="flash-btn is-locked" type="button" disabled>Torneo completo</button>'
   :'<button class="flash-btn" data-act="join" type="button">Inscribirme</button>';
  return '<div class="flash-cols"><div class="flash-col"><section class="flash-hero cup-hero"><div class="cup-size"><b>'+t.size+'</b><span>jugadores</span></div>'+
   '<div class="flash-times"><div><small>Día</small><b class="cup-day">'+esc(longDay(t.startsAt))+'</b></div><span></span><div><small>Hora</small><b>'+hour(t.startsAt)+'</b></div></div>'+
   '<div class="cup-lasts">⏱️ Dura <b>'+durationText(t)+'</b></div>'+
   '<div class="flash-info"><div><small>Entrada</small><b>Gratis</b></div><div><small>Premio</small><b>'+(t.prize?esc(t.prize):'—')+'</b></div><div><small>Partidas a</small><b>'+t.targetPoints+' pts</b></div></div>'+
   '<div class="cup-in">Empieza en '+until(t.startsAt)+'</div></section><div class="flash-actions">'+action+'</div></div>'+
   '<div class="flash-col"><section class="flash-box cup-fill"><header><h3>Se va llenando</h3><b>'+list.length+'<i> de '+t.size+'</i></b></header><div class="flash-bar"><i style="width:'+Math.round(list.length/t.size*100)+'%"></i></div>'+
   '<div class="cup-seats n'+t.size+'">'+cells+'</div><p class="cup-left">'+(full?'¡Completo!':t.size-list.length===1?'Queda 1 lugar':'Quedan '+(t.size-list.length)+' lugares')+(list.some(p=>p.held)?' · hay gente decidiendo':'')+'</p>'+
   (list.length?'<button class="flash-link" data-act="people" type="button">'+(people?'Ocultar los nombres':'Ver quiénes están')+'</button>':'')+(people?'<ul class="cup-names">'+list.map(p=>'<li>'+face(p)+'<span>'+esc(p.name)+(p.uid===uid()?' (vos)':'')+(p.held?' <em>decidiendo…</em>':'')+'</span></li>').join('')+'</ul>':'')+'</section>'+
   how(t)+(signed?'<button class="flash-link" data-act="leave" type="button">Salir del torneo</button>':'')+'</div></div>';
 }
 function how(t){
  const total=Math.log2(t.size),names=Array.from({length:total},(_,r)=>roundLabel(r,total)).join(' → ');
  const rule=(n,text)=>'<div class="flash-rule"><i>'+n+'</i><span>'+text+'</span></div>';
  return '<section class="flash-box"><h3>Cómo se juega</h3>'+rule(1,'El que gana pasa, el que pierde queda afuera: <b>'+names+'</b>.')+
   rule(2,'Cada ronda empieza cuando <b>terminaron todos</b> los partidos de la anterior.')+
   rule(3,'Cuando se activa tu botón tenés <b>3 minutos</b> para sentarte. Si no llegás, pasa tu rival.')+
   rule(4,'Mientras esperás podés <b>mirar los partidos</b> que se están jugando.')+
   (t.showRules&&t.rules?'<button class="flash-ghost" data-act="bases" type="button">📄 Bases del torneo</button>':'')+'</section>';
 }

 // Only the tables where both already sat down (one still waiting is listed too, without its players).
 const playingNow=()=>{try{return Object.fromEntries(Object.entries(liveTables().lobbyPlaying()||{}).filter(([,l])=>Object.keys(l?.players||{}).length>=2));}catch{return {};}};
 const scoreOf=(m,live,side)=>{if(m.status==='done')return m.points&&m[side]&&m[side].uid in m.points?m.points[m[side].uid]:null;const l=live[m.code];if(!l)return null;const seat=Object.keys(l.players||{}).find(k=>l.players[k]?.uid===m[side]?.uid);return seat?Number(l.scores?.[seat])||0:null;};
 function matchCard(t,m,live){
  const on=m.status==='ready'&&!!live[m.code],me=involves(m,uid());
  const row=side=>{const p=m[side],s=scoreOf(m,live,side),other=scoreOf(m,live,side==='a'?'b':'a'),win=m.status==='done'?m.winner&&m.winner===p?.uid:on&&s>other;
   return '<div class="playing-row'+(win?' lead':'')+(m.status==='done'&&!win?' lost':'')+'">'+(p?face(p,'cup-face'):'<span class="flash-av cup-face empty">?</span>')+'<span class="playing-names">'+esc(p?.name||'—')+(p&&p.uid===uid()?' (vos)':'')+'</span><span class="playing-score">'+(s==null?(m.status==='done'&&win?'✓':''):s)+'</span></div>'+(on?'<div class="playing-bar"><i style="width:'+Math.min(100,Math.round((s||0)/t.targetPoints*100))+'%"></i></div>':'');};
  const foot={walkover:'No se presentó el rival',none:'No se presentó nadie',admin:'Lo decidió el organizador'}[m.reason];
  const head=on?'<span><i class="flash-live"></i> En vivo</span><span class="cup-see">Mirar ›</span>':m.status==='done'?'<span>Terminado</span><span>'+(foot||'')+'</span>':'<span>Por empezar</span><span>'+(m.deadline?until(m.deadline):'')+'</span>';
  const inside='<div class="playing-meta">'+head+'</div>'+row('a')+row('b');
  return on&&!me?'<button type="button" class="playing-card cup-match on" data-watch="'+esc(m.code)+'">'+inside+'</button>':'<article class="playing-card cup-match'+(me?' me':'')+'">'+inside+'</article>';
 }
 function during(t){
  const id=uid(),s=standing(t,id),rounds=asList(t.rounds).map(asList),total=rounds.length,live=playingNow();let hero;
  const locked='<button class="flash-btn is-locked" type="button" disabled>🔒 '+(s.r!=null?playLabel(s.r,total):'')+'</button>';
  if(t.status==='done')hero='<section class="flash-hero done"><div class="flash-trophy">🏆</div><div class="flash-k">'+(t.champion?'Ganó la copa':'Terminó')+'</div><div class="flash-champ-name">'+esc(t.champion?.name||'Nadie ganó la copa')+'</div>'+(s.kind==='champion'?'<div class="flash-hours">¡Ganaste el torneo! La copa ya está en Mis estadísticas.</div>':'')+'</section>';
  else if(s.kind==='play'){const started=!!live[s.match.code];
   hero='<section class="flash-hero live"><div class="flash-k">'+roundLabel(s.r,total)+' · te toca</div><div class="cup-vs"><div>'+face({uid:id,name:t.players?.[id]?.name},'big')+'<b>Vos</b></div><i>VS</i><div>'+face(s.rival,'big')+'<b>'+esc(s.rival?.name)+'</b></div></div>'+
    (started?'':'<div class="flash-hours">Tenés '+until(s.match.deadline,'cup-sit')+' para sentarte</div>')+'<button class="flash-btn" data-act="play" type="button">'+(started?'Volver a la mesa':playLabel(s.r,total))+'</button></section>';}
  else if(s.kind==='opening')hero='<section class="flash-hero"><div class="flash-k">'+roundLabel(s.r,total)+'</div><button class="flash-btn is-locked" type="button" disabled>Preparando tu mesa…</button></section>';
  else if(s.kind==='wait')hero='<section class="flash-hero"><div class="flash-k">'+(s.bye?'Pasás directo':'¡Ganaste! Seguís adentro')+'</div>'+locked+'<div class="flash-hours">Se activa cuando '+(total-s.now<=2?'termine ':'terminen ')+ofRound(s.now,total)+' · '+(s.left===1?'falta <b>1</b> partido':'faltan <b>'+s.left+'</b> partidos')+'</div></section>';
  else hero='<section class="flash-hero"><div class="flash-k">'+(s.kind==='out'?'Llegaste a '+ofRound(s.r,total):'Mirando el torneo')+'</div><div class="flash-hours">'+(s.kind==='out'?'Gracias por jugar. ':'')+'Podés mirar los partidos que quedan.</div></section>';
  const path='<ol class="cup-path">'+rounds.map((r,i)=>{const over=r.every(m=>m.status==='done');return '<li class="'+(over?'over':i===s.now?'now':'')+'"><i>'+(over?'✓':'')+'</i><span>'+roundLabel(i,total)+'</span></li>';}).join('')+'<li class="cup-goal'+(t.status==='done'?' over':'')+'"><i>🏆</i><span>Copa</span></li></ol>';
  const open=t.status==='playing'?(rounds[s.now]||[]).filter(m=>(m.status==='ready'||m.status==='pending-table')&&!involves(m,id)):[],on=open.filter(m=>live[m.code]),soon=open.filter(m=>!live[m.code]);
  const section=(title,list)=>list.length?'<h2 class="flash-h">'+title+' <small>'+list.length+'</small></h2><div class="cup-list">'+list.map(m=>matchCard(t,m,live)).join('')+'</div>':'';
  const lastOver=rounds.reduce((last,r,i)=>r.some(m=>m.status==='done'&&m.reason!=='bye')?i:last,0),shown=showRound[openTid]??lastOver,results=(rounds[shown]||[]).filter(m=>m.status==='done'&&m.reason!=='bye'),byes=(rounds[shown]||[]).filter(m=>m.reason==='bye').map(m=>(m.a||m.b)?.name);
  const chips='<div class="cup-chips">'+rounds.map((r,i)=>'<button type="button" data-round="'+i+'" class="'+(i===shown?'on':'')+'"'+(r.some(m=>m.status==='done')?'':' disabled')+'>'+roundLabel(i,total)+'</button>').join('')+'</div>';
  return '<div class="flash-cols"><div class="flash-col">'+path+hero+section('Están jugando',on)+section('Por empezar',soon)+'</div>'+
   '<div class="flash-col"><h2 class="flash-h">Resultados</h2>'+chips+(results.length?'<div class="cup-list">'+results.map(m=>matchCard(t,m,live)).join('')+'</div>':'<p class="flash-note">Todavía no terminó ningún partido de esta ronda.</p>')+
   (byes.length?'<p class="flash-note">Pasaron directo: '+esc(byes.join(', '))+'</p>':'')+(t.showRules&&t.rules?'<button class="flash-ghost" data-act="bases" type="button">📄 Bases del torneo</button>':'')+'</div></div>';
 }
 body.addEventListener('click',event=>{
  const b=event.target.closest('button');if(!b||b.disabled)return;
  const tid=openTid,t=data[tid];if(!t)return;
  if(b.dataset.watch){watch(b.dataset.watch);return;}
  if(b.dataset.round){showRound[tid]=Number(b.dataset.round);render();return;}
  const act=b.dataset.act;
  if(act==='join')void join(tid);
  else if(act==='play')void play(b);
  else if(act==='people'){people=!people;render();}
  else if(act==='bases')bases(t);
  else if(act==='leave'){if(b.dataset.sure!=='1'){b.dataset.sure='1';b.textContent='Tocá de nuevo para salir y dejar tu lugar';return;}b.disabled=true;api('tournamentPlayer',{action:'leave',tid}).then(()=>toast('Saliste del torneo. Tu lugar quedó libre.')).catch(e=>{b.disabled=false;toast(e?.message||'No pudimos sacarte del torneo.',true);});}
 });
 async function play(button){
  const s=standing(data[openTid],uid());if(s.kind!=='play'||busy)return;
  busy=true;const label=button?.textContent;if(button){button.disabled=true;button.textContent='Entrando…';}
  try{closeWatch();trackUsage('cup-play');await enterMatch(s.match.code);}
  catch(error){toast(error?.message||'No pudimos entrar a la mesa.',true);}
  finally{busy=false;if(button?.isConnected){button.disabled=false;button.textContent=label;}}
 }

 // ---- Windows over the screen ----
 function windowed(id,html){
  let d=document.getElementById(id);
  if(!d){d=document.createElement('dialog');d.id=id;d.className='flash-bases cup-dialog';document.body.append(d);}
  if(d.dataset.html!==html){d.innerHTML=html;d.dataset.html=html;}
  if(!d.open)d.showModal();tick();return d;
 }
 function bases(t){
  const d=windowed('cup-bases','<div class="flash-bases-in"><header><h3>Bases</h3><button type="button" data-close aria-label="Cerrar">✕</button></header><div class="flash-bases-text">'+basesView(t.rules,t).outerHTML+'</div><button class="flash-btn" type="button" data-close>Entendido</button></div>');
  d.onclick=e=>{if(e.target===d||e.target.closest('[data-close]'))d.close();};
 }
 // «Inscribirme»: the seat is held at once; the person reads when it is and how long it lasts, and says yes or no.
 async function join(tid){
  if(busy)return;busy=true;const t=data[tid];let asking=true,answered=false,timer=null;
  const text=held=>'<div class="flash-bases-in cup-ask"><h3>'+(held?'Te guardamos un lugar':'Guardando tu lugar…')+'</h3><p>El torneo es el <b>'+esc(longDay(t.startsAt).toLowerCase())+'</b> a las <b>'+hour(t.startsAt)+'</b>.</p><div class="cup-ask-time"><small>Dura aproximadamente</small><b>'+durationText(t)+'</b></div><p>Si llegás a la final vas a jugar hasta el último partido. ¿Tenés ese tiempo disponible?</p>'+
   '<button class="flash-btn" type="button" data-yes'+(held?'':' disabled')+'>Sí, acepto</button><button class="flash-ghost" type="button" data-no>No puedo, dejar el lugar</button>'+(held?'<small class="cup-hold">Tu lugar queda guardado '+until(held)+'</small>':'<small class="cup-hold">Un momento…</small>')+'</div>';
  const d=windowed('cup-ask',text(null));
  const finish=()=>{asking=false;busy=false;clearTimeout(timer);d.oncancel=d.onclick=null;if(d.open)d.close();};
  let holding=null;
  // No, or closing the notice: the seat goes back (after the hold was made, if it was still on its way).
  const refuse=()=>{if(answered)return;answered=true;finish();void holding.then(got=>got&&!got.joined?api('tournamentPlayer',{action:'refuse',tid}):null).then(()=>toast('Tu lugar quedó libre.')).catch(()=>{});};
  d.oncancel=e=>{e.preventDefault();refuse();};
  d.onclick=async e=>{
   if(e.target.closest('[data-no]')){refuse();return;}
   const yes=e.target.closest('[data-yes]');if(!yes||yes.disabled||answered)return;
   answered=true;clearTimeout(timer);yes.disabled=true;yes.textContent='Confirmando…';d.querySelector('[data-no]').disabled=true;
   try{await api('tournamentPlayer',{action:'accept',tid});finish();trackUsage('cup-join');toast('¡Listo, estás adentro!');}
   catch(error){finish();toast(error?.message||'No pudimos inscribirte.',true);}
  };
  holding=api('tournamentPlayer',{action:'hold',tid}).catch(error=>{if(asking){answered=true;finish();toast(error?.message||'No pudimos guardarte un lugar.',true);}return null;});
  const got=await holding;if(!got||!asking)return;
  if(got.joined){answered=true;finish();toast('Ya estás adentro.');return;}
  // The server's clock and the phone's may differ: count what is left, not the hour.
  const left=Math.max(5000,got.until-(got.now||Date.now())-3000);windowed('cup-ask',text(Date.now()+left));
  timer=setTimeout(refuse,left);
 }

 // ---- Watching a match ----
 let watching=null;
 function closeWatch(){
  if(!watching)return;const w=watching;watching=null;clearTimeout(w.timer);w.off?.();
  if(getState().roomCode!==w.code)liveTables().closeTable(w.code);
  const d=document.getElementById('cup-watch');if(d?.open)d.close();
 }
 function watch(code){
  if(getState().roomCode)return;closeWatch();
  const w=watching={code,tid:openTid,room:null,off:null,timer:null};
  const d=windowed('cup-watch','<div class="flash-bases-in cup-watch"><header><h3><i class="flash-live"></i> En vivo</h3><button type="button" data-close aria-label="Cerrar">✕</button></header><div class="cup-notice"></div><div class="cup-felt"><p class="flash-note">Entrando a mirar…</p></div></div>');
  d.onclick=e=>{if(e.target===d||e.target.closest('[data-close]'))closeWatch();else if(e.target.closest('[data-go]'))void play(null);};
  d.onclose=()=>{if(watching===w)closeWatch();};
  w.off=liveTables().watchTable(code,({room})=>{if(watching!==w)return;if(room)w.room=room;paintTable(w,room);});
  trackUsage('cup-watch');paintWatchNotice();
 }
 function paintTable(w,now){
  const felt=document.querySelector('#cup-watch .cup-felt'),room=w.room;if(!felt||!room)return;
  const v=tableView(room),t=data[w.tid],over=v.over||!now;
  const cardHtml=(c,cls='')=>'<i class="cup-card sprite-card '+cls+'" style="'+esc(cardStyle(c))+'"></i>';
  const winner=over?(room.matchResult?.winner||['player1','player2'].sort((a,b)=>(room.scores?.[b]||0)-(room.scores?.[a]||0))[0]):null;
  const seat=k=>{const p=room.players?.[k]||{};
   return '<div class="cup-player'+(room.turn===k&&!over?' turn':'')+'">'+face(p)+'<b>'+esc(p.name||'Jugador')+'</b><span class="cup-backs" aria-label="'+v.left[k]+' cartas en la mano">'+'<i></i>'.repeat(over?0:Math.min(3,v.left[k]))+'</span><strong>'+(Number(room.scores?.[k])||0)+'</strong></div>';};
  const row=k=>'<div class="cup-row">'+[0,1,2].map(i=>v.played[k][i]?cardHtml(v.played[k][i],v.played[k][i].won?'won':''):'<i class="cup-card none"></i>').join('')+'</div>';
  const html=seat('player2')+(over?'<div class="cup-over"><span>🏅</span><b>Ganó '+esc(room.players?.[winner]?.name||'')+'</b><small>Se cierra solo…</small></div>'
   :'<div class="cup-mid"><div>'+row('player2')+row('player1')+'</div><div class="cup-muestra">'+(v.muestra?cardHtml(v.muestra):'')+'<small>Muestra</small></div></div><p class="cup-said">'+esc(v.said)+'</p>')+seat('player1')+'<p class="cup-to">Partida a '+(room.targetPoints||t?.targetPoints)+' puntos</p>';
  if(felt.dataset.html!==html){felt.innerHTML=html;felt.dataset.html=html;}
  if(over&&!w.timer)w.timer=setTimeout(()=>{if(watching===w)closeWatch();},WATCH_END_MS);
 }
 // My round opened while I was watching: the button is right there.
 function paintWatchNotice(){
  const box=document.querySelector('#cup-watch .cup-notice');if(!box||!watching)return;
  const s=standing(data[watching.tid],uid()),html=s.kind==='play'?'<button class="flash-btn" type="button" data-go>¡Ya podés! '+playLabel(s.r,s.total)+'</button>':'';
  if(box.dataset.html!==html){box.innerHTML=html;box.dataset.html=html;}
  // The match is over for the tournament too (a table that closed without saying so).
  const m=asList(data[watching.tid]?.rounds).flatMap(asList).find(x=>x.code===watching.code);
  if(m?.status==='done'&&!watching.timer){const w=watching;w.timer=setTimeout(()=>{if(watching===w)closeWatch();},WATCH_END_MS);}
 }

 // ---- The end of a match: the result for 5 seconds, then back here ----
 let ending=null;
 const endLabel=()=>ending?'Volver al torneo ('+Math.max(1,Math.ceil((ending.at-Date.now())/1000))+')':'Volver al torneo';
 function ended(room){
  const tid=room?.tournament?.tid;if(!tid||!owns(tid))return null;
  const code=getState().roomCode;if(ending?.code!==code)ending={code,tid,at:Date.now()+END_SECONDS*1000};
  return endLabel();
 }
 // A table of the tournament was left (the result was seen, the rival never came, the person went back).
 // The game shows the lobby twice on the way out (at once, and again when its list is ready): both give way to the tournament.
 let seated=null,back=null;
 function giveBack(){
  if(!back)return;
  if(Date.now()>back.until||getState().roomCode){back=null;return;}
  if($('welcome-view').classList.contains('active')){const {tid}=back;if(--back.times<1)back=null;open(tid);}
 }
 function step(){
  const st=getState(),tid=st.roomCode?st.room?.tournament?.tid:null;
  if(tid&&owns(tid))seated=tid;
  else if(seated&&!st.roomCode){back={tid:seated,until:Date.now()+4000,times:2};seated=null;ending=null;}
  giveBack();
  if(ending){
   if(st.roomCode!==ending.code)ending=null;
   else{const b=$('decline-rematch');if(b&&b.textContent!==endLabel())b.textContent=endLabel();
    if(Date.now()>=ending.at){ending.at=Date.now()+2000;void leaveFinished();}}
  }
 }
 setInterval(()=>{step();tick();},250);
 // At once when a table gives way to the lobby, so the lobby is never seen in between.
 new MutationObserver(()=>{if(seated||back)step();}).observe($('welcome-view'),{attributes:true,attributeFilter:['class']});
 // Holds that run out and closed lists change with the hour alone.
 setInterval(()=>{if(current())refresh();},5000);

 // A notification of the tournament was tapped: its data may still be on its way.
 function pushed(tid,other){
  const until=Date.now()+8000,look=()=>{if(owns(tid)){open(tid);return;}if(data[tid]||Date.now()>until){other();return;}setTimeout(look,300);};look();
 }
 return {follow,open,owns,ended,pushed};
}
