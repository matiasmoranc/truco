'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {WINS,countWins,winsOfDay,postSvg}=require('../functions/wins-post.cjs');
const {dailyTick,panelData}=require('../functions/division-post.cjs');
const {postJpg,storyTick,publishNow}=require('../functions/division-publish.cjs');
const H=3600000,now=Date.UTC(2026,11,22,13,0);// 10:00 in Uruguay, December 22
// These draw with the functions' own packages: skipped where they are not installed (the apps' cloud build).
const drawing={skip:!require('node:fs').existsSync(require('node:path').join(__dirname,'../functions/node_modules/@resvg/resvg-js'))&&'functions packages not installed'};
function fakeDb(data){
 const reads=[],at=p=>p.split('/').reduce((o,k)=>o?.[k],data),snap=v=>({val:()=>v==null?null:structuredClone(v),exists:()=>v!=null});
 const put=(p,v)=>{const k=p.split('/'),l=k.pop();let o=data;for(const x of k)o=o[x]??={};if(v===null)delete o[l];else o[l]=structuredClone(v);};
 const ref=p=>({get:async()=>{reads.push(p);return snap(at(p));},child:c=>ref(p+'/'+c),set:async v=>put(p,v),update:async v=>{for(const [k,x] of Object.entries(v))put(p+'/'+k,x);},
  atomicUpdate:async f=>{const v=f(at(p)??null);if(v===undefined)return {committed:false};put(p,v);return {committed:true};},
  orderByKey:()=>({endAt:e=>({get:async()=>snap(Object.fromEntries(Object.entries(at(p)||{}).filter(([k])=>k<=e)))}),limitToLast:n=>({get:async()=>snap(Object.fromEntries(Object.entries(at(p)||{}).sort().slice(-n)))})})});
 return {ref,reads};
}
const duel=(winner,loser)=>({mode:'1v1',status:'settled',winner,players:{player1:{uid:loser},player2:{uid:winner}},scores:{player1:3,player2:20}});
const teams=(a,b,extra={})=>({mode:'2v2',status:'reserved',players:{player1:{uid:'a'},player2:{uid:'b'},player3:{uid:'c'},player4:{uid:'bot:1'}},scores:{player1:a,player2:b},...extra});
const world=()=>({handLog:{'2026-12-21':{m1:duel('a','b'),m2:duel('a','house_1'),m3:duel('house_1','b'),m4:teams(12,30),m5:duel('t','a')},'2026-12-22':{m6:duel('b','a')}},
 profiles:{a:{name:'Ana 🔥'},b:{name:'Beto'},c:{name:'Caro'},t:{name:'Prueba'}},adminConfig:{testUsers:{t:true},winsPost:{publish:true}}});
const env=(calls=[])=>({token:'EAA'+'x'.repeat(60),imageUrl:k=>'https://x.test/'+k+'.jpg',wait:async()=>{},jpg:()=>Buffer.from('x'),fetcher:async(url,o)=>{calls.push(url);return {ok:true,status:200,json:async()=>url.includes('status_code')?{status_code:'FINISHED'}:{id:'1'}};}});

