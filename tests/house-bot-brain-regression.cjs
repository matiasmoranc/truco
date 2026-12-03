const {test}=require('node:test');const assert=require('node:assert/strict');
const duel=require('../functions/duel-bot.cjs');
const {versusStats}=require('../functions/social-service.cjs');

const card=(suit,rank)=>({id:suit+'-'+rank,rank,suit:{oro:'♦',copa:'♥',espada:'♠',basto:'♣'}[suit]});
// The bot (player1) to move at the start of a hand, with these cards and tantos.
function table({hand,tantos,scores={player1:0,player2:0},target=30,bet=null,trucoLevel=1,trickNo=1}){
 return {hands:{player1:hand,player2:[card('oro',4),card('copa',5),card('basto',6)]},originals:{player1:hand},truth:{player1:tantos,player2:20},
  room:{status:'started',turn:'player1',mano:'player1',handNumber:1,trickNo,playedCount:0,tricks:[],trickCards:[],scores,targetPoints:target,
   muestra:card('oro',10),flors:{},trucoLevel,pendingBet:bet,envidoClosed:false,players:{player1:{uid:'house_Bot_Pepe',name:'Bot Pepe'},player2:{uid:'u',name:'Ana'}}}};
}
const weak=[card('copa',4),card('basto',5),card('espada',6)];
const sings=(s,random)=>duel.botCommands(s,'player1',random).filter(c=>c.kind==='call'&&['envido','real','falta'].includes(c.value)).map(c=>c.value);

test('House bot envido: always with 27 or more, a bluff 1 time in 4 with 23 to 26, never under 23',()=>{
 assert.deepEqual(sings(table({hand:weak,tantos:27}),()=>0.99),['envido']);
 assert.deepEqual(sings(table({hand:weak,tantos:31}),()=>0.99),['real']);
 for(const t of [23,24,26])assert.deepEqual(sings(table({hand:weak,tantos:t}),()=>0.24),['envido']);
 for(const t of [23,24,26])assert.deepEqual(sings(table({hand:weak,tantos:t}),()=>0.26),[]);
 for(const t of [3,7,20,22])assert.deepEqual(sings(table({hand:weak,tantos:t}),()=>0),[]);
});

test('House bot reads the score: behind or with the rival about to win it takes chances and sings the falta envido',()=>{
 assert.equal(duel.scoreMood(table({hand:weak,tantos:20,scores:{player1:5,player2:20}}),'player1').risk,1);
 assert.equal(duel.scoreMood(table({hand:weak,tantos:20,scores:{player1:20,player2:5}}),'player1').risk,-1);
 assert.equal(duel.scoreMood(table({hand:weak,tantos:20,scores:{player1:10,player2:10}}),'player1').risk,0);
 // 30 tantos: falta envido when behind, an ordinary envido when the game is even.
 assert.deepEqual(sings(table({hand:weak,tantos:30,scores:{player1:5,player2:26}}),()=>0.99),['falta']);
 assert.deepEqual(sings(table({hand:weak,tantos:30,scores:{player1:10,player2:10}}),()=>0.99),['envido']);
 // A falta envido against it: well behind it wants it with 29, well ahead it wants 32.
 const falta={type:'envido',caller:'player2',responder:'player1',called:'falta',calls:['falta'],stake:5};
 const answer=(t,scores)=>duel.botCommands(table({hand:weak,tantos:t,scores,bet:falta}),'player1',()=>0.99)[0].value;
 assert.equal(answer(29,{player1:5,player2:20}),'yes');
 assert.equal(answer(29,{player1:10,player2:10}),'no');
 assert.equal(answer(31,{player1:22,player2:5}),'no');
});

