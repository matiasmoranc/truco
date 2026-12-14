// The editor of my doll: a strip of categories (words, no icons), the choices of each as tiles and the
// colors of what is being changed in two rows that scroll sideways. Every choice shows on the doll at once and
// tells the page where to look (onFocus: an area of the body and from which side). Undo goes back one
// change; nothing is kept until Guardar. Used by the BAR (bar3d.js) and the fitting page (probador.html).
// The choices are checked on the server (cloudflare/src/bar-core.js cleanLook).
import {SKINS,HAIRS,SHIRT_COLORS,PANTS,SHOES,BAGS,TERMOS} from './people.js?v=20261214-navidad2';

const PI=Math.PI;
// Sides the camera turns to: the thermos and the watch go on one side (LEFT on screen when facing the doll), a shoulder bag on the other, a backpack on the back.
export const LEFT=-1,RIGHT=1,BACK=PI;
export const HAIR_GROUPS=[['Cortos',[['short','Corto'],['buzz','Rapado'],['fade','Degradé'],['undercut','Undercut'],['sidepart','Raya al costado'],['quiff','Jopo'],['spiky','Paraditos'],['fringe','Flequillo'],['mohawk','Cresta'],['bald','Pelado']]],
 ['Con ondas',[['messy','Despeinado'],['shortwavy','Ondas cortas'],['curly','Rulos'],['afro','Afro'],['shaggy','Desmechado'],['wavy','Ondulado'],['longcurly','Rulos largos'],['dreads','Rastas'],['mullet','Mullet']]],
 ['Largos y recogidos',[['long','Largo'],['bangs','Con flequillo'],['halfup','Semirecogido'],['bob','Melena'],['pixie','Pixie'],['ponytail','Colita'],['pigtails','Dos colitas'],['bun','Rodete'],['lowbun','Rodete bajo'],['manbun','Rodete chico'],['braid','Trenza'],['braids','Dos trenzas']]]];
export const CHOICES={
 g:[['m','Hombre'],['f','Mujer']],
 f:[['','Sin barba'],['tres','Barba corta'],['barba','Barba'],['larga','Barba larga'],['candado','Candado'],['chivita','Chivita'],['patillas','Patillas'],['bigote','Bigote'],['manubrio','Manubrio']],
 h:HAIR_GROUPS.flatMap(([,list])=>list),
 o:[['remera','Remera'],['estampada','Estampada'],['cuellov','Cuello en V'],['mangalarga','Manga larga'],['raglan','Mangas en color'],['rayas','Rayada'],['camiseta','Camiseta'],['chomba','Chomba'],
  ['musculosa','Musculosa'],['musculosadep','Musculosa deportiva'],['camisa','Camisa'],['cuadros','Camisa a cuadros'],['polera','Polera'],['buzo','Buzo con capucha'],['buzocierre','Buzo con cierre'],['sueter','Suéter'],
  ['chaleco','Chaleco inflado'],['campera','Campera'],['camperon','Camperón'],['saco','Saco'],['vestido','Vestido'],['pollera','Pollera']],
 q:[['jean','Jean'],['roto','Jean roto'],['chino','Pantalón'],['vestir','De vestir'],['cargo','Cargo'],['jogging','Jogging'],['bermuda','Bermuda'],['short','Short']],
 y:[['champion','Championes'],['running','Deportivos'],['alta','Botitas'],['alpargata','Alpargatas'],['zapato','Zapatos'],['mocasin','Mocasines'],['botin','Botines'],['bota','Botas']],
 a:[['','Nada'],['gorra','Gorra'],['atras','Gorra al revés'],['plana','Gorra inglesa'],['gorro','Gorro de lana'],['piluso','Piluso'],['bandana','Pañuelo'],['vincha','Vincha'],['boina','Boina'],['sombrero','Sombrero'],['panama','Panamá'],['bombin','Bombín'],['gaucho','Sombrero gaucho'],['navidad','Gorro de Navidad'],['navidad-blanco','Navidad blanco'],['navidad-verde','Navidad verde']],
 e:[['','Nada'],['lentes','Lentes'],['redondos','Redondos'],['gruesos','Gruesos'],['clubmaster','Clásicos'],['gatito','Ojo de gato'],['sol','De sol'],['solredondos','De sol redondos'],['aviador','Aviador'],['deportivos','Deportivos']],
 n:[['','Nada'],['bufanda','Bufanda'],['cadena','Cadena'],['perlas','Perlas'],['medalla','Medalla']],
 m:[['','Nada'],['mate','Mate 1'],['camionero','Mate 2']],
 x:[['','Nada'],['morral','Morral'],['mochila','Mochila'],['rinonera','Riñonera']],
 j:[['','Nada'],['reloj','Reloj'],['dorado','Reloj dorado'],['smart','Reloj inteligente'],['pulsera','Pulsera']],
 u:[['','Nada'],['auriculares','En la cabeza'],['cuello','En el cuello']]};
