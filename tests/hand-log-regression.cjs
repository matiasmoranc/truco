const {test}=require('node:test');const assert=require('node:assert/strict');
const {createReferee,newSession}=require('../functions/game-referee.cjs');
const duel=require('../functions/duel-bot.cjs');
const {SEATS,newTeamSession,createTeamReferee}=require('../functions/team-referee.cjs');
const teamBot=require('../functions/team-bot.cjs');
const {trackHands,handLogUpdates,HAND_LOG_DAYS}=require('../functions/hand-log.cjs');

function rng(seed){let s=Math.sin(seed)*1e4;return ()=>{s=Math.sin(s+1)*1e4;return s-Math.floor(s);};}
const text=c=>c.rank+c.suit;

test('Hand log: a 1 vs 1 game keeps every hand dealt, its cards, muestra and points, stored once',()=>{
 assert.equal(HAND_LOG_DAYS,7);
 const random=rng(3);let now=1000,track=null,record=null,saves=0;const dealt={};
 let s=newSession('ABCDE',{player1:{uid:'a',name:'Ana'},player2:{uid:'b',name:'Beto'}},20,{id:'m1',stake:0,pot:0,matchNumber:1},now);
 const match=()=>({id:'m1',code:'ABCDE',mode:'1v1',targetPoints:20,players:{player1:{uid:'a',name:'Ana'},player2:{uid:'b',name:'Beto'}},status:s.room.status==='complete'?'settled':'reserved',winner:null,session:s});
 // The cards really played, seen from the hands: the one missing from a player's hand after an action.
 const played={},inHand=x=>['player1','player2'].flatMap((p,i)=>(x.hands?.[p]||[]).map(c=>(i+1)+':'+text(c)));
 const see=()=>{
  if(s.room.muestra&&s.originals?.player1?.length===3)dealt[s.room.handNumber]??={muestra:text(s.room.muestra),p1:s.originals.player1.map(text),p2:s.originals.player2.map(text)};
  const r=trackHands(track,match(),Date.now());track=r.track;if(r.record){record=r.record;saves++;}
 };
 for(let step=0;step<8000&&s.room.status!=='complete';step++){
  see();const seat=['player1','player2'].find(p=>duel.mustAct(s,p));
  if(!seat){now+=1000;s=createReferee(s,{now}).advance();continue;}
  for(const c of duel.botCommands(s,seat,random)){const b=JSON.stringify(s);const was=inHand(s),n=s.room.handNumber;try{s=createReferee(s,{now}).action(seat,c);}catch{continue;}if(JSON.stringify(s)!==b){if(s.room.handNumber===n&&s.room.playedCount)(played[n]??=[]).push(...was.filter(x=>!inHand(s).includes(x)));break;}}
  now+=500;
 }
 see();see();
 assert.equal(s.room.status,'complete');assert.equal(saves,1,'stored once');
 assert.deepEqual(record.hands.map(h=>h.n),Object.keys(dealt).map(Number));
 for(const h of record.hands){assert.equal(h.muestra,dealt[h.n].muestra);assert.deepEqual(h.cards.player1,dealt[h.n].p1);assert.deepEqual(h.cards.player2,dealt[h.n].p2);assert.ok(h.result,'hand '+h.n+' has its points');}
 // The order of the cards: each one once, as it was played.
 let cards=0;for(const h of record.hands){assert.deepEqual((h.plays||[]).map(p=>p.slice(0,p.lastIndexOf(':'))),played[h.n]||[],'hand '+h.n);cards+=(h.plays||[]).length;for(const p of h.plays||[])assert.match(p,/^[12]:\d+[^\d:]+:[\d.]+$/);}
 assert.ok(cards>0);
 // The points of the hands add up to the final score (capped at the target).
 const sum={player1:0,player2:0};for(const h of record.hands)for(const e of h.result.entries)sum[e.player]+=e.points;
 assert.deepEqual({player1:Math.min(20,sum.player1),player2:Math.min(20,sum.player2)},s.room.scores);
 assert.ok(record.feed.some(f=>/reparte/.test(f.text)));
 const up=handLogUpdates({...record,endedAt:Date.parse('2026-12-20T12:00:00Z')});
 assert.ok(up['handLog/2026-12-20/m1']);assert.deepEqual(Object.keys(up).filter(k=>k.startsWith('handIndex')).sort(),['handIndex/2026-12-20/a/m1','handIndex/2026-12-20/b/m1']);
 // A new game on the same table starts a new record.
 const fresh=newSession('ABCDE',{player1:{uid:'a',name:'Ana'},player2:{uid:'b',name:'Beto'}},20,{id:'m2',stake:0,pot:0,matchNumber:2},now);
 const r=trackHands(track,{...match(),id:'m2',status:'reserved',session:fresh},Date.now());assert.equal(r.track.id,'m2');assert.equal(r.record,null);
});

test('Hand log: 2 vs 2 keeps the four hands; bots are not indexed; a table without a game stores nothing',()=>{
 const random=rng(5);let now=1000,track=null,record=null;
 const players={player1:{uid:'a',name:'A'},player2:{uid:'house_x',name:'Bot X'},player3:{uid:'c',name:'C'},player4:{uid:'d',name:'D'}};
 const played={},inHand=x=>SEATS.flatMap((p,i)=>(x.hands?.[p]||[]).map(c=>(i+1)+':'+text(c)));
 let s=newTeamSession('FGHJK',players,10,{id:'t1',stake:0,pot:0,matchNumber:1},now);
 for(let step=0;step<12000&&s.room.status!=='complete';step++){
  const r=trackHands(track,{id:'t1',code:'FGHJK',mode:'2v2',players,status:'reserved',session:s},Date.now());track=r.track;
  const seat=SEATS.find(p=>teamBot.mustAct(s,p));
  if(!seat){now+=1000;s=createTeamReferee(s,{now}).advance();continue;}
  for(const c of teamBot.botCommands(s,seat,random)){const b=JSON.stringify(s),was=inHand(s),n=s.room.handNumber,count=s.room.playedCount;try{s=createTeamReferee(s,{now}).action(seat,c);}catch{continue;}if(JSON.stringify(s)!==b){if(s.room.handNumber===n&&s.room.playedCount>count)(played[n]??=[]).push(...was.filter(x=>!inHand(s).includes(x)));break;}}
  now+=500;
 }
 record=trackHands(track,{id:'t1',code:'FGHJK',mode:'2v2',players,status:'settled',session:s},Date.now()).record;
 assert.ok(record&&record.hands.length>0);
 for(const h of record.hands)assert.deepEqual(Object.keys(h.cards).sort(),SEATS.slice().sort());
 assert.ok(record.hands.every(h=>h.result));
 for(const h of record.hands){const plays=(h.plays||[]).map(p=>p.split(':'));assert.equal(new Set(plays.map(p=>p[0]+p[1])).size,plays.length);for(const [seat,card] of plays)assert.ok(h.cards['player'+seat].includes(card));}
 // The order of the cards, as they were really played (the deck is shuffled each time, so a hand may end early).
 for(const h of record.hands)assert.deepEqual((h.plays||[]).map(p=>p.slice(0,p.lastIndexOf(':'))),played[h.n]||[],'hand '+h.n);
 assert.ok(Object.values(played).flat().length>0);
 const keys=Object.keys(handLogUpdates({...record,endedAt:Date.parse('2026-12-20T12:00:00Z')}));
 assert.ok(!keys.some(k=>k.includes('house_x')));assert.equal(keys.filter(k=>k.startsWith('handIndex')).length,3);
 assert.equal(trackHands(null,{id:'e',status:'refunded',players:{}},5).record,null);
});
