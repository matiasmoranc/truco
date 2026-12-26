// What the people of the Lobby Virtual wear, with no 3D: from a look saved with the old choices to the new clothes and
// back. A look keeps both: `nu` {p:{slot:garment},c:{slot:'#color'}} is what the new people wear, and the old letters
// (h, o, q…) hold the nearest old choice, which is what an app not updated yet shows.
import {CATALOGO} from './munecos-catalogo.js?v=20261223-cartas';
export const sexOf=l=>l?.g==='f'?'mujer':'hombre';
export const SLOTS=['torso','piernas','vestido','abrigo','calzado','sombrero','pelo','lentes','barba','aros','cuello','muneca','mano'];
export const has=(sex,slot,item)=>!!CATALOGO[sex][slot]?.some(i=>i[0]===item);
export const ownColor=(sex,slot,item)=>CATALOGO[sex][slot]?.find(i=>i[0]===item)?.[2];
const m=(base,o={})=>({...base,...o});
// old → new
const HAIR={hombre:{short:'raya',long:'largo',ponytail:'coleta',bun:'rodete',curly:'rulos',bald:'pelado',bob:'largo',braids:'rastas',afro:'afro',mohawk:'cresta',fade:'rapado',quiff:'jopo',messy:'flequillo',fringe:'flequillo',wavy:'largo',buzz:'rapado',sidepart:'raya',spiky:'jopo',undercut:'jopo',manbun:'rodete',mullet:'largo',shortwavy:'rulos',shaggy:'flequillo',longcurly:'rulos',dreads:'rastas',pixie:'flequillo',bangs:'largo',halfup:'coleta',pigtails:'coleta',braid:'coleta',lowbun:'coleta'},
 mujer:{short:'pixie',long:'largo',ponytail:'cola',bun:'rodete',curly:'rulos',bald:'pixie',bob:'bob',braids:'trenzas',afro:'afro',mohawk:'pixie',fade:'pixie',quiff:'pixie',messy:'melena',fringe:'bob',wavy:'melena',buzz:'pixie',sidepart:'pixie',spiky:'pixie',undercut:'pixie',manbun:'rodete',mullet:'melena',shortwavy:'bob',shaggy:'melena',longcurly:'rulos',dreads:'trenzas',pixie:'pixie',bangs:'bob',halfup:'mediacola',pigtails:'chonguitos',braid:'trenza',lowbun:'rodete'}};
const TOP={hombre:{remera:'blanca',camisa:'camisa',buzo:'capucha',musculosa:'musculosa',rayas:'rayada',chomba:'polo',camiseta:'celeste',polera:'polera',estampada:'hawaiana',mangalarga:'lisalarga',raglan:'raglan',cuellov:'ribetes',sueter:'buzo',musculosadep:'basquet',cuadros:'cuadros'},
 mujer:{remera:'remera',camisa:'blusa',buzo:'canguro',musculosa:'musculosa',rayas:'rayada',chomba:'ribetes',camiseta:'futbol',polera:'polera',estampada:'volados',mangalarga:'lisalarga',raglan:'raglan',cuellov:'cruzada',sueter:'sueter',musculosadep:'basquet',cuadros:'anudada'}};
