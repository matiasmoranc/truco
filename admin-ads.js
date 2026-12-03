// Publicidad tab of the administrator panel (first stage, private): who sees the ads (the banner of the lobby,
// the ad wall of the bar and publicidad.html), the price of each place, what is on each place now, and the
// requests of the businesses: approve (it goes live for the weeks asked) or reject (a paid one is refunded).
// call: the adminAds callable ({action,...} -> data). See functions/ads.cjs.
const ZONE='America/Montevideo';
function el(tag,text,cls){const e=document.createElement(tag);if(text!=null&&text!=='')e.textContent=text;if(cls)e.className=cls;return e;}
const btn=(text,handler,cls)=>{const b=el('button',text,cls);b.type='button';b.addEventListener('click',handler);return b;};
const money=n=>'$U '+Number(n||0).toLocaleString('es-UY');
const day=ms=>ms?new Date(ms).toLocaleDateString('es-UY',{timeZone:ZONE,day:'numeric',month:'short'}):'—';
const when=ms=>ms?new Date(ms).toLocaleString('es-UY',{timeZone:ZONE,day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}):'—';
const STATUS={pending:'Esperando el pago',paid:'Pagó · para revisar',contact:'Quiere que le escribas',approved:'Publicado',rejected:'Rechazado',refunded:'Rechazado y devuelto'};
function notice(text){let box=document.getElementById('ads-toast');if(!box){box=el('div','','tourney-toast');box.id='ads-toast';document.body.append(box);}box.textContent=text;box.hidden=false;clearTimeout(notice.timer);notice.timer=setTimeout(()=>box.hidden=true,3200);}
// A button that asks for a second tap before doing something that cannot be undone.
function confirmBtn(text,again,act,cls){const b=btn(text,()=>{if(b.dataset.confirm==='1')act();else{b.dataset.confirm='1';b.textContent=again;}},cls);return b;}

export function installAds({root,call,toast=notice}){
 let data=null,busy=false;
 async function run(action,payload,done){
  if(busy)return;busy=true;
  try{await call({action,...payload});if(done)toast(done);await load();}
  catch(error){toast(error?.message||'No se pudo completar.');}
  finally{busy=false;}
 }
 async function load(){
  try{data=(await call({action:'list'})).data;render();}
  catch(error){root.replaceChildren(el('p',error?.message||'No se pudo cargar la publicidad.','note'));}
 }
 function render(){
  const now=data.now||Date.now();
  root.replaceChildren();
  root.append(el('p','Primera etapa, privada: el banner del lobby, la pared de cuadros del Lobby Virtual y la página de publicidad solo los ven las personas de esta lista y los administradores.','note'));
  root.append(el('p','Página: trucouruguayo.uy/publicidad.html','note'));

  // Who sees it.
  const who=el('article','','panel ads-panel');who.append(el('h2','Quién lo ve'));
  const add=el('form','','ads-add');const name=el('input');name.placeholder='Nombre de usuario';name.autocomplete='off';
  add.append(name,el('button','Agregar','primary'));
  add.onsubmit=e=>{e.preventDefault();const v=name.value.trim();if(v)run('access',{username:v,add:true},v+' ya puede verlo.');};
  who.append(add);
  const people=Object.entries(data.access||{}).sort((a,b)=>(a[1].name||'').localeCompare(b[1].name||''));
  if(!people.length)who.append(el('p','Todavía no agregaste a nadie (vos lo ves igual, por ser administrador).','note'));
  const list=el('div','','ads-people');
  for(const [uid,p] of people){const row=el('div','','ads-person');row.append(el('span',p.name||uid),btn('Quitar',()=>run('access',{uid,add:false},'Quitado.'),'danger'));list.append(row);}
  who.append(list);root.append(who);

  // Places, prices and what is on now.
  const places=el('article','','panel ads-panel');places.append(el('h2','Lugares y precios'));
  const scroll=el('div','','table-scroll'),table=el('table','','data-table ads-table');
  const head=el('tr');for(const t of ['Lugar','Precio por semana','Ahora',''])head.append(el('th',t));table.append(head);
  for(const s of data.slots||[]){
   const tr=el('tr'),live=data.live?.[s.id],on=live&&Number(live.until)>now;
   const price=el('td');const input=el('input');input.type='number';input.min='50';input.step='50';input.value=s.price;input.className='ads-price';
   price.append(input,btn('Guardar',()=>run('price',{slot:s.id,price:Number(input.value)},'Precio guardado.')));
   const nowTd=el('td');
   if(on){const box=el('span','','ads-live');if(live.logo){const i=new Image();i.src=live.logo;i.alt='';box.append(i);}box.append(el('span',live.name+' · hasta el '+day(live.until)));nowTd.append(box);}
   else nowTd.append(el('span',s.held?'Reservado (pago para revisar)':'Libre',s.held?'ads-held':'ads-free'));
   const act=el('td');if(on)act.append(confirmBtn('Sacar','Tocá de nuevo para sacarlo',()=>run('takeDown',{slot:s.id},'Aviso sacado.'),'danger'));
   tr.append(el('td',s.name),price,nowTd,act);table.append(tr);
  }
  scroll.append(table);places.append(scroll);root.append(places);

  // The requests, newest first.
  const reqs=el('article','','panel ads-panel');reqs.append(el('h2','Pedidos'));
  const all=data.requests||[];
  if(!all.length)reqs.append(el('p','Todavía no hay pedidos.','note'));
  const cards=el('div','','ads-requests');
  const slotName=id=>(data.slots||[]).find(s=>s.id===id)?.name||id;
  for(const r of all){
   const c=el('div','','ads-request '+r.status);
   const logo=el('div','','ads-logo');if(r.logo){const i=new Image();i.src=r.logo;i.alt='';logo.append(i);}else logo.textContent='Sin logo';
   const body=el('div','','ads-request-body');
   body.append(el('b',r.business),el('span',STATUS[r.status]||r.status,'ads-status'));
   body.append(el('p',slotName(r.slot)+' · '+r.weeks+(r.weeks===1?' semana':' semanas')+' · '+money(r.amount)+(r.mode==='contact'?' (todavía sin pagar)':'')));
   body.append(el('p','Contacto: '+r.contact+(r.name?' · cuenta: '+r.name:'')));
   if(r.link){const a=el('a',r.link);a.href=r.link;a.target='_blank';a.rel='noopener';const p=el('p','Link: ');p.append(a);body.append(p);}
   if(r.message)body.append(el('p','“'+r.message+'”','ads-message'));
   body.append(el('small','Pedido el '+when(r.createdAt)+(r.status==='approved'&&r.until?' · publicado hasta el '+day(r.until):''),'note'));
   const acts=el('div','','tourney-actions');
   if(r.status==='paid'||r.status==='contact')acts.append(btn('Aprobar y publicar',()=>run('approve',{id:r.id},'Publicado.'),'primary'));
   if(['paid','contact','pending'].includes(r.status))acts.append(confirmBtn('Rechazar',r.status==='paid'?'Tocá de nuevo: se devuelve el pago':'Tocá de nuevo para rechazar',()=>run('reject',{id:r.id},r.status==='paid'?'Rechazado y devuelto.':'Rechazado.'),'danger'));
   if(acts.childElementCount)body.append(acts);
   c.append(logo,body);cards.append(c);
  }
  reqs.append(cards);root.append(reqs);
 }
 return {load};
}
