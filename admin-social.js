// The Redes tab: everything that is published by itself on the social networks. First a list with all of them (whether
// each is on, when the next one goes out and how the last one went), then the panel of each one.
// To add another: a panel with {root, load(force), status(), toggle(on)} and a line in POSTS.
import {installDivisionPost} from './admin-division-post.js?v=6';
const WHERE='Historia de Instagram · @trucouruguayo.uy';
const POSTS=[
  {id:'divisions',name:'Top 10 de divisionales',where:WHERE,install:installDivisionPost},
  {id:'wins',name:'Top 10 de ayer: más partidas ganadas',where:WHERE,install:o=>installDivisionPost({...o,action:'wins-post',title:'Top 10 de ayer: más partidas ganadas',file:'mas-ganadas',about:'la imagen con las partidas ganadas el día anterior, de 0 a 24 h. Cuentan todas las partidas en línea, también contra los bots de la casa'})},
  {id:'comeback',name:'La remontada del día (video)',where:WHERE,install:o=>installDivisionPost({...o,action:'comeback-post',title:'La remontada del día (video)',file:'remontada',about:'el video de la mejor remontada del día anterior: una partida 1 contra 1 entre dos personas. Si alguien no tiene que aparecer, tocá No mostrar y se elige otra partida'})}
];
const STYLE=`
.soc-list{display:grid;gap:10px}
.soc-item{display:grid;grid-template-columns:minmax(180px,1.4fr) minmax(130px,1fr) minmax(170px,1.2fr) auto;gap:8px 18px;align-items:center;background:var(--surface-2);border:1px solid var(--line);border-radius:10px;padding:12px 14px}
.soc-item>*{min-width:0}.soc-item b{display:block}.soc-item small{display:block;color:var(--muted);font-size:12px}.soc-item .bad{color:var(--red)}
.soc-switch{display:flex;flex-direction:row;gap:8px;align-items:center;cursor:pointer;white-space:nowrap}.soc-switch input{width:18px;height:18px;min-height:0;margin:0;flex:none}
@media(max-width:900px){.soc-item{grid-template-columns:1fr 1fr}}
@media(max-width:520px){.soc-item{grid-template-columns:1fr}}
`;
export function installSocial({root,call,studio}){
  const style=document.createElement('style');style.textContent=STYLE;document.head.append(style);
  const el=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e;};
  const list=el('div','soc-list'),box=el('article','panel'),head=el('div','panel-head');
  head.append(el('h2','','Publicaciones automáticas'));box.append(head,list);
  let posts=null;// the panels draw (and call render) while they are being made
  posts=POSTS.map(p=>({...p,panel:p.install({call,studio:p.id==='comeback'?studio:null,onChange:()=>render()})}));
  function pair(label,value,bad){const d=el('div');d.append(el('small','',label),el('span',bad?'bad':'',value));return d;}
  function render(){
    if(!posts)return;
    list.replaceChildren(...posts.map(p=>{
      const s=p.panel.status(),item=el('div','soc-item'),name=el('div');name.append(el('b','',p.name),el('small','',p.where));
      if(!s){item.append(name,el('span','','Cargando…'));return item;}
      const label=el('label','soc-switch'),check=el('input');check.type='checkbox';check.checked=s.on;check.disabled=s.busy;check.onchange=()=>p.panel.toggle(check.checked);label.append(check,el('span','',s.on?'Prendida':'Apagada'));
      item.append(name,pair('Próxima',s.next),pair('Última',s.last,s.bad),label);return item;
    }));
  }
  root.replaceChildren(box,...posts.map(p=>p.panel.root));render();
  return {load:force=>{for(const p of posts)p.panel.load(force);}};
}
