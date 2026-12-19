const {test}=require('node:test');const assert=require('node:assert/strict');
const {createTable,joinTable,tableOperation,publicTable,privateTableHand}=require('../functions/table-service.cjs');
const {SEATS,team,newTeamSession,createTeamReferee,settledTricks}=require('../functions/team-referee.cjs');
const {flower,florValue}=require('../functions/team-referee.cjs');
const {validateAccounting}=require('../functions/accounting-guard.cjs');const {recordHistory}=require('../functions/history-service.cjs');const {personalHistory,reservationAlerts}=require('../functions/player-service.cjs');
const base=()=>({wallets:Object.fromEntries(['a','b','c','d','e'].map(uid=>[uid,{balance:10,locked:0}]))});
const make=()=>createTable(base(),{code:'ABCDE',id:'m1',uid:'a',name:'A',mode:'2v2',stake:2,targetPoints:10,now:100});
const join=(l,uid,now=200)=>joinTable(l,{code:'ABCDE',uid,name:uid.toUpperCase(),now});
const full=()=>['b','c','d'].reduce((l,uid)=>join(l,uid),make());
// A flower is sung by itself when its holder's turn comes: a test asking to sing one already sung goes on.
const sungAlready=(l,uid,command)=>{if(command?.kind!=='call'||command.value!=='flor')return false;const r=l.matches?.m1?.session?.room,p=Object.keys(r?.players||{}).find(q=>r.players[q]?.uid===uid);return !!(p&&r.flors?.[p]!=null);};
const act=(l,uid,command,now=1000,requestId='r'+now+uid+command.kind)=>sungAlready(l,uid,command)?l:tableOperation(l,{code:'ABCDE',uid,command,now,requestId,expectedMatchId:l.tables.ABCDE});
function databaseRoundTrip(value){if(value===null)return undefined;if(Array.isArray(value)){if(!value.length)return undefined;return value.map(databaseRoundTrip);}if(value&&typeof value==='object'){const entries=Object.entries(value).map(([k,v])=>[k,databaseRoundTrip(v)]).filter(([,v])=>v!==undefined);return entries.length?Object.fromEntries(entries):undefined;}return value;}
// Each flower holder declares in turn from the mano: their real points if they beat the best so far, else son buenas.
function declareFlowers(l,now){for(let i=0;i<4;i++){const s=l.matches.m1.session,b=s.room.pendingBet;if(!b?.revealMode||b.type!=='flor')break;const p=b.revealTurn,v=florValue(s.originals[p],s.room.muestra),best=Math.max(-1,...Object.values(b.reveals||{}));l=act(l,s.room.players[p].uid,v>best?{kind:'declare',value:v}:{kind:'declare',good:true},now+i);}return l;}
// Lets every pending flower be sung (each one a moment after the previous): the table waits until then.
// Declared flowers are scored when the hand ends: one team goes to the deck (1 point of the hand to the other).
function closeHand(l,uids,now){for(const [i,uid] of uids.entries())l=act(l,uid,{kind:'fold'},now+i);return act(l,'a',{kind:'tick'},now+3100,'close'+now);}
function waitFlors(l,now=1000){for(let i=0;i<4;i++){const f=l.matches.m1.session.room.florFollow;if(!f)break;now=Math.max(now,f.at);l=act(l,'a',{kind:'tick'},now,'wf'+i+'-'+now);}return l;}
const card=(suit,rank)=>({id:({'♦':'oro','♥':'copa','♠':'espada','♣':'basto'})[suit]+'-'+rank,suit,rank,label:String(rank)});
function started(){const l=full(),s=l.matches.m1.session;Object.assign(s.room,{status:'started',mano:'player1',dealer:'player4',turn:'player1',handNumber:1,muestra:card('♦',6),playedBy:{},folded:{},envidoClosed:true,
 // The random first hand may have sung a flor automatically: these cards start from a clean hand.
 scores:{player1:0,player2:0},florFollow:null,flors:{},florClosed:false,florSettled:false,florDeferred:null,florWinner:null,florCompared:false,pendingBet:null,callNotice:null,handScoreEntries:[],firstToTarget:null,envidoAudit:null,trucoLevel:1,lastTrucoTeam:null,tricks:[],trickCards:[],playedCount:0,feed:[]});s.hands={player1:[card('♠',1),card('♥',4),card('♣',6)],player2:[card('♣',1),card('♠',4),card('♥',6)],player3:[card('♣',3),card('♥',1),card('♠',6)],player4:[card('♠',3),card('♣',4),card('♥',7)]};s.originals=structuredClone(s.hands);s.truth={player1:6,player2:6,player3:6,player4:7};s.room.pendingNextHand=undefined;return l;}
test('A flower is sung by itself on its holder turn, and going to the deck off turn does not sing it',()=>{
 let l=started(),s=l.matches.m1.session;
 s.room.envidoClosed=false;
 s.hands.player1=[card('♦',2),card('♠',7),card('♠',1)];
 s.originals.player1=structuredClone(s.hands.player1);
 l=act(l,'a',{kind:'play',cardId:'espada-7'},1000);
 let r=l.matches.m1.session.room;assert.equal(r.flors.player1,true);assert.equal(r.scores.player1,3);assert.equal(r.trickCards.length,1);
 l=started();s=l.matches.m1.session;s.room.envidoClosed=false;
 s.hands.player2=[card('♣',4),card('♣',5),card('♣',7)];s.originals.player2=structuredClone(s.hands.player2);
 l=act(l,'b',{kind:'fold'},1001);r=l.matches.m1.session.room;
 // A flower of someone who goes to the deck before showing it does not count.
 assert.equal(r.flors.player2,undefined);assert.equal(r.folded.player2,true);assert.equal(r.scores.player2,0);
 assert.equal(r.callNotice.text,'Me voy al mazo');
});
test('2v2 reserves each participant once, starts only with four and hides private hands',()=>{let l=make();l=join(l,'b');l=join(l,'c');assert.equal(l.matches.m1.status,'waiting');assert.equal(publicTable(l.matches.m1).mode,'2v2');assert.equal(publicTable(l.matches.m1).creditMatch.pot,8);assert.deepEqual(reservationAlerts(l,500),[]);assert.deepEqual(join(l,'b'),l);l=join(l,'d');assert.equal(l.matches.m1.status,'reserved');for(const uid of ['a','b','c','d'])assert.deepEqual(l.wallets[uid],{balance:8,locked:2});const pub=publicTable(l.matches.m1);assert.equal(pub.originals,undefined);assert.equal(pub.hands,undefined);assert.throws(()=>join(l,'e'));assert.equal(base().wallets.e.balance,10);validateAccounting(base(),recordHistory(base(),l,500));});
test('Canceled and expired partial 2v2 tables refund ALL seated players once',()=>{for(const n of [1,2,3]){let l=make();for(const uid of ['b','c'].slice(0,n-1))l=join(l,uid);const expired=act(l,'a',{kind:'tick'},700000);for(const uid of ['a','b','c'].slice(0,n))assert.deepEqual(expired.wallets[uid],{balance:10,locked:0});assert.equal(expired.matches.m1.status,'refunded');assert.deepEqual(act(expired,'a',{kind:'cancel'},700001),act(expired,'a',{kind:'cancel'},700001));}});
test('Four-player turns advance and a teammate can win the second trick for the team',()=>{let l=started();for(const [uid,id] of [['a','espada-1'],['b','basto-1'],['c','copa-1'],['d','basto-4']])l=act(l,uid,{kind:'play',cardId:id},1000);assert.equal(l.matches.m1.session.room.tricks[0].winner,'player1');l=act(l,'a',{kind:'tick'},4000);assert.equal(l.matches.m1.session.room.turn,'player1');for(const [uid,id] of [['a','copa-4'],['b','espada-4'],['c','basto-3'],['d','copa-7']])l=act(l,uid,{kind:'play',cardId:id},4100);l=act(l,'a',{kind:'tick'},7000);assert.equal(l.matches.m1.session.room.scores.player1,1);assert.equal(l.matches.m1.session.room.status,'revealing');});
test('Pardas use team results and the first winning trick',()=>{assert.equal(settledTricks([{winner:null},{winner:'player2'}],'player1'),'player2');assert.equal(settledTricks([{winner:'player1'},{winner:null}],'player2'),'player1');assert.equal(settledTricks([{winner:'player1'},{winner:'player2'},{winner:null}],'player4'),'player1');assert.equal(settledTricks([{winner:null},{winner:null},{winner:null}],'player4'),'player2');});
test('Individual fold leaves teammate playing; both folds end the hand',()=>{let l=started();l=act(l,'a',{kind:'fold'},1000);assert.equal(l.matches.m1.session.room.pendingNextHand,undefined);assert.equal(l.matches.m1.session.room.turn,'player2');l=act(l,'c',{kind:'fold'},1001);assert.equal(l.matches.m1.session.room.pendingNextHand.winner,'player2');l=act(l,'b',{kind:'tick'},4100);assert.equal(l.matches.m1.session.room.scores.player2,1);});
test('The opposing pie answers calls; its teammate cannot answer or raise instead',()=>{
 let l=started();l=act(l,'a',{kind:'call',value:'truco'},1000);
 assert.equal(l.matches.m1.session.room.pendingBet.responder,'player4');
 assert.throws(()=>act(l,'b',{kind:'call',value:'yes'},1001));
 assert.throws(()=>act(l,'b',{kind:'call',value:'raise'},1001));
 l=act(l,'d',{kind:'call',value:'raise'},1002);
 assert.equal(l.matches.m1.session.room.pendingBet.responder,'player3');
 l=act(l,'c',{kind:'call',value:'yes'},1003);
 assert.equal(l.matches.m1.session.room.trucoLevel,3);
});

