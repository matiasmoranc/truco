'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const flash=require('../functions/flash-core.cjs');

const T0=Date.UTC(2026,11,20,23,0);
function tourney(extra={}){
 return {kind:'flash',name:'Relámpago',targetPoints:10,startsAt:T0,closesAt:T0+20*60000,status:'playing',
  players:{a:{name:'Ana'},b:{name:'Beto'},c:{name:'Caro'},d:{name:'Dani'}},...extra};
}
const win=(t,key,winner,at)=>flash.applyFlashResult(t,key,{winner,at},at);

test('The administrator sets the hours, the points and the prize; it is never public',()=>{
 const t=flash.cleanFlash({name:'Relámpago',prize:'500 créditos',targetPoints:10,startsAt:T0,closesAt:T0+20*60000,public:true});
 assert.equal(t.kind,'flash');assert.equal(t.public,false);assert.equal(t.closesAt-t.startsAt,20*60000);
 assert.throws(()=>flash.cleanFlash({name:'Relámpago',targetPoints:10,startsAt:T0,closesAt:T0+60000}),/al menos 5 minutos/);
 assert.throws(()=>flash.cleanFlash({name:'Relámpago',targetPoints:15,startsAt:T0,closesAt:T0+20*60000}),/10, 20 o 30/);
 assert.throws(()=>flash.cleanFlash({name:'Relámpago',targetPoints:10,startsAt:T0,closesAt:T0-1}),/al menos/);
});

test('A win is worth 2; from the third in a row, 3; a loss puts it back to 2',()=>{
 const t=tourney({games:{}});
 const play=(key,w,l,at)=>{t.games[key]={a:{uid:w,name:w},b:{uid:l,name:l},status:'ready'};win(t,key,w,at);};
 play('f1','a','b',1);play('f2','a','c',2);play('f3','a','d',3);play('f4','a','b',4);
 assert.equal(t.board.a.pts,2+2+3+3);assert.equal(t.board.a.streak,4);assert.equal(t.board.a.g,4);
 play('f5','b','a',5);
 assert.equal(t.board.a.streak,0);assert.equal(t.board.a.pj,5);
 play('f6','a','c',6);
 assert.equal(t.board.a.pts,10+2);
 assert.equal(flash.winValue(0),2);assert.equal(flash.winValue(1),2);assert.equal(flash.winValue(2),3);
});

test('Each result counts once, and a game nobody played counts for nobody',()=>{
 const t=tourney({games:{f1:{a:{uid:'a',name:'Ana'},b:{uid:'b',name:'Beto'},status:'ready'},f2:{a:{uid:'c',name:'Caro'},b:{uid:'d',name:'Dani'},status:'ready'}}});
 win(t,'f1','a',1);win(t,'f1','a',1);
 assert.equal(t.board.a.pts,2);assert.equal(t.board.a.pj,1);
 flash.applyFlashResult(t,'f2',{winner:null,reason:'none',at:2},2);
 assert.equal(t.games.f2.status,'done');assert.equal(t.board.c,undefined);
});

test('The table: points, then wins, then fewer games, then who got there first; everyone signed up is in it',()=>{
 const t=tourney({board:{a:{name:'Ana',pj:3,g:2,pts:4,streak:0,at:30},b:{name:'Beto',pj:2,g:2,pts:4,streak:2,at:40},c:{name:'Caro',pj:2,g:2,pts:4,streak:2,at:20}}});
 const list=flash.ranking(t);
 assert.deepEqual(list.map(r=>r.uid),['c','b','a','d']);
 assert.equal(list[3].pts,0);assert.equal(list[0].pos,1);
});

