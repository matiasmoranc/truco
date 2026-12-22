'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {createTable,joinTable,tableOperation,publicTable,passwordHash}=require('../functions/table-service.cjs');
const referee=require('../functions/game-referee.cjs'),{newSession}=referee;
// Hands dealt after the first one never hold a flor here (it is sung automatically), so scores stay predictable.
function plainDeck(){const cards=[];for(const [suit,name] of [['♦','oro'],['♥','copa'],['♠','espada'],['♣','basto']])for(const rank of [1,2,3,4,5,6,7,10,11,12])cards.push({id:name+'-'+rank,rank,suit,red:['♦','♥'].includes(suit),label:String(rank)});
 const first=['oro-1','basto-3','copa-4','basto-7','oro-6','copa-12','espada-6'].map(id=>cards.find(c=>c.id===id));return [...first,...cards.filter(c=>!first.includes(c))];}
const createReferee=(session,options={})=>referee.createReferee(session,{deckFactory:plainDeck,...options});
const base=()=>({wallets:{a:{balance:12,locked:0,lastGrantAt:1},b:{balance:7,locked:0,lastGrantAt:1},c:{balance:12,locked:0,lastGrantAt:1}}});
const create=(ledger=base(),extra={})=>createTable(ledger,{code:'ABCDE',id:'game1',uid:'a',name:'Mati',stake:5,targetPoints:10,now:100,...extra});
const join=(ledger,extra={})=>joinTable(ledger,{code:'ABCDE',uid:'b',name:'Ricky',now:200,...extra});
const op=(ledger,uid,command,now=300,extra={})=>tableOperation(ledger,{code:'ABCDE',uid,command,now,requestId:'req-'+now,...extra});
test('Repeated public rematches survive Firebase null omission and preserve bystanders and receipts',()=>{
 const {validateAccounting}=require('../functions/accounting-guard.cjs');
 const {recordHistory}=require('../functions/history-service.cjs');
 let ledger=join(create(base(),{stake:1}));
 let now=1000;
 for(let round=0;round<5;round++){
  const id=ledger.tables.ABCDE,m=ledger.matches[id];
  Object.assign(m.session.room,{status:'complete',scores:{player1:10,player2:0},endReveal:{done:true}});
  ledger=op(ledger,'a',{kind:'tick'},now++);
  // RTDB drops null properties (including public-table secret).
  ledger=JSON.parse(JSON.stringify(ledger,(k,v)=>v===null?undefined:v));
  ledger=op(ledger,'a',{kind:'rematch',value:'request'},now++);
  const before=structuredClone(ledger);
  ledger=recordHistory(before,op(ledger,'b',{kind:'rematch',value:'accept'},now++),now);
  validateAccounting(before,ledger);
  assert.equal(ledger.matches[ledger.tables.ABCDE].secret,null);
  assert.deepEqual(ledger.wallets.c,base().wallets.c);
  assert.equal(Object.keys(ledger.matches).length,round+2);
  assert.equal(Object.values(ledger.wallets).reduce((n,w)=>n+w.balance+w.locked,0),31);
 }
});
function begin(ledger){assert.equal(ledger.matches.game1.session.room.status,'started');return ledger;}
const card=(suit,rank)=>({id:suit+'-'+rank,suit,rank,label:String(rank)});
function fixture(){const session=newSession('ABCDE',{player1:{uid:'a',name:'Mati'},player2:{uid:'b',name:'Ricky'}},10,{id:'game1',stake:1,matchNumber:1},100);Object.assign(session.room,{status:'started',turn:'player1',mano:'player1',muestra:card('♠',6),handNumber:1,deckCount:33,
 // The random first hand may have sung a flor automatically: this fixture starts from a clean hand.
 scores:{player1:0,player2:0},flors:{},florSettled:false,florCompared:false,florDeferred:null,envidoClosed:false,pendingBet:null,handScoreEntries:[],callNotice:null,feed:[]});session.hands={player1:[card('♦',1),card('♦',7),card('♣',3)],player2:[card('♥',1),card('♥',7),card('♣',2)]};session.originals=structuredClone(session.hands);session.truth={player1:28,player2:28};return session;}
test('Creator chooses a whole stake within balance; only that amount is reserved',()=>{const ledger=create();assert.deepEqual(ledger.wallets.a,{balance:7,locked:5,lastGrantAt:1});for(const stake of [-1,1.5,13,NaN])assert.throws(()=>create(base(),{stake}));assert.equal(base().wallets.a.balance,12);});
test('Rival contributes the same stake even with a different total balance; repeat join never debits again',()=>{const ledger=join(create());assert.equal(ledger.wallets.b.balance,2);assert.equal(ledger.wallets.b.locked,5);assert.deepEqual(join(ledger),ledger);assert.throws(()=>join(ledger,{uid:'c'}));});
test('Insufficient funds, existing reservation and wrong password do not charge the rival',()=>{const ledger=create(base(),{secret:passwordHash('clave')});assert.throws(()=>join(ledger,{password:'incorrecta'}));assert.equal(ledger.wallets.b.balance,7);const low=structuredClone(ledger);low.wallets.b.balance=4;assert.throws(()=>join(low,{password:'clave'}));const busy=structuredClone(ledger);busy.wallets.b.locked=1;assert.throws(()=>join(busy,{password:'clave'}));assert.equal(join(ledger,{password:'clave'}).wallets.b.locked,5);});
test('Public projection never contains the password, deck, truth or private hands',()=>{const ledger=join(create(base(),{secret:passwordHash('secret-password')}),{password:'secret-password'});const room=publicTable(ledger.matches.game1),json=JSON.stringify(room);assert.equal(room.creditMatch.hasPassword,true);for(const secret of ['secret-password','drawPool','originals','truth','"hands"','"secret"'])assert.ok(!json.includes(secret),secret);});
test('Cancel or expire a waiting table refunds exactly once; other users cannot cancel',()=>{const ledger=create();assert.throws(()=>op(ledger,'c',{kind:'cancel'}));const canceled=op(ledger,'a',{kind:'cancel'});assert.equal(canceled.wallets.a.balance,12);assert.equal(canceled.wallets.a.locked,0);assert.equal(op(canceled,'a',{kind:'cancel'},500).wallets.a.balance,12);const expired=op(ledger,'a',{kind:'tick'},600100);assert.equal(expired.wallets.a.balance,12);assert.equal(publicTable(expired.matches.game1).status,'closed');});
test('Joining starts immediately with unique cards and cannot be canceled as an opening draw',()=>{
 const live=join(create()),r=live.matches.game1.session.room;
 assert.equal(r.status,'started');assert.equal(r.dealer,'player2');assert.equal(r.turn,'player1');
 const s=live.matches.game1.session;assert.equal(new Set([...s.hands.player1,...s.hands.player2,r.muestra].map(c=>c.id)).size,7);
 assert.equal(r.openingDraw,null);assert.equal(s.drawPool,undefined);
 assert.throws(()=>op(live,'a',{kind:'cancel'},2500));
 assert.throws(()=>op(live,'a',{kind:'draw'},2500));
});