test('Abandonment pays both winners equally once, conserves supply and records their histories',()=>{let l=started();l=act(l,'b',{kind:'abandon'},1000);assert.equal(l.matches.m1.status,'settled');assert.deepEqual(l.matches.m1.winners,['a','c']);assert.equal(l.wallets.a.balance,12);assert.equal(l.wallets.c.balance,12);assert.equal(l.wallets.b.balance,8);assert.equal(l.wallets.d.balance,8);assert.equal(Object.values(l.wallets).reduce((n,w)=>n+w.balance+w.locked,0),50);assert.deepEqual(act(l,'b',{kind:'abandon'},1000),l);assert.equal(personalHistory(l,'c').matches[0].delta,2);assert.equal(personalHistory(l,'d').matches[0].delta,-2);validateAccounting(base(),recordHistory(base(),l,1000));});
test('All four rematch votes are required; balances reserve atomically and old requests cannot debit twice',()=>{let l=act(started(),'b',{kind:'abandon'},1000);for(const uid of ['a','b','c'])l=act(l,uid,{kind:'rematch',value:'request'},2000+uid.charCodeAt(0));assert.equal(l.tables.ABCDE,'m1');l=act(l,'d',{kind:'rematch',value:'accept'},2100);assert.notEqual(l.tables.ABCDE,'m1');const m=l.matches[l.tables.ABCDE];assert.equal(m.session.room.status,'started');for(const uid of ['a','b','c','d'])assert.equal(l.wallets[uid].locked,2);assert.throws(()=>tableOperation(l,{code:'ABCDE',uid:'a',command:{kind:'rematch',value:'accept'},expectedMatchId:'m1',now:2200}));});
test('The fourth player starts the deal directly without drawing cards',()=>{
 const s=full().matches.m1.session;
 assert.equal(s.room.status,'started');assert.equal(s.room.dealer,'player4');assert.equal(s.room.turn,'player1');
 assert.equal(s.room.handNumber,1);assert.equal(s.room.openingDraw,null);assert.equal(s.drawPool,undefined);
 assert.equal(new Set([...Object.values(s.hands).flat(),s.room.muestra].map(c=>c.id)).size,13);
});

test('Firebase round-trips preserve directly dealt hands and dealer rotation',()=>{
 // A deal without flowers, so folding is never held by a flor being sung.
 let l;do l=databaseRoundTrip(full());while(SEATS.some(p=>flower(l.matches.m1.session.hands[p],l.matches.m1.session.room.muestra)));const s=l.matches.m1.session;assert.equal(s.room.status,'started');
 // A flower sung on the deal may hold the table a moment for the partner's.
 const at=Math.max(3100,l.matches.m1.session.room.florFollow?.at||0);
 for(const p of ['player1','player3'])l=databaseRoundTrip(act(l,l.matches.m1.players[p].uid,{kind:'fold'},at));
 l=databaseRoundTrip(act(l,'b',{kind:'tick'},6200));l=databaseRoundTrip(act(l,'b',{kind:'tick'},13000));
 assert.equal(l.matches.m1.session.room.handNumber,2);assert.equal(l.matches.m1.session.room.dealer,'player1');
});

test('Envido compares all four individual totals and ties prefer the earlier player',()=>{let l=started(),r=l.matches.m1.session.room;r.envidoClosed=false;l=act(l,'a',{kind:'call',value:'envido'},1000);l=act(l,'d',{kind:'call',value:'yes'},1001);for(const [uid,value] of [['a',6],['b',6],['d',7],['c',6]])l=act(l,uid,{kind:'declare',value},1002+uid.charCodeAt(0));r=l.matches.m1.session.room;assert.equal(r.envidoAudit.winner,'player4');assert.equal(r.scores.player2,0);assert.equal(r.turn,'player1');assert.equal(r.pendingBet,null);assert.throws(()=>act(l,'a',{kind:'declare',value:38},1100));});
test('Each teammate sings their own flower and the team scores six; opponents use the strongest individual flower',()=>{let l=started(),s=l.matches.m1.session;s.room.envidoClosed=false;s.hands.player1=[card('♦',2),card('♠',7),card('♠',1)];s.originals.player1=s.hands.player1;s.hands.player3=[card('♦',4),card('♣',5),card('♣',7)];s.originals.player3=s.hands.player3;l=act(l,'a',{kind:'tick'},1000);assert.equal(l.matches.m1.session.room.scores.player1,3);assert.equal(l.matches.m1.session.room.flors.player3,undefined);
 // The partner's flower follows by itself a moment later.
 l=act(l,'b',{kind:'tick'},1999);assert.equal(l.matches.m1.session.room.flors.player3,undefined);l=act(l,'b',{kind:'tick'},2000);assert.equal(l.matches.m1.session.room.flors.player3,true);assert.equal(l.matches.m1.session.room.scores.player1,6);assert.equal(l.matches.m1.session.room.envidoClosed,true);
 l=started();s=l.matches.m1.session;s.hands.player1=[card('♦',2),card('♦',4),card('♦',5)];s.originals.player1=s.hands.player1;s.hands.player2=[card('♣',4),card('♣',5),card('♣',7)];s.originals.player2=s.hands.player2;l=act(l,'a',{kind:'call',value:'flor'},1000);l=waitFlors(l);assert.equal(l.matches.m1.session.room.flors.player2,undefined);assert.equal(l.matches.m1.session.room.pendingBet.responder,'player2');l=act(l,'b',{kind:'call',value:'raise-conflor'},3001);assert.equal(l.matches.m1.session.room.flors.player2,true);assert.equal(l.matches.m1.session.room.pendingBet.responder,'player1');l=act(l,'a',{kind:'call',value:'yes'},3002);assert.equal(l.matches.m1.session.room.pendingBet.revealMode,true);assert.equal(l.matches.m1.session.room.scores.player1,0);
 l=declareFlowers(l,3003);assert.equal(l.matches.m1.session.room.scores.player1,0);assert.equal(l.matches.m1.session.room.florCompared,true);
 l=closeHand(l,['b','d'],3100);assert.equal(l.matches.m1.session.room.scores.player1,5+1);});
