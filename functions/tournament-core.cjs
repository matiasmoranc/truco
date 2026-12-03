'use strict';
// Private tournaments: the rules of the competition, without the database.
// A tournament (tournaments/{tid}) has its details, the people who paid (players) and, once it starts:
// - format 'knockout': rounds (round 0 first), each a list of matches.
// - format 'groups': first groups [{name,players,matches,table}] where everyone plays everyone in their group
//   (phase 'groups'); the best `qualify` of each group go on to a knockout cup in rounds (phase 'cup').
//   With a single group and qualify 1 the group winner is the champion (a plain league).
// A match is {key,a,b,code,deadline,status,winner,reason,points}; a and b are {uid,name} (a missing one is a bye
// in round 0, or a seat whose feeder had no winner). Group matches also have fecha (the day of the group's fixture:
// a player only plays their fecha 2 match once their fecha 1 match is over).
// status: 'waiting' (players not known or still busy), 'pending-table' (a table must be opened),
// 'ready' (the table is open), 'done' (winner known; null winner when nobody showed up).
// points: {uid: tantos} of a played match, for the group table.
const CODE_CHARS='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
// From the moment the table is opened, the players have this long to sit down.
const NO_SHOW_MS=10*60000;
const MIN_SIZE=4,MAX_SIZE=64;
const POINTS=[10,20,30,40,50,60];
const FORMATS=['knockout','groups'];
const GROUP_SIZES=[3,4,5,6];
const MATCH_KEY=/^(r\d+m\d+|g\d+m\d+)$/;

function fail(message){const error=new Error(message);error.code='invalid-argument';throw error;}
function newCode(random=Math.random){let code='';for(let i=0;i<5;i++)code+=CODE_CHARS[Math.floor(random()*CODE_CHARS.length)];return code;}
const text=(value,max)=>String(value??'').replace(/\r\n/g,'\n').trim().slice(0,max);

// What the administrator typed, checked. startsAt: milliseconds.
function cleanTournament(input={}){
 const name=text(input.name,60);if(name.length<3)fail('Poné un nombre de al menos 3 letras.');
 const rules=text(input.rules,4000);if(!rules)fail('Escribí las bases del torneo.');
 // Both optional: price 0 is a free tournament (people just sign up) and an empty prize means no prize.
 const prize=text(input.prize,200);
 const price=Number(input.price);if(!Number.isInteger(price)||price<0||price>100000)fail('La inscripción debe ser un monto entero en pesos (0 si es gratis).');
 const size=Number(input.size);if(!Number.isInteger(size)||size<MIN_SIZE||size>MAX_SIZE)fail('El cupo debe ser de '+MIN_SIZE+' a '+MAX_SIZE+' jugadores.');
 const targetPoints=Number(input.targetPoints);if(!POINTS.includes(targetPoints))fail('Los puntos deben ser 10, 20, 30, 40, 50 o 60.');
 const startsAt=Number(input.startsAt);if(!Number.isFinite(startsAt)||startsAt<Date.UTC(2026,0,1))fail('Elegí el día y la hora.');
 const format=input.format==null?'knockout':String(input.format);if(!FORMATS.includes(format))fail('Elegí el formato del torneo.');
 let groupSize=null,qualify=null;
 if(format==='groups'){
  groupSize=Number(input.groupSize);if(!GROUP_SIZES.includes(groupSize))fail('Los grupos deben ser de 3 a 6 jugadores.');
  qualify=Number(input.qualify);if(![1,2].includes(qualify)||qualify>=groupSize)fail('Pasan 1 o 2 por grupo.');
 }
 return {name,rules,prize,price,size,targetPoints,startsAt,format,groupSize,qualify};
}


function shuffle(list,random){const out=[...list];for(let i=out.length-1;i>0;i--){const j=Math.floor(random()*(i+1));[out[i],out[j]]=[out[j],out[i]];}return out;}
const asList=value=>Array.isArray(value)?value:Object.keys(value||{}).sort((a,b)=>a-b).map(k=>value[k]);
const person=p=>({uid:p.uid,name:p.name,...(p.from?{from:p.from}:{})});

// Seats of a bracket of `size` (a power of two) in the classic order: seed 1 and 2 can only meet in the final,
// and the missing seeds (byes) fall on the best ones.
function seedOrder(size){let order=[1];while(order.length<size){const n=order.length*2;order=order.flatMap(s=>[s,n+1-s]);}return order;}