test('House bot memory: two envido bluffs found out and it believes the rival less',()=>{
 let mem=null;const s=table({hand:weak,tantos:20});
 // Two hands where the rival sang envido and then declared 21 and "son buenas".
 for(const [hand,said] of [[1,21],[2,undefined]]){
  const called={...s,room:{...s.room,handNumber:hand,pendingBet:{type:'envido',caller:'player2',responder:'player1',called:'envido',stake:2}}};
  mem=duel.observe(mem,{...s,room:{...s.room,handNumber:hand}},called,'player1');
  const settled={...s,room:{...s.room,handNumber:hand,pendingBet:null,envidoClosed:true,envidoAudit:{handNumber:hand,reveals:said==null?{player1:28}:{player1:28,player2:said}}}};
  mem=duel.observe(mem,called,settled,'player1');
 }
 assert.equal(mem.bluffs,2);assert.equal(duel.suspicion(mem),1);
 // An envido with 24: it says no to an honest rival, quiero to one who bluffed twice.
 const envido={type:'envido',caller:'player2',responder:'player1',called:'envido',calls:['envido'],stake:2};
 const s2=table({hand:weak,tantos:24,bet:envido});
 assert.equal(duel.botCommands(s2,'player1',()=>0.99,null)[0].value,'no');
 assert.equal(duel.botCommands(s2,'player1',()=>0.99,mem)[0].value,'yes');
 // An honest envido (declared 30) takes half a bluff back.
 const called={...s,room:{...s.room,handNumber:3,pendingBet:{type:'envido',caller:'player2',responder:'player1',called:'envido',stake:2}}};
 mem=duel.observe(mem,{...s,room:{...s.room,handNumber:3}},called,'player1');
 mem=duel.observe(mem,called,{...s,room:{...s.room,handNumber:3,pendingBet:null,envidoAudit:{handNumber:3,reveals:{player1:25,player2:30}}}},'player1');
 assert.equal(mem.bluffs,1.5);
});

test('House bot memory: a truco it accepted and the rival went to the deck is a bluff',()=>{
 const s=table({hand:weak,tantos:20});let mem=null;
 const called={...s,room:{...s.room,trickNo:2,pendingBet:{type:'truco',caller:'player2',responder:'player1',stake:2}}};
 mem=duel.observe(mem,s,called,'player1');
 const accepted={...s,room:{...s.room,trickNo:2,trucoLevel:2,pendingBet:null}};
 mem=duel.observe(mem,called,accepted,'player1');
 const folded={...s,room:{...s.room,handNumber:2,trucoLevel:1,callNotice:{kind:'fold',from:'player2',handNumber:1}}};
 mem=duel.observe(mem,accepted,folded,'player1');
 assert.equal(mem.bluffs,1);
});

test('Head to head counts each bot of the house apart, never the 2 vs 2 seat bots',()=>{
 const match=(id,p2,winner)=>({id,status:'settled',mode:'1v1',players:{player1:{uid:'me',name:'Yo'},player2:{uid:p2,name:p2==='house_Bot_Pepe'?'Bot Pepe':'Bot'}},winner,settledAt:id.length,session:{room:{scores:{player1:20,player2:12}}}});
 const ledger={matches:{a:match('a','house_Bot_Pepe','me'),bb:match('bb','house_Bot_Pepe','house_Bot_Pepe'),ccc:match('ccc','house_Bot_Pepe','me'),dddd:match('dddd','bot:player2','me')}};
 const out=versusStats(ledger,'me');
 assert.deepEqual(Object.keys(out),['house_Bot_Pepe']);
 assert.equal(out.house_Bot_Pepe.house,true);assert.equal(out.house_Bot_Pepe.won,2);assert.equal(out.house_Bot_Pepe.lost,1);
 assert.equal(out.house_Bot_Pepe.name,'Bot Pepe');
});

test('A game against a bot of the house starts without the friends notebook',()=>{
 const T=require('../functions/table-service.cjs'),{houseUid}=require('../functions/bot-seat.cjs');
 let l=T.createTable({wallets:{u2:{balance:5,locked:0}},matches:{},tables:{}},{code:'ABCDE',id:'m1',uid:houseUid('Bot Pepe'),name:'Bot Pepe',stake:0,targetPoints:20,house:true,now:1000});
 l=T.joinTable(l,{code:'ABCDE',uid:'u2',name:'Ana',now:2000});
 assert.equal(l.matches.m1.session.room.introUntil,undefined);
});

