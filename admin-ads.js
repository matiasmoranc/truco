// Publicidad tab of the administrator panel: who sees the ads (nobody, the list or everyone, for the banner of the
// lobby and for the ad wall of the bar, each on its own; the people of the list), the price of each place, what is on each place now, and the
// requests of the businesses: approve (it goes live for the weeks asked) or reject (a paid one is refunded).
// call: the adminAds callable ({action,...} -> data). See functions/ads.cjs.
import {adItem,AD_FONTS,loadAdFont} from './ads-banner.js?v=20261215-adstats';
const ZONE='America/Montevideo';
const FONT_NAMES=[["dm","DM Sans (la del juego)"],["museomoderno","MuseoModerno"],["montserrat","Montserrat"],["poppins","Poppins"],["fredoka","Fredoka (redondeada)"],["bebas","Bebas Neue (alta, mayúsculas)"],["oswald","Oswald (angosta)"],["anton","Anton (gruesa)"],["righteous","Righteous (retro)"],["bungee","Bungee (cartel)"],["playfair","Playfair (elegante)"],["merriweather","Merriweather (diario)"],["robotoslab","Roboto Slab"],["lobster","Lobster (cursiva)"],["pacifico","Pacifico (playera)"],["caveat","Caveat (a mano)"],["marker","Permanent Marker (marcador)"],["system","Del sistema"]];
// A picture for the banner, shrunk in the browser: at most 120 px high and 400 px wide, as WEBP.
function shrinkImage(file){return new Promise((resolve,reject)=>{const url=URL.createObjectURL(file),img=new Image();
 img.onload=()=>{const k=Math.min(1,120/img.height,400/img.width),c=document.createElement('canvas');c.width=Math.max(1,Math.round(img.width*k));c.height=Math.max(1,Math.round(img.height*k));
  c.getContext('2d').drawImage(img,0,0,c.width,c.height);URL.revokeObjectURL(url);let out=c.toDataURL('image/webp',.85);if(!out.startsWith('data:image/webp'))out=c.toDataURL('image/png');resolve(out);};
 img.onerror=()=>{URL.revokeObjectURL(url);reject(new Error('No se pudo leer la imagen.'));};img.src=url;});}
function el(tag,text,cls){const e=document.createElement(tag);if(text!=null&&text!=='')e.textContent=text;if(cls)e.className=cls;return e;}
const btn=(text,handler,cls)=>{const b=el('button',text,cls);b.type='button';b.addEventListener('click',handler);return b;};
const money=n=>'$U '+Number(n||0).toLocaleString('es-UY');
const day=ms=>ms?new Date(ms).toLocaleDateString('es-UY',{timeZone:ZONE,day:'numeric',month:'short'}):'—';
const when=ms=>ms?new Date(ms).toLocaleString('es-UY',{timeZone:ZONE,day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}):'—';
const STATUS={pending:'Esperando el pago',paid:'Pagó · para revisar',contact:'Pidió que lo contacten',approved:'Publicado',rejected:'Rechazado',refunded:'Rechazado y devuelto'};
function notice(text){let box=document.getElementById('ads-toast');if(!box){box=el('div','','tourney-toast');box.id='ads-toast';document.body.append(box);}box.textContent=text;box.hidden=false;clearTimeout(notice.timer);notice.timer=setTimeout(()=>box.hidden=true,3200);}
// A button that asks for a second tap before doing something that cannot be undone.
function confirmBtn(text,again,act,cls){const b=btn(text,()=>{if(b.dataset.confirm==='1')act();else{b.dataset.confirm='1';b.textContent=again;}},cls);return b;}

