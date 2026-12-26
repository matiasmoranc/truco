// Torneos tab of the administrator panel: create a private tournament (eliminación directa, or grupos todos
// contra todos + copa), choose who sees it, follow the entries (and their Mercado Pago payment), start it,
// follow the groups and the cup like the players see them, and decide a match by hand.
// call: the adminTournament callable ({action,...} -> data). Groups and bracket are drawn by tournament-view.js.
import {asList,el,stepper,groupBox,roundBox,currentRound,roundName,liveList,matchCard,planFor,FORMAT_NAMES,formatOf,progress} from './tournament-view.js?v=20261208-mesa1';
import {basesEditor,SIGNUP_EXAMPLE,OPEN_EXAMPLE} from './admin-bases.js?v=1';
import {flashBases} from './bases.js?v=1';
import {durationText} from './cup-tourney.js?v=20261222-rondas';
const ZONE='America/Montevideo';
const btn=(text,handler,cls)=>{const b=el('button',text,cls);b.type='button';b.addEventListener('click',handler);return b;};
const money=n=>'$U '+Number(n||0).toLocaleString('es-UY');
const when=ms=>ms?new Date(ms).toLocaleString('es-UY',{timeZone:ZONE,weekday:'short',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}):'—';
const STATUS={open:'Inscripción abierta',playing:'Jugándose',closing:'Terminando las últimas partidas',done:'Terminado',canceled:'Cancelado'};
const hour=ms=>ms?new Date(ms).toLocaleTimeString('es-UY',{timeZone:ZONE,hour:'2-digit',minute:'2-digit',hourCycle:'h23'}):'—';
const ENTRY={pending:'Pago pendiente',paid:'Pagó',refunded:'Devuelto'};
// Price 0: a free tournament (people just press Inscribirme). Empty prize: no prize.
const isFree=t=>!(Number(t?.price)>0);
// datetime-local in Uruguay time <-> milliseconds (Uruguay is UTC-3 all year).
const toLocal=ms=>new Date(ms-3*3600000).toISOString().slice(0,16);
const fromLocal=value=>Date.parse(value+':00-03:00');

// A short message at the bottom of the screen.
function notice(text){let box=document.getElementById('tourney-toast');if(!box){box=el('div','','tourney-toast');box.id='tourney-toast';document.body.append(box);}box.textContent=text;box.hidden=false;clearTimeout(notice.timer);notice.timer=setTimeout(()=>box.hidden=true,3500);}