test('A normal complete 2v2 game pays exactly once without abandoning',()=>{let l=started(),now=1000;for(let i=0;i<12&&l.matches.m1.status!=='settled';i++){const wait=l.matches.m1.session.room.florFollow?.at;if(wait>now)now=wait;for(const [uid,t] of [['b',now],['d',now+1]]){if(l.matches.m1.session.room.status!=='started')break;l=databaseRoundTrip(act(l,uid,{kind:'fold'},t));}l=databaseRoundTrip(act(l,'a',{kind:'tick'},now+3100));l=databaseRoundTrip(act(l,'a',{kind:'tick'},now+9000));now+=10000;}assert.equal(l.matches.m1.status,'settled');
 // Usually team 1; team 2 can get there first when its flor, sung on the way to the deck, is counted before the hand.
 const firstTeam=l.matches.m1.session.room.matchResult.winner==='player1',pair=firstTeam?['a','c']:['b','d'];assert.deepEqual(l.matches.m1.winners,pair);assert.equal(l.wallets[pair[1]].balance,12);assert.deepEqual(reservationAlerts(l,now),[]);assert.equal(Object.values(l.wallets).reduce((n,w)=>n+w.balance+w.locked,0),50);});
test('A wrong Envido declaration is audited and awards the other team both envido and hand',()=>{let l=started();l.matches.m1.session.room.envidoClosed=false;l=act(l,'a',{kind:'call',value:'envido'},1000);l=act(l,'d',{kind:'call',value:'yes'},1001);for(const [uid,value] of [['a',37],['b',6],['d',7]])l=act(l,uid,{kind:'declare',value},1100+uid.charCodeAt(0));l=act(l,'b',{kind:'fold'},1300);l=act(l,'d',{kind:'fold'},1301);l=act(l,'a',{kind:'tick'},4500);assert.equal(l.matches.m1.session.room.scores.player1,0);assert.equal(l.matches.m1.session.room.scores.player2,3);});
test('Disconnecting player3 loses for their team and does not leave credits reserved',()=>{let l=started();const presence={player3:{uid:'c',matchNumber:1,online:false,disconnectedAt:1000}};l=tableOperation(l,{code:'ABCDE',uid:'a',command:{kind:'tick'},presence,now:47000});assert.equal(l.matches.m1.status,'settled');assert.deepEqual(l.matches.m1.winners,['b','d']);assert.equal(l.wallets.c.locked,0);});
test('Folding while declaring Envido transfers the card turn and declarations continue',()=>{let l=started();l.matches.m1.session.room.envidoClosed=false;l=act(l,'a',{kind:'call',value:'envido'},1000);l=act(l,'d',{kind:'call',value:'yes'},1001);l=act(l,'a',{kind:'fold'},1002);for(const [uid,value] of [['b',6],['c',6]])l=act(l,uid,{kind:'declare',value},1100+uid.charCodeAt(0));assert.equal(l.matches.m1.session.room.turn,'player2');assert.equal(l.matches.m1.session.room.pendingBet,null);l=act(l,'b',{kind:'play',cardId:'basto-1'},1300);assert.equal(l.matches.m1.session.room.turn,'player3');});
test('Twenty complete random deals play through four-seat calls, cards, pauses and accounting',()=>{
 for(let game=0;game<20;game++){
  let l=databaseRoundTrip(full()),now=1000;
  for(let step=0;step<1500&&l.matches.m1.status!=='settled';step++){
   let s=l.matches.m1.session,r=s.room,seat,command;
   if(r.status==='drawing'){seat=SEATS.find(p=>!r.openingDraw?.cards?.[p]);command=seat?{kind:'draw'}:{kind:'tick'};seat??='player1';if(command.kind==='tick')now+=3000;}
   else if(r.status!=='started'||r.resolvingTrick||r.pendingNextHand||r.florFollow&&now<r.florFollow.at){seat='player1';command={kind:'tick'};now+=6000;}
   else if(r.pendingBet){seat=r.pendingBet.revealMode?r.pendingBet.revealTurn:r.pendingBet.responder;command=r.pendingBet.revealMode?(r.pendingBet.type==='flor'?(()=>{const v=florValue(s.originals[seat],r.muestra),best=Math.max(-1,...Object.values(r.pendingBet.reveals||{}));return v>best?{kind:'declare',value:v}:{kind:'declare',good:true};})():{kind:'declare',value:s.truth[seat]}):r.pendingBet.type!=='flor'&&flower(s.originals[seat],r.muestra)&&!r.flors?.[seat]&&!r.florClosed&&!r.playedBy?.[seat]?{kind:'call',value:'flor'}:{kind:'call',value:'yes'};}
   else{seat=r.turn;command=flower(s.originals[seat],r.muestra)&&!r.flors?.[seat]&&!r.florClosed&&!r.playedBy?.[seat]?{kind:'call',value:'flor'}:!r.envidoClosed&&r.trucoLevel===1&&!r.playedBy?.[seat]&&r.trickNo===1&&step%5===0&&!(q=>flower(s.originals[q],r.muestra)&&r.flors?.[q]==null&&!r.florClosed&&!r.playedBy?.[q]&&!r.folded?.[q])(SEATS[(SEATS.indexOf(seat)+2)%4])?{kind:'call',value:'envido'}:r.trucoLevel===1&&step%7===0?{kind:'call',value:'truco'}:{kind:'play',cardId:s.hands[seat][0].id};}
   now+=20;l=databaseRoundTrip(act(l,l.matches.m1.players[seat].uid,command,now,'g'+game+'s'+step));
  }
  assert.equal(l.matches.m1.status,'settled','game '+game+' must finish');assert.equal(l.matches.m1.winners.length,2);assert.equal(Object.values(l.wallets).reduce((n,w)=>n+w.balance+w.locked,0),50);validateAccounting(base(),l);
 }
});

test('Partner cards stay out of public data and each private payload contains only the viewer and teammate',()=>{
 const m=full().matches.m1,s=m.session;
 for(const p of SEATS){const partner={player1:'player3',player2:'player4',player3:'player1',player4:'player2'}[p],data=privateTableHand(m,p);
  assert.deepEqual(data.hand,s.hands[p]);assert.deepEqual(data.partnerHand,s.hands[partner]);
  assert.deepEqual(Object.keys(data).sort(),['creditMatchId','revision','handNumber','hand','partnerHand'].sort());
 }
 assert.equal(publicTable(m).partnerHand,undefined);assert.equal(publicTable(m).hands,undefined);
});
test('If the opposing pie folds, the remaining teammate answers the next call',()=>{
 let l=started();l=act(l,'b',{kind:'fold'},1000);l=act(l,'a',{kind:'call',value:'truco'},1001);
 assert.equal(l.matches.m1.session.room.pendingBet.responder,'player4');
});
test('The response follows the pie after the dealer rotates, including flor',()=>{
 let l=started(),s=l.matches.m1.session;
 s.room.mano='player4';l=act(l,'a',{kind:'call',value:'truco'},1000);
 assert.equal(l.matches.m1.session.room.pendingBet.responder,'player2');
 l=started();s=l.matches.m1.session;s.room.turn='player3';
 s.hands.player3=[card('♣',1),card('♣',4),card('♣',6)];
 s.hands.player4=[card('♥',1),card('♥',4),card('♥',6)];
 s.originals=structuredClone(s.hands);
 l=act(l,'c',{kind:'call',value:'flor'},1000);l=waitFlors(l);
 assert.equal(l.matches.m1.session.room.pendingBet.responder,'player4');
 assert.throws(()=>act(l,'b',{kind:'call',value:'yes'},3001));
 l=act(l,'d',{kind:'call',value:'raise-conflor'},3002);l=act(l,'c',{kind:'call',value:'yes'},3002);
 assert.equal(l.matches.m1.session.room.pendingBet.revealMode,true);
 l=declareFlowers(l,3003);
 assert.equal(l.matches.m1.session.room.pendingBet,null);
});