export function installAds({root,call,toast=notice,badge=null}){
 let data=null,busy=false,statDays=7;
 const showCount=n=>{if(badge){badge.hidden=!n;badge.textContent=n||'';}};
 // The number of new requests on the Publicidad tab of the menu, asked when the panel refreshes.
 async function checkNew(){try{showCount((await call({action:'unseen'})).data.count||0);}catch{}}
 // Only that number every 2 minutes (one small read), not the whole panel.
 if(badge)setInterval(()=>{if(!document.hidden)checkNew();},120000);
 async function run(action,payload,done,ok){
  if(busy)return;busy=true;
  try{await call({action,...payload});ok?.();if(done)toast(done);await load();}
  catch(error){toast(error?.message||'No se pudo completar.');}
  finally{busy=false;}
 }
 // Opening the tab shows the new requests marked "Nuevo" and counts them as seen.
 async function load(){
  try{data=(await call({action:'list'})).data;render();if((data.requests||[]).some(r=>r.status!=='pending'&&r.createdAt>data.seenAt)){call({action:'seen'}).catch(()=>{});}showCount(0);}
  catch(error){root.replaceChildren(el('p',error?.message||'No se pudo cargar la publicidad.','note'));}
 }
 // The administrator's own ads of the lobby banner: the list (with how each looks) and the editor.
 let editing=null;
 function lobbyAds(now){
  const box=el('article','','panel ads-panel');box.append(el('h2','Publicidades del banner del lobby'));
  box.append(el('p','Las que están activas pasan una detrás de la otra en el banner, junto con la que haya pagado una marca.','note'));
  const ads=Object.entries(data.live?.lobbyAds||{}).sort((a,b)=>(a[1].createdAt||0)-(b[1].createdAt||0));
  if(!ads.length)box.append(el('p','Todavía no hay ninguna.','note'));
  for(const [id,ad] of ads){
   const row=el('div','','ads-own'+(ad.on===false?' off':''));
   const strip=el('div','','ads-preview');strip.append(adItem(ad));row.append(strip);
   const ended=Number(ad.until)>0&&Number(ad.until)<=now;
   row.append(el('small',(ad.on===false?'Pausada':ended?'Terminó el '+day(ad.until):'Activa')+(ad.until&&!ended?' · hasta el '+day(ad.until):'')+(ad.link?' · '+ad.link:''),'note'));
   const acts=el('div','','ads-own-actions');
   acts.append(btn('Editar',()=>{editing={id,...ad};render();}),
    btn(ad.on===false?'Activar':'Pausar',()=>run('lobbyAd',{id,ad:{...ad,on:ad.on===false}},ad.on===false?'Activada.':'Pausada.')),
    confirmBtn('Borrar','Tocá de nuevo para borrarla',()=>run('lobbyAdRemove',{id},'Borrada.'),'danger'));
   row.append(acts);box.append(row);
  }
  if(!editing)box.append(btn('Nueva publicidad',()=>{editing={title:'',text:'',bg:'#1f4a36',color:'#ffffff',font:'dm',size:16,on:true};render();},'primary'));
  else box.append(editor());
  return box;
 }
 function editor(){
  const ad=editing,form=el('form','','ads-editor');
  form.append(el('h3',ad.id?'Editar publicidad':'Nueva publicidad'));
  const preview=el('div','','ads-preview big'),show=()=>preview.replaceChildren(adItem(ad));
  const field=(label,input)=>{const l=el('label','','ads-field');l.append(el('span',label),input);form.append(l);return input;};
  const input=(type,key,attrs={})=>{const i=el('input');i.type=type;i.value=ad[key]??'';Object.assign(i,attrs);i.addEventListener('input',()=>{ad[key]=type==='range'?Number(i.value):i.value;show();});return i;};
  field('Título',input('text','title',{maxLength:40,placeholder:'Ej.: Parrilla El Fogón'}));
  field('Texto',input('text','text',{maxLength:90,placeholder:'Ej.: 2x1 los jueves'}));
  const pic=el('input');pic.type='file';pic.accept='image/png,image/jpeg,image/webp';
  pic.addEventListener('change',async()=>{const f=pic.files?.[0];if(!f)return;try{ad.logo=await shrinkImage(f);show();}catch(e){toast(e.message);}});
  const picRow=el('div','','ads-pic');picRow.append(pic,btn('Sacar imagen',()=>{ad.logo=null;pic.value='';show();}));
  field('Imagen (logo)',picRow);
  field('Link al tocar (opcional)',input('url','link',{placeholder:'https://…'}));
  const colors=el('div','','ads-colors');
  for(const [key,label] of [['bg','Fondo'],['color','Letra']]){const l=el('label','','ads-color');l.append(input('color',key),el('span',label));colors.append(l);}
  field('Colores',colors);
  // Each option written in its own font, so it can be chosen by eye.
  const font=el('select');for(const [v,t] of FONT_NAMES){loadAdFont(v);const o=el('option',t);o.value=v;o.selected=ad.font===v;o.style.fontFamily=AD_FONTS[v].css;font.append(o);}
  font.addEventListener('change',()=>{ad.font=font.value;show();});field('Fuente',font);
  const size=input('range','size',{min:12,max:26,step:1}),sizeOut=el('b',ad.size+' px');size.addEventListener('input',()=>sizeOut.textContent=size.value+' px');
  const sizeRow=el('div','','ads-size');sizeRow.append(size,sizeOut);field('Tamaño de la letra',sizeRow);
  const until=el('input');until.type='date';if(ad.until)until.value=new Date(ad.until).toLocaleDateString('en-CA',{timeZone:ZONE});
  until.addEventListener('input',()=>{ad.until=until.value?Date.parse(until.value+'T23:59:59-03:00'):null;});
  field('Hasta (opcional, si no, queda hasta que la pauses)',until);
  form.append(el('span','Así se ve:','ads-preview-label'),preview);show();
  const acts=el('div','','ads-own-actions');const save=el('button','Guardar','primary');save.type='submit';
  acts.append(save,btn('Cancelar',()=>{editing=null;render();}));form.append(acts);
  form.onsubmit=e=>{e.preventDefault();const {id,createdAt,...body}=ad;run('lobbyAd',{id:id||undefined,ad:body},'Guardada.',()=>{editing=null;});};
  return form;
 }
 // How many saw and tapped each ad, over the last 7 or 30 days, and the visits to publicidad.html.
 function adNumbers(){
  const box=el('article','','panel ads-panel');box.append(el('h2','Cuántas veces las tocaron'));
  const pick=el('div','','ads-audience-options');
  for(const n of [7,30]){const b=btn('Últimos '+n+' días',()=>{statDays=n;render();},'ads-audience-option'+(statDays===n?' active':''));b.setAttribute('aria-pressed',String(statDays===n));pick.append(b);}
  box.append(pick);
  const st=data.adStats||{},days=(st.days||[]).slice(0,statDays),sum=(rows,k)=>days.reduce((t,d)=>t+(rows?.[d]?.[k]||0),0);
  const visits=days.reduce((t,d)=>t+(st.pageVisits?.[d]||0),0);
  box.append(el('p','Visitas a la página de publicidad (trucouruguayo.uy/publicidad.html): '+visits.toLocaleString('es-UY'),'note'));
  const own=data.live?.lobbyAds||{},reqs=Object.fromEntries((data.requests||[]).map(r=>[r.id,r]));
  const name=id=>{
   if(id==='invite')return 'Banner del lobby: «Acá puede aparecer tu marca»';
   const bar=/^invite-bar(\d)$/.exec(id);if(bar)return 'Cuadro '+bar[1]+' libre del Lobby Virtual';
   if(id.startsWith('req-')){const r=reqs[id.slice(4)];return r?r.business+' (pagada)':'Publicidad pagada';}
   const a=own[id];return a?'Banner del lobby: '+String(a.title||a.text||'Sin título').replace(/^[\s·•-]+/,'')+(a.on===false?' (pausada)':''):'Publicidad borrada';
  };
  // Every ad shown or touched in these days, plus the banner's own ads even before anyone saw them (0 toques).
  const ids=new Set([...Object.entries(st.ads||{}).filter(([,a])=>sum(a.days,'views')||sum(a.days,'taps')).map(([id])=>id),...Object.keys(own)]);
  const order=id=>id==='invite'?0:/^invite-bar/.test(id)?2:1;
  const rows=[...ids].map(id=>({id,taps:sum(st.ads?.[id]?.days,'taps')}))
   .sort((a,b)=>order(a.id)-order(b.id)||b.taps-a.taps||name(a.id).localeCompare(name(b.id),'es'));
  if(!rows.length){box.append(el('p','Todavía no hay datos en estos días. Se cuenta desde el 15 de diciembre de 2026.','note'));return box;}
  const scroll=el('div','','table-scroll'),table=el('table','','data-table ads-table');
  const head=el('tr');for(const t of ['Publicidad','Toques'])head.append(el('th',t));table.append(head);
  const fmt=n=>n.toLocaleString('es-UY');
  for(const r of rows){const tr=el('tr');tr.append(el('td',name(r.id)),el('td',fmt(r.taps)));table.append(tr);}
  scroll.append(table);box.append(scroll);
  box.append(el('p','Cuenta cada vez que alguien tocó la publicidad (en el banner del lobby o en un cuadro del Lobby Virtual).','note'));
  return box;
 }
 function render(){
  const now=data.now||Date.now();
  root.replaceChildren();
  root.append(el('p','Elegí quién ve cada publicidad. Con "Nadie" no la ve nadie, tampoco los administradores; con las otras opciones los administradores la ven siempre. La página de publicidad la ve la lista, y todos cuando alguna publicidad está para todos.','note'));
  root.append(el('p','Página: trucouruguayo.uy/publicidad.html','note'));

  // Who sees it.
  const who=el('article','','panel ads-panel');who.append(el('h2','Quién lo ve'));
  const OPTIONS=[['off','Nadie'],['list','Solo la lista'],['all','Todos con cuenta'],['public','Todos, también sin cuenta']];
  for(const [place,label] of [['lobby','Banner del lobby'],['bar','Cuadros del Lobby Virtual']]){
   const row=el('div','','ads-audience');row.append(el('span',label));
   const pick=el('div','','ads-audience-options');
   for(const [mode,text] of OPTIONS.filter(([m])=>place==='lobby'||m!=='public')){const b=btn(text,()=>{if(data.audience?.[place]!==mode)run('audience',{place,mode},label+': '+text.toLowerCase()+'.');},'ads-audience-option'+(data.audience?.[place]===mode?' active':''));b.setAttribute('aria-pressed',String(data.audience?.[place]===mode));pick.append(b);}
   row.append(pick);who.append(row);
  }
  who.append(el('h3','La lista'));
  const add=el('form','','ads-add');const name=el('input');name.placeholder='Nombre de usuario';name.autocomplete='off';
  add.append(name,el('button','Agregar','primary'));
  add.onsubmit=e=>{e.preventDefault();const v=name.value.trim();if(v)run('access',{username:v,add:true},v+' ya puede verlo.');};
  who.append(add);
  const people=Object.entries(data.access||{}).sort((a,b)=>(a[1].name||'').localeCompare(b[1].name||''));
  if(!people.length)who.append(el('p','Todavía no agregaste a nadie (con "Solo la lista" vos lo ves igual, por ser administrador).','note'));
  const list=el('div','','ads-people');
  for(const [uid,p] of people){const row=el('div','','ads-person');row.append(el('span',p.name||uid),btn('Quitar',()=>run('access',{uid,add:false},'Quitado.'),'danger'));list.append(row);}
  who.append(list);root.append(who);
  root.append(adNumbers());
  root.append(lobbyAds(now));

  // Places, prices and what is on now.
  const places=el('article','','panel ads-panel');places.append(el('h2','Lugares y precios'));
  const scroll=el('div','','table-scroll'),table=el('table','','data-table ads-table');
  const head=el('tr');for(const t of ['Lugar','Precio por semana','Descuento','Ahora',''])head.append(el('th',t));table.append(head);
  for(const s of data.slots||[]){
   const tr=el('tr'),live=data.live?.[s.id],on=live&&Number(live.until)>now;
   const price=el('td');const input=el('input');input.type='number';input.min='50';input.step='50';input.value=s.price;input.className='ads-price';
   price.append(input,btn('Guardar',()=>run('price',{slot:s.id,price:Number(input.value)},'Precio guardado.')));
   // The discount: a percent and, if wanted, the last day; 0 takes it off. The page shows it on the place.
   const off=el('td'),pct=el('input');pct.type='number';pct.min='0';pct.max='90';pct.step='5';pct.value=s.discount?.percent||0;pct.className='ads-price ads-pct';
   const end=el('input');end.type='date';end.title='Hasta (opcional)';if(s.discount?.until)end.value=new Date(s.discount.until).toLocaleDateString('en-CA',{timeZone:ZONE});
   const offRow=el('div','','ads-discount');offRow.append(pct,el('span','%'),end,btn('Guardar',()=>run('discount',{slot:s.id,percent:Number(pct.value),until:end.value?Date.parse(end.value+'T23:59:59-03:00'):null},Number(pct.value)?'Descuento guardado.':'Descuento sacado.')));
   off.append(offRow);if(s.discount)off.append(el('small','Ahora: '+money(s.weekPrice)+' por semana'+(s.discount.until?' · hasta el '+day(s.discount.until):''),'note'));
   const nowTd=el('td');
   if(on){const box=el('span','','ads-live');if(live.logo){const i=new Image();i.src=live.logo;i.alt='';box.append(i);}box.append(el('span',live.name+' · hasta el '+day(live.until)));nowTd.append(box);}
   else nowTd.append(el('span',s.held?'Reservado (pago para revisar)':'Libre',s.held?'ads-held':'ads-free'));
   const act=el('td');if(on)act.append(confirmBtn('Sacar','Tocá de nuevo para sacarlo',()=>run('takeDown',{slot:s.id},'Aviso sacado.'),'danger'));
   tr.append(el('td',s.name),price,off,nowTd,act);table.append(tr);
  }
  scroll.append(table);places.append(scroll);root.append(places);

  // The requests, newest first.
  const reqs=el('article','','panel ads-panel');reqs.append(el('h2','Pedidos'));
  const all=data.requests||[];
  if(!all.length)reqs.append(el('p','Todavía no hay pedidos.','note'));
  const cards=el('div','','ads-requests');
  const slotName=id=>(data.slots||[]).find(s=>s.id===id)?.name||id;
  for(const r of all){
   const fresh=r.status!=='pending'&&r.createdAt>(data.seenAt||0);
   const c=el('div','','ads-request '+r.status+(fresh?' new':''));
   const logo=el('div','','ads-logo');if(r.logo){const i=new Image();i.src=r.logo;i.alt='';logo.append(i);}else logo.textContent='Sin logo';
   const body=el('div','','ads-request-body');
   body.append(el('b',r.business),el('span',STATUS[r.status]||r.status,'ads-status'));if(fresh)body.append(el('span','Nuevo','ads-new'));
   body.append(el('p',slotName(r.slot)+' · '+r.weeks+(r.weeks===1?' semana':' semanas')+' · '+money(r.amount)+(r.discount?' (con '+r.discount+' % de descuento)':'')+(r.mode==='contact'?' · todavía sin pagar':'')));
   body.append(el('p','Contacto: '+r.contact+(r.name?' · cuenta: '+r.name:'')));
   if(r.link){const a=el('a',r.link);a.href=r.link;a.target='_blank';a.rel='noopener';const p=el('p','Link: ');p.append(a);body.append(p);}
   if(r.message)body.append(el('p','“'+r.message+'”','ads-message'));
   body.append(el('small','Pedido el '+when(r.createdAt)+(r.status==='approved'&&r.until?' · publicado hasta el '+day(r.until):''),'note'));
   const acts=el('div','','tourney-actions');
   if(r.status==='paid'||r.status==='contact')acts.append(btn('Aprobar y publicar',()=>run('approve',{id:r.id},'Publicado.'),'primary'));
   if(['paid','contact','pending'].includes(r.status))acts.append(confirmBtn('Rechazar',r.status==='paid'?'Tocá de nuevo: se devuelve el pago':'Tocá de nuevo para rechazar',()=>run('reject',{id:r.id},r.status==='paid'?'Rechazado y devuelto.':'Rechazado.'),'danger'));
   // On its place now: take it off. Anything not paid and waiting: delete it from the list (if it is on, it comes off too).
   const onNow=data.live?.[r.slot]?.requestId===r.id&&Number(data.live[r.slot].until)>(data.now||Date.now());
   if(onNow)acts.append(confirmBtn('Sacar del juego','Tocá de nuevo para sacarlo',()=>run('takeDown',{slot:r.slot},'Aviso sacado.'),'danger'));
   if(r.status!=='paid')acts.append(confirmBtn('Borrar pedido',onNow?'Tocá de nuevo: se saca y se borra':'Tocá de nuevo para borrarlo',()=>run('removeRequest',{id:r.id},'Pedido borrado.'),'danger'));
   if(acts.childElementCount)body.append(acts);
   c.append(logo,body);cards.append(c);
  }
  reqs.append(cards);root.append(reqs);
 }
 return {load,checkNew};
}
