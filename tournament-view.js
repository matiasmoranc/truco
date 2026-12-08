// Shared drawing of a private tournament (see functions/tournament-core.cjs): used by the game's Torneo
// screen (tournament-ui.js) and by the admin panel (admin-tournaments.js), styled by tournament-view.css.
// Plain DOM, no state: every function gets the tournament t and returns elements.
// opts: {uid: the person looking (their rows and matches stand out), live: {code:{points:{uid:n},status}},
//        decide(match,winnerUid): only the admin passes it, to settle a match by hand}.
import {icon} from './game-icons.js?v=20261207-torneo12';
export {icon};
export const asList=value=>Array.isArray(value)?value:Object.keys(value||{}).sort((a,b)=>a-b).map(k=>value[k]).filter(v=>v!=null);
const nextPow2=n=>{let s=2;while(s<n)s*=2;return s;};
const winnerOf=m=>m?.winner?(m.a?.uid===m.winner?m.a:m.b?.uid===m.winner?m.b:null):null;

export function el(tag,text,cls){const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;}
// An element with one of the game's icons before its text (never the phone's emojis).
export function iel(tag,name,text,cls){const n=el(tag,null,cls);n.append(icon(name));if(text!=null&&text!=='')n.append(document.createTextNode(text));return n;}
function btn(text,handler,cls){const b=el('button',text,cls);b.type='button';b.addEventListener('click',handler);return b;}

export const FORMAT_NAMES={knockout:'Eliminación directa',groups:'Grupos + Copa'};
export function formatOf(t){return t?.format==='groups'?'groups':'knockout';}

// Name of a knockout round counting from the final.
export function roundName(r,total){
 const left=total-r;
 return left===1?'Final':left===2?'Semifinales':left===3?'Cuartos':left===4?'Octavos':left===5?'16avos':left===6?'32avos':'Ronda '+(r+1);
}

// How a tournament with n players is played: groups, cup, byes and how many matches the champion plays.
export function planFor(n,{format,groupCount,groupSize=4,qualify=2}={}){
 if(!(n>=2))return null;
 if(format==='groups'){
  const count=Math.max(1,Math.min(n,Number(groupCount)||Math.round(n/groupSize))),base=Math.floor(n/count),extra=n%count;
  const sizes=Array.from({length:count},(_,i)=>base+(i<extra?1:0));
  const qualifiers=sizes.reduce((sum,s)=>sum+Math.min(qualify,s),0),biggest=Math.max(...sizes);
  const fechas=biggest%2?biggest:biggest-1,groupMatches=sizes.reduce((sum,s)=>sum+s*(s-1)/2,0);
  if(qualifiers<2)return {format,groups:count,sizes,qualifiers,cup:0,byes:0,fechas,groupMatches,champMatches:biggest-1,
   text:'Un solo grupo de '+n+': todos contra todos y el primero es el campeón.'};
  const cup=nextPow2(qualifiers),byes=cup-qualifiers,cupRounds=Math.log2(cup);
  const groupsText=count===1?'Todos contra todos entre los '+n:(base===biggest?count+' grupos de '+base:count+' grupos de '+base+' o '+biggest);
  const cupText=qualifiers===2?(count===1?'los 2 primeros juegan la final':'los primeros juegan la final'):(count===1?'pasan los '+qualify+' primeros':'pasan '+qualify+' por grupo')+' → eliminación de '+qualifiers+(byes?' ('+byes+' pasan directo a '+roundName(1,cupRounds)+')':'');
  return {format,groups:count,sizes,qualifiers,cup,byes,fechas,groupMatches,cupRounds,champMatches:biggest-1+cupRounds,
   text:groupsText+' · '+cupText};
 }
 const size=nextPow2(n),rounds=Math.log2(size),byes=size-n;
 return {format:'knockout',size,rounds,byes,champMatches:rounds,
  text:'Cuadro de '+size+(byes?': '+byes+' pasan directo a '+roundName(1,rounds):'')+' · '+rounds+(rounds===1?' ronda':' rondas')};
}
export function formatBlurb(t){
 if(formatOf(t)==='groups'){
  const q=Number(t.qualify)||2;
  return 'Primero jugás todos contra todos en tu grupo. '+(q===1?'El primero':'Los '+q+' primeros')+' de cada grupo pasan a la copa: ahí el que pierde queda afuera.';
 }
 return 'Cada partida es a eliminación: el que gana pasa a la siguiente ronda, el que pierde queda afuera.';
}