// Knockout rounds for the entrants in seed order (best first). Pairs from the same group are avoided in round 0.
function bracket(entrants){
 if(entrants.length<2)fail('Hacen falta al menos 2 jugadores.');
 let size=2;while(size<entrants.length)size*=2;
 const slots=seedOrder(size).map(s=>entrants[s-1]||null),pairs=[];
 for(let i=0;i<size;i+=2)pairs.push([slots[i],slots[i+1]]);
 const clash=([a,b])=>!!(a?.group&&b?.group&&a.group===b.group);
 for(let i=0;i<pairs.length;i++){
  if(!clash(pairs[i]))continue;
  for(let j=0;j<pairs.length;j++){
   if(j===i||!pairs[j][1])continue;
   const x=[pairs[i][0],pairs[j][1]],y=[pairs[j][0],pairs[i][1]];
   if(!clash(x)&&!clash(y)){pairs[i]=x;pairs[j]=y;break;}
  }
 }
 const rounds=[pairs.map(([a,b],i)=>({key:'r0m'+i,a:a?person(a):null,b:b?person(b):null,status:'waiting'}))];
 for(let len=size/4;len>=1;len/=2){const r=rounds.length;rounds.push(Array.from({length:len},(_,i)=>({key:'r'+r+'m'+i,a:null,b:null,status:'waiting'})));}
 return rounds;
}

// Single elimination for 2 or more people, drawn at random.
function buildRounds(players,random=Math.random){
 if(players.length<2)fail('Hacen falta al menos 2 inscriptos.');
 return bracket(shuffle(players.map(p=>({uid:p.uid,name:p.name})),random));
}

// How many groups for n people with groups of about groupSize.
const groupCount=(n,groupSize)=>Math.max(1,Math.round(n/groupSize));

// Groups drawn at random; inside each, everyone plays everyone (circle method: one match per player per fecha).
function buildGroups(players,groupSize,random=Math.random){
 if(players.length<2)fail('Hacen falta al menos 2 inscriptos.');
 const list=shuffle(players.map(p=>({uid:p.uid,name:p.name})),random),count=groupCount(list.length,groupSize);
 const groups=Array.from({length:count},(_,g)=>({name:String.fromCharCode(65+g),players:[],matches:[]}));
 list.forEach((p,i)=>groups[i%count].players.push(p));
 groups.forEach((group,g)=>{
  let ids=[...group.players];if(ids.length%2)ids.push(null);
  const n=ids.length;let k=0;
  for(let fecha=0;fecha<n-1;fecha++){
   for(let i=0;i<n/2;i++){const a=ids[i],b=ids[n-1-i];if(a&&b)group.matches.push({key:'g'+g+'m'+(k++),fecha,a,b,status:'waiting'});}
   ids=[ids[0],ids[n-1],...ids.slice(1,n-1)];
  }
  group.table=standings(group);
 });
 return groups;
}

// The group table: wins, then tantos difference, then tantos for, then the match between the two, then the draw.
function standings(group){
 const players=asList(group.players),matches=asList(group.matches);
 const rows=new Map(players.map((p,i)=>[p.uid,{uid:p.uid,name:p.name,pj:0,pg:0,pp:0,tf:0,tc:0,draw:i}]));
 const beat=new Set();
 for(const m of matches){
  if(m?.status!=='done'||!m.a||!m.b)continue;
  const a=rows.get(m.a.uid),b=rows.get(m.b.uid);if(!a||!b)continue;
  a.pj++;b.pj++;
  for(const [me,other] of [[a,b],[b,a]]){
   if(m.winner===me.uid){me.pg++;beat.add(me.uid+'>'+other.uid);}else me.pp++;
   const pts=m.points||{};me.tf+=Number(pts[me.uid])||0;me.tc+=Number(pts[other.uid])||0;
  }
 }
 const list=[...rows.values()].sort((x,y)=>y.pg-x.pg||(y.tf-y.tc)-(x.tf-x.tc)||y.tf-x.tf||(beat.has(y.uid+'>'+x.uid)?1:beat.has(x.uid+'>'+y.uid)?-1:0)||x.draw-y.draw);
 return list.map((row,i)=>{const {draw,...rest}=row;return {...rest,pos:i+1};});
}

const winnerOf=m=>m?.winner?(m.a?.uid===m.winner?m.a:m.b?.uid===m.winner?m.b:null):null;

