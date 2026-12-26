// The editor of my doll: a strip of categories (words, no icons), the choices of each as tiles and the
// colors of what is being changed in two rows that scroll sideways. Every choice shows on the doll at once and
// tells the page where to look (onFocus: an area of the body and from which side). Undo goes back one
// change; nothing is kept until Guardar. Used by the BAR (bar3d.js) and the fitting page (probador.html).
// The choices are checked on the server (cloudflare/src/bar-core.js cleanLook).
import {SKINS,HAIRS,SHIRT_COLORS,PANTS,SHOES,BAGS,TERMOS} from './people.js?v=20261223-cartas';
import {CATALOGO} from './munecos-catalogo.js?v=20261223-cartas';
import {clothesOf,convert,toOld,sexOf,has,ownColor} from './munecos-ropa.js?v=20261223-cartas';

const PI=Math.PI,PAL={HAIRS,SHIRT_COLORS,PANTS,SHOES};
// Sides the camera turns to: the mate and the watch go on one side, a shoulder bag on the other, a backpack on the back.
export const LEFT=1,RIGHT=-1,BACK=PI;
// The body, what is carried on it and the headphones are letters of the look; the clothes are in look.nu (munecos-ropa.js).
export const CHOICES={g:[['m','Hombre'],['f','Mujer']],x:[['','Nada'],['morral','Morral'],['mochila','Mochila'],['rinonera','Riñonera']],u:[['','Nada'],['auriculares','En la cabeza'],['cuello','En el cuello']]};
const STEPS={k:['Más bajo','Bajo','Normal','Alto','Más alto'],w:['Muy fina','Fina','Normal','Ancha','Muy ancha']};
const at=(area,yaw=0)=>({area,yaw});
const BAG_FOCUS={mochila:at('top',BACK),morral:at('waist',RIGHT*.9),rinonera:at('top',.35)};
const f=l=>l.g==='f',m=l=>!f(l),worn=(l,slot)=>l.nu?.p[slot]||'';

// A section: a title, what it changes and how (tiles, steps, colors or a switch); `when` hides it, `focus` says where to look.
const sec=(title,key,type,list,o={})=>({title,key,type,list,...o});
// Garments of a slot (none: the name of wearing nothing there) and the color of the one worn; its own color comes first.
const wear=(title,slot,none,o={})=>({title,slot,type:'wear',none,...o});
const tint=(title,slot,list,o={})=>({title,slot,type:'tint',list,when:l=>!!worn(l,slot),...o});
export const CATEGORIES=[
 {k:'cuerpo',label:'Cuerpo',focus:at('full'),sections:[sec('Soy','g','tiles',CHOICES.g),sec('Altura','k','steps',STEPS.k),sec('Piel','s','colors',SKINS)]},
 {k:'cara',label:'Cara',focus:at('face',.35),sections:[sec('Forma','w','steps',STEPS.w),wear('Barba y bigote','barba','Sin barba',{when:m}),tint('Color de la barba','barba',HAIRS),
  wear('Aros','aros','Sin aros',{when:f}),tint('Color de los aros','aros',SHIRT_COLORS),sec('Aros','r','toggle',[['Sin aros','Con aros']],{when:m})]},
 {k:'pelo',label:'Pelo',focus:at('head',.6),sections:[wear('Peinado','pelo'),tint('Color del pelo','pelo',HAIRS)]},
 {k:'arriba',label:'Arriba',focus:at('top'),sections:[wear('Prenda','torso'),tint('Color','torso',SHIRT_COLORS)]},
 {k:'vestidos',label:'Vestidos',when:f,focus:at('full'),sections:[wear('Vestido','vestido','Sin vestido'),tint('Color','vestido',SHIRT_COLORS)]},
 {k:'abrigos',label:'Abrigos',focus:at('top'),sections:[wear('Abrigo','abrigo','Sin abrigo'),tint('Color','abrigo',SHIRT_COLORS)]},
 {k:'abajo',label:'Abajo',focus:at('legs'),sections:[wear('Prenda','piernas'),tint('Color','piernas',PANTS)]},
 {k:'calzado',label:'Calzado',focus:at('feet',.5),sections:[wear('Calzado','calzado'),tint('Color','calzado',SHOES)]},
 {k:'gorros',label:'Gorros',focus:at('head',.5),sections:[wear('En la cabeza','sombrero','Nada'),tint('Color','sombrero',SHIRT_COLORS)]},
 {k:'lentes',label:'Lentes',focus:at('face',.45),sections:[wear('Lentes','lentes','Nada'),tint('Color','lentes',SHIRT_COLORS)]},
 {k:'mano',label:'En la mano',focus:at('mate',LEFT*.7),sections:[wear('En la mano','mano','Nada'),tint('Color','mano',SHIRT_COLORS),sec('Color del termo','tc','colors',TERMOS,{when:l=>/^mate/.test(worn(l,'mano'))})]},
 {k:'bolsos',label:'Bolsos',focus:at('top',RIGHT*.5),sections:[sec('Bolso','x','tiles',CHOICES.x,{focus:l=>BAG_FOCUS[l.x]}),sec('Color','xc','colors',BAGS,{when:l=>!!l.x,focus:l=>BAG_FOCUS[l.x]})]},
 {k:'detalles',label:'Detalles',focus:at('neck',.3),sections:[wear('En el cuello','cuello','Nada',{focus:()=>at('neck',.3)}),tint('Color','cuello',SHIRT_COLORS,{focus:()=>at('neck',.3)}),
  wear('En la muñeca','muneca','Nada',{focus:()=>at('wrist',LEFT)}),tint('Color','muneca',SHIRT_COLORS,{focus:()=>at('wrist',LEFT)}),
  sec('Auriculares','u','tiles',CHOICES.u,{focus:l=>l.u==='cuello'||worn(l,'sombrero')?at('neck',.3):at('head',.7)})]}];

