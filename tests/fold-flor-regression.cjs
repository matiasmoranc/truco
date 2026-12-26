'use strict';
// When a rival (or the whole rival team) goes to the deck, a flower not sung yet by whoever stays is sung, scored and
// shown, whatever was played or called before (owner, 22/12).
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const one=require(process.env.FF_ONE||'../functions/game-referee.cjs'),two=require(process.env.FF_TWO||'../functions/team-referee.cjs');
const {SEATS,team,flower}=two,card=(suit,rank)=>({id:({'♦':'oro','♥':'copa','♠':'espada','♣':'basto'})[suit]+'-'+rank,suit,rank,label:String(rank)});
const FLOR=[card('♥',3),card('♥',6),card('♥',7)],FLOR2=[card('♣',3),card('♣',6),card('♣',7)],NADA=[[card('♠',1),card('♣',4),card('♠',12)],[card('♣',1),card('♠',4),card('♥',12)],[card('♠',3),card('♥',1),card('♣',12)],[card('♠',6),card('♥',4),card('♣',2)]];
const people=n=>Object.fromEntries(SEATS.slice(0,n).map((p,i)=>[p,{uid:'u'+i,name:'J'+(i+1)}]));
function game(n,hands,over={}){
 const s=n===2?one.newSession('X',people(2),20,{},100):two.newTeamSession('X',people(4),20,{},100),r=s.room,seats=SEATS.slice(0,n);
 s.hands=Object.fromEntries(seats.map((p,i)=>[p,structuredClone(hands[i])]));s.originals=structuredClone(s.hands);s.truth=Object.fromEntries(seats.map(p=>[p,two.envido(s.originals[p],card('♦',6))]));
 Object.assign(r,{status:'started',mano:'player1',dealer:SEATS[n-1],turn:'player1',handNumber:1,muestra:card('♦',6),playedBy:{},folded:{},envidoClosed:false,envidoAudit:null,scores:{player1:0,player2:0},florFollow:null,flors:{},florClosed:false,florSettled:false,florDeferred:null,florWinner:null,florCompared:false,florAudit:null,pendingBet:null,pendingNextHand:null,callNotice:null,handScoreEntries:[],firstToTarget:null,trucoLevel:1,lastTrucoTeam:null,lastTrucoCaller:null,tricks:[],trickCards:[],playedCount:0,trickNo:1,feed:[],turnClock:null,endReveal:null},over);
 const ref=now=>(n===2?one.createReferee(s,{now}):two.createTeamReferee(s,{now}));
 return {s,r,act:(p,c,now=1000)=>ref(now).action(p,c),tick:now=>ref(now).advance(),
  // The next hand is dealt at random and may bring a flower that scores at once: only the closed hand is measured.
  close(now=1000){ref(now+4000).advance();if(r.handNumber>1&&r.lastHandScore?.totals&&!over.scores)r.scores={player1:0,player2:0,...r.lastHandScore.totals};}};
}
const shown=r=>(r.endReveal?.groups||[]).filter(g=>/^flor/i.test(g.label)).map(g=>g.player).sort(),total=(r,t)=>r.scores[t];

