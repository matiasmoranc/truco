'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {DIVISIONS}=require('../functions/division-admin.cjs');
const {buildPost,missing,rankPlayers,postSvg,dailyTick,panelData}=require('../functions/division-post.cjs');
const now=Date.UTC(2026,11,21,23,5),H=3600000;// 20:05 in Uruguay
const names=o=>Object.fromEntries(Object.keys(o).map(k=>[k,k.toUpperCase()]));
const build=(all,opts)=>buildPost(all,names(all),{now,...opts});

test('Division post: order is divisional, wins, fewer losses; hidden people, bots and accounts without a name are out',()=>{
 const all={a:{div:2,games:'wwl'},b:{div:1,games:'w'},c:{div:2,games:'ww'},d:{div:3,games:'wwww'},hid:{div:1,games:'ww'},house_x:{div:1,games:'www'},gone:{div:1,games:'wwww'}};
 assert.deepEqual(rankPlayers(all,{skip:{hid:true}}).map(r=>r.uid),['gone','b','c','a','d']);
 const post=buildPost(all,{a:'A',b:'B',c:'C',d:'D',hid:'H'},{skip:{hid:true},now});
 assert.deepEqual(post.rows.map(r=>r.name),['B','C','A','D']);
 const many=Object.fromEntries(Array.from({length:14},(_,i)=>['u'+i,{div:5,games:''}]));assert.equal(build(many).rows.length,10);
});
test('Division post: each row says how many wins are missing, and when going up is out of reach, how many to stay',()=>{
 assert.deepEqual(missing(1,'wwwlwwww'),{need:2,stay:false});assert.deepEqual(missing(1,'wwwwwlwww'),{need:1,stay:false});
 assert.deepEqual(missing(2,'lwwlwl'),{need:DIVISIONS[2][0]-3,stay:true});assert.deepEqual(missing(2,'ll'),{need:8,stay:false});assert.deepEqual(missing(10,''),{need:2,stay:false});
 const svg=postSvg(build({a:{div:1,games:'wwwwwlwww'},b:{div:2,games:'lwwlwl'},c:{div:3,games:'w'}}));
 assert.match(svg,/>partido<.*>para la copa</);assert.match(svg,/>para no <tspan[^>]*>bajar</);assert.doesNotMatch(svg,/Ya no llega|TEMPORADA/);assert.match(svg,/>6<.*>partidos<.*>para subir</);
});
test('Division post: who is already sure of going up or staying shows it without a number',()=>{
 const svg=(div,games)=>postSvg(build({a:{div,games,full:true}}));
 assert.match(svg(3,'wwwwwww'),/>Asciende<.*>de divisional</);assert.match(svg(3,'wwwwllll'),/>Se mantiene<.*>en divisional</);assert.match(svg(1,'wwwwwwwww'),/>Campeón<.*>de divisional</);
 for(const [d,g] of [[3,'wwwwwww'],[3,'wwwwwwwww'],[3,'wwwwllll'],[1,'wwwwwwwww']])assert.doesNotMatch(svg(d,g),/>partidos?<|>para /);
});
test('Division post: the drawing escapes names and works with no players',()=>{
 const svg=postSvg(buildPost({a:{div:1,games:'wl'}},{a:'<b>&"x"'},{now}));
 assert.ok(!svg.includes('<b>'));assert.ok(svg.includes('&lt;b&gt;&amp;'));assert.ok(!/NaN|undefined/.test(svg));
 assert.ok(!/NaN|undefined/.test(postSvg(buildPost({},{},{now}))));
});
function fakeDb(data){
 const at=p=>p.split('/').reduce((o,k)=>o?.[k],data),snap=v=>({val:()=>v??null,exists:()=>v!=null});
 const ref=p=>({get:async()=>snap(at(p)),child:c=>ref(p+'/'+c),set:async v=>{const k=p.split('/'),l=k.pop();let o=data;for(const x of k)o=o[x]??={};o[l]=JSON.parse(JSON.stringify(v));},
  update:async v=>{for(const [k,x] of Object.entries(v))if(x===null)delete at(p)[k];},
  orderByKey:()=>({endAt:e=>({get:async()=>snap(Object.fromEntries(Object.entries(at(p)||{}).filter(([k])=>k<=e)))}),limitToLast:n=>({get:async()=>snap(Object.fromEntries(Object.entries(at(p)||{}).sort().slice(-n)))})})});
 return {ref};
}
test('Division post: one image a day at the chosen hour, old ones dropped, never changes the divisionales',async()=>{
 const data={divisions:{a:{div:1,games:'w'},t:{div:1,games:'www'},x:{div:1,games:'ww'}},profiles:{a:{name:'Ana'},t:{name:'T'},x:{name:'X'}},adminConfig:{testUsers:{t:true}},userAccess:{x:{blocked:true}},divisionPosts:{'2026-10-01':{at:1}}},before=JSON.stringify(data.divisions),db=fakeDb(data);
 assert.equal(await dailyTick(db,now-2*H),null);
 assert.equal(await dailyTick(db,now),'2026-12-21');assert.equal(await dailyTick(db,now+60000),null);
 assert.deepEqual(Object.keys(data.divisionPosts),['2026-12-21']);assert.deepEqual(data.divisionPosts['2026-12-21'].rows.map(r=>r.name),['Ana']);
 assert.equal(JSON.stringify(data.divisions),before);
 data.adminConfig.divisionPost={hour:9,hidden:{a:true}};
 const panel=await panelData(db,now);assert.equal(panel.hour,9);assert.deepEqual(panel.hidden,[{uid:'a',name:'Ana'}]);assert.equal(panel.now.rows.length,0);assert.equal(panel.days.length,1);
 assert.equal(await dailyTick(db,Date.UTC(2026,11,22,12)),null);// nobody to show: nothing kept
});
test('The cup next to the name: none, plain with one, with its number from two on, and never over the next column',()=>{
 const {buildPost,postSvg,nameWithCup}=require('../functions/division-post.cjs');
 const cups=n=>Object.fromEntries(Array.from({length:n},(_,i)=>[i+1,{at:i+1}])),post=buildPost({a:{div:1,games:'w',cups:cups(2)},b:{div:2,games:'w',cups:cups(1)},c:{div:3,games:'w'}},{a:'Ana',b:'Beto',c:'Caro'});
 assert.deepEqual(post.rows.map(r=>r.cups),[2,1,undefined]);assert.match(postSvg(post),/>2<\/text>/);
 assert.doesNotMatch(nameWithCup(0,50,35,258,'Caro'),/translate/);assert.match(nameWithCup(0,50,35,258,'Beto',1),/translate/);assert.equal(nameWithCup(0,50,35,258,'Beto',1).match(/<text/g).length,1);
 const shown=(name,cups)=>{const [,size,text]=/font-size="(\d+)"[^>]*>([^<]+)</.exec(nameWithCup(0,50,30,258,name,cups));assert.equal(size,'30');return text;};
 assert.equal(shown('Mamut_Montevideo99'),'Mamut_Monte..');assert.equal(shown('Mamut_Montevideo99',2),'Mamut_Mo..');assert.equal(shown('Fernando_Rodriguez',1),'Fernando..');
 assert.equal(shown('Marcelo8559'),'Marcelo8559');assert.equal(shown('Gaston9382',1),'Gaston9382');assert.ok(shown('W'.repeat(18)).endsWith('W..'));
 for(const name of ['W'.repeat(18),'a'.repeat(18),'Mamut_Montevideo99','Ñandú','i'])assert.ok(Number(/translate\((\d+)/.exec(nameWithCup(0,50,35,258,name,3))[1])+27<=259,name);
});