// Initials in a colored circle: every player keeps their color everywhere.
const HUES=[12,38,95,150,190,215,265,320];
export function avatar(name,uid){
 // A seat nobody has yet: «Lugar libre», or a place in the knockout («1° Grupo A») until the groups end.
 if(uid==null&&name){const n=/^(\d)°/.exec(name);const f=el('span',n?n[1]+'°':'?','tv-av free');f.title=name;return f;}
 if(String(name||'').startsWith('Bot ')||String(uid||'').startsWith('house_')){const b=el('span',null,'tv-av bot');b.append(icon('bot'));b.title='Bot';return b;}
 const a=el('span',String(name||'?').trim().split(/\s+/).map(w=>w[0]).join('').slice(0,2).toUpperCase()||'?','tv-av');
 let h=0;for(const c of String(uid||name||''))h=(h*31+c.charCodeAt(0))>>>0;
 a.style.setProperty('--h',HUES[h%HUES.length]);return a;
}

const REASON={bye:'Pasa directo',walkover:'No se presentó el rival',none:'Nadie se presentó',admin:'Organizador'};
// Tantos of each side: final ones when done, live ones while the table plays.
function sidePoints(m,side,live){
 if(!side)return null;
 if(m.status==='done'){if(m.points&&side.uid in m.points)return m.points[side.uid];return null;}
 const l=m.code&&live?.[m.code];return l&&l.status!=='waiting'&&l.points?l.points[side.uid]??null:null;
}
// The time left for the players of a match to sit down: "quedan 4:12" (or "por cerrar").
export function leftText(until,now=Date.now()){const ms=until-now;if(!(ms>0))return 'por cerrar';const s=Math.ceil(ms/1000);return 'quedan '+Math.floor(s/60)+':'+String(s%60).padStart(2,'0');}
function isLive(m,live){const l=m.code&&live?.[m.code];return m.status==='ready'&&l?.status==='started';}

// A match as a small card: two rows (avatar, name, tantos) and a foot with its state.
export function matchCard(m,opts={},{placeholder=['A definir','A definir']}={}){
 const me=opts.uid&&(m.a?.uid===opts.uid||m.b?.uid===opts.uid),live=isLive(m,opts.live);
 const card=el('div','','tv-match '+(m.status||'')+(me?' me':'')+(live?' live':''));
 [m.a,m.b].forEach((side,i)=>{
  const row=el('div','','tv-row'+(m.winner&&side?.uid===m.winner?' win':'')+(m.status==='done'&&side&&m.winner!==side.uid?' lose':'')+(side&&side.uid===opts.uid?' you':''));
  if(side)row.append(avatar(side.name,side.uid));else row.append(el('span','?','tv-av empty'));
  const name=el('span',side?side.name:placeholder[i],'tv-name'+(side?'':' tbd'));
  if(side?.from)name.append(el('small',side.from));
  row.append(name);
  const pts=sidePoints(m,side,opts.live);if(pts!=null)row.append(el('b',String(pts),'tv-pts'));
  else if(m.status==='done'&&side&&m.winner===side.uid)row.append(iel('b','check','','tv-pts'));
  card.append(row);
 });
 const foot=el('div','','tv-foot');
 if(live)foot.append(el('span','En vivo','tv-tag live'));
 else if(m.status==='ready'||m.status==='pending-table'){foot.append(iel('span','hourglass','Por empezar','tv-tag wait'));
  if(m.status==='ready'&&Number(m.deadline)>0){const left=el('span',leftText(Number(m.deadline)),'tv-tag tv-left');left.dataset.until=String(m.deadline);foot.append(left);}}
 else if(m.status==='done'&&m.reason&&m.reason!=='played')foot.append(el('span',REASON[m.reason]||'','tv-tag'));
 if(opts.admin&&m.code&&m.status!=='done')foot.append(el('span','Mesa '+m.code,'tv-tag code'));
 if(foot.children.length)card.append(foot);
 if(opts.decide&&m.status!=='done'&&m.a&&m.b){
  const pick=el('div','','tv-decide');
  for(const side of [m.a,m.b])pick.append(btn('Gana '+side.name,()=>opts.decide(m,side.uid)));
  card.append(pick);
 }
 return card;
}

