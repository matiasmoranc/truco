// The «Bases» of a tournament: the administrator writes plain text with a few marks and the game draws it with
// the app's look (styles .bases in tournament-view.css). Used by the admin panel (editor and preview) and by the
// tournament screens. Marks, one per line: «# título», «## subtítulo», «- lista», «1. pasos», «> destacado»,
// «---» línea; and **negrita** anywhere. {inicio} {fin} {dia} {premio} {puntos} {seguidas} {inscripcion} {nombre} are filled
// with the tournament's own data, so the text never goes stale. Everything is drawn as text: no HTML gets in.
const ZONE='America/Montevideo';
const node=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!=null)n.textContent=text;return n;};
const hour=ms=>ms?new Date(ms).toLocaleTimeString('es-UY',{timeZone:ZONE,hour:'2-digit',minute:'2-digit',hourCycle:'h23'}):'—';
const longDay=ms=>ms?new Date(ms).toLocaleDateString('es-UY',{timeZone:ZONE,weekday:'long',day:'numeric',month:'long'}):'—';
export const BASES_DATA=[['nombre','Nombre del torneo'],['dia','Día'],['inicio','Hora de inicio'],['fin','Hora de fin'],['puntos','Puntos por partida'],['seguidas','Victorias seguidas (abierto)'],['inscripcion','Inscripción'],['premio','Premio']];
export function fillBases(text,t={}){
 const data={nombre:t.name||'Torneo',dia:longDay(t.startsAt),inicio:hour(t.startsAt),fin:hour(t.closesAt),puntos:String(t.targetPoints||'—'),seguidas:String(t.winsNeeded||4),
  inscripcion:Number(t.price)>0?'$U '+Number(t.price).toLocaleString('es-UY'):'gratis',premio:t.prize||'sin premio'};
 return String(text||'').replace(/\{(\w+)\}/g,(all,key)=>Object.hasOwn(data,key)?data[key]:all);
}
// The text as blocks: {type,text} (title, sub, note), {type:'p',lines}, {type:'ul'|'ol',items:[{text,n}]}, {type:'hr'}.
export function parseBases(text){
 const out=[];let open=null;
 for(const raw of String(text||'').replace(/\r\n?/g,'\n').split('\n')){
  const line=raw.trim();let m;
  if(!line){open=null;continue;}
  if(/^-{3,}$/.test(line)){out.push({type:'hr'});open=null;continue;}
  if(m=/^##+\s*(.+)$/.exec(line)){out.push({type:'sub',text:m[1]});open=null;continue;}
  if(m=/^#\s*(.+)$/.exec(line)){out.push({type:'title',text:m[1]});open=null;continue;}
  if(/^#+$/.test(line))continue;
  if(m=/^>\s*(.*)$/.exec(line)){if(open?.type==='note')open.lines.push(m[1]);else out.push(open={type:'note',lines:[m[1]]});continue;}
  if(m=/^[-•]\s+(.+)$/.exec(line)){if(open?.type!=='ul')out.push(open={type:'ul',items:[]});open.items.push({text:m[1]});continue;}
  if(m=/^(\d{1,3})[.)]\s+(.+)$/.exec(line)){if(open?.type!=='ol')out.push(open={type:'ol',items:[]});open.items.push({text:m[2],n:Number(m[1])});continue;}
  if(open?.type==='p')open.lines.push(line);else out.push(open={type:'p',lines:[line]});
 }
 return out;
}
function inline(parent,text){
 String(text).split(/\*\*(.+?)\*\*/g).forEach((part,i)=>{if(part)parent.append(i%2?node('b','',part):part);});
 return parent;
}
export function basesView(text,t){
 const box=node('div','bases');
 for(const b of parseBases(fillBases(text,t))){
  if(b.type==='hr')box.append(node('hr'));
  else if(b.type==='title')box.append(inline(node('h3'),b.text));
  else if(b.type==='sub')box.append(inline(node('h4'),b.text));
  else if(b.type==='ul'||b.type==='ol'){const list=node(b.type);for(const item of b.items){const li=node('li');if(item.n!=null)li.value=item.n;list.append(inline(li,item.text));}box.append(list);}
  else{const p=node('p',b.type==='note'?'bases-note':'');b.lines.forEach((line,i)=>{if(i)p.append(node('br'));inline(p,line);});box.append(p);}
 }
 return box;
}
// What a torneo relámpago shows when the administrator writes nothing (and the starting point to edit it).
export const FLASH_BASES=`## Inscripción
Es gratis. Te anotás desde esta pantalla hasta las **{inicio}** del {dia}. A esa hora se cierra la lista y no se puede anotar nadie más. Podés salirte antes de que empiece.

## Cómo se juega
Desde las **{inicio}** hasta las **{fin}** tocás **Jugar** y te toca un rival al azar entre los anotados que también están buscando partida. Podés jugar todas las partidas que quieras. Cada partida es 1 contra 1, a **{puntos} puntos**.

## Puntos
Cada partida ganada suma **2 puntos**. Si ganás 2 seguidas, desde la 3ª ganada seguida cada una suma **3 puntos**, hasta que pierdas. Las perdidas no restan.

## Sentarse a la mesa
Cuando te toca un rival, tenés 2 minutos para entrar a la mesa. Si uno de los dos no entra, gana el que entró. Abandonar una partida cuenta como perdida.

## Final
A las **{fin}** no empiezan partidas nuevas. Las que se están jugando terminan y suman a la tabla.

## Campeón
El jugador con **más puntos** cuando termina el torneo sale **campeón**. Si hay empate, gana quien tenga más partidas ganadas; si sigue el empate, quien jugó menos partidas; y si sigue, quien llegó primero a esos puntos.

## Tabla en vivo
En esta pantalla vas a ver la **tabla en vivo** en todo momento: puntos, partidas jugadas, ganadas y rachas de cada jugador.`;
export const flashBases=t=>t?.rules||FLASH_BASES+(t?.prize?'\n\n## Premio\n**{premio}** para el campeón.':'');