test('Only the team pie can send the three instructions during the teammate card turn',()=>{
 let l=started(),r=l.matches.m1.session.room;
 for(const value of ['veni','juga','grita']){l=act(l,'c',{kind:'team-signal',value},1100+value.length,'signal-'+value);r=l.matches.m1.session.room;assert.equal(r.teamSignal.from,'player3');assert.equal(r.teamSignal.to,'player1');assert.equal(r.turn,'player1');}
 assert.throws(()=>act(l,'a',{kind:'team-signal',value:'veni'},1200));l=act(l,'d',{kind:'team-signal',value:'juga'},1200);assert.equal(l.matches.m1.session.room.teamSignal.from,'player3');assert.throws(()=>act(l,'c',{kind:'team-signal',value:'otro'},1200));
 l=act(l,'a',{kind:'call',value:'truco'},1300);const before=l.matches.m1.session.room.teamSignal;l=act(l,'c',{kind:'team-signal',value:'grita'},1301);assert.deepEqual(l.matches.m1.session.room.teamSignal,before);
});
test('Pie remains fixed until dealing clears previous notices and signals',()=>{
 const l=started(),s=l.matches.m1.session,r=s.room;r.trickNo=2;r.trickCards=[];r.resolvedTrickWinner='player3';r.turn='player1';
 createTeamReferee(s,{now:2000}).action('player3',{kind:'team-signal',value:'veni'});assert.equal(r.teamSignal.to,'player1');
 assert.throws(()=>createTeamReferee(s,{now:2001}).action('player1',{kind:'team-signal',value:'veni'}));
 r.callNotice={handNumber:r.handNumber,text:'28 tantos'};r.status='revealing';r.endReveal={endsAt:2002};createTeamReferee(s,{now:2003}).advance();
 // The new hand may open with a flor sung automatically; nothing from the previous hand stays.
 assert.ok(r.callNotice===null||r.callNotice.text==='Flor'&&r.callNotice.handNumber===r.handNumber);assert.equal(r.teamSignal,null);assert.equal(r.resolvedTrickWinner,null);
});

test('The responding pie does not change when another teammate leads the next trick',()=>{let l=started(),r=l.matches.m1.session.room;r.trickNo=2;r.resolvedTrickWinner='player4';r.turn='player1';l=act(l,'a',{kind:'call',value:'truco'},1500);assert.equal(l.matches.m1.session.room.pendingBet.responder,'player4');assert.throws(()=>act(l,'b',{kind:'call',value:'yes'},1501));l=act(l,'d',{kind:'call',value:'yes'},1502);assert.equal(l.matches.m1.session.room.pendingBet,null);});

test('Accepted con flor envido in 2v2 is declared from the mano with real points before anyone scores',()=>{
 let l=started(),s=l.matches.m1.session;s.room.turn='player3';
 s.hands.player3=[card('♣',1),card('♣',4),card('♣',6)];s.hands.player4=[card('♥',1),card('♥',4),card('♥',6)];s.originals=structuredClone(s.hands);
 l=act(l,'c',{kind:'call',value:'flor'},1000);l=waitFlors(l);l=act(l,'d',{kind:'call',value:'raise-conflor'},3001);l=act(l,'c',{kind:'call',value:'yes'},3002);
 const room=l.matches.m1.session.room,first=room.pendingBet.revealTurn,uid=room.players[first].uid,truth=florValue(l.matches.m1.session.originals[first],room.muestra);
 assert.equal(room.pendingBet.order[0],first);assert.equal(room.scores.player1+room.scores.player2,0);
 assert.throws(()=>act(l,uid,{kind:'declare',good:true},3002),/mano/);
 l=declareFlowers(l,3004);assert.equal(l.matches.m1.session.room.pendingBet,null);
 // Nothing is scored until the hand ends and the points are checked.
 assert.equal(l.matches.m1.session.room.scores.player1+l.matches.m1.session.room.scores.player2,0);assert.ok(l.matches.m1.session.room.florAudit);
 assert.ok(truth>0);
});
test('A wrong flor declaration in 2v2 is checked when the hand ends: the first who lied loses the flor and the hand, and is shown',()=>{
 let l=started(),s=l.matches.m1.session;s.room.turn='player3';
 s.hands.player3=[card('♣',1),card('♣',4),card('♣',6)];s.hands.player4=[card('♥',1),card('♥',4),card('♥',6)];s.originals=structuredClone(s.hands);
 l=act(l,'c',{kind:'call',value:'flor'},1000);l=waitFlors(l);l=act(l,'d',{kind:'call',value:'raise-conflor'},3001);l=act(l,'c',{kind:'call',value:'yes'},3002);
 const room=l.matches.m1.session.room,truth=florValue(s.originals.player3,room.muestra);assert.equal(room.pendingBet.revealTurn,'player3');
 // player3 says more than they have; player4 (the same points) does not beat that: only son buenas.
 l=act(l,'c',{kind:'declare',value:truth+5},3003);
 assert.throws(()=>act(l,'d',{kind:'declare',value:truth+6},3004),/son buenas/);
 l=act(l,'d',{kind:'declare',good:true},3005);assert.equal(l.matches.m1.session.room.scores.player2,0);
 // Team 2 goes to the deck, but the hand goes to them too: player3 lied.
 l=closeHand(l,['b','d'],3100);const r=l.matches.m1.session.room;
 assert.equal(r.scores.player2,5+1);assert.equal(r.scores.player1,0);
 const lie=r.endReveal.groups.find(g=>g.liar);assert.equal(lie.player,'player3');assert.equal(lie.label,'DIJO MAL LOS PUNTOS DE LA FLOR: DIJO '+(truth+5)+' Y TENÍA '+truth);
 assert.ok(r.handScoreEntries.some(e=>e.player==='player2'&&e.points===5&&/C dijo mal los puntos de la flor/.test(e.detail)));
 assert.ok(r.handScoreEntries.some(e=>e.player==='player2'&&e.points===1&&/C dijo mal los puntos de la flor\)/.test(e.detail)));
});
test('La mia es flor in 2v2 keeps playing and the higher flower takes 3 points when the hand ends',()=>{
 let l=started(),s=l.matches.m1.session;s.room.turn='player3';
 s.hands.player3=[card('♣',1),card('♣',4),card('♣',6)];s.hands.player4=[card('♥',1),card('♥',4),card('♥',6)];s.originals=structuredClone(s.hands);
 l=act(l,'c',{kind:'call',value:'flor'},1000);l=waitFlors(l);
 // player4 defends with FLOR: the word goes back to player3, who says la mía es flor.
 l=act(l,'d',{kind:'call',value:'yes'},3001);assert.equal(l.matches.m1.session.room.callNotice.text,'Flor');assert.equal(l.matches.m1.session.room.pendingBet.defended,true);assert.equal(l.matches.m1.session.room.pendingBet.responder,'player3');
 l=waitFlors(l,3001);l=act(l,'c',{kind:'call',value:'yes'},4500);
 let room=l.matches.m1.session.room;
 assert.equal(room.pendingBet,null);assert.equal(room.callNotice.text,'La mía es flor');assert.equal(room.scores.player1+room.scores.player2,0);assert.equal(room.florDeferred,3);
 const sess=l.matches.m1.session,best=['player3','player4'].reduce((a,p)=>florValue(sess.originals[p],room.muestra)>florValue(sess.originals[a],room.muestra)?p:a);
 // Team 1 goes to the deck: player3's flower was sung, so it is still compared; only the higher one is shown.
 l=act(l,'a',{kind:'fold'},4502);l=act(l,'c',{kind:'fold'},4503);l=act(l,'b',{kind:'tick'},7800);room=l.matches.m1.session.room;
 const groups=room.endReveal.groups;assert.equal(groups.length,1);assert.equal(groups[0].player,best);assert.match(groups[0].label,/FLOR · /);
 assert.ok(room.handScoreEntries.some(e=>e.player===(best==='player3'?'player1':'player2')&&e.points===3&&e.detail==='3 puntos por flor'));
});
test('A raise against a sung flor is answered by the player who sang it, and only the winning flor is shown',()=>{
 let l=started(),s=l.matches.m1.session;
 s.hands.player1=[card('♣',1),card('♣',4),card('♣',6)];s.hands.player2=[card('♥',1),card('♥',4),card('♥',6)];s.originals=structuredClone(s.hands);
 l=act(l,'a',{kind:'tick'},1000);assert.equal(l.matches.m1.session.room.flors.player1,true);l=waitFlors(l);assert.equal(l.matches.m1.session.room.pendingBet.responder,'player2');
 l=act(l,'b',{kind:'call',value:'raise-conflor'},3001);assert.equal(l.matches.m1.session.room.pendingBet.responder,'player1');
 l=act(l,'a',{kind:'call',value:'yes'},3002);l=declareFlowers(l,3003);
 const room=l.matches.m1.session.room;assert.ok(room.florWinner);
 l=act(l,'b',{kind:'fold'},3100);l=act(l,'d',{kind:'fold'},3101);l=act(l,'a',{kind:'tick'},6500);
 const flowers=l.matches.m1.session.room.endReveal.groups.filter(g=>/FLOR/.test(g.label));
 assert.equal(flowers.length,1);assert.equal(flowers[0].player,room.florWinner);
});
test('Gritá is only accepted while the team has the word to call truco',()=>{
 let l=started();const s=l.matches.m1.session;s.room.turn='player1';s.room.lastTrucoTeam='player1';s.room.trucoLevel=2;s.room.teamSignal=null;
 // Without the word the gritá is dropped (no error for a late tap).
 l=act(l,'c',{kind:'team-signal',value:'grita'},1000);assert.equal(l.matches.m1.session.room.teamSignal,null);
 l.matches.m1.session.room.lastTrucoTeam='player2';l=act(l,'c',{kind:'team-signal',value:'grita'},1001);
 assert.equal(l.matches.m1.session.room.teamSignal.value,'grita');
});
test('A flower holder who must answer an envido has the flor sung for them, so the table never gets stuck',()=>{
 const players=Object.fromEntries(SEATS.map(p=>[p,{uid:p,name:p}]));let s,responder;
 do{s=newTeamSession('ABCDE',players,30,{id:'m',stake:0,pot:0},100);createTeamReferee(s,{now:100}).start();responder=SEATS.find(p=>team(p)!==team(s.room.mano)&&flower(s.hands[p],s.room.muestra));}while(!responder||SEATS.some(p=>team(p)===team(s.room.mano)&&flower(s.hands[p],s.room.muestra)));
 const r=s.room;Object.assign(r,{flors:{},florSettled:false,florClosed:false,florWinner:null,envidoClosed:false,scores:{player1:0,player2:0},handScoreEntries:[]});
 r.pendingBet={id:'b',type:'envido',called:'envido',caller:r.mano,callerTeam:team(r.mano),responder,stake:2,accepted:0};
 createTeamReferee(s,{now:200}).advance();
 // It waits a second so the envido is seen first.
 assert.equal(r.pendingBet.type,'envido');assert.equal(r.flors[responder],undefined);
 createTeamReferee(s,{now:1200}).advance();
 assert.equal(r.flors[responder],true);assert.ok(!r.pendingBet||r.pendingBet.type!=='envido');
 assert.doesNotThrow(()=>createTeamReferee(s,{now:45300}).advance());assert.equal(r.status,'started');
});
test('In 2 vs 2 no envido plays for more than the leading team still needs to win',()=>{
 const players=Object.fromEntries(SEATS.map(p=>[p,{uid:p,name:p}]));
 const stakeFor=(scores,calls)=>{
  let s;do{s=newTeamSession('ABCDE',players,30,{id:'m',stake:0,pot:0},100);createTeamReferee(s,{now:100}).start();}while(SEATS.some(p=>flower(s.hands[p],s.room.muestra)));
  const r=s.room,[a,b]=Object.keys(r.scores);r.scores={[a]:scores[0],[b]:scores[1]};
  createTeamReferee(s,{now:200}).action(r.turn,{kind:'call',value:calls[0]});
  for(const [i,call] of calls.slice(1).entries())createTeamReferee(s,{now:300+i}).action(r.pendingBet.responder,{kind:'call',value:'raise-'+call});
  return r.pendingBet.stake;
 };
 for(const kind of ['envido','real','falta'])assert.equal(stakeFor([2,29],[kind]),1);
 assert.equal(stakeFor([4,0],['falta']),26);assert.equal(stakeFor([26,0],['envido','real']),4);assert.equal(stakeFor([0,0],['envido','real']),5);
});
test('An envido reaching a rival who holds an unsung flor has the flor sung for them, and the flor cancels the envido',()=>{
 let l=started(),s=l.matches.m1.session;s.room.envidoClosed=false;
 s.hands.player2=[card('♣',4),card('♣',5),card('♣',7)];s.originals.player2=structuredClone(s.hands.player2);
 l=act(l,'a',{kind:'call',value:'envido'},1000);
 assert.equal(l.matches.m1.session.room.pendingBet.type,'envido');
 l=act(l,'a',{kind:'tick'},2000);
 const r=l.matches.m1.session.room;
 assert.equal(r.flors.player2,true);assert.equal(r.pendingBet?.type||null,null);assert.equal(r.scores.player2,3);assert.equal(r.envidoClosed,true);
});

