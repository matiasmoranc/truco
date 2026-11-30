// Private tournaments in the game (see functions/tournament.cjs). Only the people the administrator added
// (myTournaments/{uid}) see the Torneo button. The screen shows the details and the rules, the entry
// (phone + payment with Mercado Pago, confirmed by the server when Mercado Pago approves it) and, once it
// starts, the tournament lobby: the bracket, the matches being played with their live score, and the
// player's own match to sit down at. Web only: the apps never link to a payment.
const el=(document,tag,text,cls)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;};
const ZONE='America/Montevideo';
const when=ms=>new Date(ms).toLocaleString('es-UY',{timeZone:ZONE,weekday:'long',day:'numeric',month:'long',hour:'2-digit',minute:'2-digit',hourCycle:'h23'})+' h';
const money=n=>'$U '+Number(n||0).toLocaleString('es-UY');
const asList=value=>Array.isArray(value)?value:Object.keys(value||{}).sort((a,b)=>a-b).map(k=>value[k]);
const roundName=(r,total)=>r===total-1?'Final':r===total-2?'Semifinales':r===total-3?'Cuartos de final':'Ronda '+(r+1);

export function installTournamentScreen({document,$,showView,services,getState,api,liveTables,enterMatch,toast,trackUsage=()=>{}}){
 const button=$('tournament-entry'),view=$('tournament-view'),body=$('tournament-body');
 if(!button||!view||!body)return {open(){}};
 const native=!!globalThis.trucoNative?.isNative;
 // Back from Mercado Pago (?torneo=id): that tournament opens once it loads.
 let returning=new URLSearchParams(location.search).get('torneo');
 let mine={},data={},entries={},stops=[],watchers=new Map(),scores={},watching=false,openTid=null,phoneDraft='';
 const stop=list=>{for(const s of list.splice(0))try{s();}catch{}};

 // Signed in: follow myTournaments/{uid}; each tournament and the person's entry follow while listed.
 let followed=null;
 async function follow(){
  const uid=getState().uid;if(native||uid===followed)return;
  stop(stops);followed=uid;mine={};data={};entries={};refreshButton();
  if(!uid)return;
  const fb=await services();
  const inner=new Map();
  stops.push(fb.onValue(fb.ref(fb.db,'myTournaments/'+uid),snap=>{
   mine=snap.val()||{};
   for(const [tid,off] of inner)if(!mine[tid]){off();inner.delete(tid);delete data[tid];delete entries[tid];}
   for(const tid of Object.keys(mine))if(!inner.has(tid)){
    const a=fb.onValue(fb.ref(fb.db,'tournaments/'+tid),s=>{data[tid]=s.val();refreshButton();render();
     if(returning===tid&&data[tid]){returning=null;const url=new URL(location.href);url.searchParams.delete('torneo');history.replaceState(null,'',url);setTimeout(()=>open(tid),300);}},()=>{});
    const b=fb.onValue(fb.ref(fb.db,'tournamentEntries/'+tid+'/'+uid),s=>{entries[tid]=s.val();render();},()=>{});
    inner.set(tid,()=>{a();b();});
   }
   refreshButton();render();
  },()=>{}));
  stops.push(()=>{for(const off of inner.values())off();inner.clear();});
 }
 const visible=()=>Object.keys(mine).filter(tid=>data[tid]&&data[tid].status!=='canceled'||entries[tid]?.status==='paid');
 function refreshButton(){
  const list=visible(),playing=list.some(tid=>data[tid]?.status==='playing');
  button.hidden=native||!list.length;
  button.classList.toggle('live',playing);
  const label=button.querySelector('.vlobby-new');if(label)label.textContent=playing?'EN JUEGO':'PRIVADO';
 }

 function myMatch(t,uid){
  for(const round of asList(t.rounds))for(const m of asList(round))if(m&&m.status!=='done'&&(m.a?.uid===uid||m.b?.uid===uid))return m;
  return null;
 }
 // Live scores of the open tables, read from the table server like any visitor (no cards).
 function watchTables(){
  const want=new Set();
  if(watching)for(const tid of visible()){const t=data[tid];if(t?.status!=='playing')continue;for(const round of asList(t.rounds))for(const m of asList(round))if(m?.status==='ready'&&m.code)want.add(m.code);}
  for(const [code,off] of watchers)if(!want.has(code)){off();watchers.delete(code);if(getState().roomCode!==code)liveTables().closeTable(code);}
  for(const code of want)if(!watchers.has(code))watchers.set(code,liveTables().watchTable(code,({room})=>{scores[code]=room?{p1:room.scores?.player1??0,p2:room.scores?.player2??0,status:room.status}:null;render();}));
 }

 function details(t){
  const box=el(document,'div','','tourney-facts');
  for(const [label,value] of [['Cuándo',when(t.startsAt)],['Inscripción',money(t.price)],['Premio',t.prize],['Partidas',t.targetPoints+' puntos, eliminación directa'],['Inscriptos',Object.keys(t.players||{}).length+' de '+t.size]]){
   const row=el(document,'div');row.append(el(document,'span',label),el(document,'b',value));box.append(row);
  }
  return box;
 }
 function entryBox(t,tid){
  const entry=entries[tid],box=el(document,'div','','tourney-entry-box');
  if(entry?.status==='paid'){box.classList.add('ok');box.append(el(document,'strong','Estás inscripto ✓'),el(document,'p','Te esperamos el '+when(t.startsAt)+'. Si ganás, te llamamos al '+(entry.phone||'teléfono que dejaste')+'.'));return box;}
  if(t.status!=='open'){box.append(el(document,'p','La inscripción está cerrada.'));return box;}
  if(Object.keys(t.players||{}).length>=t.size){box.append(el(document,'p','El torneo ya está completo.'));return box;}
  if(entry?.status==='pending')box.append(el(document,'p','Si ya pagaste, la confirmación de Mercado Pago puede tardar unos segundos en llegar: esta pantalla se actualiza sola.','tourney-hint'));
  const form=el(document,'form','','tourney-pay');
  const label=el(document,'label','Tu teléfono (para avisarte si ganás)'),phone=el(document,'input');
  phone.type='tel';phone.inputMode='tel';phone.autocomplete='tel';phone.placeholder='Ej.: 099 123 456';phone.maxLength=20;phone.required=true;phone.value=phoneDraft||entry?.phone||'';
  phone.addEventListener('input',()=>{phoneDraft=phone.value;});
  label.append(phone);
  const pay=el(document,'button','Pagar '+money(t.price)+' con Mercado Pago','button primary');pay.type='submit';
  form.append(label,pay,el(document,'small','Al pagar aceptás las bases del torneo. El pago se hace en la página de Mercado Pago.','tourney-hint'));
  form.addEventListener('submit',async event=>{
   event.preventDefault();if(pay.disabled)return;pay.disabled=true;pay.textContent='Abriendo Mercado Pago…';
   try{
    const result=await api('tournamentPlayer',{action:'pay',tid,phone:phone.value});
    if(result?.paid){toast('Ya estás inscripto.');return;}
    trackUsage('tournament-pay');
    if(result?.url)location.href=result.url;
   }catch(error){toast(error?.message||'No pudimos abrir el pago.',true);}
   finally{pay.disabled=false;pay.textContent='Pagar '+money(t.price)+' con Mercado Pago';}
  });
  box.append(form);
  return box;
 }
 function lobby(t,uid){
  const box=el(document,'div','','tourney-lobby');
  if(t.status==='done'){const champ=el(document,'div','','tourney-champ');champ.append(el(document,'span','Campeón'),el(document,'strong',t.champion?.name||'Sin campeón'));box.append(champ);}
  const mine=t.status==='playing'?myMatch(t,uid):null;
  if(mine){
   const card=el(document,'div','','tourney-mine'),rival=mine.a?.uid===uid?mine.b:mine.a;
   if(mine.status==='ready'&&mine.code){
    card.append(el(document,'strong','Tu partida contra '+(rival?.name||'tu rival')));
    const left=Math.max(0,Math.ceil(((mine.deadline||0)-Date.now())/60000));
    card.append(el(document,'p',scores[mine.code]?.status==='started'?'Se está jugando.':'Tenés '+left+' min para sentarte: si no llegás, pierde el que no está.'));
    const go=el(document,'button','Jugar mi partida','button primary');go.type='button';
    go.addEventListener('click',async()=>{if(go.disabled)return;go.disabled=true;go.textContent='Entrando…';try{await enterMatch(mine.code);}catch(error){toast(error?.message||'No pudimos entrar a la mesa.',true);}finally{go.disabled=false;go.textContent='Jugar mi partida';}});
    card.append(go);
   }else card.append(el(document,'strong','Esperando a que termine la partida de tu próximo rival.'));
   box.append(card);
  }else if(t.status==='playing'&&asList(asList(t.rounds)[0]).some(m=>m?.a?.uid===uid||m?.b?.uid===uid))box.append(el(document,'p','Quedaste afuera del torneo. ¡Gracias por jugar! Podés seguir las partidas acá.','tourney-hint'));
  const rounds=asList(t.rounds).map(asList),grid=el(document,'div','','tourney-rounds');
  rounds.forEach((round,r)=>{
   const col=el(document,'section','','tourney-round');col.append(el(document,'h3',roundName(r,rounds.length)));
   for(const m of round){
    if(!m)continue;
    const card=el(document,'div','','tourney-match '+(m.status||''));
    const live=m.code?scores[m.code]:null;
    [m.a,m.b].forEach((side,i)=>{
     const row=el(document,'div','','tourney-side'+(m.winner&&side?.uid===m.winner?' win':'')+(side?.uid===uid?' me':''));
     row.append(el(document,'span',side?.name||(m.status==='done'||r===0?'—':'A definir')));
     const pts=m.status==='done'?(m.scores?(i?m.scores.player2:m.scores.player1):null):live&&live.status!=='waiting'?(i?live.p2:live.p1):null;
     if(pts!=null)row.append(el(document,'b',String(pts)));
     card.append(row);
    });
    const note=m.status==='done'?({bye:'Pasa directo',walkover:'Ganó porque el rival no se presentó',none:'Nadie se presentó',admin:'Resultado del organizador'})[m.reason]||'':m.status==='ready'?(live?.status==='started'?'En juego':'Esperando que se sienten'):'';
    if(note)card.append(el(document,'small',note));
    col.append(card);
   }
   grid.append(col);
  });
  box.append(grid);
  return box;
 }
 function render(){
  if(!view.classList.contains('active'))return;
  const uid=getState().uid,list=visible();
  body.replaceChildren();
  if(!list.length){body.append(el(document,'p','No tenés torneos por ahora.','tourney-hint'));return;}
  if(!list.includes(openTid))openTid=list[0];
  for(const tid of list){
   const t=data[tid];if(!t)continue;
   const card=el(document,'article','','tourney-card');
   card.append(el(document,'h2',t.name));
   const status={open:'Inscripción abierta',playing:'Se está jugando',done:'Terminado',canceled:'Cancelado'}[t.status];
   if(status)card.append(el(document,'span',status,'tourney-badge '+t.status));
   card.append(details(t));
   if(t.status==='open'||t.status==='canceled'||!entries[tid])card.append(entryBox(t,tid));
   if(t.status==='canceled')card.append(el(document,'p','El torneo se canceló. Si pagaste, el organizador te devuelve la inscripción.','tourney-hint'));
   if(['playing','done'].includes(t.status))card.append(lobby(t,uid));
   const rules=el(document,'details','','tourney-rules');rules.append(el(document,'summary','Bases del torneo'),el(document,'p',t.rules));if(t.status==='open')rules.open=true;
   card.append(rules);
   const names=Object.values(t.players||{}).map(p=>p?.name).filter(Boolean);
   if(names.length&&t.status==='open'){const who=el(document,'p','Inscriptos: '+names.join(', '),'tourney-hint');card.append(who);}
   body.append(card);
  }
  watchTables();
 }
 function open(tid=null){
  if(native)return;
  if(tid)openTid=tid;watching=true;showView('tournament-view');render();
  trackUsage('tournament-open');
 }
 function close(){watching=false;watchTables();}
 button.addEventListener('click',()=>open());
 $('tournament-back')?.addEventListener('click',()=>{close();showView('welcome-view');});
 // Leaving the screen by any other way stops the live scores.
 new MutationObserver(()=>{if(!view.classList.contains('active')&&watching)close();}).observe(view,{attributes:true,attributeFilter:['class']});
 // The minutes left to sit down are refreshed while the screen is open.
 setInterval(()=>{if(watching)render();},30000);
 return {follow,open};
}