const COAT={hombre:{campera:'campera',saco:'saco',buzocierre:'canguroabierto',chaleco:'chaleco',camperon:'inflable'},mujer:{campera:'jean',saco:'blazer',buzocierre:'canguroabierto',chaleco:'inflado',camperon:'tapado'}};
const LEGS={hombre:{jean:'jeans',roto:'jeans',chino:'entallado',vestir:'oxford',cargo:'cargo',jogging:'jogging',bermuda:'bermuda',short:'shortnegro'},mujer:{jean:'jeans',roto:'jeans',chino:'entallado',vestir:'oxford',cargo:'entallado',jogging:'franja',bermuda:'basquetbol',short:'corredor'}};
const FEET={hombre:{champion:'blancos',running:'running',alta:'altas',bota:'botas',mocasin:'zapatos',zapato:'zapatos',alpargata:'alpargatas',botin:'botines'},mujer:{champion:'blancos',running:'running',alta:'basket',bota:'botas',mocasin:'merceditas',zapato:'zapatos',alpargata:'alpargatas',botin:'botines'}};
const HAT={gorra:'gorra',atras:'gorraatras',plana:'plana',gorro:'lana',piluso:'pescador',bandana:'vincha',vincha:'vincha',boina:'boina',sombrero:'panama',bombin:'bombin',panama:'panama',gaucho:'gaucho',navidad:'navidad','navidad-blanco':'navidad','navidad-verde':'navidad'};
const XMAS={'navidad-blanco':'#f6f4ef','navidad-verde':'#1d7a3c'};
const EYES={lentes:'cuadrados',redondos:'redondos',gruesos:'cuadrados',clubmaster:'cuadrados',sol:'sol',solredondos:'sol',aviador:'aviador',gatito:'redondos',deportivos:'sol'};
const FACE={barba:'barba',bigote:'bigote',candado:'candado',tres:'barba',larga:'larga',patillas:'patillas',chivita:'chiva',manubrio:'manubrio'};
const WRIST={reloj:'clasico',dorado:'reloj',smart:'munequera',pulsera:'pulsera'};
const COLORED_HATS=new Set(['gorra','atras','plana','gorro','piluso','bandana','vincha','boina','sombrero','panama','bombin','gaucho']);
// PAL: the lists of colors of people.js {HAIRS,SHIRT_COLORS,PANTS,SHOES}.
export function convert(l,PAL){
 const sex=sexOf(l),p={},c={},at=(list,i)=>list[i]||list[0],put=(slot,item,color)=>{if(has(sex,slot,item)){p[slot]=item;if(color)c[slot]=color;}};
 const shirt=at(PAL.SHIRT_COLORS,l.t),accent=at(PAL.SHIRT_COLORS,l.ac??l.t),detail=at(PAL.SHIRT_COLORS,l.d??l.ac??l.t),pants=at(PAL.PANTS,l.p),plain=sex==='mujer'?'remera':'blanca',o=l.o||'remera',coat=COAT[sex][o];
 if(sex==='mujer'&&o==='vestido')put('vestido','solero',shirt);
 else{if(coat){put('abrigo',coat,shirt);put('torso',o==='saco'?TOP[sex].camisa:plain,o==='saco'||detail===shirt?'#f4f1ea':detail);}else put('torso',TOP[sex][o]||plain,shirt);
  put('piernas',sex==='mujer'&&o==='pollera'?'evase':LEGS[sex][l.q||'jean']||'jeans',pants);}
 put('calzado',FEET[sex][l.y||'champion']||'blancos',at(PAL.SHOES,l.z||0));put('pelo',HAIR[sex][l.h||'short']||HAIR[sex].short,at(PAL.HAIRS,l.hc));
 const hat=l.a||'';put('sombrero',sex==='mujer'&&hat==='bandana'?'panoleta':HAT[hat],XMAS[hat]||(COLORED_HATS.has(hat)?accent:null));
 const e=l.e||(hat==='lentes'?'lentes':'');put('lentes',sex==='mujer'&&e==='gatito'?'gato':sex==='mujer'&&e==='solredondos'?'grandes':EYES[e]);
 const n=l.n||(hat==='bufanda'?'bufanda':'');if(n==='bufanda')put('cuello','bufanda',accent);else if(n)put('cuello',sex==='mujer'?{perlas:'perlas',medalla:'dije',cadena:'cadena'}[n]:'cadena');
 const f=l.f||(l.b?'barba':'');if(sex==='hombre')put('barba',FACE[f],at(PAL.HAIRS,l.fc??l.hc));else if(l.r)put('aros','argollas');
 put('muneca',WRIST[l.j],l.j==='pulsera'?accent:null);put('mano',l.m==='termo'?'termo':l.m?'mate':'');
 return {p,c};
}
// new → old
const back=(o,extra)=>{const r={};for(const k in o)r[o[k]]??=k;return m(r,extra);};
const OLD={hombre:{pelo:back(HAIR.hombre),torso:back(TOP.hombre,{capuchasin:'buzo',arquero:'mangalarga',gala:'camisa',candombe:'camisa'}),abrigo:back(COAT.hombre,{deportiva:'campera',rompeviento:'campera',polar:'buzocierre',universitaria:'campera',poncho:'campera',capa:'campera'}),
  piernas:back(LEGS.hombre,{corredor:'short',basquetbol:'short',dobleshort:'short',bano:'short',franja:'jogging',bombacha:'cargo',tiradores:'vestir',chiripa:'jogging'}),
  calzado:back(FEET.hombre,{panchas:'champion',futsal:'champion',chinelas:'alpargata',basket:'alta',ojotas:'alpargata',lluvia:'bota',pantuflas:'mocasin',candombe:'alpargata',zapatos:'zapato'})},
 mujer:{pelo:back(HAIR.mujer),torso:back(TOP.mujer,{capuchasin:'buzo',deportivo:'musculosadep'}),abrigo:back(COAT.mujer,{deportiva:'campera',rompeviento:'campera',polar:'buzocierre',universitaria:'campera',cardigan:'saco',ruana:'campera'}),
  piernas:back(LEGS.mujer,{dobleshort:'short',short:'short',calza:'jogging',jardinero:'jean'}),
  calzado:back(FEET.mujer,{panchas:'champion',futsal:'champion',chinelas:'alpargata',ballerinas:'mocasin',sandalias:'alpargata',botinetas:'bota',altas:'bota',borcegos:'bota',zuecos:'mocasin',cintas:'alpargata',ojotas:'alpargata',lluvia:'bota',pantuflas:'mocasin',candombe:'alpargata'})}};
