'use strict';
// "La remontada del día": which game of the day before goes into the video (functions/comeback-video.cjs) and what the
// Redes tab shows of it. Same hours, days kept and publishing as the daily images (division-post.cjs, division-publish.cjs).
// The best comebacks of a day are kept in comebackGames/{day}, so the big record (handLog) is read only once.
const {localDay,namesFor}=require('./division-post.cjs'),{dateText}=require('./wins-post.cjs');
const {comeback,hasCards,fits,handsOf,list}=require('./comeback-scene.cjs');
const DAY=86400000,SETTLE_MS=10*60000,KEPT=12,VERSION=2;
// The owner's rule: games to 20, 30 or 40, more than 10 points behind (and the rival with 65% of the game, comeback-scene.cjs LEAD).
const GOALS=[20,30,40],MORE_THAN=10;
const system=uid=>/^(bot:|house_)/.test(uid);
// Only what the video needs of a record.
const trim=m=>({id:m.id,mode:'1v1',status:m.status,winner:m.winner,targetPoints:m.targetPoints,endedAt:m.endedAt,scores:m.scores,players:m.players,
 hands:handsOf(m).map(h=>({n:h.n,at:h.at,muestra:h.muestra,plays:list(h.plays),result:{totals:h.result.totals}})),feed:list(m.feed).map(f=>({at:f.at,text:f.text}))});
// The best comebacks of one day, the biggest difference first (then, the rival nearest to winning): 1 vs 1 between two people, played to the end and with every card.
function bestComebacks(records){
 const found=[];
 for(const m of Object.values(records||{})){
  if(m?.mode==='2v2'||!m?.players?.player1?.uid||!m.players.player2?.uid||system(m.players.player1.uid)||system(m.players.player2.uid))continue;
  const c=comeback(m);if(!c||!GOALS.includes(Number(m.targetPoints))||c.diff<=MORE_THAN||!hasCards(m,c)||list(m.feed).some(f=>/ agotó (su|los) /.test(f.text)))continue;
  found.push({m,c});
 }
 found.sort((a,b)=>b.c.diff-a.c.diff||(a.m.targetPoints-a.c.low[1])-(b.m.targetPoints-b.c.low[1])||(a.m.id<b.m.id?-1:1));
 const best=[];for(const {m} of found){if(best.length>=KEPT)break;const game=trim(m);if(fits(game))best.push(game);}
 return best;
}
async function gamesOfDay(db,day,now){
 const ref=db.ref('comebackGames/'+day),kept=(await ref.get()).val();if(kept)return Object.values(kept.games||{});
 const records=(await db.ref('handLog/'+day).get()).val(),games=bestComebacks(records);
 // A game that ended right at midnight may still be on its way: the choice is kept a few minutes later.
 if(records&&localDay(now-SETTLE_MS)>day)await ref.set({at:now,games});
 return games;
}
async function currentPost(db,config,now=Date.now()){
 const day=localDay(now-DAY),[games,tests]=await Promise.all([gamesOfDay(db,day,now),db.ref('adminConfig/testUsers').get()]),skip={...(tests.val()||{}),...config.hidden};
 for(const game of games){
  const c=comeback(game),two=[game.players[c.w].uid,game.players[c.l].uid];if(two.some(uid=>skip[uid]))continue;
  const names=await namesFor(db,two.map(uid=>({uid})));if(!two.every(uid=>names[uid]?.trim()))continue;
  return {at:now,day,rows:two.map(uid=>({uid,name:names[uid].trim()})),game};
 }
 return {at:now,day,rows:[]};
}
// What the video is drawn from.
function videoData(post){
 const {plainName}=require('./division-publish.cjs'),d=dateText(post.day),[w,r]=post.rows.map(x=>plainName(x.name));
 return {game:post.game,names:{w,r},note:d[0].toUpperCase()+d.slice(1)};
}
// The picture of the panel: the moment of the biggest difference.
function postSvg(post){
 if(!post.rows?.length||!post.game)return require('./comeback-scene.cjs').emptyPage();
 return require('./comeback-video.cjs').sceneOf(videoData(post)).poster();
}
// The MP4 of a post, made once and kept 3 days (comebackVideos/{game}).
const {pack,unpack}=require('./division-publish.cjs');
const videoKey=post=>require('node:crypto').createHash('sha256').update(JSON.stringify([VERSION,post.game.id,post.day,...post.rows.map(r=>r.name)])).digest('hex').slice(0,32);
async function videoOf(db,post,{make=require('./comeback-video.cjs').makeVideo,now=Date.now()}={}){
 const ref=db.ref('comebackVideos/'+videoKey(post)),kept=(await ref.get()).val();if(kept?.mp4)return unpack(kept.mp4);
 const mp4=await make(videoData(post));
 await ref.set({at:now,mp4:pack(mp4)});await db.ref('comebackVideoDays/'+videoKey(post)).set(now);
 return mp4;
}
async function clean(db,now){
 const made=(await db.ref('comebackVideoDays').get()).val()||{},gone={};
 for(const [key,at] of Object.entries(made))if(now-at>3*DAY){gone['comebackVideos/'+key]=null;gone['comebackVideoDays/'+key]=null;}
 for(let i=8;i<38;i++)gone['comebackGames/'+localDay(now-i*DAY)]=null;
 for(const [path,value] of Object.entries(gone))await db.ref(path).set(value);
}
const COMEBACK={config:'adminConfig/comebackPost',store:'comebackPosts',hour:12,current:currentPost,svg:postSvg,clean,video:videoOf,task:'comeback-story',story:'la remontada del día',panel:'La remontada del día',empty:'Todavía no hay una remontada de ayer para mostrar.'};
module.exports={COMEBACK,bestComebacks,gamesOfDay,currentPost,videoData,videoOf,videoKey,postSvg};