// A group: its table (the ones going to the cup marked) and its fixture by fecha.
export function groupBox(t,group,opts={}){
 const qualify=Number(t.qualify)||1,players=asList(group.players),matches=asList(group.matches);
 const table=asList(group.table),done=matches.filter(m=>m.status==='done').length;
 const box=el('section','','tv-group'+(players.some(p=>p.uid===opts.uid)?' mine':''));
 const head=el('header');head.append(el('h3','Grupo '+group.name),el('small',done+'/'+matches.length));box.append(head);
 const grid=el('div','','tv-table');
 const cols=['','Jugador','PJ','G','P','Dif'];
 const hr=el('div','','tv-tr th');for(const c of cols)hr.append(el('span',c));grid.append(hr);
 const single=asList(t.groups).length===1&&qualify===1;
 for(const row of table){
  const tr=el('div','','tv-tr'+(row.pos<=qualify?' q':'')+(row.uid===opts.uid?' you':''));
  const pos=el('span',String(row.pos),'tv-pos');
  const who=el('span','','tv-who');who.append(avatar(row.name,row.uid),el('span',row.name,'tv-name'));
  const dif=row.tf-row.tc;
  tr.append(pos,who,el('span',String(row.pj)),el('span',String(row.pg),'tv-strong'),el('span',String(row.pp)),el('span',(dif>0?'+':'')+dif));
  grid.append(tr);
 }
 box.append(grid);
 box.append(single?iel('p','trophy','El 1° es campeón','tv-legend'):el('p','● Pasan a la fase eliminatoria','tv-legend'));
 const fechas=[...new Set(matches.map(m=>m.fecha))].sort((a,b)=>a-b);
 const fixture=el('div','','tv-fixture');
 for(const f of fechas){
  const day=el('div','','tv-fecha');day.append(el('h4','Fecha '+(f+1)));
  const list=el('div','','tv-cards');
  for(const m of matches.filter(x=>x.fecha===f))list.append(matchCard(m,opts));
  day.append(list);fixture.append(day);
 }
 box.append(fixture);
 return box;
}

// The round the tournament is at: the first with a match not over (or the final).
export function currentRound(t){const rounds=asList(t.rounds).map(asList);const i=rounds.findIndex(r=>r.some(m=>m.status!=='done'));return i<0?rounds.length-1:i;}

// One knockout round: its matches (yours first), with the byes summed up in one line.
export function roundBox(t,r,opts={}){
 const rounds=asList(t.rounds).map(asList),round=rounds[r]||[];
 const box=el('div','','tv-round');
 const byes=round.filter(m=>m.status==='done'&&m.reason==='bye'),rest=round.filter(m=>!byes.includes(m));
 rest.sort((x,y)=>(opts.uid&&[x.a?.uid,x.b?.uid].includes(opts.uid)?-1:0)-(opts.uid&&[y.a?.uid,y.b?.uid].includes(opts.uid)?-1:0));
 const list=el('div','','tv-cards wide');
 for(const m of rest){
  const i=round.indexOf(m),prev=rounds[r-1];
  const feeder=k=>{const f=prev?.[2*i+k];if(!f)return 'A definir';if(f.reason==='bye')return (f.a||f.b)?.name||'A definir';const names=[f.a,f.b].filter(x=>x&&!x.free).map(x=>x.name);if(names.length===1&&(f.a?.free||f.b?.free))names.push('lugar libre');return names.length===2?'Gana '+names[0]+' / '+names[1]:'A definir';};
  list.append(matchCard(m,opts,{placeholder:r>0?[feeder(0),feeder(1)]:['—','—']}));
 }
 box.append(list);
 if(byes.length){
  const line=el('p','','tv-byes');
  line.append(iel('b','skip',byes.length===1?'Pasa directo: ':'Pasan directo: '),document.createTextNode(byes.map(m=>(m.a||m.b)?.name).filter(Boolean).join(', ')));
  box.append(line);
 }
 return box;
}

