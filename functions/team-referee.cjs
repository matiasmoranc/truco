'use strict';
const crypto=require('node:crypto');
const SEATS=['player1','player2','player3','player4'];
// A teammate's flower is sung this long after the first one, so both calls are seen.
const FLOR_FOLLOW_MS=1000;
const team=p=>['player1','player3'].includes(p)?'player1':'player2';
const opponent=t=>t==='player1'?'player2':'player1';
const ordered=first=>{const i=SEATS.indexOf(first);return [...SEATS.slice(i),...SEATS.slice(0,i)];};
const nextSeat=p=>SEATS[(SEATS.indexOf(p)+1)%4];
function deck(){const a=[];for(const [suit,name] of [['♦','oro'],['♥','copa'],['♠','espada'],['♣','basto']])for(const rank of [1,2,3,4,5,6,7,10,11,12])a.push({id:name+'-'+rank,suit,rank,label:String(rank),red:['♦','♥'].includes(suit)});for(let i=a.length-1;i>0;i--){const j=crypto.randomInt(i+1);[a[i],a[j]]=[a[j],a[i]];}return a;}
function piece(c,m){if(c.suit!==m.suit)return 0;const ranks=[2,4,5,11,10];return ranks.indexOf(c.rank===12&&ranks.includes(m.rank)?m.rank:c.rank)+1;}
function strength(c,m){const p=piece(c,m);if(p)return 30-p;const id=c.id;if(id==='espada-1')return 20;if(id==='basto-1')return 19;if(id==='espada-7')return 18;if(id==='oro-7')return 17;return ({3:16,2:15,1:14,12:13,11:12,10:11,7:10,6:9,5:8,4:7})[c.rank];}
function value(c,m){const p=piece(c,m);return p?[30,29,28,27,27][p-1]:c.rank<10?c.rank:0;}
function flower(h,m){return h.length===3&&(h.filter(c=>piece(c,m)).length>=2||new Set(h.map(c=>c.suit)).size===1||h.some(c=>piece(c,m))&&new Set(h.filter(c=>!piece(c,m)).map(c=>c.suit)).size===1);}
function florValue(h,m){const pieces=h.filter(c=>piece(c,m)).sort((a,b)=>value(b,m)-value(a,m));return pieces.length?value(pieces[0],m)+h.filter(c=>c!==pieces[0]).reduce((n,c)=>n+(piece(c,m)?value(c,m)%10:value(c,m)),0):20+h.reduce((n,c)=>n+value(c,m),0);}
// Same count as the 1v1 game: a single piece adds the best other card; with two
// or more pieces (an unsung flor) only the best piece counts, so it never passes 37.
function envido(h,m){const values=h.map(c=>value(c,m)),pieces=h.filter(c=>piece(c,m));let best=Math.max(0,...values);
 if(pieces.length===1){const i=h.indexOf(pieces[0]);best=Math.max(best,values[i]+Math.max(0,...values.filter((_,j)=>j!==i)));}
 for(let i=0;i<h.length;i++)for(let j=i+1;j<h.length;j++)if(!piece(h[i],m)&&!piece(h[j],m)&&h[i].suit===h[j].suit)best=Math.max(best,20+values[i]+values[j]);
 return best;}
// The cards that make the envido count, as in the 1v1 game: one card, a piece and another card, or two of a suit.
function envidoCards(h,m){if(!h?.length)return [];const target=envido(h,m),options=h.map(c=>({cards:[c],value:value(c,m)}));
 for(let i=0;i<h.length;i++)for(let j=i+1;j<h.length;j++){const x=h[i],y=h[j];if(piece(x,m)||piece(y,m))options.push({cards:[x,y],value:value(x,m)+value(y,m)});else if(x.suit===y.suit)options.push({cards:[x,y],value:20+value(x,m)+value(y,m)});}
 return options.find(o=>o.value===target)?.cards||h;}
