'use strict';
// Each player chooses, for every divisional: always the 10 games, or only the needed ones (divisionPlan/{uid}).
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8'),load=import('data:text/javascript,'+encodeURIComponent(read('divisions.js'))),A=require('../functions/division-admin.cjs');
const play=(D,raw,results,plan)=>[...results].reduce((r,x)=>D.applyResult(r,x==='w',1000,null,D.DIVISIONS,plan),raw);
test('Plan: without choosing, the ten games from FULL_FROM to 1 and only the needed ones in the rest',async()=>{
 const D=await load;for(let div=1;div<=10;div++)for(const plan of [undefined,null,'x'])assert.equal(play(D,{div},'w',plan).full===true,div<=D.FULL_FROM,div+' '+plan);
});
test('Plan: the choice is for every divisional, and never changes the wins asked for',async()=>{
 const D=await load;
 for(let div=1;div<=10;div++){
  const up=D.DIVISIONS[div][1],full=play(D,{div},'w'.repeat(9),'full');assert.equal(full.games.length,9);assert.equal(full.event??null,null);
  const end=play(D,full,'l','full');assert.equal(end.event.kind,div===1?'champ':'up');assert.equal(end.event.games,10);
  const short=play(D,{div},'w'.repeat(up),'short');assert.equal(short.event.kind,div===1?'champ':'up');assert.equal(short.event.games,up);
  // The same ten games end the same way with both choices.
  for(let n=0;n<1024;n+=7){const g=n.toString(2).padStart(10,'0').replace(/0/g,'l').replace(/1/g,'w');let s={div};for(const x of g){s=D.applyResult(s,x==='w',1,null,D.DIVISIONS,'short');if(s.event)break;}
   assert.equal(s.event.kind+s.event.to,(e=>e.kind+e.to)(play(D,{div},g,'full').event));}
 }
});
test('Plan: a season already going ends the way it began; the next one takes the choice',async()=>{
 const D=await load;
 let s=play(D,{div:3},'www','full');assert.equal(s.full,true);s=play(D,s,'wwww','short');assert.equal(s.games.length,7);assert.equal(D.divisionState(s,D.DIVISIONS,'short').full,true);
 s=play(D,s,'lll','short');assert.equal(s.event.games,10);assert.equal('full' in play(D,s,'w','short'),false);
 s=play(D,{div:8},'ww');s=play(D,s,'ww','full');assert.equal(s.event.kind,'up');assert.equal(play(D,s,'w','full').full,true);
});
test('Plan: the panel closes seasons as the table does, with either choice',async()=>{
 const D=await load;
 for(const plan of [null,'full','short'])for(let div=1;div<=10;div++)for(const games of ['','w','wwl','wwwl','lllllll','wwwwwwwww']){
  for(const full of [false,true]){const raw={div,games,season:2,best:div,cups:{},rivals:{},...(games&&full?{full}:{})};if(D.divisionState(raw,D.DIVISIONS,plan).games!==games)continue;
   const a=A.editDivision(raw,{op:'win',expected:games,now:5,plan});if(a.event?.admin)delete a.event.admin;assert.deepEqual(a,D.applyResult(raw,true,5,null,D.DIVISIONS,plan));}}
});
test('Plan: only its owner reads and writes it, with one of the two values, and the server uses it',()=>{
 const r=JSON.parse(read('firebase.database.rules.json')).rules.divisionPlan.$uid;assert.match(r['.read'],/auth\.uid == \$uid/);assert.match(r['.write'],/auth\.uid == \$uid/);assert.equal(r['.validate'],"newData.val() === 'full' || newData.val() === 'short'");
 assert.match(read('cloudflare/src/table-room.js'),/db\.get\('divisionPlan\/'\+uid\)/);assert.match(read('divisions-ui.js'),/'divisionPlan\/'\+uid\),value/);assert.match(read('functions/self-deletion.cjs'),/'divisionPlan'/);
});
