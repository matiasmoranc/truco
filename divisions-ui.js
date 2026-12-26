// Divisionales in the game (rules in divisions.js; only the table server writes divisions/{uid}):
// - the card in the lobby under Lobby Virtual: the season's games and the strip of wins;
// - the Divisionales screen: the strip in big, the games, and the strip of every divisional;
// - promotion, relegation and champion, shown once when they happen ("Seguir" and × close);
// - the champion can share or download an image with the cup;
// - shields and cups of any player for the notebook, the friend card and Mis estadísticas.
// The strip: square n is "if you win n": red goes down, yellow stays, green goes up, gold with a cup is champion.
// The squares already won are framed in white.
import {DIVISIONS,DIVISION_COLORS,cleanRules,SEASON_GAMES,DIVISION_LEVEL,RIVAL_GAMES,divisionState,winsOf,stripZone,cupCount,rivalFull,playsAll} from './divisions.js?v=20261223-necesarios';
import {levelFor} from './levels.js?v=20261225-niveles';

const CUP_PATH='M18 6h28v6h8v6a10 10 0 0 1-10 10h-1a13 13 0 0 1-9 7v7h8v6H22v-6h8v-7a13 13 0 0 1-9-7h-1A10 10 0 0 1 10 18v-6h8Zm-2 12a4 4 0 0 0 2 3.5V18Zm30 0v3.5a4 4 0 0 0 2-3.5Z';
let gradientId=0;
export function cupSvg(cls='dv-cup',number='1'){
 const id='dvg'+(++gradientId);
 return `<svg class="${cls}" viewBox="0 0 64 64" aria-hidden="true"><defs><linearGradient id="${id}" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#fff0b0"/><stop offset=".5" stop-color="#f2c24c"/><stop offset="1" stop-color="#b9821c"/></linearGradient></defs><path d="${CUP_PATH}" fill="url(#${id})" stroke="#7a5512" stroke-width="1.5"/><rect x="18" y="54" width="28" height="6" rx="1.5" fill="#5b3b1e"/>${number?`<text x="32" y="25" text-anchor="middle" font-family="DM Sans,sans-serif" font-weight="800" font-size="11" fill="#7a5512">${number}</text>`:''}</svg>`;
}
const SMALL_CUP='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3h10v3h3v2a4 4 0 0 1-4 4h-.3A5 5 0 0 1 13 14.9V18h3v3H8v-3h3v-3.1A5 5 0 0 1 8.3 12H8a4 4 0 0 1-4-4V6h3Zm-1 5a2 2 0 0 0 1 1.7V8Zm12 0v1.7A2 2 0 0 0 18 8Z" fill="#6b4a08"/></svg>';
// A divisional's shield (size: sm, md, lg, xl).
// The 2-games-per-rival rule shows only once the tables server applies it (it publishes apart).
const RIVAL_LIVE=true;