test('Wins post: every online game won counts once; in 2 vs 2 for both of the team; not the house, bots or refunds',()=>{
 assert.deepEqual(countWins({1:duel('a','b'),2:duel('a','house_1'),3:duel('house_1','b'),4:teams(12,30),5:teams(30,8,{status:'settled',winner:'a'}),6:{...duel('b','a'),status:'refunded',winner:undefined},7:teams(0,0),8:null}),{a:3,b:1,c:1});
 assert.deepEqual(countWins(null),{});
});
test('Wins post: yesterday only, without test users or hidden ones, best first',async()=>{
 const data=world(),db=fakeDb(data);let post=await WINS.current(db,{hidden:{}},now);
 assert.equal(post.day,'2026-12-21');assert.deepEqual(post.rows.map(r=>[r.name,r.wins]),[['Ana 🔥',2],['Beto',1]]);
 post=await WINS.current(db,{hidden:{a:true}},now);assert.deepEqual(post.rows.map(r=>r.name),['Beto']);
 data.userAccess={b:{blocked:true}};post=await WINS.current(db,{hidden:{}},now);assert.deepEqual(post.rows.map(r=>r.uid),['a']);
});
test('Wins post: the big record is read once, and not kept in the first minutes after midnight',async()=>{
 const db=fakeDb(world());await winsOfDay(db,'2026-12-21',Date.UTC(2026,11,22,3,5));await winsOfDay(db,'2026-12-21',now);await winsOfDay(db,'2026-12-21',now);
 assert.equal(db.reads.filter(p=>p.startsWith('handLog')).length,2);
});
test('Wins post: the picture has the names, the wins and the date, and is a JPG',drawing,()=>{
 const post={day:'2026-12-21',rows:[{name:'Ana <b>',wins:40},{name:'Beto',wins:1}]},svg=postSvg(post);
 assert.match(svg,/Más partidas ganadas/);assert.match(svg,/Lunes 21 de diciembre/);assert.match(svg,/Ana &lt;b&gt;/);assert.match(svg,/>40</);
 assert.deepEqual([...postJpg(post,WINS).subarray(0,3)],[255,216,255]);assert.match(postSvg({rows:[]}),/Todavía no hay/);
});
test('Wins post: its own hour, switch, history and lock; the divisionales are not touched',async()=>{
 const data=world(),db=fakeDb(data),calls=[];data.adminConfig.divisionPost={publish:true,hour:21};
 assert.equal(await dailyTick(db,now-H,WINS),null);assert.equal(await dailyTick(db,now,WINS),'2026-12-22');
 assert.equal(await storyTick(db,env(calls),now,WINS),'ok');assert.equal(await storyTick(db,env(calls),now+H,WINS),null);
 assert.equal(calls.filter(u=>u.endsWith('/media_publish')).length,1);assert.equal(data.winsPosts['2026-12-22'].story.state,'ok');
 assert.equal(data.divisionPosts,undefined);assert.deepEqual(data.adminConfig.divisionPost,{publish:true,hour:21});
 const panel=await panelData(db,now,WINS);assert.equal(panel.hour,10);assert.equal(panel.publish,true);assert.equal(panel.days.length,1);assert.equal(panel.now.rows[0].name,'Ana 🔥');
 await publishNow(db,env(),now,WINS);assert.equal(data.adminConfig.winsPost.last.kind,'manual');
 const off=world();delete off.adminConfig.winsPost;await dailyTick(fakeDb(off),now,WINS);assert.equal(await storyTick(fakeDb(off),env(),now,WINS),null);
});
test('Wins post: with no games it says so, and the server and the panel know it',async()=>{
 await assert.rejects(publishNow(fakeDb({}),env(),now,WINS),/no hay partidas de ayer/);
 const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');assert.match(read('functions/index.cjs'),/\(division\|wins\)-post\(-config\|-publish\)\?\$/);assert.match(read('admin-social.js'),/action:'wins-post'/);
});
test('Wins post: the hour can be half past',async()=>{
 const {validHour,localHour,readConfig}=require('../functions/division-post.cjs');
 assert.deepEqual([0,10,10.5,23.5].map(validHour),[true,true,true,true]);assert.deepEqual([-1,24,10.25,NaN,'10',null].map(validHour),[false,false,false,false,false,false]);
 assert.equal(localHour(now+29*60000),10);assert.equal(localHour(now+30*60000),10.5);
 const data=world(),db=fakeDb(data),calls=[];data.adminConfig.winsPost.hour=10.5;assert.equal((await readConfig(db,WINS)).hour,10.5);
 assert.equal(await dailyTick(db,now,WINS),null);assert.equal(await storyTick(db,env(calls),now,WINS),null);
 const half=now+H/2+2000;assert.equal(await dailyTick(db,half,WINS),'2026-12-22');assert.equal(await storyTick(db,env(calls),half,WINS),'ok');assert.equal(await storyTick(db,env(calls),half+H/2,WINS),null);
 assert.match(fs.readFileSync(path.join(__dirname,'../functions/index.cjs'),'utf8'),/schedule:'0,30 \* \* \* \*'/);
});
test('Who won cups in the divisionales has them counted in the image of yesterday too',async()=>{
 const post=await WINS.current(fakeDb({...world(),divisions:{a:{cups:{1:{at:1},2:{at:2}}},b:{div:3}}}),{hidden:{}},now);
 assert.deepEqual(post.rows.map(r=>r.cups),[2,undefined]);assert.match(postSvg(post),/>2<\/text><rect/);
});
