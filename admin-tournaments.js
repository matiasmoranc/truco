// Torneos tab of the administrator panel: create a private tournament (eliminación directa, or grupos todos
// contra todos + copa), choose who sees it, follow the entries (and their Mercado Pago payment), start it,
// follow the groups and the cup like the players see them, and decide a match by hand.
// call: the adminTournament callable ({action,...} -> data). Groups and bracket are drawn by tournament-view.js.
import {asList,el,stepper,groupBox,roundBox,currentRound,roundName,liveList,matchCard,planFor,FORMAT_NAMES,formatOf,progress} from './tournament-view.js?v=20261203-torneo9';
const ZONE='America/Montevideo';
const btn=(text,handler,cls)=>{const b=el('button',text,cls);b.type='button';b.addEventListener('click',handler);return b;};
const money=n=>'$U '+Number(n||0).toLocaleString('es-UY');
const when=ms=>ms?new Date(ms).toLocaleString('es-UY',{timeZone:ZONE,weekday:'short',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}):'—';
const STATUS={open:'Inscripción abierta',playing:'Jugándose',done:'Terminado',canceled:'Cancelado'};
const ENTRY={pending:'Pago pendiente',paid:'Pagó',refunded:'Devuelto'};
// Price 0: a free tournament (people just press Inscribirme). Empty prize: no prize.
const isFree=t=>!(Number(t?.price)>0);
// datetime-local in Uruguay time <-> milliseconds (Uruguay is UTC-3 all year).
const toLocal=ms=>new Date(ms-3*3600000).toISOString().slice(0,16);
const fromLocal=value=>Date.parse(value+':00-03:00');

// A short message at the bottom of the screen.
function notice(text){let box=document.getElementById('tourney-toast');if(!box){box=el('div','','tourney-toast');box.id='tourney-toast';document.body.append(box);}box.textContent=text;box.hidden=false;clearTimeout(notice.timer);notice.timer=setTimeout(()=>box.hidden=true,3500);}