// ---- The knockout after the groups, before it is known: «1° Grupo A» against «2° Grupo B» ----
// Same seeding as the server (best places first; two of the same group are not paired in the first round).
function seedOrderOf(size){let order=[1];while(order.length<size){const n=order.length*2;order=order.flatMap(s=>[s,n+1-s]);}return order;}
function bracketOf(entrants){
 let size=2;while(size<entrants.length)size*=2;
 const slots=seedOrderOf(size).map(s=>entrants[s-1]||null),pairs=[];
 for(let i=0;i<size;i+=2)pairs.push([slots[i],slots[i+1]]);
 const clash=([a,b])=>!!(a?.group&&b?.group&&a.group===b.group);
 for(let i=0;i<pairs.length;i++){
  if(!clash(pairs[i]))continue;
  for(let j=0;j<pairs.length;j++){if(j===i||!pairs[j][1])continue;const x=[pairs[i][0],pairs[j][1]],y=[pairs[j][0],pairs[i][1]];if(!clash(x)&&!clash(y)){pairs[i]=x;pairs[j]=y;break;}}
 }
 const spot=p=>p?{uid:p.uid??null,name:p.name}:null;
 const rounds=[pairs.map(([a,b],i)=>{const m={key:'r0m'+i,a:spot(a),b:spot(b),status:'waiting'};if(!!m.a!==!!m.b)Object.assign(m,{status:'done',reason:'bye'});return m;})];
 for(let len=size/4;len>=1;len/=2){const r=rounds.length;rounds.push(Array.from({length:len},(_,i)=>({key:'r'+r+'m'+i,a:null,b:null,status:'waiting'})));}
 return rounds;
}
// The tournament with its knockout still to fill (null when the group winner is the champion).
export function cupPreview(t){
 const groups=asList(t.groups),q=Math.max(1,Number(t.qualify)||1),entrants=[];
 // A group already over puts its real names in its places.
 const over=g=>t.status==='playing'&&asList(g.matches).length>0&&asList(g.matches).every(m=>m.status==='done');
 for(let pos=0;pos<q;pos++)for(const g of groups){const row=over(g)?asList(g.table)[pos]:null;entrants.push(row?{uid:row.uid,name:row.name,group:g.name}:{name:(pos+1)+'° '+(groups.length>1?'Grupo '+g.name:'del grupo'),group:g.name});}
 if(entrants.length<2)return null;
 return {...t,phase:'cup',rounds:bracketOf(entrants)};
}
// «Pasan los 2 primeros de cada grupo a Semifinales».
export function qualifyLine(t){
 const groups=asList(t.groups).length||1,q=Math.max(1,Number(t.qualify)||1),cup=cupPreview(t);
 if(!cup)return 'Todos contra todos: el 1° es el campeón.';
 const who=q===1?'Pasa el 1°':'Pasan los '+q+' primeros';
 return who+(groups>1?' de cada grupo':'')+' a '+roundName(0,cup.rounds.length).toLowerCase()+' ('+(q*groups)+' jugadores).';
}

// Steps of the tournament for the top strip: done, now, next.
export function phaseSteps(t){
 const groups=formatOf(t)==='groups',steps=[['open','Inscripción']];
 if(groups)steps.push(['groups','Grupos']);
 if(!groups||Number(t.qualify)!==1||asList(t.groups).length!==1)steps.push(['cup',groups?'Copa':'Eliminatorias']);
 steps.push(['done','Campeón']);
 const at=t.status==='open'||t.status==='canceled'?'open':t.status==='done'?'done':groups&&t.phase!=='cup'?'groups':'cup';
 const index=steps.findIndex(s=>s[0]===at);
 return steps.map(([id,label],i)=>({id,label,state:i<index?'done':i===index?'now':'next'}));
}
export function stepper(t){
 const bar=el('ol','','tv-steps');
 for(const s of phaseSteps(t)){const li=el('li','','tv-step '+s.state);li.append(el('i'),el('span',s.label));bar.append(li);}
 return bar;
}

