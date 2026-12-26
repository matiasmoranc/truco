// The administrator panel's Divisionales tab: how many players are in each divisional, how their seasons
// are going and how the last seasons ended, to see if the wins each divisional asks for are right.
import {cleanRules,SEASON_GAMES,divisionState,winsOf} from './divisions.js?v=20261223-necesarios';
import {shieldHtml} from './divisions-ui.js?v=20261225-niveles';
import {levelFor} from './levels.js?v=20261225-niveles';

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
#divisions .dva-fix{min-height:0;padding:4px 10px;font-size:12px}
#divisions tr.dva-edit td{white-space:normal;background:var(--surface-2)}
#divisions .dva-editor{display:flex;flex-direction:column;gap:10px;padding:6px 2px;position:sticky;left:12px;max-width:min(1040px,calc(100vw - 110px))}
#divisions .dva-chips{display:flex;flex-wrap:wrap;gap:8px}
#divisions .dva-chip{display:flex;flex-direction:column;align-items:center;gap:4px;border:1px solid var(--line);border-radius:10px;padding:6px 8px;min-width:58px}
#divisions .dva-chip b{font-size:16px}#divisions .dva-chip b.w{color:var(--green)}#divisions .dva-chip b.l{color:var(--red)}
#divisions .dva-chip small{color:var(--muted);font-size:11px}
#divisions .dva-chip div{display:flex;gap:4px}
#divisions .dva-chip button,#divisions .dva-adds button,#divisions .dva-confirm button{min-height:0;padding:3px 8px;font-size:12px}
#divisions .dva-adds,#divisions .dva-confirm{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
#divisions .dva-confirm{border:1px solid var(--gold);border-radius:10px;padding:8px 10px}
#divisions .dva-rules{border:1px solid var(--line);border-radius:12px;background:var(--surface-2);padding:14px;margin-bottom:14px;display:flex;flex-direction:column;gap:12px}
#divisions .dva-rules h3{margin:0;font-size:16px}#divisions .dva-rules p{margin:0;font-size:13px;color:var(--muted)}
#divisions .dva-rule{display:grid;grid-template-columns:48px minmax(0,150px) minmax(0,150px) minmax(0,1fr);gap:8px 14px;align-items:center;padding:6px 0;border-top:1px solid var(--line)}
#divisions .dva-rule label{font-size:12px;display:flex;flex-direction:column;gap:4px;margin:0}#divisions .dva-rule select{min-height:36px;padding:4px 8px}
#divisions .dva-rule.changed{box-shadow:inset 3px 0 0 var(--gold);padding-left:10px}
#divisions .dva-sq{display:flex;gap:3px;max-width:260px}#divisions .dva-sq i{flex:1;height:14px;border-radius:3px;background:#e0645a}#divisions .dva-sq i.s{background:#e8c341}#divisions .dva-sq i.u{background:#3ddc84}#divisions .dva-sq i.c{background:#d9a531}
#divisions .dva-rules ul{margin:0;padding-left:18px;font-size:13px}
@media(max-width:640px){#divisions .dva-rule{grid-template-columns:40px 1fr 1fr}#divisions .dva-sq{grid-column:1/-1;max-width:none}}
#divisions .dva-msg{font-size:13px}#divisions .dva-msg.bad{color:var(--red)}#divisions .dva-msg.ok{color:var(--green)}
`;

export function installDivisionsTab({root,call,hideTest=()=>true}){
  let rules=cleanRules(null),draft=null,ruleStep='edit',ruleMsg=null,ruleSaving=false;
  let data=null,busy=false,filter='all',search='',editing=null,pending=null,message=null,saving=false;
  const style=document.createElement('style');style.textContent=STYLE;document.head.append(style);
  const el=(tag,cls,html)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(html!=null)e.innerHTML=html;return e;};
  const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const pct=(a,b)=>b?Math.round(a*100/b)+'%':'—';
  const day=at=>at?new Date(at).toLocaleDateString('es-UY',{day:'2-digit',month:'2-digit'})+' '+new Date(at).toLocaleTimeString('es-UY',{hour:'2-digit',minute:'2-digit'}):'—';
  const eventText=e=>!e?'—':e.kind==='up'?`Subió ${e.from}→${e.to}`:e.kind==='down'?`Bajó ${e.from}→${e.to}`:e.kind==='champ'?'🏆 Campeón':`Se quedó en ${e.from}`;
  const gamesHtml=g=>'<span class="dva-games">'+[...Array(SEASON_GAMES)].map((_,i)=>g[i]==='w'?'<span class="w">✓</span>':g[i]==='l'?'<span class="l">✗</span>':'<span class="e">·</span>').join('')+'</span>';
  // Where the season is going: the zone of the wins so far and what is still missing.
  function outlook(p){
    const [stay,up]=p.need,w=winsOf(p.games),left=SEASON_GAMES-p.games.length;
    const zone=w<stay?'d':'s',needStay=Math.max(0,stay-w),needUp=Math.max(0,up-w);
    const games=n=>n+(n===1?' partido':' partidos');
    const text=(needStay?`Le faltan ${needStay} para quedarse · `:'Ya se queda · ')+`${needUp} para ${p.div===1?'campeón':'subir'} en ${games(left)}`;
    return {zone,text};
  }
  function players(){
    return (data?.players||[]).filter(p=>!hideTest()||!p.test).map(p=>{const s=divisionState(p,rules,p.plan);return {...p,div:s.div,games:s.games,need:s.need,full:s.full===true,best:s.best};});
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
    const panel=el('article','panel');const top=el('div','panel-head','<h2>Cada divisional</h2>'),change=el('button','',draft?'Cerrar':'Cambiar reglas');change.type='button';
    change.onclick=()=>{draft=draft?null:structuredClone(rules);ruleStep='edit';ruleMsg=null;render();};top.append(change);panel.append(top);
    if(ruleMsg&&!draft)panel.append(el('div','dva-msg '+ruleMsg.kind,esc(ruleMsg.text)));
    if(draft)panel.append(rulesEditor(list));
    const wrap=el('div','table-scroll'),t=el('table','data-table');
    t.innerHTML='<tr><th>Divisional</th><th>Pide (de 10)</th><th>Jugadores</th><th>Partidos jugados</th><th>% ganados</th><th>Temporada actual</th><th>Último cierre desde acá</th></tr>';
    for(let d=10;d>=1;d--){
      const here=list.filter(p=>p.div===d),games=here.reduce((n,p)=>n+p.games.length,0),wins=here.reduce((n,p)=>n+winsOf(p.games),0);
      const zones={d:0,s:0};for(const p of here)if(p.games.length)zones[outlook(p).zone]++;
      const closed=list.filter(p=>p.event&&p.event.from===d),ups=closed.filter(p=>p.event.kind==='up'||p.event.kind==='champ').length,downs=closed.filter(p=>p.event.kind==='down').length,stays=closed.length-ups-downs;
      const bar=closed.length?`<span class="dva-bar"><i style="width:${ups*100/closed.length}%;background:var(--green)"></i><i style="width:${stays*100/closed.length}%;background:var(--gold)"></i><i style="width:${downs*100/closed.length}%;background:var(--red)"></i></span>`:'';
      const [stay,up]=rules[d],older=here.filter(p=>p.games.length&&p.need.join()!==rules[d].join()).length;
      const tr=el('tr');
      tr.innerHTML=`<td>${shieldHtml(d,'sm')} ${d}</td><td>${d===10?'No baja':`Quedarse ${stay}`} · ${d===1?'Copa':'Subir'} ${up}${older?`<br><small>${older} ${older===1?'termina':'terminan'} con las reglas anteriores</small>`:''}</td><td>${here.length}</td><td>${games}</td><td>${pct(wins,games)}</td>`+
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
      pt.innerHTML='<tr><th>Jugador</th><th>Nivel</th><th>Divisional</th><th>Temporada</th><th>Ganados</th><th>Cómo viene</th><th>Mejor</th><th>Copas</th><th>Temporadas</th><th>Último cambio</th><th>Último partido</th><th></th></tr>';
      for(const p of rows){
        const o=outlook(p),w=winsOf(p.games),tr=el('tr');
        tr.innerHTML=`<td>${esc(p.name||'Sin nombre')}${p.test?' <small>(prueba)</small>':''}</td><td>${levelFor(p.points||0).level}</td><td>${shieldHtml(p.div,'sm')} ${p.div}</td><td>${gamesHtml(p.games)}</td><td>${w} de ${p.games.length}</td>`+
          `<td class="${p.games.length?'z-'+o.zone:''}">${p.games.length?o.text:'Sin partidos aún'}</td><td>${p.best||p.div}</td><td>${p.cups||0}</td><td>${(Number(p.season)||0)+1}</td><td>${eventText(p.event)}${p.event?.at?' <small>'+day(p.event.at)+'</small>':''}</td><td>${day(p.updatedAt)}</td>`;
        const cell=el('td'),fix=el('button','dva-fix',editing===p.uid?'Cerrar':'Arreglar');fix.type='button';fix.title='Sumar, sacar o cambiar partidos de su temporada';
        fix.onclick=()=>{editing=editing===p.uid?null:p.uid;pending=null;message=null;fill();};cell.append(fix);tr.append(cell);
        pt.append(tr);
        if(editing===p.uid){const er=el('tr','dva-edit'),td=el('td');td.colSpan=12;td.append(editor(p,fill));er.append(td);pt.append(er);}
      }
      if(!rows.length){const tr=el('tr');tr.innerHTML='<td colspan="12">No hay jugadores con este filtro.</td>';pt.append(tr);}
    }
    fill();
  }
  // The rules of each divisional: how many wins (of 10) to stay and to go up. Saved for everyone at once; a season
  // already going keeps the ones it began with.
  const changedRules=()=>Object.keys(draft).map(Number).filter(d=>draft[d].join()!==rules[d].join()).sort((a,b)=>b-a);
  const ruleText=(d,[stay,up])=>(d===10?'':'mantenerse '+stay+' · ')+(d===1?'campeón ':'ascender ')+up;
  const ruleOk=d=>draft[d][0]<draft[d][1];
  function rulesEditor(list){
    const box=el('div','dva-rules'),changes=changedRules(),bad=Object.keys(draft).map(Number).filter(d=>!ruleOk(d));
    if(ruleStep==='confirm'){
      const going=list.filter(p=>p.games.length&&changes.includes(p.div)).length;
      box.append(el('h3','','¿Aplicar estos cambios?'),el('ul','',changes.map(d=>`<li><b>Divisional ${d}</b>: ${ruleText(d,rules[d])} → <b>${ruleText(d,draft[d])}</b></li>`).join('')));
      box.append(el('p','','Vale para todos desde ahora. '+(going===1?'1 persona con la temporada empezada en esas divisionales la termina con las reglas anteriores y usa':going+' personas con la temporada empezada en esas divisionales la terminan con las reglas anteriores y usan')+' las nuevas en la próxima.'));
      box.append(el('p','','Las apps anteriores a la 1.0.24 siguen mostrando los números viejos, aunque la temporada se cuente con los nuevos.'));
      const row=el('div','dva-adds'),ok=el('button','',ruleSaving?'Guardando…':'Sí, aplicar para todos'),no=el('button','','Volver');ok.type=no.type='button';ok.disabled=no.disabled=ruleSaving;
      ok.onclick=saveRules;no.onclick=()=>{ruleStep='edit';ruleMsg=null;render();};row.append(ok,no);box.append(row);
    }else{
      box.append(el('h3','','Cuántas ganadas pide cada divisional (de 10 partidos)'),el('p','','Quien no llega a las de mantenerse, desciende. Las temporadas ya empezadas terminan con las reglas con las que empezaron.'));
      const rows=el('div');
      for(let d=10;d>=1;d--){
        const [stay,up]=draft[d],row=el('div','dva-rule'+(changes.includes(d)?' changed':'')),options=(from,to,sel)=>Array.from({length:to-from+1},(_,i)=>`<option${from+i===sel?' selected':''}>${from+i}</option>`).join('');
        row.innerHTML=`<span>${shieldHtml(d,'sm')}</span><label>Mantenerse${d===10?'<select disabled><option>No baja</option></select>':`<select data-i="0" aria-label="Mantenerse en la Divisional ${d}">${options(1,9,stay)}</select>`}</label><label>${d===1?'Campeón':'Ascender'}<select data-i="1" aria-label="${d===1?'Campeón de':'Ascender desde'} la Divisional ${d}">${options(1,10,up)}</select></label><span class="dva-sq" aria-hidden="true">${Array.from({length:SEASON_GAMES},(_,i)=>`<i class="${i+1>=up?(d===1?'c':'u'):i+1>=stay?'s':''}"></i>`).join('')}</span>`;
        row.querySelectorAll('select[data-i]').forEach(s=>s.onchange=()=>{draft[d][Number(s.dataset.i)]=Number(s.value);ruleMsg=null;render();});
        rows.append(row);
      }
      box.append(rows);
      if(bad.length)box.append(el('div','dva-msg bad',bad.map(d=>'Divisional '+d).join(', ')+': para '+(bad.length===1&&bad[0]===1?'ser campeón':'ascender')+' hay que pedir más ganadas que para mantenerse.'));
      const row=el('div','dva-adds'),go=el('button','','Revisar cambios'),no=el('button','','Cancelar');go.type=no.type='button';go.disabled=!changes.length||bad.length>0;
      go.onclick=()=>{ruleStep='confirm';render();};no.onclick=()=>{draft=null;ruleMsg=null;render();};row.append(go,no);box.append(row);
    }
    if(ruleMsg)box.append(el('div','dva-msg '+ruleMsg.kind,esc(ruleMsg.text)));
    return box;
  }
  async function saveRules(){
    if(ruleSaving||!draft)return;ruleSaving=true;ruleMsg=null;render();
    try{
      const r=(await call({action:'division-rules',rules:draft,expectedAt:Number(data.rules?.at)||0,requestId:crypto.randomUUID()})).data;
      data.rules=r.rules;rules=cleanRules(r.rules);draft=null;ruleMsg={kind:'ok',text:'Listo: las reglas nuevas ya valen para todos.'};
    }catch(error){ruleMsg={kind:'bad',text:error?.message||'No se pudieron guardar las reglas.'};}
    ruleSaving=false;ruleStep='edit';render();
  }
  // What the season would do with these games (same rules as divisions.js): stays open, or closes how.
  function preview(p,games){
    const [stay,up]=p.need,w=winsOf(games),n=games.length;
    const over=!p.full||n>=SEASON_GAMES;
    if(over&&w>=up)return p.div===1?'Con esto sale campeón (copa) y empieza otra temporada en la Divisional 1.':'Con esto sube a la Divisional '+(p.div-1)+' y empieza una temporada nueva.';
    if(over&&p.div<10&&w+(SEASON_GAMES-n)<stay)return 'Con esto baja a la Divisional '+(p.div+1)+' y empieza una temporada nueva.';
    if(n>=SEASON_GAMES||(over&&w>=stay&&w+(SEASON_GAMES-n)<up))return 'Con esto se cierra la temporada: se queda en la Divisional '+p.div+'.';
    return 'Queda con '+w+(w===1?' ganado':' ganados')+' de '+n+(n===1?' partido.':' partidos.');
  }
  function editor(p,refill){
    const box=el('div','dva-editor');
    box.append(el('div','',`<b>${esc(p.name||'Sin nombre')}</b> · Divisional ${p.div} · temporada ${(Number(p.season)||0)+1}. Los cambios valen como partidos de verdad: si deciden la temporada, sube, baja o sale campeón en ese momento. No cambia los créditos ni el historial de partidas.`));
    const chips=el('div','dva-chips');
    [...p.games].forEach((g,i)=>{
      const c=el('div','dva-chip',`<small>Partido ${i+1}</small><b class="${g}">${g==='w'?'✓ Ganado':'✗ Perdido'}</b>`),row=el('div');
      const flip=el('button','',g==='w'?'A perdido':'A ganado');flip.type='button';flip.onclick=()=>ask(p,{op:'flip',index:i,text:`Cambiar el partido ${i+1} a ${g==='w'?'perdido':'ganado'}`,games:p.games.slice(0,i)+(g==='w'?'l':'w')+p.games.slice(i+1)},refill);
      const drop=el('button','','Sacar');drop.type='button';drop.onclick=()=>ask(p,{op:'remove',index:i,text:`Sacar el partido ${i+1} (${g==='w'?'ganado':'perdido'})`,games:p.games.slice(0,i)+p.games.slice(i+1)},refill);
      row.append(flip,drop);c.append(row);chips.append(c);
    });
    if(!p.games.length)chips.append(el('span','dva-note','Todavía no tiene partidos en esta temporada.'));
    box.append(chips);
    if(p.games.length<SEASON_GAMES){
      const adds=el('div','dva-adds'),w=el('button','','+ Sumar ganado'),l=el('button','','+ Sumar perdido');w.type=l.type='button';
      w.onclick=()=>ask(p,{op:'win',text:'Sumar un partido ganado',games:p.games+'w'},refill);l.onclick=()=>ask(p,{op:'loss',text:'Sumar un partido perdido',games:p.games+'l'},refill);
      adds.append(w,l);box.append(adds);
    }
    if(pending&&pending.uid===p.uid){
      const c=el('div','dva-confirm',`<span>${esc(pending.text)}. ${esc(preview(p,pending.games))}</span>`),ok=el('button','',saving?'Guardando…':'Confirmar'),no=el('button','','Cancelar');
      ok.type=no.type='button';ok.disabled=saving;ok.onclick=()=>save(p,refill);no.onclick=()=>{pending=null;refill();};c.append(ok,no);box.append(c);
    }
    if(message)box.append(el('div','dva-msg '+message.kind,esc(message.text)));
    return box;
  }
  function ask(p,change,refill){pending={...change,uid:p.uid};message=null;refill();}
  async function save(p,refill){
    if(saving||!pending)return;saving=true;refill();
    const change=pending;
    try{
      const r=(await call({action:'division-edit',uid:p.uid,op:change.op,index:change.index,expected:p.games,requestId:crypto.randomUUID()})).data;
      const raw=data.players.find(x=>x.uid===p.uid);
      if(raw){raw.div=r.div;raw.games=r.games;raw.need=r.need;raw.season=r.season;raw.event=r.event;raw.updatedAt=Date.now();}
      pending=null;message={kind:'ok',text:'Listo: '+change.text.toLowerCase()+'.'+(r.event?.admin&&r.event.at>Date.now()-60000?' '+eventText(r.event)+'.':'')};
    }catch(error){message={kind:'bad',text:error?.message||'No se pudo guardar.'};}
    saving=false;render();
  }
  async function load(force=false){
    if(busy||(data&&!force)){render();return;}
    busy=true;render();
    try{data=(await call({action:'divisions'})).data;rules=cleanRules(data.rules);draft=null;ruleMsg=null;}catch(error){console.error('[admin:divisions]',error);data=null;}
    busy=false;render();
  }
  return {load,render};
}
