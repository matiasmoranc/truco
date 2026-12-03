const {test}=require('node:test');const assert=require('node:assert/strict');
const stats=require('../functions/house-bot-stats.cjs');
const DAY=86400000,now=Date.UTC(2026,11,1,15);
const game=(id,uid,botWon,daysAgo,reason=null,extra={})=>[id,{status:'settled',mode:'1v1',settledAt:now-daysAgo*DAY,players:{player1:{uid:'house_Bot_Pepe',name:'Bot Pepe'},player2:{uid,name:uid}},winner:botWon?'house_Bot_Pepe':uid,session:{room:{matchResult:{reason}}},...extra}];
test('Admin: share of games the house bot wins, by level, without the ones the person abandoned',()=>{
 const matches=Object.fromEntries([
  game('a','pro',true,1),game('b','pro',false,2),game('c','pro',true,3),game('d','new',false,1),
  game('e','new',true,2,'abandon'),game('f','pro',false,9),game('g','test',true,1),
  ['h',{status:'settled',mode:'1v1',settledAt:now-DAY,players:{player1:{uid:'x'},player2:{uid:'y'}},winner:'x'}]]);
 const rows=stats.houseGames(matches,new Set(['test']));
 assert.equal(rows.length,6,'people vs house only, no test users');
 const levels={pro:{points:1000},new:{points:0}};assert.equal(stats.levelOf(1000)>=15,true);
 const all=stats.summary(rows,levels,{now});
 assert.equal(all.last7.games,4);assert.equal(all.last7.botWins,2);assert.equal(all.quits,1);
 assert.equal(stats.summary(rows,levels,{now,includeQuits:true}).last7.games,5);
 const pros=stats.summary(rows,levels,{now,minLevel:10});
 assert.equal(pros.last7.games,3);assert.equal(Math.round(pros.last7.pct*100),67);
 assert.equal(pros.prev7.games,1);
 assert.equal(all.bands[0].games,1);assert.equal(all.weekly.length,10);
});