// A result for this match (or nothing): the winner must be one of the two, or nobody.
function applyResult(m,result,now,targetPoints){
 if(!result||!(result.winner==null||[m.a.uid,m.b.uid].includes(result.winner)))return false;
 let points=result.points&&typeof result.points==='object'?{[m.a.uid]:Number(result.points[m.a.uid])||0,[m.b.uid]:Number(result.points[m.b.uid])||0}:null;
 if(!points&&result.reason==='walkover'&&result.winner){const loser=result.winner===m.a.uid?m.b.uid:m.a.uid;points={[result.winner]:targetPoints||30,[loser]:0};}
 Object.assign(m,{status:'done',winner:result.winner||null,reason:result.reason||'played',...(points?{points}:{}),...(result.scores?{scores:result.scores}:{}),doneAt:result.at||now});
 return true;
}
// Bots that fill a tournament: house players (house_Bot_Juan). Against a person they sit at the table;
// two bots do not play, the result is drawn at once.
const BOT_NAMES=['Juan','Pepe','Nacho','Caro','Lucho','Vale','Seba','Sofi','Tito','Rulo','Coco','Pocho','Lola','Mili','Beto','Chacho','Tano','Rita','Pancho','Dora','Fito','Gringo','Kike','Lalo','Memo','Nena','Paco','Quique','Ramiro','Susi','Tota','Uli','Vicky','Wilson','Ximena','Yoli','Zulma','Abel','Bruna','Cacho','Dani','Elsa','Felo','Gato','Hugo','Inés','Jacinto','Kari','Lito','Mario','Nora','Oscar','Pato','Quela','Rosa','Sergio','Tina','Ubaldo','Vero','Walter','Yamila','Zoe','Amalia','Bocha'].map(n=>'Bot '+n);
const isBot=p=>typeof p?.uid==='string'&&p.uid.startsWith('house_');
const botUid=name=>'house_'+String(name).replace(/[^A-Za-z0-9_-]/g,'_').slice(0,60);
function botsPlay(m,now,random,targetPoints){
 const tp=targetPoints||30,w=random()<.5?m.a:m.b,l=w===m.a?m.b:m.a;
 applyResult(m,{winner:w.uid,reason:'played',points:{[w.uid]:tp,[l.uid]:Math.floor(random()*tp)},at:now},now,tp);
}
function needsTable(m,now,random,toOpen,targetPoints){
 if(isBot(m.a)&&isBot(m.b)){botsPlay(m,now,random,targetPoints);return;}
 if(!m.code)Object.assign(m,{code:newCode(random),deadline:now+NO_SHOW_MS,status:'pending-table'});
 if(m.status==='pending-table')toOpen.push(m);
}

// The group phase: results, the next fecha of each player, the tables; then the cup when every group is over.
function advanceGroups(t,results,now,random,toOpen){
 const groups=asList(t.groups).map(g=>({...g,players:asList(g.players),matches:asList(g.matches).map(m=>({...m,a:m.a||null,b:m.b||null}))}));
 t.groups=groups;
 for(const group of groups){
  for(const m of group.matches){
   if(m.status==='done')continue;
   if(applyResult(m,results[m.key],now,t.targetPoints))continue;
   const busy=group.matches.some(x=>x!==m&&x.status!=='done'&&x.fecha<m.fecha&&[x.a.uid,x.b.uid].some(uid=>uid===m.a.uid||uid===m.b.uid));
   if(!busy)needsTable(m,now,random,toOpen,t.targetPoints);
  }
  group.table=standings(group);
 }
 if(!groups.every(g=>g.matches.every(m=>m.status==='done')))return;
 const qualify=Math.max(1,Number(t.qualify)||1),entrants=[];
 for(let pos=0;pos<qualify;pos++)for(const g of groups){const row=g.table[pos];if(row)entrants.push({uid:row.uid,name:row.name,group:g.name,from:(pos+1)+'° '+g.name});}
 t.phase='cup';
 if(entrants.length<2){t.status='done';t.finishedAt=now;if(entrants[0])t.champion=person(entrants[0]);return;}
 t.rounds=bracket(entrants);
}