const STEPS={k:['Más bajo','Bajo','Normal','Alto','Más alto'],w:['Muy fina','Fina','Normal','Ancha','Muy ancha']};
const HATS_WITH_COLOR=new Set(['gorra','atras','plana','gorro','piluso','bandana','vincha','boina','sombrero','panama','bombin','gaucho']);
const SHORT_HAIR=['short','bald','mohawk','buzz','fade','undercut','spiky','sidepart'];
// What the second color paints, by top and by shoes.
const DETAIL_TOP={saco:'Corbata',raglan:'Mangas',estampada:'Estampado',chomba:'Logo',chaleco:'Remera de abajo',musculosadep:'Ribete'};
const DETAIL_SHOES=new Set(['running','champion','alta']);
const at=(area,yaw=0)=>({area,yaw});
const BAG_FOCUS={mochila:at('top',BACK),morral:at('waist',RIGHT*.9),rinonera:at('top',-.35)};

// A section: a title, what it changes and how (tiles, steps, colors or a switch); `when` hides it, `focus` says where to look.
const sec=(title,key,type,list,o={})=>({title,key,type,list,...o});
export const CATEGORIES=[
 {k:'cuerpo',label:'Cuerpo',focus:at('full'),sections:[sec('Soy','g','tiles',CHOICES.g),sec('Altura','k','steps',STEPS.k),sec('Piel','s','colors',SKINS)]},
 {k:'cara',label:'Cara',focus:at('face',.35),sections:[sec('Forma','w','steps',STEPS.w),sec('Barba y bigote','f','tiles',CHOICES.f,{when:l=>l.g==='m'}),sec('Color de la barba','fc','colors',HAIRS,{when:l=>l.g==='m'&&!!l.f,def:l=>l.hc??0}),sec('Aros','r','toggle',[['Sin aros','Con aros']])]},
 {k:'pelo',label:'Pelo',focus:at('head',.6),sections:[...HAIR_GROUPS.map(([t,list])=>sec(t,'h','tiles',list)),sec('Color del pelo','hc','colors',HAIRS)]},
 {k:'arriba',label:'Arriba',focus:at('top'),sections:[sec('Prenda','o','tiles',CHOICES.o),sec('Color','t','colors',SHIRT_COLORS,{title:l=>l.o==='vestido'?'Color del vestido':l.o==='chaleco'?'Color del chaleco':'Color'}),
  sec('Detalle','d','colors',SHIRT_COLORS,{when:l=>!!DETAIL_TOP[l.o],title:l=>'Color: '+DETAIL_TOP[l.o]})]},
 {k:'abajo',label:'Abajo',focus:at('legs'),sections:[sec('Pantalón','q','tiles',CHOICES.q,{when:l=>l.o!=='vestido'&&l.o!=='pollera'}),
  sec('Color','p','colors',PANTS,{when:l=>l.o!=='vestido',title:l=>l.o==='pollera'?'Color de la pollera':'Color'}),
  {type:'note',title:'',when:l=>l.o==='vestido',text:'Con vestido no va pantalón. Cambialo en «Arriba».'}]},
 {k:'calzado',label:'Calzado',focus:at('feet',.5),sections:[sec('Calzado','y','tiles',CHOICES.y),sec('Color','z','colors',SHOES),sec('Detalles','d','colors',SHIRT_COLORS,{when:l=>DETAIL_SHOES.has(l.y),title:'Color de los detalles'})]},
 {k:'gorros',label:'Gorros',focus:at('head',.5),sections:[sec('En la cabeza','a','tiles',CHOICES.a),sec('Color','ac','colors',SHIRT_COLORS,{when:l=>HATS_WITH_COLOR.has(l.a)})]},
 {k:'lentes',label:'Lentes',focus:at('face',.45),sections:[sec('Lentes','e','tiles',CHOICES.e)]},
 {k:'mate',label:'Mate',focus:at('mate',LEFT*.7),sections:[sec('En la mano','m','tiles',CHOICES.m),sec('Color del termo','tc','colors',TERMOS,{when:l=>!!l.m})]},
 {k:'bolsos',label:'Bolsos',focus:at('top',RIGHT*.5),sections:[sec('Bolso','x','tiles',CHOICES.x,{focus:l=>BAG_FOCUS[l.x]}),sec('Color','xc','colors',BAGS,{when:l=>!!l.x,focus:l=>BAG_FOCUS[l.x]})]},
 {k:'detalles',label:'Detalles',focus:at('neck',.3),sections:[sec('En el cuello','n','tiles',CHOICES.n,{focus:()=>at('neck',.3)}),
  sec('Color de la bufanda','ac','colors',SHIRT_COLORS,{when:l=>l.n==='bufanda'&&!HATS_WITH_COLOR.has(l.a),focus:()=>at('neck',.3)}),
  sec('En la muñeca','j','tiles',CHOICES.j,{focus:()=>at('wrist',LEFT)}),sec('Color de la pulsera','ac','colors',SHIRT_COLORS,{when:l=>l.j==='pulsera'&&!HATS_WITH_COLOR.has(l.a)&&l.n!=='bufanda',focus:()=>at('wrist',LEFT)}),
  sec('Auriculares','u','tiles',CHOICES.u,{focus:l=>l.u==='cuello'||l.a?at('neck',.3):at('head',.7)})]}];