// ---------- changes: each gives a whole new look, with the old letters up to date ----------
const settle=(l,p,c)=>toOld({...l,nu:{p,c}},PAL);
export const dress=l=>{const {p,c}=clothesOf(l,PAL);return settle(l,p,c);};
export function putOn(l,slot,item){
 const p={...l.nu.p},c={...l.nu.c},now=convert({...l,o:'remera',q:'jean'},PAL).p;
 if(item)p[slot]=item;else delete p[slot];
 // Another garment comes in its own color; hair and beard keep theirs.
 if(slot!=='pelo'&&slot!=='barba')delete c[slot];
 if(slot==='barba'&&item&&!l.nu.p.barba&&c.pelo)c.barba=c.pelo;
 // A dress goes instead of the top and the trousers; without it, or choosing one of them, both come back.
 if(slot==='vestido'&&item)for(const s of ['torso','piernas']){delete p[s];delete c[s];}
 else if(slot==='vestido'||(slot==='torso'||slot==='piernas')&&p.vestido){delete p.vestido;delete c.vestido;p.torso??=now.torso;p.piernas??=now.piernas;}
 return settle(l,p,c);
}
export function paint(l,slot,color){const c={...l.nu.c};if(color)c[slot]=color;else delete c[slot];return settle(l,l.nu.p,c);}
// The other body wears the same when it has it, and the nearest when not.
export function changeBody(l,g){
 const next={...l,g,nu:undefined},sex=sexOf(next),{p,c}=convert(next,PAL),was=l.nu.p;
 for(const slot in was)if(has(sex,slot,was[slot])&&!(slot==='torso'||slot==='piernas'?p.vestido:false)){p[slot]=was[slot];if(l.nu.c[slot])c[slot]=l.nu.c[slot];else delete c[slot];}
 return settle(next,p,c);
}
export function randomLook(look){
 const r=n=>Math.floor(Math.random()*n),one=list=>list[r(list.length)],g=one(['m','f']),C=CATALOGO[g==='f'?'mujer':'hombre'],p={},c={};
 const put=(slot,chance,colors,tinted=.5)=>{if(!C[slot]||Math.random()>=chance)return;p[slot]=one(C[slot])[0];if(colors&&Math.random()<tinted)c[slot]=one(colors);};
 if(g==='f'&&Math.random()<.2)put('vestido',1,SHIRT_COLORS);else{put('torso',1,SHIRT_COLORS);put('piernas',1,PANTS,.4);}
 put('abrigo',.3,SHIRT_COLORS);put('calzado',1,SHOES,.3);put('pelo',1,HAIRS,1);put('sombrero',.35,SHIRT_COLORS);put('lentes',.3);put('barba',.5);if(p.barba)c.barba=c.pelo;put('aros',.6);put('cuello',.3);put('muneca',.35);put('mano',.3);
 return settle({...look,g,s:r(SKINS.length),k:r(5),w:r(5),r:g==='m'&&Math.random()<.15,tc:r(TERMOS.length),x:Math.random()<.25?one(CHOICES.x.slice(1))[0]:'',xc:r(BAGS.length),u:Math.random()<.12?one(CHOICES.u.slice(1))[0]:''},p,c);
}

