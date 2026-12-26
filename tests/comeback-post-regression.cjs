'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {comeback,hasCards,eventsOf,buildScene,callOf,handsOf,pieceOrder,cardStrength}=require('../functions/comeback-scene.cjs');
const {COMEBACK,bestComebacks,videoKey}=require('../functions/comeback-post.cjs');
const {dailyTick,panelData}=require('../functions/division-post.cjs'),{storyTick,publishNow,serveImage,StoryError}=require('../functions/division-publish.cjs');
const F=path.join(__dirname,'../functions'),drawing={skip:!fs.existsSync(path.join(F,'node_modules/@resvg/resvg-js'))&&'functions packages not installed'};
const DAY=86400000,now=Date.UTC(2026,11,25,15,0);// 25/12, 12:00 in Uruguay
// A game to 20 where Ana was 0-18 and won 20-18, flower by flower. Each hand has its three rounds: Ana, a tie, Ana.
function game(over={}){
 const start=Date.UTC(2026,11,24,20),hands=[],feed=[];
 for(let i=0;i<16;i++){
  const at=start+i*60000,r=i<6,totals=r?{player1:0,player2:3}:{player1:2,player2:0};
  hands.push({n:i+1,at,muestra:'4♦',plays:['1:3♣:4','2:1♠:6','1:3♠:8','2:3♥:9','1:7♠:12','2:4♣:13'],result:{totals}});
  feed.push({at:at+2000,text:'Ana canta truco.'},{at:at+3000,text:'Ana Paz dice QUIERO'},{at:at+13500,text:(r?'Ana Paz':'Ana')+' se lleva la ronda.'});
 }
 return {id:'g1',mode:'1v1',status:'settled',winner:'a',targetPoints:20,scores:{player1:20,player2:18},players:{player1:{uid:'a',name:'Ana'},player2:{uid:'b',name:'Ana Paz'}},hands,feed,...over};
}
const copy=(m,change)=>{const g=structuredClone(m);change(g);return g;};