test('Server rejects forged cards, out-of-turn plays, wrong responder and outsiders',()=>{const s=fixture();assert.throws(()=>createReferee(s,{now:200}).action('player1',{kind:'play',cardId:'forged'}));assert.throws(()=>createReferee(s,{now:200}).action('player2',{kind:'play',cardId:s.hands.player2[0].id}));createReferee(s,{now:200}).action('player1',{kind:'call',value:'truco'});assert.throws(()=>createReferee(s,{now:201}).action('player1',{kind:'call',value:'yes'}));assert.throws(()=>op(join(create()),'c',{kind:'draw'}));});
test('Rejected truco preserves NO QUIERO for two seconds before the server redeals',()=>{const s=fixture();createReferee(s,{now:200}).action('player1',{kind:'call',value:'truco'});createReferee(s,{now:300}).action('player2',{kind:'call',value:'no'});assert.equal(s.room.scores.player1,0);createReferee(s,{now:2299}).advance();assert.equal(s.room.handNumber,1);createReferee(s,{now:2300}).advance();assert.equal(s.room.scores.player1,1);assert.equal(s.room.handNumber,2);});
test('A full server match pays the pot once; rematch reserves a new stake and close refunds no settled money',()=>{let ledger,now=3000;
 // Ricky goes to the deck every hand; a flor sung automatically for him could (very rarely) win him the match, so deal again then.
 for(let attempt=0;attempt<5&&ledger?.wallets.a.balance!==17;attempt++){ledger=begin(join(create()));for(let n=0;n<20&&ledger.matches.game1.status!=='settled';n++){const room=ledger.matches.game1.session.room;if(room.status==='started'&&!room.pendingNextHand&&!room.resolvingTrick)ledger=op(ledger,'b',{kind:'fold'},now);ledger=op(ledger,'a',{kind:'tick'},now+3000);if(ledger.matches.game1.session.room.status==='revealing')ledger=op(ledger,'a',{kind:'tick'},now+8000);now+=10000;}}
 assert.equal(ledger.matches.game1.status,'settled');assert.equal(ledger.wallets.a.balance,17);assert.equal(ledger.wallets.b.balance,2);assert.equal(ledger.wallets.a.locked,0);assert.equal(op(ledger,'a',{kind:'tick'},now).wallets.a.balance,17);
 const requested=op(ledger,'a',{kind:'rematch',value:'request'},now+1);assert.throws(()=>op(requested,'b',{kind:'rematch',value:'accept'},now+2));const funded=structuredClone(requested);funded.wallets.b.balance=5;const again=op(funded,'b',{kind:'rematch',value:'accept'},now+3);assert.equal(again.wallets.a.balance,12);assert.equal(again.wallets.b.balance,0);assert.equal(again.wallets.a.locked,5);assert.notEqual(again.tables.ABCDE,'game1');assert.equal(again.matches[again.tables.ABCDE].session.room.status,'started');assert.throws(()=>op(again,'a',{kind:'draw'},now+4,{expectedMatchId:'game1'}));
 const closed=op(ledger,'b',{kind:'cancel'},now+5);assert.equal(publicTable(closed.matches.game1).status,'closed');assert.equal(closed.wallets.a.balance,17);
});
test('A verified disconnection forfeits the match, while another match’s presence cannot forfeit it',()=>{const ledger=begin(join(create())),presence={player2:{uid:'b',matchNumber:1,online:false,disconnectedAt:15000}};const old=op(ledger,'a',{kind:'tick'},60500,{presence:{player2:{...presence.player2,matchNumber:2}}});assert.notEqual(old.matches.game1.status,'settled');const lost=op(ledger,'a',{kind:'tick'},60500,{presence});assert.equal(lost.matches.game1.winner,'a');assert.equal(lost.wallets.a.balance,17);});
test('Chat format is compatible with UI, moderation and silence are enforced and retry is idempotent',()=>{let ledger=join(create());ledger=op(ledger,'a',{kind:'chat',text:'¡Buena mano!'},300);assert.deepEqual(ledger.matches.game1.session.room.chatMessages['req-300'],{sender:'player1',text:'¡Buena mano!',at:300});assert.deepEqual(op(ledger,'a',{kind:'chat',text:'¡Buena mano!'},300),ledger);assert.throws(()=>op(ledger,'a',{kind:'chat',text:'SOS UN PELOTUDO'},350),/lenguaje ofensivo/);ledger=op(ledger,'b',{kind:'mute',value:true},400);assert.throws(()=>op(ledger,'a',{kind:'chat',text:'hola'},500));assert.throws(()=>op(ledger,'b',{kind:'chat',text:'x'.repeat(41)},600));});
test('Server: a tied envido is answered with son buenas, the mano wins, and truco waits for the envido and suspends truco until envido is answered',()=>{const s=fixture();createReferee(s,{now:200}).action('player1',{kind:'call',value:'truco'});createReferee(s,{now:300}).action('player2',{kind:'call',value:'envido'});assert.equal(s.room.pendingBet.suspendedBet.type,'truco');createReferee(s,{now:400}).action('player1',{kind:'call',value:'yes'});createReferee(s,{now:500}).action('player1',{kind:'declare',value:28});createReferee(s,{now:600}).action('player2',{kind:'declare',good:true});assert.equal(s.room.envidoAudit.winner,'player1');assert.equal(s.room.pendingBet.type,'truco');assert.match(s.room.callNotice?.call||s.room.feed[0].text,/BUENAS|buenas/);});
test('Two real rounds, including a tied second round, are resolved by the server',()=>{const s=fixture();s.hands.player1=[card('♠',1),card('♦',3),card('♣',6)];s.hands.player2=[card('♥',4),card('♥',3),card('♣',7)];s.originals=structuredClone(s.hands);let now=200;for(let round=0;round<2;round++){const first=s.room.turn,second=first==='player1'?'player2':'player1';createReferee(s,{now:now++}).action(first,{kind:'play',cardId:s.hands[first][0].id});createReferee(s,{now:now++}).action(second,{kind:'play',cardId:s.hands[second][0].id});createReferee(s,{now:now+3000}).advance();now+=4000;}assert.deepEqual(s.room.lastHandScore.totals,{player1:1,player2:0});assert.equal(s.room.lastHandScore.handNumber,1);assert.equal(s.room.handNumber,2);});
test('Falta envido checks real totals, reveals cards and ends the hand without truco points',()=>{const s=fixture();createReferee(s,{now:200}).action('player1',{kind:'call',value:'falta'});createReferee(s,{now:300}).action('player2',{kind:'call',value:'yes'});createReferee(s,{now:400}).action('player1',{kind:'declare',value:28});createReferee(s,{now:500}).action('player2',{kind:'declare',good:true});assert.equal(s.room.status,'started');assert.equal(s.room.turn,null);assert.match(s.room.pendingNextHand.id,/^envido:/);createReferee(s,{now:2000}).advance();assert.equal(s.room.status,'started');createReferee(s,{now:3600}).advance();assert.equal(s.room.scores.player1,10);assert.equal(s.room.status,'revealing');assert.equal(s.room.endReveal.groups.length,1);createReferee(s,{now:9000}).advance();assert.equal(s.room.status,'complete');assert.equal(s.room.endReveal.done,true);});
test('Real envido chain cannot accept flor responses and declined stakes reflect accepted calls',()=>{const s=fixture();createReferee(s,{now:200}).action('player1',{kind:'call',value:'envido'});assert.throws(()=>createReferee(s,{now:250}).action('player2',{kind:'call',value:'raise-conflor'}));createReferee(s,{now:300}).action('player2',{kind:'call',value:'raise-real'});assert.equal(s.room.pendingBet.stake,5);createReferee(s,{now:400}).action('player1',{kind:'call',value:'no'});assert.equal(s.room.scores.player2,2);assert.equal(s.room.pendingBet,null);});
test('Flor, con flor envido and contra flor al resto use the real three-card values',()=>{const s=fixture();s.hands={player1:[card('♠',2),card('♠',5),card('♥',6)],player2:[card('♥',3),card('♥',6),card('♥',7)]};s.originals=structuredClone(s.hands);createReferee(s,{now:200}).action('player1',{kind:'call',value:'flor'});createReferee(s,{now:300}).action('player2',{kind:'call',value:'raise-conflor'});assert.equal(s.room.pendingBet.stake,5);createReferee(s,{now:400}).action('player1',{kind:'call',value:'raise-faltaflor'});createReferee(s,{now:500}).action('player2',{kind:'call',value:'yes'});assert.equal(s.room.flors.player1,44);assert.equal(s.room.flors.player2,36);
 // Accepted: nothing is scored until the mano declares and the other answers.
 assert.equal(s.room.pendingBet.revealMode,true);assert.equal(s.room.pendingBet.revealTurn,'player1');assert.equal(s.room.scores.player1,0);
 assert.throws(()=>createReferee(s,{now:550}).action('player1',{kind:'declare',good:true}),/mano/);
 createReferee(s,{now:600}).action('player1',{kind:'declare',value:44});assert.equal(s.room.pendingBet.revealTurn,'player2');assert.equal(s.room.scores.player1,0);
 assert.throws(()=>createReferee(s,{now:650}).action('player2',{kind:'declare',value:36}),/son buenas/);
 createReferee(s,{now:700}).action('player2',{kind:'declare',good:true});
 // Points that end the match stop the hand: they are checked and scored when it closes.
 assert.equal(s.room.scores.player1,0);assert.equal(s.room.pendingNextHand.message,'Se verifican los puntos de la flor.');
 createReferee(s,{now:3800}).advance();
 assert.equal(s.room.scores.player1,10);assert.equal(s.room.status,'revealing');});