export function installTournaments({root,call,toast=notice}){
 let data=[],editing=null,busy=false;
 const ui={};const uiFor=id=>ui[id]||={tab:null,round:null};
 async function run(action,payload,done){
  if(busy)return;busy=true;
  try{const result=(await call({action,...payload})).data;if(done)toast(done);await load();return result;}
  catch(error){toast(error?.message||'No se pudo completar.');}
  finally{busy=false;}
 }
 async function load(){
  try{data=(await call({action:'list'})).data.tournaments||[];render();}
  catch(error){root.replaceChildren(el('p',error?.message||'No se pudieron cargar los torneos.','note'));}
 }

 // ---- Create / edit ----
 function form(t){
  const f=el('form','','panel tourney-form tv-scope');
  const field=(label,input,hint)=>{const l=el('label',label);l.append(input);if(hint)l.append(el('small',hint,'tv-note'));return l;};
  const input=(name,type,value,extra={})=>{const i=el(type==='textarea'?'textarea':'input');if(type!=='textarea')i.type=type;i.name=name;i.value=value??'';Object.assign(i,extra);i.required=true;return i;};
  const select=(name,options,value)=>{const s=el('select');s.name=name;for(const [v,label] of options){const opt=el('option',label);opt.value=v;s.append(opt);}s.value=String(value);return s;};
  const reopening=t?.status==='canceled';
  f.append(el('h2',reopening?'Reabrir torneo':t?'Editar torneo':'Nuevo torneo'));
  if(reopening)f.append(el('p','Elegí un nuevo día y hora: vuelve a quedar con la inscripción abierta y lo ven los que agregaste.','tv-note'));
  // Format: two big choices.
  const formats=el('div','','tv-formats');
  const chosen=formatOf(t||{format:'knockout'});
  for(const [id,title,text] of [['knockout','Eliminación directa','Cruces desde el principio: el que pierde queda afuera. Lo más rápido.'],['groups','Grupos + Copa','Todos contra todos en grupos chicos; los mejores pasan a una copa eliminatoria. Todos juegan varias partidas.']]){
   const card=el('label','','tv-format');const radio=el('input');radio.type='radio';radio.name='format';radio.value=id;radio.checked=id===chosen;
   card.append(radio,el('b',title),el('span',text));formats.append(card);
  }
  const groupSize=select('groupSize',[[3,'3 jugadores'],[4,'4 jugadores'],[5,'5 jugadores'],[6,'6 jugadores']],t?.groupSize??4);
  const qualify=select('qualify',[[1,'El 1° de cada grupo'],[2,'Los 2 primeros de cada grupo']],t?.qualify??2);
  const groupFields=el('div','','tv-form-row');groupFields.append(field('Jugadores por grupo',groupSize),field('Pasan a la copa',qualify));
  const size=input('size','number',t?.size??16,{min:4,max:64,step:1});
  const plan=el('div','','tv-plan');
  f.append(field('Nombre',input('name','text',t?.name,{maxLength:60})),el('span','Formato','tv-label'),formats,groupFields,
   field('Cupo (de 4 a 64 jugadores)',size),plan,
   field('Día y hora (Uruguay)',input('startsAt','datetime-local',t?toLocal(t.startsAt):'')),
   field('Inscripción ($U)',input('price','number',t?.price??0,{min:0,step:1}),'0 = gratis: los jugadores solo tocan «Inscribirme», sin Mercado Pago.'),
   field('Premio (opcional)',Object.assign(input('prize','text',t?.prize,{maxLength:200,placeholder:'Vacío = sin premio. Ej.: vale de $U 2.000'}),{required:false})),
   field('Puntos por partida',select('targetPoints',[10,20,30,40,50,60].map(n=>[n,n+' puntos']),t?.targetPoints??30)),
   field('Bases',input('rules','textarea',t?.rules,{maxLength:4000,rows:7})));
  // How it would be played, updated as the fields change.
  function preview(){
   const v=Object.fromEntries(new FormData(f));const groups=v.format==='groups';
   groupFields.hidden=!groups;
   for(const o of qualify.options)o.disabled=Number(o.value)>=Number(groupSize.value);
   const opts={format:v.format,groupSize:Number(v.groupSize),qualify:Number(v.qualify)};
   const n=Number(v.size);plan.replaceChildren();
   if(!(n>=4&&n<=64)){plan.append(el('p','Elegí un cupo de 4 a 64.','tv-note'));return;}
   const full=planFor(n,opts);
   plan.append(el('b','Con '+n+' anotados'),el('p',full.text+'. El campeón juega '+full.champMatches+' partidas.'));
   const fewer=Math.max(2,Math.round(n*0.6));
   if(fewer<n){const p=planFor(fewer,opts);plan.append(el('small','Si se anotan menos (ej. '+fewer+'): '+p.text+'. Se arma solo con los inscriptos.','tv-note'));}
  }
  f.addEventListener('input',preview);f.addEventListener('change',preview);
  const actions=el('div','','tourney-actions');
  const save=el('button',reopening?'Guardar y reabrir':t?'Guardar cambios':'Crear torneo','primary');save.type='submit';
  actions.append(save,btn('Cancelar',()=>{editing=null;render();}));f.append(actions);
  f.onsubmit=async e=>{e.preventDefault();const v=Object.fromEntries(new FormData(f));
   await run('save',{tournament:{id:t?.id,name:v.name,startsAt:fromLocal(v.startsAt),price:Number(v.price),prize:v.prize,size:Number(v.size),targetPoints:Number(v.targetPoints),rules:v.rules,
    format:v.format,groupSize:Number(v.groupSize),qualify:Number(v.qualify)}},reopening?'Torneo reabierto.':t?'Torneo guardado.':'Torneo creado.');editing=null;render();};
  setTimeout(preview,0);
  return f;
 }

 // ---- A tournament ----
 function entriesBlock(t){
  const box=el('div','','tourney-block');
  // Bots to fill the free seats (before it starts).
  const taken=Object.values(t.entries||{}).filter(e=>e.status==='paid').length,free=t.size-taken;
  if(t.status==='open'&&free>0){
   const bots=el('form','','tourney-add tv-bots'),count=el('input');count.type='number';count.min=1;count.max=free;count.value=Math.min(free,2);count.required=true;
   const add=el('button','Sumar bots');add.type='submit';
   bots.append(el('span','🤖 Rellenar con bots','tv-bots-label'),count,add,btn('Completar los '+free+' lugares',()=>run('bots',{tid:t.id,count:free},'Torneo completo con bots.')));
   bots.onsubmit=async e=>{e.preventDefault();await run('bots',{tid:t.id,count:Number(count.value)},'Bots sumados.');};
   box.append(bots,el('p','Los bots juegan solos: contra una persona se sientan en la mesa; entre dos bots el resultado se sortea al instante.','note'));
  }
  const table=el('table','','tourney-table');table.append(Object.assign(el('tr'),{innerHTML:'<th>Jugador</th><th>Estado</th><th></th>'}));
  const rows=Object.entries(t.entries||{}).sort((x,y)=>(x[1].status==='paid'?0:1)-(y[1].status==='paid'?0:1)||(x[1].name||'').localeCompare(y[1].name||'','es'));
  for(const [uid,e] of rows){
   const tr=el('tr');tr.append(el('td',e.name||uid),el('td',(e.bot?'🤖 Bot':e.free&&e.status==='paid'?'Inscripto':ENTRY[e.status]||e.status)+(e.manual?' (a mano)':'')+(e.paymentId?' · MP '+e.paymentId:'')));
   const td=el('td','','tourney-row-actions');
   if(t.status==='open'||t.status==='canceled'){
    if(e.bot){if(t.status==='open')td.append(btn('Quitar',()=>run('removeBot',{tid:t.id,uid},'Bot quitado.')));}
    else if(e.status!=='paid')td.append(btn('Marcar pagó',()=>run('paid',{tid:t.id,uid,paid:true},'Marcado como pago.')));
    else{td.append(btn('Quitar pago',()=>run('paid',{tid:t.id,uid,paid:false},'Pago quitado.')));if(e.paymentId)td.append(btn('Devolver plata',()=>{if(tr.dataset.confirm==='1')run('refund',{tid:t.id,uid},'Pago devuelto por Mercado Pago.');else{tr.dataset.confirm='1';toast('Tocá de nuevo para devolver el pago por Mercado Pago.');}},'danger'));}
   }
   tr.append(td);table.append(tr);
  }
  box.append(table.children.length>1?table:el('p','Nadie empezó a inscribirse todavía.','note'));
  return box;
 }
 function accessBlock(t){
  const box=el('div','','tourney-block');
  const add=el('form','','tourney-add'),who=el('input');who.placeholder='Nombre de usuario';who.required=true;const go=el('button','Agregar');go.type='submit';add.append(who,go);
  add.onsubmit=async e=>{e.preventDefault();await run('access',{tid:t.id,username:who.value.trim(),add:true},who.value.trim()+' agregado.');};
  box.append(el('p','Solo ven el torneo en el juego los usuarios que agregues acá.','note'),add);
  const list=el('ul','','tourney-list');
  for(const [uid,a] of Object.entries(t.access||{}).sort((x,y)=>(x[1].name||'').localeCompare(y[1].name||'','es'))){
   const li=el('li');li.append(el('span',a.name||uid),btn('Quitar',()=>run('access',{tid:t.id,uid,add:false},'Quitado.')));list.append(li);
  }
  if(!list.children.length)list.append(el('li','Todavía no agregaste a nadie.','note'));
  box.append(list);
  return box;
 }
 function decideFor(t){
  return (m,winner)=>{const name=[m.a,m.b].find(p=>p?.uid===winner)?.name||'';run('decide',{tid:t.id,key:m.key,winner},'Gana '+name+'.');};
 }
 function tabsFor(t){
  const paid=Object.values(t.entries||{}).filter(e=>e.status==='paid').length;
  const out=[['entries','Inscriptos ('+paid+'/'+t.size+')'],['access','Quiénes lo ven ('+Object.keys(t.access||{}).length+')']];
  if(asList(t.groups).length)out.push(['groups','Grupos']);
  if(asList(t.rounds).length)out.push(['cup',formatOf(t)==='groups'?'Copa':'Cuadro']);
  if(t.status==='playing')out.push(['live','Mesas abiertas ('+liveList(t,{}).length+')']);
  return out;
 }
 function card(t){
  const c=el('article','','panel tourney tv-scope');
  const head=el('div','','panel-head');head.append(el('h2',t.name),el('span',STATUS[t.status]||t.status,'tourney-status '+t.status));c.append(head);
  const paid=Object.values(t.entries||{}).filter(e=>e.status==='paid').length;
  const formatText=FORMAT_NAMES[formatOf(t)]+(formatOf(t)==='groups'?' (grupos de '+t.groupSize+', pasan '+t.qualify+')':'');
  c.append(el('p',when(t.startsAt)+' · '+formatText+' · '+t.targetPoints+' puntos · '+(isFree(t)?'Gratis':money(t.price))+' · '+(t.prize?'Premio: '+t.prize:'Sin premio'),'note'));
  c.append(stepper(t));
  if(t.status==='open'){const plan=planFor(Math.max(2,paid),t);c.append(el('p',paid+' de '+t.size+(isFree(t)?' inscriptos.':' pagaron.')+(plan&&paid>=2?' Si empezara ahora: '+plan.text+'.':' Hacen falta al menos 2 inscriptos'+(isFree(t)?'.':' que hayan pagado.')),'tv-note'));}
  if(t.status==='playing'||t.status==='done'){
   const p=progress(t),bar=el('div','','tv-meter');const track=el('div','','tv-meter-bar'),fill=el('i');fill.style.width=(p.total?Math.round(p.done/p.total*100):0)+'%';track.append(fill);
   bar.append(track,el('small',p.done+' de '+p.total+' partidas jugadas'+(formatOf(t)==='groups'?(t.phase==='cup'?' · fase: copa':' · fase: grupos'):'')));c.append(bar);
  }
  if(t.champion)c.append(el('p','🏆 Campeón: '+t.champion.name,'tourney-champion'));
  const actions=el('div','','tourney-actions');
  if(t.status==='open'){actions.append(btn('Editar',()=>{editing=t.id;render();}),btn('Empezar ahora',e=>{const b=e.currentTarget;if(b.dataset.confirm==='1')run('start',{tid:t.id},'Torneo iniciado.');else{b.dataset.confirm='1';b.textContent='Tocá de nuevo para empezar ya';toast('Empieza ya, sin esperar la hora: se sortea con los inscriptos.');}}),btn('Cancelar torneo',()=>{if(c.dataset.confirm==='1')run('cancel',{tid:t.id},'Torneo cancelado.');else{c.dataset.confirm='1';toast('Tocá de nuevo para cancelar el torneo.');}},'danger'));}
  if(t.status==='canceled'&&!t.rounds&&!t.groups)actions.append(btn('Reabrir',()=>{editing=t.id;render();},'primary'));
  if(t.status==='canceled'&&t.cancelReason)c.append(el('p','Se canceló: '+t.cancelReason,'note'));
  if(t.status==='playing')actions.append(btn('Revisar mesas',()=>run('step',{tid:t.id},'Listo.')));
  // A finished or canceled tournament can be deleted: it disappears from here and from Campeones in the game.
  if(t.status==='done'||t.status==='canceled')actions.append(btn('Borrar torneo',e=>{const b=e.currentTarget;if(b.dataset.confirm==='1')run('remove',{tid:t.id},'Torneo borrado.');else{b.dataset.confirm='1';b.textContent='Tocá de nuevo para borrarlo';toast('Se borra para siempre: deja de verse en Campeones y en el juego.');}},'danger'));
  c.append(actions);
  // Tabs.
  const state=uiFor(t.id),tabs=tabsFor(t);
  if(!tabs.some(([id])=>id===state.tab))state.tab=t.status==='open'?'entries':formatOf(t)==='groups'&&t.phase!=='cup'?'groups':asList(t.rounds).length?'cup':'entries';
  const row=el('div','','tv-chips tabs');
  for(const [id,label] of tabs){const b=btn(label,()=>{state.tab=id;render();},'tv-chip'+(id===state.tab?' on':''));row.append(b);}
  c.append(row);
  const opts={admin:true,decide:t.status==='playing'?decideFor(t):null};
  if(state.tab==='entries')c.append(entriesBlock(t));
  if(state.tab==='access')c.append(accessBlock(t));
  if(state.tab==='groups'){const grid=el('div','','tv-groups-grid');for(const g of asList(t.groups))grid.append(groupBox(t,g,opts));c.append(grid);}
  if(state.tab==='cup'){
   const rounds=asList(t.rounds);if(state.round==null||state.round>=rounds.length)state.round=currentRound(t);
   const chips=el('div','','tv-chips rounds');
   rounds.forEach((round,r)=>chips.append(btn(roundName(r,rounds.length),()=>{state.round=r;render();},'tv-chip'+(r===state.round?' on':'')+(asList(round).every(m=>m.status==='done')?' over':''))));
   c.append(chips,roundBox(t,state.round,opts));
  }
  if(state.tab==='live'){
   const list=liveList(t,{});
   if(!list.length)c.append(el('p','No hay mesas abiertas ahora.','note'));
   const cards=el('div','','tv-cards wide');for(const {m,where} of list){const w=el('div','','tv-live-item');w.append(el('small',where,'tv-where'),matchCard(m,opts));cards.append(w);}
   c.append(cards);
  }
  return c;
 }
 function render(){
  root.replaceChildren();
  const top=el('div','','toolbar');top.append(btn('Nuevo torneo',()=>{editing='new';render();},'primary'),btn('Actualizar',load));root.append(top);
  if(editing==='new')root.append(form(null));
  for(const t of data){if(editing===t.id)root.append(form(t));else root.append(card(t));}
  if(!data.length&&editing!=='new')root.append(el('p','No hay torneos. Creá uno con «Nuevo torneo».','note'));
  root.append(el('p','Solo ven el torneo los usuarios que agregues. Cada uno se inscribe desde el juego: si es gratis, tocando «Inscribirme»; si es pago, pagando con Mercado Pago (el pago aprobado lo marca como inscripto solo). A la hora fijada se sortean los grupos o el cuadro con los inscriptos y se abren las mesas: quien no se sienta en 10 minutos pierde esa partida. En los grupos, cada jugador juega su próxima fecha apenas él y su rival quedan libres. Si hay premio, lo entregás vos al campeón.','note'));
 }
 return {load};
}
