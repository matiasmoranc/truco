// Levels and profile pictures in the game: the level and its bar where the credits
// were, the level details with what each level unlocks, the icon or photo of every
// player with its badge on the edge, and the "you went up a level" celebration.
// Levels are written only by the table server; a player writes only its own avatar.
import {DIAMOND_LEVEL,levelFor,badgeFor,ICONS,PHOTO_LEVEL,unlocks,BADGES,houseLevel,houseIcon,pointsToReach,SOUND_MESSAGES,BACKS,backFor} from './levels.js?v=20261225-niveles';

// Profile icons and badges: pictures in assets/profile. The "gaucho" id is kept for
// players who already chose it; it now shows the coat of arms of Uruguay.
const ICON_FILE={robot:'robot',persona:'persona',mate:'mate',espada:'espada',bandera:'bandera',gaucho:'escudo',termo:'termo'};
const iconImg=id=>`<img class="avatar-icon" src="assets/profile/${ICON_FILE[id]||'persona'}.webp" alt="">`;
const badgeImg=id=>`<img src="assets/profile/insignia-${id}.webp" alt="">`;
const escapeAttr=s=>String(s).replace(/[&"<>]/g,c=>({'&':'&amp;','"':'&quot;','<':'&lt;','>':'&gt;'}[c]));

export function installProfiles({$,document,services,getState,toast,onChange=()=>{}}){
 const cache=new Map();let mine=null,ready=false,unsubscribers=[],listening=null;
 const levelOf=points=>levelFor(points||0);
 // An avatar: the chosen icon or the photo, with the badge of the level over its edge.
 const showsPhoto=p=>!!p?.photo&&p.use!=='icon';
 // The badge shown: the one the player picked if its level has it, none if hidden, else the highest.
 const shownBadge=p=>{const level=levelOf(p?.points).level;if(p?.badge==='none')return null;const picked=BADGES.find(b=>b.id===p?.badge&&level>=b.level);return picked||badgeFor(level);};
 function avatarHtml(profile={},cls='player-avatar'){
  const {icon}=profile,photo=showsPhoto(profile)?profile.photo:null,badge=shownBadge(profile);
  const inner=photo?`<img src="${escapeAttr(photo)}" alt="">`:iconImg(icon);
  return `<span class="${cls}${photo?' has-photo':' has-icon'}">${inner}${badge?`<span class="level-badge badge-${badge.id}" title="${escapeAttr(badge.name)}">${badgeImg(badge.id)}</span>`:''}</span>`;
 }
 // Other players: level and avatar read once a minute at most, then the lobby re-renders.
 function profileOf(uid,name){
  if(!uid||typeof uid!=='string')return null;
  // House players: the bots ("Bot Pepe") show no level (they all play on hard): no points, no level badge.
  // The house players with everyday names keep their fixed level, like a person.
  if(uid.startsWith('house_')){const who=name||uid.slice(6);return String(who).startsWith('Bot ')?{house:true,points:null,badge:'none',icon:houseIcon(who)}:{points:pointsToReach(houseLevel(who)),icon:houseIcon(who)};}
  if(uid===getState().uid&&mine)return mine;
  const entry=cache.get(uid);
  if(entry&&Date.now()-entry.at<60000)return entry.value;
  if(!entry?.loading){
   cache.set(uid,{...(entry||{}),loading:true,at:entry?.at||0,value:entry?.value||null});
   services().then(async fb=>{
    const [points,avatar]=await Promise.all([fb.get(fb.ref(fb.db,'levels/'+uid+'/points')),fb.get(fb.ref(fb.db,'avatars/'+uid))]);
    cache.set(uid,{at:Date.now(),value:{points:Number(points.val())||0,...(avatar.val()||{})}});onChange();
   }).catch(()=>cache.set(uid,{at:Date.now(),value:entry?.value||{points:0}}));
  }
  return entry?.value||null;
 }
 const levelNumber=uid=>{const p=profileOf(uid);return p&&p.points!=null?levelOf(p.points).level:null;};
 // Sound messages: always on once the level unlocks them, on every device.
 const soundActive=id=>{const sound=SOUND_MESSAGES.find(s=>s.id===id);return !!sound&&!!getState().uid&&levelOf(mine?.points).level>=sound.level;};
 // How to send one: a little table where a finger holds the messages button, slides to the
 // message and lets go; it plays twice and the window closes by itself.
 function showSoundHowTo(sound){
  const dialog=document.createElement('dialog');dialog.className='credit-join-dialog sound-howto-dialog';
  const items=[...SOUND_MESSAGES.filter(s=>s.id===sound.id||soundActive(s.id)).map(s=>s.text),'Buena jugada!','Jajaja','Que suerte'],target=items.indexOf(sound.text);
  const card=(file,col,cls)=>`<i class="demo-card ${cls}" style="background-image:url(assets/cards/${file}.jpg);background-position:${col/3*100}% 0"></i>`;
  dialog.innerHTML=`<div class="friends-head"><h2>${escapeAttr(sound.name)}</h2><button class="icon-button" type="button" aria-label="Cerrar">×</button></div><p class="sound-howto-label">Cómo usarlo:</p>
   <div class="sound-howto-demo" style="--item:${target}" aria-hidden="true"><div class="demo-bar"><span>Truco</span><i class="demo-chat"><svg viewBox="0 0 24 24"><path d="M4 4h16v12H9l-5 4V4Z"/><path d="M8 8h8M8 12h5"/></svg></i></div>
   <div class="demo-table"><i class="demo-card back r1"></i><i class="demo-card back r2"></i><i class="demo-card back r3"></i>${card(2,1,'muestra')}${card(1,0,'m1')}${card(7,2,'m2')}${card(10,0,'m3')}</div>
   <div class="demo-menu">${items.map((t,i)=>`<b class="${i===target?'demo-target':''}">${escapeAttr(t)}</b>`).join('')}</div>
   <div class="demo-sent">🔊 ${escapeAttr(sound.text)}</div><span class="demo-hold"></span><span class="demo-finger">👆</span></div>`;
  const close=()=>{if(dialog.open)dialog.close();};
  dialog.querySelector('.icon-button').onclick=close;dialog.onclose=()=>dialog.remove();
  dialog.onclick=event=>{if(event.target===dialog)close();};
  document.body.append(dialog);dialog.showModal();
  // The finger goes to the real spots of this demo, whatever the dialog width.
  const demo=dialog.querySelector('.sound-howto-demo'),w=demo.clientWidth;demo.style.setProperty('--chat-x',(w-12-19)+'px');demo.style.setProperty('--item-x',(w-10-95)+'px');
  dialog.querySelector('.demo-finger').addEventListener('animationend',()=>setTimeout(close,400));
 }

 // Header: the level number and its bar; the account button shows the avatar.
 function renderHeader(){
  const p=mine||{points:0},info=levelOf(p.points);
  if($('level-number'))$('level-number').textContent=String(info.level);
  if($('level-bar'))$('level-bar').style.width=Math.round(info.progress*100)+'%';
  if($('level-open'))$('level-open').setAttribute('aria-label','Nivel '+info.level+': '+fmt(info.points)+' de '+fmt(info.need)+' puntos. Ver detalles');
  const slot=$('account-avatar-slot');if(slot)slot.innerHTML=avatarHtml(p,'player-avatar header-avatar');
  const own=$('player-account-avatar');if(own)own.innerHTML=avatarHtml(p,'player-avatar account-profile-avatar');
  if($('level-dialog')?.open)renderDetails();
 }
 const fmt=tenths=>(tenths/10).toLocaleString('es-UY',{maximumFractionDigits:1});
 // Details: level, progress, how points are won and what each level unlocks (unlocked icons can be chosen).
 function renderDetails(){
  const p=mine||{points:0},info=levelOf(p.points);
  $('level-detail-avatar').innerHTML=avatarHtml(p,'player-avatar big-avatar');
  $('level-detail-number').textContent=String(info.level);
  $('level-detail-bar').style.width=Math.round(info.progress*100)+'%';
  $('level-detail-progress').textContent=fmt(info.points)+' puntos / '+fmt(info.need)+' puntos';
  $('level-detail-progress').setAttribute('aria-label',fmt(info.points)+' de '+fmt(info.need)+' puntos para el nivel '+(info.level+1));
  // Without a photo yet: when it unlocks, or a shortcut to upload it once it has.
  const hint=$('level-photo-hint');
  if(hint){hint.hidden=!!p.photo;hint.replaceChildren();
   if(!p.photo){if(info.level>=PHOTO_LEVEL){hint.append('Ya podés subir tu foto de perfil.');const b=document.createElement('button');b.type='button';b.className='unlock-photo-button';b.textContent='Subir foto';b.onclick=()=>$('avatar-photo-input').click();hint.append(b);}else hint.append('Subí tu foto de perfil a partir del nivel '+PHOTO_LEVEL+'.');}}
  const list=$('level-unlocks');list.replaceChildren();
  for(const u of unlocks()){
   const got=info.level>=u.level,li=document.createElement('li');li.className='level-unlock'+(got?' unlocked':' locked');
   if(u.kind==='sound'){
    const sound=SOUND_MESSAGES.find(s=>s.id===u.id),on=got;
    li.innerHTML=`<span class="player-avatar unlock-avatar unlock-sound"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9H4Z"/><path d="M16 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14"/></svg></span><span class="unlock-name">${escapeAttr(u.name)}</span><span class="unlock-level${on?' in-use':''}">${got?(on?'Activo':''):'Nivel '+u.level}</span>`;
    // Unlocked sounds are always on: the button only shows how to send them.
    if(got){const b=document.createElement('button');b.type='button';b.className='unlock-photo-button';b.textContent='Cómo usar';
     b.onclick=event=>{event.stopPropagation();showSoundHowTo(sound);};
     li.querySelector('.unlock-level').replaceWith(b);}
    list.append(li);continue;
   }
   // A part of the game that opens at that level (divisionales at 6).
   if(u.kind==='feature'){
    li.innerHTML=`<span class="player-avatar unlock-avatar unlock-feature"><svg viewBox="0 0 46 54" aria-hidden="true"><path d="M23 4 41 10v16c0 12-8 20-18 24C13 46 5 38 5 26V10Z" fill="#c9ccd0" stroke="#fff8" stroke-width="2"/><text x="23" y="33" text-anchor="middle" font-family="DM Sans,sans-serif" font-weight="800" font-size="17" fill="#1a2a20">10</text></svg></span><span class="unlock-name">${escapeAttr(u.name)}</span><span class="unlock-level${got?' in-use':''}">${got?'Activo':'Nivel '+u.level}</span>`;
    list.append(li);continue;
   }
   const chosen=u.kind==='back'?backFor(p.back,info.level)===u.id:u.kind==='icon'?!showsPhoto(p)&&(p.icon||'persona')===u.id:u.kind==='photo'?showsPhoto(p):shownBadge(p)?.id===u.id;
   const preview=u.kind==='back'?`<span class="unlock-back backs-${u.id}"></span>`:u.kind==='icon'?`<span class="player-avatar unlock-avatar has-icon">${iconImg(u.id)}</span>`:u.kind==='badge'?`<span class="unlock-badge level-badge badge-${u.id}">${badgeImg(u.id)}</span>`:`<span class="player-avatar unlock-avatar"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="6" width="17" height="13" rx="2.5"/><circle cx="12" cy="12.5" r="3.5"/><path d="M8.5 6l1.5-2h4l1.5 2"/></svg></span>`;
   li.innerHTML=`${preview}<span class="unlock-name">${escapeAttr(u.name)}</span><span class="unlock-level${chosen?' in-use':''}">${got?(chosen?'En uso':'Usar'):'Nivel '+u.level}</span>`;
   if(got&&u.kind==='icon'&&!chosen){li.classList.add('choosable');li.tabIndex=0;li.setAttribute('role','button');li.title='Usar este ícono';li.onclick=()=>saveAvatar({icon:u.id,use:'icon'});}
   // Badges: tap one to wear it; the one in use can be taken off.
   if(got&&u.kind==='badge'&&!chosen){li.classList.add('choosable');li.tabIndex=0;li.setAttribute('role','button');li.title='Usar esta insignia';li.onclick=()=>saveAvatar({badge:u.id});}
   if(got&&u.kind==='badge'&&chosen){const b=document.createElement('button');b.type='button';b.className='unlock-photo-button secondary';b.textContent='Sacar';b.onclick=event=>{event.stopPropagation();saveAvatar({badge:'none'});};li.querySelector('.unlock-level').after(b);}
   // Card backs: tap one to play with it; without it, the red or the blue one.
   if(got&&u.kind==='back'&&!chosen){li.classList.add('choosable');li.tabIndex=0;li.setAttribute('role','button');li.title='Usar este dorso';li.onclick=()=>saveAvatar({back:u.id});}
   if(got&&u.kind==='back'&&chosen){const b=document.createElement('button');b.type='button';b.className='unlock-photo-button secondary';b.textContent='Sacar';b.onclick=event=>{event.stopPropagation();saveAvatar({back:null});};li.querySelector('.unlock-level').after(b);}
   if(got&&u.kind==='photo'){
    // The photo stays saved while an icon is in use, so it can come back with one tap.
    const actions=document.createElement('span');actions.className='unlock-photo-actions';
    const add=(text,cls,fn)=>{const b=document.createElement('button');b.type='button';b.className='unlock-photo-button'+(cls?' '+cls:'');b.textContent=text;b.onclick=event=>{event.stopPropagation();fn();};actions.append(b);};
    if(p.photo&&!chosen)add('Usar','',()=>saveAvatar({use:'photo'}));
    add(p.photo?'Cambiar':'Elegir foto',p.photo?'secondary':'',()=>$('avatar-photo-input').click());
    if(p.photo)add('Quitar','secondary',()=>saveAvatar({photo:null,use:null}));
    const tag=li.querySelector('.unlock-level');if(chosen)tag.after(actions);else tag.replaceWith(actions);
    if(p.photo)li.querySelector('.unlock-avatar').outerHTML=avatarHtml({photo:p.photo,use:'photo',points:0,badge:'none'},'player-avatar unlock-avatar');
   }
   list.append(li);
  }
 }
 async function saveAvatar(changes){
  const uid=getState().uid;if(!uid)return;
  try{const fb=await services();await fb.update(fb.ref(fb.db,'avatars/'+uid),changes);}
  catch(error){console.error('[truco:avatar]',error);toast('No se pudo guardar. Revisá que tengas ese nivel.');}
 }
 // A photo, cut to a square and made small, so it travels with the profile.
 async function choosePhoto(file){
  if(!file)return;
  const url=URL.createObjectURL(file);
  try{
   const img=await new Promise((resolve,reject)=>{const i=new Image();i.onload=()=>resolve(i);i.onerror=reject;i.src=url;});
   const frame=await framePhoto(img);if(!frame)return;
   const canvas=document.createElement('canvas');canvas.width=canvas.height=200;
   canvas.getContext('2d').drawImage(img,frame.x,frame.y,frame.side,frame.side,0,0,200,200);
   let quality=0.85,data=canvas.toDataURL('image/jpeg',quality);while(data.length>58000&&quality>0.4){quality-=0.1;data=canvas.toDataURL('image/jpeg',quality);}
   await saveAvatar({photo:data,use:'photo'});
  }catch(error){console.error('[truco:photo]',error);toast('No se pudo usar esa foto.');}
  finally{URL.revokeObjectURL(url);}
 }
 // Framing: drag the photo and zoom it inside the circle; resolves with the square to keep.
 function framePhoto(img){
  return new Promise(resolve=>{
   const dialog=document.createElement('dialog');dialog.className='credit-join-dialog photo-frame-dialog';
   dialog.innerHTML='<h2>Acomodá tu foto</h2><p class="level-dialog-note">Arrastrá la foto para centrarla y usá el control para acercarla.</p><div class="photo-frame"><canvas width="560" height="560"></canvas></div><label class="photo-zoom">Acercar<input type="range" min="1" max="4" step="0.01" value="1"></label><div class="photo-frame-actions"><button type="button" class="button secondary" data-cancel>Cancelar</button><button type="button" class="button primary" data-ok>Usar foto</button></div>';
   document.body.append(dialog);
   const canvas=dialog.querySelector('canvas'),ctx=canvas.getContext('2d'),zoom=dialog.querySelector('input'),size=canvas.width;
   const W=img.naturalWidth,H=img.naturalHeight,min=Math.min(W,H);
   let side=min,cx=W/2,cy=H/2;
   const clamp=()=>{side=min/Number(zoom.value);cx=Math.min(W-side/2,Math.max(side/2,cx));cy=Math.min(H-side/2,Math.max(side/2,cy));};
   const draw=()=>{clamp();ctx.clearRect(0,0,size,size);ctx.drawImage(img,cx-side/2,cy-side/2,side,side,0,0,size,size);
    ctx.save();ctx.fillStyle='rgba(4,20,14,.6)';ctx.beginPath();ctx.rect(0,0,size,size);ctx.arc(size/2,size/2,size/2-4,0,Math.PI*2,true);ctx.fill();
    ctx.strokeStyle='#e8c983';ctx.lineWidth=4;ctx.beginPath();ctx.arc(size/2,size/2,size/2-4,0,Math.PI*2);ctx.stroke();ctx.restore();};
   // One finger drags, two fingers pinch to zoom.
   const points=new Map();let start=null;
   const begin=()=>{const list=[...points.values()];start={cx,cy,zoom:Number(zoom.value),x:list.reduce((a,p)=>a+p.x,0)/list.length,y:list.reduce((a,p)=>a+p.y,0)/list.length,gap:list.length>1?Math.hypot(list[0].x-list[1].x,list[0].y-list[1].y):0};};
   canvas.onpointerdown=e=>{canvas.setPointerCapture(e.pointerId);points.set(e.pointerId,{x:e.clientX,y:e.clientY});begin();};
   canvas.onpointermove=e=>{if(!points.has(e.pointerId))return;points.set(e.pointerId,{x:e.clientX,y:e.clientY});
    const list=[...points.values()],x=list.reduce((a,p)=>a+p.x,0)/list.length,y=list.reduce((a,p)=>a+p.y,0)/list.length;
    if(list.length>1&&start.gap){zoom.value=String(Math.min(4,Math.max(1,start.zoom*Math.hypot(list[0].x-list[1].x,list[0].y-list[1].y)/start.gap)));side=min/Number(zoom.value);}
    const k=side/canvas.getBoundingClientRect().width;cx=start.cx-(x-start.x)*k;cy=start.cy-(y-start.y)*k;draw();};
   canvas.onpointerup=canvas.onpointercancel=e=>{points.delete(e.pointerId);if(points.size)begin();};
   canvas.onwheel=e=>{e.preventDefault();zoom.value=String(Math.min(4,Math.max(1,Number(zoom.value)*(e.deltaY<0?1.08:1/1.08))));draw();};
   zoom.oninput=draw;
   const finish=value=>{dialog.close();dialog.remove();resolve(value);};
   dialog.querySelector('[data-cancel]').onclick=()=>finish(null);
   dialog.querySelector('[data-ok]').onclick=()=>{clamp();finish({x:cx-side/2,y:cy-side/2,side});};
   dialog.oncancel=e=>{e.preventDefault();finish(null);};
   draw();dialog.showModal();
  });
 }
 // A player's photo, big, when its avatar is tapped on a lobby table.
 function showPhoto(src,name){
  const dialog=document.createElement('dialog');dialog.className='credit-join-dialog photo-view-dialog';
  dialog.innerHTML='<img alt=""><strong></strong><button type="button" class="button secondary">Cerrar</button>';
  dialog.querySelector('img').src=src;dialog.querySelector('strong').textContent=name||'';
  dialog.querySelector('button').onclick=()=>dialog.close();dialog.onclick=e=>{if(e.target===dialog)dialog.close();};dialog.onclose=()=>dialog.remove();
  document.body.append(dialog);dialog.showModal();
 }
 document.addEventListener('click',event=>{
  const avatar=event.target.closest?.('.room-avatar.has-photo');if(!avatar)return;
  event.preventDefault();event.stopPropagation();
  showPhoto(avatar.querySelector('img').src,avatar.closest('.compact-room-owner')?.querySelector('h3')?.textContent);
 },true);
 // Own profile: the summary (name, level and picture) opens the level details.
 const openDetails=()=>{renderDetails();$('level-dialog').showModal();};
 const summary=document.querySelector('.player-account-summary');
 if(summary){summary.setAttribute('role','button');summary.tabIndex=0;summary.setAttribute('aria-label','Ver tu nivel');
  const go=()=>{summary.closest('dialog')?.close();openDetails();};
  summary.onclick=go;summary.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();go();}};}
 $('avatar-photo-input').onchange=()=>{const file=$('avatar-photo-input').files?.[0];$('avatar-photo-input').value='';void choosePhoto(file);};
 $('level-open').onclick=openDetails;
 $('level-close').onclick=()=>$('level-dialog').close();
 $('level-up-close').onclick=()=>$('level-up-dialog').close();
 $('level-up-open').onclick=()=>{$('level-up-dialog').close();openDetails();};

 // Going up a level: congratulations and a way to the level details (once per level and device).
 function celebrate(previous,level){
  $('level-up-number').textContent=String(level);
  // Waits for any other notice to close, so the congratulations are never lost.
  const show=()=>{if($('level-up-dialog').open)return;if(document.querySelector('dialog[open]')){setTimeout(show,1500);return;}$('level-up-dialog').showModal();};
  show();
 }
 function seenLevel(uid,level){
  const key='truco-level-seen-'+uid;let previous=null;
  try{previous=Number(localStorage.getItem(key))||null;localStorage.setItem(key,String(level));}catch{}
  return previous;
 }
 async function start(){
  const uid=getState().uid;if(!uid||listening===uid)return;stop();listening=uid;
  const fb=await services();if(listening!==uid)return;
  let points=0,avatar={},loaded=0;
  const update=()=>{mine={points,...avatar};ready=loaded===3;cache.set(uid,{at:Date.now(),value:mine});renderHeader();onChange();
   if(loaded!==3)return;const level=levelOf(points).level,previous=seenLevel(uid,level);// Congratulations up to level 30 (Diamante); after that the levels go up quietly.
   if(previous&&level>previous&&level<=DIAMOND_LEVEL)celebrate(previous,level);};
  unsubscribers.push(fb.onValue(fb.ref(fb.db,'levels/'+uid+'/points'),snap=>{points=Number(snap.val())||0;loaded|=1;update();},()=>{}));
  unsubscribers.push(fb.onValue(fb.ref(fb.db,'avatars/'+uid),snap=>{avatar=snap.val()||{};loaded|=2;update();},()=>{}));
 }
 function stop(){for(const off of unsubscribers)off?.();unsubscribers=[];listening=null;mine=null;ready=false;renderHeader();}
 // Card backs: the one a player uses if their level has it (null: red or blue), and the own ones.
 const backOf=p=>p?backFor(p.back,levelOf(p.points).level):null;
 const ownBacks=()=>BACKS.filter(b=>levelOf(mine?.points).level>=b.level).map(b=>b.id);
 renderHeader();
 return {backOf,ownBacks,saveBack:id=>saveAvatar({back:id}),ready:()=>ready,start,stop,avatarHtml,profileOf,levelNumber,mine:()=>mine,levelOf,soundActive};
}
export {ICONS,BADGES,PHOTO_LEVEL,SOUND_MESSAGES};