test('After con flor envido is accepted, a higher second flower declared after the mano wins',()=>{const s=fixture();s.hands={player1:[card('♥',3),card('♥',6),card('♥',7)],player2:[card('♠',2),card('♠',5),card('♥',6)]};s.originals=structuredClone(s.hands);
 createReferee(s,{now:200}).action('player1',{kind:'call',value:'flor'});createReferee(s,{now:300}).action('player2',{kind:'call',value:'raise-conflor'});createReferee(s,{now:400}).action('player1',{kind:'call',value:'yes'});
 assert.equal(s.room.pendingBet.revealTurn,'player1');createReferee(s,{now:500}).action('player1',{kind:'declare',value:36});
 createReferee(s,{now:600}).action('player2',{kind:'declare',value:44});
 // The flor is checked and scored when the hand ends.
 assert.equal(s.room.florAudit.winner,'player2');assert.equal(s.room.florAudit.stake,5);assert.equal(s.room.scores.player2,0);assert.equal(s.room.florCompared,true);assert.equal(s.room.pendingBet,null);});
test('A declined con flor envido shows the flower of who won the points, even if the other was higher',()=>{const s=fixture();
 // Real hand of 21/12 (muestra 10 de basto): the lower flower called con flor envido and the higher one did not want it.
 s.room.muestra=card('♣',10);s.hands={player1:[card('♥',4),card('♥',11),card('♣',12)],player2:[card('♦',2),card('♦',11),card('♣',5)]};s.originals=structuredClone(s.hands);
 createReferee(s,{now:200}).action('player1',{kind:'call',value:'flor'});createReferee(s,{now:300}).action('player2',{kind:'call',value:'raise-conflor'});createReferee(s,{now:400}).action('player1',{kind:'call',value:'no'});
 assert.equal(s.room.scores.player2,3);assert.equal(s.room.scores.player1,0);
 createReferee(s,{now:500}).action('player1',{kind:'fold'});createReferee(s,{now:6000}).advance();
 assert.equal(s.room.status,'revealing');assert.deepEqual(s.room.endReveal.groups.map(g=>g.player),['player2']);assert.equal(s.room.endReveal.groups[0].label,'Flor');});
test('Flor points can be declared wrong: the first who lied loses the flor and the hand when it ends, and is shown',()=>{const s=fixture();s.hands={player1:[card('♥',3),card('♥',6),card('♥',7)],player2:[card('♠',2),card('♠',5),card('♥',6)]};s.originals=structuredClone(s.hands);
 createReferee(s,{now:200}).action('player1',{kind:'call',value:'flor'});createReferee(s,{now:300}).action('player2',{kind:'call',value:'raise-conflor'});createReferee(s,{now:400}).action('player1',{kind:'call',value:'yes'});
 // The mano has 36 and says 40; the other must still say more to win, and says 41 (they have 44: wrong too, but second).
 createReferee(s,{now:500}).action('player1',{kind:'declare',value:40});
 assert.throws(()=>createReferee(s,{now:550}).action('player2',{kind:'declare',value:39}),/son buenas/);
 createReferee(s,{now:600}).action('player2',{kind:'declare',value:41});assert.equal(s.room.scores.player1,0);assert.equal(s.room.scores.player2,0);
 // The one who lied wins the hand by the deck, but loses it: as with the envido.
 createReferee(s,{now:700}).action('player2',{kind:'fold'});
 for(let t=800;t<9000&&s.room.status==='started';t+=500)createReferee(s,{now:t}).advance();
 assert.equal(s.room.scores.player2,5+1);assert.equal(s.room.scores.player1,0);
 const lie=s.room.endReveal.groups.find(g=>g.florLiar);assert.equal(lie.player,'player1');assert.equal(lie.label,'Dijo 40 y tenía 36');
 assert.ok(s.room.lastHandScore.entries.some(e=>/dijo mal los puntos de la flor: dijo 40 y tenía 36/.test(e.detail)));
 assert.ok(s.room.lastHandScore.entries.some(e=>e.player==='player2'&&e.points===1&&/Mati dijo mal los puntos de la flor\)/.test(e.detail)));});
