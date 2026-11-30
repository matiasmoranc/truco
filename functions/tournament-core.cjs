'use strict';
// Private tournaments: the rules of the bracket, without the database.
// A tournament (tournaments/{tid}) has its details, the people who paid (players) and, once it starts,
// rounds: round 0 first, each a list of matches {key,a,b,code,deadline,status,winner,reason}.
// a and b are {uid,name}; a missing one is a bye (round 0) or a seat whose feeder had no winner.
// status: 'waiting' (its players are not known yet), 'pending-table' (a table must be opened),
// 'ready' (the table is open), 'done' (winner known; null winner when nobody showed up).
const CODE_CHARS='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
// From the moment the table is opened, the players have this long to sit down.
const NO_SHOW_MS=10*60000;
const SIZES=[4,8,16,32];
const POINTS=[10,20,30,40,50,60];

function fail(message){const error=new Error(message);error.code='invalid-argument';throw error;}
function newCode(random=Math.random){let code='';for(let i=0;i<5;i++)code+=CODE_CHARS[Math.floor(random()*CODE_CHARS.length)];return code;}
const text=(value,max)=>String(value??'').replace(/\r\n/g,'\n').trim().slice(0,max);

// What the administrator typed, checked. startsAt: milliseconds.
function cleanTournament(input={}){
 const name=text(input.name,60);if(name.length<3)fail('Poné un nombre de al menos 3 letras.');
 const rules=text(input.rules,4000);if(!rules)fail('Escribí las bases del torneo.');
 const prize=text(input.prize,200);if(!prize)fail('Escribí el premio.');
 const price=Number(input.price);if(!Number.isInteger(price)||price<1||price>100000)fail('La inscripción debe ser un monto entero en pesos.');
 const size=Number(input.size);if(!SIZES.includes(size))fail('El cupo debe ser 4, 8, 16 o 32.');
 const targetPoints=Number(input.targetPoints);if(!POINTS.includes(targetPoints))fail('Los puntos deben ser 10, 20, 30, 40, 50 o 60.');
 const startsAt=Number(input.startsAt);if(!Number.isFinite(startsAt)||startsAt<Date.UTC(2026,0,1))fail('Elegí el día y la hora.');
 return {name,rules,prize,price,size,targetPoints,startsAt};
}

function phoneDigits(phone){const value=text(phone,30);if(!/^[0-9+()\s-]+$/.test(value))return null;const digits=value.replace(/\D/g,'');return digits.length>=8&&digits.length<=15?value:null;}

function shuffle(list,random){const out=[...list];for(let i=out.length-1;i>0;i--){const j=Math.floor(random()*(i+1));[out[i],out[j]]=[out[j],out[i]];}return out;}

// Single elimination for 2 or more people. The bracket has the next power of two of seats;
// in round 0 the first ones drawn get a bye when there are not enough people.
function buildRounds(players,random=Math.random){
 if(players.length<2)fail('Hacen falta al menos 2 inscriptos.');
 let size=2;while(size<players.length)size*=2;
 const list=shuffle(players.map(p=>({uid:p.uid,name:p.name})),random),half=size/2,rounds=[[]];
 for(let i=0;i<half;i++)rounds[0].push({key:'r0m'+i,a:list[i]||null,b:list[i+half]||null,status:'waiting'});
 for(let len=half/2;len>=1;len/=2){const r=rounds.length;rounds.push(Array.from({length:len},(_,i)=>({key:'r'+r+'m'+i,a:null,b:null,status:'waiting'})));}
 return rounds;
}

const winnerOf=m=>m?.winner?(m.a?.uid===m.winner?m.a:m.b?.uid===m.winner?m.b:null):null;
const asList=value=>Array.isArray(value)?value:Object.keys(value||{}).sort((a,b)=>a-b).map(k=>value[k]);

// Moves the bracket on with the results known (results: {key:{winner,reason,scores}}).
// Returns the matches that now need a table. Changes t in place.
function advance(t,results={},now=Date.now(),random=Math.random){
 const rounds=asList(t.rounds).map(asList),toOpen=[];t.rounds=rounds;
 for(let r=0;r<rounds.length;r++)for(let i=0;i<rounds[r].length;i++){
  const m=rounds[r][i];m.a=m.a||null;m.b=m.b||null;
  if(m.status==='done')continue;
  if(r>0){
   const left=rounds[r-1][2*i],right=rounds[r-1][2*i+1];
   if(left.status!=='done'||right.status!=='done')continue;
   m.a=winnerOf(left);m.b=winnerOf(right);
  }
  if(m.a&&m.b){
   const result=results[m.key];
   if(result&&(result.winner==null||[m.a.uid,m.b.uid].includes(result.winner))){
    Object.assign(m,{status:'done',winner:result.winner||null,reason:result.reason||'played',...(result.scores?{scores:result.scores}:{}),doneAt:result.at||now});continue;
   }
   if(!m.code){Object.assign(m,{code:newCode(random),deadline:now+NO_SHOW_MS,status:'pending-table'});}
   if(m.status==='pending-table')toOpen.push(m);
   continue;
  }
  // One player only: goes on (a bye in round 0, a walkover later). Nobody: the match has no winner.
  const only=m.a||m.b;
  Object.assign(m,{status:'done',winner:only?.uid||null,reason:only?(r===0?'bye':'walkover'):'none',doneAt:now});
 }
 const final=rounds[rounds.length-1][0];
 if(final.status==='done'&&t.status==='playing'){t.status='done';t.finishedAt=now;t.champion=winnerOf(final);if(!t.champion)delete t.champion;}
 return toOpen;
}

// Mercado Pago tells us a payment id; external_reference ties it to the tournament and the person.
function reference(tid,uid){return tid+':'+uid;}
function parseReference(value){const match=/^([A-Za-z0-9_-]{1,40}):([A-Za-z0-9_-]{1,128})$/.exec(String(value||''));return match?{tid:match[1],uid:match[2]}:null;}
// A payment that counts: approved, in pesos and for at least the price of the tournament.
function paymentCounts(payment,price){return payment?.status==='approved'&&payment.currency_id==='UYU'&&Number(payment.transaction_amount)>=price;}

module.exports={NO_SHOW_MS,SIZES,POINTS,newCode,cleanTournament,phoneDigits,buildRounds,advance,winnerOf,reference,parseReference,paymentCounts,asList};