export function shieldHtml(div,size='md'){
 const n=Number(div)||10,c=DIVISION_COLORS[n]||DIVISION_COLORS[10];
 return `<span class="dv-shield dv-${size}" aria-label="Divisional ${n}"><svg viewBox="0 0 46 54" aria-hidden="true"><path d="M23 2 43 9v17c0 13-9 22-20 26C12 48 3 39 3 26V9Z" fill="${c}" stroke="#fff8" stroke-width="2"/><path d="M23 7 38 12v14c0 10-7 17-15 20" fill="none" stroke="#fff5" stroke-width="2"/></svg><b>${n}</b></span>`;
}
export function stripHtml(div,wins=0,big=false,need=DIVISIONS[div]){
 let out='';
 for(let n=1;n<=SEASON_GAMES;n++){const z=stripZone(div,n,need);out+=`<i class="${z}${n<=wins?' won':''}">${z==='c'?SMALL_CUP:''}</i>`;}
 return `<div class="dv-strip${big?' big':''}" aria-label="${wins} ganados">${out}</div>`;
}
export function dotsHtml(games){
 let out='';for(let i=0;i<SEASON_GAMES;i++){const r=games[i];out+=r==='w'?'<span class="w">✓</span>':r==='l'?'<span class="l">✕</span>':'<span></span>';}
 return `<div class="dv-dots">${out}</div>`;
}
const plural=(n,one,many)=>n+' '+(n===1?one:many);
const gameLine=s=>{const w=winsOf(s.games),l=s.games.length-w;return plural(w,'ganado','ganados')+' · '+plural(l,'perdido','perdidos');};
const nextGame=s=>Math.min(SEASON_GAMES,s.games.length+1);
const MONTHS=['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
const longDate=at=>{const d=new Date(at);return d.getDate()+' de '+MONTHS[d.getMonth()]+' de '+d.getFullYear();};
const shortDate=at=>{const d=new Date(at);return d.getDate()+' '+MONTHS[d.getMonth()].slice(0,3)+'.';};
const escapeHtml=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

// myLevel: the player's level; below 10 nothing of the divisionales shows.
export function installDivisions({$,document,services,getState,myLevel=()=>0,playerName=()=>'',toast=()=>{}}){
 // rules: today's (divisionRules, set in the admin panel); a season already going keeps its own (mine.need).
 // plan: what the player chose for every divisional, 'full' (always 10 games) or 'short' (only the needed ones); null: as always.
 let mine=null,raw=null,off=null,listening=null,rules=cleanRules(null),plan=null;const cache=new Map();
 const unlocked=()=>Number(myLevel())>=DIVISION_LEVEL;
 const card=$('division-card');

 // The lobby card.
 function renderCard(){
  if(!card)return;
  // Below level DIVISION_LEVEL (signed in, level known): in its place, a notice of the level they start at and how far I am.
  const level=Number(myLevel())||0;
  if(listening&&level>0&&!unlocked()){
   card.hidden=false;card.classList.add('dv-lock');card.setAttribute('aria-label','Divisionales a partir del nivel '+DIVISION_LEVEL+'. Estás en el nivel '+level+'. Ver tu nivel');
   card.innerHTML=`<span class="dv-lock-shield"><svg viewBox="0 0 46 54" aria-hidden="true"><path d="M23 2 43 9v17c0 13-9 22-20 26C12 48 3 39 3 26V9Z" fill="#3a4a42" stroke="#fff4" stroke-width="2"/><text x="23" y="34" text-anchor="middle" font-size="20" font-weight="800" fill="#8fa196">?</text></svg><em aria-hidden="true">🔒</em></span>
    <span class="dv-lock-b"><span class="dv-lock-t"><span>Divisionales</span> a partir del nivel ${DIVISION_LEVEL}</span><span class="dv-lock-s">Ganá partidas para subir de nivel</span>
    <span class="dv-lock-p">Nivel ${level}<span class="dv-lock-bar"><i style="width:${Math.round(level/DIVISION_LEVEL*100)}%"></i></span>Nivel ${DIVISION_LEVEL}</span></span>`;
   return;
  }
  card.classList.remove('dv-lock');
  if(!mine||!unlocked()){card.hidden=true;return;}
  const s=mine;card.hidden=false;
  card.innerHTML=`<span class="dv-card-t"><b>Divisional</b><i aria-hidden="true">›</i></span><span class="dv-card-l">${shieldHtml(s.div,'lg')}</span>
   <span class="dv-card-r"><span class="dv-lbl"><span>Partidos</span><span>${gameLine(s)}</span></span>${dotsHtml(s.games)}
   <span class="dv-lbl"><span>Ganados</span></span>${stripHtml(s.div,winsOf(s.games),false,s.need)}</span>
   <span class="dv-note">Solo cuentan partidas contra usuarios nivel ${DIVISION_LEVEL} o superior</span>`;
  card.setAttribute('aria-label','Divisional '+s.div+', partido '+nextGame(s)+' de '+SEASON_GAMES+'. Ver divisionales');
 }

 // The Divisionales screen.
 const screen=document.createElement('dialog');screen.className='dv-dialog';document.body.append(screen);
 screen.addEventListener('click',e=>{if(e.target===screen)screen.close();});
 function openScreen(){
  const s=mine||divisionState(null,rules),w=winsOf(s.games),next=rules[s.div];
  const changed=next.join()!==s.need.join()?`<p class="dv-rule">Cambiaron las reglas de esta divisional. Tu temporada termina con las que empezó. Desde la próxima: ${s.div===10?'':'no descender '+next[0]+' · '}${s.div===1?'campeón':'ascender'} ${next[1]}.</p>`:'';
  const ladder=[1,2,3,4,5,6,7,8,9,10].map(n=>`<div class="dv-row${n===s.div?' me':''}">${shieldHtml(n,'sm')}${stripHtml(n,n===s.div?w:0,false,n===s.div?s.need:rules[n])}</div>`).join('');
  const cups=cupCount(s),all=playsAll(s.div,plan);
  screen.innerHTML=`<div class="dv-screen"><div class="dv-head"><h2>Divisionales</h2><button class="account-close" type="button" aria-label="Cerrar">×</button></div>
   <div class="dv-hero">${shieldHtml(s.div,'xl')}<div><h3>Divisional ${s.div}</h3><p>${gameLine(s).replace(' · ',', ')}</p>${cups?`<p class="dv-cups-line">🏆 ${plural(cups,'vez campeón','veces campeón')}</p>`:''}</div></div>
   <div class="dv-lbl"><span>Tus ganados</span><span>${w} de ${SEASON_GAMES}</span></div>${stripHtml(s.div,w,true,s.need)}${changed}
   <div class="dv-lbl"><span>Tus partidos</span><span>${s.games.length} de ${SEASON_GAMES}</span></div>${dotsHtml(s.games)}
   <div class="dv-plan" role="group" aria-label="Partidos de cada temporada"><button type="button" data-plan="full" aria-pressed="${all}">Jugar los 10 partidos</button><button type="button" data-plan="short" aria-pressed="${!all}">Solo los partidos necesarios</button></div>
   <div class="dv-lbl"><span>Ganados que pide cada divisional (de ${SEASON_GAMES})</span></div><div class="dv-ladder">${ladder}</div>
   <div class="dv-legend"><span><i class="d"></i>Descendés</span><span><i class="s"></i>Te quedás</span><span><i class="u"></i>Ascendés</span><span><i class="c"></i>Campeón</span></div>
   <p class="dv-rule">Solo cuentan partidas 1 contra 1 contra usuarios nivel ${DIVISION_LEVEL} o superior. Abandonar cuenta como perdida.${RIVAL_LIVE?'<br>Contra una misma persona solo cuentan las primeras '+RIVAL_GAMES+' partidas en cada divisional.':''}</p></div>`;
  screen.querySelector('.account-close').onclick=()=>screen.close();
  for(const b of screen.querySelectorAll('[data-plan]'))b.onclick=()=>choosePlan(b.dataset.plan);
  if(!screen.open)screen.showModal();
 }
 // The table server reads it when a season starts (divisionPlan/{uid}); the listener draws the screen again.
 async function choosePlan(value){
  const uid=getState().uid;if(!uid||value===plan)return;
  try{const fb=await services();await fb.set(fb.ref(fb.db,'divisionPlan/'+uid),value);}
  catch{toast('No se pudo guardar. Probá de nuevo.');}
 }
 card?.addEventListener('click',()=>{if(unlocked())openScreen();else $('level-open')?.click();});

 // Promotion, relegation, staying (a new season in the same divisional) and champion: once, right when it happens.
 const eventDialog=document.createElement('dialog');eventDialog.className='dv-event';document.body.append(eventDialog);
 function confetti(){let out='';const colors=['#ffd77a','#3ddc84','#7fd6e8','#f0b4ff','#e0645a','#fff'];
  for(let i=0;i<46;i++)out+=`<i style="left:${Math.random()*100}%;background:${colors[i%colors.length]};animation-delay:${(Math.random()*1.6).toFixed(2)}s;animation-duration:${(2.4+Math.random()*1.8).toFixed(2)}s;transform:rotate(${Math.round(Math.random()*360)}deg)"></i>`;
  return `<div class="dv-confetti" aria-hidden="true">${out}</div>`;}
 function showEvent(ev){
  const s=mine||divisionState(null,rules),cups=cupCount(s);
  const kind=ev.kind,champ=kind==='champ',up=kind==='up',kept=kind==='end';
  const played=plural(ev.games,'partido','partidos');
  const top=champ?`<div class="dv-tag gold">🏆 CAMPEÓN</div>${cupSvg('dv-cup big')}<h2>¡Campeón de la<br>Divisional 1!</h2><p>Ganaste ${ev.wins} de ${played} · tu ${cups}.ª copa</p>
    <div class="dv-share"><button type="button" data-share>📤 Compartir</button><button type="button" data-download>⬇ Descargar</button></div>`
   :kept?`<div class="dv-tag stay">● TE MANTENÉS</div><div class="dv-arrow">${shieldHtml(ev.to,'xl')}</div>
    <h2>Seguís en la<br>Divisional ${ev.to}</h2><p>Ganaste ${ev.wins} de ${played}.${ev.games<SEASON_GAMES?` Ya no podías ${ev.to===1?'salir campeón':'subir'}${ev.to===10?'':' ni bajar'}, así que la temporada terminó antes.`:''} ¡Arranca una nueva temporada!</p>`
   :`<div class="dv-tag ${up?'up':'down'}">${up?'▲ ASCENSO':'▼ DESCENSO'}</div><div class="dv-arrow">${up?`${shieldHtml(ev.from,'lg')}<span>→</span>${shieldHtml(ev.to,'xl')}`:`${shieldHtml(ev.to,'xl')}<span>←</span>${shieldHtml(ev.from,'lg')}`}</div>
    <h2>${up?`¡Subiste a la<br>Divisional ${ev.to}!`:`Bajaste a la<br>Divisional ${ev.to}`}</h2><p>Ganaste ${ev.wins} de ${played}.${up?'':' ¡A recuperarla!'}</p>`;
  const need=mine&&mine.div===ev.to?mine.need:rules[ev.to],[stay,goUp]=need;
  eventDialog.className='dv-event '+(champ?'champ':up?'up':kept?'stay':'down');
  eventDialog.innerHTML=`${champ||up?'<div class="dv-rays" aria-hidden="true"></div>'+confetti():''}<button class="dv-x" type="button" aria-label="Cerrar">×</button>
   <div class="dv-event-body">${top}<div class="dv-season"><small>Tu nueva temporada${champ?' · Divisional 1':' · '+SEASON_GAMES+' partidos'}</small>${stripHtml(ev.to,0,true,need)}${ev.to===10?'':`<div class="dv-season-txt"><span>No descender: <b>${stay}</b></span><span>${ev.to===1?'Campeón':'Ascender'}: <b>${goUp}</b></span></div>`}</div></div>
   <button class="button primary dv-go" type="button">Seguir</button>`;
  const close=()=>eventDialog.close();
  eventDialog.querySelector('.dv-x').onclick=close;eventDialog.querySelector('.dv-go').onclick=close;
  eventDialog.querySelector('[data-share]')?.addEventListener('click',()=>shareChampion(ev,'share'));
  eventDialog.querySelector('[data-download]')?.addEventListener('click',()=>shareChampion(ev,'download'));
  const open=()=>{if(eventDialog.open)return;if(document.querySelector('dialog[open]')){setTimeout(open,1500);return;}eventDialog.showModal();};
  open();
 }
 function checkEvent(uid){
  const ev=raw?.event;if(!unlocked()||!ev||!['up','down','champ','end'].includes(ev.kind)||!Number(ev.at))return;
  const key='truco-division-seen-'+uid;let seen=0;
  try{seen=Number(localStorage.getItem(key))||0;if(ev.at>seen)localStorage.setItem(key,String(ev.at));}catch{}
  if(ev.at<=seen||Date.now()-ev.at>3*86400000)return;
  showEvent(ev);
 }

 // The champion's image (1080 × 1350): the cup, the name, how it went, the date and the page of the game.
 async function championImage(ev){
  const W=1080,H=1350,canvas=document.createElement('canvas');canvas.width=W;canvas.height=H;const g=canvas.getContext('2d');
  try{await document.fonts?.load('800 80px "DM Sans"');}catch{}
  const bg=g.createRadialGradient(W/2,H*.35,0,W/2,H*.35,H*.8);bg.addColorStop(0,'#7a5e22');bg.addColorStop(.55,'#2f2b16');bg.addColorStop(1,'#121810');g.fillStyle=bg;g.fillRect(0,0,W,H);
  g.save();g.translate(W/2,H*.36);g.fillStyle='rgba(255,215,122,.10)';for(let a=0;a<36;a+=2){g.beginPath();g.moveTo(0,0);g.arc(0,0,H,a*Math.PI/18,(a+1)*Math.PI/18);g.closePath();g.fill();}g.restore();
  const text=(t,y,size,color,weight=800)=>{g.font=`${weight} ${size}px "DM Sans",system-ui,sans-serif`;g.fillStyle=color;g.textAlign='center';g.fillText(t,W/2,y);};
  text('TRUCO',112,52,'#ffd77a');text('Uruguayo',160,34,'#f3ead2',600);
  g.save();g.translate(W/2-190,210);g.scale(380/64,380/64);
  const cg=g.createLinearGradient(0,0,0,64);cg.addColorStop(0,'#fff0b0');cg.addColorStop(.5,'#f2c24c');cg.addColorStop(1,'#b9821c');
  g.shadowColor='rgba(255,207,90,.55)';g.shadowBlur=8;g.fillStyle=cg;g.fill(new Path2D(CUP_PATH));g.shadowBlur=0;
  g.lineWidth=1.5;g.strokeStyle='#7a5512';g.stroke(new Path2D(CUP_PATH));g.fillStyle='#5b3b1e';g.fillRect(18,54,28,6);
  g.font='800 11px "DM Sans",sans-serif';g.fillStyle='#7a5512';g.textAlign='center';g.fillText('1',32,25);g.restore();
  text('Campeón',720,96,'#fff3d0');text('Divisional 1',820,96,'#fff3d0');
  const name=String(playerName()||'');g.font='800 54px "DM Sans",sans-serif';const nw=Math.min(800,g.measureText(name).width+80);
  g.fillStyle='rgba(0,0,0,.4)';g.strokeStyle='rgba(255,215,122,.45)';g.lineWidth=3;g.beginPath();g.roundRect(W/2-nw/2,870,nw,96,48);g.fill();g.stroke();text(name,936,54,'#fff');
  text(`Ganó ${ev.wins} de ${ev.games} partidos · ${longDate(ev.at)}`,1040,38,'#e9dfc6',600);
  const sq=58,gap=10,x0=W/2-(sq*10+gap*9)/2;
  for(let n=1;n<=10;n++){const z=stripZone(1,n,ev.need||DIVISIONS[1]),x=x0+(n-1)*(sq+gap);
   g.fillStyle=z==='d'?'#e0645a':z==='s'?'#e8c341':'#e2ae3c';g.beginPath();g.roundRect(x,1090,sq,sq,10);g.fill();
   if(n<=ev.wins){g.strokeStyle='#fff';g.lineWidth=5;g.stroke();}}
  text('trucouruguayo.uy',1290,36,'rgba(255,215,122,.85)',700);
  return new Promise(r=>canvas.toBlob(r,'image/png'));
 }
 async function shareChampion(ev,how){
  try{
   const blob=await championImage(ev),file=new File([blob],'campeon-truco-uruguayo.png',{type:'image/png'});
   if(how==='share'&&navigator.canShare?.({files:[file]})){
    try{await navigator.share({files:[file],title:'¡Campeón de la Divisional 1!',text:'¡Salí campeón de la Divisional 1 en Truco Uruguayo! trucouruguayo.uy'});}catch(e){if(e?.name!=='AbortError')throw e;}
    return;
   }
   const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=file.name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),4000);
   if(how==='share')toast('Tu navegador no deja compartir la imagen: la descargamos para que la subas.');
  }catch(e){toast(e?.message||'No pudimos armar la imagen.');}
 }

 // Anyone's divisional and cups (read once a minute at most).
 // always: also when I am below level 6 myself (someone's card in "Están jugando").
 async function of(uid,{always=false}={}){
  if((!always&&!unlocked())||!uid||typeof uid!=='string'||uid.startsWith('house_')||uid.startsWith('bot:'))return null;
  if(uid===getState().uid)return mine?{div:mine.div,cups:cupCount(mine)}:null;
  const hit=cache.get(uid);if(hit&&Date.now()-hit.at<60000)return hit.value;
  const fb=await services(),[snap,points]=await Promise.all([fb.get(fb.ref(fb.db,'divisions/'+uid)),fb.get(fb.ref(fb.db,'levels/'+uid+'/points'))]),s=divisionState(snap.val());
  const value=levelFor(Number(points.val())||0).level>=DIVISION_LEVEL?{div:s.div,cups:cupCount(s)}:null;cache.set(uid,{at:Date.now(),value});return value;
 }
 const cachedOf=uid=>!unlocked()?null:uid===getState().uid&&mine?{div:mine.div,cups:cupCount(mine)}:cache.get(uid)?.value||null;
 // The shield and cups next to a name.
 const badge=(info,size='sm')=>info&&unlocked()?`<span class="dv-badge">${shieldHtml(info.div,size)}${info.cups?`<span class="dv-cupcount">🏆 ${info.cups}</span>`:''}</span>`:'';

 // Mis estadísticas: the current divisional and the shelf of cups.
 function shelf(){
  if(!unlocked())return null;
  const s=mine||divisionState(null,rules),list=Object.values(s.cups||{}).sort((a,b)=>a.at-b.at),box=document.createElement('div');box.className='dv-stats';
  // No cups yet: one dim cup and a grey line; each cup won shows lit, with its date.
  box.innerHTML=`<div class="dv-shelf"><div class="dv-shelf-t"><span>🏆 Copas de campeón</span>${list.length?`<small>${plural(list.length,'campeonato','campeonatos')}</small>`:''}</div>
   <div class="dv-cups">${list.length?list.map(c=>`<div>${cupSvg('')}<span>${shortDate(c.at)}</span></div>`).join(''):`<div class="empty">${cupSvg('','')}</div>`}</div>${list.length?'':'<p class="dv-cups-none">Aún no tenés copas de divisional</p>'}</div>
   <button class="dv-now" type="button">${shieldHtml(s.div,'md')}<span>Divisional actual <b>${s.div}</b><small>Mejor divisional: ${s.best}${list.length?' · campeón '+plural(list.length,'vez','veces'):''}</small></span><i>›</i></button>`;
  box.querySelector('.dv-now').onclick=openScreen;
  return box;
 }

 async function start(){
  const uid=getState().uid;if(!uid||listening===uid)return;stop();listening=uid;
  const fb=await services();if(listening!==uid)return;
  // The rules first (they come before the record), so a season without games shows today's from the start.
  let got=false;const update=()=>{if(!got)return;mine=divisionState(raw,rules,plan);renderCard();if(screen.open)openScreen();};
  const offRules=fb.onValue(fb.ref(fb.db,'divisionRules'),snap=>{rules=cleanRules(snap.val());update();},()=>{});
  const offMine=fb.onValue(fb.ref(fb.db,'divisions/'+uid),snap=>{raw=snap.val();got=true;update();checkEvent(uid);},()=>{});
  const offPlan=fb.onValue(fb.ref(fb.db,'divisionPlan/'+uid),snap=>{plan=snap.val();update();},()=>{});
  off=()=>{offRules();offMine();offPlan();};
 }
 function stop(){off?.();off=null;listening=null;mine=null;raw=null;plan=null;renderCard();}
 // A 1 vs 1 game just started against someone already played ${RIVAL_GAMES} times in this divisional: a notice
 // says it will not count (once per game, rematches included; the rival must be level DIVISION_LEVEL or more to matter).
 const warned=new Set();let banner=null;
 function checkTable(state){
  if(!RIVAL_LIVE)return;
  const room=state?.room;
  if(!room||state.learning||state.localGame||!room.managedCredits||room.mode==='2v2'||room.status!=='started'||!unlocked()||!raw)return;
  const key=String(room.creditMatch?.id||room.table||'')+':'+String(room.matchNumber||1);if(warned.has(key))return;
  const me=state.playerId,other=me==='player1'?'player2':me==='player2'?'player1':null,rival=other&&room.players?.[other]?.uid;
  if(!rival)return;warned.add(key);
  if(!rivalFull(raw,rival))return;
  of(rival).then(info=>{if(info)notice('Ya jugaste '+RIVAL_GAMES+' veces en esta divisional contra esta persona. Este partido no contará para la divisional.');}).catch(()=>{});
 }
 function notice(text){
  banner?.remove();banner=document.createElement('div');banner.className='dv-banner';banner.setAttribute('role','status');
  banner.innerHTML=shieldHtml(mine?.div||10,'sm')+'<span class="dv-banner-text"></span>';banner.querySelector('.dv-banner-text').textContent=text;
  document.body.append(banner);const b=banner;setTimeout(()=>{b.classList.add('out');setTimeout(()=>b.remove(),500);},7000);
 }
 // The level changed: the card shows or hides.
 const refresh=()=>{renderCard();if(raw&&listening)checkEvent(listening);};
 return {start,stop,refresh,checkTable,of,cachedOf,badge,shelf,open:openScreen,shieldHtml,championImage};
}
