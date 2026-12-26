const {test}=require('node:test');const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const load=()=>import('data:text/javascript;base64,'+Buffer.from(fs.readFileSync(path.join(__dirname,'../divisions.js'),'utf8')).toString('base64'));
const play=(D,state,results,now=1000)=>{for(const r of results)state=D.applyResult(state,r==='w',now++);return state;};

test('Divisionales: everyone starts in Divisional 10 and 2 wins go up to 9 right then',async()=>{
 const D=await load();
 assert.equal(D.divisionState(null).div,10);
 let s=play(D,null,'lw');assert.equal(s.div,10);assert.equal(s.games,'lw');assert.equal(s.event,null);
 s=play(D,s,'w');assert.equal(s.div,9);assert.equal(s.games,'');assert.deepEqual({...s.event,at:0},{kind:'up',from:10,to:9,wins:2,games:3,need:[0,2],at:0});
});
test('Divisional 10 never goes down; a season of 10 there ends and starts again',async()=>{
 const D=await load();
 // Without wins after 9 games it can no longer go up (2): the season ends there.
 const s=play(D,null,'lllllllll');assert.equal(s.div,10);assert.equal(s.games,'');assert.equal(s.event.kind,'end');assert.equal(s.event.games,9);
});
test('Divisional 7: 3 to stay, 4 to go up; going down happens once 3 can no longer be reached',async()=>{
 const D=await load();const at7={div:7,games:''};
 assert.equal(play(D,at7,'wlwlw w'.replace(' ','')).div,6);
 let s=play(D,at7,'lllllll');assert.equal(s.div,7);assert.equal(s.games.length,7);
 s=play(D,at7,'llllllll');assert.equal(s.div,8);assert.equal(s.event.kind,'down');assert.equal(s.event.games,8);
 s=play(D,at7,'wwwllllll');assert.equal(s.div,7);assert.equal(s.games.length,9);
 s=play(D,s,'l');assert.equal(s.div,7);assert.equal(s.event.kind,'end');assert.equal(s.games,'');
});
test('Divisional 1: 9 wins make a champion with a cup and stay in 1; fewer than 6 goes down',async()=>{
 const D=await load();
 let s=play(D,{div:1},'wwwwlwwwww',5000);assert.equal(s.games,'');assert.equal(s.div,1);assert.equal(s.event.kind,'champ');assert.equal(D.cupCount(s),1);assert.equal(s.best,1);
 s=play(D,s,'wwwwwlwwww',9000);assert.equal(D.cupCount(s),2);
 s=play(D,{div:1},'lllllwwwww');assert.equal(s.div,2);assert.equal(s.event.kind,'down');
});
test('The strip: red goes down, yellow stays, green goes up, gold is champion',async()=>{
 const D=await load();
 assert.equal([1,2,3,4,5,6,7,8,9,10].map(n=>D.stripZone(7,n)).join(''),'ddsuuuuuuu');
 assert.equal([1,2,3,4,5,6,7,8,9,10].map(n=>D.stripZone(10,n)).join(''),'suuuuuuuuu');
 assert.equal([1,2,3,4,5,6,7,8,9,10].map(n=>D.stripZone(1,n)).join(''),'dddddssscc');
});
test('Only a finished online 1 vs 1 between two people counts',async()=>{
 const D=await load();
 const m={status:'settled',winner:'a',players:{player1:{uid:'a'},player2:{uid:'b'}}};
 assert.deepEqual(D.divisionPlayers(m),[{uid:'a',won:true},{uid:'b',won:false}]);
 assert.equal(D.divisionPlayers({...m,mode:'2v2'}),null);
 assert.equal(D.divisionPlayers({...m,house:'player2',players:{player1:{uid:'a'},player2:{uid:'house_juan'}}}),null);
 assert.equal(D.divisionPlayers({...m,players:{player1:{uid:'a'},player2:{uid:'bot:player2'}}}),null);
 assert.equal(D.divisionPlayers(m,{tournament:true}),null);
 assert.equal(D.divisionPlayers({...m,status:'refunded'}),null);
 assert.equal(D.divisionPlayers({...m,winner:null}),null);
});
test('The table server adds divisionales once per game and the notebook opens every 1 vs 1 between people',()=>{
 const room=fs.readFileSync(path.join(__dirname,'../cloudflare/src/table-room.js'),'utf8');
 assert.match(room,/this\.awardDivisions\(award,!!t\)/);
 assert.match(room,/'divisionAwards\/'\+m\.id/);
 assert.match(room,/!isHouseUid\(m\.player1\)&&!String\(m\.player1\)\.startsWith\('bot:'\)&&!isHouseUid\(uid\)\)return true/);
 const rules=JSON.parse(fs.readFileSync(path.join(__dirname,'../firebase.database.rules.json'),'utf8')).rules;
 assert.equal(rules.divisions.$uid['.read'],'auth != null');assert.equal(rules.divisions.$uid['.write'],false);
 assert.equal(rules.divisionAwards['.read'],false);
});
test('Divisionales open at level 6: the server needs both people at 6 and the levels list shows it',async()=>{
 const D=await load();assert.equal(D.DIVISION_LEVEL,6);
 const room=fs.readFileSync(path.join(__dirname,'../cloudflare/src/table-room.js'),'utf8');
 assert.match(room,/if\(levels\.some\(level=>level<DIVISION_LEVEL\)\)return;/);
 const L=await import('data:text/javascript;base64,'+Buffer.from(fs.readFileSync(path.join(__dirname,'../levels.js'),'utf8')).toString('base64'));
 assert.ok(L.unlocks().some(u=>u.kind==='feature'&&u.id==='divisionales'&&u.level===6));
});
test('Against the same person only the first 2 games count in each divisional, and a new divisional starts again',async()=>{
 const D=await load();
 let s=D.applyResult({div:8},true,1,'b');s=D.applyResult(s,false,2,'b');
 assert.equal(s.rivals.b,2);assert.equal(D.rivalFull(s,'b'),true);
 assert.equal(D.applyResult(s,true,3,'b'),undefined,'the third game against b does not count');
 s=D.applyResult(s,true,4,'c');assert.equal(s.games,'wlw');assert.equal(s.rivals.c,1);
 s=D.applyResult(s,true,5,'d');s=D.applyResult(s,true,6,'e');assert.equal(s.div,7);assert.deepEqual(s.rivals,{},'promotion starts the count again');
 assert.equal(D.rivalFull(s,'b'),false);
 // A season that ends in the same divisional keeps the count.
 let e={div:9,games:'lllllll',rivals:{x:1}};e=D.applyResult(e,false,6,'y');e=D.applyResult(e,false,7,'z');
 assert.equal(e.event.kind,'down');assert.deepEqual(e.rivals,{});
 const room=fs.readFileSync(path.join(__dirname,'../cloudflare/src/table-room.js'),'utf8');
 assert.match(room,/applyResult\(current,won,now,rival,rules,plans\[uid\]\)/);
});
test('The admin panel has a Divisionales tab fed by adminConsole',()=>{
 const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
 assert.match(read('functions/index.cjs'),/action==='divisions'/);
 assert.match(read('admin.html'),/data-tab="divisions"/);
 assert.match(read('admin.js'),/installDivisionsTab/);
 assert.match(read('admin-divisions.js'),/action:'divisions'/);
});
test('No level congratulations after level 30, and both celebrations wait for any open window',()=>{
 const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
 const level=read('profile-level.js'),div=read('divisions-ui.js');
 assert.match(level,/level>previous&&level<=DIAMOND_LEVEL\)celebrate/);
 assert.match(level,/if\(document\.querySelector\('dialog\[open\]'\)\)\{setTimeout\(show,1500\)/);
 assert.match(div,/if\(document\.querySelector\('dialog\[open\]'\)\)\{setTimeout\(open,1500\)/);
});

test('A season ends early only when nothing is left to play for',async()=>{
 const D=await load();
 // Divisional 1 (6 to stay, 9 champion): 6 of 9 already stays, and 3 more wins no longer fit in 1 game.
 let s=play(D,{div:1,games:'l'},'lwwwwlww');assert.equal(s.div,1);assert.equal(s.games,'');assert.equal(s.event.kind,'end');assert.equal(s.event.games,9);assert.equal(s.event.wins,6);
 // 7 of 7 can still reach 9: it goes on.
 s=play(D,{div:1},'wwwwwww');assert.equal(s.games.length,7);
 // Still a chance to go down or to stay: it goes on, even when going up is impossible.
 s=play(D,{div:7},'lllllll');assert.equal(s.games.length,7);
 // Stays already and can still go up: it goes on.
 s=play(D,{div:7},'wwwlll');assert.equal(s.games.length,6);
 // Divisional 5 (3 to stay, 5 to go up): 3 of 8 can still reach 5; 3 of 9 cannot, and it ends there.
 s=play(D,{div:5,games:'w'},'wwlllll');assert.equal(s.games.length,8);
 s=play(D,s,'l');assert.equal(s.games,'');assert.equal(s.event.kind,'end');assert.equal(s.div,5);assert.equal(s.event.games,9);
 // A season saved before this rule that is already decided starts the next one, and the game counts there.
 const old={div:1,games:'llwwwwlww',season:4};
 assert.equal(D.divisionState(old).games,'');assert.equal(D.divisionState(old).season,5);
 s=D.applyResult(old,true,50);assert.equal(s.games,'w');assert.equal(s.div,1);
});
test('From Divisional FULL_FROM to 1 the 10 games are always played, and the last one decides',async()=>{
 const now=await load();assert.equal(now.FULL_FROM,0,'nobody plays 10 without choosing it until the apps with 1.0.25 are out');
 const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');assert.match(read('functions/division-admin.cjs'),/FULL_FROM=0;/);
 // The rule itself, with the 5 it goes back to.
 const D=await import('data:text/javascript,'+encodeURIComponent(read('divisions.js').replace('FULL_FROM=0;','FULL_FROM=5;')));
 for(let div=1;div<=5;div++)for(let n=0;n<1024;n++){
  const results=n.toString(2).padStart(10,'0').replace(/0/g,'l').replace(/1/g,'w'),wins=D.winsOf(results),[stay,up]=D.DIVISIONS[div];
  let s=play(D,{div},results.slice(0,9));
  assert.equal(s.games,results.slice(0,9));assert.equal(s.event??null,null);assert.equal(D.divisionState(s).games,s.games,'nothing is lost when it is read');
  s=play(D,s,results[9]);assert.equal(s.games,'');assert.equal('full' in s,false);assert.equal(s.event.games,10);assert.equal(s.event.wins,wins);
  assert.equal(s.event.kind,wins>=up?(div===1?'champ':'up'):wins<stay?'down':'end');
  assert.equal(s.div,wins>=up?Math.max(1,div-1):wins<stay?div+1:div);assert.equal(D.cupCount(s),div===1&&wins>=up?1:0);
 }
 // From 6 to 10, as always: it ends as soon as it is decided.
 assert.equal(play(D,{div:6},'wwww').div,5);assert.equal(play(D,{div:6},'llllllll').div,7);
 // Going up from 6 starts a full season; going down from 5 starts one of the others.
 let s=play(D,play(D,{div:6},'wwww'),'wwwww');assert.equal(s.div,5);assert.equal(s.full,true);
 s=play(D,play(D,{div:5},'llllllllll'),'w');assert.equal(s.div,6);assert.equal('full' in s,false);
 // A season already going ends the old way, and the next one is full.
 s=play(D,{div:3,games:'www'},'wwww');assert.equal(s.event.kind,'up');assert.equal(s.event.games,7);assert.equal(D.divisionState(s).full,true);
 assert.equal('full' in play(D,{div:3,games:'www'},'w'),false);
});