test('Comeback: the strength of the cards is the one of the game',()=>{
 const source=fs.readFileSync(path.join(F,'game-referee.cjs'),'utf8').replace(/\r\n/g,'\n');
 for(const f of [pieceOrder,cardStrength])assert.ok(source.includes(f.toString()),f.name);
});
test('Comeback: the worst moment, and only of games played to the end whose hands add up to the final score',()=>{
 const g=game(),c=comeback(g);assert.deepEqual([c.w,c.l,c.at,c.low,c.final],['player1','player2',6,[0,18],[20,18]]);
 assert.equal(comeback(copy(g,g=>{g.scores.player1=21;})),null);assert.equal(comeback(copy(g,g=>{g.reason='abandon';})),null);
 assert.equal(comeback(copy(g,g=>{g.mode='2v2';})),null);assert.equal(comeback(copy(g,g=>{delete g.hands[9].result;})),null);assert.equal(comeback(null),null);
});
test('Comeback: rounds come from the cards (ties too) and the calls from who says them, even when a name begins like the other',()=>{
 const g=game(),e=eventsOf(g,g.hands[6],g.hands[7].at,comeback(g));
 // 1♠ is the highest without pieces, 3 and 3 tie, 7♠ beats a 4
 assert.deepEqual(e.filter(x=>x.round).map(x=>x.round),['r','tie','w']);
 assert.deepEqual(e.filter(x=>x.call).map(x=>x.call.slice(0,2)),[['w','¡Truco!'],['r','¡Quiero!']]);
 assert.deepEqual(callOf('canta 36 son mejores.'),['36 son mejores','36-son-mejores']);assert.deepEqual(callOf(': son buenas.'),['Son buenas','son-buenas']);assert.equal(callOf('reparte. Empieza Ana.'),null);
});
test('Comeback: only two people, with every card, nobody out of time; the biggest difference first',()=>{
 const g=game(),less=copy(g,g=>{g.id='g2';g.hands[0].result.totals.player2=2;g.scores.player2=17;});
 assert.deepEqual(bestComebacks({x:less,y:g}).map(m=>m.id),['g1','g2']);
 assert.equal(hasCards(copy(g,g=>{delete g.hands[8].plays;})),false);
 for(const change of [g=>{g.players.player2.uid='bot:1';},g=>{delete g.hands[8].plays;},g=>{g.feed.push({at:g.hands[4].at+1,text:'Ana agotó su tiempo (1 de 3 faltas por inactividad) y pierde la mano. Ana Paz gana la mano y suma 1 tanto.'});}])assert.equal(bestComebacks({x:copy(g,change)}).length,0);
 assert.deepEqual(bestComebacks(null),[]);assert.equal(handsOf(bestComebacks({x:copy(g,g=>{g.hands=Object.fromEntries(g.hands.map((h,i)=>[i+1,h]));})})[0]).length,16);
});
test('Comeback: to 20, 30 or 40, more than 10 points behind, with the rival at 65% of the game or more',()=>{
 // The rival gets to b while who wins has a, and then who wins gets the rest.
 const make=(goal,a,b)=>{const g=game({id:'x',targetPoints:goal,scores:{player1:goal,player2:b}}),h=(n,x,y)=>({...g.hands[0],n,at:g.hands[0].at+n*60000,result:{totals:{player1:x,player2:y}}});g.hands=[h(1,a,0),h(2,0,b),h(3,goal-a,0)];g.feed=[];return g;},ok=(...x)=>bestComebacks({x:make(...x)}).length;
 assert.deepEqual([[20,1,18],[20,2,13],[20,1,12],[20,3,13],[20,2,12],[30,8,20],[30,8,19],[30,5,19],[30,15,29],[40,15,26],[40,14,25],[40,31,38],[10,0,9],[50,20,45],[60,20,45]].map(x=>ok(...x)),[1,1,0,0,0,1,0,0,1,1,0,0,0,0,0]);
 const m=(id,...x)=>({...make(...x),id});assert.deepEqual(bestComebacks({a:m('a',20,2,16),b:m('b',30,10,27),c:m('c',20,4,18),d:m('d',40,12,28)}).map(g=>g.id),['b','d','c','a']);
});
test('Comeback: the video ends with the final score, fits in a story and escapes names',()=>{
 const long=game({targetPoints:40,scores:{player1:41,player2:39}});long.hands=[];long.feed=[];
 for(let i=0;i<54;i++){const at=1e12+i*60000;long.hands.push({n:i+1,at,muestra:'4♦',plays:['1:3♣:4','2:1♠:6','1:3♠:8','2:3♥:9','1:7♠:12','2:4♣:13'],result:{totals:i<13?{player1:0,player2:3}:{player1:1,player2:0}}});for(let k=0;k<3;k++)long.feed.push({at:at+1000*k,text:'Ana canta truco.'},{at:at+1000*k+500,text:'Ana Paz no quiere.'});}
 for(const g of [game(),long]){
  const s=buildScene({game:g,names:{w:'<Ana>',r:'Ana Paz'},art:()=>'x'});assert.ok(s.duration<=60&&s.duration>=3,String(s.duration));
  assert.deepEqual(s.steps.at(-1).s,[g.targetPoints,g.scores.player2]);
  for(let t=0;t<s.duration;t+=.5){const svg=s.draw(t);assert.ok(!/NaN|undefined|Infinity|<Ana>/.test(svg),'t='+t);}
  assert.ok(s.draw(s.duration-.1).includes('¡Lo dio vuelta'));
 }
});
test('Comeback: every card and every call of the video has its file',()=>{
 for(const n of ['oro','copa','espada','basto'])for(let r=1;r<=12;r++)assert.ok(fs.existsSync(path.join(F,'comeback-assets/cards',r+'-'+n+'.jpg')));
 for(const v of ['tomas','ramon'])for(const x of ['canta truco.','canta retruco.','canta vale cuatro.','canta envido.','canta real envido.','canta falta envido.','canta flor.','dice QUIERO','no quiere.',': son buenas.','se fue al mazo. X','responde contra flor al resto','responde con flor envido','responde: la mía es flor.','canta 27 tantos.','canta 33 son mejores.'])assert.ok(fs.existsSync(path.join(F,'comeback-assets',v,callOf(x)[1]+'.mp3')),v+' '+x);
});
function fakeDb(data){
 const at=p=>p.split('/').reduce((o,k)=>o?.[k],data),snap=v=>({val:()=>v==null?null:structuredClone(v),exists:()=>v!=null});
 const put=(p,v)=>{const k=p.split('/'),l=k.pop();let o=data;for(const x of k)o=o[x]??={};if(v===null)delete o[l];else o[l]=structuredClone(v);};
 const ref=p=>({get:async()=>snap(at(p)),child:c=>ref(p+'/'+c),set:async v=>put(p,v),update:async v=>{for(const [k,x] of Object.entries(v))put(p+'/'+k,x);},
  atomicUpdate:async f=>{const v=f(at(p)??null);if(v===undefined)return {committed:false};put(p,v);return {committed:true};},
  orderByKey:()=>({endAt:e=>({get:async()=>snap(Object.fromEntries(Object.entries(at(p)||{}).filter(([k])=>k<=e)))}),limitToLast:n=>({get:async()=>snap(Object.fromEntries(Object.entries(at(p)||{}).sort().slice(-n)))})})});
 return {ref};
}
const answer=body=>({ok:true,status:200,json:async()=>body}),MP4=Buffer.from('video '.repeat(900000));
function instagram(db){
 const calls=[];let made=0,served;
 const res={set:()=>res,status:s=>{res.code=s;return res;},send:b=>{res.body=b;return res;}};
 const fetcher=async(url,opts)=>{calls.push({url,body:opts.body&&JSON.parse(opts.body)});
  if(url.endsWith('/media')){await serveImage(db,{path:new URL(calls.at(-1).body.video_url).pathname},res);served=res;return answer({id:'5'});}
  return answer(url.includes('status_code')?{status_code:'FINISHED'}:{id:'9'});};
 return {calls,served:()=>served,made:()=>made,published:()=>calls.filter(c=>c.url.endsWith('/media_publish')).length,env:{token:'EAA'+'secret'.repeat(12),imageUrl:(k,e)=>'https://x.test/'+k+'.'+e,fetcher,wait:async()=>{},make:async d=>{made++;assert.deepEqual(d.names,{w:'Ana',r:'Ana Paz'});assert.equal(d.note,'Jueves 24 de diciembre');return MP4;}}};
}
const world=(config={publish:true})=>({handLog:{'2026-12-24':{g1:game()}},profiles:{a:{name:'Ana'},b:{name:'Ana Paz'}},adminConfig:{comebackPost:config}});
test('Comeback story: off by default; on, it goes out once as a video that Instagram can read only meanwhile',drawing,async()=>{
 const off=world(undefined),offDb=fakeDb(off),none=instagram(offDb);delete off.adminConfig;await dailyTick(offDb,now,COMEBACK);assert.equal(await storyTick(offDb,none.env,now,COMEBACK),null);assert.equal(none.calls.length+none.made(),0);
 const data=world(),db=fakeDb(data),ig=instagram(db);await dailyTick(db,now,COMEBACK);assert.equal(await storyTick(db,ig.env,now,COMEBACK),'ok');
 assert.equal(ig.calls[0].body.media_type,'STORIES');assert.match(ig.calls[0].body.video_url,/\.mp4$/);assert.equal(ig.served().code,200);assert.ok(MP4.equals(ig.served().body));assert.deepEqual(data.divisionImages,{});
 assert.equal(await storyTick(db,ig.env,now+1800000,COMEBACK),null);assert.equal(ig.published(),1);
 delete data.handLog;const panel=await panelData(db,now,COMEBACK);assert.equal(panel.now.rows.length,2);assert.equal(panel.last.state,'ok');// the choice is kept: the big record is not read again
 await publishNow(db,ig.env,now,COMEBACK);assert.equal(ig.made(),1);assert.equal(ig.published(),2);// the same video is not made twice
 await COMEBACK.clean(db,now+4*DAY);assert.deepEqual(data.comebackVideos,{});
});
test('Comeback story: hidden, test and blocked people do not appear, and a day without one is not a failure',drawing,async()=>{
 for(const change of [d=>{d.adminConfig.comebackPost.hidden={b:true};},d=>{d.adminConfig.testUsers={a:true};},d=>{d.userAccess={b:{blocked:true}};},d=>{delete d.handLog;}]){
  const data=world();change(data);const db=fakeDb(data),ig=instagram(db);await dailyTick(db,now,COMEBACK);
  assert.equal(await storyTick(db,ig.env,now,COMEBACK),'none');assert.equal(ig.calls.length,0);assert.equal(data.adminTasks,undefined);assert.equal(data.adminConfig.comebackPost.last.state,'none');
  await assert.rejects(publishNow(db,ig.env,now,COMEBACK),StoryError);assert.ok((await panelData(db,now,COMEBACK)).now.svg.includes('Todavía no hay'));
 }
});
test('Comeback: a new name makes another video',()=>{const p={day:'d',game:{id:'g'},rows:[{name:'A'},{name:'B'}]};assert.notEqual(videoKey(p),videoKey({...p,rows:[{name:'C'},{name:'B'}]}));});