test('A flower that does not beat the number the rival said can only answer son buenas',()=>{const s=fixture();s.hands={player1:[card('♥',3),card('♥',6),card('♥',7)],player2:[card('♠',2),card('♠',5),card('♥',6)]};s.originals=structuredClone(s.hands);
 createReferee(s,{now:200}).action('player1',{kind:'call',value:'flor'});createReferee(s,{now:300}).action('player2',{kind:'call',value:'raise-conflor'});createReferee(s,{now:400}).action('player1',{kind:'call',value:'yes'});
 // player2 has 44: after a 45 they cannot say 46.
 createReferee(s,{now:500}).action('player1',{kind:'declare',value:45});
 assert.throws(()=>createReferee(s,{now:600}).action('player2',{kind:'declare',value:46}),/son buenas/);
 createReferee(s,{now:700}).action('player2',{kind:'declare',good:true});assert.equal(s.room.florAudit.winner,'player1');});
test('Three server inactivity strikes end a match and do not leave the timer stuck',()=>{const s=fixture();s.room.timeoutCounts={player1:2};createReferee(s,{now:200}).advance();createReferee(s,{now:45200}).advance();assert.equal(s.room.status,'complete');assert.equal(s.room.matchResult.reason,'inactivity');assert.equal(s.room.scores.player2,10);assert.equal(s.room.turnClock,null);});

test('Leaving right after the second player joins, before both saw their cards, closes with no winner and gives the stakes back',()=>{
 const ledger=join(create()),ended=op(ledger,'a',{kind:'abandon'},300);
 assert.equal(ended.matches.game1.status,'refunded');assert.equal(ended.matches.game1.winner,undefined);
 assert.equal(ended.matches.game1.session.room.closeReason,'left-before-start');
 assert.equal(ended.wallets.a.balance,12);assert.equal(ended.wallets.b.balance,7);assert.equal(ended.wallets.a.locked,0);assert.equal(ended.wallets.b.locked,0);
 assert.deepEqual(op(ended,'a',{kind:'abandon'},400),ended);
 // Dropping out before seeing the cards is the same: nobody wins.
 const gone=op(join(create()),'a',{kind:'tick'},60500,{presence:{player2:{uid:'b',matchNumber:1,online:false,disconnectedAt:1000}}});
 assert.equal(gone.matches.game1.status,'refunded');assert.equal(gone.wallets.b.balance,7);
});

test('Abandoning an active match awards the rival the target and whole pot exactly once',()=>{
 const ledger=begin(join(create()));const ended=op(ledger,'a',{kind:'abandon'},15000);
 assert.equal(ended.matches.game1.status,'settled');assert.equal(ended.matches.game1.session.room.matchResult.winner,'player2');assert.equal(ended.matches.game1.session.room.scores.player2,10);
 assert.equal(ended.wallets.a.balance,7);assert.equal(ended.wallets.b.balance,12);assert.equal(ended.wallets.a.locked,0);assert.equal(ended.wallets.b.locked,0);
 assert.deepEqual(op(ended,'a',{kind:'abandon'},15100),ended);assert.throws(()=>op(ledger,'c',{kind:'abandon'}));
});

test('Leaving during winner evidence cannot reverse an already decided match',()=>{
 const ledger=begin(join(create()));const room=ledger.matches.game1.session.room;room.status='complete';room.scores={player1:10,player2:0};room.endReveal={done:true};room.matchResult={winner:'player1'};
 const ended=op(ledger,'a',{kind:'abandon'},2500);assert.equal(ended.matches.game1.winner,'a');assert.equal(ended.wallets.a.balance,17);
});

test('A rival flor is sung automatically before any envido: it pays three and the envido stays closed',()=>{
 const s=fixture();s.hands.player2=[card('♥',1),card('♥',3),card('♥',7)];s.originals=structuredClone(s.hands);
 // These cards were set by hand, so the first command sings it (a dealt hand sings it as it is dealt).
 createReferee(s,{now:200}).action('player1',{kind:'call',value:'envido'});
 // The flower waits a second, so the envido is seen first; then it is sung over it.
 assert.equal(s.room.pendingBet.type,'envido');assert.equal(s.room.pendingBet.florAt,1200);assert.equal(s.room.scores.player2,0);
 createReferee(s,{now:1100}).advance();assert.equal(s.room.pendingBet.type,'envido');
 createReferee(s,{now:1200}).advance();
 assert.equal(s.room.scores.player2,3);assert.equal(s.room.scores.player1,0);assert.equal(s.room.florSettled,true);assert.equal(s.room.envidoClosed,true);
 assert.equal(s.room.pendingBet,null);assert.equal(s.room.callNotice.from,'player2');assert.match(s.room.callNotice.spoken,/flor/i);
 assert.throws(()=>createReferee(s,{now:1300}).action('player1',{kind:'call',value:'envido'}),/envido/i);
 createReferee(s,{now:1400}).action('player1',{kind:'call',value:'truco'});assert.equal(s.room.pendingBet.type,'truco');
});

test('Incorrect envido declarations forfeit envido and accepted truco; first fault loses if both err',()=>{
 for(const [first,second,winner] of [[29,30,'player2'],[27,28,'player2'],[28,29,'player1']]){
  const s=fixture();
  createReferee(s,{now:200}).action('player1',{kind:'call',value:'envido'});
  createReferee(s,{now:300}).action('player2',{kind:'call',value:'yes'});s.room.trucoLevel=3;
  createReferee(s,{now:400}).action('player1',{kind:'declare',value:first});
  createReferee(s,{now:500}).action('player2',{kind:'declare',value:second});
  createReferee(s,{now:600}).action('player2',{kind:'fold'});
  createReferee(s,{now:3600}).advance();
  assert.equal(s.room.scores[winner],5);assert.equal(s.room.scores[winner==='player1'?'player2':'player1'],0);
  assert.equal(s.room.endReveal.groups[0].envidoAward.points,2);assert.equal(s.room.endReveal.groups[0].envidoAward.player,winner);
 }
});
test('Son buenas reveals only the player who declared a number',()=>{
 const s=fixture();createReferee(s,{now:200}).action('player1',{kind:'call',value:'envido'});
 createReferee(s,{now:300}).action('player2',{kind:'call',value:'yes'});
 createReferee(s,{now:400}).action('player1',{kind:'declare',value:28});
 createReferee(s,{now:500}).action('player2',{kind:'declare',good:true});
 createReferee(s,{now:600}).action('player2',{kind:'fold'});createReferee(s,{now:3600}).advance();
 assert.equal(s.room.endReveal.groups.length,1);assert.equal(s.room.endReveal.groups[0].player,'player1');
});

