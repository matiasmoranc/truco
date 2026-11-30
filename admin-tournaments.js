// Torneos tab of the administrator panel: create a private tournament, choose who sees it, follow the
// entries (with phone and Mercado Pago payment), start it, decide a match and see the bracket.
// call: the adminTournament callable ({action,...} -> data).
const ZONE='America/Montevideo';
const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;};
const btn=(text,handler,cls)=>{const b=el('button',text,cls);b.type='button';b.addEventListener('click',handler);return b;};
const money=n=>'$U '+Number(n||0).toLocaleString('es-UY');
const when=ms=>ms?new Date(ms).toLocaleString('es-UY',{timeZone:ZONE,weekday:'short',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}):'—';
const STATUS={open:'Inscripción abierta',playing:'Jugándose',done:'Terminado',canceled:'Cancelado'};
const ENTRY={pending:'Pago pendiente',paid:'Pagó',refunded:'Devuelto'};
const REASON={played:'jugada',walkover:'no se presentó el rival',bye:'pasa directo',none:'nadie se presentó',admin:'decidida por el admin'};
// datetime-local in Uruguay time <-> milliseconds (Uruguay is UTC-3 all year).
const toLocal=ms=>new Date(ms-3*3600000).toISOString().slice(0,16);
const fromLocal=value=>Date.parse(value+':00-03:00');

// A short message at the bottom of the screen.
function notice(text){let box=document.getElementById('tourney-toast');if(!box){box=el('div','','tourney-toast');box.id='tourney-toast';document.body.append(box);}box.textContent=text;box.hidden=false;clearTimeout(notice.timer);notice.timer=setTimeout(()=>box.hidden=true,3500);}