// Where the person stands right now, for the big card on top.
// kind: play | opening | wait | between | out | watch | champion | done
export function standing(t,uid){
 const groups=asList(t.groups),rounds=asList(t.rounds).map(asList);
 const involves=m=>m&&(m.a?.uid===uid||m.b?.uid===uid);
 if(t.status==='done')return {kind:t.champion?.uid===uid?'champion':'done'};
 // The person's next match: groups first (lowest fecha), then the cup.
 let next=null,group=null,where='',at=null;
 for(const g of groups){for(const m of asList(g.matches))if(involves(m)&&m.status!=='done'&&(!next||m.fecha<next.fecha)){next=m;group=g;where='Grupo '+g.name+' · Fecha '+(m.fecha+1);}}
 if(!next)rounds.forEach((round,r)=>round.forEach((m,i)=>{if(!next&&involves(m)&&m.status!=='done'){next=m;where=roundName(r,rounds.length);at={r,i};}}));
 if(next){
  const rival=next.a?.uid===uid?next.b:next.a;
  if(next.status==='ready')return {kind:'play',match:next,rival,where};
  if(next.status==='pending-table')return {kind:'opening',match:next,rival,where};
  // Waiting: the rival (or the rival's feeder match) is still playing.
  let busy=null;
  if(group&&rival)busy=asList(group.matches).find(x=>x!==next&&x.status!=='done'&&x.fecha<next.fecha&&(x.a?.uid===rival.uid||x.b?.uid===rival.uid))||null;
  if(at&&at.r>0){const prev=rounds[at.r-1];busy=[prev[2*at.i],prev[2*at.i+1]].find(x=>x&&x.status!=='done'&&!involves(x))||null;}
  return {kind:'wait',match:next,rival,where,busy};
 }
 // Won the last cup match and the next round's match is not set yet: waiting for the other feeder match.
 let won=null;rounds.forEach((round,r)=>round.forEach((m,i)=>{if(m.winner===uid&&m.status==='done')won={r,i};}));
 if(won&&won.r<rounds.length-1){
  const nextRound=rounds[won.r+1],m=nextRound[Math.floor(won.i/2)],other=rounds[won.r][won.i^1];
  if(m&&m.status!=='done'){
   const rival=other?.status==='done'?winnerOf(other):null;
   return {kind:'wait',match:m,rival,where:roundName(won.r+1,rounds.length),busy:other&&other.status!=='done'?other:null};
  }
 }
 const inGroups=groups.find(g=>asList(g.players).some(p=>p.uid===uid));
 const inCup=rounds.some(round=>round.some(involves));
 if(t.phase==='groups'&&inGroups){const row=asList(inGroups.table).find(x=>x.uid===uid);return {kind:'between',group:inGroups,row};}
 if(inCup){let last=0;rounds.forEach((round,r)=>{if(round.some(m=>involves(m)&&m.reason!=='bye'))last=r;});return {kind:'out',where:roundName(last,rounds.length),cup:true};}
 if(inGroups){const row=asList(inGroups.table).find(x=>x.uid===uid);return {kind:'out',where:'Grupo '+inGroups.name,row};}
 return {kind:'watch'};
}

// Matches being played now (live first), for the En vivo list.
export function liveList(t,live){
 const out=[];
 for(const g of asList(t.groups))for(const m of asList(g.matches))if(m.status==='ready'||m.status==='pending-table')out.push({m,where:'Grupo '+g.name});
 const rounds=asList(t.rounds).map(asList);
 rounds.forEach((round,r)=>round.forEach(m=>{if(m.status==='ready'||m.status==='pending-table')out.push({m,where:roundName(r,rounds.length)});}));
 return out.sort((x,y)=>Number(isLive(y.m,live))-Number(isLive(x.m,live)));
}
// Played / total matches, for progress bars.
export function progress(t){
 let done=0,total=0;
 for(const g of asList(t.groups))for(const m of asList(g.matches)){total++;if(m.status==='done')done++;}
 for(const round of asList(t.rounds))for(const m of asList(round)){if(m.reason==='bye')continue;total++;if(m.status==='done')done++;}
 return {done,total};
}