test('Incorrect falta envido forfeits the hand as well and caps the total at the match target',()=>{
 const s=fixture();
 createReferee(s,{now:200}).action('player1',{kind:'call',value:'falta'});
 createReferee(s,{now:300}).action('player2',{kind:'call',value:'yes'});s.room.trucoLevel=3;
 createReferee(s,{now:400}).action('player1',{kind:'declare',value:29});
 createReferee(s,{now:500}).action('player2',{kind:'declare',good:true});createReferee(s,{now:3600}).advance();
 assert.equal(s.room.scores.player1,0);assert.equal(s.room.scores.player2,10);
 assert.equal(s.room.endReveal.groups.length,1);assert.equal(s.room.endReveal.groups[0].player,'player1');
 assert.equal(s.room.endReveal.groups[0].envidoAward.player,'player2');
});

test('Early server fold with undeclared flor awards four once and reveals winner cards',()=>{
 for(const loser of ['player1','player2']){
  const s=fixture(),winner=loser==='player1'?'player2':'player1';
  s.hands[winner]=[card('♥',3),card('♥',6),card('♥',7)];s.originals=structuredClone(s.hands);
  createReferee(s,{now:200}).action(loser,{kind:'fold'});
  assert.equal(s.room.pendingNextHand.foldPoints,4);assert.equal(s.room.callNotice.spoken,'Flor');
  createReferee(s,{now:3200}).advance();
  assert.equal(s.room.scores[winner],4);assert.equal(s.room.status,'revealing');assert.equal(s.room.endReveal.groups[0].player,winner);assert.equal(s.room.endReveal.groups[0].cards.length,3);
  createReferee(s,{now:3201}).advance();assert.equal(s.room.scores[winner],4);
 }
});
test('Tables without stake need no wallets and never move credits, in 1 vs 1 and 2 vs 2',()=>{
 const empty={wallets:{},matches:{},tables:{}};
 let l=createTable(empty,{code:'FREEA',id:'f1',uid:'n1',name:'Nuevo',stake:0,targetPoints:10,now:100});
 l=joinTable(l,{code:'FREEA',uid:'n2',name:'Otro',now:200});
 assert.equal(l.matches.f1.status,'reserved');assert.deepEqual(l.wallets,{});
 const done=structuredClone(l),room=done.matches.f1.session.room;Object.assign(room,{status:'complete',scores:{...room.scores,player2:10},matchResult:{winner:'player2'},endReveal:{done:true}});
 const settled=tableOperation(done,{code:'FREEA',uid:'n1',command:{kind:'tick'},now:300});
 assert.equal(settled.matches.f1.status,'settled');assert.equal(settled.matches.f1.winner,'n2');assert.deepEqual(settled.wallets,{});
 // A rematch without stake starts without any reservation.
 let again=tableOperation(settled,{code:'FREEA',uid:'n1',command:{kind:'rematch',value:'request'},requestId:'r1',now:400});
 again=tableOperation(again,{code:'FREEA',uid:'n2',command:{kind:'rematch',value:'accept'},requestId:'r2',now:500});
 assert.equal(again.matches[again.tables.FREEA].status,'reserved');assert.deepEqual(again.wallets,{});
 // Waiting without a rival closes without touching anything.
 const idle=tableOperation(createTable(empty,{code:'FREEB',id:'f2',uid:'n1',name:'Nuevo',stake:0,targetPoints:20,now:0}),{code:'FREEB',uid:'n1',command:{kind:'tick'},now:700000});
 assert.equal(idle.matches.f2.status,'refunded');assert.deepEqual(idle.wallets,{});
 // 2 vs 2 without stake fills with bots and settles without wallets.
 let t=createTable(empty,{code:'FREEC',id:'f3',uid:'n1',name:'Nuevo',stake:0,targetPoints:10,mode:'2v2',now:0});
 for(const seat of ['player2','player3','player4'])t=tableOperation(t,{code:'FREEC',uid:'n1',command:{kind:'add-bot',seat},requestId:'b'+seat,now:10});
 assert.equal(t.matches.f3.status,'reserved');assert.deepEqual(t.wallets,{});
});
// Holding an unsung flower: no card until it is sung; the deck or the clock sing it first.
function florFixture(rivalFlor=false){const s=fixture();s.hands.player1=[card('♣',1),card('♣',4),card('♣',5)];if(rivalFlor)s.hands.player2=[card('♥',1),card('♥',7),card('♥',2)];s.originals=structuredClone(s.hands);return s;}
test('1v1: the mano flor is sung automatically and the pie with flor answers it before any card',()=>{
 const s=florFixture(true);
 createReferee(s,{now:200}).action('player1',{kind:'play',cardId:'♣-1'});
 assert.ok(s.room.flors.player1>0);assert.equal(s.room.flors.player2,undefined);assert.equal(s.hands.player1.length,3);
 assert.equal(s.room.pendingBet.type,'flor');assert.equal(s.room.pendingBet.responder,'player2');assert.equal(s.room.pendingBet.single,true);
 assert.throws(()=>createReferee(s,{now:300}).action('player1',{kind:'play',cardId:'♣-1'}));
 createReferee(s,{now:400}).action('player2',{kind:'call',value:'yes'});assert.ok(s.room.flors.player2>0);assert.equal(s.room.pendingBet.responder,'player1');
 createReferee(s,{now:500}).action('player1',{kind:'call',value:'yes'});assert.equal(s.room.florDeferred,3);assert.equal(s.room.pendingBet,null);
 assert.doesNotThrow(()=>createReferee(s,{now:600}).action('player1',{kind:'play',cardId:'♣-1'}));
});
// A flower of someone who goes to the deck before showing it does not count: it is not even sung.
test('1v1: going to the deck holding an unsung flor does not sing it nor score it',()=>{const s=florFixture();s.room.flors={};createReferee(s,{now:200}).action('player1',{kind:'fold'});assert.equal(s.room.callNotice.spoken,'Me voy al mazo');assert.equal(s.room.flors?.player1,undefined);createReferee(s,{now:3500}).advance();assert.equal(s.room.scores.player1,0);assert.equal(s.room.scores.player2,2);});
test('1v1: going to the deck with a flor against a rival flor gives the rival the flor and the hand',()=>{const s=florFixture(true);createReferee(s,{now:200}).action('player1',{kind:'fold'});createReferee(s,{now:3500}).advance();assert.equal(s.room.scores.player1,0);assert.equal(s.room.scores.player2,4);});
test('1v1: a flower sung on its holder turn still counts when time runs out, as going to the deck',()=>{const s=florFixture();createReferee(s,{now:200}).advance();assert.ok(s.room.flors.player1>0);assert.equal(s.room.scores.player1,3);createReferee(s,{now:46000}).advance();createReferee(s,{now:49500}).advance();assert.equal(s.room.scores.player1,3);assert.equal(s.room.scores.player2,1);});