export function randomLook(look){
 const r=n=>Math.floor(Math.random()*n),one=list=>list[r(list.length)][0],maybe=(p,list)=>Math.random()<p?one(list.slice(1)):'';
 const g=one(CHOICES.g),o=one(CHOICES.o.filter(([v])=>g==='f'||(v!=='vestido'&&v!=='pollera')));
 return {...look,g,s:r(SKINS.length),h:one(g==='f'?CHOICES.h.filter(([v])=>!SHORT_HAIR.includes(v)):CHOICES.h),hc:r(HAIRS.length),t:r(SHIRT_COLORS.length),o,p:r(PANTS.length),z:r(SHOES.length),
  q:one(CHOICES.q),y:one(CHOICES.y),k:r(5),w:r(5),a:maybe(.4,CHOICES.a),e:maybe(.3,CHOICES.e),n:maybe(.3,CHOICES.n),ac:r(SHIRT_COLORS.length),d:r(SHIRT_COLORS.length),
  f:g==='m'?maybe(.5,CHOICES.f):'',r:Math.random()<(g==='f'?.6:.15),m:maybe(.35,CHOICES.m),fc:Math.random()<.3?r(HAIRS.length):undefined,tc:r(TERMOS.length),x:maybe(.35,CHOICES.x),xc:r(BAGS.length),j:maybe(.35,CHOICES.j),u:maybe(.15,CHOICES.u)};
}

