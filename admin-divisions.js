// The administrator panel's Divisionales tab: how many players are in each divisional, how their seasons
// are going and how the last seasons ended, to see if the wins each divisional asks for are right.
import {DIVISIONS,SEASON_GAMES,divisionState,winsOf} from './divisions.js?v=20261218-definida';
import {shieldHtml} from './divisions-ui.js?v=20261214-copas';
import {levelFor} from './levels.js?v=20261211-niv6';

const STYLE=`
#divisions .dva-head{display:flex;flex-wrap:wrap;gap:12px;align-items:flex-end;justify-content:space-between}
#divisions .dva-kpis{display:flex;flex-wrap:wrap;gap:10px}
#divisions .dva-kpi{background:var(--surface-2);border:1px solid var(--line);border-radius:10px;padding:10px 14px;min-width:120px}
#divisions .dva-kpi b{display:block;font-size:22px;color:var(--text)}#divisions .dva-kpi small{color:var(--muted);font-size:12px}
#divisions .dva-check{display:flex;gap:8px;align-items:center;font-size:13px}#divisions .dva-check input{width:auto;min-height:0;margin:0}
#divisions .dv-shield{vertical-align:middle}
#divisions td,#divisions th{white-space:nowrap}
#divisions .dva-games{font-family:ui-monospace,monospace;letter-spacing:1px}
#divisions .dva-games .w{color:var(--green)}#divisions .dva-games .l{color:var(--red)}#divisions .dva-games .e{color:#ffffff30}
#divisions .z-d{color:var(--red)}#divisions .z-s{color:var(--gold)}#divisions .z-u{color:var(--green)}
#divisions .dva-bar{display:inline-flex;height:10px;width:120px;border-radius:5px;overflow:hidden;background:#ffffff14;vertical-align:middle;margin-right:6px}
#divisions .dva-bar i{display:block;height:100%}
#divisions .dva-filters{display:flex;flex-wrap:wrap;gap:10px;align-items:flex-end;margin-bottom:10px}
#divisions .dva-filters label{min-width:160px}
#divisions .dva-note{font-size:12px;color:var(--muted);margin:8px 0 0}
`;