test('A raise accepts the call it answers: going to the deck then gives that value',()=>{
 const s=fixture();
 createReferee(s,{now:200}).action('player1',{kind:'call',value:'truco'});
 createReferee(s,{now:300}).action('player2',{kind:'call',value:'raise'});
 assert.equal(s.room.trucoLevel,2);
 createReferee(s,{now:400}).action('player1',{kind:'fold'});createReferee(s,{now:3500}).advance();
 assert.equal(s.room.scores.player2,2);
 assert.ok(s.room.lastHandScore.entries.some(e=>e.player==='player2'&&e.points===2&&e.detail==='Mati se fue al mazo: 2 puntos del truco'));
});
test('Vale cuatro not wanted after retruco gives the 3 points of the retruco, in plain words',()=>{
 const s=fixture();
 createReferee(s,{now:200}).action('player1',{kind:'call',value:'truco'});
 createReferee(s,{now:300}).action('player2',{kind:'call',value:'raise'});
 createReferee(s,{now:400}).action('player1',{kind:'call',value:'raise'});
 assert.equal(s.room.trucoLevel,3);
 createReferee(s,{now:500}).action('player2',{kind:'call',value:'no'});createReferee(s,{now:3600}).advance();
 assert.equal(s.room.scores.player1,3);
 assert.ok(s.room.lastHandScore.entries.some(e=>e.player==='player1'&&e.detail==='3 puntos por vale cuatro no querido'));
});
test('An envido whose points reach the target stops the hand, shows the last call 3 seconds and then checks the cards',()=>{
 const s=fixture();s.room.scores={player1:9,player2:0};
 createReferee(s,{now:200}).action('player1',{kind:'call',value:'envido'});
 createReferee(s,{now:300}).action('player2',{kind:'call',value:'yes'});
 createReferee(s,{now:400}).action('player1',{kind:'declare',value:28});
 createReferee(s,{now:500}).action('player2',{kind:'declare',good:true});
 assert.equal(s.room.status,'started');assert.equal(s.room.turn,null);assert.equal(s.room.pendingBet,null);assert.match(s.room.pendingNextHand.id,/^envido:/);
 createReferee(s,{now:3600}).advance();
 assert.equal(s.room.scores.player1,10);assert.equal(s.room.status,'revealing');createReferee(s,{now:9000}).advance();assert.equal(s.room.status,'complete');
});
test('An envido that does not decide the match lets the hand go on',()=>{
 const s=fixture();
 createReferee(s,{now:200}).action('player1',{kind:'call',value:'envido'});
 createReferee(s,{now:300}).action('player2',{kind:'call',value:'yes'});
 createReferee(s,{now:400}).action('player1',{kind:'declare',value:28});
 createReferee(s,{now:500}).action('player2',{kind:'declare',good:true});
 assert.ok(!s.room.pendingNextHand);assert.equal(s.room.turn,'player1');assert.equal(s.room.status,'started');
});

test('A command that arrives after the clock ran out is dropped (no error) and the timeout costs what going to the deck costs',()=>{
 const s=fixture();createReferee(s,{now:100}).advance();
 assert.doesNotThrow(()=>createReferee(s,{now:100+45001}).action('player1',{kind:'call',value:'truco'}));
 createReferee(s,{now:100+48500}).advance();
 // Nothing was played or sung: as going to the deck before playing, 2 points.
 assert.equal(s.room.scores.player2,2);assert.equal(s.room.scores.player1,0);
 assert.notEqual(s.room.pendingBet?.type,'truco');
});

test('Running out of time with an envido open pays what going to the deck pays, with its own history line',()=>{
 const s=fixture();
 createReferee(s,{now:200}).action('player1',{kind:'call',value:'envido'});
 createReferee(s,{now:300}).action('player2',{kind:'call',value:'raise-real'});
 createReferee(s,{now:300+45001}).advance();createReferee(s,{now:300+48500}).advance();
 // Envido (2) was accepted by raising; the real envido is left unanswered: 2 points plus the hand.
 assert.equal(s.room.scores.player2,3);
 const lines=Object.values(s.room.handScoreHistory||{}).flatMap(h=>h.entries||[]).map(e=>e.detail);
 assert.ok(lines.includes('2 puntos por real envido no querido'),lines.join(' | '));
});