test('1 vs 1: the rival calls envido and leaves before my flower is sung: 3 of flor and 1 of the hand, no envido',()=>{
 for(const value of ['envido','real','falta']){
  const g=game(2,[NADA[0],FLOR]);g.act('player1',{kind:'call',value},1000);assert.equal(g.r.flors.player2,undefined);
  g.act('player1',{kind:'fold'},1300);assert.ok(g.r.flors.player2>0);assert.equal(g.r.callNotice.spoken,'Flor');assert.match(g.r.pendingNextHand.message,/canta FLOR y suma 4 puntos/);
  g.close();assert.deepEqual(g.r.scores,{player1:0,player2:4});assert.deepEqual(shown(g.r),['player2']);assert.ok(!g.r.lastHandScore.entries.some(e=>/envido/i.test(e.detail)));
 }
});
test('1 vs 1: the rival leaves after singing their flower: mine wins the 3 points and is the one shown',()=>{
 const g=game(2,[FLOR2,FLOR]);g.tick(900);assert.ok(g.r.flors.player1>0);assert.equal(g.r.flors.player2,undefined);
 g.act('player1',{kind:'fold'});g.close();assert.deepEqual(g.r.scores,{player1:0,player2:4});assert.deepEqual(shown(g.r),['player2']);
});
test('1 vs 1: without a flower, or once it was paid, leaving costs the same as always',()=>{
 let g=game(2,[NADA[0],NADA[1]]);g.act('player1',{kind:'call',value:'envido'});g.act('player1',{kind:'fold'},1300);g.close();assert.deepEqual(g.r.scores,{player1:0,player2:3});
 g=game(2,[NADA[0],FLOR]);g.act('player1',{kind:'play',cardId:'espada-1'});assert.equal(g.r.scores.player2,3);g.act('player1',{kind:'fold'},1200);g.close();assert.deepEqual(g.r.scores,{player1:0,player2:4});
});
test('2 vs 2: the pie leaves after cards were played: the flower that had not had its turn counts and is shown',()=>{
 const g=game(4,[NADA[0],NADA[1],NADA[2],FLOR]);
 g.act('player1',{kind:'play',cardId:NADA[0][0].id});g.act('player2',{kind:'play',cardId:NADA[1][0].id},1100);g.act('player3',{kind:'fold'},1200);
 assert.equal(g.r.callNotice.text,'Flor');assert.equal(g.r.callNotice.from,'player4');g.close();
 assert.deepEqual(g.r.scores,{player1:0,player2:4});assert.deepEqual(shown(g.r),['player4']);
});
test('2 vs 2: both flowers of the team that stays count 3 each, also when nothing was played',()=>{
 for(const played of [false,true]){
  const g=game(4,[NADA[0],NADA[1],NADA[2],NADA[3]]);
  // The team that leaves is player1 and player3; player2 and player4 hold a flower (player2 has it after their turn check).
  for(const [p,h] of [['player2',FLOR],['player4',FLOR2]]){g.s.hands[p]=structuredClone(h);g.s.originals[p]=structuredClone(h);}
  if(played){g.r.turn='player3';g.r.playedCount=1;g.r.playedBy={player1:1};g.r.trickCards=[{playerId:'player1',name:'J1',card:NADA[0][0]}];}
  g.act('player3',{kind:'fold'});g.close();assert.deepEqual(g.r.scores,{player1:0,player2:7});assert.deepEqual(shown(g.r),['player2','player4']);
 }
});
test('2 vs 2: an open envido is annulled by the flower; the truco of whoever leaves is still paid',()=>{
 let g=game(4,[NADA[0],NADA[1],NADA[2],FLOR]);g.act('player1',{kind:'call',value:'envido'});g.act('player3',{kind:'fold'},1300);g.close();
 assert.deepEqual(g.r.scores,{player1:0,player2:4});assert.ok(!g.r.lastHandScore.entries.some(e=>/envido/i.test(e.detail)));
 g=game(4,[NADA[0],FLOR,NADA[2],NADA[3]],{trucoLevel:2,playedCount:1,playedBy:{player1:1},turn:'player3'});g.act('player3',{kind:'fold'});g.close();assert.deepEqual(g.r.scores,{player1:0,player2:5});
});
test('2 vs 2: the flower of the team that leaves is not sung, and one player leaving changes nothing',()=>{
 let g=game(4,[NADA[0],NADA[1],FLOR,NADA[3]]);g.act('player3',{kind:'fold'});g.close();assert.deepEqual(g.r.scores,{player1:0,player2:2});assert.deepEqual(shown(g.r),[]);
 g=game(4,[NADA[0],NADA[1],NADA[2],FLOR]);g.act('player1',{kind:'fold'});assert.equal(g.r.pendingNextHand,null);assert.deepEqual(g.r.flors,{});
});
test('Thousands of random hands: whoever stays never loses a flower when the rival leaves',()=>{
 let seed=7;const rnd=n=>{seed=(seed*1103515245+12345)&0x7fffffff;return (seed>>8)%n;};
 const deck=[];for(const s of ['♦','♥','♠','♣'])for(const n of [1,2,3,4,5,6,7,10,11,12])deck.push([s,n]);
 let checked=0,late=0;
 for(let i=0;i<6000;i++){
  const n=i%2?4:2,d=[...deck];for(let k=0;k<n*3;k++){const j=k+rnd(d.length-k);[d[k],d[j]]=[d[j],d[k]];}
  // Same suit for somebody of the second side, so there are many flowers.
  const hands=Array.from({length:n},(_,k)=>d.slice(k*3,k*3+3).map(c=>card(...c)));
  if(rnd(3)){const k=n===2?rnd(2):rnd(4),used=new Set(hands.flatMap((h,q)=>q===k?[]:h.map(c=>c.id))),suit=['♥','♠','♣'][rnd(3)],free=[1,2,3,4,5,6,7,10,11,12].map(x=>card(suit,x)).filter(c=>!used.has(c.id));if(free.length>=3)hands[k]=free.slice(0,3);}
  if(hands.flat().some(c=>c.id==='oro-6'))continue;
  const g=game(n,hands),{r}=g;let now=1000;const side=p=>n===2?p:team(p);
  for(let step=0;step<14&&r.status==='started'&&!r.pendingNextHand&&r.handNumber===1;step++){
   now+=[100,400,1200,2600][rnd(4)];const seats=SEATS.slice(0,n),p=seats[rnd(n)],kinds=['fold','play','play','play','envido','truco','yes','no','raise-conflor','flor'],k=kinds[rnd(kinds.length)];
   const before=structuredClone(r.flors||{}),was=r.pendingNextHand;
   try{g.act(p,k==='fold'?{kind:'fold'}:k==='play'?{kind:'play',cardId:g.s.hands[p]?.[0]?.id}:{kind:'call',value:k},now);}catch{continue;}
   if(k==='fold'&&!was&&r.pendingNextHand?.id.startsWith('fold:')){
    const w=r.pendingNextHand.winner,holders=seats.filter(q=>side(q)===w&&!r.folded?.[q]&&flower(g.s.originals[q],r.muestra)&&!(r.florClosed&&before[q]==null));
    for(const q of holders){assert.ok(r.flors?.[q]!=null,'sung: '+i);if(before[q]==null)late++;}
    if(holders.length){checked++;const originals=structuredClone(g.s.originals);g.tick(now+4000);
     const e=r.lastHandScore?.entries||[],flor=e.some(x=>/flor/i.test(x.detail||'')&&x.points>0)||e.some(x=>side(x.player)===w&&x.points>=4)||Math.max(...Object.values(r.scores))>=20;
     assert.ok(flor,'paid: '+i+' '+JSON.stringify(e));if(holders.some(q=>before[q]==null)){const mine=(r.endReveal?.groups||[]).filter(x=>holders.includes(x.player));assert.ok(mine.length,'shown: '+i);assert.ok(Object.entries(r.scores).some(([t,v])=>side(t)===w&&v>=4),'points: '+i);assert.ok(originals);}
    }
   }
  }
 }
 assert.ok(checked>150,'hands checked '+checked);assert.ok(late>60,'late flowers '+late);
});
test('The game and the server settle a fold with the same code',()=>{
 const cut=f=>{const s=fs.readFileSync(path.join(__dirname,'..',f),'utf8').replace(/\r/g,'');const i=s.indexOf('function foldHandChanges');return s.slice(i,s.indexOf('\n}',i));};
 assert.equal(cut('app.js'),cut('functions/game-referee.cjs'));
});
test('2v2: a truco cannot be answered until the flowers still to come are sung',()=>{
 const T={kind:'call',value:'truco'},NO={kind:'call',value:'no'},YES={kind:'call',value:'yes'};
 // Nobody holds a flower: answered at once.
 let g=game(4,[NADA[0],NADA[1],NADA[2],NADA[3]]);g.act('player1',T,1000);assert.equal(g.r.florFollow,null);g.act('player4',YES,1100);assert.equal(g.r.trucoLevel,2);
 // The partner of whoever called, or of whoever answers, holds it: 3 points and only then the truco.
 for(const seat of [2,3])for(const answer of [NO,YES]){
  g=game(4,NADA.map((h,i)=>i===seat-1?FLOR:h));g.act('player1',T,1000);
  assert.deepEqual(g.r.florFollow,{seat:'player'+seat,at:2000});
  assert.throws(()=>g.act('player4',answer,1500),/cantando flor/);
  g.tick(2000);
  assert.equal(g.r.flors['player'+seat],true);assert.equal(g.r.scores[seat===3?'player1':'player2'],3);
  assert.equal(g.r.pendingBet.type,'truco');assert.equal(g.r.pendingBet.responder,'player4');
  g.act('player4',answer,2100);
  if(answer===YES)assert.equal(g.r.trucoLevel,2);else assert.equal(g.r.pendingNextHand.foldPoints,1);
 }
 // One in each team: the flowers are settled between them before the truco comes back.
 g=game(4,[NADA[0],FLOR,FLOR2,NADA[3]]);g.act('player1',T,1000);g.tick(2000);
 assert.equal(g.r.pendingBet.type,'flor');assert.equal(g.r.pendingBet.suspendedBet.type,'truco');
});