test('Jugar pairs with whoever waits longest; nobody is paired with themselves or someone gone',()=>{
 const t=tourney();
 assert.deepEqual(flash.seek(t,{uid:'a',name:'Ana'},1000),{waiting:true});
 assert.deepEqual(flash.seek(t,{uid:'a',name:'Ana'},21000),{waiting:true});
 assert.equal(t.queue.a.at,1000);
 flash.seek(t,{uid:'b',name:'Beto'},22000);
 assert.deepEqual(t.queue,{});assert.deepEqual([t.games.f1.a.uid,t.games.f1.b.uid],['a','b']);
 const t2=tourney();
 flash.seek(t2,{uid:'a',name:'Ana'},1000);flash.seek(t2,{uid:'b',name:'Beto'},2000);
 // b found a: a game f1 with both, and both are busy.
 assert.ok(t2.games.f1);assert.equal(t2.live.a.key,'f1');assert.equal(t2.live.b.key,'f1');
 assert.throws(()=>flash.seek(t2,{uid:'a',name:'Ana'},3000),/Ya tenés una partida/);
 // Someone who stopped renewing their place (closed the game) is skipped.
 const t3=tourney();
 flash.seek(t3,{uid:'c',name:'Caro'},0);
 assert.deepEqual(flash.seek(t3,{uid:'d',name:'Dani'},flash.QUEUE_FRESH_MS+1),{waiting:true});
 assert.equal(t3.queue.c,undefined);
});

test('Only signed-up players play, and only between the start and the end',()=>{
 assert.throws(()=>flash.seek(tourney(),{uid:'x',name:'X'},T0+1),/No estás anotado/);
 assert.throws(()=>flash.seek(tourney({status:'open'}),{uid:'a',name:'Ana'},T0-1),/todavía no empezó/);
 assert.throws(()=>flash.seek(tourney(),{uid:'a',name:'Ana'},T0+20*60000),/ya no arma partidas/);
});

test('A table that could not be opened frees both; a finished game frees its players',()=>{
 const t=tourney();
 flash.seek(t,{uid:'a',name:'Ana'},1);flash.seek(t,{uid:'b',name:'Beto'},2);
 flash.tableOpened(t,'f1',null,3);
 assert.equal(t.live.a,undefined);assert.equal(t.games.f1.status,'failed');
 flash.seek(t,{uid:'a',name:'Ana'},4);flash.seek(t,{uid:'b',name:'Beto'},5);
 flash.tableOpened(t,'f2','ABCDE',6);
 assert.equal(t.live.a.code,'ABCDE');assert.equal(t.games.f2.deadline,6+flash.SIT_MS);
 win(t,'f2','b',7);flash.freePlayers(t);
 assert.equal(t.live.a,undefined);assert.equal(t.live.b,undefined);
 assert.equal(t.board.b.pts,2);
});

test('At the end nobody new is paired, the games being played still count, then the champion',()=>{
 const t=tourney({status:'open'});
 assert.equal(flash.tick(t,T0-1),null);
 assert.equal(flash.tick(t,T0),'playing');
 flash.seek(t,{uid:'a',name:'Ana'},T0+1000);flash.seek(t,{uid:'b',name:'Beto'},T0+2000);flash.tableOpened(t,'f1','ABCDE',T0+3000);
 flash.seek(t,{uid:'c',name:'Caro'},T0+4000);
 assert.equal(flash.tick(t,t.closesAt),'closing');
 assert.equal(t.queue,null);
 // The game in play is not over: it stays closing.
 assert.equal(flash.tick(t,t.closesAt+60000),null);
 win(t,'f1','b',t.closesAt+120000);flash.freePlayers(t);
 assert.equal(flash.tick(t,t.closesAt+121000),'done');
 assert.deepEqual(t.champion,{uid:'b',name:'Beto',pts:2});
});

test('It ends anyway some time after closing, and with no points there is no champion',()=>{
 const t=tourney({status:'closing',games:{f1:{a:{uid:'a'},b:{uid:'b'},status:'ready'}}});
 assert.equal(flash.tick(t,t.closesAt+flash.CLOSE_GRACE_MS-1),null);
 assert.equal(flash.tick(t,t.closesAt+flash.CLOSE_GRACE_MS),'done');
 assert.equal(t.champion,undefined);
});

test('The torneo relámpago screen is one of the game views, so opening it shows it',()=>{
 const app=require('fs').readFileSync(require('path').join(__dirname,'../app.js'),'utf8');
 assert.match(app,/const views = \[[^\]]*'flash-view'[^\]]*\];/);
 assert.match(require('fs').readFileSync(require('path').join(__dirname,'../index.html'),'utf8'),/id="flash-view"/);
});
