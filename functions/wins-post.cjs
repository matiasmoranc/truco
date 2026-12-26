'use strict';
// The daily image with the 10 players who won the most games the day before (Uruguay day). Same picture frame, hours and
// publishing as the one of the divisionales (division-post.cjs, division-publish.cjs).
// The wins come from the record of the finished games (handLog, functions/hand-log.cjs) and are the same the game gives
// (weeklyWins, levels): every online game won, 1 vs 1 or 2 vs 2, also against the house's players. Once the day is over
// they are kept in dailyWins/{day}, so the big record is read only once.
const {TOP,nameWithCup,svgText,frame,localDay,namesFor}=require('./division-post.cjs');
const DAY=86400000,SETTLE_MS=10*60000;
const system=uid=>/^(bot:|house_)/.test(uid);

// {uid: games won} of the records of one day.
function countWins(records){
 const wins={};
 for(const m of Object.values(records||{})){
  if(!m||m.status==='refunded')continue;
  const players=m.players||{},a=Number(m.scores?.player1)||0,b=Number(m.scores?.player2)||0;
  // In 2 vs 2 the record may be written before the winner is; the points always say it.
  const seats=m.mode==='2v2'?(a===b?[]:a>b?['player1','player3']:['player2','player4']):Object.keys(players).filter(s=>m.winner&&players[s]?.uid===m.winner);
  for(const s of seats){const uid=players[s]?.uid;if(uid&&!system(uid))wins[uid]=(wins[uid]||0)+1;}
 }
 return wins;
}
async function winsOfDay(db,day,now){
 const ref=db.ref('dailyWins/'+day),kept=(await ref.get()).val();if(kept?.wins)return kept.wins;
 const wins=countWins((await db.ref('handLog/'+day).get()).val());
 // A game that ended right at midnight may still be on its way: the count is kept a few minutes later.
 if(Object.keys(wins).length&&localDay(now-SETTLE_MS)>day)await ref.set({at:now,wins});
 return wins;
}
async function currentPost(db,config,now=Date.now()){
 const day=localDay(now-DAY),[wins,tests]=await Promise.all([winsOfDay(db,day,now),db.ref('adminConfig/testUsers').get()]);
 const skip={...(tests.val()||{}),...config.hidden};
 const order=Object.entries(wins).filter(([uid,n])=>n>0&&!skip[uid]).map(([uid,n])=>({uid,wins:n})).sort((a,b)=>b.wins-a.wins||(a.uid<b.uid?-1:1)),names=await namesFor(db,order);
 const rows=order.filter(r=>names[r.uid]?.trim()).slice(0,TOP),cups=await Promise.all(rows.map(async r=>Object.keys((await db.ref('divisions/'+r.uid+'/cups').get()).val()||{}).length));
 return {at:now,day,rows:rows.map((r,i)=>({uid:r.uid,name:names[r.uid].trim(),wins:r.wins,...(cups[i]?{cups:cups[i]}:{})}))};
}
const dateText=day=>new Date(day+'T12:00:00Z').toLocaleDateString('es-UY',{timeZone:'UTC',weekday:'long',day:'numeric',month:'long'}).replace(',','');
function postSvg(post){
 const X=64,W=952,rows=post.rows||[],top=446,head=66,row=110,bold='font-weight="700"',mid='text-anchor="middle"',end='text-anchor="end"',caps='letter-spacing="2.5"',max=Math.max(1,...rows.map(r=>r.wins)),bar=X+400,room=350;
 const title=svgText(X,300,92,'#f4eedc','Top '+TOP+' de ayer',bold)+svgText(X,390,68,'#f0d596','Más partidas ganadas',bold);
 let body=svgText(X+30,top+42,22,'#9fb4a6','JUGADOR',caps)+svgText(X+W-34,top+42,22,'#f0d596','GANADAS',bold+' '+end+' letter-spacing="1"');
 rows.forEach((r,i)=>{
  const ry=top+head+i*row,cy=ry+row/2,w=Math.max(18,Math.round(room*r.wins/max));
  body+=`<path d="M${X} ${ry}h${W}" stroke="#ffffff" stroke-opacity=".08"/>`;
  body+=svgText(X+44,cy+9,25,'#9fb4a6',i+1,bold+' '+mid)+nameWithCup(X+76,cy,36,310,r.name,r.cups);
  body+=`<rect x="${bar}" y="${cy-9}" width="${room}" height="18" rx="9" fill="#ffffff" fill-opacity=".07"/><rect x="${bar}" y="${cy-9}" width="${w}" height="18" rx="9" fill="${i?'#8fe0a8':'url(#gold)'}"/>`;
  body+=svgText(X+W-34,cy+19,54,'#f0d596',r.wins,bold+' '+end);
 });
 if(!rows.length)body+=svgText(540,top+head+64,32,'#cfdcd2','Todavía no hay partidas de ayer.',mid);
 const date=post.day?dateText(post.day):'';
 return frame({title,body,rows:rows.length,note:date&&date[0].toUpperCase()+date.slice(1)});
}
const WINS={config:'adminConfig/winsPost',store:'winsPosts',hour:10,current:currentPost,svg:postSvg,task:'wins-story',story:'la historia de los que más ganaron',panel:'Top 10 de ayer',empty:'Todavía no hay partidas de ayer para mostrar.',
 clean:(db,now)=>db.ref('dailyWins').update(Object.fromEntries(Array.from({length:30},(_,i)=>[localDay(now-(30+i)*DAY),null])))};
module.exports={WINS,countWins,winsOfDay,currentPost,postSvg,dateText};