const SKIRTS=new Set(['evase','plisada','larga','tubo','volados']);
const OLD_HAT={navidad:'navidad',gorraatras:'atras',visera:'gorra',beanie:'gorro',caido:'gorro',plana:'plana',boina:'boina',gaucho:'gaucho',panama:'panama',lana:'gorro',gorra:'gorra',bombin:'bombin',pescador:'piluso',galera:'bombin',murga:'bombin',orejeras:'gorro',vincha:'vincha',mono:'vincha',capelina:'panama',panoleta:'bandana'};
const OLD_EYES={redondos:'redondos',cuadrados:'lentes',sol:'sol',aviador:'aviador',corazon:'solredondos',antiparras:'deportivos',gato:'gatito',grandes:'solredondos',lectura:'lentes'};
const OLD_FACE={bigote:'bigote',barba:'barba',candado:'candado',chiva:'chivita',manubrio:'manubrio',herradura:'manubrio',larga:'larga',patillas:'patillas'};
const OLD_NECK={panuelo:'bufanda',bufanda:'bufanda',chalina:'bufanda',panuelito:'bufanda',cadena:'cadena',gargantilla:'cadena',dije:'medalla',perlas:'perlas'};
const OLD_WRIST={clasico:'reloj',relojfino:'dorado',reloj:'dorado',munequera:'smart'};
const rgb=h=>[1,3,5].map(i=>parseInt(h.slice(i,i+2),16));
export function nearest(list,hex){if(!/^#[0-9a-f]{6}$/i.test(hex||''))return 0;const a=rgb(hex);let best=0,d=Infinity;list.forEach((c,i)=>{const b=rgb(c),e=(a[0]-b[0])**2+(a[1]-b[1])**2+(a[2]-b[2])**2;if(e<d){d=e;best=i;}});return best;}
export function toOld(l,PAL){
 const sex=sexOf(l),{p,c}=l.nu,O=OLD[sex],col=slot=>c[slot]||ownColor(sex,slot,p[slot]),shirt=slot=>nearest(PAL.SHIRT_COLORS,col(slot));
 const skirt=SKIRTS.has(p.piernas),top=p.vestido?'vestido':p.abrigo?O.abrigo[p.abrigo]||'campera':skirt?'pollera':O.torso[p.torso]||'remera',main=p.vestido?'vestido':p.abrigo?'abrigo':'torso';
 const t=shirt(main),accentSlot=p.sombrero?'sombrero':p.cuello?'cuello':p.muneca?'muneca':null,hat=OLD_HAT[p.sombrero]||'';
 const christmas=hat==='navidad'&&c.sombrero?['navidad','navidad-blanco','navidad-verde'][nearest(['#c41e2a',...Object.values(XMAS)],c.sombrero)]:hat;
 return {...l,h:O.pelo[p.pelo]||(sex==='mujer'?'long':'short'),hc:nearest(PAL.HAIRS,col('pelo')),o:top,t,d:p.abrigo?shirt('torso'):t,ac:accentSlot?shirt(accentSlot):t,
  q:O.piernas[p.piernas]||'jean',p:p.piernas?nearest(PAL.PANTS,col('piernas')):0,y:O.calzado[p.calzado]||'champion',z:p.calzado?nearest(PAL.SHOES,col('calzado')):0,
  a:christmas,e:OLD_EYES[p.lentes]||'',n:OLD_NECK[p.cuello]||'',f:sex==='hombre'?OLD_FACE[p.barba]||'':'',...(p.barba?{fc:nearest(PAL.HAIRS,col('barba'))}:{fc:undefined}),
  r:sex==='mujer'?!!p.aros:!!l.r,j:p.muneca?OLD_WRIST[p.muneca]||'pulsera':'',m:p.mano==='mate'||p.mano==='mateceramica'?'mate':p.mano==='termo'?'termo':''};
}
// Only garments and colors that exist, and never without clothes. Used by the server and before drawing.
export function cleanClothes(nu,sex){
 if(!nu||typeof nu!=='object'||!nu.p||typeof nu.p!=='object')return null;
 const p={},c={};for(const slot of SLOTS)if(typeof nu.p[slot]==='string'&&has(sex,slot,nu.p[slot])){p[slot]=nu.p[slot];const k=nu.c?.[slot];if(typeof k==='string'&&/^#[0-9a-f]{6}$/i.test(k))c[slot]=k.toLowerCase();}
 if(p.vestido){delete p.torso;delete p.piernas;delete c.torso;delete c.piernas;}
 else{p.torso??=sex==='mujer'?'remera':'blanca';p.piernas??='jeans';}
 p.pelo??=sex==='mujer'?'largo':'pelado';p.calzado??='blancos';
 return {p,c};
}
export const clothesOf=(l,PAL)=>cleanClothes(l.nu,sexOf(l))||convert(l,PAL);
