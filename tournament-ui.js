// Private tournaments in the game (see functions/tournament.cjs). Only the people the administrator added
// (myTournaments/{uid}) see the Torneo button. One screen per tournament:
// - a strip with the steps (Inscripción → Grupos → Copa → Campeón),
// - a big card that says what to do now (sign up and pay, wait for the start, play your match, wait for your
//   rival, how you did, the champion),
// - tabs: how it is played / players before it starts; then the groups (table + fixture), the cup by round,
//   the matches being played with their live score, and the rules.
// The groups and the bracket are drawn by tournament-view.js (shared with the admin panel).
// In the apps too (only for the people added); a paid entry opens Mercado Pago in the system browser.
// The Torneos section (tournamentSection/everyone or tournamentViewers/{uid}) also shows the public tournaments
// (publicTournaments/{tid}), among them the open ones: no sign-up, open your table or sit at one that waits
// (tournamentTables/{tid}), win winsNeeded in a row and you are a champion.
import {leftText,cupPreview,qualifyLine,icon,iel,drawPreview,drawFor,pathView,pathNodes,asList,el,avatar,stepper,standing,groupBox,roundBox,currentRound,roundName,liveList,matchCard,planFor,formatBlurb,formatOf,FORMAT_NAMES,progress} from './tournament-view.js?v=20261208-mesa1';
import {basesView} from './bases.js?v=1';
const ZONE='America/Montevideo';
const shortWhen=ms=>new Date(ms).toLocaleString('es-UY',{timeZone:ZONE,weekday:'short',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',hourCycle:'h23'})+' h';
const when=ms=>new Date(ms).toLocaleString('es-UY',{timeZone:ZONE,weekday:'long',day:'numeric',month:'long',hour:'2-digit',minute:'2-digit',hourCycle:'h23'})+' h';
const money=n=>'$U '+Number(n||0).toLocaleString('es-UY');
// A tournament with price 0 is free (people just sign up); an empty prize means no prize.
const isFree=t=>!(Number(t?.price)>0);
const priceText=t=>isFree(t)?'Gratis':money(t.price);
function countdown(ms){
 const left=ms-Date.now();if(left<=60000)return 'Empieza en un momento';
 const min=Math.round(left/60000),d=Math.floor(min/1440),h=Math.floor(min%1440/60),m=min%60;
 return 'Empieza en '+(d?d+(d===1?' día ':' días '):'')+(h?h+' h ':'')+(!d&&m?m+' min':'');
}
const MAX_WATCHED=24;

export function installTournamentScreen({document,$,showView,services,getState,api,liveTables,enterMatch,hostOpen=null,toast,trackUsage=()=>{}}){
 const button=$('tournament-entry'),view=$('tournament-view'),body=$('tournament-body');
 if(!button||!view||!body)return {open(){}};
 const native=!!globalThis.trucoNative?.isNative;
 // Back from Mercado Pago (?torneo=id): that tournament opens once it loads.
 let returning=new URLSearchParams(location.search).get('torneo');
 // From my table in the Lobby Virtual (?partido=code): straight into that match once the tournament loads.
 let playCode=new URLSearchParams(location.search).get('partido');
 let champions={},section='now',mine={},data={},entries={},stops=[],watchers=new Map(),live={},watching=false,openTid=null;
 // The Torneos section: on for everyone or for the people added; pub: the public tournaments on now or ahead;
 // tables: the tables of each open tournament.
 let sectionOn=false,pub={},tables={};
 // What each tournament shows: the tab, the group and the round chosen.
 const ui={};
 const uiFor=tid=>ui[tid]||={tab:null,group:null,round:null};
 const stop=list=>{for(const s of list.splice(0))try{s();}catch{}};

 // Signed in: follow myTournaments/{uid}; each tournament and the person's entry follow while listed.
 let followed=null;
 async function follow(){
  const uid=getState().uid;if(uid===followed)return;
  stop(stops);followed=uid;mine={};data={};entries={};sectionOn=false;pub={};tables={};refreshButton();
  void followNudges(uid).catch(()=>{});
  if(!uid)return;
  const fb=await services();
  const inner=new Map();
  // The section and, while on, its public tournaments (open or being played).
  let everyone=false,viewer=false,pubOff=null;
  const sectionChanged=()=>{const on=everyone||viewer;if(on===sectionOn)return;sectionOn=on;pubOff?.();pubOff=null;pub={};
   if(on)pubOff=fb.onValue(fb.ref(fb.db,'publicTournaments'),s=>{pub=Object.fromEntries(Object.entries(s.val()||{}).filter(([,status])=>status==='open'||status==='playing'));sync();},()=>{});
   sync();};
  stops.push(fb.onValue(fb.ref(fb.db,'tournamentSection/everyone'),s=>{everyone=s.val()===true;sectionChanged();},()=>{}));
  stops.push(fb.onValue(fb.ref(fb.db,'tournamentViewers/'+uid),s=>{viewer=s.exists();sectionChanged();},()=>{}));
  stops.push(()=>{pubOff?.();pubOff=null;});
  stops.push(fb.onValue(fb.ref(fb.db,'myTournaments/'+uid),snap=>{mine=snap.val()||{};sync();},()=>{}));
  function sync(){
   const want={...pub,...mine};
   for(const [tid,off] of inner)if(!want[tid]){off();inner.delete(tid);delete data[tid];delete entries[tid];delete tables[tid];}
   for(const tid of Object.keys(want))if(!inner.has(tid)){
    const a=fb.onValue(fb.ref(fb.db,'tournaments/'+tid),s=>{data[tid]=s.val();refreshButton();render();
     if(returning===tid&&data[tid]){returning=null;const url=new URL(location.href);url.searchParams.delete('torneo');url.searchParams.delete('partido');history.replaceState(null,'',url);setTimeout(()=>{open(tid);playFromLink(tid);},300);}},()=>{});
    const b=fb.onValue(fb.ref(fb.db,'tournamentEntries/'+tid+'/'+uid),s=>{entries[tid]=s.val();render();},()=>{});
    // The tables of an open tournament (only readable for the section).
    const c=pub[tid]?fb.onValue(fb.ref(fb.db,'tournamentTables/'+tid),s=>{tables[tid]=s.val()||{};render();},()=>{}):()=>{};
    inner.set(tid,()=>{a();b();c();});
   }
   refreshButton();render();
  }
  stops.push(()=>{for(const off of inner.values())off();inner.clear();});
  // Every finished tournament (tournamentChampions/{tid}), for the Campeones tab.
  stops.push(fb.onValue(fb.ref(fb.db,'tournamentChampions'),snap=>{champions=snap.val()||{};render();},()=>{}));
 }
 async function playFromLink(tid){
  const code=playCode;playCode=null;if(!code)return;
  const uid=getState().uid,m=liveList(data[tid]||{},live).map(x=>x.m).find(m=>m.code===code&&[m.a?.uid,m.b?.uid].includes(uid));
  if(!m||m.status!=='ready'){toast('Ese partido ya no está esperando jugadores.',true);return;}
  try{await enterMatch(code);}catch(error){toast(error?.message||'No pudimos entrar a la mesa.',true);}
 }
 // The rival told me to come (tournamentNudges/{uid}/{tid}): a notice with a button to play, once per notice.
 let nudgeOff=null;const nudgesSeen=new Set();
 async function followNudges(uid){
  nudgeOff?.();nudgeOff=null;if(!uid)return;
  const fb=await services();
  nudgeOff=fb.onValue(fb.ref(fb.db,'tournamentNudges/'+uid),snap=>{
   for(const [tid,n] of Object.entries(snap.val()||{})){
    const id=tid+':'+n?.at;if(!n||nudgesSeen.has(id)||Date.now()-n.at>10*60000)continue;nudgesSeen.add(id);
    if(getState().roomCode===n.code)continue;
    showNudge(tid,n);
   }
  },()=>{});
 }
 function showNudge(tid,n){
  let d=document.getElementById('tournament-nudge');
  if(!d){d=document.createElement('dialog');d.id='tournament-nudge';d.className='learn-coach-dialog update-dialog';d.setAttribute('aria-labelledby','tournament-nudge-title');
   d.innerHTML='<h2 id="tournament-nudge-title">¡Te toca jugar!</h2><p class="tournament-nudge-text"></p><div class="learn-dialog-actions"><button type="button" class="button primary" data-go>Ir a mi mesa</button><button type="button" class="text-button" data-later>Más tarde</button></div>';
   document.body.append(d);d.querySelector('[data-later]').onclick=()=>d.close();}
  d.querySelector('.tournament-nudge-text').textContent=n.fromName+' te está esperando en la mesa de '+n.tournament+'.';
  d.querySelector('[data-go]').onclick=async()=>{d.close();try{await enterMatch(n.code);}catch(error){open(tid);toast(error?.message||'No pudimos entrar a la mesa.',true);}};
  const show=()=>{if(d.open)return;if(document.querySelector('dialog[open]')){setTimeout(show,1000);return;}d.showModal();};show();
 }
 // The countdowns on the match cards (time left for the players to sit down), every second while shown.
 setInterval(()=>{if(!view.classList.contains('active'))return;for(const tag of view.querySelectorAll('.tv-left[data-until]'))tag.textContent=leftText(Number(tag.dataset.until));},1000);
 const visible=()=>Object.keys({...pub,...mine}).filter(tid=>data[tid]&&data[tid].status!=='canceled'||entries[tid]?.status==='paid').sort((a,b)=>(data[a]?.startsAt||0)-(data[b]?.startsAt||0));
 function refreshButton(){
  const list=visible(),uid=getState().uid;
  const playing=list.some(tid=>data[tid]?.status==='playing');
  const myTurn=list.some(tid=>data[tid]?.status==='playing'&&data[tid]?.kind!=='open'&&standing(data[tid],uid).kind==='play');
  // The owner retired this lobby button (20/12/2026): tournaments now show through the torneo relámpago card.
  button.hidden=true;
  const title=button.querySelector('.vlobby-title');if(title)title.textContent=sectionOn?'Torneos':'Torneo';
  button.classList.toggle('live',playing);
  const label=button.querySelector('.vlobby-new');if(label){label.textContent=myTurn?'¡TE TOCA!':playing?'EN JUEGO':'';label.hidden=!label.textContent;}
 }

 // Live scores of the open tables, read from the table server like any visitor (no cards).
 function watchTables(){
  const want=new Set(),uid=getState().uid;
  if(watching)for(const tid of visible()){
   const t=data[tid];if(t?.status!=='playing'||t.kind==='open')continue;
   const list=liveList(t,live).map(x=>x.m).filter(m=>m.status==='ready'&&m.code);
   // The person's own match first, then the rest up to the cap.
   list.sort((x,y)=>Number([y.a?.uid,y.b?.uid].includes(uid))-Number([x.a?.uid,x.b?.uid].includes(uid)));
   for(const m of list.slice(0,MAX_WATCHED))want.add(m.code);
  }
  for(const [code,off] of watchers)if(!want.has(code)){off();watchers.delete(code);delete live[code];if(getState().roomCode!==code)liveTables().closeTable(code);}
  for(const code of want)if(!watchers.has(code))watchers.set(code,liveTables().watchTable(code,({room})=>{
   const points={};for(const seat of ['player1','player2']){const who=room?.players?.[seat]?.uid;if(who)points[who]=room.scores?.[seat]??0;}
   live[code]=room?{points,status:room.status}:null;render();
  }));
 }

 // ---- The big card on top ----
 function versus(me,rival,meName){
  const row=el('div','','tv-vs');
  const side=(p,label)=>{const s=el('div','','tv-vs-side');s.append(avatar(p?.name||'?',p?.uid),el('b',p?.name||'A definir'),el('small',label));return s;};
  row.append(side({uid:me,name:meName},'Vos'),el('span','VS','tv-vs-mark'),side(rival,'Rival'));
  return row;
 }
 function playButton(m,label='Jugar'){
  const go=el('button',label,'button primary tv-go');go.type='button';
  go.addEventListener('click',async()=>{if(go.disabled)return;go.disabled=true;go.textContent='Entrando…';try{await enterMatch(m.code);}catch(error){toast(error?.message||'No pudimos entrar a la mesa.',true);}finally{go.disabled=false;go.textContent=label;}});
  return go;
 }
 // A live clock (days / hours / minutes / seconds, or mm:ss when short), refreshed every second.
 function clock(to,label){
  const box=el('div','','tv-clock');box.dataset.to=String(to);
  const digits=el('div','','tv-clock-digits');box.append(digits);if(label)box.append(el('small',label));
  paintClock(box);return box;
 }
 function paintClock(box){
  const left=Math.max(0,Number(box.dataset.to)-Date.now()),sec=Math.floor(left/1000);
  const d=Math.floor(sec/86400),h=Math.floor(sec%86400/3600),m=Math.floor(sec%3600/60),x=sec%60;
  const parts=d?[[d,'d'],[h,'h'],[m,'m']]:h?[[h,'h'],[m,'m'],[x,'s']]:[[m,'m'],[x,'s']];
  const digits=box.querySelector('.tv-clock-digits');digits.replaceChildren();
  for(const [n,u] of parts){const c=el('span','','tv-clock-cell');c.append(el('b',String(n).padStart(2,'0')),el('i',u));digits.append(c);}
  box.classList.toggle('soon',left<120000);
 }
 // Who is signed up, as a row of avatars with the count.
 function crowd(t){
  const people=Object.entries(t.players||{}),box=el('div','','tv-crowd');
  const faces=el('div','','tv-faces');for(const [id,p] of people.slice(0,8))faces.append(avatar(p?.name,id));
  if(people.length>8)faces.append(el('span','+'+(people.length-8),'tv-av more'));
  box.append(faces,el('b',people.length+'/'+t.size,'tv-count'));
  const bar=el('div','','tv-meter-bar');const fill=el('i');fill.style.width=Math.min(100,Math.round(people.length/t.size*100))+'%';bar.append(fill);box.append(bar);
  return box;
 }
 function hero(t,tid){
  const uid=getState().uid,entry=entries[tid],box=el('section','','tv-hero');
  const myName=entry?.name||t.players?.[uid]?.name||'Vos';
  if(t.status==='canceled'){box.classList.add('sad');box.append(icon('ban','tv-big-icon'),el('strong','Cancelado'));return box;}
  if(t.status==='open'){
   const signed=entry?.status==='paid';
   box.classList.add(signed?'ticket':'signup');
   if(signed)box.append(iel('span','ticket','Estás inscripto','tv-pill ok'));
   box.append(clock(t.startsAt,'empieza el '+shortWhen(t.startsAt)),crowd(t));
   // The cruces show while it fills up: the person sees their first rival (or group) at once.
   const mineDraw=signed&&t.draw?drawFor(t,uid):null;
   if(t.draw)box.append(iel('small','swords',drawLabel(t,mineDraw),'tv-wait'));
   if(mineDraw?.match&&!mineDraw.bye&&!mineDraw.rival?.free)box.append(versus(uid,mineDraw.rival,myName));
   if(signed){if(isFree(t))box.append(leaveButton(tid));}
   else box.append(entryForm(t,tid));
   return box;
  }
  const s=standing(t,uid);
  if(s.kind==='champion'){box.classList.add('champ');box.append(icon('trophy','tv-trophy'),el('strong','¡Campeón!'));confetti(box);return box;}
  if(s.kind==='done'){box.classList.add('champ');box.append(icon('trophy','tv-trophy'),el('strong',t.champion?.name||'Sin campeón'),el('span','Campeón','tv-pill'));return box;}
  if(s.kind==='play'){
   const started=live[s.match.code]?.status==='started';
   box.classList.add('turn');
   box.append(el('span',s.where,'tv-pill'),el('strong',started?'Jugando':'¡Te toca!'),versus(uid,s.rival,myName));
   if(!started)box.append(clock(s.match.deadline||Date.now(),'para sentarte'));
   box.append(playButton(s.match,started?'Volver a la mesa':'Jugar'));
   return box;
  }
  if(s.kind==='opening'){box.classList.add('turn');box.append(el('span',s.where,'tv-pill'),el('strong','Preparando la mesa…'),versus(uid,s.rival,myName));return box;}
  if(s.kind==='wait'){
   box.append(el('span','Próxima · '+s.where,'tv-pill'),versus(uid,s.rival,myName));
   if(s.busy){box.append(iel('small','hourglass','Esperando que termine','tv-wait'),matchCard(s.busy,{uid,live}));}
   else box.append(iel('small','hourglass','Esperando mesa','tv-wait'));
   return box;
  }
  if(s.kind==='between'){
   box.append(el('span','Grupo '+s.group.name,'tv-pill'),el('span',(s.row?.pos||'—')+'°','tv-big-pos'),iel('small','hourglass','Esperando que terminen los demás','tv-wait'));
   return box;
  }
  if(s.kind==='out'){box.classList.add('sad');box.append(icon('out','tv-big-icon'),el('strong',s.cup?'Eliminado en '+s.where:(s.row?.pos||'')+'° en el '+s.where));return box;}
  const p=progress(t);
  box.append(el('span','En vivo','tv-pill live'),el('strong',p.done+'/'+p.total),el('small','partidas jugadas','tv-wait'));
  return box;
 }
 function confetti(box){const c=el('div','','tv-confetti');for(let i=0;i<24;i++){const p=el('i');p.style.setProperty('--x',Math.round(Math.random()*100)+'%');p.style.setProperty('--d',(Math.random()*2.5).toFixed(2)+'s');p.style.setProperty('--h',Math.round(Math.random()*360));c.append(p);}box.append(c);}

 function entryForm(t,tid){
  const entry=entries[tid];
  const wrap=el('div','','tv-pay');
  if(t.status!=='open'){wrap.append(el('span','Inscripción cerrada','tv-pill'));return wrap;}
  if(Object.keys(t.players||{}).length>=t.size){wrap.append(el('span','Completo','tv-pill'));return wrap;}
  if(isFree(t))return freeForm(t,tid,wrap);
  if(entry?.status==='pending')wrap.append(iel('small','hourglass','Si ya pagaste, en unos segundos se confirma.','tv-note'));
  const form=el('form','','tourney-pay');
  const payLabel='Inscribirme · '+money(t.price);
  const pay=el('button',payLabel,'button primary tv-go');pay.type='submit';
  form.append(pay,el('small','Pagás con Mercado Pago'+(t.showRules?' · aceptás las bases':''),'tv-note'));
  form.addEventListener('submit',async event=>{
   event.preventDefault();if(pay.disabled)return;pay.disabled=true;pay.textContent='Abriendo Mercado Pago…';
   try{
    const result=await api('tournamentPlayer',{action:'pay',tid});
    if(result?.paid){toast('Ya estás inscripto.');return;}
    trackUsage('tournament-pay');
    if(result?.url)location.href=result.url;
   }catch(error){toast(error?.message||'No pudimos abrir el pago.',true);}
   finally{pay.disabled=false;pay.textContent=payLabel;}
  });
  wrap.append(form);
  return wrap;
 }

 // Free tournament: one button.
 function freeForm(t,tid,wrap){
  const form=el('form','','tourney-pay');
  const go=el('button','Inscribirme','button primary tv-go');go.type='submit';
  form.append(go);
  form.addEventListener('submit',async event=>{
   event.preventDefault();if(go.disabled)return;go.disabled=true;go.textContent='Inscribiendo…';
   try{await api('tournamentPlayer',{action:'pay',tid});trackUsage('tournament-join');toast('¡Listo, estás inscripto!');}
   catch(error){toast(error?.message||'No pudimos inscribirte.',true);}
   finally{go.disabled=false;go.textContent='Inscribirme';}
  });
  wrap.append(form);return wrap;
 }
 function leaveButton(tid){
  const b=el('button','Salir del torneo','tv-leave');b.type='button';
  b.addEventListener('click',async()=>{
   if(b.dataset.confirm!=='1'){b.dataset.confirm='1';b.textContent='Tocá de nuevo para salir';return;}
   b.disabled=true;
   try{await api('tournamentPlayer',{action:'leave',tid});toast('Saliste del torneo.');}catch(error){toast(error?.message||'No pudimos sacarte del torneo.',true);b.disabled=false;}
  });
  return b;
 }

 // ---- Facts and tabs ----
 function facts(t){
  // Small chips: when, prize, price, points.
  const row=el('div','','tv-tags');
  const tag=(name,value)=>{const f=el('span','','tv-tag-chip');f.append(icon(name),document.createTextNode(value));row.append(f);};
  if(t.prize)tag('trophy',t.prize);
  tag('cards','a '+t.targetPoints+' puntos');
  return row;
 }
 function tabsFor(t){
  if(t.status==='open'||t.status==='canceled')return [['how','Formato'],['players','Anotados '+Object.keys(t.players||{}).length],...(t.showRules?[['rules','Bases']]:[])];
  const out=[];
  const liveCount=liveList(t,live).length;
  if(formatOf(t)==='groups')out.push(['groups','Grupos']);
  if(formatOf(t)!=='groups'||asList(t.rounds).length)out.push(['cup',formatOf(t)==='groups'?'Copa':'Cuadro']);
  else if(!(asList(t.groups).length===1&&Number(t.qualify)===1))out.push(['cup','Copa']);
  if(t.status==='playing')out.push(['live','En vivo'+(liveCount?' '+liveCount:''),'']);
  if(t.showRules)out.push(['rules','Bases']);
  return out;
 }
 function defaultTab(t){
  if(t.status==='open'||t.status==='canceled')return 'how';
  if(formatOf(t)==='groups'&&t.phase!=='cup')return 'groups';
  return 'cup';
 }
 function chips(items,current,onPick,cls=''){
  const row=el('div','','tv-chips '+cls);
  for(const [id,label,extra] of items){const c=el('button',label,'tv-chip'+(id===current?' on':'')+(extra?' '+extra:''));c.type='button';c.addEventListener('click',()=>onPick(id));row.append(c);}
  return row;
 }
 function tabBody(t,tid,tab){
  const uid=getState().uid,state=uiFor(tid),opts={uid,live},box=el('div','','tv-panel');
  if(tab==='how'){
   // The path to the trophy as steps: players → groups → cup → champion.
   const count=Object.keys(t.players||{}).length,n=Math.max(2,count>=2?count:t.size),plan=planFor(n,t);
   const flow=el('div','','tv-flow');
   const step=(name,big,small)=>{const c=el('div','','tv-flow-step');c.append(icon(name,'tv-flow-icon'),el('b',big),el('small',small));flow.append(c);};
   const arrow=()=>flow.append(icon('arrow','tv-flow-arrow'));
   step('people',String(n),'jugadores');arrow();
   if(formatOf(t)==='groups'&&plan){
    step('groups',plan.groups+(plan.groups===1?' grupo':' grupos'),'todos contra todos');
    if(plan.cup){arrow();step('swords',plan.qualifiers===2?'Final':'Copa de '+plan.qualifiers,'pasan '+(Number(t.qualify)||1)+' por grupo');}
   }else if(plan)step('swords',plan.rounds+(plan.rounds===1?' ronda':' rondas'),'eliminación');
   arrow();step('trophy','Campeón',plan?'hasta '+plan.champMatches+' partidas':'');
   box.append(flow);
   box.append(iel('p','clock','10 min para sentarte cuando te toca','tv-note'));
   return box;
  }
  if(tab==='players'){
   const names=Object.entries(t.players||{});
   if(!names.length){box.append(el('p','Todavía no se anotó nadie. ¡Sé el primero!','tv-note'));return box;}
   const grid=el('div','','tv-people');
   for(const [id,p] of names){const c=el('div','','tv-person'+(id===uid?' you':''));c.append(avatar(p?.name,id),el('span',p?.name||'Jugador'));grid.append(c);}
   box.append(grid);
   return box;
  }
  if(tab==='rules'){box.append(basesView(t.rules,t));return box;}
  // The cruces while it fills up (each sign-up takes a seat at random): the groups with their fixture, or every round.
  if(tab==='draw'){
   const p=drawPreview(t);if(!p){box.append(el('p','Los cruces aparecen cuando se anota el primero.','tv-note'));return box;}
   if(p.groups)box.append(iel('p','swords',qualifyLine(p),'tv-qualify'));
   if(p.groups){
    const mineIdx=p.groups.findIndex(g=>g.players.some(q=>q.uid===uid));
    if(state.drawGroup==null||!p.groups[state.drawGroup])state.drawGroup=mineIdx>=0?mineIdx:0;
    if(p.groups.length>1)box.append(chips(p.groups.map((g,i)=>[i,i===mineIdx?'Mi grupo ('+g.name+')':g.name,i===mineIdx?'mine':'']),state.drawGroup,i=>{state.drawGroup=i;render();},'groups'));
    box.append(groupBox(p,p.groups[state.drawGroup],opts),cupSection(p,opts,state));
    return box;
   }
   const total=p.rounds.length;if(state.drawRound==null||state.drawRound>=total)state.drawRound=0;
   if(total>1)box.append(chips(p.rounds.map((_,r)=>[r,roundName(r,total),'']),state.drawRound,r=>{state.drawRound=r;render();},'rounds'));
   box.append(el('h3',roundName(state.drawRound,total),'tv-round-title'),roundBox(p,state.drawRound,opts));
   return box;
  }
  if(tab==='groups'){
   const groups=asList(t.groups);if(!groups.length){box.append(el('p','Los grupos se sortean al empezar.','tv-note'));return box;}
   const mineIdx=groups.findIndex(g=>asList(g.players).some(p=>p.uid===uid));
   if(state.group==null||!groups[state.group])state.group=mineIdx>=0?mineIdx:0;
   // The person's group first, as «Mi grupo».
   const order=groups.map((g,i)=>i);if(mineIdx>0){order.splice(mineIdx,1);order.unshift(mineIdx);}
   if(groups.length>1)box.append(chips(order.map(i=>[i,i===mineIdx?'Mi grupo ('+groups[i].name+')':groups[i].name,asList(groups[i].matches).every(m=>m.status==='done')?'over':i===mineIdx?'mine':'']),state.group,i=>{state.group=i;render();},'groups'));
   box.append(groupBox(t,groups[state.group],opts));
   box.append(cupSection(t,opts,state));
   return box;
  }
  if(tab==='cup'){
   const rounds=asList(t.rounds);
   if(!rounds.length){
    box.append(iel('p','swords',qualifyLine(t),'tv-qualify'));
    const cup=cupSection(t,opts,state,{title:false});if(cup.childNodes.length)box.append(cup);
    return box;
   }
   if(state.round==null||state.round>=rounds.length)state.round=currentRound(t);
   if(rounds.length>1)box.append(chips(rounds.map((_,r)=>[r,roundName(r,rounds.length),asList(rounds[r]).every(m=>m.status==='done')?'over':'']),state.round,r=>{state.round=r;render();},'rounds'));
   else box.append(el('h3','Final','tv-round-title'));
   box.append(roundBox(t,state.round,opts));
   return box;
  }
  if(tab==='live'){
   const list=liveList(t,live);
   if(!list.length){box.append(el('p','Ahora no hay mesas abiertas: se abren apenas los jugadores quedan libres.','tv-note'));return box;}
   const cards=el('div','','tv-cards wide');
   for(const {m,where} of list){const wrap=el('div','','tv-live-item');wrap.append(el('small',where,'tv-where'),matchCard(m,opts));cards.append(wrap);}
   box.append(cards);
   return box;
  }
  return box;
 }

 function render(){
  if(!view.classList.contains('active'))return;
  const list=visible();
  body.replaceChildren();
  // Two tabs: the tournaments to play, and every champion so far (all finished tournaments, newest first).
  const current=list.filter(tid=>data[tid]?.status!=='done');
  const past=[...new Set([...Object.keys(champions),...list.filter(tid=>data[tid]?.status==='done')])]
   .sort((a,b)=>(pastWhen(b)||0)-(pastWhen(a)||0));
  body.append(chips([['now','Torneos'+(current.length?' '+current.length:'')],['champions','Campeones']],section,id=>{section=id;render();},'sections tv-scope'));
  if(section==='champions'){
   if(!past.length)body.append(el('p','Todavía no terminó ningún torneo.','tv-note'));
   for(const tid of past)body.append(pastCard(tid));
   watchTables();return;
  }
  if(current.length){
   if(!current.includes(openTid))openTid=current.find(tid=>data[tid]?.status==='playing')||current[0];
   if(current.length>1)body.append(chips(current.map(tid=>[tid,data[tid]?.name||'Torneo',data[tid]?.status==='playing'?'hot':'']),openTid,tid=>{openTid=tid;render();},'which'));
   body.append(fullCard(openTid));
  }else body.append(el('p','No hay torneos abiertos por ahora. Cuando el organizador arme uno, aparece acá.','tv-note'));
  watchTables();
 }
 const pastWhen=tid=>{const t=data[tid]?.status==='done'?data[tid]:champions[tid];return t?.finishedAt||t?.startsAt||null;};
 // A finished tournament: the champion's title; tapped, the cup and groups with their results.
 function pastCard(tid){
  const full=data[tid]?.status==='done'?data[tid]:null,t=full||champions[tid],state=uiFor(tid),uid=getState().uid;
  const box=el('article','','tv tv-past'+(state.expanded&&full?' open':''));
  const head=el('button','','tv-past-head');head.type='button';
  const text=el('span','','tv-past-text');
  const when=pastWhen(tid);
  const openKind=t.kind==='open',champList=openKind?(t.champions&&!Array.isArray(t.champions)?Object.entries(t.champions).map(([id,c])=>({uid:id,name:c.name})):asList(t.champions)):[];
  text.append(el('b',openKind?(champList.length?champList.map(c=>c.name).join(', '):'Sin campeones'):t.champion?.name||'Sin campeón'),el('small',t.name+(when?' · '+new Date(when).toLocaleDateString('es-UY',{timeZone:ZONE,day:'numeric',month:'long',year:'numeric'}):'')+(t.prize?' · '+t.prize:'')));
  head.append(icon('trophy','tv-past-icon'),text,el('span',(openKind?champList.some(c=>c.uid===uid):t.champion?.uid===uid)?'¡Sos vos!':'','tv-past-me'));
  // Only the tournaments the person was in open up with their cup and groups.
  if(full&&!openKind)head.append(icon('chevron','tv-past-chevron'));else head.classList.add('static');
  if(openKind)head.classList.add('static');
  head.addEventListener('click',()=>{if(!full||openKind)return;state.expanded=!state.expanded;render();});
  box.append(head);
  if(state.expanded&&full){
   const tabs=tabsFor(t);
   if(!tabs.some(([id])=>id===state.tab))state.tab=tabs.some(([id])=>id===defaultTab(t))?defaultTab(t):tabs[0][0];
   box.append(el('p',(t.prize?'Premio: '+t.prize+' · ':'')+FORMAT_NAMES[formatOf(t)]+' a '+t.targetPoints+' puntos','tv-note'),chips(tabs,state.tab,id=>{state.tab=id;render();},'tabs'),tabBody(t,tid,state.tab));
  }
  return box;
 }
 // The main screen: the name, the big card with what to do now, the way to the trophy, and icon buttons.
 // Groups, bracket, live tables, players and rules open as a page of their own (with a Volver button).
 const SHEETS={draw:['swords','Cruces'],groups:['groups','Grupos'],cup:['swords','Cuadro'],live:['live','En vivo'],players:['people','Anotados'],rules:['scroll','Bases']};
 function moreButtons(t,tid){
  const state=uiFor(tid),items=[];
  if(t.status==='open'||t.status==='canceled'){if(t.draw)items.push(['draw']);items.push(['players']);if(t.showRules)items.push(['rules']);}
  else{
   if(formatOf(t)==='groups')items.push(['groups']);
   if(formatOf(t)!=='groups'||asList(t.rounds).length||!(asList(t.groups).length===1&&Number(t.qualify)===1))items.push(['cup']);
   if(t.status==='playing')items.push(['live',liveList(t,live).length]);
   if(t.showRules)items.push(['rules']);
  }
  const row=el('div','','tv-more');
  for(const [id,count] of items){
   const [name,label]=SHEETS[id],b=el('button');b.type='button';
   b.append(icon(name),document.createTextNode(id==='cup'&&formatOf(t)==='groups'?'Copa':id==='players'?label+' '+Object.keys(t.players||{}).length:label));
   if(count)b.append(el('b',String(count)));
   b.addEventListener('click',()=>{state.sheet=id;render();body.scrollIntoView?.({block:'start'});});
   row.append(b);
  }
  return row;
 }
 // ---- An open tournament: no sign-up, win some in a row ----
 const streakDots=(wins,need)=>{const row=el('div','','tv-streak');for(let i=0;i<need;i++)row.append(el('i','',i<wins?'on':''));return row;};
 function openKindCard(t,tid){
  const uid=getState().uid,need=Number(t.winsNeeded)||4,card=el('article','','tv tv-card tv-openkind');
  const top=el('header','','tv-top');top.append(el('h2',t.name));
  top.append(el('p',dayText(t.startsAt)+' · '+hourText(t.startsAt)+' a '+hourText(t.closesAt)+' · a '+t.targetPoints+' puntos'+(t.daily?' · todos los días':''),'tv-note'));
  card.append(top);
  const hero=el('section','','tv-hero');card.append(hero);
  const wins=Number(t.streaks?.[uid]?.wins)||0,champ=!!t.champions?.[uid],now=Date.now();
  if(t.status==='open'&&now<Number(t.startsAt)){
   hero.append(iel('strong','clock','Empieza a las '+hourText(t.startsAt)),clock(t.startsAt,'para que empiece'));
  }else if(t.status==='canceled'){hero.classList.add('sad');hero.append(iel('strong','ban','Cancelado'));}
  else if(champ){hero.classList.add('win');hero.append(iel('strong','trophy','¡Sos campeón de este torneo!'),el('p','Ganaste '+need+' seguidas. Tu copa ya está en Mis estadísticas.','tv-note'));}
  else if(now<Number(t.closesAt)){
   hero.append(el('strong','Tu racha: '+wins+' de '+need),streakDots(wins,need));
   const list=Object.entries(tables[tid]||{}),mineAt=list.find(([,e])=>e?.host?.uid===uid||e?.guest?.uid===uid);
   if(mineAt){hero.append(playButton({code:mineAt[0]},'Volver a mi mesa'));}
   else if(hostOpen){
    const go=el('button','Abrir mi mesa','button primary tv-go');go.type='button';
    go.addEventListener('click',async()=>{if(go.disabled)return;go.disabled=true;go.textContent='Abriendo…';try{await hostOpen(tid);}catch(error){toast(error?.message||'No pudimos abrir la mesa.',true);}finally{go.disabled=false;go.textContent='Abrir mi mesa';}});
    hero.append(go);
   }
   hero.append(clock(t.closesAt,'para que cierre'));
   // The tables waiting for a rival: sit down and play.
   const waiting=list.filter(([,e])=>e?.status==='waiting'&&e.online!==false&&e.host?.uid!==uid).sort((a,b)=>(a[1].at||0)-(b[1].at||0));
   const box=el('section','','tv-open-tables');box.append(el('h3','Mesas esperando rival'));
   if(!waiting.length)box.append(el('p',mineAt?'Estás en tu mesa.':'No hay mesas esperando. Abrí la tuya: el primero que se siente es tu rival.','tv-note'));
   for(const [code,e] of waiting.slice(0,30)){
    const row=el('div','','tv-open-row');const who=el('div','','tv-open-who');
    who.append(avatar(e.host.name,e.host.uid),el('b',e.host.name),el('small','Racha: '+(Number(t.streaks?.[e.host.uid]?.wins)||0)+' de '+need));
    row.append(who);if(!mineAt)row.append(playButton({code},'Jugar'));box.append(row);
   }
   const playing=list.filter(([,e])=>e?.status==='playing').length;
   if(playing)box.append(el('p',playing===1?'1 partida jugándose ahora.':playing+' partidas jugándose ahora.','tv-note'));
   card.append(box);
  }else hero.append(iel('strong','hourglass','Terminó'));
  card.append(el('p','Sin inscripción: abrí tu mesa o sentate en una que espera. Ganá '+need+' partidas seguidas y salís campeón (puede haber varios). Si perdés, la racha vuelve a 0.','tv-note'));
  const champs=Object.entries(t.champions||{}).sort((a,b)=>(a[1].at||0)-(b[1].at||0));
  if(champs.length){const box=el('section','','tv-open-champs');box.append(iel('h3','trophy','Campeones ('+champs.length+')'));const faces=el('div','','tv-open-champ-list');for(const [id,c] of champs){const p=el('span','','tv-open-champ');p.append(avatar(c.name,id),el('b',c.name));faces.append(p);}box.append(faces);card.append(box);}
  if(t.prize)card.append(iel('p','medal','Premio: '+t.prize,'tv-note'));
  if(t.showRules&&t.rules){const r=el('details','','tv-open-rules');r.append(el('summary','Bases'),basesView(t.rules,t));card.append(r);}
  return card;
 }
 function fullCard(tid){
  const t=data[tid],uid=getState().uid,state=uiFor(tid);
  if(t?.kind==='open')return openKindCard(t,tid);
  const card=el('article','','tv tv-card');
  if(state.sheet){
   const head=el('div','','tv-sheet-head'),back=iel('button','back','Volver');back.type='button';
   back.addEventListener('click',()=>{state.sheet=null;render();});
   head.append(back,el('h3',state.sheet==='cup'&&formatOf(t)==='groups'?'Copa':SHEETS[state.sheet]?.[1]||''));
   card.append(head,tabBody(t,tid,state.sheet));
   return card;
  }
  if(t.status==='open'&&!native)return openCard(t,tid);
  const top=el('header','','tv-top');top.append(el('h2',t.name),facts(t));
  card.append(top,hero(t,tid));
  // Your way to the trophy (also before signing up, to show what is ahead). Not for someone only watching.
  if(t.status==='open'||t.players?.[uid])card.append(pathView(t,uid));
  card.append(moreButtons(t,tid));
  // The tournament's own room in the Lobby Virtual: only for the people signed up, while it is on.
  if(t.players?.[uid]&&['open','playing'].includes(t.status)){
   const go=iel('button','salon','Ir al salón del torneo','tv-salon');go.type='button';
   go.append(el('small','Lobby Virtual: las mesas en juego y las pantallas gigantes'));
   go.addEventListener('click',()=>{trackUsage('tournament-salon');location.href=native?'/bar/index.html':'/bar';});
   card.append(go);
  }
  return card;
 }
 // ---- Web: the tournament before it starts, as one card ----
 // The name with a cup in the corner; points, day and hour; the countdown; the prize when there is one; who signed
 // up; the way to the trophy (4tos → Semi → Final → Campeón); and Inscribirme (with the price), Lobby virtual, Bases.
 const dayText=ms=>{const s=new Date(ms).toLocaleDateString('es-UY',{timeZone:ZONE,weekday:'short',day:'numeric',month:'short'}).replace(/\./g,'').replace(',','');
  const [w,d,m]=s.split(' ');const cap=x=>x?x.charAt(0).toUpperCase()+x.slice(1):'';return cap(w)+', '+d+' '+cap(m);};
 const hourText=ms=>new Date(ms).toLocaleTimeString('es-UY',{timeZone:ZONE,hour:'2-digit',minute:'2-digit',hourCycle:'h23'})+' h';
 function startsIn(box,ms){
  const text=countdown(ms);box.replaceChildren();
  if(!text.startsWith('Empieza en ')||text==='Empieza en un momento'){box.append(el('b',text));return;}
  box.append(document.createTextNode('Empieza en '),el('b',text.slice(11).trim()));
 }
 // The gold corner: one smooth curve with a yellow edge (drawn, so the edge keeps its width at every size).
 // The knockout after the groups, empty («1° Grupo A»…) until the groups end; then the cup tab has the real one.
 function cupSection(t,opts,state,{title=true}={}){
  // Once the groups end the real knockout (with its results) is shown here too.
  const real=asList(t.rounds).length>0,wrap=el('div','','tv-cup-preview'),p=real?t:cupPreview(t);if(!p)return wrap;
  const total=asList(p.rounds).length;if(state.cupRound==null||state.cupRound>=total)state.cupRound=real?currentRound(t):0;
  if(title)wrap.append(el('h3','Fase eliminatoria','tv-cup-title'));
  if(total>1)wrap.append(chips(asList(p.rounds).map((_,r)=>[r,roundName(r,total),real&&asList(asList(p.rounds)[r]).every(m=>m.status==='done')?'over':'']),state.cupRound,r=>{state.cupRound=r;render();},'rounds'));
  else wrap.append(el('h3','Final','tv-round-title'));
  wrap.append(roundBox(p,state.cupRound,opts));
  return wrap;
 }
 // The line that opens the cruces: the person's group or first rival as it fills up.
 function drawLabel(t,mine){
  const full=Object.keys(t.players||{}).length>=t.size;
  if(mine?.group)return 'Te tocó el Grupo '+mine.group.name+' · ver el fixture';
  if(mine?.bye)return 'Pasás directo a la segunda ronda · ver cruces';
  if(mine?.rival?.free)return 'Tu primer rival: lugar libre todavía · ver cruces';
  return full?'¡Completo! Ver los cruces':'Ver cómo van los cruces';
 }
 const CORNER_CUP='<svg class="tv-open-cup" viewBox="0 0 24 24" aria-hidden="true"><g fill="none" stroke="#ffd65c" stroke-width="2.2" stroke-linecap="round"><path d="M6.6 5.2H3.9a2.9 2.9 0 0 0 3.4 4.9M17.4 5.2h2.7a2.9 2.9 0 0 1-3.4 4.9"/></g><g fill="#ffd65c"><path d="M6.2 3h11.6v4.6a5.8 5.8 0 0 1-11.6 0z"/><path d="M10.9 13h2.2v4.2h-2.2z"/><rect x="7.6" y="17" width="8.8" height="3.6" rx="1.2"/></g><path d="M8.4 4.6v3a3.6 3.6 0 0 0 1.6 3" fill="none" stroke="#fff3c4" stroke-width="1" stroke-linecap="round" opacity=".55"/></svg>';
 const CORNER='<svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><defs><radialGradient id="tvCornerGold" cx=".2" cy=".05" r="1.1"><stop offset="0" stop-color="#f0cb68"/><stop offset=".45" stop-color="#d3a646"/><stop offset=".8" stop-color="#a98330"/><stop offset="1" stop-color="#8a6b26"/></radialGradient></defs>'+
  '<path d="M0 0C12 0 18 22 31 41C40 54 50 66 68 74C84 81 98 84 100 100V0Z" fill="url(#tvCornerGold)"/>'+
  '<path d="M0 0C12 0 18 22 31 41C40 54 50 66 68 74C84 81 98 84 100 100" fill="none" stroke="#f7da82" stroke-width="1.6" stroke-opacity=".9" vector-effect="non-scaling-stroke"/></svg>';
 function openCard(t,tid){
  const uid=getState().uid,entry=entries[tid],signed=entry?.status==='paid',state=uiFor(tid);
  const card=el('article','','tv tv-card tv-open'+(t.prize?' has-prize':''));
  const corner=el('div','','tv-open-corner');corner.innerHTML=CORNER+CORNER_CUP;const title=el('h2',t.name,'tv-open-name');const len=String(t.name||'').length;if(len>30)title.classList.add('xxlong');else if(len>20)title.classList.add('xlong');else if(len>11)title.classList.add('long');card.append(corner,title);
  const facts=el('div','','tv-open-facts');
  const fact=(name,...parts)=>{const f=el('span','','tv-open-fact');f.append(icon(name),...parts);facts.append(f);};
  fact('cards',el('b',String(t.targetPoints)),el('span','puntos'));
  if(t.startsAt){fact('calendar',el('b',dayText(t.startsAt)));fact('watch',el('b',hourText(t.startsAt)));}
  card.append(facts);
  if(t.startsAt){const left=el('div','','tv-open-left');startsIn(left,t.startsAt);left.dataset.to=String(t.startsAt);card.append(left);}
  if(t.prize){const prize=el('div','','tv-open-prize');const txt=el('span','','tv-prize-text');txt.append(document.createTextNode('Premio: '),el('b',t.prize));prize.append(icon('laurel','tv-laurel'),icon('trophy','tv-prize-cup'),txt,icon('laurel','tv-laurel right'));card.append(prize);}
  if(signed)card.append(iel('span','ticket','Estás inscripto','tv-pill ok tv-open-signed'));
  // Who signed up: tapping it shows the names.
  const count=Object.keys(t.players||{}).length;
  const crowdRow=el('button','','tv-open-crowd');crowdRow.type='button';
  crowdRow.append(icon('peopleFill'),el('b',count+'/'+t.size),el('span','inscritos'));
  const bar=el('span','','tv-open-bar'),fill=el('i');fill.style.width=Math.min(100,Math.round(count/t.size*100))+'%';bar.append(fill);crowdRow.append(bar);
  crowdRow.addEventListener('click',()=>{state.sheet='players';render();});
  card.append(crowdRow);
  // The cruces show while it fills up; the person sees where they start.
  const mineDraw=signed&&t.draw?drawFor(t,uid):null;
  if(t.draw){const w=iel('button','swords',drawLabel(t,mineDraw),'tv-open-draw');w.type='button';w.addEventListener('click',()=>{state.sheet='draw';render();});card.append(w);}
  if(mineDraw?.match&&!mineDraw.bye&&!mineDraw.rival?.free)card.append(versus(uid,mineDraw.rival,entry?.name||t.players?.[uid]?.name||'Vos'));
  // The way to the trophy.
  const nodes=pathNodes(t,uid),path=el('ol','','tv-open-path'+(nodes.length>5?' many':''));
  for(const node of nodes){const li=el('li','','tv-open-step'+(node.trophy?' trophy':''));const dot=el('span','','tv-open-dot');if(node.trophy)dot.append(icon('trophy'));li.append(dot,el('b',node.short));path.append(li);}
  card.append(path);
  // The buttons: sign up (with the price), the tournament's room in the Lobby Virtual, and the rules.
  const actions=el('div','','tv-open-actions');
  if(!signed){actions.append(entryForm(t,tid));if(!isFree(t))actions.classList.add('paid');}
  const salon=iel('button','signal','Lobby virtual','tv-open-btn');salon.type='button';
  salon.addEventListener('click',()=>{trackUsage('tournament-salon');location.href='/bar';});
  const rules=iel('button','doc','Bases','tv-open-btn');rules.type='button';
  rules.addEventListener('click',()=>{state.sheet='rules';render();});
  actions.append(salon);if(t.showRules)actions.append(rules);
  actions.classList.add('n'+actions.children.length);
  card.append(actions);
  // The small print of the paid entry goes under the row, so the three buttons stay side by side.
  for(const note of actions.querySelectorAll('.tv-note'))card.append(note);
  if(signed&&isFree(t))card.append(leaveButton(tid));
  return card;
 }
 function open(tid=null){
  if(tid)openTid=tid;watching=true;showView('tournament-view');render();
  trackUsage('tournament-open');
 }
 function close(){watching=false;watchTables();}
 button.addEventListener('click',()=>open());
 $('tournament-back')?.addEventListener('click',()=>{close();showView('welcome-view');});
 // Leaving the screen by any other way stops the live scores.
 new MutationObserver(()=>{if(!view.classList.contains('active')&&watching)close();}).observe(view,{attributes:true,attributeFilter:['class']});
 // Countdowns and the minutes left to sit down are refreshed while the screen is open.
 setInterval(()=>{if(watching)render();refreshButton();},30000);
 // The clocks tick every second without redrawing the screen.
 setInterval(()=>{if(watching){for(const c of body.querySelectorAll('.tv-clock'))paintClock(c);for(const c of body.querySelectorAll('.tv-open-left'))startsIn(c,Number(c.dataset.to));}},1000);
 return {follow,open,sectionOn:()=>sectionOn};
}