test('Envido rules: any number of envidos, then only real envidos, then the falta; never going down',()=>{
 const s=fixture();
 createReferee(s,{now:200}).action('player1',{kind:'call',value:'envido'});
 createReferee(s,{now:300}).action('player2',{kind:'call',value:'raise-envido'});
 createReferee(s,{now:400}).action('player1',{kind:'call',value:'raise-envido'});
 assert.deepEqual(s.room.pendingBet.calls,['envido','envido','envido']);assert.equal(s.room.pendingBet.stake,6);
 createReferee(s,{now:500}).action('player2',{kind:'call',value:'raise-real'});
 assert.equal(s.room.pendingBet.stake,9);
 // After a real envido only real envidos (or the falta) follow: an envido is ignored.
 createReferee(s,{now:600}).action('player1',{kind:'call',value:'raise-envido'});
 assert.equal(s.room.pendingBet.calls.length,4);
 createReferee(s,{now:650}).action('player1',{kind:'call',value:'raise-real'});
 assert.deepEqual(s.room.pendingBet.calls,['envido','envido','envido','real','real']);assert.equal(s.room.pendingBet.stake,10,'never more than what the leader needs (10 points)');
 createReferee(s,{now:700}).action('player2',{kind:'call',value:'no'});
 assert.equal(s.room.scores.player1,9,'no quiero pays the last accepted value');
 // One point from winning: only the falta envido can raise.
 const one=fixture();one.room.scores={player1:9,player2:3};
 createReferee(one,{now:200}).action('player1',{kind:'call',value:'envido'});
 for(const kind of ['envido','real'])createReferee(one,{now:300}).action('player2',{kind:'call',value:'raise-'+kind});
 assert.equal(one.room.pendingBet.calls.length,1);
 createReferee(one,{now:400}).action('player2',{kind:'call',value:'raise-falta'});
 assert.deepEqual(one.room.pendingBet.calls,['envido','falta']);
 // Two points from winning: only the envido, answered with quiero or no quiero.
 const two=fixture();two.room.scores={player1:8,player2:3};
 createReferee(two,{now:200}).action('player1',{kind:'call',value:'real'});
 assert.deepEqual(two.room.pendingBet.calls,['envido'],'a real envido is played as an envido');assert.equal(two.room.pendingBet.stake,2);
 for(const kind of ['envido','real','falta'])createReferee(two,{now:300}).action('player2',{kind:'call',value:'raise-'+kind});
 assert.deepEqual(two.room.pendingBet.calls,['envido'],'no raises');
 createReferee(two,{now:400}).action('player2',{kind:'call',value:'no'});
 assert.equal(two.room.scores.player1,9);
 for(const [calls,declined] of [[['envido'],1],[['envido','envido'],2],[['envido','real'],2],[['real'],1]]){
  const t=fixture();
  createReferee(t,{now:200}).action('player1',{kind:'call',value:calls[0]});
  calls.slice(1).forEach((kind,i)=>createReferee(t,{now:300+i}).action(i%2?'player1':'player2',{kind:'call',value:'raise-'+kind}));
  const answer=calls.length%2?'player2':'player1';
  createReferee(t,{now:400}).action(answer,{kind:'call',value:'no'});
  assert.equal(t.room.scores[answer==='player2'?'player1':'player2'],declined,calls.join('+'));
 }
});

test('Once a truco is accepted there is no envido; an unanswered truco still allows it',()=>{
 const s=fixture();
 createReferee(s,{now:200}).action('player1',{kind:'call',value:'truco'});
 createReferee(s,{now:300}).action('player2',{kind:'call',value:'envido'});
 assert.equal(s.room.pendingBet.type,'envido');
 const t=fixture();
 createReferee(t,{now:200}).action('player1',{kind:'call',value:'truco'});
 createReferee(t,{now:300}).action('player2',{kind:'call',value:'yes'});
 assert.throws(()=>createReferee(t,{now:400}).action('player1',{kind:'call',value:'envido'}));
 const u=fixture();
 createReferee(u,{now:200}).action('player1',{kind:'call',value:'truco'});
 createReferee(u,{now:300}).action('player2',{kind:'call',value:'raise'});
 assert.throws(()=>createReferee(u,{now:400}).action('player1',{kind:'call',value:'envido'}));
});

test('A name ending in "no" does not turn QUIERO into NO QUIERO (the call is read after the name)',()=>{
 const s=fixture();s.room.players.player2.name='Nonono';
 createReferee(s,{now:200}).action('player1',{kind:'call',value:'falta'});
 createReferee(s,{now:300}).action('player2',{kind:'call',value:'yes'});
 assert.equal(s.room.callNotice.spoken,'Quiero');assert.equal(s.room.pendingBet.revealMode,true);
 const d=fixture();d.room.players.player2.name='Nonono';
 createReferee(d,{now:200}).action('player1',{kind:'call',value:'falta'});
 createReferee(d,{now:300}).action('player2',{kind:'call',value:'no'});
 assert.equal(d.room.callNotice.spoken,'No quiero');assert.equal(d.room.pendingBet,null);
});
test('1v1: running out of time before playing costs what going to the deck costs, 4 when the rival holds a flower',()=>{
 const s=fixture();s.hands.player2=[card('♥',1),card('♥',7),card('♥',2)];s.originals=structuredClone(s.hands);
 createReferee(s,{now:100}).advance();createReferee(s,{now:100+45001}).advance();createReferee(s,{now:100+48500}).advance();
 assert.equal(s.room.scores.player2,4);assert.equal(s.room.scores.player1,0);assert.equal(s.room.timeoutCounts.player1,1);
});
test('1v1: a sung flower counts going to the deck and is shown when the hand ends',()=>{
 const s=florFixture();createReferee(s,{now:200}).advance();assert.equal(s.room.scores.player1,3);
 createReferee(s,{now:300}).action('player1',{kind:'fold'});createReferee(s,{now:3500}).advance();
 assert.equal(s.room.scores.player1,3);assert.equal(s.room.scores.player2,1);
 assert.equal(s.room.status,'revealing');assert.deepEqual(s.room.endReveal.groups.map(g=>g.player),['player1']);
});
test('1v1: going to the deck during a con flor envido, the one who stays wins it and only their flower is shown',()=>{
 const s=florFixture(true);createReferee(s,{now:200}).action('player1',{kind:'play',cardId:'♣-1'});
 createReferee(s,{now:300}).action('player2',{kind:'call',value:'raise-conflor'});
 createReferee(s,{now:400}).action('player1',{kind:'fold'});createReferee(s,{now:3600}).advance();
 assert.ok(s.room.scores.player2>=4);assert.equal(s.room.scores.player1,0);
 assert.deepEqual(s.room.endReveal.groups.filter(g=>/Flor/.test(g.label)).map(g=>g.player),['player2']);
});
test('1v1: flor against flor is compared even if one goes to the deck; only the winning flower is shown',()=>{
 const s=florFixture(true);createReferee(s,{now:200}).action('player1',{kind:'play',cardId:'♣-1'});
 createReferee(s,{now:300}).action('player2',{kind:'call',value:'yes'});assert.ok(s.room.flors.player1>0&&s.room.flors.player2>0);
 const best=s.room.flors.player1>=s.room.flors.player2?'player1':'player2';
 createReferee(s,{now:400}).action('player1',{kind:'fold'});createReferee(s,{now:3600}).advance();
 const flor=s.room.endReveal.groups.filter(g=>/Flor/.test(g.label));assert.deepEqual(flor.map(g=>g.player),[best]);
 assert.ok(s.room.lastHandScore.entries.some(e=>e.player===best&&/flor/.test(e.detail)));
});