// ---- The cruces of an open tournament (t.draw, by seat while it fills up), shown as it would start ----
// Empty seats are {free:true,name:'Lugar libre'}; a round 0 match against nobody (a cupo that is not a power of 2) is a bye.
// Round 0 byes already passed; groups with their fixture. Returns a tournament-like object, or null.
export function drawPreview(t){
 const d=t?.draw;if(!d)return null;
 if(d.groups)return {...t,status:'playing',phase:'groups',groups:asList(d.groups).map(g=>({...g,players:asList(g.players),matches:asList(g.matches),table:asList(g.table)})),rounds:null};
 const rounds=asList(d.rounds).map(asList).map((round,r)=>round.map(m=>{const x={...m,a:m.a||null,b:m.b||null};if(r===0&&!!x.a!==!!x.b)Object.assign(x,{status:'done',reason:'bye',winner:(x.a||x.b).uid});return x;}));
 return {...t,status:'playing',rounds};
}
// The person's first rival in the draw (knockout), or their group (groups).
export function drawFor(t,uid){
 const p=drawPreview(t);if(!p)return null;
 if(p.groups){const g=p.groups.find(x=>x.players.some(q=>q.uid===uid));return g?{group:g}:null;}
 const m=(p.rounds[0]||[]).find(x=>x.a?.uid===uid||x.b?.uid===uid);if(!m)return null;
 return {match:m,rival:m.a?.uid===uid?m.b:m.a,bye:m.reason==='bye'};
}

// ---- "Tu camino": the person's way to the trophy as a row of circles ----
// Each node: {short, state: win | lose | now | next | off | bye, dots?: states of the group matches, trophy?}.
const SHORT_ROUND=left=>({1:'Final',2:'Semi',3:'4tos',4:'8vos',5:'16avos',6:'32avos'})[left]||'R'+left;
function plannedRounds(t){
 // Until it starts the whole way for a full tournament (it plays with every seat taken), then the real one.
 const n=t.status==='open'||t.status==='canceled'?Math.max(2,Number(t.size)||2):Math.max(2,Object.keys(t.players||{}).length||t.size),plan=planFor(n,t);
 return formatOf(t)==='groups'?(plan?.cupRounds||0):(plan?.rounds||1);
}
export function pathNodes(t,uid){
 const involves=m=>m&&(m.a?.uid===uid||m.b?.uid===uid);
 const groups=asList(t.groups),rounds=asList(t.rounds).map(asList),nodes=[];
 let out=false;
 if(formatOf(t)==='groups'){
  const g=groups.find(x=>asList(x.players).some(p=>p.uid===uid));
  let state='next',dots=[];
  if(g){
   const mine=asList(g.matches).filter(involves).sort((a,b)=>a.fecha-b.fecha);
   dots=mine.map(m=>m.status==='done'?(m.winner===uid?'win':'lose'):['ready','pending-table'].includes(m.status)?'now':'next');
   if(t.phase==='cup'||t.status==='done'){const row=asList(g.table).find(r=>r.uid===uid),q=row&&row.pos<=(Number(t.qualify)||1);state=q?'win':'lose';if(!q)out=true;}
   else state='now';
  }
  nodes.push({short:'Grupo',state,dots});
 }
 const total=rounds.length||plannedRounds(t);
 for(let r=0;r<total;r++){
  const m=(rounds[r]||[]).find(involves);let state='next';
  if(out)state='off';
  else if(m){
   if(m.status==='done'){if(m.reason==='bye')state='bye';else if(m.winner===uid)state='win';else{state='lose';out=true;}}
   else state=['ready','pending-table'].includes(m.status)?'now':'next';
  }else if(rounds.length&&r===0){state='off';out=true;}
  nodes.push({short:SHORT_ROUND(total-r),state});
 }
 nodes.push({short:'Campeón',state:t.champion?.uid===uid?'win':out||t.status==='done'?'off':'next',trophy:true});
 return nodes;
}
const NODE_ICON={win:'check',lose:'cross',now:'play',bye:'skip'};
export function pathView(t,uid){
 const row=el('ol','','tv-path');
 for(const node of pathNodes(t,uid)){
  const li=el('li','','tv-node '+node.state+(node.trophy?' trophy':''));
  const dot=el('span',null,'tv-dot'),name=node.trophy?'trophy':NODE_ICON[node.state];if(name)dot.append(icon(name));
  li.append(dot,el('small',node.short));
  if(node.dots?.length){const d=el('span','','tv-minidots');for(const s of node.dots)d.append(el('i','','md '+s));li.append(d);}
  row.append(li);
 }
 return row;
}
