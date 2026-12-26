const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../team-table-ui.js'),'utf8');
const ui=import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));

test('The dealer deck follows all four seats relative to every viewer',async()=>{
 const {TEAM_SEATS,teamSeatsFor,dealerPosition,positionDealerDeck}=await ui;
 for(const viewer of TEAM_SEATS){
  const seats=teamSeatsFor(viewer);
  for(let i=0;i<4;i++){
   const position=['self','right','partner','left'][i];
   assert.equal(dealerPosition(seats[i],viewer,true),position);
   const felt={append(el){el.parentElement=this;},getBoundingClientRect:()=>({width:390,height:700})},deck={style:{},dataset:{}},sample={style:{},dataset:{}};
   positionDealerDeck(id=>({'felt-area':felt,'deck-stack':deck,'muestra-card':sample}[id]),seats[i],viewer,true);
   assert.equal(deck.parentElement,felt);assert.equal(sample.parentElement,felt);
   assert.equal(deck.dataset.dealerPosition,position);assert.equal(sample.style.zIndex,'3');assert.equal(deck.style.zIndex,'4');
   assert.equal(deck.style.right,'auto');
  }
 }
});
test('The sample is perpendicular, underneath the deck, and its top points inward at every screen size',async()=>{
 const {dealerDeckPose}=await ui;
 for(const [width,height] of [[320,700],[390,760],[1440,900]])for(const teams of [true,false])for(const seat of teams?['self','right','partner','left']:['self','partner']){
  const pose=dealerDeckPose(seat,teams,width,height);
  assert.ok(Math.abs(pose.deckAngle-pose.sampleAngle-90)<1e-10);
  const theta=pose.sampleAngle*Math.PI/180;
  assert.ok(Math.abs(Math.sin(theta)-pose.inwardX)<1e-10);
  assert.ok(Math.abs(-Math.cos(theta)-pose.inwardY)<1e-10);
  assert.ok(pose.left>15&&pose.left<85);
 }
});
test('Lobby lists both teammates and inline join buttons with the correct team',async()=>{
 const {renderTeamLobbySeats}=await ui,safe=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;');
 let html=renderTeamLobbySeats('ABCDE',{players:{player1:{name:'Juan'}}},safe);
 assert.equal((html.match(/data-team="player1"/g)||[]).length,1);
 assert.equal((html.match(/data-team="player2"/g)||[]).length,2);
 assert.ok(html.indexOf('Juan')<html.indexOf('lobby-team-versus'));
 html=renderTeamLobbySeats('ABCDE',{players:{player1:{name:'<Juan>'},player3:{name:'Ana'}}},safe,true);
 assert.equal((html.match(/data-team="player1"/g)||[]).length,0);
 assert.equal((html.match(/ disabled/g)||[]).length,2);
 assert.ok(html.includes('&lt;Juan>'));assert.ok(!html.includes('<Juan>'));
});
test('Selecting a lobby team preserves that choice and repeated clicks cannot switch an in-flight join',()=>{
 const app=fs.readFileSync(path.join(__dirname,'../app.js'),'utf8');
 const fn=app.slice(app.indexOf('function joinOpenRoom('),app.indexOf('function firebaseError('));
 const input={value:'Juan'},context={syncLobbyJoinFeedback(){},document:{querySelectorAll:()=>[]},state:{},$:()=>input,cleanName:s=>s,savedPlayerName:()=>'',enterRoom(){context.calls++;return Promise.resolve();},calls:0};
 require('node:vm').runInNewContext(fn+';joinOpenRoom("ABCDE","player","player2");',context);
 assert.equal(context.state.joinTeam,'player2');assert.equal(context.calls,1);
 context.state.enteringRoom=true;
 require('node:vm').runInNewContext('joinOpenRoom("ABCDE","player","player1");',context);
 assert.equal(context.state.joinTeam,'player2');assert.equal(context.calls,1);
});
test('Two-player and bot decks are to the right of the local or opposite dealer',async()=>{
 const {dealerPosition}=await ui;
 for(const viewer of ['player1','player2']){
  assert.equal(dealerPosition(viewer,viewer),'self');
  assert.equal(dealerPosition(viewer==='player1'?'player2':'player1',viewer),'partner');
 }
});