test('Two friends: the first turn clock starts when their notebook leaves (6 s) and nobody plays before',()=>{
 let l=join(create(),{friends:true});
 let m=l.matches.game1,r=m.session.room;
 assert.equal(m.friends,true);assert.equal(r.introUntil,6200);
 assert.equal(r.turnClock.startedAt,6200);
 const turn=r.turn,uid=turn==='player1'?'a':'b',card=m.session.hands[turn][0].id;
 assert.throws(()=>op(l,uid,{kind:'play',cardId:card},3000),/Esperá un momento/);
 // The clock has not run during the notebook: at 6200+44000 the turn is still there.
 l=op(l,uid,{kind:'tick'},6200+44000);assert.equal(l.matches.game1.session.room.status,'started');
 // (With a random deal a flower may be sung when the notebook leaves; then the hand goes on from there.)
 const after=l.matches.game1.session.room;assert.equal(after.turnTimeout??null,null);
 if(after.turn===turn&&!after.pendingBet){l=op(l,uid,{kind:'play',cardId:card},6200+44100);assert.equal(l.matches.game1.session.room.playedCount,1);}
});
test('Not friends: no notebook and the turn clock starts at once',()=>{
 const r=join(create()).matches.game1.session.room;
 assert.equal(r.introUntil,undefined);assert.equal(r.turnClock.startedAt,200);
});

test('A flor that wins the match shows "Flor" for 3 seconds before the flower and the end',()=>{
 const s=fixture();s.hands={player1:[card('♥',3),card('♥',6),card('♥',7)],player2:[card('♦',1),card('♦',4),card('♣',5)]};s.originals=structuredClone(s.hands);
 s.room.scores={player1:8,player2:0};
 createReferee(s,{now:200}).action('player1',{kind:'call',value:'flor'});
 assert.equal(s.room.status,'started');assert.match(s.room.pendingNextHand.id,/^flor:/);assert.equal(s.room.scores.player1,8);
 assert.ok(!s.room.endReveal);
 createReferee(s,{now:2000}).advance();assert.equal(s.room.status,'started');assert.equal(s.room.scores.player1,8);
 createReferee(s,{now:3300}).advance();
 assert.equal(s.room.status,'revealing');assert.equal(s.room.scores.player1,10);assert.equal(s.room.endReveal.groups[0].label,'Flor');
 createReferee(s,{now:9000}).advance();assert.equal(s.room.status,'complete');
 // Far from the end, the flower scores at once and play goes on.
 const t=fixture();t.hands={player1:[card('♥',3),card('♥',6),card('♥',7)],player2:[card('♦',1),card('♦',4),card('♣',5)]};t.originals=structuredClone(t.hands);
 createReferee(t,{now:200}).action('player1',{kind:'call',value:'flor'});
 assert.equal(t.room.scores.player1,3);assert.equal(t.room.pendingNextHand??null,null);assert.equal(t.room.turn,'player1');
});
test('1v1: whoever defended a flor with FLOR can only say quiero or no quiero to the con flor envido that follows',()=>{
 const s=florFixture(true);
 createReferee(s,{now:200}).action('player1',{kind:'play',cardId:'♣-1'});
 createReferee(s,{now:400}).action('player2',{kind:'call',value:'yes'});
 createReferee(s,{now:500}).action('player1',{kind:'call',value:'raise-conflor'});
 assert.equal(s.room.pendingBet.called,'conflor');assert.equal(s.room.pendingBet.responder,'player2');assert.equal(s.room.pendingBet.defended,true);
 // Going up is not an answer for them: the call stays as it was.
 try{createReferee(s,{now:600}).action('player2',{kind:'call',value:'raise-faltaflor'});}catch{}
 assert.equal(s.room.pendingBet.called,'conflor');assert.equal(s.room.pendingBet.responder,'player2');
 createReferee(s,{now:700}).action('player2',{kind:'call',value:'no'});assert.equal(s.room.scores.player1,3);
});
test('1v1: attacking a flor with con flor envido still lets the first flor go up to contra flor al resto',()=>{
 const s=florFixture(true);
 createReferee(s,{now:200}).action('player1',{kind:'play',cardId:'♣-1'});
 createReferee(s,{now:400}).action('player2',{kind:'call',value:'raise-conflor'});
 assert.equal(s.room.pendingBet.responder,'player1');assert.ok(!s.room.pendingBet.defended);
 createReferee(s,{now:500}).action('player1',{kind:'call',value:'raise-faltaflor'});
 assert.equal(s.room.pendingBet.called,'falta');assert.equal(s.room.pendingBet.responder,'player2');
});

test('A flor dealt that opens the flor bet does not count as cards seen: leaving at once gives the stakes back',()=>{
 const {cardsSeen}=require('../functions/cards-seen.cjs');
 const room={status:'started',handNumber:1,playedCount:0,trucoLevel:1,envidoClosed:true,flors:{player1:27},createdAt:100,turnClock:{startedAt:200},
  pendingBet:{type:'flor',called:'flor',single:true,caller:'player1',responder:'player2',stake:3,accepted:0}};
 assert.equal(cardsSeen(room,300),false);
 assert.equal(cardsSeen({...room,pendingBet:{type:'truco',caller:'player1',responder:'player2'}},300),true);
});
test('Whoever calls and goes to the deck before the answer gives the rival those points as if accepted and won',()=>{
 // Truco, retruco and vale cuatro.
 let s=fixture();createReferee(s,{now:200}).action('player1',{kind:'call',value:'truco'});
 createReferee(s,{now:300}).action('player1',{kind:'fold'});createReferee(s,{now:3400}).advance();
 assert.equal(s.room.scores.player2,2);assert.ok(s.room.lastHandScore.entries.some(e=>e.player==='player2'&&e.points===2&&/del truco/.test(e.detail)));
 s=fixture();createReferee(s,{now:200}).action('player1',{kind:'call',value:'truco'});createReferee(s,{now:300}).action('player2',{kind:'call',value:'raise'});
 createReferee(s,{now:400}).action('player1',{kind:'call',value:'raise'});assert.equal(s.room.pendingBet.stake,4);
 createReferee(s,{now:500}).action('player1',{kind:'fold'});createReferee(s,{now:3600}).advance();assert.equal(s.room.scores.player2,4);
 // Envido, real envido and falta envido: the stake, plus the hand.
 s=fixture();createReferee(s,{now:200}).action('player1',{kind:'call',value:'real'});
 createReferee(s,{now:300}).action('player1',{kind:'fold'});createReferee(s,{now:3400}).advance();
 assert.equal(s.room.scores.player2,3+1);assert.ok(s.room.lastHandScore.entries.some(e=>e.player==='player2'&&e.points===3&&/sin esperar la respuesta/.test(e.detail)));
 s=fixture();s.room.scores={player1:0,player2:2};createReferee(s,{now:200}).action('player1',{kind:'call',value:'falta'});
 createReferee(s,{now:300}).action('player1',{kind:'fold'});createReferee(s,{now:3400}).advance();assert.equal(s.room.scores.player2,10);
 // Going to the deck instead of answering is still a no quiero.
 s=fixture();createReferee(s,{now:200}).action('player1',{kind:'call',value:'real'});
 createReferee(s,{now:300}).action('player2',{kind:'fold'});createReferee(s,{now:3400}).advance();assert.equal(s.room.scores.player1,1+1);
});
