const {test}=require('node:test');const assert=require('node:assert/strict');
const {createReferee,newSession}=require('../functions/game-referee.cjs');
const duel=require('../functions/duel-bot.cjs');
const {SEATS,flower,newTeamSession,createTeamReferee}=require('../functions/team-referee.cjs');
const teamBot=require('../functions/team-bot.cjs');
const LIMITS={10:2,20:3,30:4,40:4,50:5,60:6};

function rng(seed){let s=Math.sin(seed)*1e4;return ()=>{s=Math.sin(s+1)*1e4;return s-Math.floor(s);};}
function freshDeck(random){const d=[];for(const [suit,name] of [['♦','oro'],['♥','copa'],['♠','espada'],['♣','basto']])for(const rank of [1,2,3,4,5,6,7,10,11,12])d.push({id:name+'-'+rank,rank,suit,red:['♦','♥'].includes(suit),label:String(rank)});
 for(let i=d.length-1;i>0;i--){const j=Math.floor(random()*(i+1));[d[i],d[j]]=[d[j],d[i]];}return d;}
// A deck that very often gives flowers: half the time the cards come sorted by suit (each hand of one suit).
function flowerHeavy(random,players){return ()=>{const d=freshDeck(random);if(random()<0.5)return d;const bySuit=[...d].sort((a,b)=>a.suit.localeCompare(b.suit));const out=[];for(let p=0;p<players;p++)out.push(...bySuit.slice(p*10,p*10+3));const rest=d.filter(c=>!out.includes(c));return [...out,...rest.slice(0,40-out.length)];};}
// Checks every hand dealt: nobody over the limit of the match, nobody with flowers 3 hands in a row.
function watcher(seats,target,handsOf,muestraIndex){
 const count={},run={};let hand=-1,dealt=0,flowers=0;
 return {see(s){const r=s.room;if(r.handNumber===hand||!r.muestra||!seats.every(p=>s.originals?.[p]?.length===3))return;hand=r.handNumber;dealt++;
   for(const p of seats){const had=flower(s.originals[p],r.muestra);if(had)flowers++;count[p]=(count[p]||0)+(had?1:0);run[p]=had?(run[p]||0)+1:0;
    assert.ok(count[p]<=LIMITS[target],`${p} got ${count[p]} flowers in a match to ${target}`);assert.ok(run[p]<3,`${p} got 3 flowers in a row`);}},
  stats:()=>({dealt,flowers})};
}

test('1 vs 1: never more flowers than the limit of the match, never 3 in a row',()=>{
 let flowers=0;
 for(const target of [10,20,30,40,50,60])for(let seed=1;seed<=4;seed++){
  const random=rng(seed*7+target),w=watcher(['player1','player2'],target);let now=1000;
  let s=newSession('ABCDE',{player1:{uid:'a',name:'A'},player2:{uid:'b',name:'B'}},target,{id:'m',stake:1,pot:2,matchNumber:1},now);
  const deckFactory=flowerHeavy(random,2);
  for(let step=0;step<8000&&s.room.status!=='complete';step++){
   w.see(s);const seat=['player1','player2'].find(p=>duel.mustAct(s,p));
   if(!seat){now+=1000;s=createReferee(s,{now,deckFactory}).advance();continue;}
   for(const c of duel.botCommands(s,seat,random)){const b=JSON.stringify(s);try{s=createReferee(s,{now,deckFactory}).action(seat,c);}catch{continue;}if(JSON.stringify(s)!==b)break;}
   now+=500;
  }
  assert.equal(s.room.status,'complete');flowers+=w.stats().flowers;
 }
 assert.ok(flowers>50,'the test deck gives many flowers');
});

test('2 vs 2: the same limits for each player',()=>{
 let flowers=0;
 for(const target of [10,30,40]){
  const random=rng(target),w=watcher(SEATS,target);let now=1000;
  const players=Object.fromEntries(SEATS.map((p,i)=>[p,{uid:'u'+i,name:'J'+i}]));
  const deckFactory=flowerHeavy(random,4);
  let s=newTeamSession('ABCDE',players,target,{id:'m',stake:0,pot:0,matchNumber:1},now);
  s=createTeamReferee(s,{now,deckFactory}).start();
  for(let step=0;step<20000&&s.room.status!=='complete';step++){
   w.see(s);const seat=SEATS.find(p=>teamBot.mustAct(s,p));
   if(!seat){now+=1000;s=createTeamReferee(s,{now,deckFactory}).advance();continue;}
   let moved=false;for(const c of teamBot.botCommands(s,seat,random)){const b=JSON.stringify(s);try{s=createTeamReferee(s,{now,deckFactory}).action(seat,c);}catch{continue;}if(JSON.stringify(s)!==b){moved=true;break;}}
   if(!moved){now+=1000;s=createTeamReferee(s,{now,deckFactory}).advance();}
   now+=500;
  }
  assert.equal(s.room.status,'complete');flowers+=w.stats().flowers;
 }
 assert.ok(flowers>20,'the test deck gives many flowers');
});
