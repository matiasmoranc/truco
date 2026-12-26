'use strict';
// The rules of the divisionales set in the admin panel (divisionRules): a season keeps the ones it began with.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const A=require('../functions/division-admin.cjs'),{buildPost}=require('../functions/division-post.cjs');
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
const load=()=>import('data:text/javascript;base64,'+Buffer.from(read('divisions.js')).toString('base64'));
const NEW={10:[0,2],9:[3,5],8:[3,5],7:[4,6],6:[3,4],5:[3,5],4:[4,6],3:[5,7],2:[6,8],1:[7,10]};
const play=(D,s,results,rules)=>{let t=1000;for(const r of results)s=D.applyResult(s,r==='w',t++,null,rules);return s;};

test('Rules: without a saved record (or with a broken one) the ones of always apply; server and panel agree',async()=>{
 const D=await load(),record=A.rulesRecord(NEW,7);
 for(const raw of [null,{},{d1:'x',d2:[9,3],d3:[1.5,4],d10:[1,2]}]){assert.deepEqual(D.cleanRules(raw),D.DIVISIONS);assert.deepEqual(A.cleanRules(raw),D.DIVISIONS);}
 assert.equal(record.at,7);assert.deepEqual(D.cleanRules(record),NEW);assert.deepEqual(A.cleanRules(record),NEW);
 const some=D.cleanRules({d2:[6,8],d3:[9,9]});assert.deepEqual(some[2],[6,8]);assert.deepEqual(some[3],D.DIVISIONS[3]);
});
test('Rules: impossible numbers are refused',()=>{
 for(const [d,n] of [[2,[8,8]],[2,[9,8]],[2,[0,8]],[2,[5,11]],[2,['5',8]],[10,[1,2]],[10,[0,0]],[5,undefined]])assert.throws(()=>A.rulesRecord({...NEW,[d]:n}),new RegExp('Divisional '+d+':'));
});
test('Rules: a change in the middle of a season moves nobody, whatever the season',async()=>{
 const D=await load();
 // Every season already going (with the rules written, or from before they were) ends exactly as without the change.
 for(let div=1;div<=10;div++)for(let n=2;n<512;n++){
  const games=n.toString(2).slice(1).replace(/0/g,'l').replace(/1/g,'w');
  if(D.divisionState({div,games}).games!==games)continue;
  for(const raw of [{div,games,season:3},{div,games,season:3,need:D.DIVISIONS[div]}]){
   assert.equal(D.divisionState(raw,NEW).games,games);
   for(const won of [true,false])assert.deepEqual(D.applyResult(raw,won,5000,'r',NEW),D.applyResult(raw,won,5000,'r'));
  }
 }
});
test('Rules: the next season takes the new ones with its first game, and keeps them after another change',async()=>{
 const D=await load();
 let s=play(D,{div:2,games:''},'wwww');assert.deepEqual(s.need,[5,8]);
 s=play(D,s,'wlll',NEW);assert.equal(s.event.kind,'end');assert.equal(s.div,2);assert.equal(s.games,'');assert.equal('need' in s,false);
 assert.deepEqual(D.divisionState(s,NEW).need,[6,8]);
 // 5 of 10 stayed with the old rules; with the new ones it goes down.
 s=play(D,s,'wwwww',NEW);assert.deepEqual(s.need,[6,8]);assert.equal(play(D,s,'lllll',NEW).div,3);
 assert.equal(play(D,s,'lllll').div,3,'a later change does not reach it either');
 // Going up: the next divisional asks for today's.
 s=play(D,{div:8,games:''},'wwwww',NEW);assert.equal(s.div,7);assert.deepEqual(s.event.need,[3,5]);assert.deepEqual(D.divisionState(s,NEW).need,[4,6]);
 // Firebase gives {0:…,1:…} or an array: both read the same.
 assert.deepEqual(D.divisionState({div:2,games:'w',need:{0:6,1:8}}).need,[6,8]);
 // Champion with 10 of 10.
 s=play(D,{div:1,games:''},'wwwwwwwww',NEW);assert.equal(s.games.length,9);s=play(D,s,'w',NEW);assert.equal(s.event.kind,'champ');assert.equal(D.cupCount(s),1);
});
test('Rules: fixing a season from the panel counts the same as a real game, with new rules too',async()=>{
 const D=await load();
 for(let div=1;div<=10;div++)for(let n=1;n<1024;n++){
  for(const full of [false,true]){
  const games=n.toString(2).slice(1).replace(/0/g,'l').replace(/1/g,'w'),raw={div,games,season:3,best:div,cups:{},rivals:{x:1},need:NEW[div],...(full?{full}:{})};
  if(D.divisionState(raw,NEW).games!==games)continue;
  for(const won of [true,false]){const mine=A.editDivision(raw,{op:won?'win':'loss',expected:games,now:5000,rules:NEW});if(mine.event?.admin)delete mine.event.admin;assert.deepEqual(mine,D.applyResult(raw,won,5000,null,NEW));}}
 }
});
test('Rules: the Instagram image says what each season really needs',()=>{
 const post=buildPost({a:{div:2,games:'ww'},b:{div:2,games:'ww',need:[6,9]},c:{div:3,games:''}},{a:'A',b:'B',c:'C'},{rules:NEW});
 assert.deepEqual(post.rows.map(r=>[r.uid,...r.need]),[['a',5,8],['b',6,9],['c',5,7]]);
});
test('Rules: only the server writes them, players read them, and the table server uses them',()=>{
 const rules=JSON.parse(read('firebase.database.rules.json')).rules;
 assert.deepEqual(rules.divisionRules,{'.read':'auth != null','.write':false});assert.deepEqual(rules.divisionRulesLog,{'.read':false,'.write':false});
 const room=read('cloudflare/src/table-room.js');assert.match(room,/db\.get\('divisionRules'\)/);assert.match(room,/applyResult\(current,won,now,rival,rules,plans\[uid\]\)/);
 assert.match(read('functions/index.cjs'),/action==='division-rules'/);assert.match(read('admin-divisions.js'),/action:'division-rules'/);assert.match(read('divisions-ui.js'),/'divisionRules'/);
});
