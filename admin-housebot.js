// Mesas tab: how often the house bots beat people (adminConsole action 'house-bot', see
// functions/house-bot-stats.cjs). Pick the lowest level to count; see the last 7 days, the weeks
// and each change to the bots, before and after.
export function installHouseBot({root,call,columns,node,number}){
 let minLevel=1,includeQuits=false,busy=false,data=null;
 const pct=v=>v==null?'—':Math.round(v*100)+'%';
 const shortDay=day=>day.slice(8,10)+'/'+day.slice(5,7);
 async function load(){
  if(!root||busy)return;busy=true;
  if(!data)root.replaceChildren(node('p','Cargando…','note'));
  try{data=(await call({action:'house-bot',minLevel,includeQuits})).data;render();}
  catch(error){root.replaceChildren(node('p',error?.message||'No se pudo cargar.','note'));}
  finally{busy=false;}
 }
 function render(){
  const d=data;root.replaceChildren();
  const head=node('div','','panel-head');head.append(node('h2','Bot de la casa contra jugadores'));root.append(head);
  // Who counts: from which level, and whether games the person abandoned count.
  const pick=node('div','','hb-chips');
  for(const [lv,label] of [[1,'Todos'],[5,'Nivel 5+'],[10,'Nivel 10+'],[15,'Nivel 15+'],[20,'Nivel 20+']]){
   const b=node('button',label,'hb-chip'+(lv===minLevel?' on':''));b.type='button';b.onclick=()=>{minLevel=lv;load();};pick.append(b);
  }
  const quits=node('label','','hb-quits'),box=document.createElement('input');box.type='checkbox';box.checked=includeQuits;box.onchange=()=>{includeQuits=box.checked;load();};
  quits.append(box,document.createTextNode(' Contar abandonos'));pick.append(quits);root.append(pick);
  // The headline: the last 7 days against the 7 before.
  const big=node('div','','hb-big'),delta=d.last7.pct!=null&&d.prev7.pct!=null?Math.round((d.last7.pct-d.prev7.pct)*100):null;
  big.append(node('strong',pct(d.last7.pct)),node('span','gana el bot · últimos 7 días','hb-sub'),
   node('span',number(d.last7.games)+' partidas · '+number(d.last7.people)+' jugadores'+(delta!=null?' · '+(delta>0?'+':'')+delta+' puntos contra los 7 días anteriores ('+pct(d.prev7.pct)+')':''),'hb-sub'));
  root.append(big);
  // Each change to the bots: before and after.
  for(const u of d.updates){
   const row=node('div','','hb-update');
   row.append(node('b','Cambio del '+shortDay(u.day)+(u.at?' a las '+new Date(u.at).toLocaleTimeString('es-UY',{timeZone:'America/Montevideo',hour:'2-digit',minute:'2-digit'}):'')+': '+u.name),
    node('span','Antes (14 días): '+pct(u.before.pct)+' en '+number(u.before.games)+' partidas · Después: '+pct(u.after.pct)+' en '+number(u.after.games)+' partidas'+(u.after.games<30?' (todavía pocas para comparar)':''),'hb-sub'));
   root.append(row);
  }
  // Weeks: the share the bot won (the week of a change is marked).
  root.append(node('h3','Por semana','hb-title'));
  const chart=node('div','','bar-chart');root.append(chart);
  columns(chart,d.weekly.map(w=>({label:shortDay(w.from)+(w.update?' ★':''),value:w.games?Math.round(w.pct*100):0,text:w.games?pct(w.pct):'',
   tooltip:'Semana del '+shortDay(w.from)+' al '+shortDay(w.to)+'\n'+(w.games?pct(w.pct)+' ganó el bot ('+w.botWins+' de '+w.games+' partidas)':'Sin partidas')+(w.update?'\n★ '+w.update:'')})),{showValues:true});
  // By level (all levels, whatever is picked above).
  root.append(node('h3','Por nivel del jugador','hb-title'));
  const table=document.createElement('table');table.className='hb-table';
  table.innerHTML='<tr><th>Nivel</th><th>Partidas</th><th>Gana el bot</th><th>Últimos 7 días</th></tr>';
  for(const b of d.bands){const tr=document.createElement('tr');for(const v of [b.label,number(b.games),pct(b.pct),b.recent.games?pct(b.recent.pct)+' ('+b.recent.games+')':'—'])tr.append(node('td',v));table.append(tr);}
  root.append(table);
  root.append(node('p','Partidas 1 contra 1 terminadas contra bots de la casa, sin usuarios de prueba. El nivel es el que tiene hoy cada jugador.'+(includeQuits?'':' No cuentan las que el jugador perdió por irse, por tiempo o por desconectarse'+(d.quits?' ('+number(d.quits)+')':'')+'.')+(d.firstDay?' Datos desde el '+shortDay(d.firstDay)+'.':''),'note'));
 }
 return {load};
}