export function installTournaments({root,call,toast=notice}){
 let data=[],editing=null,writing=null,busy=false,section={everyone:false,viewers:{}};
 const ui={};const uiFor=id=>ui[id]||={tab:null,round:null};
 async function run(action,payload,done){
  if(busy)return;busy=true;
  try{const result=(await call({action,...payload})).data;if(done)toast(done);await load();return result;}
  catch(error){toast(error?.message||'No se pudo completar.');}
  finally{busy=false;}
 }
 async function load(){
  try{const got=(await call({action:'list'})).data;data=got.tournaments||[];section=got.section||section;render();}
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
  // Kind: with sign-up (a bracket) or open (no sign-up: win some in a row). Fixed once created.
  const kinds=el('div','','tv-formats');
  const kindNow=t?.byRound?'cup':t?.kind==='open'?'open':t?.kind==='flash'?'flash':t?'signup':'cup';
  for(const [id,title,text] of [['cup','🏆 Eliminación por rondas','Para 8, 16, 32 o 64. Reservan su lugar y aceptan la duración. Cada ronda empieza cuando termina la anterior, y se pueden mirar los partidos.'],['flash','⚡ Relámpago','Se anotan antes. De la hora de inicio a la de fin tocan «Jugar» y se emparejan entre ellos. Ganada 2 puntos; desde la 3ª seguida, 3. Tabla en vivo.'],['signup','Con inscripción','Los jugadores se anotan antes; a la hora se arman los cruces.'],['open','Abierto (sin inscripción)','A la hora se abre: cada uno abre su mesa o se sienta en una que espera. Campeón el que gane varias seguidas.']]){
   const card=el('label','','tv-format');const radio=el('input');radio.type='radio';radio.name='kind';radio.value=id;radio.checked=id===kindNow;radio.disabled=!!t&&id!==kindNow;
   card.append(radio,el('b',title),el('span',text));kinds.append(card);
  }
  f.append(el('span','Tipo','tv-label'),kinds);
  const duration=select('duration',[[15,'15 minutos'],[30,'30 minutos'],[45,'45 minutos'],[60,'1 hora'],[90,'1 hora y media'],[120,'2 horas'],[180,'3 horas'],[240,'4 horas']],t?.duration??60);
  const winsNeeded=select('winsNeeded',[2,3,4,5,6,8,10].map(n=>[n,n+' seguidas']),t?.winsNeeded??4);
  const openFields=el('div','','tv-form-row');openFields.append(field('Dura',duration,'Mesas nuevas hasta que termina; las partidas ya empezadas cuentan igual.'),field('Campeón el que gane',winsNeeded,'Puede haber varios campeones. Perder vuelve la racha a 0.'));
  const flashEnd=input('closesAt','datetime-local',t?.closesAt?toLocal(t.closesAt):'');
  const flashPoints=select('flashPoints',[[10,'10 puntos'],[20,'20 puntos'],[30,'30 puntos']],t?.kind==='flash'?t.targetPoints:10);
  const flashFields=el('div','','tv-form-row');flashFields.append(field('Termina (Uruguay)',flashEnd,'Desde esa hora no se arman partidas nuevas; las que se están jugando terminan y suman.'),field('Partidas a',flashPoints));
  const cupSize=select('cupSize',[8,16,32,64].map(n=>[n,n+' jugadores']),t?.byRound?t.size:32),cupPoints=select('cupPoints',[10,20,30,40].map(n=>[n,n+' puntos']),t?.byRound?t.targetPoints:20);
  const cupFields=el('div','','tv-form-row'),cupLasts=el('p','','tv-note');cupFields.append(field('Para cuántas personas',cupSize),field('Partidas a',cupPoints));
  const dailyOn=el('input');dailyOn.type='checkbox';dailyOn.checked=t?.daily===true;
  const dailyToggle=el('label','','switch');dailyToggle.append(dailyOn,document.createTextNode(' Se repite todos los días a esta hora'));
  const publicOn=el('input');publicOn.type='checkbox';publicOn.checked=t?.public===true;
  const publicToggle=el('label','','switch');publicToggle.append(publicOn,document.createTextNode(' Lo ven todos los que ven la sección Torneos (sin agregarlos uno por uno)'));
  if(reopening)f.append(el('p','Elegí un nuevo día y hora: vuelve a quedar con la inscripción abierta y lo ven los que agregaste.','tv-note'));
  // Format: two big choices.
  const formats=el('div','','tv-formats');
  const chosen=formatOf(t||{format:'knockout'});
  for(const [id,title,text] of [['knockout','Eliminación directa','Cruces desde el principio: el que pierde queda afuera. Lo más rápido.'],['groups','Grupos + Copa','Todos contra todos en grupos chicos; los mejores pasan a una copa eliminatoria. Todos juegan varias partidas.']]){
   const card=el('label','','tv-format');const radio=el('input');radio.type='radio';radio.name='format';radio.value=id;radio.checked=id===chosen;
   card.append(radio,el('b',title),el('span',text));formats.append(card);
  }
  // Groups: how many (1 = everyone against everyone) and how many of each go on to the knockout.
  const startCount=t?.groupCount??(t?.groupSize?Math.max(1,Math.round((t.size||16)/t.groupSize)):4);
  const groupCount=select('groupCount',Array.from({length:16},(_,i)=>[i+1,i===0?'1 grupo (todos contra todos)':(i+1)+' grupos']),startCount);
  const qualify=select('qualify',[[1,'El 1°'],[2,'Los 2 primeros'],[3,'Los 3 primeros'],[4,'Los 4 primeros']],t?.qualify??2);
  const groupFields=el('div','','tv-form-row');groupFields.append(field('Cantidad de grupos',groupCount),field('Pasan a la eliminación (de cada grupo)',qualify));
  const size=input('size','number',t?.size??16,{min:4,max:64,step:1});
  const plan=el('div','','tv-plan');
  // «Bases» is optional: a checkbox shows the button in the game, and the text to write.
  const rulesOn=el('input');rulesOn.type='checkbox';rulesOn.name='showRules';rulesOn.checked=t?.showRules===true;
  const rulesToggle=el('label','','switch');rulesToggle.append(rulesOn,document.createTextNode(' Mostrar el botón «Bases» en el juego'));
  const kindOf=()=>f.querySelector('input[name=kind]:checked')?.value||kindNow;
  const draft=()=>{const v=Object.fromEntries(new FormData(f)),flash=kindOf()==='flash',at=v.startsAt?fromLocal(v.startsAt):0;
   return {name:v.name,prize:v.prize,price:flash||kindOf()==='cup'?0:Number(v.price),startsAt:at,closesAt:flash?(v.closesAt?fromLocal(v.closesAt):0):at?at+Number(duration.value)*60000:0,targetPoints:Number(flash?flashPoints.value:kindOf()==='cup'?cupPoints.value:v.targetPoints),winsNeeded:Number(winsNeeded.value)};};
  const rules=rulesEditor(t,kindOf,draft),rulesText=rules.area,rulesField=el('div','','bases-field'),rulesHint=el('p','','tv-note');
  rulesField.append(el('span','Bases','tv-label'),rulesHint,rules.node);
  const formatLabel=el('span','Formato','tv-label'),sizeField=field('Cupo (de 4 a 64 jugadores)',size);
  const price=input('price','number',t?.price??0,{min:0,step:1}),priceField=field('Inscripción ($U)',price,'0 = gratis: los jugadores solo tocan «Inscribirme», sin Mercado Pago.');
  f.append(field('Nombre',input('name','text',t?.name,{maxLength:60})),formatLabel,formats,groupFields,
   sizeField,plan,cupFields,cupLasts,
   field('Empieza (Uruguay)',input('startsAt','datetime-local',t?toLocal(t.startsAt):'')),flashFields,openFields,dailyToggle,publicToggle,
   priceField,
   field('Premio (opcional)',Object.assign(input('prize','text',t?.prize,{maxLength:200,placeholder:'Vacío = sin premio. Ej.: vale de $U 2.000'}),{required:false})),
   field('Puntos por partida',select('targetPoints',[10,20,30,40,50,60].map(n=>[n,n+' puntos']),t?.targetPoints??30)),
   rulesToggle,rulesField);
  // How it would be played, updated as the fields change.
  function preview(){
   const v=Object.fromEntries(new FormData(f));const kind=f.querySelector('input[name=kind]:checked')?.value||kindNow,isFlash=kind==='flash',isCup=kind==='cup',open=kind==='open'||isFlash||isCup,groups=!open&&v.format==='groups';
   for(const n of [formatLabel,formats,sizeField,plan,priceField,publicToggle])n.hidden=open;
   cupFields.hidden=cupLasts.hidden=!isCup;if(isCup){publicToggle.hidden=false;cupLasts.textContent='A cada persona se le avisa que dura '+durationText({size:Number(cupSize.value),targetPoints:Number(cupPoints.value)})+' antes de aceptar. Hacen falta al menos 2; si no se llena, algunos pasan directo la primera ronda.';}
   openFields.hidden=kind!=='open';size.required=!open;price.required=!open;
   flashFields.hidden=!isFlash;flashEnd.required=isFlash;
   for(const n of [dailyToggle,rulesToggle,f.querySelector('select[name=targetPoints]')?.closest('label')])if(n)n.hidden=isFlash||isCup&&!!n.querySelector('select[name=targetPoints]');
   rulesField.hidden=!isFlash&&!rulesOn.checked;rulesText.required=!isFlash&&rulesOn.checked;
   rulesHint.textContent=isFlash?'Si lo dejás vacío se muestran las bases automáticas del relámpago.':'';rulesHint.hidden=!isFlash;rules.paint();
   groupFields.hidden=!groups;
   if(open)return;
   const n=Number(v.size);
   // Only the choices that work with this cupo: 3 to 8 per group, and fewer qualifiers than players in a group.
   for(const o of groupCount.options){const c=Number(o.value);o.disabled=n>=4&&(Math.floor(n/c)<3||Math.ceil(n/c)>8);}
   if(groupCount.selectedOptions[0]?.disabled){const ok=[...groupCount.options].find(o=>!o.disabled);if(ok)groupCount.value=ok.value;}
   const smallest=Math.floor(n/Number(groupCount.value));
   for(const o of qualify.options)o.disabled=Number(o.value)>=smallest||Number(o.value)>4;
   if(qualify.selectedOptions[0]?.disabled){const ok=[...qualify.options].filter(o=>!o.disabled).pop();if(ok)qualify.value=ok.value;}
   const opts={format:v.format,groupCount:Number(groupCount.value),qualify:Number(qualify.value)};
   plan.replaceChildren();
   if(!(n>=4&&n<=64)){plan.append(el('p','Elegí un cupo de 4 a 64.','tv-note'));return;}
   const full=planFor(n,opts);
   plan.append(el('b','Con '+n+' anotados'),el('p',full.text+'. El campeón juega '+full.champMatches+' partidas.'));
   plan.append(el('small','Cada uno que se anota toma un lugar al azar y ya ve sus cruces. Si empieza sin llenarse, los lugares vacíos '+(groups?'no juegan.':'pasan directo (el rival avanza).'),'tv-note'));
  }
  f.addEventListener('input',preview);f.addEventListener('change',preview);
  const actions=el('div','','tourney-actions');
  const save=el('button',reopening?'Guardar y reabrir':t?'Guardar cambios':'Crear torneo','primary');save.type='submit';
  actions.append(save,btn('Cancelar',()=>{editing=null;render();}));f.append(actions);
  f.onsubmit=async e=>{e.preventDefault();const v=Object.fromEntries(new FormData(f));
   const kind=f.querySelector('input[name=kind]:checked')?.value||kindNow;
   if(kind==='flash'){if(!await run('save',{tournament:{id:t?.id,kind,rules:rules.value,name:v.name,startsAt:fromLocal(v.startsAt),closesAt:fromLocal(v.closesAt),prize:v.prize,targetPoints:Number(flashPoints.value)}},t?'Torneo guardado.':'Torneo creado. Agregá en «Quiénes lo ven» a las personas que lo pueden ver.'))return;editing=null;render();return;}
   const isCup=kind==='cup';
   if(!await run('save',{tournament:{id:t?.id,kind:isCup?'signup':kind,byRound:isCup,name:v.name,startsAt:fromLocal(v.startsAt),price:isCup?0:Number(v.price),prize:v.prize,size:Number(isCup?cupSize.value:v.size),targetPoints:Number(isCup?cupPoints.value:v.targetPoints),rules:rules.value,showRules:rulesOn.checked,
    format:isCup?'knockout':v.format,groupCount:Number(groupCount.value),qualify:Number(qualify.value),duration:Number(duration.value),winsNeeded:Number(winsNeeded.value),daily:dailyOn.checked,public:publicOn.checked}},reopening?'Torneo reabierto.':t?'Torneo guardado.':'Torneo creado.'))return;editing=null;render();};
  setTimeout(preview,0);
  return f;
 }

 // ---- Bases ----
 // The editor: for a relámpago it starts from the automatic ones (shown while it is empty).
 function rulesEditor(t,kindOf,draft){
  const isFlash=()=>kindOf()==='flash';
  return basesEditor({value:t?.rules||'',draft,exampleLabel:'Traer un texto para editar',
   example:()=>isFlash()?flashBases({prize:draft().prize}):kindOf()==='open'?OPEN_EXAMPLE:SIGNUP_EXAMPLE,emptyView:()=>isFlash()?flashBases({prize:draft().prize}):''});
 }
 // From the tournament's card, at any moment (also while it is being played).
 function rulesButton(t,actions){
  actions.append(btn(t.rules?'Editar bases':t.kind==='flash'?'Personalizar bases':'Poner bases',()=>{writing=writing===t.id?null:t.id;render();}));
 }
 function rulesPanel(t){
  const box=el('form','','tourney-block bases-panel'),isFlash=t.kind==='flash',editor=rulesEditor(t,()=>t.kind,()=>t);
  const on=el('input');on.type='checkbox';on.checked=t.showRules===true||!t.rules;const show=el('label','','switch');show.append(on,document.createTextNode(' Mostrar el botón «Bases» en el juego'));show.hidden=isFlash;
  const actions=el('div','','tourney-actions'),save=el('button','Guardar bases','primary');save.type='submit';actions.append(save,btn('Cerrar',()=>{writing=null;render();}));
  box.append(el('h3','Bases'),el('p',isFlash?'Si lo dejás vacío se muestran las automáticas.':'Los cambios se ven en el juego apenas guardás.','note'),editor.node,show,actions);
  box.onsubmit=async e=>{e.preventDefault();if(!await run('rules',{tid:t.id,rules:editor.value,showRules:!isFlash&&on.checked},'Bases guardadas.'))return;writing=null;render();};
  return box;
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
  box.append(el('p',t.public?'Lo ven todos los que ven la sección Torneos. Además lo ven los que agregues acá.':'Solo ven el torneo en el juego los usuarios que agregues acá.','note'),add);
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
 // An open tournament: champions and the streaks of the day.
 function openBlock(t){
  const box=el('div','','tourney-block');
  const champs=Object.entries(t.champions||{}).sort((a,b)=>(a[1].at||0)-(b[1].at||0));
  box.append(el('h3','🏆 Campeones ('+champs.length+')'));
  const list=el('ul','','tourney-list');
  for(const [,c] of champs)list.append(el('li',c.name+' · '+when(c.at)));
  if(!champs.length)list.append(el('li','Todavía nadie ganó '+(t.winsNeeded||4)+' seguidas.','note'));
  box.append(list,el('h3','Rachas'));
  const streaks=Object.entries(t.streaks||{}).filter(([uid])=>!t.champions?.[uid]).sort((a,b)=>(b[1].wins||0)-(a[1].wins||0));
  const table=el('table','','tourney-table');table.append(Object.assign(el('tr'),{innerHTML:'<th>Jugador</th><th>Seguidas</th>'}));
  for(const [,s] of streaks.slice(0,50)){const tr=el('tr');tr.append(el('td',s.name||'Jugador'),el('td',String(s.wins||0)+' de '+(t.winsNeeded||4)));table.append(tr);}
  box.append(streaks.length?table:el('p','Nadie jugó todavía.','note'));
  return box;
 }
 function openCard(t){
  const c=el('article','','panel tourney tv-scope');
  const head=el('div','','panel-head');head.append(el('h2',t.name),el('span',(t.status==='playing'?'Abierto ahora':STATUS[t.status]||t.status),'tourney-status '+t.status));c.append(head);
  c.append(el('p','Abierto, sin inscripción · '+when(t.startsAt)+' a '+(t.closesAt?new Date(t.closesAt).toLocaleTimeString('es-UY',{timeZone:ZONE,hour:'2-digit',minute:'2-digit',hourCycle:'h23'}):'—')+' · campeón el que gane '+(t.winsNeeded||4)+' seguidas · '+t.targetPoints+' puntos · '+(t.prize?'Premio: '+t.prize:'Sin premio')+(t.daily?' · se repite todos los días':''),'note'));
  const actions=el('div','','tourney-actions');
  if(t.status==='open')actions.append(btn('Editar',()=>{editing=t.id;render();}),btn('Abrir ahora',e=>{const b=e.currentTarget;if(b.dataset.confirm==='1')run('start',{tid:t.id},'Torneo abierto.');else{b.dataset.confirm='1';b.textContent='Tocá de nuevo para abrirlo ya';}}),btn('Cancelar el de este día',()=>{if(c.dataset.confirm==='1')run('cancel',{tid:t.id},'Cancelado.');else{c.dataset.confirm='1';toast('Tocá de nuevo para cancelarlo'+(t.daily?' (mañana se arma igual).':'.'));}},'danger'));
  if(t.status==='canceled'&&!t.nextId)actions.append(btn('Reabrir',()=>{editing=t.id;render();},'primary'));
  dailyButton(t,actions);rulesButton(t,actions);
  if(t.status==='done'||t.status==='canceled')actions.append(removeButton(t));
  c.append(actions);if(writing===t.id)c.append(rulesPanel(t));c.append(openBlock(t));
  return c;
 }
 // Daily repeat: on or off (off: this one is the last).
 function dailyButton(t,actions){
  if(t.nextId&&t.status!=='open')return;
  actions.append(btn(t.daily?'Dejar de repetir':'Repetir todos los días',()=>run('daily',{tid:t.id,on:!t.daily},t.daily?'Ya no se repite.':'Se repite todos los días.')));
 }
 function removeButton(t){
  return btn('Borrar torneo',e=>{const b=e.currentTarget;if(b.dataset.confirm==='1')run('remove',{tid:t.id},'Torneo borrado.');else{b.dataset.confirm='1';b.textContent='Tocá de nuevo para borrarlo';toast('Se borra para siempre: deja de verse en Campeones y en el juego.');}},'danger');
 }
 // Who sees the Torneos section in the game: everyone, or only the people added here.
 function sectionBlock(){
  const box=el('section','','panel tourney tv-scope');
  box.append(el('h2','Quién ve la sección Torneos'));
  const all=el('input');all.type='checkbox';all.checked=section.everyone;
  const toggle=el('label','','switch');toggle.append(all,document.createTextNode(' Todos los usuarios'));
  all.onchange=()=>{const on=all.checked;all.checked=!on;run('section',{everyone:on},on?'Ahora todos ven la sección Torneos.':'Ahora solo la ven los que agregaste.');};
  box.append(toggle,el('p',section.everyone?'La ven todos los jugadores.':'Por ahora solo la ven estas personas (y quienes agregues a un torneo privado, que ven ese torneo).','note'));
  const add=el('form','','tourney-add'),who=el('input');who.placeholder='Nombre de usuario';who.required=true;const go=el('button','Agregar');go.type='submit';add.append(who,go);
  add.onsubmit=async e=>{e.preventDefault();await run('viewer',{username:who.value.trim(),add:true},who.value.trim()+' ya ve la sección.');};
  const list=el('ul','','tourney-list');
  for(const [uid,a] of Object.entries(section.viewers||{}).sort((x,y)=>(x[1].name||'').localeCompare(y[1].name||'','es'))){
   const li=el('li');li.append(el('span',a.name||uid),btn('Quitar',()=>run('viewer',{uid,add:false},'Quitado.')));list.append(li);
  }
  if(!list.children.length)list.append(el('li','Todavía no agregaste a nadie.','note'));
  box.append(add,list);
  return box;
 }
 // A torneo relámpago: hours, who signed up, the live table and who sees it.
 function flashCard(t){
  const c=el('article','','panel tourney tv-scope');
  const head=el('div','','panel-head');head.append(el('h2','⚡ '+t.name),el('span',STATUS[t.status]||t.status,'tourney-status '+t.status));c.append(head);
  const players=Object.keys(t.players||{}).length;
  c.append(el('p','Relámpago · '+when(t.startsAt)+' a '+hour(t.closesAt)+' · partidas a '+t.targetPoints+' · '+(t.prize?'Premio: '+t.prize:'Sin premio')+' · '+players+' anotados','note'));
  if(t.champion)c.append(el('p','🏆 Campeón: '+t.champion.name+' ('+t.champion.pts+' puntos)','tourney-champion'));
  const actions=el('div','','tourney-actions');
  if(t.status==='open')actions.append(btn('Editar',()=>{editing=t.id;render();}),btn('Empezar ahora',e=>{const b=e.currentTarget;if(b.dataset.confirm==='1')run('start',{tid:t.id},'Torneo empezado.');else{b.dataset.confirm='1';b.textContent='Tocá de nuevo para empezar ya';toast('Empieza ya y dura lo mismo que tenía programado.');}}));
  if(t.status==='open'||t.status==='playing')actions.append(btn('Cancelar torneo',()=>{if(c.dataset.confirm==='1')run('cancel',{tid:t.id},'Torneo cancelado.');else{c.dataset.confirm='1';toast('Tocá de nuevo para cancelar el torneo.');}},'danger'));
  if(t.status==='playing'||t.status==='closing')actions.append(btn('Revisar resultados',()=>run('step',{tid:t.id},'Listo.')));
  rulesButton(t,actions);
  if(t.status==='done'||t.status==='canceled')actions.append(removeButton(t));
  c.append(actions);if(writing===t.id)c.append(rulesPanel(t));
  const state=uiFor(t.id),tabs=[['board','Tabla ('+players+')'],['access','Quiénes lo ven ('+Object.keys(t.access||{}).length+')']];
  if(!tabs.some(([id])=>id===state.tab))state.tab=Object.keys(t.access||{}).length?'board':'access';
  const row=el('div','','tv-chips tabs');
  for(const [id,label] of tabs)row.append(btn(label,()=>{state.tab=id;render();},'tv-chip'+(id===state.tab?' on':'')));
  c.append(row);
  if(state.tab==='access')c.append(accessBlock(t));
  else{
   const rows=new Map(Object.entries(t.players||{}).map(([uid,p])=>[uid,{name:p?.name||'Jugador',pj:0,g:0,pts:0,streak:0,at:0}]));
   for(const [uid,r] of Object.entries(t.board||{}))rows.set(uid,{...(rows.get(uid)||{}),...r});
   const list=[...rows.entries()].sort((a,b)=>b[1].pts-a[1].pts||b[1].g-a[1].g||a[1].pj-b[1].pj||(a[1].at||Infinity)-(b[1].at||Infinity));
   const table=el('table','','tourney-table');table.append(Object.assign(el('tr'),{innerHTML:'<th>#</th><th>Jugador</th><th>PJ</th><th>G</th><th>Pts</th><th>Racha</th><th></th>'}));
   list.forEach(([uid,r],i)=>{const tr=el('tr');const now=t.live?.[uid]?(t.live[uid].code?'jugando':'armando mesa'):t.queue?.[uid]?'buscando':'';
    tr.append(el('td',String(i+1)),el('td',r.name),el('td',String(r.pj)),el('td',String(r.g)),el('td',String(r.pts)),el('td',r.streak?'🔥'+r.streak:''),el('td',now));table.append(tr);});
   c.append(list.length?table:el('p','Nadie se anotó todavía.','note'));
  }
  return c;
 }
 function card(t){
  if(t.kind==='flash')return flashCard(t);
  if(t.kind==='open')return openCard(t);
  const c=el('article','','panel tourney tv-scope');
  const head=el('div','','panel-head');head.append(el('h2',t.name),el('span',STATUS[t.status]||t.status,'tourney-status '+t.status));c.append(head);
  const paid=Object.values(t.entries||{}).filter(e=>e.status==='paid').length;
  const formatText=FORMAT_NAMES[formatOf(t)]+(formatOf(t)==='groups'?' ('+(t.groupCount?(t.groupCount===1?'1 grupo':t.groupCount+' grupos'):'grupos de '+t.groupSize)+', pasan '+t.qualify+')':'');
  c.append(el('p',when(t.startsAt)+' · '+formatText+' · '+t.targetPoints+' puntos · '+(isFree(t)?'Gratis':money(t.price))+' · '+(t.prize?'Premio: '+t.prize:'Sin premio')+(t.daily?' · se repite todos los días':'')+(t.public?' · lo ve toda la sección Torneos':''),'note'));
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
  dailyButton(t,actions);rulesButton(t,actions);
  // A finished or canceled tournament can be deleted: it disappears from here and from Campeones in the game.
  if(t.status==='done'||t.status==='canceled')actions.append(btn('Borrar torneo',e=>{const b=e.currentTarget;if(b.dataset.confirm==='1')run('remove',{tid:t.id},'Torneo borrado.');else{b.dataset.confirm='1';b.textContent='Tocá de nuevo para borrarlo';toast('Se borra para siempre: deja de verse en Campeones y en el juego.');}},'danger'));
  c.append(actions);if(writing===t.id)c.append(rulesPanel(t));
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
  const top=el('div','','toolbar');top.append(btn('Nuevo torneo',()=>{editing='new';render();},'primary'),btn('Actualizar',load));root.append(top,sectionBlock());
  if(editing==='new')root.append(form(null));
  for(const t of data){if(editing===t.id)root.append(form(t));else root.append(card(t));}
  if(!data.length&&editing!=='new')root.append(el('p','No hay torneos. Creá uno con «Nuevo torneo».','note'));
  root.append(el('p','Solo ven el torneo los usuarios que agregues. Cada uno se inscribe desde el juego: si es gratis, tocando «Inscribirme»; si es pago, pagando con Mercado Pago (el pago aprobado lo marca como inscripto solo). A la hora fijada se sortean los grupos o el cuadro con los inscriptos y se abren las mesas: quien no se sienta en 10 minutos (3 en el de rondas) pierde esa partida. En los grupos, cada jugador juega su próxima fecha apenas él y su rival quedan libres. Si hay premio, lo entregás vos al campeón.','note'));
 }
 return {load};
}