function settledTricks(tricks,mano){const a=tricks[0]?.winner,b=tricks[1]?.winner;if(tricks.length<2)return null;if(a&&(!b||a===b))return a;if(!a&&b)return b;if(tricks.length<3)return null;return tricks[2].winner||a||team(mano);}
function newTeamSession(code,players,targetPoints,creditMatch,now=Date.now()){
 const s={code,hands:{},originals:{},truth:{},drawPool:deck(),room:{mode:'2v2',managedCredits:true,creditMatch,deviceMode:'two',status:'drawing',createdAt:now,matchNumber:creditMatch.matchNumber||1,targetPoints,table:players.player1,players,teams:{player1:['player1','player3'],player2:['player2','player4']},scores:{player1:0,player2:0},handNumber:0,trickNo:1,playedCount:0,tricks:[],trickCards:[],feed:[],trucoLevel:1,flors:{},timeoutCounts:{},openingDraw:{cards:{},endsAt:now+60000}}};createTeamReferee(s,{now}).start();return s;
}
function createTeamReferee(s,{now=Date.now(),deckFactory=deck}={}){
 const r=s.room;
 // Realtime Database omits empty collections and null fields on a round-trip.
 r.tricks=Array.isArray(r.tricks)?r.tricks:Object.values(r.tricks||{});r.trickCards=Array.isArray(r.trickCards)?r.trickCards:Object.values(r.trickCards||{});
 r.flors??={};r.timeoutCounts??={};r.playedBy??={};r.folded??={};r.feed??=[];s.hands??={};s.originals??={};s.truth??={};
 if(r.openingDraw)r.openingDraw.cards??={};
 // Recount every envido from the dealt cards, so a hand saved with an older count cannot block the table.
 if(r.status==='started'&&r.muestra)for(const q of SEATS)if(s.originals[q])s.truth[q]=envido(s.originals[q],r.muestra);
 const feed=text=>{r.feed=[{text,time:now},...(r.feed||[])].slice(0,12);};
 // A flor sung right after an envido call (the same moment) keeps that call as "before": it is still shown a second over its caller.
 const notice=(p,text)=>{const prev=r.callNotice,before=/flor/i.test(text)&&prev&&prev.from!==p&&/envido/i.test(prev.text||'')&&prev.handNumber===r.handNumber&&now-prev.time<1000?{from:prev.from,text:prev.text,spoken:prev.spoken}:null;
  r.callNotice={id:crypto.randomUUID(),from:p,text,spoken:text,time:now,handNumber:r.handNumber,trickNo:r.trickNo,...(before?{before}:{})};};
 const active=p=>!r.folded?.[p];
 const members=t=>ordered(r.mano||'player1').filter(p=>team(p)===t&&active(p));
 // Once a flor is sung, the others who hold one sing it before the next card;
 // after that card nobody can sing flor in this hand.
 const canSing=q=>active(q)&&!r.florClosed&&r.flors?.[q]==null&&(r.playedBy?.[q]||0)===0&&flower(s.originals[q]||[],r.muestra);
 // Holding an unsung flower, no card can be thrown until it is sung.
 const owesFlor=q=>canSing(q)&&!r.florSettled;
 const holdsFlor=q=>r.flors?.[q]!=null||canSing(q);
 // The envido goes to whoever on that side holds an unsung flor: they must sing it, which cancels the envido.
 // A flor call (flor, con flor envido, contra flor) is answered by the pie when they hold a flower, else by the
 // last teammate who holds one; the points are then declared from the mano.
 const responder=(t,flor=false,kind=null)=>{const list=members(t);if(kind==="envido")return list.filter(canSing).at(-1)||list.at(-1);if(!flor)return list.at(-1);return list.filter(holdsFlor).at(-1)||list.at(-1);};
 // The highest sung flower (of a team, if given); ties go to the earlier seat from the mano.
 const bestFlor=t=>ordered(r.mano||'player1').filter(q=>r.flors?.[q]!=null&&active(q)&&(!t||team(q)===t)).reduce((a,q)=>!a||florValue(s.originals[q],r.muestra)>florValue(s.originals[a],r.muestra)?q:a,null);
 function resume(bet){r.pendingBet=bet||null;if(bet&&!active(bet.responder))bet.responder=responder(opponent(bet.callerTeam),bet.type==='flor',bet.type);}
 const rest=()=>Math.max(1,r.targetPoints-Math.max(...Object.values(r.scores)));
 // The envido never plays for more than the leader still needs to win the match.
 // Raises never go down: any number of envidos, then any number of real envidos, then the falta (nothing after it).
 // When the leader needs a single point, only the falta envido is offered; when they need two, only the
 // envido, answered with quiero or no quiero (no raises).
 const envidoRaiseKinds=b=>{const calls=b.calls?.length?b.calls:[b.called||'envido'];if(b.revealMode||calls.includes('falta'))return [];if(rest()===1)return ['falta'];if(rest()===2)return [];return calls.includes('real')?['real','falta']:['envido','real','falta'];};
 const envidoStake=(kind,base=0)=>kind==='falta'?rest():Math.min(base+(kind==='real'?3:2),rest());
 // Short lines for the points history: "1 punto por envido no querido", "3 puntos por retruco".
 const pts=n=>Number(n)===1?'1 punto':n+' puntos',trucoName=l=>({1:'truco',2:'truco',3:'retruco',4:'vale cuatro'})[l]||'truco',envidoName=k=>({envido:'envido',real:'real envido',falta:'falta envido'})[k]||'envido';
 // The history records the points actually added (the score never passes the target), as in 1v1.
 function award(t,n,detail){const before=r.scores[t];r.scores[t]=Math.min(r.targetPoints,before+n);if(r.scores[t]>=r.targetPoints&&!r.firstToTarget)r.firstToTarget=t;r.handScoreEntries??=[];r.handScoreEntries.push({player:t,points:r.scores[t]-before,detail});feed(detail);}
 // The flowers whose points went to a team are all shown: the winner's and the sung ones of their partner.
 function evidence(){const groups=[];for(const p of r.florWinner?ordered(r.mano||'player1').filter(q=>team(q)===team(r.florWinner)&&(q===r.florWinner||r.flors?.[q]!=null)):Object.keys(r.flors||{}))groups.push({player:p,name:r.players[p].name,cards:s.originals[p],label:'FLOR'+(r.florCompared?' · '+florValue(s.originals[p],r.muestra):'')});
  // Somebody who said wrong flor points: their flower and what they said.
  const fa=r.florAudit;if(fa?.liar&&r.players[fa.liar])groups.push({player:fa.liar,name:r.players[fa.liar].name,cards:s.originals[fa.liar],label:'DIJO MAL LOS PUNTOS DE LA FLOR: DIJO '+fa.reveals[fa.liar]+' Y TENÍA '+fa.liarTruth,liar:true});if(r.envidoAudit){const a=r.envidoAudit;
  // Somebody who lied: their cards and what they said, not the winner's (as in 1v1).
  if(a.liar&&r.players[a.liar])groups.push({player:a.liar,name:r.players[a.liar].name,cards:envidoCards(s.originals[a.liar],r.muestra),label:'DIJO MAL LOS PUNTOS: DIJO '+a.reveals[a.liar]+' Y TENÍA '+s.truth[a.liar],liar:true});
  else{const p=a.winner;groups.push({player:p,name:r.players[p].name,cards:envidoCards(s.originals[p],r.muestra),label:a.value+' TANTOS'});}}return groups;}
 function finish(winner,points,reason=''){
  if(r.status!=='started')return;
  if(r.envidoAudit&&!r.envidoAudit.settled){
   const a=r.envidoAudit,liar=a.order.find(p=>a.reveals[p]>=0&&a.reveals[p]!==s.truth[p]);
   if(liar){winner=opponent(team(liar));points=points||r.trucoLevel||1;const candidates=ordered(r.mano).filter(p=>team(p)===winner);a.winner=candidates.reduce((best,p)=>s.truth[p]>s.truth[best]?p:best,candidates[0]);a.value=s.truth[a.winner];reason=pts(points)+(r.trucoLevel>1?' por '+trucoName(r.trucoLevel):' de la mano')+' ('+r.players[liar].name+' dijo mal los puntos del envido)';}
   if(liar)a.liar=liar;award(team(a.winner),a.stake,pts(a.stake)+' por '+envidoName(a.called)+(liar?' ('+r.players[liar].name+' dijo mal los puntos: dijo '+a.reveals[liar]+' y tenía '+s.truth[liar]+')':''));a.settled=true;
  }
  if(r.florAudit&&!r.florAudit.settled){
   const a=r.florAudit,truth=q=>florValue(s.originals[q],r.muestra),liar=a.order.find(q=>a.reveals[q]>=0&&a.reveals[q]!==truth(q));
   const t=liar?opponent(team(liar)):team(a.winner);
   // Whoever said wrong flor points also loses the hand, as with the envido.
   if(liar){a.liar=liar;a.liarTruth=truth(liar);r.florWinner=bestFlor(t)||a.winner;r.florCompared=true;winner=t;points=points||r.trucoLevel||1;reason=pts(points)+(r.trucoLevel>1?' por '+trucoName(r.trucoLevel):' de la mano')+' ('+r.players[liar].name+' dijo mal los puntos de la flor)';}
   award(t,a.stakes[t],a.details[t]+(liar?' ('+r.players[liar].name+' dijo mal los puntos de la flor: dijo '+a.reveals[liar]+' y tenía '+a.liarTruth+')':''));a.settled=true;
  }
  if(r.florDeferred&&!r.florSettled){
   const best=ordered(r.mano).filter(p=>r.flors[p]!=null).reduce((a,p)=>!a||florValue(s.originals[p],r.muestra)>florValue(s.originals[a],r.muestra)?p:a,null);
   if(best){award(team(best),r.florDeferred,pts(r.florDeferred)+' por flor');r.florWinner=best;r.florCompared=true;}r.florSettled=true;
  }
  if(points)award(winner,points,reason||pts(points)+(r.trucoLevel>1?' por '+trucoName(r.trucoLevel):' de la mano'));
  r.lastHandScore={handNumber:r.handNumber,totals:Object.fromEntries(['player1','player2'].map(t=>[t,(r.handScoreEntries||[]).filter(e=>e.player===t).reduce((n,e)=>n+e.points,0)])),entries:r.handScoreEntries||[],names:{player1:'Equipo 1',player2:'Equipo 2'},time:now};
  r.handScoreHistory=[...(r.handScoreHistory||[]),r.lastHandScore].slice(-60);
  r.turn=null;r.turnClock=null;r.pendingBet=null;r.pendingNextHand=null;r.resolvingTrick=false;r.resolutionEndsAt=null;
  const groups=evidence(),won=r.firstToTarget||['player1','player2'].find(t=>r.scores[t]>=r.targetPoints);
  r.endReveal={groups,endsAt:now+3000,done:!groups.length};
  r.status=won?'complete':'revealing';if(won)r.matchResult={winner:won,reason};
 }
 function checkWin(){const t=['player1','player2'].find(t=>r.scores[t]>=r.targetPoints);if(t){finish(t,0,'Partida ganada.');return true;}return false;}
 function deal(dealer=r.dealer||'player4'){
  // Same flower limits as 1 vs 1 (a 10: 2, a 20: 3, 30 and 40: 4, 50: 5, 60: 6; never 3 hands in a row):
  // the deal stays random and is dealt again only when it breaks them.
  const limit={10:2,20:3,30:4,40:4,50:5,60:6}[r.targetPoints]||Math.max(2,Math.round((Number(r.targetPoints)||30)/10));
  const allowed=cards=>!s.florCount||!r.handNumber||SEATS.every((p,i)=>!flower(cards.slice(i*3,i*3+3),cards[12])||((s.florCount[p]||0)<limit&&(s.florRun?.[p]||0)<2));
  let cards=deckFactory();for(let tries=0;tries<60&&!allowed(cards);tries++)cards=deckFactory();
  r.dealer=dealer;r.mano=nextSeat(dealer);r.handNumber++;r.status='started';r.turn=r.mano;
  s.hands=Object.fromEntries(SEATS.map((p,i)=>[p,cards.slice(i*3,i*3+3)]));s.originals=structuredClone(s.hands);r.muestra=cards[12];s.truth=Object.fromEntries(SEATS.map(p=>[p,envido(s.hands[p],r.muestra)]));
  // Flowers dealt to each seat in this match (sung or not): shown when it ends.
  if(r.handNumber<=1){s.florCount={};s.florRun={};}
  if(s.florCount){s.florRun??={};for(const p of SEATS){const had=flower(s.hands[p],r.muestra);if(had)s.florCount[p]=(s.florCount[p]||0)+1;s.florRun[p]=had?(s.florRun[p]||0)+1:0;}}
  Object.assign(r,{deckCount:27,trickNo:1,playedCount:0,tricks:[],trickCards:[],folded:{},playedBy:{},trucoLevel:1,lastTrucoTeam:null,pendingBet:null,pendingNextHand:null,resolvingTrick:false,resolutionEndsAt:null,florFollow:null,flors:{},florClosed:false,florSettled:false,florDeferred:null,florWinner:null,florCompared:false,florAudit:null,envidoClosed:false,envidoAudit:null,endReveal:null,handScoreEntries:[],resolvedTrickWinner:null});r.callNotice=null;r.teamSignal=null;feed('Nueva mano. Empieza '+r.players[r.mano].name+'.');
  // A flower is sung for its holder when their turn comes, as if they had pressed FLOR (never on another player's turn).
  autoFlor();
 }
 function clock(){const p=r.pendingBet?.revealMode?r.pendingBet.revealTurn:r.pendingBet?.responder||r.turn;const key=r.status==='started'&&!r.resolvingTrick&&!r.pendingNextHand&&p?`${r.handNumber}:${r.trickNo}:${r.playedCount}:${p}:${r.pendingBet?.id||''}:${r.pendingBet?.revealTurn||''}`:null;if(!key)r.turnClock=null;else if(r.turnClock?.key!==key)r.turnClock={key,player:p,startedAt:now};}
 // A flower already sung counts even if its holder goes to the deck (it is compared and shown when the hand ends);
 // an unsung one does not count. When a whole team leaves, the flowers the other team had not sung yet are sung, scored
 // (3 each) and shown, whatever was played or called before.
 function fold(p){const sings=false;if(r.florFollow?.seat===p)r.florFollow=null;
  r.folded??={};r.folded[p]=true;notice(p,sings?'Flor y me voy al mazo':'Me voy al mazo');if(sings)feed(r.players[p].name+' cantó flor.');feed(r.players[p].name+' se fue al mazo.');const t=team(p);if(!members(t).length){const b=r.pendingBet,w=opponent(t);
  // As in 1v1: the whole team goes to the deck before any card, call or flor: 2 points, or 4 when a
  // rival holds a flower (it is sung: 3 of flor and 1 of the hand).
  const unopened=!r.playedCount&&(Number(r.trucoLevel)||1)===1&&!b&&!r.envidoClosed&&!r.envidoAudit&&!Object.keys(r.flors||{}).length;
  const unsung=members(w).filter(canSing);let side=b;
  if(unsung.length&&b?.type!=='flor'){
   // The flower annuls the envido, as when it is sung in time.
   if(b?.type==='envido'){side=null;feed('La flor anula el envido.');}
   if(r.envidoAudit&&!r.envidoAudit.settled)r.envidoAudit=null;
   for(const q of unsung){r.flors[q]=true;notice(q,'Flor');award(w,3,'3 puntos por flor');}
   r.florFollow=null;r.florWinner=bestFlor(w);r.florSettled=true;r.envidoClosed=true;
  }
  // A plain flor against sung flowers of the team that leaves is compared as "la mía es flor".
  if(b?.type==='flor'&&b.called==='flor'&&!b.revealMode&&Object.keys(r.flors||{}).some(q=>team(q)===t)&&Object.keys(r.flors||{}).some(q=>team(q)===w)){r.florDeferred=b.stake||3;r.envidoClosed=true;}
  else if(side&&side.type!=='truco'){
   // The flowers of a team that went to the deck no longer count: an accepted flor is won whole by the
   // team that stays (not as a "no quiero"); an open one pays the flowers of the team that stays.
   const wFlors=members(w).filter(holdsFlor).length;
   // An envido called by the team that leaves before the answer is paid as if it was accepted and lost.
   const callerLeft=b.type==='envido'&&!b.revealMode&&b.callerTeam===t;
   const n=b.type==='flor'?(b.revealMode?florStake(b,w):b.callerTeam===w?(b.accepted||wFlors*3||3):wFlors*3):(b.revealMode||callerLeft?b.stake:b.accepted)||1;
   if(n)award(w,n,b.type==='flor'?(b.revealMode?florDetail(b,w,n):pts(n)+' por flor')+' (el otro equipo se fue al mazo)':pts(n)+' por '+envidoName(b.called)+(callerLeft?' (el otro equipo se fue al mazo sin esperar la respuesta)':' (el otro equipo se fue al mazo)'));
   if(b.type==='flor'){for(const q of unsung){r.flors[q]=true;notice(q,'Flor');}r.florFollow=null;r.florSettled=true;r.florWinner=bestFlor(w)||null;}r.envidoClosed=true;
  }
  // A truco, retruco or vale cuatro still unanswered that the team leaving called (also under an envido) is won as if accepted.
  const openTruco=b?.type==='truco'?b:b?.suspendedBet?.type==='truco'?b.suspendedBet:null;
  if(openTruco&&openTruco.callerTeam===t&&openTruco.stake>r.trucoLevel)r.trucoLevel=openTruco.stake;
  const points=unopened&&!unsung.length?2:r.trucoLevel;
  r.pendingNextHand={id:'fold:'+crypto.randomUUID(),winner:w,foldPoints:points,endsAt:now+2000,reason:unopened&&!unsung.length?'El otro equipo se fue al mazo antes de jugar o cantar: 2 puntos':'El otro equipo se fue al mazo: '+pts(points)+(r.trucoLevel>1?' del '+trucoName(r.trucoLevel):'')};r.pendingBet=null;r.turn=null;}else if(r.pendingBet?.revealTurn===p){declare(p,0,true);}else if(r.pendingBet?.responder===p){r.pendingBet.responder=responder(t,r.pendingBet.type==='flor');if(!r.pendingBet.responder)resolveSide(false);}else if(r.turn===p){r.turn=nextActive(p);completeTrick();}if(r.turn===p){r.turn=nextActive(p);completeTrick();}}
 // When the pie (the last of the team to play this hand) goes to the deck, the partner goes too. A bot whose
 // partner, a person, goes to the deck also goes, right away. A partner who is not the pie leaving changes nothing.
 function followToDeck(p){const mate=SEATS.find(q=>q!==p&&team(q)===team(p));if(r.status!=='started'||r.pendingNextHand||!active(mate))return;
  const pie=ordered(r.mano||'player1').filter(q=>team(q)===team(p)).at(-1);if(p===pie||(!isBot(p)&&isBot(mate)))fold(mate);}
 const isBot=q=>/^(bot:|house_)/.test(String(r.players?.[q]?.uid||''));
 function nextActive(p){for(let i=0;i<4;i++){p=nextSeat(p);if(active(p))return p;}return null;}
 function completeTrick(){const cards=r.trickCards||[];if(!SEATS.filter(active).every(p=>cards.some(c=>c.playerId===p)))return;
  if(!cards.length)return;const best=Math.max(...cards.map(c=>strength(c.card,r.muestra)));const leaders=cards.filter(c=>strength(c.card,r.muestra)===best);const teams=new Set(leaders.map(c=>team(c.playerId)));const winner=teams.size===1?team(leaders[0].playerId):null;
  r.tricks.push({winner,leader:leaders[0].playerId,cards:structuredClone(cards)});r.resolvedTrickWinner=winner?leaders[0].playerId:cards[0].playerId;r.resolvingTrick=true;r.resolutionEndsAt=now+1500;r.turn=null;
 }
 function play(p,id){if(r.pendingBet||r.turn!==p||!active(p))throw new Error('No te corresponde jugar.');if(owesFlor(p))throw new Error('Tenés flor. Cantala antes de tirar una carta.');const c=s.hands[p].find(c=>c.id===id);if(!c)throw new Error('Esa carta no está en tu mano.');s.hands[p]=s.hands[p].filter(c=>c.id!==id);r.playedBy[p]=(r.playedBy[p]||0)+1;r.playedCount++;r.trickCards.push({playerId:p,name:r.players[p].name,card:c});if(Object.keys(r.flors||{}).length)r.florClosed=true;r.turn=nextActive(p);completeTrick();}
 function flor(p){if(r.flors?.[p]!=null&&!r.florClosed&&!(r.playedBy?.[p]>0))return;if(r.florClosed)throw new Error('Ya se jugó una carta después de la flor: no se puede cantar.');if(!flower(s.originals[p]||[],r.muestra)||r.flors[p]!=null||(r.playedBy?.[p]||0)>0)throw new Error('No podés cantar flor.');
  const pending=r.pendingBet,suspended=pending?.type==='truco'?pending:pending?.suspendedBet||null;
  // A sung flor annuls the envido: a pending one is dropped (only the truco under it stays) and an accepted one is not paid.
  if(pending?.type==='envido'||r.envidoAudit&&!r.envidoAudit.settled){r.envidoAudit=null;feed('La flor anula el envido.');}
  r.flors[p]=true;r.envidoClosed=true;notice(p,'Flor');
  // The partner holding a flower sings it a second later; until then nobody plays, calls or answers.
  followMate(p);
  // A flor already in play: a flower of the calling side joins it; the rival side's first flower defends it.
  if(pending?.type==='flor'&&!pending.revealMode){if(team(p)!==pending.callerTeam&&pending.called==='flor'&&!pending.defended)defend(p,pending);return;}
  // No rival can answer with a flower: it scores now.
  if(!members(opponent(team(p))).some(holdsFlor)){r.callNotice.duration=3000;r.florWinner=p;award(team(p),3,'3 puntos por flor');r.florPaid={...(r.florPaid||{}),[p]:3};r.florSettled=true;resume(suspended);checkWin();return;}
  r.pendingBet={id:crypto.randomUUID(),type:'flor',caller:p,callerTeam:team(p),responder:responder(opponent(team(p)),true),stake:3,accepted:0,called:'flor',suspendedBet:suspended};
 }
 // Only the singer's partner follows on their own. The rival side answers by hand: it defends (FLOR)
 // or attacks (con flor envido, contra flor al resto).
 function followMate(p){const mate=ordered(p).slice(1).find(q=>team(q)===team(p)&&canSing(q));r.florFollow=mate?{seat:mate,at:now+FLOR_FOLLOW_MS}:null;}
 // A truco waits for the flowers: whoever has not played yet and holds one sings it (a second later) before the
 // truco can be answered. The one answering sings right away (autoFlor), so here only the other seats matter.
 function flowersFirst(p){if(Object.keys(r.flors||{}).length||canSing(r.pendingBet.responder))return;const q=ordered(p).slice(1).find(owesFlor);if(q)r.florFollow={seat:q,at:now+FLOR_FOLLOW_MS};}
 // Defending: the rival sings their flower and the word goes back to the side that sang first, which says
 // la mía es flor or attacks; whoever defended can then only say quiero or no quiero.
 function defend(p,b){r.flors[p]=true;b.defended=true;b.caller=p;b.callerTeam=team(p);b.responder=responder(opponent(team(p)),true);b.id=crypto.randomUUID();notice(p,'Flor');followMate(p);}
 // The player whose turn it is (to play, or to answer a call) sings their flower now; the first flor opens it, the rest answer as usual.
 function autoFlor(){if(r.status!=='started'||r.resolvingTrick||r.pendingNextHand||Object.keys(r.flors||{}).length||r.florSettled)return;const b=r.pendingBet;if(b?.revealMode||b?.type==='flor')return;const p=b?b.responder:r.turn;if(!p||!canSing(p))return;
  // Answering an envido, the flower waits a second so the caller first sees their own call.
  if(b?.type==='envido'&&p===b.responder){if(!Number.isFinite(b.florAt))b.florAt=now+1000;if(now<b.florAt)return;}
  flor(p);}
 // The teammate's flower that follows a sung flor; until then the table waits (see action).
 function followFlor(force=false){const f=r.florFollow;if(!f||(!force&&now<f.at))return;r.florFollow=null;if(r.status==='started'&&!r.pendingBet?.revealMode&&canSing(f.seat))flor(f.seat);}
 function call(p,v,timedOut=false){const b=r.pendingBet;
  if(v==='flor'){flor(p);return;}
  if(['yes','no','raise'].includes(v)||v.startsWith('raise-')){if(!b||b.responder!==p||b.revealMode)throw new Error('Le corresponde responder a la mano del equipo.');
   if(b.type!=='flor'&&canSing(p)&&!timedOut)throw new Error('Tenés flor. Cantala antes de responder.');
   // As in 1v1, a simple flor is not declined by someone holding a flower: they sing it or raise.
   if(b.type==='flor'&&v==='no'&&b.called==='flor'&&holdsFlor(p)&&!timedOut)throw new Error('Tenés flor: cantala o subí.');
   if(b.type==='flor'&&v!=='no'&&canSing(p))r.flors[p]=true;
   if(v==='no'){if(b.type==='truco'){r.pendingNextHand={id:'declined:'+crypto.randomUUID(),winner:b.callerTeam,foldPoints:b.stake-1,endsAt:now+2000,reason:pts(b.stake-1)+' por '+trucoName(b.stake)+' no querido'};r.pendingBet=null;r.turn=null;}else resolveSide(false);notice(p,b.type==='flor'&&b.called==='flor'?'Tiene':'No quiero');return;}
   if(v==='raise'||v.startsWith('raise-')){
    if(b.type==='truco'&&v==='raise'&&b.stake<4){r.trucoLevel=b.stake;b.stake++;b.called=b.stake===3?'retruco':'vale4';}
    else if(b.type==='envido'&&envidoRaiseKinds(b).includes(v.slice(6))){b.accepted=b.stake;b.called=v.slice(6);b.calls=[...(b.calls||[]),b.called];b.stake=envidoStake(b.called,b.stake);}
    else if(b.type==='flor'&&['raise-conflor','raise-faltaflor'].includes(v)&&b.called==='flor'){b.accepted=b.stake;b.called=v==='raise-conflor'?'conflor':'falta';b.stake=b.called==='falta'?r.targetPoints:5;}
    // Con flor envido can still go up to contra flor al resto, unless the one answering already defended.
    else if(b.type==='flor'&&v==='raise-faltaflor'&&b.called==='conflor'&&!b.defended){b.accepted=b.stake;b.called='falta';b.stake=r.targetPoints;}
    else throw new Error('No se puede subir ese canto.');
    b.caller=p;b.callerTeam=team(p);b.responder=responder(opponent(team(p)),b.type==='flor',b.type);b.id=crypto.randomUUID();if(b.type==='flor')followMate(p);notice(p,b.type==='truco'?b.stake===3?'Retruco':'Vale cuatro':b.called==='conflor'?'Con flor envido':b.called==='falta'?(b.type==='flor'?'Contra flor al resto':'Falta envido'):b.called==='real'?'Real envido':'Envido');return;
   }
   if(b.type==='truco'){r.trucoLevel=b.stake;r.lastTrucoTeam=b.callerTeam;r.pendingBet=null;notice(p,'Quiero');}
   else if(b.type==='flor'){
    // Two or more flowers: declared from the mano, each one beats the best so far or says son buenas.
    // The rival's first FLOR defends: the side that sang first answers next.
    if(b.called==='flor'&&!b.defended&&b.callerTeam!==team(p)){defend(p,b);return;}
    const order=ordered(r.mano).filter(q=>active(q)&&r.flors[q]!=null);
    if(order.length>=2&&b.called==='flor'){r.florDeferred=b.stake;r.envidoClosed=true;notice(p,'La mía es flor');resume(b.suspendedBet);return;}
    if(order.length<2)resolveSide(true);else{b.revealMode=true;b.reveals={};b.order=order;b.revealTurn=order[0];b.responder=order[0];notice(p,'Quiero');}
   }
   else{b.revealMode=true;b.reveals={};b.order=ordered(r.mano).filter(active);b.revealTurn=b.order[0];b.responder=b.revealTurn;notice(p,'Quiero');}return;
  }
  if(b?!(b.type==='truco'&&b.responder===p&&['envido','real','falta'].includes(v)):r.turn!==p)throw new Error('Esperá tu turno.');
  if(canSing(p))throw new Error('Tenés flor. Cantala primero.');
  // Two points from winning: any envido call (a bot's, an older app's) is played as an envido.
  if(['real','falta'].includes(v)&&rest()===2)v='envido';
  if(['envido','real','falta'].includes(v)&&members(team(p)).some(q=>q!==p&&canSing(q)))throw new Error('Tu compañero tiene flor: no se puede cantar envido.');
  if(['envido','real','falta'].includes(v)){if(r.envidoClosed||r.trucoLevel>1||(r.playedBy?.[p]||0)>0||r.trickNo!==1)throw new Error('El envido ya está cerrado.');r.pendingBet={id:crypto.randomUUID(),type:'envido',caller:p,callerTeam:team(p),responder:responder(opponent(team(p)),false,'envido'),stake:envidoStake(v),accepted:0,called:v,calls:[v],suspendedBet:b||null};}
  else if(['truco','retruco','vale4'].includes(v)){const wanted={truco:2,retruco:3,vale4:4}[v];if(b||wanted!==r.trucoLevel+1||wanted>4||r.lastTrucoTeam===team(p))throw new Error('Ese grito no está disponible.');r.pendingBet={id:crypto.randomUUID(),type:'truco',caller:p,callerTeam:team(p),responder:responder(opponent(team(p))),stake:wanted,called:v};flowersFirst(p);}
  else throw new Error('Canto inválido.');notice(p,({truco:'Truco',retruco:'Retruco',vale4:'Vale cuatro',envido:'Envido',real:'Real envido',falta:'Falta envido'})[v]);
 }
 // Whether n beats the best declaration so far: higher, or equal from an earlier seat from the mano.
const beatsLead=(b,p,n)=>{const lead=leadSeat(b);return !lead||n>b.reveals[lead]||(n===b.reveals[lead]&&b.order.indexOf(p)<b.order.indexOf(lead));};
// The best declaration so far; ties go to the earlier seat from the mano.
 const leadSeat=b=>(b.order||[]).filter(q=>(b.reveals?.[q]??-1)>=0).reduce((a,q)=>!a||b.reveals[q]>b.reveals[a]?q:a,null);
 // Passing while one's own team leads the declarations is "paso", not "son buenas".
 function passWord(b,p){const lead=leadSeat(b);return lead&&team(lead)===team(p)?'Paso':'Son buenas';}
 // Who declares next: someone who has not spoken yet, from the losing side only (a
 // player whose partner already has the best points stays quiet, but speaks if the
 // rivals overtake later).
 const nextDeclarer=(b,p)=>{const lead=leadSeat(b),i=b.order.indexOf(p);return [...b.order.slice(i+1),...b.order.slice(0,i)].find(q=>active(q)&&b.reveals?.[q]===undefined&&!(lead&&team(lead)===team(q)));};
 // As with the envido, any number can be said; ties go to the earlier seat from the mano. The points are
 // checked when the hand ends: the team of the first who said wrong points loses the flor (see finish).
 function declareFlor(p,n,good,timedOut=false){
  const b=r.pendingBet;b.reveals??={};
  const best=Object.values(b.reveals).reduce((m,v)=>Math.max(m,v),-1);
  if(timedOut){b.reveals[p]=-1;notice(p,'Sin tiempo');feed(r.players[p].name+' no dijo los puntos de su flor a tiempo: cuenta como 0.');}
  else{
  if(good&&best<0&&active(p))throw new Error('El mano declara primero los puntos de su flor.');
  if(!good&&(!Number.isInteger(n)||n<0||n>47))throw new Error('Elegí un valor entre 0 y 47.');
  // A flower that does not beat the best one declared can only answer son buenas.
  if(!good&&!beatsLead(b,p,florValue(s.originals[p],r.muestra)))throw new Error('Tu flor no supera la declarada: decí son buenas.');
  if(!good&&!beatsLead(b,p,n))throw new Error('No superás la flor declarada: decí son buenas.');
  const word=good?passWord(b,p):'';b.reveals[p]=good?-1:n;notice(p,good?word:n+' de flor');
  }
  const next=nextDeclarer(b,p);
  if(next){b.revealTurn=next;b.responder=next;return;}
  const winner=b.order.reduce((a,q)=>!a||(b.reveals[q]??-1)>(b.reveals[a]??-1)?q:a,null);
  const stakes=Object.fromEntries(['player1','player2'].map(t=>[t,florStake(b,t)])),details=Object.fromEntries(['player1','player2'].map(t=>[t,florDetail(b,t,stakes[t])]));
  r.florAudit={winner,reveals:{...b.reveals},order:[...b.order],stakes,details,settled:false};r.florWinner=winner;r.florCompared=b.called!=='flor';r.florSettled=true;r.envidoClosed=true;resume(b.suspendedBet);
  // Flor points that would end the match: the hand stops and the points are checked first.
  if(r.scores[team(winner)]+stakes[team(winner)]>=r.targetPoints){r.pendingBet=null;r.turn=null;r.turnClock=null;r.pendingNextHand={id:'flor:'+crypto.randomUUID(),winner:team(winner),foldPoints:0,endsAt:now+2000,reason:''};}
 }
 // Con flor envido accepted: 3 for each flower of the winning team plus 2 (in 1v1 that is the usual 5).
 const teamFlors=t=>Object.keys(r.flors||{}).filter(q=>team(q)===t&&active(q)).length;
 const florStake=(b,t)=>b.called==='conflor'?teamFlors(t)*3+2:b.stake;
 function florDetail(b,t,n){if(b.called!=='conflor')return pts(n)+' por flor';const k=teamFlors(t);return pts(n)+' por con flor envido ('+(k===1?'3 de la flor':k+' flores de 3')+' y 2 del con flor envido)';}
 function resolveSide(accepted){const b=r.pendingBet;if(!b)return;let winner=b.callerTeam,n=b.accepted|| (b.type==='flor'?Object.keys(r.flors).filter(p=>team(p)===b.callerTeam&&active(p)).length*3:1);
  if(accepted){const eligible=ordered(r.mano).filter(p=>r.flors[p]!=null&&active(p));const best=eligible.reduce((a,p)=>!a||florValue(s.originals[p],r.muestra)>florValue(s.originals[a],r.muestra)?p:a,null);winner=team(best);n=florStake(b,winner);r.florCompared=b.called!=='flor';}
  if(b.type==='flor')r.florWinner=accepted?bestFlor():bestFlor(winner);
  award(winner,n,accepted?florDetail(b,winner,n):pts(n)+' por '+(b.type==='flor'?'flor':envidoName(b.called))+' no querido');if(b.type==='flor')r.florSettled=true;r.envidoClosed=true;resume(b.suspendedBet);checkWin();
 }
 function declare(p,n,good,timedOut=false){
  const b=r.pendingBet;if(!b?.revealMode||b.revealTurn!==p)throw new Error('No te corresponde declarar.');
  if(b.type==='flor'){declareFlor(p,n,good,timedOut);return;}
  // Out of time without saying the tantos: as if they had 0 (they do not compete and are not checked).
  if(timedOut){b.reveals??={};b.reveals[p]=-1;notice(p,'Sin tiempo');feed(r.players[p].name+' no dijo sus tantos a tiempo: cuenta como 0.');}
  else{
  if(!good&&(!Number.isInteger(n)||n<0||n>37))throw new Error('Elegí un valor entre 0 y 37.');
  b.reveals??={};if(good&&!Object.values(b.reveals).some(v=>v>=0)&&active(p))throw new Error('El mano declara primero sus tantos.');
  const word=good?passWord(b,p):'';b.reveals[p]=good?-1:n;notice(p,good?word:n+(n===1?' tanto':' tantos'));
  }
  const next=nextDeclarer(b,p);
  if(next){b.revealTurn=next;b.responder=next;return;}
  const best=b.order.reduce((a,q)=>!a||(b.reveals[q]??-1)>(b.reveals[a]??-1)?q:a,null);
  r.envidoAudit={winner:best,value:b.reveals[best],stake:b.stake,called:b.called,reveals:b.reveals,order:b.order,settled:false};r.envidoClosed=true;resume(b.suspendedBet);
  if(r.scores[team(best)]+b.stake>=r.targetPoints){r.pendingBet=null;r.turn=null;r.turnClock=null;r.pendingNextHand={id:'envido:'+crypto.randomUUID(),winner:team(best),foldPoints:0,endsAt:now+2000,reason:''};}
 }
 // When the time runs out without saying the tantos (or the flor points): they count as 0.
 function autoDeclare(p){declare(p,0,true,true);}
 function advance(sing=true){
  if(r.status==='drawing'){deal('player4');r.openingDraw=null;delete s.drawPool;}
  if(r.status==='started'&&r.resolvingTrick&&now>=r.resolutionEndsAt){const w=settledTricks(r.tricks,r.mano);r.resolvingTrick=false;r.resolutionEndsAt=null;if(w)finish(w,r.trucoLevel);else{r.trickCards=[];r.trickNo++;r.callNotice=null;r.teamSignal=null;r.turn=active(r.resolvedTrickWinner)?r.resolvedTrickWinner:nextActive(r.resolvedTrickWinner);}}
  if(r.status==='started'&&r.pendingNextHand&&now>=r.pendingNextHand.endsAt){const b=r.pendingNextHand;finish(b.winner,b.foldPoints,b.reason||'');}
  if(r.status==='complete'&&r.endReveal&&!r.endReveal.done&&now>=r.endReveal.endsAt)r.endReveal.done=true;
  if(r.status==='revealing'&&now>=r.endReveal.endsAt)deal(nextSeat(r.dealer));
  if(r.status==='started'&&!r.resolvingTrick&&!r.pendingNextHand)followFlor();
  if(sing)autoFlor();
  if(r.status==='started'&&r.turnClock&&now-r.turnClock.startedAt>=40000){const p=r.turnClock.player;r.timeoutCounts[p]=(r.timeoutCounts[p]||0)+1;if(r.timeoutCounts[p]>=3){finish(opponent(team(p)),r.targetPoints,'Inactividad.');r.endReveal.done=true;}else if(owesFlor(p)&&!r.pendingBet?.revealMode)fold(p);else if(r.pendingBet?.responder===p&&!r.pendingBet.revealMode)call(p,'no',true);else if(r.pendingBet?.revealMode)autoDeclare(p);else fold(p);}
  clock();return s;
 }
 function signal(p,value){
  const labels={veni:'Vení',juga:'Jugá',grita:'Gritá'};
  const leader=r.mano;
  const mates=ordered(leader).filter(q=>team(q)===team(p)&&active(q));
  if(!labels[value]||mates.length===2&&mates.at(-1)!==p)throw new Error('Solo el pie puede indicar cuando juega su compañero.');
  if(mates.length!==2)return false;
  // The partner already played (or a call came first): a late signal is simply dropped.
  if(r.pendingBet||r.turn!==mates[0])return false;
  if(value==='grita'&&(r.trucoLevel>=4||r.lastTrucoTeam===team(p)))return false;
  r.teamSignal={id:crypto.randomUUID(),from:p,to:r.turn,text:labels[value],value,handNumber:r.handNumber,trickNo:r.trickNo,time:now};
 }
 function action(p,c){if(!SEATS.includes(p))throw new Error('Jugador inválido.');const handBefore=r.handNumber;advance(false);if(c.kind!=='draw'&&handBefore!=null&&r.handNumber!==handBefore)return advance();if(c.kind==='draw'){if(r.status!=='drawing'||r.openingDraw.cards[p])throw new Error('El sorteo cambió.');r.openingDraw.cards[p]=s.drawPool.shift();if(SEATS.every(q=>r.openingDraw.cards[q]))r.openingDraw.resolveAt=now+2000;return advance();}
  // A tap that arrives just after a pause began (a fold, a timeout, a finished trick) is simply dropped.
  if(r.status!=='started'||r.resolvingTrick||r.pendingNextHand){if(r.status==='started'||r.status==='revealing'||r.status==='complete')return advance();throw new Error('Esperá a que termine la pausa.');}if(!active(p))return advance();// While the partner's flower is about to be sung, nobody plays, calls or answers.
  if(c.kind!=='team-signal'&&r.florFollow&&now<r.florFollow.at&&!(c.kind==='call'&&c.value==='flor'&&(p===r.florFollow.seat||r.flors?.[p]!=null)))throw new Error('Esperá un momento: se está cantando flor.');if(c.kind==='team-signal')signal(p,c.value);else if(c.kind==='play')play(p,c.cardId);else if(c.kind==='call')call(p,c.value);else if(c.kind==='fold'){fold(p);followToDeck(p);}else if(c.kind==='declare')declare(p,c.value,c.good===true);else throw new Error('Acción inválida.');return advance();}
 return {action,advance,start:()=>{deal('player4');r.openingDraw=null;delete s.drawPool;clock();return s;}};
}
module.exports={SEATS,team,nextSeat,ordered,piece,strength,flower,florValue,envido,envidoCards,settledTricks,newTeamSession,createTeamReferee};