export function installDivisionsTab({root,call,hideTest=()=>true}){
  let data=null,busy=false,filter='all',search='';
  const style=document.createElement('style');style.textContent=STYLE;document.head.append(style);
  const el=(tag,cls,html)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(html!=null)e.innerHTML=html;return e;};
  const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const pct=(a,b)=>b?Math.round(a*100/b)+'%':'—';
  const day=at=>at?new Date(at).toLocaleDateString('es-UY',{day:'2-digit',month:'2-digit'})+' '+new Date(at).toLocaleTimeString('es-UY',{hour:'2-digit',minute:'2-digit'}):'—';
  const eventText=e=>!e?'—':e.kind==='up'?`Subió ${e.from}→${e.to}`:e.kind==='down'?`Bajó ${e.from}→${e.to}`:e.kind==='champ'?'🏆 Campeón':`Se quedó en ${e.from}`;
  const gamesHtml=g=>'<span class="dva-games">'+[...Array(SEASON_GAMES)].map((_,i)=>g[i]==='w'?'<span class="w">✓</span>':g[i]==='l'?'<span class="l">✗</span>':'<span class="e">·</span>').join('')+'</span>';
  // Where the season is going: the zone of the wins so far and what is still missing.
  function outlook(p){
    const [stay,up]=DIVISIONS[p.div],w=winsOf(p.games),left=SEASON_GAMES-p.games.length;
    const zone=w<stay?'d':'s',needStay=Math.max(0,stay-w),needUp=up-w;
    const games=n=>n+(n===1?' partido':' partidos');
    const text=(needStay?`Le faltan ${needStay} para quedarse · `:'Ya se queda · ')+`${needUp} para ${p.div===1?'campeón':'subir'} en ${games(left)}`;
    return {zone,text};
  }
  function players(){
    return (data?.players||[]).filter(p=>!hideTest()||!p.test).map(p=>{const s=divisionState(p);return {...p,div:s.div,games:s.games,best:s.best};});
  }
  function render(){
    root.replaceChildren();
    if(!data){root.append(el('p','',busy?'Cargando…':'No se pudieron cargar las divisionales.'));return;}
    const list=players(),total=list.length,played=list.reduce((n,p)=>n+p.games.length,0),cups=list.reduce((n,p)=>n+(p.cups||0),0);
    const head=el('article','panel dva-head');
    const kpis=el('div','dva-kpis',`<div class="dva-kpi"><b>${total}</b><small>Jugadores con divisional</small></div><div class="dva-kpi"><b>${played}</b><small>Partidos en las temporadas actuales</small></div><div class="dva-kpi"><b>${cups}</b><small>Copas ganadas</small></div>`);
    const reload=el('button','','Actualizar');reload.type='button';reload.onclick=()=>load(true);
    const right=el('div','dva-kpis');right.append(reload);head.append(kpis,right);root.append(head);

    // One row per divisional: what it asks for and how its players are doing.
    const panel=el('article','panel');panel.append(el('div','panel-head','<h2>Cada divisional</h2>'));
    const wrap=el('div','table-scroll'),t=el('table','data-table');
    t.innerHTML='<tr><th>Divisional</th><th>Pide (de 10)</th><th>Jugadores</th><th>Partidos jugados</th><th>% ganados</th><th>Temporada actual</th><th>Último cierre desde acá</th></tr>';
    for(let d=10;d>=1;d--){
      const here=list.filter(p=>p.div===d),games=here.reduce((n,p)=>n+p.games.length,0),wins=here.reduce((n,p)=>n+winsOf(p.games),0);
      const zones={d:0,s:0};for(const p of here)if(p.games.length)zones[outlook(p).zone]++;
      const closed=list.filter(p=>p.event&&p.event.from===d),ups=closed.filter(p=>p.event.kind==='up'||p.event.kind==='champ').length,downs=closed.filter(p=>p.event.kind==='down').length,stays=closed.length-ups-downs;
      const bar=closed.length?`<span class="dva-bar"><i style="width:${ups*100/closed.length}%;background:var(--green)"></i><i style="width:${stays*100/closed.length}%;background:var(--gold)"></i><i style="width:${downs*100/closed.length}%;background:var(--red)"></i></span>`:'';
      const [stay,up]=DIVISIONS[d];
      const tr=el('tr');
      tr.innerHTML=`<td>${shieldHtml(d,'sm')} ${d}</td><td>${d===10?'No baja':`Quedarse ${stay}`} · ${d===1?'Copa':'Subir'} ${up}</td><td>${here.length}</td><td>${games}</td><td>${pct(wins,games)}</td>`+
        `<td>${here.some(p=>p.games.length)?(d===10?`<span class="z-s">${zones.s} todavía no suben</span>`:`<span class="z-d">${zones.d} bajarían</span> · <span class="z-s">${zones.s} se quedan</span>`):'—'}</td>`+
        `<td>${closed.length?`${bar}<span class="z-u">${ups} ${d===1?'campeón':'subieron'}</span> · <span class="z-s">${stays} se quedaron</span> · <span class="z-d">${downs} bajaron</span>`:'—'}</td>`;
      t.append(tr);
    }
    wrap.append(t);panel.append(wrap);
    panel.append(el('p','dva-note','"Temporada actual" cuenta a quienes ya jugaron algún partido esta temporada, según los ganados que llevan. "Último cierre" es cómo terminó la última temporada de cada jugador que salió de esa divisional (si subió, se quedó o bajó). Si casi todos suben, la divisional pide pocos ganados; si casi todos bajan, pide demasiados.'));
    root.append(panel);

    // The players, one by one.
    const people=el('article','panel');people.append(el('div','panel-head','<h2>Jugadores</h2>'));
    const filters=el('div','dva-filters');
    const sel=el('label','','Divisional<select></select>'),s=sel.querySelector('select');
    s.innerHTML='<option value="all">Todas</option>'+Array.from({length:10},(_,i)=>`<option value="${10-i}">Divisional ${10-i}</option>`).join('');s.value=filter;s.onchange=()=>{filter=s.value;render();};
    const find=el('label','','Buscar<input type="search" placeholder="Nombre">'),q=find.querySelector('input');q.value=search;q.oninput=()=>{search=q.value;fill();};
    filters.append(sel,find);people.append(filters);
    const pw=el('div','table-scroll'),pt=el('table','data-table');pw.append(pt);people.append(pw);root.append(people);
    function fill(){
      const needle=search.trim().toLowerCase();
      const rows=list.filter(p=>(filter==='all'||p.div===Number(filter))&&(!needle||String(p.name).toLowerCase().includes(needle)))
        .sort((a,b)=>a.div-b.div||winsOf(b.games)-winsOf(a.games)||b.updatedAt-a.updatedAt);
      pt.innerHTML='<tr><th>Jugador</th><th>Nivel</th><th>Divisional</th><th>Temporada</th><th>Ganados</th><th>Cómo viene</th><th>Mejor</th><th>Copas</th><th>Temporadas</th><th>Último cambio</th><th>Último partido</th></tr>';
      for(const p of rows){
        const o=outlook(p),w=winsOf(p.games),tr=el('tr');
        tr.innerHTML=`<td>${esc(p.name||'Sin nombre')}${p.test?' <small>(prueba)</small>':''}</td><td>${levelFor(p.points||0).level}</td><td>${shieldHtml(p.div,'sm')} ${p.div}</td><td>${gamesHtml(p.games)}</td><td>${w} de ${p.games.length}</td>`+
          `<td class="${p.games.length?'z-'+o.zone:''}">${p.games.length?o.text:'Sin partidos aún'}</td><td>${p.best||p.div}</td><td>${p.cups||0}</td><td>${(Number(p.season)||0)+1}</td><td>${eventText(p.event)}${p.event?.at?' <small>'+day(p.event.at)+'</small>':''}</td><td>${day(p.updatedAt)}</td>`;
        pt.append(tr);
      }
      if(!rows.length){const tr=el('tr');tr.innerHTML='<td colspan="11">No hay jugadores con este filtro.</td>';pt.append(tr);}
    }
    fill();
  }
  async function load(force=false){
    if(busy||(data&&!force)){render();return;}
    busy=true;render();
    try{data=(await call({action:'divisions'})).data;}catch(error){console.error('[admin:divisions]',error);data=null;}
    busy=false;render();
  }
  return {load,render};
}