test('2v2: a raise accepts the call it answers, and the lines say plainly why the points went',()=>{
 let l=started();l=act(l,'a',{kind:'call',value:'truco'},1000);l=act(l,'d',{kind:'call',value:'raise'},1001);
 let room=l.matches.m1.session.room;assert.equal(room.trucoLevel,2);
 l=act(l,'c',{kind:'call',value:'no'},1002);room=l.matches.m1.session.room;
 assert.equal(room.pendingNextHand.foldPoints,2);
 l=act(l,'b',{kind:'tick'},4200);room=l.matches.m1.session.room;
 assert.ok(room.lastHandScore.entries.some(e=>e.player==='player2'&&e.points===2&&e.detail==='2 puntos por retruco no querido'));
});
test('2v2: going to the deck after a raise gives the truco already accepted',()=>{
 let l=started();l=act(l,'a',{kind:'call',value:'truco'},1000);l=act(l,'d',{kind:'call',value:'raise'},1001);
 l=act(l,'a',{kind:'fold'},1002);l=act(l,'c',{kind:'fold'},1003);
 let room=l.matches.m1.session.room;assert.equal(room.pendingNextHand.foldPoints,2);
 l=act(l,'b',{kind:'tick'},4200);room=l.matches.m1.session.room;
 assert.ok(room.lastHandScore.entries.some(e=>e.player==='player2'&&e.points===2&&e.detail==='El otro equipo se fue al mazo: 2 puntos del truco'));
});
test('2v2: an envido that reaches the target stops the hand for 3 seconds and then checks the cards',()=>{
 let l=started();const s=l.matches.m1.session;s.room.envidoClosed=false;s.room.scores.player1=s.room.targetPoints-1;s.room.scores.player2=s.room.targetPoints-1;
 l=act(l,'a',{kind:'call',value:'envido'},1000);
 const uid={player1:'a',player2:'b',player3:'c',player4:'d'};
 l=act(l,uid[l.matches.m1.session.room.pendingBet.responder],{kind:'call',value:'yes'},1001);
 for(let i=0;i<4;i++){const r=l.matches.m1.session.room,b=r.pendingBet;if(!b?.revealMode)break;const p=b.revealTurn,best=Math.max(-1,...Object.values(b.reveals||{})),truth=l.matches.m1.session.truth[p];
  l=act(l,uid[p],best>=0&&truth<=best?{kind:'declare',good:true}:{kind:'declare',value:truth},1002+i);}
 let room=l.matches.m1.session.room;
 assert.equal(room.status,'started');assert.equal(room.turn,null);assert.match(room.pendingNextHand.id,/^envido:/);
 l=act(l,'b',{kind:'tick'},2500);assert.equal(l.matches.m1.session.room.status,'started');
 l=act(l,'b',{kind:'tick'},4200);room=l.matches.m1.session.room;
 assert.notEqual(room.status,'started');assert.ok(room.handScoreHistory.at(-1).entries.some(e=>/por envido/.test(e.detail)));
});

