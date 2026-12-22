// The editor of a tournament's «Bases» in the admin panel: buttons that put the marks (see bases.js), the text and
// a live preview that looks like the game. example(): the text the «Usar…» button brings; draft(): the tournament's data.
import {basesView,BASES_DATA} from './bases.js?v=1';
const el=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!=null)n.textContent=text;return n;};
export const BASES_MAX=8000;
export const SIGNUP_EXAMPLE=`# {nombre}
Se juega el **{dia}** a las **{inicio}**.

## Inscripción
- Costo: **{inscripcion}**.
- Te anotás desde el juego, hasta que se llene el cupo o empiece el torneo.

## Cómo se juega
1. Las partidas son 1 contra 1, a **{puntos} puntos**.
2. Cuando te toca jugar, entrás a tu mesa desde la pantalla del torneo.
3. Si no te sentás en **10 minutos**, perdés esa partida.

## Premio
> {premio}`;
export const OPEN_EXAMPLE=`# {nombre}
Se juega el **{dia}**, de **{inicio}** a **{fin}**.

## Cómo se juega
1. No hay que anotarse: abrís tu mesa o te sentás en una que espera.
2. Las partidas son 1 contra 1, a **{puntos} puntos**.
3. Si perdés, tu racha vuelve a 0 y podés empezar otra.

## Campeón
Sale campeón quien gana **{seguidas} partidas seguidas**. Puede haber varios campeones.

## Premio
> {premio}`;
export function basesEditor({value='',example=()=>SIGNUP_EXAMPLE,exampleLabel='Usar un ejemplo',draft=()=>({}),empty='Escribí las bases y acá las ves como en el juego.',emptyView=null}={}){
 const box=el('div','bases-editor tv-scope'),bar=el('div','bases-bar'),area=el('textarea'),view=el('div','bases-preview'),count=el('small','tv-note');
 area.maxLength=BASES_MAX;area.rows=14;area.value=value;area.name='rules';area.setAttribute('aria-label','Texto de las bases');
 // insertText keeps Ctrl+Z working; setRangeText where the browser no longer has it.
 const put=(from,to,text)=>{area.focus();area.setSelectionRange(from,to);if(!document.execCommand?.('insertText',false,text)){area.setRangeText(text,from,to,'end');area.dispatchEvent(new Event('input',{bubbles:true}));}};
 const lines=mark=>{
  const s=area.value,from=s.lastIndexOf('\n',area.selectionStart-1)+1;let to=s.indexOf('\n',Math.max(area.selectionStart,area.selectionEnd-1));if(to<0)to=s.length;
  let n=0;const clean=s.slice(from,to).split('\n').map(line=>{const body=line.replace(/^\s*(#+\s*|>\s*|[-•]\s+|\d{1,3}[.)]\s+)/,'');const same=mark!=='1. '&&line.startsWith(mark)&&line.length-body.length===mark.length;
   if(!body&&to>from&&s.slice(from,to).includes('\n'))return line;return same?body:(mark==='1. '?++n+'. ':mark)+body;}).join('\n');
  put(from,to,clean);
 };
 const button=(label,title,run,cls)=>{const b=el('button',cls,label);b.type='button';b.title=title;b.addEventListener('mousedown',e=>e.preventDefault());b.addEventListener('click',()=>run(b));bar.append(b);return b;};
 button('Título','Título grande',()=>lines('# '),'big');
 button('Subtítulo','Título de una sección',()=>lines('## '),'sub');
 button('Negrita','Resalta lo que tengas marcado',()=>{const a=area.selectionStart,z=area.selectionEnd,sel=area.value.slice(a,z);const bold=/^\*\*[\s\S]+\*\*$/.test(sel);put(a,z,bold?sel.slice(2,-2):'**'+(sel||'texto')+'**');if(!sel)area.setSelectionRange(a+2,a+7);},'bold');
 button('• Lista','Lista con puntos',()=>lines('- '));
 button('1. Pasos','Lista con números',()=>lines('1. '));
 button('Destacado','Cuadro dorado',()=>lines('> '));
 button('Línea','Línea para separar',()=>{const at=area.selectionEnd;put(at,at,(at&&area.value[at-1]!=='\n'?'\n':'')+'\n---\n');});
 const data=el('select');data.setAttribute('aria-label','Insertar un dato del torneo');data.append(new Option('Insertar dato…',''));for(const [key,label] of BASES_DATA)data.append(new Option(label,key));
 data.addEventListener('change',e=>{e.stopPropagation();if(data.value){const at=area.selectionStart;put(at,area.selectionEnd,'{'+data.value+'}');}data.value='';});bar.append(data);
 const sample=button(exampleLabel,'Trae un texto para editar',b=>{
  if(area.value.trim()&&b.dataset.confirm!=='1'){b.dataset.confirm='1';b.textContent='Tocá de nuevo: reemplaza lo escrito';setTimeout(()=>{b.dataset.confirm='';b.textContent=exampleLabel;},4000);return;}
  b.dataset.confirm='';b.textContent=exampleLabel;put(0,area.value.length,example());area.setSelectionRange(0,0);area.scrollTop=0;
 },'ghost');sample.classList.add('bases-sample');
 const paint=()=>{
  const text=area.value.trim(),shown=text||emptyView?.()||'';
  view.replaceChildren(el('small','bases-preview-label',text||!shown?'Así se ve en el juego':'Así se ven las automáticas'),shown?basesView(shown,draft()):el('p','tv-note',empty));
  count.textContent=area.value.length.toLocaleString('es-UY')+' de '+BASES_MAX.toLocaleString('es-UY')+' caracteres';
 };
 area.addEventListener('input',paint);
 const cols=el('div','bases-cols'),left=el('div');left.append(area,count);cols.append(left,view);box.append(bar,cols);paint();
 return {node:box,area,paint,get value(){return area.value;}};
}
