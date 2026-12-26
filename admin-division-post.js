// The panel of a daily image in the Redes tab (admin-social.js: divisionales, who won the most yesterday): the hour it is
// made, who never appears in it, a JPG download, and its publication as an Instagram story (by itself or now).
const W=1080,H=1920;
let fontCss=null;
// An SVG shown as a picture cannot use the page's fonts: DM Sans goes inside it.
function font(){
  fontCss??=(async()=>{
    const css=await (await fetch('https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;700&display=swap')).text();
    const parts=await Promise.all(css.split('@font-face').slice(1).filter(b=>!/U\+0301|U\+1E00/i.test(b)||/U\+0000/.test(b)).map(async block=>{
      const url=block.match(/url\((https:[^)]+)\)/)?.[1],weight=block.match(/font-weight:\s*([^;]+);/)?.[1]||'400';if(!url)return '';
      const blob=await (await fetch(url)).blob(),data=await new Promise((ok,no)=>{const r=new FileReader();r.onload=()=>ok(r.result);r.onerror=no;r.readAsDataURL(blob);});
      return `@font-face{font-family:'DM Sans';font-weight:${weight};src:url(${data}) format('woff2')}`;
    }));
    return parts.join('');
  })().catch(error=>{console.error('[admin:division-post] font',error);fontCss=null;return '';});
  return fontCss;
}
const picture=async svg=>'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg.replace('<defs>','<defs><style>'+await font()+'</style>'));
async function toJpg(svg){
  const img=new Image();img.src=await picture(svg);await img.decode();
  const canvas=document.createElement('canvas');canvas.width=W;canvas.height=H;canvas.getContext('2d').drawImage(img,0,0,W,H);
  return new Promise((ok,no)=>canvas.toBlob(b=>b?ok(b):no(new Error('No se pudo crear el JPG.')),'image/jpeg',.93));
}
const STYLE=`
.dvp{display:grid;grid-template-columns:minmax(220px,320px) minmax(0,1fr);gap:20px;align-items:start}
.dvp>*{min-width:0}.dvp img,.dvp video{width:100%;aspect-ratio:9/16;border-radius:12px;border:1px solid var(--line);display:block;background:#0a2419}
.dvp-side{display:flex;flex-direction:column;gap:14px}.dvp-row{display:flex;flex-wrap:wrap;gap:10px;align-items:flex-end}
.dvp-side ol{margin:0;padding-left:26px;display:grid;gap:6px;max-width:420px}.dvp-side li>div{display:flex;justify-content:space-between;gap:10px;align-items:center}
.dvp-side li button,.dvp-hidden button{min-height:0;padding:3px 10px;font-size:12px}.dvp-hidden{display:flex;flex-wrap:wrap;gap:8px;align-items:center;font-size:13px}
.dvp-note{font-size:12px;color:var(--muted);margin:0}.dvp-msg{font-size:13px;color:var(--red);margin:0}
.dvp-story{display:grid;gap:10px;border:1px solid var(--line);border-radius:12px;padding:14px}.dvp-story h3{margin:0;font-size:15px}.dvp-story .dvp-row{align-items:center}
.dvp-check{display:flex;flex-direction:row;gap:10px;align-items:center;cursor:pointer}.dvp-check input{width:18px;height:18px;min-height:0;flex:none;margin:0}
@media(max-width:760px){.dvp{grid-template-columns:1fr}.dvp img,.dvp video{max-width:320px}}
`;
// When the next one goes out: today if its hour has not come yet, or tomorrow (Uruguay, UTC-3).
// Hours may be half past: 21.5 is 21:30.
export const hourText=h=>String(Math.floor(h)).padStart(2,'0')+(h%1?':30':':00');
export const nextText=(on,hour,now=Date.now())=>!on?'No sale mientras esté apagada':((now-3*3600000)%86400000<hour*3600000?'Hoy':'Mañana')+' a las '+hourText(hour);
export function installDivisionPost({call,onChange=()=>{},action='division-post',title='Top 10 de divisionales',file='divisionales',about='la imagen de ese día, con los datos de ese momento',studio=null}){
  const style=document.createElement('style');style.textContent=STYLE;document.head.append(style);
  const root=document.createElement('article');root.className='panel';
  // studio: the function that makes and publishes a video (functions/index.cjs comebackStudio); without it, it is an image.
  const videos=new Map();
  let making=false,data=null,busy=false,asking=false,shown='now',message='';
  const el=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e;};
  const button=(text,run)=>{const b=el('button','',text);b.type='button';b.disabled=busy;b.onclick=run;return b;};
  const two=hourText,dayText=day=>day.split('-').reverse().slice(0,2).join('/');
  const selected=()=>shown==='now'?data.now:data.days.find(d=>d.day===shown)||data.now;
  async function send(payload,run=call){
    if(busy)return;busy=true;asking=false;message='';render();
    try{data=(await run(payload)).data;videos.delete('now');if(shown!=='now'&&!data.days.some(d=>d.day===shown))shown='now';}
    catch(error){console.error('[admin:division-post]',error);message=error?.message||'No se pudo cargar la imagen.';}
    busy=false;render();
  }
  async function makeVideo(){
    const day=shown;making=true;message='';render();
    try{
      const {mp4}=(await studio({action:'video',...(day==='now'?{}:{day})})).data;
      videos.set(day,URL.createObjectURL(new Blob([Uint8Array.from(atob(mp4),c=>c.charCodeAt(0))],{type:'video/mp4'})));
    }catch(error){console.error('[admin:division-post]',error);message=error?.message||'No se pudo armar el video.';}
    making=false;render();
  }
  function downloadVideo(){const a=document.createElement('a');a.href=videos.get(shown);a.download=file+'-'+(shown==='now'?'ahora':shown)+'.mp4';a.click();}
  async function download(){
    try{const url=URL.createObjectURL(await toJpg(selected().svg)),a=document.createElement('a');a.href=url;a.download=file+'-'+(shown==='now'?'ahora':shown)+'.jpg';a.click();setTimeout(()=>URL.revokeObjectURL(url),10000);}
    catch(error){message=error?.message||'No se pudo crear el JPG.';render();}
  }
  // The switch, the button to publish now (asks first) and how the last one went.
  function story(){
    const box=el('div','dvp-story'),label=el('label','dvp-check'),check=el('input');check.type='checkbox';check.checked=data.publish;check.disabled=busy;check.onchange=()=>send({action:action+'-config',publish:check.checked});
    label.append(check,el('span','',`${studio?'Publicarlo solo':'Publicarla sola'} en Instagram, como historia, todos los días a las ${two(data.hour)}`));box.append(el('h3','','Instagram'),label);
    const row=el('div','dvp-row');
    if(asking)row.append(el('span','','Sale ya en @trucouruguayo.uy. ¿Publicar?'),button('Sí, publicar',()=>studio?send({action:'publish'},studio):send({action:action+'-publish'})),button('Cancelar',()=>{asking=false;render();}));
    else row.append(button(busy?(studio?'Esperá, puede tardar unos minutos…':'Esperá…'):'Publicar ahora',()=>{asking=true;render();}));
    box.append(row);
    const last=data.last;
    if(last?.state==='none')box.append(el('p','dvp-note',`${whenText(last.at)}: ese día no hubo una remontada para mostrar.`));
    else if(last){
      const when=whenText(last.at),kind=last.kind==='manual'?'a mano':'automática';
      box.append(el('p',last.state==='ok'?'dvp-note':'dvp-msg',last.state==='ok'?`Última historia: ${when} (${kind}), publicada.`:`Última historia: ${when} (${kind}), ${last.state==='unsure'?'no se sabe si salió: fijate en Instagram.':'no salió.'} ${last.error||''}`));
    }
    return box;
  }
  const whenText=at=>new Date(at).toLocaleString('es-UY',{timeZone:'America/Montevideo',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
  function render(){
    onChange();
    root.replaceChildren();
    const head=el('div','panel-head');head.append(el('h2','',title));root.append(head);
    if(!data){root.append(el('p','',busy?'Cargando…':message||'No se pudo cargar.'));if(!busy)root.append(button('Reintentar',()=>load(true)));return;}
    const box=el('div','dvp'),video=videos.get(shown),img=el(video?'video':'img'),side=el('div','dvp-side'),svg=selected().svg;
    if(video){img.src=video;img.controls=true;img.playsInline=true;}else{img.alt='Imagen: '+title;picture(svg).then(src=>{img.src=src;});}
    const row=el('div','dvp-row');
    const pick=el('label','','Ver'),s=el('select');s.append(new Option('Cómo sale ahora','now'),...data.days.map(d=>new Option('La del '+dayText(d.day),d.day)));s.value=shown;s.onchange=()=>{shown=s.value;render();};pick.append(s);
    const when=el('label','','Hora de cada día (Uruguay)'),h=el('select');h.append(...Array.from({length:48},(_,i)=>new Option(two(i/2),i/2)));h.value=data.hour;h.disabled=busy;h.onchange=()=>send({action:action+'-config',hour:Number(h.value)});when.append(h);
    row.append(pick,when,...(!studio?[button('Descargar JPG',download)]:video?[button('Descargar video',downloadVideo)]:selected().rows?.length===0?[]:[Object.assign(button(making?'Armando el video (1 a 3 minutos)…':'Ver el video',makeVideo),{disabled:busy||making})]),button(busy?'Actualizando…':'Actualizar',()=>load(true)));side.append(row);
    if(message)side.append(el('p','dvp-msg',message));
    side.append(el('p','dvp-note',`Todos los días a las ${two(data.hour)} se guarda ${studio?'solo':'sola'} ${about}. Se guardan 30 días.`),story());
    const list=el('ol');
    for(const p of data.now.rows){const li=el('li'),line=el('div');line.append(el('span','',p.name),button('No mostrar',()=>send({action:action+'-config',uid:p.uid,hide:true})));li.append(line);list.append(li);}
    side.append(list);
    if(data.hidden.length){const gone=el('div','dvp-hidden');gone.append(el('span','','No aparecen:'));for(const p of data.hidden)gone.append(button(p.name+' · volver a mostrar',()=>send({action:action+'-config',uid:p.uid,hide:false})));side.append(gone);}
    box.append(img,side);root.append(box);
  }
  function load(force=false){if(data&&!force)return;return send({action});}
  // For the list of the Redes tab.
  function status(){
    if(!data)return busy?null:{on:false,busy:true,next:'—',last:message||'No se pudo cargar',bad:true};
    const last=data.last,how={ok:'publicada',error:'no salió',unsure:'no se sabe si salió',none:'no hubo remontada'};
    return {on:data.publish,busy,next:nextText(data.publish,data.hour),last:last?whenText(last.at)+' · '+(how[last.state]||last.state):'Todavía ninguna',bad:!!last&&!['ok','none'].includes(last.state)};
  }
  const toggle=on=>send({action:action+'-config',publish:on===true});
  render();
  return {root,load,status,toggle};
}