// Line icons (no emoji): undo, dice, turn left and right.
const svg=d=>`<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const ICON={undo:svg('<path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>'),random:svg('<rect x="3" y="3" width="18" height="18" rx="4"/><circle cx="8.5" cy="8.5" r="1.3"/><circle cx="15.5" cy="15.5" r="1.3"/><circle cx="15.5" cy="8.5" r="1.3"/><circle cx="8.5" cy="15.5" r="1.3"/>'),
 left:svg('<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>'),right:svg('<path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/>')};
const esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'})[c]);
// el: where the editor goes (the bottom sheet). Returns {close()}.
export function mountLookEditor(el,{look:start,tab='cuerpo',onChange,onFocus,onTurn,turnHost=document.body}){
 let look={...start},cat=CATEGORIES.find(c=>c.k===tab)||CATEGORIES[0];const history=[];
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
 const steps=s=>`<div class="le-steps">${s.list.map((l,i)=>`<button type="button" data-k="${s.key}" data-n="${i}" aria-pressed="${(look[s.key]??2)===i}">${esc(l)}</button>`).join('')}</div>`;
 const colors=s=>`<div class="le-colors">${s.list.map((c,i)=>`<button type="button" class="le-sw" style="--c:${c}" data-k="${s.key}" data-n="${i}" aria-pressed="${(look[s.key]??(s.def?s.def(look):0))===i}" aria-label="Color ${i+1}"></button>`).join('')}</div>`;
 const toggle=s=>`<div class="le-steps">${s.list[0].map((l,i)=>`<button type="button" data-toggle="${s.key}" data-b="${i}" aria-pressed="${!!look[s.key]===!!i}">${esc(l)}</button>`).join('')}</div>`;
 const draw=(keepScroll=true)=>{
  const top=keepScroll?body.scrollTop:0;
  body.innerHTML=cat.sections.filter(s=>!s.when||s.when(look)).map(s=>s.type==='note'?`<p class="le-note">${esc(s.text)}</p>`
   :`<section class="le-sec"><h4>${esc(titleOf(s))}</h4>${{tiles,steps,colors,toggle}[s.type](s)}</section>`).join('');
  body.scrollTop=top;
  el.querySelectorAll('[data-cat]').forEach(b=>b.setAttribute('aria-selected',String(b.dataset.cat===cat.k)));
  undoBtn.disabled=!history.length;
 };
 const focusFor=s=>(s?.focus&&s.focus(look))||cat.focus;
 const change=(mut,s)=>{history.push({...look});if(history.length>40)history.shift();mut();
  if(look.g==='f'){look.f='';if(SHORT_HAIR.includes(look.h)&&history.at(-1).g!=='f')look.h='long';}  onChange?.({...look});onFocus?.(focusFor(s));draw();};
 const sectionOf=b=>cat.sections.find(s=>s.key===(b.dataset.k||b.dataset.toggle)&&(!s.when||s.when(look)));
 el.addEventListener('click',e=>{const b=e.target.closest('button');if(!b||!el.contains(b))return;
  if(b.dataset.cat){cat=CATEGORIES.find(c=>c.k===b.dataset.cat);draw(false);onFocus?.(cat.focus);b.scrollIntoView({block:'nearest',inline:'center',behavior:'smooth'});return;}
  if(b.dataset.k){const k=b.dataset.k,s=sectionOf(b),v=b.dataset.n!=null?Number(b.dataset.n):b.dataset.v;if(look[k]===v)return;change(()=>{look[k]=v;},s);return;}
  if(b.dataset.toggle){const k=b.dataset.toggle,v=b.dataset.b==='1';if(!!look[k]===v)return;change(()=>{look[k]=v;},sectionOf(b));return;}
  if(b.hasAttribute('data-undo')){const prev=history.pop();if(!prev)return;look=prev;onChange?.({...look});draw();return;}
  if(b.hasAttribute('data-random')){change(()=>{look=randomLook(look);});onFocus?.(at('full'));return;}
});
 turn.addEventListener('click',e=>{const b=e.target.closest('[data-turn]');if(b)onTurn?.(Number(b.dataset.turn));});
 let closed=false;
 function close(){if(closed)return;closed=true;turn.remove();el.classList.remove('le-sheet');el.innerHTML='';}
 draw(false);onChange?.({...look});onFocus?.(cat.focus);
 return {close,get look(){return {...look};},get tab(){return cat.k;}};
}
