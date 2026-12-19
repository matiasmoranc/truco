// Notificaciones tab of the administrator panel: pick the audience with filters (it shows how many people it
// reaches), write the title and text with their character counts and a preview of how it looks on Android and
// iPhone, send a test to your own phone, send it, and see what was sent (delivered and opened).
// call: the adminPush callable ({action,...} -> data). See functions/push-campaigns.cjs.
const ZONE='America/Montevideo';
const LIMITS={title:65,body:240};
// Roughly what shows before it is cut with "…".
const FITS={title:40,bodyAndroid:45,bodyIos:150};
const OPEN_NAMES={lobby:'el Lobby',bar:'el Lobby Virtual',friends:'Amigos'};
const EMOJIS=['🃏','🔥','🏆','🎉','👀','⏰','💪','🍻','🇺🇾','😎'];
const PRESETS=[
 ['Sin jugar hace 14 días',{played:'over',playedDays:14,includeNever:false}],
 ['Nunca jugaron',{played:'never'}],
 ['Nuevos de esta semana',{joined:'within',joinedDays:7}],
 ['Jugaron esta semana',{played:'within',playedDays:7}],
 ['Todos',{}]
];
const DEFAULTS={platform:'all',played:'any',playedDays:14,includeNever:false,seen:'any',seenDays:14,joined:'any',joinedDays:7,levelMin:'',levelMax:'',gamesMin:'',gamesMax:'',divs:[],versionBelow:'',test:'exclude',cooldownHours:24};
const chars=text=>[...String(text||'')].length;
function el(tag,text,cls){const e=document.createElement(tag);if(text!=null&&text!=='')e.textContent=text;if(cls)e.className=cls;return e;}
const when=ms=>ms?new Date(ms).toLocaleString('es-UY',{timeZone:ZONE,day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}):'—';
const ago=ms=>{if(!ms)return 'nunca';const d=Math.floor((Date.now()-ms)/86400000);return d<=0?'hoy':d===1?'ayer':'hace '+d+' días';};
const plural=(n,one,many)=>n.toLocaleString('es-UY')+' '+(n===1?one:many);
function notice(text){let box=document.getElementById('push-toast');if(!box){box=el('div','','tourney-toast');box.id='push-toast';document.body.append(box);}box.textContent=text;box.hidden=false;clearTimeout(notice.timer);notice.timer=setTimeout(()=>box.hidden=true,3600);}