test('Notices expire and never cross a hand or trick boundary',async()=>{
 const {visibleTeamNotice,teamPie}=await ui;
 const room={handNumber:2,trickNo:1,mano:'player1',trickCards:[]};const n={handNumber:2,trickNo:1,time:1000};
 assert.equal(visibleTeamNotice(n,room,2000),true);assert.equal(visibleTeamNotice(n,room,6000),false);
 assert.equal(visibleTeamNotice(n,{...room,handNumber:3},2000),false);assert.equal(visibleTeamNotice(n,{...room,trickNo:2},2000),false);
 assert.equal(teamPie(room,'player1'),'player3');assert.equal(teamPie({...room,trickCards:[{playerId:'player3'}]},'player1'),'player3');
});
test('Only the creator sees "Usar bot", once under each empty seat of a waiting team table',async()=>{
 const {renderWaitingSeats}=await ui,safe=s=>String(s);
 const room={mode:'2v2',status:'waiting',players:{player1:{name:'Ana'},player2:{name:'Bot',uid:'bot:player2',bot:true}}};
 const creator=renderWaitingSeats(room,'player1',safe);
 assert.deepEqual([...creator.matchAll(/data-add-bot="(player\d)"/g)].map(m=>m[1]).sort(),['player3','player4']);
 assert.ok(/waiting-player[^"]* occupied bot"/.test(creator));
 assert.ok(!/data-add-bot/.test(renderWaitingSeats({...room,players:{...room.players,player3:{name:'Juan'}}},'player3',safe)));
 assert.ok(!/data-add-bot/.test(renderWaitingSeats({...room,status:'closed'},'player1',safe)));
 assert.ok(!/data-add-bot/.test(renderWaitingSeats({status:'waiting',players:{player1:{name:'Ana'}}},'player1',safe)));
});
test('The declaration buttons say "paso" only while my own team leads',async()=>{
 const {teamLeadsDeclaration}=await ui,order=['player2','player3','player4','player1'];
 assert.equal(teamLeadsDeclaration({order,reveals:{}},'player1'),false);
 assert.equal(teamLeadsDeclaration({order,reveals:{player2:27}},'player1'),false);
 assert.equal(teamLeadsDeclaration({order,reveals:{player2:27,player3:31}},'player1'),true);
 assert.equal(teamLeadsDeclaration({order,reveals:{player2:31,player3:31}},'player1'),false);
 assert.equal(teamLeadsDeclaration({order,reveals:{player2:27,player3:-1}},'player2'),true);
});
test('Team decks sit a little farther from the center than before, on every side',async()=>{
 const {dealerDeckPose}=await ui;
 const before={self:[75,52],right:[73,21],partner:[27,21],left:[25,52]};
 for(const [seat,[x,y]] of Object.entries(before)){const pose=dealerDeckPose(seat,true,390,760);assert.ok(Math.hypot(pose.left-50,pose.top-44)>Math.hypot(x-50,y-44));}
});
test('A partner who went to the deck (no cards button) does not break the table drawing',()=>{
 assert.doesNotMatch(source,/querySelector\('\.team-partner-cards'\)\.onclick/);
 assert.match(source,/const partnerCards=i===2\?el\.querySelector\('\.team-partner-cards'\):null;if\(partnerCards\)/);
 const app=fs.readFileSync(path.join(__dirname,'../app.js'),'utf8');
 assert.doesNotMatch(app,/configuración de Firebase|reglas de Firebase/);
 assert.match(app,/try\{applyActionReceipt\(result,code\);\}catch\(error\)\{console\.error\('\[truco:render\]',error\);\}/);
});
test('The 2v2 tally keeps one size, moved or not, and the deck leaves it readable',async()=>{
 const css=fs.readFileSync(path.join(__dirname,'../style.css'),'utf8');
 const rule=css.match(/\.game\.team-mode\.player-mode\.two-device-mode \.mobile-score:not\(\.tally-moved\)\{([^}]*)\}/)[1];
 assert.ok(!/height|width/.test(rule),'its usual place must not change its size');
 const {positionDealerDeck}=await ui;
 // A 390x710 table: a 80x70 deck that would land on the tally when the partner deals.
 const box=(left,top,width,height)=>({left,top,width,height,right:left+width,bottom:top+height});
 const tally=box(12,8,58,150),slot=box(170,209,57,82);
 const card=()=>({style:{},dataset:{},offsetHeight:63,getBoundingClientRect(){const n=v=>v.match(/calc\(([\d.-]+)% \+ ([\d.-]+)px\)/).slice(1).map(Number),[l,x]=n(this.style.left),[t,y]=n(this.style.top);return box(l*3.9+x-40,t*7.1+y-35,80,70);}});
 for(const moved of [false,true]){
  const deck=card(),sample=card(),felt={append(el){el.parentElement=this;},getBoundingClientRect:()=>box(0,0,390,710),querySelector:()=>moved?null:{getBoundingClientRect:()=>tally},querySelectorAll:()=>[]};
  globalThis.document={createElement:()=>({style:{},getBoundingClientRect:()=>slot,remove(){}})};
  positionDealerDeck(id=>({'felt-area':felt,'deck-stack':deck,'muestra-card':sample,'trick-cards':{append(){}}}[id]),'player3','player1',true,'tally-'+moved);
  delete globalThis.document;
  const over=[deck,sample].some(el=>{const b=el.getBoundingClientRect();return b.left<tally.right&&b.right>tally.left&&b.top<tally.bottom&&b.bottom>tally.top;});
  assert.equal(over,moved,moved?'a dragged tally leaves the deck where it always was':'the deck clears the tally');
 }
});
