// Torneo relámpago in the game (see functions/flash-core.cjs). Only the people the administrator added
// (myTournaments/{uid}) see it: a card in the lobby with the hour and a countdown, and a screen with
//  - before the start: the countdown, the hours, the prize, how it is played, who signed up and «Anotarme»;
//  - while it is on: your place and points, «Jugar» (paired at random with another player who is looking),
//    and the live table of everyone signed up.
// Looking for a game: the tournamentPlayer callable ({action:'seek'}) every 20 s while looking; once paired,
// tournaments/{tid}/live/{uid} gets the code of the table and the game goes straight in.
import {basesView,flashBases} from './bases.js?v=1';
const ZONE='America/Montevideo';
const SEEK_EVERY_MS=20000;
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const hour=ms=>new Date(ms).toLocaleTimeString('es-UY',{timeZone:ZONE,hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const dayName=ms=>{const s=new Date(ms).toLocaleDateString('es-UY',{timeZone:ZONE,weekday:'long'});return s.charAt(0).toUpperCase()+s.slice(1);};
const longDay=ms=>new Date(ms).toLocaleDateString('es-UY',{timeZone:ZONE,weekday:'long',day:'numeric',month:'long'});
const sameDay=(a,b)=>new Date(a).toLocaleDateString('es-UY',{timeZone:ZONE})===new Date(b).toLocaleDateString('es-UY',{timeZone:ZONE});
// 02:14:35, or 12:48 under an hour; days when it is far.
function clock(ms){
 const left=Math.max(0,Math.ceil(ms/1000)),d=Math.floor(left/86400),h=Math.floor(left%86400/3600),m=Math.floor(left%3600/60),s=left%60;
 const two=n=>String(n).padStart(2,'0');
 if(d)return d+(d===1?' día ':' días ')+two(h)+':'+two(m)+' h';
 return (h?two(h)+':':'')+two(m)+':'+two(s);
}
const winValue=streak=>(Number(streak)||0)>=2?3:2;
// The table: points, then wins, then fewer games, then who got there first. Everyone signed up is in it.
function ranking(t){
 const rows=new Map();
 for(const [uid,p] of Object.entries(t?.players||{}))if(p)rows.set(uid,{uid,name:p.name||'Jugador',pj:0,g:0,pts:0,streak:0,at:0});
 for(const [uid,r] of Object.entries(t?.board||{}))if(r)rows.set(uid,{...(rows.get(uid)||{uid}),...r,uid,name:r.name||rows.get(uid)?.name||'Jugador'});
 return [...rows.values()].sort((a,b)=>b.pts-a.pts||b.g-a.g||a.pj-b.pj||(a.at||Infinity)-(b.at||Infinity)||a.name.localeCompare(b.name,'es')).map((r,i)=>({...r,pos:i+1}));
}
const COLORS=['#e8c983','#9fd8b5','#f0a6a6','#a6c8f0','#c8a6f0','#f0d0a6','#a6f0e0','#f0a6d6','#d6f0a6'];
const colorOf=uid=>{let h=0;for(const c of String(uid))h=(h*31+c.charCodeAt(0))>>>0;return COLORS[h%COLORS.length];};
const initial=name=>esc((String(name||'?').trim()[0]||'?').toUpperCase());

export function installFlashTourney({$,showView,services,getState,api,enterMatch,toast,trackUsage=()=>{}}){
 const card=$('flash-entry'),view=$('flash-view'),body=$('flash-body');
 if(!card||!view||!body)return {follow:async()=>{},open(){},owns:()=>false};
 let followed=null,stops=[],mine={},data={},current=null,openTid=null,busy=false;
 // Looking for a game: the tournament, and the timer that says so again every 20 s.
 let seeking=null,seekTimer=null,entering=null;
 const stop=list=>{for(const s of list.splice(0))try{s();}catch{}};

 // The tournament to show: the one on now, else the next one, else one that ended in the last 12 hours.
 function pick(){
  const now=Date.now(),list=Object.entries(data).filter(([,t])=>t?.kind==='flash'&&t.status!=='canceled').map(([tid,t])=>({tid,t}));
  const on=list.filter(x=>x.t.status==='playing'||x.t.status==='closing').sort((a,b)=>a.t.startsAt-b.t.startsAt)[0];
  const next=list.filter(x=>x.t.status==='open').sort((a,b)=>a.t.startsAt-b.t.startsAt)[0];
  const ended=list.filter(x=>x.t.status==='done'&&now-(x.t.finishedAt||x.t.closesAt)<12*3600000).sort((a,b)=>b.t.closesAt-a.t.closesAt)[0];
  return (on||next||ended)?.tid||null;
 }

 async function follow(){
  const uid=getState().uid;if(uid===followed)return;
  stop(stops);stopSeeking(false);followed=uid;mine={};data={};current=null;refresh();
  if(!uid)return;
  const fb=await services(),inner=new Map();
  stops.push(fb.onValue(fb.ref(fb.db,'myTournaments/'+uid),snap=>{
   mine=snap.val()||{};
   for(const [tid,off] of inner)if(!mine[tid]){off();inner.delete(tid);delete data[tid];}
   for(const tid of Object.keys(mine))if(!inner.has(tid))inner.set(tid,fb.onValue(fb.ref(fb.db,'tournaments/'+tid),s=>{data[tid]=s.val();changed(tid);},()=>{delete data[tid];refresh();}));
   refresh();
  },()=>{}));
  stops.push(()=>{for(const off of inner.values())off();inner.clear();});
 }

 // A tournament changed: paired? straight into the table. The game is over or it closed: stop looking.
 function changed(tid){
  const t=data[tid],uid=getState().uid,live=t?.live?.[uid];
  if(seeking===tid&&live?.code&&entering!==live.code){entering=live.code;stopSeeking(false);void go(live.code);}
  if(seeking===tid&&(t?.status!=='playing'))stopSeeking(false);
  refresh();
 }
 async function go(code){
  try{trackUsage('flash-play');await enterMatch(code);}
  catch(error){toast(error?.message||'No pudimos entrar a la mesa del torneo.',true);entering=null;render();}
 }

 // ---- Looking for a game ----
 async function seek(tid){
  if(getState().roomCode){toast('Salí de tu mesa actual para jugar el torneo.',true);return;}
  seeking=tid;render();
  const ask=async()=>{
   if(seeking!==tid||data[tid]?.live?.[getState().uid])return;
   try{await api('tournamentPlayer',{action:'seek',tid});}
   catch(error){if(seeking===tid){stopSeeking(false);toast(error?.message||'No pudimos buscar partida.',true);}}
  };
  await ask();
  clearInterval(seekTimer);seekTimer=setInterval(ask,SEEK_EVERY_MS);
 }
 function stopSeeking(tell=true){
  const tid=seeking;seeking=null;clearInterval(seekTimer);seekTimer=null;
  if(tell&&tid)void api('tournamentPlayer',{action:'stop-seek',tid}).catch(()=>{});
  render();
 }

 // ---- The lobby card ----
 function refresh(){
  current=pick();
  const t=current&&data[current];
  card.hidden=!t;
  if(t)paintCard(t);
  render();
 }
 function paintCard(t){
  const now=Date.now();
  let label,count,sub;
  const signed=!!t.players?.[getState().uid];
  // Before the start: «Inscribirse» until you sign up; then «Estás anotado» and how long until it starts.
  if(t.status==='open'){label=(sameDay(t.startsAt,now)?'Hoy':dayName(t.startsAt))+' '+hour(t.startsAt)+' hs';count=(signed?'<span class="flash-count-ok">✓ Estás anotado</span>':'<b class="flash-count-cta">Inscribirse</b>')+'<span class="flash-count-in">empieza en <b>'+clock(t.startsAt-now)+'</b></span>';}
  else if(t.status==='playing'){label='<i class="flash-live"></i>En vivo';count='<span>termina en</span><b>'+clock(t.closesAt-now)+'</b>';}
  else if(t.status==='closing'){label='<i class="flash-live"></i>Últimas partidas';count='<span>tabla</span><b>en vivo</b>';}
  else{label='Terminó';count='<span>ver</span><b>tabla</b>';}
  sub=t.prize?'Gratis · Premio: '+esc(t.prize):'Entrada gratis';
  const html='<span class="flash-cup" aria-hidden="true">🏆</span><span class="flash-text"><span class="flash-when">'+label+'</span><span class="flash-name">'+esc(t.name)+'</span><span class="flash-sub">'+sub+'</span></span><span class="flash-count">'+count+'</span>';
  if(card.innerHTML!==html)card.innerHTML=html;
  card.classList.toggle('is-live',t.status==='playing'||t.status==='closing');
  card.classList.toggle('is-signup',t.status==='open'&&!signed);card.classList.toggle('is-signed',t.status==='open'&&signed);
 }
 card.addEventListener('click',()=>{if(current)open(current);});

 // ---- The screen ----
 function open(tid=current){if(!tid)return;openTid=tid;render();showView('flash-view');}
 function close(){openTid=null;}
 $('flash-back')?.addEventListener('click',()=>{close();showView('welcome-view');});

 function render(){
  if(!openTid)return;
  const t=data[openTid],uid=getState().uid;
  if(!t){body.innerHTML='<div class="flash-empty"><span>🏆</span><b>Este torneo ya no está disponible</b></div>';return;}
  const now=Date.now(),signed=!!t.players?.[uid],count=Object.keys(t.players||{}).length;
  const title=$('flash-title');if(title)title.textContent=t.name||'Torneo';
  const sub=$('flash-subtitle');if(sub)sub.textContent='Torneo relámpago · '+longDay(t.startsAt);
  if(t.status==='open')body.innerHTML=before(t,signed,count,now);
  else body.innerHTML=during(t,uid,signed,now);
  wire(t,signed);
 }
 const chips=(t,count)=>'<div class="flash-chips"><span>👥 <b>'+count+'</b> '+(count===1?'jugador':'jugadores')+'</span><span>🎯 Partidas a <b>'+(t.targetPoints||10)+'</b></span>'+(t.prize?'<span>🎁 <b>'+esc(t.prize)+'</b></span>':'<span>Entrada <b>gratis</b></span>')+'</div>';
 const progress=(t,now)=>Math.max(0,Math.min(100,(now-t.startsAt)/Math.max(1,t.closesAt-t.startsAt)*100));
 // Bases: the whole rules of a torneo relámpago, in a window over the screen (the administrator's, or the automatic ones).
 function openBases(t){
  let d=document.getElementById('flash-bases');
  if(!d){d=document.createElement('dialog');d.id='flash-bases';d.className='flash-bases';document.body.append(d);
   d.addEventListener('click',e=>{if(e.target===d||e.target.closest('[data-close]'))d.close();});}
  d.innerHTML='<div class="flash-bases-in"><header><h3>Bases · '+esc(t.name||'Torneo')+'</h3><button type="button" data-close aria-label="Cerrar">✕</button></header><div class="flash-bases-text">'+basesView(flashBases(t),t).outerHTML+'</div><button class="flash-btn" type="button" data-close>Entendido</button></div>';
  if(!d.open)d.showModal();
 }
 function rules(t,open){
  return '<details class="flash-box flash-rules"'+(open?' open':'')+'><summary>Cómo se juega</summary>'+ruleList(t)+'</details>';
 }
 function ruleList(t){
  return '<div class="flash-rule"><i>1</i><span>Anotate antes de las <b>'+hour(t.startsAt)+'</b>. A esa hora se cierra la lista.</span></div>'+
   '<div class="flash-rule"><i>2</i><span>Desde las <b>'+hour(t.startsAt)+'</b> tocá <b>Jugar</b> y te toca un rival al azar entre los anotados. Jugá todas las que quieras.</span></div>'+
   '<div class="flash-rule"><i>3</i><span>Cada ganada vale <b>2 puntos</b>. Con 2 ganadas seguidas, las siguientes valen <b>3</b> hasta que pierdas.</span></div>'+
   '<div class="flash-rule"><i>4</i><span>A las <b>'+hour(t.closesAt)+'</b> no empiezan más partidas. Las que están en juego terminan y suman.</span></div>'+
   '<div class="flash-rule"><i>🏆</i><span>El que tenga <b>más puntos</b> al terminar el torneo sale <b>campeón</b>.</span></div>'+
   '<div class="flash-rule"><i>📊</i><span>Vas a ver la <b>tabla en vivo</b> en todo momento.</span></div>';
 }
 const basesBtn='<button class="flash-ghost" data-act="bases" type="button">📄 Bases del torneo</button>';
 // Before the start: everyone signed up, in the order they signed up, all at 0.
 function signupTable(t){
  const uid=getState().uid,list=Object.entries(t.players||{}).map(([id,p])=>({uid:id,name:p?.name||'Jugador',at:Number(p?.at)||0})).sort((a,b)=>a.at-b.at||a.name.localeCompare(b.name,'es'));
  if(!list.length)return '<div class="flash-empty"><span>🃏</span><b>Todavía no se anotó nadie</b><small>Los que se anoten van a aparecer acá.</small></div>';
  return '<section class="flash-table"><div class="flash-thead"><span>#</span><span>Jugador</span><span>PJ</span><span>G</span><span>Pts</span></div>'+list.map((r,i)=>'<div class="flash-row'+(r.uid===uid?' mine':'')+'"><span class="flash-p">'+(i+1)+'</span><span class="flash-who"><span class="flash-av" style="background:'+colorOf(r.uid)+'">'+initial(r.name)+'</span><span class="flash-nm"><em>'+esc(r.name)+(r.uid===uid?' (vos)':'')+'</em></span></span><span>0</span><span>0</span><span class="flash-pt">0</span></div>').join('')+'</section>';
 }
 function before(t,signed,count,now){
  const start=hour(t.startsAt),end=hour(t.closesAt);
  return '<div class="flash-cols"><div class="flash-col"><section class="flash-hero"><div class="flash-k">Empieza en</div><div class="flash-big" data-count="'+t.startsAt+'">'+clock(t.startsAt-now)+'</div>'+
   '<div class="flash-sched"><div class="flash-day">'+esc(dayName(t.startsAt))+'</div><div class="flash-times"><div><small>Comienzo</small><b>'+start+'</b></div><span class="flash-arrow">→</span><div><small>Fin</small><b>'+end+'</b></div></div></div>'+
   '<div class="flash-info"><div><small>Entrada</small><b>Gratis</b></div><div><small>Premio</small><b>'+(t.prize?esc(t.prize):'—')+'</b></div><div><small>Partidas a</small><b>'+(t.targetPoints||10)+' pts</b></div></div></section>'+
   (signed?'<div class="flash-ok"><span>✓</span><div><b>Estás anotado</b><small>A las '+start+' tocá <em>Jugar</em> acá.</small></div></div>'
    :'<div class="flash-actions"><button class="flash-btn" data-act="join" type="button">Anotarme</button></div>')+
   '<div class="flash-facts"><div><span>🏆</span><b>Más puntos</b><small>sale campeón</small></div><div><span>🔥</span><b>2 pts</b><small>por ganada<br>3 en racha</small></div><button type="button" data-act="bases"><span>📄</span><b>Bases</b><small>ver reglas</small></button></div>'+
   '</div><div class="flash-col">'+
   '<h2 class="flash-h flash-h-live"><span><i class="flash-live"></i>Tabla en vivo</span><small>'+count+(count===1?' anotado':' anotados')+'</small></h2>'+signupTable(t)+
   (signed?'<div class="flash-actions"><button class="flash-link" data-act="leave" type="button">Salir del torneo</button></div>':'')+'</div></div>';
 }
 function during(t,uid,signed,now){
  const list=ranking(t),me=list.find(r=>r.uid===uid),live=t.live?.[uid];
  let hero;
  if(t.status==='done'){
   const champ=t.champion?list.find(r=>r.uid===t.champion.uid)||t.champion:null;
   hero='<section class="flash-hero done"><div class="flash-trophy">🏆</div><div class="flash-k">'+(champ?'Campeón':'Terminó')+'</div><div class="flash-champ-name">'+esc(champ?.name||'Sin campeón')+'</div>'+'</section>';
  }else if(t.status==='closing'){
   hero='<section class="flash-hero live"><div class="flash-k"><i class="flash-live"></i>Últimas partidas</div><div class="flash-big small">Cerrando</div><div class="flash-hours">Ya no empiezan partidas nuevas. Las que se están jugando terminan y suman.</div></section>';
  }else{
   hero='<section class="flash-hero live"><div class="flash-k"><i class="flash-live"></i>En vivo · termina en</div><div class="flash-big" data-count="'+t.closesAt+'">'+clock(t.closesAt-now)+'</div><div class="flash-bar"><i style="width:'+progress(t,now).toFixed(1)+'%"></i></div></section>';
  }
  let act='';
  if(signed&&me)act+='<div class="flash-me"><div class="flash-pos">'+me.pos+'º</div><div class="flash-me-text"><b>Tu lugar</b><span>'+me.g+(me.g===1?' ganada':' ganadas')+' · '+(me.pj-me.g)+(me.pj-me.g===1?' perdida':' perdidas')+(me.streak?' · <em>🔥 '+me.streak+(me.streak===1?' seguida':' seguidas')+'</em>':'')+'</span></div><div class="flash-pts">'+me.pts+'<span>puntos</span></div></div>';
  if(t.status==='playing'&&signed){
   if(live?.code)act+='<button class="flash-btn" data-act="enter" type="button">Entrar a mi partida</button><p class="flash-hint">Contra <b>'+esc(live.rival||'tu rival')+'</b></p>';
   else if(live)act+='<button class="flash-btn" disabled type="button"><i class="flash-spin"></i>Armando la mesa…</button>';
   else if(seeking===openTid)act+='<button class="flash-btn is-seeking" disabled type="button"><i class="flash-spin"></i>Buscando rival…</button><button class="flash-link" data-act="stop" type="button">Dejar de buscar</button>';
   else act+='<button class="flash-btn" data-act="seek" type="button">Jugar</button><p class="flash-hint">Tu próxima ganada vale <b>'+winValue(me?.streak)+' puntos</b></p>';
  }else if(t.status==='playing')act+='<div class="flash-notice"><span>🔒</span><div><b>La inscripción cerró a las '+hour(t.startsAt)+'</b><small>No estás anotado en este torneo. Podés seguir la tabla en vivo.</small></div></div>';
  else if(t.status==='closing'&&live?.code)act+='<button class="flash-btn" data-act="enter" type="button">Entrar a mi partida</button><p class="flash-hint">Tu partida todavía suma</p>';
  const rows=list.map(r=>{
   const l=t.live?.[r.uid],tag=l?'<span class="flash-tag on">jugando</span>':t.queue?.[r.uid]&&t.status==='playing'?'<span class="flash-tag">buscando</span>':'';
   return '<div class="flash-row'+(r.pos<=3&&r.pts>0?' gold':'')+(r.uid===uid?' mine':'')+'"><span class="flash-p">'+r.pos+'</span><span class="flash-who"><span class="flash-av" style="background:'+colorOf(r.uid)+'">'+initial(r.name)+'</span><span class="flash-nm"><em>'+esc(r.name)+(r.uid===uid?' (vos)':'')+'</em>'+((r.streak>=2||tag)?'<small>'+(r.streak>=2?'<span class="flash-fire">🔥 '+r.streak+' seguidas</span>':'')+tag+'</small>':'')+'</span></span><span>'+r.pj+'</span><span>'+r.g+'</span><span class="flash-pt">'+r.pts+'</span></div>';
  }).join('');
  const table=rows?'<section class="flash-table"><div class="flash-thead"><span>#</span><span>Jugador</span><span>PJ</span><span>G</span><span>Pts</span></div>'+rows+'</section>'
   :'<div class="flash-empty"><span>🃏</span><b>Nadie se anotó en este torneo</b><small>Cuando haya jugadores, acá vas a ver la tabla en vivo.</small></div>';
  const done=t.status==='done';
  return '<div class="flash-cols"><div class="flash-col">'+hero+(act?'<div class="flash-actions">'+act+'</div>':'')+'</div><div class="flash-col"><h2 class="flash-h">Tabla</h2>'+table+(done?'<div class="flash-actions">'+basesBtn+'</div>':'')+'</div></div>';
 }
 function wire(t,signed){
  for(const b of body.querySelectorAll('[data-act]'))b.addEventListener('click',async()=>{
   const act=b.dataset.act;if(busy)return;
   if(act==='bases')return openBases(t);
   if(act==='seek')return seek(openTid);
   if(act==='stop')return stopSeeking(true);
   if(act==='enter'){const code=t.live?.[getState().uid]?.code;if(code)return go(code);return;}
   busy=true;b.disabled=true;
   try{
    if(act==='join'){await api('tournamentPlayer',{action:'pay',tid:openTid});trackUsage('flash-join');toast('¡Listo, estás anotado!');}
    if(act==='leave'){await api('tournamentPlayer',{action:'leave',tid:openTid});toast('Saliste del torneo.');}
   }catch(error){toast(error?.message||'No se pudo completar.',true);b.disabled=false;}
   finally{busy=false;}
  });
 }

 // The countdowns move every second (only what shows the time is redrawn).
 setInterval(()=>{
  const t=current&&data[current];if(t&&!card.hidden)paintCard(t);
  if(!openTid||!view.classList.contains('active'))return;
  const o=data[openTid];if(!o)return;
  const big=body.querySelector('.flash-big');
  if(o.status==='open'){if(Date.now()>=o.startsAt){render();return;}if(big)big.textContent=clock(o.startsAt-Date.now());}
  if(o.status==='playing'){if(big)big.textContent=clock(o.closesAt-Date.now());const bar=body.querySelector('.flash-bar i');if(bar)bar.style.width=progress(o,Date.now()).toFixed(1)+'%';}
 },1000);

 return {follow,open,owns:tid=>data[tid]?.kind==='flash'};
}