// What went wrong, in words: the server's own message, or a plain one when it failed or took too long.
function friendly(error,fallback){
 const code=String(error?.code||'').replace('functions/','');
 if(['internal','unavailable','deadline-exceeded','unknown'].includes(code)||!error?.message||error.message==='internal')return fallback+' El servidor tardó en responder; probá de nuevo.';
 return error.message;
}
const spinner=()=>el('i','','push-spin');
export function installNotifications({root,call,toast=notice}){
 let filters={...DEFAULTS},options=null,audience=null,shown=null,first=true,counting=false,again=false,historyState='loading',history=[],timer=null,asked=0,busy=false,built=false,confirmTimer=null;
 const message={title:'',body:'',open:'lobby'};
 const ui={};
 const field=(label,control,hint)=>{const l=el('label','','push-field');l.append(el('span',label,'push-label'),control);if(hint)l.append(el('small',hint,'push-hint'));return l;};
 const select=(key,list,onChange)=>{const s=document.createElement('select');for(const [v,t] of list){const o=el('option',t);o.value=v;s.append(o);}s.value=String(filters[key]);s.onchange=()=>{filters[key]=s.value;onChange?.();changed();};ui[key]=s;return s;};
 const number=(key,min,max,placeholder)=>{const i=document.createElement('input');i.type='number';i.min=min;i.max=max;i.inputMode='numeric';i.placeholder=placeholder||'';i.value=filters[key];i.oninput=()=>{filters[key]=i.value;changed();};ui[key]=i;return i;};
 // "Hace más de / En los últimos" + days, for last game, last visit and sign-up.
 function when3(label,key,daysKey,list,extra){
  const box=el('div','','push-when'),days=number(daysKey,1,3650),unit=el('span','días','push-unit');
  const sync=()=>{const show=['over','within'].includes(filters[key]);days.hidden=unit.hidden=!show;if(extra)extra.hidden=filters[key]!=='over';};
  box.append(select(key,list,sync),days,unit);sync();ui[key+'Sync']=sync;
  const wrap=field(label,box);if(extra)wrap.append(extra);return wrap;
 }
 function build(){
  built=true;root.replaceChildren();
  // ---- Audience: filter groups on the left, the count on the right ----
  const who=el('article','','panel push-audience');
  const head=el('div','','push-head');const titles=el('div');titles.append(el('h2','1 · A quién le llega'),el('p','Elegí un atajo o combiná filtros. La cantidad se actualiza sola.','push-sub'));
  const presets=el('div','','push-presets');ui.presets=[];
  presets.append(el('span','Atajos','push-presets-label'));
  for(const [name,values] of PRESETS){const b=el('button',name,'chip');b.type='button';b.dataset.values=JSON.stringify({...DEFAULTS,...values});b.onclick=()=>{filters={...DEFAULTS,...values};syncInputs();changed(true);};ui.presets.push(b);presets.append(b);}
  head.append(titles,presets);who.append(head);
  const layout=el('div','','push-audience-body'),groups=el('div','','push-groups');
  const group=(title,hint,...rows)=>{const g=el('section','','push-group'),h=el('header');h.append(el('h3',title));if(hint)h.append(el('span',hint,'push-group-hint'));g.append(h,...rows);return g;};
  const row=(label,control,hint)=>{const r=el('div','','push-row'),l=el('div','','push-row-label');l.append(el('span',label));if(hint)l.append(el('small',hint));r.append(l,control);return r;};
  const segmented=(key,list)=>{const box=el('div','','push-seg');ui[key+'Seg']=[];for(const [v,t] of list){const b=el('button',t);b.type='button';b.dataset.value=v;b.onclick=()=>{filters[key]=v;syncSeg();changed();};ui[key+'Seg'].push(b);box.append(b);}return box;};
  const never=el('label','','switch push-never');ui.includeNever=document.createElement('input');ui.includeNever.type='checkbox';ui.includeNever.checked=filters.includeNever;ui.includeNever.onchange=()=>{filters.includeNever=ui.includeNever.checked;changed();};never.append(ui.includeNever,el('span','Sumar a los que nunca jugaron'));
  const whenBox=(key,daysKey,list,extra)=>{const box=el('div','','push-when-wrap'),line=el('div','','push-when'),days=number(daysKey,1,3650),unit=el('span','días','push-unit');
   const sync=()=>{const show=['over','within'].includes(filters[key]);days.hidden=unit.hidden=!show;if(extra)extra.hidden=filters[key]!=='over';};
   line.append(select(key,list,sync),days,unit);box.append(line);if(extra)box.append(extra);sync();ui[key+'Sync']=sync;return box;};
  const range=(a,b,max)=>{const r=el('div','','push-range');r.append(number(a,0,max,'desde'),el('span','–','push-unit'),number(b,0,max,'hasta'));return r;};
  const divs=el('div','','push-seg multi');ui.divs=[];
  for(const [v,t] of [['none','Sin div.'],['1','Div 1'],['2','Div 2'],['3','Div 3']]){const l=el('label'),c=document.createElement('input');c.type='checkbox';c.value=v;c.checked=filters.divs.includes(v);c.onchange=()=>{filters.divs=ui.divs.filter(x=>x.checked).map(x=>x.value);changed();};ui.divs.push(c);l.append(c,el('span',t));divs.append(l);}
  ui.versionBelow=document.createElement('select');ui.versionBelow.onchange=()=>{filters.versionBelow=ui.versionBelow.value;changed();};fillVersions();
  const cool=el('div','','push-when');cool.append(number('cooldownHours',0,1440),el('span','horas','push-unit'));
  const playedList=[['any','Cualquiera'],['over','Hace más de…'],['within','En los últimos…'],['never','Nunca jugó']],agoList=[['any','Cualquiera'],['over','Hace más de…'],['within','En los últimos…']];
  groups.append(
   group('Actividad','Cuándo jugó y entró por última vez',
    row('Última partida',whenBox('played','playedDays',playedList,never)),
    row('Última vez que entró',whenBox('seen','seenDays',agoList)),
    row('Se registró',whenBox('joined','joinedDays',agoList))),
   group('Jugador','Nivel, experiencia y divisional',
    row('Nivel',range('levelMin','levelMax',500)),
    row('Partidas terminadas',range('gamesMin','gamesMax',1000000)),
    row('Divisional',divs,'Sin marcar: todas')),
   group('Teléfono y app',null,
    row('Teléfono',segmented('platform',[['all','Todos'],['android','Android'],['ios','iPhone']])),
    row('Versión de la app',ui.versionBelow,'Para pedir que actualicen')),
   group('Envío',null,
    row('Cuentas de prueba',segmented('test',[['exclude','Sin ellas'],['include','Incluir'],['only','Solo ellas']])),
    row('No repetir',cool,'Saltea a quien recibió una hace menos (0 = nunca)')));
  ui.count=el('aside','','push-count');
  layout.append(groups,ui.count);who.append(layout);
  root.append(who);
  syncSeg();
  // ---- Message ----
  const msg=el('article','','panel push-message');
  msg.append(Object.assign(el('div','','panel-head'),{}));msg.firstChild.append(el('h2','2 · El mensaje'));
  const form=el('div','','push-compose'),left=el('div','','push-inputs');
  ui.title=document.createElement('input');ui.title.maxLength=LIMITS.title*2;ui.title.placeholder='Ej.: ¡Te extrañamos en la mesa! 🃏';
  ui.titleCount=el('small','','push-counter');
  ui.body=document.createElement('textarea');ui.body.rows=4;ui.body.placeholder='Ej.: Hay gente esperando para jugar al truco. ¿Una partidita?';
  ui.bodyCount=el('small','','push-counter');
  const emojis=el('div','','push-emojis');for(const e of EMOJIS){const b=el('button',e,'emoji');b.type='button';b.title='Agregar '+e;b.onclick=()=>insert(e);emojis.append(b);}
  let lastFocus=ui.body;ui.title.onfocus=()=>lastFocus=ui.title;ui.body.onfocus=()=>lastFocus=ui.body;
  function insert(text){const t=lastFocus,s=t.selectionStart??t.value.length,e=t.selectionEnd??s;t.value=t.value.slice(0,s)+text+t.value.slice(e);t.focus();t.selectionStart=t.selectionEnd=s+text.length;t.dispatchEvent(new Event('input'));}
  ui.title.oninput=()=>{message.title=ui.title.value;renderMessage();};ui.body.oninput=()=>{message.body=ui.body.value;renderMessage();};
  const openSel=document.createElement('select');for(const [v,t] of [['lobby','Abrir el juego (Lobby)'],['bar','Abrir el Lobby Virtual'],['friends','Abrir Amigos']]){const o=el('option',t);o.value=v;openSel.append(o);}
  openSel.onchange=()=>{message.open=openSel.value;renderMessage();};
  left.append(field('Título',ui.title),ui.titleCount,field('Texto',ui.body),ui.bodyCount,emojis,
   field('Al tocarla',openSel,'Lobby Virtual y Amigos funcionan desde la próxima versión de la app; en las anteriores abre el juego.'));
  const right=el('div','','push-previews');
  ui.android=el('div','','push-preview android');ui.ios=el('div','','push-preview ios');
  right.append(el('span','Así se ve en Android','push-label'),ui.android,el('span','Así se ve en iPhone','push-label'),ui.ios);
  form.append(left,right);msg.append(form);
  const actions=el('div','','push-actions');
  ui.test=el('button','Mandarme una prueba','');ui.test.type='button';ui.test.onclick=sendTest;
  ui.send=el('button','Enviar','primary');ui.send.type='button';ui.send.onclick=send;
  ui.sendNote=el('small','','push-hint');
  actions.append(ui.test,ui.send,ui.sendNote);msg.append(actions);
  root.append(msg);
  // ---- History ----
  const past=el('article','','panel');const ph=el('div','','panel-head');ph.append(el('h2','Enviadas'));past.append(ph);
  ui.history=el('div','','table-scroll');past.append(ui.history);root.append(past);
  renderMessage();renderCount();renderHistory();
 }
 function fillVersions(){
  if(!ui.versionBelow)return;ui.versionBelow.replaceChildren();
  const any=el('option','Cualquiera');any.value='';ui.versionBelow.append(any);
  for(const v of options?.versions||[]){const o=el('option','Anterior a la '+v);o.value=v;ui.versionBelow.append(o);}
  ui.versionBelow.value=filters.versionBelow;
 }
 function syncSeg(){
  for(const k of ['platform','test'])for(const b of ui[k+'Seg']||[])b.classList.toggle('active',b.dataset.value===filters[k]);
  const now=JSON.stringify(filters);for(const b of ui.presets||[])b.classList.toggle('active',b.dataset.values===now);
 }
 function syncInputs(){
  for(const k of ['platform','played','seen','joined','test'])if(ui[k])ui[k].value=filters[k];
  for(const k of ['playedDays','seenDays','joinedDays','levelMin','levelMax','gamesMin','gamesMax','cooldownHours'])if(ui[k])ui[k].value=filters[k];
  ui.includeNever.checked=filters.includeNever;for(const c of ui.divs)c.checked=filters.divs.includes(c.value);
  ui.versionBelow.value=filters.versionBelow;for(const k of ['played','seen','joined'])ui[k+'Sync']?.();syncSeg();
 }
 // The count follows the filters a moment after the last change.
 function changed(now){syncSeg();audience=null;renderCount();renderMessage();clearTimeout(timer);timer=setTimeout(count,now?0:600);}
 async function count(){
  if(counting){again=true;return;}
  counting=true;again=false;renderCount();
  const sent=JSON.stringify(filters);
  try{const data=(await call({action:'preview',filters})).data;if(JSON.stringify(filters)===sent){audience=shown=data;first=false;}}
  catch(error){if(JSON.stringify(filters)===sent)audience={error:friendly(error,'No se pudo contar el público.')};}
  finally{counting=false;}
  if(again||JSON.stringify(filters)!==sent&&!audience){again=false;return count();}
  renderCount();renderMessage();
 }
 function renderCount(){
  if(!ui.count)return;ui.count.replaceChildren();
  ui.count.append(el('span','Público elegido','push-count-label'));
  ui.count.classList.toggle('updating',!audience&&!!shown);
  if(!audience&&!shown){
   const wait=el('div','','push-loading');wait.append(spinner(),el('strong',first?'Cargando jugadores…':'Contando…'),el('span',first?'Buscamos quiénes tienen la app y las notificaciones permitidas. La primera vez tarda unos segundos.':'Aplicando los filtros.'));
   ui.count.append(wait);return;}
  if(audience?.error){
   const box=el('div','','push-failed');box.append(el('strong','No se pudo contar'),el('span',audience.error));
   const retry=el('button','Reintentar','push-reset');retry.type='button';retry.onclick=()=>changed(true);box.append(retry);ui.count.append(box);return;}
  const data=audience||shown;
  if(!audience){const status=el('div','','push-status');status.append(spinner(),el('span','Actualizando con los filtros nuevos…'));ui.count.append(status);}
  return paintCount(data);
 }
 function paintCount(audience){
  const big=el('div','','push-total');big.append(el('strong',audience.count.toLocaleString('es-UY')),el('span',audience.count===1?'persona':'personas'));
  const share=audience.reachable?Math.round(audience.count/audience.reachable*100):0;
  const bar=el('div','','push-share');const fill=el('i');fill.style.width=Math.min(100,share)+'%';bar.append(fill);
  const of=el('p',share+'% de '+plural(audience.reachable,'persona','personas')+' con la app y avisos permitidos','push-of');
  const stats=el('dl','','push-stats');
  for(const [k,v] of [['Teléfonos',audience.devices],['Android',audience.android],['iPhone',audience.ios]]){const d=el('div');d.append(el('dt',k),el('dd',v.toLocaleString('es-UY')));stats.append(d);}
  ui.count.append(big,bar,of,stats);
  if(audience.optedOut||audience.recent){const out=el('ul','','push-out');
   if(audience.optedOut)out.append(el('li',plural(audience.optedOut,'apagó','apagaron')+' los recordatorios'));
   if(audience.recent)out.append(el('li',plural(audience.recent,'recibió','recibieron')+' una hace poco'));
   ui.count.append(el('span','Quedan afuera','push-count-label'),out);}
  if(audience.sample?.length){
   const d=el('details','','push-sample');d.append(el('summary',audience.count>audience.sample.length?'Ver algunos ('+audience.sample.length+' de '+audience.count+')':'Ver quiénes'));
   const list=el('ul');for(const p of audience.sample){const li=el('li');li.append(el('b',p.name),el('span','Nivel '+p.level+' · '+ago(p.lastPlayedAt)+' · '+p.platforms.map(x=>x==='ios'?'iPhone':'Android').join(' y ')+(p.test?' · prueba':'')));list.append(li);}
   d.append(list);ui.count.append(d);
  }
  const reset=el('button','Limpiar filtros','push-reset');reset.type='button';reset.onclick=()=>{filters={...DEFAULTS};syncInputs();changed(true);};ui.count.append(reset);
 }
 function renderMessage(){
  if(!ui.title)return;
  const t=chars(message.title),b=chars(message.body);
  ui.titleCount.textContent=t+' / '+LIMITS.title+' caracteres · se ve entero hasta unos '+FITS.title;ui.titleCount.className='push-counter '+(t>LIMITS.title?'over':t>FITS.title?'long':'ok');
  ui.bodyCount.textContent=b+' / '+LIMITS.body+' caracteres · Android cerrada muestra unos '+FITS.bodyAndroid+', iPhone unos '+FITS.bodyIos;ui.bodyCount.className='push-counter '+(b>LIMITS.body?'over':b>FITS.bodyIos?'long':'ok');
  const title=message.title.trim()||'Título de la notificación',body=message.body.trim()||'El texto aparece acá.';
  ui.android.replaceChildren();const ah=el('div','','push-app');ah.append(el('i','','push-icon'),el('span','Truco Uruguayo · ahora'));
  ui.android.append(ah,el('b',title,'push-title'),el('p',body,'push-body'));
  ui.ios.replaceChildren();const ih=el('div','','push-app');ih.append(el('i','','push-icon'),el('span','TRUCO URUGUAYO'),el('em','ahora'));
  ui.ios.append(ih,el('b',title,'push-title'),el('p',body,'push-body'));
  const ready=t>0&&b>0&&t<=LIMITS.title&&b<=LIMITS.body,n=audience?.count||0;
  ui.test.disabled=!ready||busy;
  ui.send.disabled=!ready||busy||!n;
  if(!ui.send.dataset.confirm&&!busy)ui.send.textContent=!audience&&!audience?.error?'Esperando el conteo…':n?'Enviar a '+plural(n,'persona','personas'):'Enviar';
  ui.sendNote.textContent=!ready?(t>LIMITS.title||b>LIMITS.body?'Acortá el texto para poder enviarla.':'Escribí el título y el texto.'):!n?'Elegí un público con al menos una persona.':'Al tocarla abre '+OPEN_NAMES[message.open]+'.';
 }
 async function sendTest(){
  if(busy)return;busy=true;renderMessage();ui.test.replaceChildren(spinner(),document.createTextNode(' Mandando prueba…'));
  try{const r=(await call({action:'test',message})).data;toast(r.delivered?'Te llegó a '+plural(r.delivered,'teléfono','teléfonos')+'. Mirá tu celular.':'No se pudo entregar a tu teléfono.');}
  catch(error){toast(friendly(error,'No se pudo mandar la prueba.'));}
  finally{busy=false;ui.test.textContent='Mandarme una prueba';renderMessage();}
 }
 // Two taps: the first asks to confirm, the second sends.
 async function send(){
  if(busy||!audience?.count)return;
  if(ui.send.dataset.confirm!=='1'){ui.send.dataset.confirm='1';ui.send.textContent='¿Seguro? Tocá de nuevo para enviar a '+plural(audience.count,'persona','personas');clearTimeout(confirmTimer);confirmTimer=setTimeout(()=>{delete ui.send.dataset.confirm;renderMessage();},6000);return;}
  delete ui.send.dataset.confirm;clearTimeout(confirmTimer);busy=true;ui.send.replaceChildren(spinner(),document.createTextNode(' Enviando a '+plural(audience.count,'persona','personas')+'…'));ui.send.disabled=ui.test.disabled=true;
  try{
   const requestId='p'+Date.now().toString(36)+Math.random().toString(36).slice(2,8);
   const r=(await call({action:'send',filters,message,expected:audience.count,requestId})).data;
   toast('Enviada a '+plural(r.recipients,'persona','personas')+' · '+plural(r.delivered||0,'teléfono la recibió','teléfonos la recibieron')+'.');
   message.title=message.body='';ui.title.value=ui.body.value='';
   await Promise.all([loadHistory(),count()]);
  }catch(error){toast(friendly(error,'No se pudo enviar.'));}
  finally{busy=false;renderMessage();}
 }
 async function loadHistory(){historyState='loading';renderHistory();try{history=(await call({action:'history'})).data.campaigns||[];historyState='ok';}catch{historyState='error';}renderHistory();}
 function renderHistory(){
  if(!ui.history)return;ui.history.replaceChildren();
  if(historyState==='loading'&&!history.length){const w=el('div','','push-status');w.append(spinner(),el('span','Cargando las enviadas…'));ui.history.append(w);return;}
  if(historyState==='error'){const b=el('div','','push-failed');const r=el('button','Reintentar','push-reset');r.type='button';r.onclick=loadHistory;b.append(el('span','No se pudieron cargar las enviadas.'),r);ui.history.append(b);return;}
  if(!history.length){ui.history.append(el('p','Todavía no mandaste ninguna.','note'));return;}
  const t=el('table','','data-table'),h=el('tr');for(const c of ['Fecha','Mensaje','Público','Personas','Recibida en','Abierta'])h.append(el('th',c));t.append(Object.assign(el('thead'),{}));t.firstChild.append(h);
  const body=el('tbody');
  for(const c of history){const r=el('tr'),m=el('td');m.append(el('b',c.title),el('div',c.body,'push-hist-body'));
   r.append(el('td',when(c.at)),m,el('td',c.description||'—'),el('td',String(c.recipients)),el('td',plural(c.delivered,'teléfono','teléfonos')+(c.failed?' ('+c.failed+' sin entregar)':'')),el('td',c.opens?c.opens+' ('+Math.round(c.opens/Math.max(1,c.recipients)*100)+'%)':'—'));body.append(r);}
  t.append(body);ui.history.append(t,el('p','"Abierta" cuenta a quienes la tocaron, desde la próxima versión de la app.','note'));
 }
 async function load(){
  if(!built)build();
  renderCount();loadHistory();
  try{options=(await call({action:'options'})).data;fillVersions();}catch{}
  changed(true);
 }
 return {load};
}