// Direct referee sessions for the cases below.
function seatSession(hands,extra={}){
 const muestra=card('♦',6),players=Object.fromEntries(SEATS.map(p=>[p,{uid:'u'+p,name:p}]));
 const s={code:'X',hands:structuredClone(hands),originals:structuredClone(hands),truth:{},room:{mode:'2v2',status:'started',targetPoints:30,players,scores:{player1:0,player2:0},handNumber:1,trickNo:1,playedCount:0,tricks:[],trickCards:[],feed:[],trucoLevel:1,flors:{},timeoutCounts:{},mano:'player1',dealer:'player4',turn:'player1',muestra,playedBy:{},folded:{},envidoClosed:false,...extra}};
 const {envido}=require('../functions/team-referee.cjs');for(const p of SEATS)s.truth[p]=envido(hands[p],muestra);return s;
}
test('2v2: the pie going to the deck with a raise to answer takes the partner too and ends the hand',()=>{
 const s=seatSession({player1:[card('♠',4),card('♥',5),card('♣',6)],player2:[card('♣',4),card('♥',7),card('♠',12)],player3:[card('♠',5),card('♣',5),card('♥',12)],player4:[card('♠',3),card('♥',3),card('♣',3)]});
 let now=1000;const act2=(p,c)=>createTeamReferee(s,{now:now+=10}).action(p,c);
 act2('player1',{kind:'play',cardId:'espada-4'});act2('player2',{kind:'play',cardId:'basto-4'});act2('player3',{kind:'play',cardId:'espada-5'});
 act2('player4',{kind:'call',value:'truco'});act2('player3',{kind:'call',value:'raise'});act2('player4',{kind:'fold'});
 assert.equal(s.room.folded.player4,true);assert.equal(s.room.folded.player2,true);
 assert.equal(s.room.pendingNextHand.winner,'player1');assert.equal(s.room.pendingNextHand.foldPoints,2);
});
test('2v2: envido rules — no envido after an accepted truco, any number of envidos, then only real envidos, then falta',()=>{
 const hands={player1:[card('♠',4),card('♥',5),card('♣',6)],player2:[card('♣',4),card('♥',7),card('♠',12)],player3:[card('♠',5),card('♣',5),card('♥',12)],player4:[card('♠',3),card('♥',3),card('♣',3)]};
 const s=seatSession(hands);let now=1000;const act2=(p,c)=>createTeamReferee(s,{now:now+=10}).action(p,c);
 act2('player1',{kind:'call',value:'envido'});
 const r1=s.room.pendingBet.responder;act2(r1,{kind:'call',value:'raise-envido'});
 const r2=s.room.pendingBet.responder;act2(r2,{kind:'call',value:'raise-envido'});assert.equal(s.room.pendingBet.stake,6);
 const r3=s.room.pendingBet.responder;act2(r3,{kind:'call',value:'raise-real'});assert.equal(s.room.pendingBet.stake,9);
 const r4=s.room.pendingBet.responder;assert.throws(()=>act2(r4,{kind:'call',value:'raise-envido'}));
 act2(r4,{kind:'call',value:'raise-real'});assert.equal(s.room.pendingBet.stake,12);
 const r5=s.room.pendingBet.responder;act2(r5,{kind:'call',value:'no'});assert.equal(s.room.scores[team(r4)],9);
 // One point from winning: only the falta envido can raise.
 const one=seatSession(hands,{scores:{player1:Number(s.room.targetPoints||30)-1,player2:0}});now=1000;const act4=(p,c)=>createTeamReferee(one,{now:now+=10}).action(p,c);
 act4('player1',{kind:'call',value:'envido'});const o1=one.room.pendingBet.responder;
 assert.throws(()=>act4(o1,{kind:'call',value:'raise-envido'}));assert.throws(()=>act4(o1,{kind:'call',value:'raise-real'}));
 act4(o1,{kind:'call',value:'raise-falta'});assert.equal(one.room.pendingBet.called,'falta');
 // Two points from winning: only the envido, and no raises.
 const two=seatSession(hands,{scores:{player1:Number(s.room.targetPoints||30)-2,player2:0}});now=1000;const act5=(p,c)=>createTeamReferee(two,{now:now+=10}).action(p,c);
 act5('player1',{kind:'call',value:'falta'});assert.equal(two.room.pendingBet.called,'envido');assert.equal(two.room.pendingBet.stake,2);
 const w1=two.room.pendingBet.responder;for(const k of ['envido','real','falta'])assert.throws(()=>act5(w1,{kind:'call',value:'raise-'+k}));
 const t=seatSession(hands);now=1000;const act3=(p,c)=>createTeamReferee(t,{now:now+=10}).action(p,c);
 act3('player1',{kind:'call',value:'truco'});act3(t.room.pendingBet.responder,{kind:'call',value:'yes'});
 assert.throws(()=>act3('player1',{kind:'call',value:'envido'}));
});
test('2v2: when both teams reach the target in one hand, the first one counted wins',()=>{
 const s=seatSession({player1:[card('♠',4),card('♥',5),card('♣',6)],player2:[card('♣',4),card('♥',7),card('♠',12)],player3:[card('♠',5),card('♣',5),card('♥',12)],player4:[card('♠',3),card('♥',3),card('♣',3)]},{scores:{player1:29,player2:28},florDeferred:3,flors:{player2:true},florSettled:false});
 s.originals.player2=[card('♦',1),card('♦',3),card('♦',7)];
 const ref=createTeamReferee(s,{now:2000});s.room.pendingNextHand={id:'fold:x',winner:'player1',foldPoints:1,endsAt:1000,reason:''};ref.advance();
 assert.equal(s.room.status,'complete');assert.equal(s.room.matchResult.winner,'player2');
});
test('The singer\'s partner sings a second later, then the rivals answer by hand; the pie answers con flor envido and the winners get 3 per flower plus 2',()=>{
 let l=started(),s=l.matches.m1.session;
 // player1 (mano) and player3 (pie) hold flowers; player2 holds a weaker one.
 s.hands.player1=[card('♦',1),card('♦',3),card('♦',12)];s.hands.player3=[card('♥',7),card('♥',6),card('♥',5)];s.hands.player2=[card('♣',1),card('♣',2),card('♣',3)];s.hands.player4=[card('♠',4),card('♥',5),card('♣',7)];s.originals=structuredClone(s.hands);
 l=act(l,'a',{kind:'tick'},1000);let r=l.matches.m1.session.room;assert.equal(r.flors.player1,true);assert.equal(r.flors.player3,undefined);assert.equal(r.pendingBet.responder,'player2');
 // Until the partner's flower is sung nobody answers, plays or goes to the deck.
 assert.throws(()=>act(l,'b',{kind:'call',value:'raise-conflor'},1200),/Esperá un momento/);assert.throws(()=>act(l,'d',{kind:'fold'},1200),/Esperá un momento/);
 l=act(l,'b',{kind:'tick'},2000);r=l.matches.m1.session.room;assert.equal(r.flors.player3,true);assert.equal(r.flors.player2,undefined);assert.equal(r.florFollow,null);assert.equal(r.pendingBet.responder,'player2');
 // The rival's flower is not sung by itself: player2 attacks, and their flower counts from then on.
 l=act(l,'b',{kind:'tick'},4000);assert.equal(l.matches.m1.session.room.flors.player2,undefined);
 l=act(l,'b',{kind:'call',value:'raise-conflor'},4100);r=l.matches.m1.session.room;assert.equal(r.flors.player2,true);
 assert.equal(r.pendingBet.called,'conflor');assert.equal(r.pendingBet.responder,'player3');
 assert.throws(()=>act(l,'a',{kind:'call',value:'yes'},4200));
 l=act(l,'c',{kind:'call',value:'yes'},4200);r=l.matches.m1.session.room;assert.equal(r.pendingBet.revealMode,true);assert.equal(r.pendingBet.revealTurn,'player1');
 l=declareFlowers(l,4300);r=l.matches.m1.session.room;
 const best=['player1','player2','player3'].reduce((a,p)=>florValue(l.matches.m1.session.originals[p],r.muestra)>florValue(l.matches.m1.session.originals[a],r.muestra)?p:a);
 assert.equal(team(best),'player1');assert.equal(r.scores.player1,0);l=closeHand(l,['b','d'],4400);r=l.matches.m1.session.room;assert.equal(r.scores.player1,8+1);assert.equal(r.scores.player2,0);
 assert.ok(r.handScoreEntries.some(e=>e.player==='player1'&&e.points===8&&/con flor envido/.test(e.detail)));
});
test('The flor raise goes back to the pie of the team that sang, when the pie holds the flower',()=>{
 let l=started(),s=l.matches.m1.session;
 s.hands.player1=[card('♦',1),card('♦',3),card('♦',12)];s.hands.player3=[card('♥',7),card('♥',6),card('♥',5)];s.hands.player2=[card('♣',1),card('♣',2),card('♣',3)];s.hands.player4=[card('♠',4),card('♥',5),card('♣',7)];s.originals=structuredClone(s.hands);
 l=act(l,'a',{kind:'tick'},1000);l=waitFlors(l);let r=l.matches.m1.session.room;assert.equal(r.flors.player3,true);assert.equal(r.flors.player2,undefined);
 l=act(l,'b',{kind:'call',value:'raise-conflor'},5000);assert.equal(l.matches.m1.session.room.pendingBet.responder,'player3');
});
test('When the pie goes to the deck the partner goes too; when the partner goes, the pie answers every call',()=>{
 let l=started();const s=l.matches.m1.session,R=()=>l.matches.m1.session.room;s.hands={player1:[card('♣',4),card('♥',5),card('♣',6)],player2:[card('♣',5),card('♥',6),card('♠',7)],player3:[card('♠',4),card('♥',4),card('♠',6)],player4:[card('♠',5),card('♥',7),card('♣',7)]};s.originals=structuredClone(s.hands);
 l=act(l,'a',{kind:'play',cardId:'basto-4'},1000);l=act(l,'b',{kind:'call',value:'truco'},1001);assert.equal(R().pendingBet.responder,'player3');
 l=act(l,'c',{kind:'fold'},1002);assert.equal(R().folded.player1,true);assert.equal(R().folded.player3,true);assert.equal(R().pendingNextHand.winner,'player2');
 // The partner (not the pie) going to the deck leaves the pie playing, and the pie answers the calls.
 l=started();Object.assign(l.matches.m1.session,{hands:structuredClone(s.hands),originals:structuredClone(s.hands)});
 l=act(l,'a',{kind:'fold'},1000);assert.equal(R().folded.player3,undefined);l=act(l,'b',{kind:'call',value:'truco'},1001);assert.equal(R().pendingBet.responder,'player3');
});
test('A bot partner goes to the deck with the person who goes to the deck',()=>{
 let l=started();const r=l.matches.m1.session.room;r.players.player3={...r.players.player3,uid:'bot:player3',name:'Bot',bot:true};
 l=act(l,'a',{kind:'fold'},1000);const room=l.matches.m1.session.room;assert.equal(room.folded.player1,true);assert.equal(room.folded.player3,true);assert.equal(room.pendingNextHand.winner,'player2');
 // A person partner stays in the hand.
 l=started();l=act(l,'a',{kind:'fold'},1000);assert.equal(l.matches.m1.session.room.folded.player3,undefined);
});
test('A late vení from the pie, once the partner already played, is dropped without an error',()=>{
 let l=started();const s=l.matches.m1.session;s.hands={player1:[card('♣',4),card('♥',5),card('♣',6)],player2:[card('♣',5),card('♥',6),card('♠',7)],player3:[card('♠',4),card('♥',4),card('♠',6)],player4:[card('♠',5),card('♥',7),card('♣',7)]};s.originals=structuredClone(s.hands);
 l=act(l,'c',{kind:'team-signal',value:'veni'},1000);assert.equal(l.matches.m1.session.room.teamSignal.text,'Vení');
 l=act(l,'a',{kind:'play',cardId:'basto-4'},1001);l=act(l,'c',{kind:'team-signal',value:'juga'},1002);assert.equal(l.matches.m1.session.room.teamSignal.text,'Vení');
 assert.throws(()=>act(l,'a',{kind:'team-signal',value:'veni'},1003),/Solo el pie/);
});
test('The table only learns when the partner flor wait ends, not who will sing',()=>{
 let l=started(),s=l.matches.m1.session;s.hands.player1=[card('♦',2),card('♠',7),card('♠',1)];s.hands.player3=[card('♦',4),card('♣',5),card('♣',7)];s.originals=structuredClone(s.hands);
 l=act(l,'a',{kind:'tick'},1000);const view=publicTable(l.matches.m1);assert.equal(view.florFollow,undefined);assert.equal(view.florWaitUntil,2000);
 // Without a partner flower there is nothing to wait for.
 l=started();s=l.matches.m1.session;s.hands.player1=[card('♦',2),card('♠',7),card('♠',1)];s.originals=structuredClone(s.hands);
 l=act(l,'a',{kind:'tick'},1000);assert.equal(publicTable(l.matches.m1).florWaitUntil,undefined);l=act(l,'a',{kind:'play',cardId:'oro-2'},1001);assert.equal(l.matches.m1.session.room.playedCount,1);
});
test('Rivals going to the deck during an accepted con flor envido lose it whole (3 per flower plus 2), not as a no quiero',()=>{
 let l=started(),s=l.matches.m1.session;
 s.hands.player1=[card('♦',1),card('♦',3),card('♦',12)];s.hands.player3=[card('♥',7),card('♥',6),card('♥',5)];s.hands.player2=[card('♣',1),card('♣',2),card('♣',3)];s.hands.player4=[card('♠',4),card('♥',5),card('♣',7)];s.originals=structuredClone(s.hands);
 l=act(l,'a',{kind:'tick'},1000);l=waitFlors(l);l=act(l,'b',{kind:'call',value:'raise-conflor'},5000);l=act(l,'c',{kind:'call',value:'yes'},5001);
 assert.equal(l.matches.m1.session.room.pendingBet.revealMode,true);
 l=act(l,'b',{kind:'fold'},5002);l=act(l,'d',{kind:'fold'},5003);const r=l.matches.m1.session.room;
 assert.equal(r.scores.player1,8);assert.ok(r.handScoreEntries.some(e=>e.points===8&&/con flor envido/.test(e.detail)));
});
test('A sung flower still counts when its holder goes to the deck and is shown when the hand ends',()=>{
 let l=started(),s=l.matches.m1.session;s.hands.player1=[card('♦',2),card('♠',7),card('♠',1)];s.originals=structuredClone(s.hands);
 l=act(l,'a',{kind:'tick'},1000);assert.equal(l.matches.m1.session.room.scores.player1,3);
 l=act(l,'a',{kind:'fold'},1100);l=act(l,'c',{kind:'fold'},1200);let r=l.matches.m1.session.room;assert.equal(r.scores.player1,3);
 assert.ok(!r.handScoreEntries.some(e=>e.points<0));
 l=act(l,'b',{kind:'tick'},5000);r=l.matches.m1.session.room;assert.equal(r.status,'revealing');
 assert.deepEqual(r.endReveal.groups.map(g=>g.player),['player1']);
});
test('2v2 waiting room: someone who joined moves to a free seat (not the creator, not a taken seat) and the table still fills and starts',()=>{
 let l=make();l=join(l,'b');
 const from=Object.entries(l.matches.m1.players).find(([,p])=>p.uid==='b')[0],to=['player2','player3','player4'].find(s=>s!==from&&!l.matches.m1.players[s]);
 l=act(l,'b',{kind:'move-seat',seat:to},300);
 assert.equal(l.matches.m1.players[to].uid,'b');assert.equal(l.matches.m1.players[from],undefined);assert.equal(l.matches.m1[to],'b');
 assert.throws(()=>act(l,'a',{kind:'move-seat',seat:from},310),/creó la mesa/);
 assert.throws(()=>act(l,'b',{kind:'move-seat',seat:'player1'},320));
 l=join(l,'c');l=join(l,'d');
 assert.equal(l.matches.m1.status,'reserved');assert.deepEqual(Object.values(l.matches.m1.players).map(p=>p.uid).sort(),['a','b','c','d']);
});
// Flor against flor, as in 1v1: the side that sang first waits; the rivals defend (FLOR) or attack.
function florVsFlor(){const l=started(),s=l.matches.m1.session;s.hands.player1=[card('♦',1),card('♦',3),card('♦',12)];s.hands.player3=[card('♥',7),card('♥',6),card('♥',5)];s.hands.player2=[card('♣',1),card('♣',2),card('♣',3)];s.hands.player4=[card('♠',4),card('♠',5),card('♠',7)];s.originals=structuredClone(s.hands);return l;}
test('2v2 flor vs flor: the rivals defend with FLOR, their partner sings a second later, then the first side says la mía es flor or attacks; the defenders can only accept or decline',()=>{
 let l=florVsFlor();const R=()=>l.matches.m1.session.room;
 l=act(l,'a',{kind:'tick'},1000);l=act(l,'a',{kind:'tick'},2000);
 assert.equal(R().flors.player1,true);assert.equal(R().flors.player3,true);assert.equal(R().flors.player2,undefined);assert.equal(R().flors.player4,undefined);
 assert.equal(R().pendingBet.responder,'player4');
 // Nothing is sung for the rivals on their own.
 l=act(l,'a',{kind:'tick'},5000);assert.equal(R().flors.player4,undefined);
 l=act(l,'d',{kind:'call',value:'yes'},5100);
 assert.equal(R().flors.player4,true);assert.equal(R().callNotice.text,'Flor');assert.equal(R().pendingBet.defended,true);assert.equal(R().pendingBet.responder,'player3');
 // The defender's partner follows a second later; until then the first side waits.
 assert.throws(()=>act(l,'c',{kind:'call',value:'yes'},5500),/Esperá un momento/);
 l=act(l,'a',{kind:'tick'},6100);assert.equal(R().flors.player2,true);
 l=act(l,'c',{kind:'call',value:'raise-conflor'},6200);assert.equal(R().pendingBet.called,'conflor');assert.equal(R().pendingBet.responder,'player4');
 assert.throws(()=>act(l,'d',{kind:'call',value:'raise-faltaflor'},6300),/No se puede subir/);
 l=act(l,'d',{kind:'call',value:'no'},6400);assert.equal(R().scores.player1,3);assert.equal(R().pendingBet,null);
});
test('2v2 flor vs flor: la mía es flor after the defense keeps playing; attacking lets the first side go up to contra flor al resto',()=>{
 let l=florVsFlor();const R=()=>l.matches.m1.session.room;
 l=act(l,'a',{kind:'tick'},1000);l=act(l,'a',{kind:'tick'},2000);l=act(l,'d',{kind:'call',value:'yes'},2100);l=act(l,'a',{kind:'tick'},3100);
 l=act(l,'c',{kind:'call',value:'yes'},3200);assert.equal(R().callNotice.text,'La mía es flor');assert.equal(R().florDeferred,3);assert.equal(R().pendingBet,null);
 l=florVsFlor();
 l=act(l,'a',{kind:'tick'},1000);l=act(l,'a',{kind:'tick'},2000);l=act(l,'d',{kind:'call',value:'raise-conflor'},2100);
 assert.equal(R().flors.player4,true);assert.equal(R().pendingBet.responder,'player3');assert.ok(!R().pendingBet.defended);
 l=act(l,'a',{kind:'tick'},3100);assert.equal(R().flors.player2,true);
 l=act(l,'c',{kind:'call',value:'raise-faltaflor'},3200);assert.equal(R().pendingBet.called,'falta');assert.equal(R().pendingBet.responder,'player4');
 l=act(l,'d',{kind:'call',value:'no'},3300);assert.equal(R().scores.player1,5);
});
test('2v2: the team that calls and goes to the deck before the answer gives those points as if accepted and won',()=>{
 let l=started();l=act(l,'a',{kind:'call',value:'truco'},1000);l=act(l,'a',{kind:'fold'},1001);l=act(l,'c',{kind:'fold'},1002);l=act(l,'b',{kind:'tick'},4200);
 assert.equal(l.matches.m1.session.room.scores.player2,2);
 l=started();l.matches.m1.session.room.envidoClosed=false;l=act(l,'a',{kind:'call',value:'real'},1000);l=act(l,'a',{kind:'fold'},1001);l=act(l,'c',{kind:'fold'},1002);l=act(l,'b',{kind:'tick'},4200);
 const r=l.matches.m1.session.room;assert.equal(r.scores.player2,3+1);assert.ok(r.handScoreEntries.some(e=>e.player==='player2'&&e.points===3&&/sin esperar la respuesta/.test(e.detail)));
});
test('2v2: with a partner holding an unsung flower there is no envido for that side',()=>{
 let l=started(),s=l.matches.m1.session;s.room.envidoClosed=false;
 s.hands.player3=[card('♣',4),card('♣',5),card('♣',7)];s.originals.player3=structuredClone(s.hands.player3);
 assert.throws(()=>act(l,'a',{kind:'call',value:'envido'},1000),/compañero tiene flor/);
 assert.throws(()=>act(l,'a',{kind:'call',value:'real'},1000),/compañero tiene flor/);
});
test('Both partners sing flor with no rival flower: the end of the hand shows both flowers',()=>{
 let l=started(),s=l.matches.m1.session;s.room.envidoClosed=false;
 Object.assign(s.hands,{player1:[card('♦',2),card('♠',7),card('♠',1)],player2:[card('♣',4),card('♥',5),card('♠',12)],player3:[card('♦',4),card('♥',7),card('♥',1)],player4:[card('♣',3),card('♥',6),card('♠',11)]});
 s.originals=structuredClone(s.hands);
 // Player 1's flower is sung on their turn and the partner's follows a moment later.
 l=act(l,'a',{kind:'tick'},1000,'t0');l=waitFlors(l,1000);l=act(l,'a',{kind:'play',cardId:'espada-7'},3000);l=act(l,'b',{kind:'play',cardId:'basto-4'},3001);l=act(l,'c',{kind:'play',cardId:'copa-7'},3002);l=waitFlors(l,3002);
 let r=l.matches.m1.session.room;assert.equal(r.flors.player1,true);assert.equal(r.flors.player3,true);assert.equal(r.scores.player1,6);
 l=act(l,'d',{kind:'fold'},9000);l=act(l,'a',{kind:'tick'},12500,'end');r=l.matches.m1.session.room;
 assert.deepEqual(r.endReveal.groups.filter(g=>/^FLOR/.test(g.label)).map(g=>g.player).sort(),['player1','player3']);
});
test('An envido answered at once by a flor keeps the envido to show it a second over its caller',()=>{
 const deal=()=>{const l=started(),s=l.matches.m1.session;s.room.envidoClosed=false;
  Object.assign(s.hands,{player1:[card('♣',4),card('♥',5),card('♠',12)],player2:[card('♦',2),card('♠',7),card('♠',1)],player3:[card('♣',3),card('♥',6),card('♠',11)],player4:[card('♣',5),card('♥',7),card('♠',10)]});
  s.originals=structuredClone(s.hands);return act(l,'a',{kind:'call',value:'real'},1000);};
 // The holder sings at once: the real envido is kept with the flor.
 let l=act(deal(),'b',{kind:'call',value:'flor'},1300),r=l.matches.m1.session.room;
 assert.equal(r.callNotice.text,'Flor');assert.equal(r.callNotice.from,'player2');assert.deepEqual(r.callNotice.before,{from:'player1',text:'Real envido',spoken:'Real envido'});
 // Sung by itself a second later: the real envido was already shown, nothing is kept.
 l=act(deal(),'a',{kind:'tick'},2100,'t2');r=l.matches.m1.session.room;
 assert.equal(r.callNotice.text,'Flor');assert.equal(r.callNotice.before,undefined);
});