// Moves the tournament on with the results known (results: {key:{winner,reason,points,scores}}).
// Returns the matches that now need a table. Changes t in place.
function advance(t,results={},now=Date.now(),random=Math.random){
 const toOpen=[];
 if(t.format==='groups'&&t.phase!=='cup'){advanceGroups(t,results,now,random,toOpen);if(t.phase!=='cup'||t.status!=='playing')return toOpen;}
 if(!t.rounds)return toOpen;
 const rounds=asList(t.rounds).map(asList);t.rounds=rounds;
 for(let r=0;r<rounds.length;r++)for(let i=0;i<rounds[r].length;i++){
  const m=rounds[r][i];m.a=m.a||null;m.b=m.b||null;
  if(m.status==='done')continue;
  if(r>0){
   const left=rounds[r-1][2*i],right=rounds[r-1][2*i+1];
   if(left.status!=='done'||right.status!=='done')continue;
   m.a=winnerOf(left);m.b=winnerOf(right);
  }
  if(m.a&&m.b){
   if(applyResult(m,results[m.key],now,t.targetPoints))continue;
   needsTable(m,now,random,toOpen,t.targetPoints);
   continue;
  }
  // One player only: goes on (a bye in round 0, a walkover later). Nobody: the match has no winner.
  const only=m.a||m.b;
  Object.assign(m,{status:'done',winner:only?.uid||null,reason:only?(r===0?'bye':'walkover'):'none',doneAt:now});
 }
 const final=rounds[rounds.length-1][0];
 if(final.status==='done'&&t.status==='playing'){t.status='done';t.finishedAt=now;const champ=winnerOf(final);if(champ)t.champion=person(champ);else delete t.champion;}
 return toOpen;
}

// Every match of the tournament, in the order they are played (groups first).
function allMatches(t){
 const out=[];
 for(const g of asList(t.groups))for(const m of asList(g?.matches))if(m)out.push(m);
 for(const round of asList(t.rounds))for(const m of asList(round))if(m)out.push(m);
 return out;
}
function findMatch(t,key){
 const groups=asList(t.groups);
 for(let g=0;g<groups.length;g++){const list=asList(groups[g]?.matches),i=list.findIndex(m=>m?.key===key);if(i>=0)return {match:list[i],path:'groups/'+g+'/matches/'+i};}
 const rounds=asList(t.rounds);
 for(let r=0;r<rounds.length;r++){const list=asList(rounds[r]),i=list.findIndex(m=>m?.key===key);if(i>=0)return {match:list[i],path:'rounds/'+r+'/'+i};}
 return null;
}

// The draw as soon as every seat is taken: everyone sees the cruces (or the groups) before the start, and the
// start plays exactly that draw. key: the uids it was drawn with (a seat freed and taken again draws anew).
const drawKey=(t,uids)=>[t?.format==='groups'?'g'+(t.groupSize||4):'k',...[...uids].sort()].join(',');
function makeDraw(t,random=Math.random){
 const players=Object.entries(t.players||{}).map(([uid,p])=>({uid,name:p?.name||'Jugador'}));
 if(players.length<Math.max(2,Number(t.size)||0))return null;
 const key=drawKey(t,players.map(p=>p.uid));
 return t.format==='groups'?{key,groups:buildGroups(players,t.groupSize||4,random)}:{key,rounds:buildRounds(players,random)};
}
// What the draw of an open tournament should be now: the one it has, a new one, or none (not full).
function drawNow(t,random=Math.random){
 if(t?.status!=='open')return t?.draw||null;
 const uids=Object.keys(t.players||{});
 if(uids.length<Math.max(2,Number(t.size)||0))return null;
 if(t.draw?.key===drawKey(t,uids))return t.draw;
 return makeDraw(t,random);
}
// The public line of a finished tournament for the Campeones tab (tournamentChampions/{tid}).
function championLine(t){
 return {name:t.name||'Torneo',champion:t.champion?{uid:t.champion.uid,name:t.champion.name}:null,finishedAt:t.finishedAt||t.startsAt||null,
  prize:t.prize||'',format:t.format==='groups'?'groups':'knockout',targetPoints:t.targetPoints||null,players:Object.keys(t.players||{}).length};
}

// Mercado Pago tells us a payment id; external_reference ties it to the tournament and the person.
function reference(tid,uid){return tid+':'+uid;}
function parseReference(value){const match=/^([A-Za-z0-9_-]{1,40}):([A-Za-z0-9_-]{1,128})$/.exec(String(value||''));return match?{tid:match[1],uid:match[2]}:null;}
// A payment that counts: approved, in pesos and for at least the price of the tournament.
function paymentCounts(payment,price){return payment?.status==='approved'&&payment.currency_id==='UYU'&&Number(payment.transaction_amount)>=price;}

module.exports={drawKey,makeDraw,drawNow,championLine,BOT_NAMES,isBot,botUid,NO_SHOW_MS,MIN_SIZE,MAX_SIZE,POINTS,FORMATS,GROUP_SIZES,MATCH_KEY,newCode,cleanTournament,seedOrder,bracket,buildRounds,groupCount,buildGroups,standings,advance,allMatches,findMatch,winnerOf,reference,parseReference,paymentCounts,asList};