export function installTournaments({root,call,toast=notice}){
 let data=[],editing=null,busy=false;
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
 function form(t){
  const f=el('form','','panel tourney-form');
  const field=(label,input)=>{const l=el('label',label);l.append(input);return l;};
  const input=(name,type,value,extra={})=>{const i=el(type==='textarea'?'textarea':'input');if(type!=='textarea')i.type=type;i.name=name;i.value=value??'';Object.assign(i,extra);i.required=true;return i;};
  const select=(name,options,value)=>{const s=el('select');s.name=name;for(const o of options){const opt=el('option',String(o));opt.value=o;s.append(opt);}s.value=String(value);return s;};
  f.append(el('h2',t?'Editar torneo':'Nuevo torneo'),
   field('Nombre',input('name','text',t?.name,{maxLength:60})),
   field('Día y hora (Uruguay)',input('startsAt','datetime-local',t?toLocal(t.startsAt):'')),
   field('Inscripción ($U)',input('price','number',t?.price??200,{min:1,step:1})),
   field('Premio',input('prize','text',t?.prize,{maxLength:200,placeholder:'Ej.: vale de $U 2.000'})),
   field('Cupo',select('size',[4,8,16,32],t?.size??8)),
   field('Puntos por partida',select('targetPoints',[10,20,30,40,50,60],t?.targetPoints??30)),
   field('Bases',input('rules','textarea',t?.rules,{maxLength:4000,rows:7})));
  const actions=el('div','','tourney-actions');
  const save=el('button',t?'Guardar cambios':'Crear torneo','primary');save.type='submit';
  actions.append(save,btn('Cancelar',()=>{editing=null;render();}));f.append(actions);
  f.onsubmit=async e=>{e.preventDefault();const v=Object.fromEntries(new FormData(f));
   await run('save',{tournament:{id:t?.id,name:v.name,startsAt:fromLocal(v.startsAt),price:Number(v.price),prize:v.prize,size:Number(v.size),targetPoints:Number(v.targetPoints),rules:v.rules}},t?'Torneo guardado.':'Torneo creado.');editing=null;render();};
  return f;
 }
 function bracket(t){
  const box=el('div','','tourney-bracket');
  const name=uid=>t.entries?.[uid]?.name||t.access?.[uid]?.name||uid;
  (t.rounds||[]).forEach((round,r,all)=>{
   const col=el('div','','tourney-round');col.append(el('h4',r===all.length-1?'Final':r===all.length-2?'Semifinal':'Ronda '+(r+1)));
   for(const m of round||[]){
    const card=el('div','','tourney-match'+(m.status==='done'?' done':''));
    for(const side of [m.a,m.b]){const row=el('div',side?side.name:'—','tourney-side'+(m.winner&&side?.uid===m.winner?' win':''));card.append(row);}
    const info=m.status==='done'?(REASON[m.reason]||m.reason)+(m.scores?' · '+(m.scores.player1??'')+' a '+(m.scores.player2??''):''):m.status==='ready'?'Mesa '+m.code+' abierta':m.status==='pending-table'?'Abriendo mesa…':'Esperando rivales';
    card.append(el('small',info));
    if(m.status!=='done'&&m.a&&m.b){
     const pick=el('div','','tourney-pick');
     for(const side of [m.a,m.b])pick.append(btn('Gana '+side.name,()=>run('decide',{tid:t.id,key:m.key,winner:side.uid},'Resultado guardado.')));
     card.append(pick);
    }
    col.append(card);
   }
   box.append(col);
  });
  return box;
 }
 function card(t){
  const c=el('article','','panel tourney');
  const head=el('div','','panel-head');head.append(el('h2',t.name),el('span',STATUS[t.status]||t.status,'tourney-status '+t.status));c.append(head);
  const paid=Object.values(t.entries||{}).filter(e=>e.status==='paid').length;
  c.append(el('p',when(t.startsAt)+' · '+money(t.price)+' · Premio: '+t.prize+' · '+t.targetPoints+' puntos · '+paid+'/'+t.size+' pagaron','note'));
  if(t.champion)c.append(el('p','Campeón: '+t.champion.name+(t.entries?.[t.champion.uid]?.phone?' · Tel. '+t.entries[t.champion.uid].phone:''),'tourney-champion'));
  const actions=el('div','','tourney-actions');
  if(t.status==='open'){actions.append(btn('Editar',()=>{editing=t.id;render();}),btn('Empezar ahora',()=>run('start',{tid:t.id},'Torneo iniciado.')),btn('Cancelar torneo',()=>{if(c.dataset.confirm==='1')run('cancel',{tid:t.id},'Torneo cancelado.');else{c.dataset.confirm='1';toast('Tocá de nuevo para cancelar el torneo.');}},'danger'));}
  if(t.status==='playing')actions.append(btn('Revisar mesas',()=>run('step',{tid:t.id},'Listo.')));
  c.append(actions);
  // Who can see it.
  const access=el('div','','tourney-block');access.append(el('h3','Quiénes lo ven'));
  const add=el('form','','tourney-add'),who=el('input');who.placeholder='Nombre de usuario';who.required=true;const go=el('button','Agregar');go.type='submit';add.append(who,go);
  add.onsubmit=async e=>{e.preventDefault();await run('access',{tid:t.id,username:who.value.trim(),add:true},who.value.trim()+' agregado.');};
  access.append(add);
  const list=el('ul','','tourney-list');
  for(const [uid,a] of Object.entries(t.access||{}).sort((x,y)=>(x[1].name||'').localeCompare(y[1].name||'','es'))){
   const li=el('li');li.append(el('span',a.name||uid),btn('Quitar',()=>run('access',{tid:t.id,uid,add:false},'Quitado.')));list.append(li);
  }
  if(!list.children.length)list.append(el('li','Todavía no agregaste a nadie.','note'));
  access.append(list);c.append(access);
  // Entries.
  const entries=el('div','','tourney-block');entries.append(el('h3','Inscriptos'));
  const table=el('table','','tourney-table');table.append(Object.assign(el('tr'),{innerHTML:'<th>Jugador</th><th>Teléfono</th><th>Estado</th><th></th>'}));
  for(const [uid,e] of Object.entries(t.entries||{})){
   const tr=el('tr');tr.append(el('td',e.name||uid),el('td',e.phone||'—'),el('td',(ENTRY[e.status]||e.status)+(e.manual?' (a mano)':'')+(e.paymentId?' · MP '+e.paymentId:'')));
   const td=el('td','','tourney-row-actions');
   if(t.status==='open'||t.status==='canceled'){
    if(e.status!=='paid')td.append(btn('Marcar pagó',()=>run('paid',{tid:t.id,uid,paid:true},'Marcado como pago.')));
    else{td.append(btn('Quitar pago',()=>run('paid',{tid:t.id,uid,paid:false},'Pago quitado.')));if(e.paymentId)td.append(btn('Devolver plata',()=>{if(tr.dataset.confirm==='1')run('refund',{tid:t.id,uid},'Pago devuelto por Mercado Pago.');else{tr.dataset.confirm='1';toast('Tocá de nuevo para devolver el pago por Mercado Pago.');}},'danger'));}
   }
   tr.append(td);table.append(tr);
  }
  entries.append(table.children.length>1?table:el('p','Nadie empezó a inscribirse todavía.','note'));c.append(entries);
  if(t.rounds)c.append(bracket(t));
  return c;
 }
 function render(){
  root.replaceChildren();
  const top=el('div','','toolbar');top.append(btn('Nuevo torneo',()=>{editing='new';render();},'primary'),btn('Actualizar',load));root.append(top);
  if(editing==='new')root.append(form(null));
  for(const t of data){if(editing===t.id)root.append(form(t));else root.append(card(t));}
  if(!data.length&&editing!=='new')root.append(el('p','No hay torneos. Creá uno con «Nuevo torneo».','note'));
  root.append(el('p','Solo ven el torneo los usuarios que agregues. Cada uno se inscribe desde el juego: deja su teléfono y paga con Mercado Pago; el pago aprobado lo marca como inscripto solo. A la hora fijada se sortea el cuadro con los que pagaron y se abren las mesas: quien no se sienta en 10 minutos pierde. El premio lo entregás vos al campeón.','note'));
 }
 return {load};
}