// Line icons (no emoji): undo, dice, turn left and right.
const svg=d=>`<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const ICON={undo:svg('<path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>'),random:svg('<rect x="3" y="3" width="18" height="18" rx="4"/><circle cx="8.5" cy="8.5" r="1.3"/><circle cx="15.5" cy="15.5" r="1.3"/><circle cx="15.5" cy="8.5" r="1.3"/><circle cx="8.5" cy="15.5" r="1.3"/>'),
 left:svg('<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>'),right:svg('<path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/>')};
const esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'})[c]);
// el: where the editor goes (the bottom sheet). Returns {close()}.
export function mountLookEditor(el,{look:start,tab='cuerpo',onChange,onFocus,onTurn,turnHost=document.body}){
 let look=dress({...start}),cat=CATEGORIES.find(c=>c.k===tab)||CATEGORIES[0];const history=[];
 el.classList.add('le-sheet');
 el.innerHTML=`<div class="le">
  <div class="le-head"><button type="button" class="le-icon" data-undo aria-label="Deshacer el último cambio" title="Deshacer" disabled>${ICON.undo}</button>
   <nav class="le-cats" role="tablist">${CATEGORIES.map(c=>`<button type="button" role="tab" data-cat="${c.k}">${c.label}</button>`).join('')}</nav>
   <button type="button" class="le-icon" data-random aria-label="Probar uno al azar" title="Al azar">${ICON.random}</button></div>
  <div class="le-body"></div></div>`;
 // Turning arrows on both sides of the doll (outside the sheet).
 const turn=document.createElement('div');turn.className='le-turn';
 turn.innerHTML=`<button type="button" data-turn="-1" aria-label="Girar a la izquierda">${ICON.left}</button><button type="button" data-turn="1" aria-label="Girar a la derecha">${ICON.right}</button>`;
 turnHost.appendChild(turn);
 const body=el.querySelector('.le-body'),undoBtn=el.querySelector('[data-undo]');
 const titleOf=s=>typeof s.title==='function'?s.title(look):s.title;
 const tiles=s=>`<div class="le-tiles">${s.list.map(([v,l])=>`<button type="button" data-k="${s.key}" data-v="${esc(v)}" aria-pressed="${(look[s.key]??'')===v}">${esc(l)}</button>`).join('')}</div>`;
 const wearing=s=>`<div class="le-tiles">${[...(s.none?[['',s.none]]:[]),...CATALOGO[sexOf(look)][s.slot]].map(([v,l])=>`<button type="button" data-wear="${s.slot}" data-v="${v}" aria-pressed="${worn(look,s.slot)===v}">${esc(l)}</button>`).join('')}</div>`;
 const tints=s=>{const own=ownColor(sexOf(look),s.slot,worn(look,s.slot)),now=look.nu.c[s.slot]||'';
  return `<div class="le-colors">${[['',own],...s.list.map(c=>[c,c])].map(([v,c],i)=>`<button type="button" class="le-sw" style="--c:${c}" data-tint="${s.slot}" data-v="${v}" aria-pressed="${now===v}" aria-label="${i?'Color '+i:'Color original'}"></button>`).join('')}</div>`;};
 const steps=s=>`<div class="le-steps">${s.list.map((l,i)=>`<button type="button" data-k="${s.key}" data-n="${i}" aria-pressed="${(look[s.key]??2)===i}">${esc(l)}</button>`).join('')}</div>`;
 const colors=s=>`<div class="le-colors">${s.list.map((c,i)=>`<button type="button" class="le-sw" style="--c:${c}" data-k="${s.key}" data-n="${i}" aria-pressed="${(look[s.key]??(s.def?s.def(look):0))===i}" aria-label="Color ${i+1}"></button>`).join('')}</div>`;
 const toggle=s=>`<div class="le-steps">${s.list[0].map((l,i)=>`<button type="button" data-toggle="${s.key}" data-b="${i}" aria-pressed="${!!look[s.key]===!!i}">${esc(l)}</button>`).join('')}</div>`;
 const draw=(keepScroll=true)=>{
  const top=keepScroll?body.scrollTop:0;
  body.innerHTML=cat.sections.filter(s=>!s.when||s.when(look)).map(s=>s.type==='note'?`<p class="le-note">${esc(s.text)}</p>`
   :`<section class="le-sec"><h4>${esc(titleOf(s))}</h4>${{tiles,steps,colors,toggle,wear:wearing,tint:tints}[s.type](s)}</section>`).join('');
  body.scrollTop=top;
  for(const c of CATEGORIES)if(c.when)el.querySelector(`[data-cat="${c.k}"]`).hidden=!c.when(look);
  el.querySelectorAll('[data-cat]').forEach(b=>b.setAttribute('aria-selected',String(b.dataset.cat===cat.k)));
  undoBtn.disabled=!history.length;
 };
 const focusFor=s=>(s?.focus&&s.focus(look))||cat.focus;
 const change=(next,s)=>{history.push(look);if(history.length>40)history.shift();look=next;onChange?.({...look});onFocus?.(focusFor(s));draw();};
 const sectionOf=b=>cat.sections.find(s=>s.key===(b.dataset.k||b.dataset.toggle)&&(!s.when||s.when(look)));
 el.addEventListener('click',e=>{const b=e.target.closest('button');if(!b||!el.contains(b))return;
  if(b.dataset.cat){cat=CATEGORIES.find(c=>c.k===b.dataset.cat);draw(false);onFocus?.(cat.focus);b.scrollIntoView({block:'nearest',inline:'center',behavior:'smooth'});return;}
  if(b.dataset.wear!=null){const slot=b.dataset.wear,v=b.dataset.v;if(worn(look,slot)!==v)change(putOn(look,slot,v),cat.sections.find(s=>s.type==='wear'&&s.slot===slot));return;}
  if(b.dataset.tint!=null){const slot=b.dataset.tint,v=b.dataset.v;if((look.nu.c[slot]||'')!==v)change(paint(look,slot,v),cat.sections.find(s=>s.type==='tint'&&s.slot===slot));return;}
  if(b.dataset.k){const k=b.dataset.k,s=sectionOf(b),v=b.dataset.n!=null?Number(b.dataset.n):b.dataset.v;if(look[k]===v)return;change(k==='g'?changeBody(look,v):{...look,[k]:v},s);return;}
  if(b.dataset.toggle){const k=b.dataset.toggle,v=b.dataset.b==='1';if(!!look[k]===v)return;change({...look,[k]:v},sectionOf(b));return;}
  if(b.hasAttribute('data-undo')){const prev=history.pop();if(!prev)return;look=prev;if(cat.when&&!cat.when(look))cat=CATEGORIES[0];onChange?.({...look});draw();return;}
  if(b.hasAttribute('data-random')){change(randomLook(look));if(cat.when&&!cat.when(look)){cat=CATEGORIES[0];draw(false);}onFocus?.(at('full'));return;}
});
 turn.addEventListener('click',e=>{const b=e.target.closest('[data-turn]');if(b)onTurn?.(Number(b.dataset.turn));});
 let closed=false;
 function close(){if(closed)return;closed=true;turn.remove();el.classList.remove('le-sheet');el.innerHTML='';}
 draw(false);onChange?.({...look});onFocus?.(cat.focus);
 return {close,get look(){return {...look};},get tab(){return cat.k;}};
}