// The rival said 33 in the envido, then played a 3 and a 12: the only card that fits is the 2 of the
// muestra (30 + 3), the best of the deck. When it calls truco on the last trick the bot says no.
function readTable(){
 const muestra=card('oro',6),mine=[card('basto',4),card('basto',1),card('espada',7)];
 return {hands:{player1:[card('espada',7)],player2:[card('oro',2)]},originals:{player1:mine},truth:{player1:7,player2:33},
  room:{status:'started',turn:'player2',mano:'player1',handNumber:1,trickNo:3,playedCount:4,scores:{player1:10,player2:10},targetPoints:30,muestra,flors:{},trucoLevel:1,
   envidoClosed:true,envidoAudit:{handNumber:1,reveals:{player1:7,player2:33},winner:'player2'},trickCards:[],
   tricks:[{winner:'player2',played:[{playerId:'player1',card:card('basto',4)},{playerId:'player2',card:card('copa',3)}]},
           {winner:'player1',played:[{playerId:'player2',card:card('espada',12)},{playerId:'player1',card:card('basto',1)}]}],
   pendingBet:{type:'truco',caller:'player2',responder:'player1',stake:2},players:{player1:{uid:'house_Bot_Pepe',name:'Bot Pepe'},player2:{uid:'u',name:'Ana'}}}};
}
test('House bot reads the rival: 33 declared, a 3 and a 12 played, so it holds the 2 of the muestra',()=>{
 const read=require('../functions/bot-read.cjs'),s=readTable();
 const hands=read.candidates(s,'player1');
 assert.deepEqual(hands.map(h=>h.map(c=>c.id)),[['oro-2']]);
 assert.equal(read.chance(s,'player1'),0);
 assert.equal(duel.botCommands(s,'player1',()=>0.99)[0].value,'no');
 // Without that envido the same truco is worth accepting with the 7 of espada.
 const blind=readTable();blind.room.envidoAudit=null;blind.room.envidoClosed=false;
 assert.ok(read.chance(blind,'player1')>0.5);
});
test('A rival who sang flor most likely holds a piece of the muestra',()=>{
 const read=require('../functions/bot-read.cjs'),s=readTable();
 Object.assign(s.room,{envidoAudit:null,flors:{player2:true},tricks:[],trickNo:1,trickCards:[],pendingBet:null,turn:'player1'});
 s.hands.player1=[card('basto',4),card('basto',1),card('espada',7)];
 const hands=read.candidates(s,'player1'),m=s.room.muestra,{piece}=require('../functions/team-referee.cjs');
 const withPiece=hands.filter(h=>h.some(c=>piece(c,m))).length/hands.length;
 assert.ok(withPiece>0.6,'with flor: '+withPiece);
});
test('House bot as mano with good points sometimes keeps quiet, and raises when the rival sings envido',()=>{
 assert.deepEqual(sings(table({hand:weak,tantos:29}),()=>0.1),[]);
 assert.deepEqual(sings(table({hand:weak,tantos:29}),()=>0.99),['envido']);
 const envido={type:'envido',caller:'player2',responder:'player1',called:'envido',calls:['envido'],stake:2};
 const first=(tantos,bet,scores)=>duel.botCommands(table({hand:weak,tantos,bet,scores}),'player1',()=>0.99)[0].value;
 // Revirar by its points: another envido under 33, real envido with 33 to 35, falta envido with 36 or more.
 assert.equal(first(29,envido),'raise-envido');assert.equal(first(32,envido),'raise-envido');
 assert.equal(first(33,envido),'raise-real');assert.equal(first(36,envido),'raise-falta');
 assert.equal(first(28,envido),'yes');
 // By the score: well ahead it waits for 31; behind it goes from 28; the rival about to win, falta from 33.
 assert.equal(first(30,envido,{player1:20,player2:5}),'yes');
 assert.equal(first(28,envido,{player1:5,player2:20}),'raise-envido');
 assert.equal(first(33,envido,{player1:10,player2:27}),'raise-falta');
 // Each raise goes once: after a real envido only the falta is left (36 or more); after envido envido, no more envido.
 const real={type:'envido',caller:'player2',responder:'player1',called:'real',calls:['real'],stake:3};
 assert.equal(first(30,real),'yes');assert.equal(first(34,real),'yes');assert.equal(first(36,real),'raise-falta');
 const twice={...envido,calls:['envido','envido'],stake:4};
 assert.equal(first(30,twice),'yes');assert.equal(first(33,twice),'raise-real');
});
