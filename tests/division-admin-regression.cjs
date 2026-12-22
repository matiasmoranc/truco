const {test}=require('node:test');const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const A=require('../functions/division-admin.cjs');
const load=()=>import('data:text/javascript;base64,'+Buffer.from(fs.readFileSync(path.join(__dirname,'../divisions.js'),'utf8')).toString('base64'));

test('Admin divisional edits: same table and same closing rules as the game',async()=>{
 const D=await load();
 assert.deepEqual(A.DIVISIONS,D.DIVISIONS);assert.equal(A.SEASON_GAMES,D.SEASON_GAMES);
 // Adding a game from the panel ends up exactly like a real game (except the admin mark on the event).
 for(let div=1;div<=10;div++)for(let n=0;n<512;n++){
  const games=n.toString(2).slice(1).replace(/0/g,'l').replace(/1/g,'w').slice(0,9);
  const raw={div,games,season:3,best:div,cups:{},rivals:{x:1}};
  if(D.divisionState(raw).games!==games)continue;
  for(const won of [true,false]){
   const real=D.applyResult(raw,won,5000),mine=A.editDivision(raw,{op:won?'win':'loss',expected:games,now:5000});
   if(mine.event?.admin){assert.equal(mine.event.admin,true);delete mine.event.admin;}
   assert.deepEqual(mine,real,`div ${div} games ${games} ${won}`);
  }
 }
});
test('Admin divisional edits: take out or flip a game, never with a stale view',()=>{
 const raw={div:3,games:'wlwl',season:2,best:3,rivals:{a:2}};
 let s=A.editDivision(raw,{op:'remove',index:1,expected:'wlwl',now:1});
 assert.equal(s.games,'wwl');assert.equal(s.div,3);assert.deepEqual(s.rivals,{a:2});
 s=A.editDivision(raw,{op:'flip',index:3,expected:'wlwl',now:1});
 assert.equal(s.games,'wlww');
 assert.throws(()=>A.editDivision(raw,{op:'flip',index:0,expected:'wl',now:1}),/cambió/);
 assert.throws(()=>A.editDivision(raw,{op:'remove',index:7,expected:'wlwl',now:1}),/no existe/);
 assert.throws(()=>A.editDivision({div:3,games:'wlwlwlwlwl'.slice(0,10)},{op:'win',expected:'x',now:1}));
 // Flipping a loss into the 7th win of Divisional 3 goes up right then.
 s=A.editDivision({div:3,games:'wwwwwwl',season:1},{op:'flip',index:6,expected:'wwwwwwl',now:9});
 assert.equal(s.div,2);assert.equal(s.games,'');assert.equal(s.event.kind,'up');assert.equal(s.event.admin,true);assert.deepEqual(s.rivals,{});
 // A player with no record yet starts in Divisional 10.
 s=A.editDivision(null,{op:'win',expected:'',now:2});
 assert.equal(s.div,10);assert.equal(s.games,'w');
});
