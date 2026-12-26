'use strict';
// A record of each online game, hand by hand, so the admin panel can check what happened when a player
// reports a problem: the cards each one was dealt, the muestra, what was sung (the table's feed) and the
// points of each hand, and the order in which the cards were played. The table server follows the game while it is played (trackHands) and stores it
// once the game ends under handLog/{Uruguay day}/{match id}, with handIndex/{day}/{uid}/{match id} to
// find a person's games. Both are removed after HAND_LOG_DAYS (activityCleanup).
// Only the server writes and reads it: the cards of the rival never reach the players.

const HAND_LOG_DAYS=7,MAX_HANDS=80,MAX_FEED=600;
const logDay=at=>new Date(at-3*3600000).toISOString().slice(0,10);
const cardText=c=>c&&c.rank!=null&&c.suit?String(c.rank)+String(c.suit):'?';
const SEATS=['player1','player2','player3','player4'];
const list=x=>Array.isArray(x)?x:Object.values(x||{});
// The cards on the table in the order they were played, those of the rounds already over first: [seat number, card].
function playsOf(r){
 const out=[],seen=new Set();
 for(const x of [...list(r.tricks).flatMap(t=>list(t?.played||t?.cards)),...list(r.trickCards)]){
  const seat=SEATS.indexOf(x?.playerId)+1,card=cardText(x?.card),key=seat+':'+card;
  if(seat&&x.card&&!seen.has(key)){seen.add(key);out.push(key);}
 }
 return out;
}
const finished=m=>!!m&&(['settled','refunded'].includes(m.status)||!!m.closedAt||['complete','closed'].includes(m.session?.room?.status));

// track: what this table followed so far ({id, hands, feedAt, feed, saved}), or null.
// Returns the track to keep and, once the game ended, the record to store (only once).
function trackHands(track,m,now=Date.now()){
 if(!m?.id||!m.session?.room)return {track:track&&track.id===m?.id?track:null,record:null};
 let t=track&&track.id===m.id?track:{id:m.id,hands:{},feed:[],feedAt:0,saved:false,startedAt:now};
 if(t.saved)return {track:t,record:null};
 t={...t,hands:{...t.hands},feed:[...t.feed]};
 const s=m.session,r=s.room,n=Number(r.handNumber)||0;
 // The cards of a new hand, the first time it is seen.
 if(n>0&&!t.hands[n]&&r.muestra&&Object.keys(t.hands).length<MAX_HANDS){
  const cards={};for(const p of SEATS){const hand=s.originals?.[p];if(Array.isArray(hand)&&hand.length)cards[p]=hand.map(cardText);}
  // It starts when the table said who deals (so what was sung after belongs to it).
  const dealt=(Array.isArray(r.feed)?r.feed:[]).filter(f=>/reparte/i.test(f?.text||'')).reduce((x,f)=>Math.max(x,Number(f.time)||0),0);
  if(Object.keys(cards).length)t.hands[n]={n,at:dealt&&dealt<=now?dealt:now,mano:r.mano||null,muestra:cardText(r.muestra),cards};
 }
 // Each card played, once: "seat number:card:seconds since the hand was dealt" ("1:3♦:4.2").
 if(t.hands[n]){
  const kept=t.hands[n].plays||[],had=new Set(kept.map(p=>p.slice(0,p.lastIndexOf(':'))));
  const added=playsOf(r).filter(p=>!had.has(p)).map(p=>p+':'+Math.max(0,Math.round((now-t.hands[n].at)/100)/10));
  if(added.length)t.hands[n]={...t.hands[n],plays:[...kept,...added]};
 }
 // What the table said since last time, oldest first.
 const fresh=(Array.isArray(r.feed)?r.feed:[]).filter(f=>f&&typeof f.text==='string'&&Number(f.time)>t.feedAt).sort((a,b)=>a.time-b.time);
 for(const f of fresh)if(t.feed.length<MAX_FEED)t.feed.push({at:Number(f.time),text:f.text.slice(0,160)});
 if(fresh.length)t.feedAt=Number(fresh.at(-1).time);
 // The points of each finished hand.
 for(const h of Object.values(r.handScoreHistory||{})){
  const k=Number(h?.handNumber);if(!t.hands[k]||t.hands[k].result)continue;
  t.hands[k]={...t.hands[k],result:{totals:h.totals||null,entries:(h.entries||[]).slice(0,12).map(e=>({player:e.player,points:Number(e.points)||0,detail:String(e.detail||'').slice(0,160)}))}};
 }
 if(!finished(m))return {track:t,record:null};
 t.saved=true;
 const players={};for(const p of SEATS){const x=m.players?.[p];if(x?.uid)players[p]={uid:String(x.uid),name:String(x.name||'').slice(0,40)};}
 const record={id:m.id,code:String(m.code||''),mode:m.mode==='2v2'?'2v2':'1v1',startedAt:Number(m.startedAt)||t.startedAt,endedAt:now,targetPoints:Number(m.targetPoints)||null,
  status:String(m.status||''),winner:m.winner||null,scores:r.scores||null,reason:r.matchResult?.reason||r.closeReason||m.closeReason||null,players,
  hands:Object.values(t.hands).sort((a,b)=>a.n-b.n),feed:t.feed};
 // A table closed before any hand was dealt has nothing worth keeping.
 return {track:{...t,hands:{},feed:[]},record:record.hands.length?record:null};
}
// Where to store a record: {path: value} for one multi-path update.
function handLogUpdates(record){
 const day=logDay(record.endedAt),out={['handLog/'+day+'/'+record.id]:record};
 const names=Object.fromEntries(Object.entries(record.players).map(([p,x])=>[p,x.name]));
 for(const x of Object.values(record.players))if(x.uid&&!/^(bot:|house_)/.test(x.uid))out['handIndex/'+day+'/'+x.uid+'/'+record.id]={at:record.endedAt,code:record.code,names,winner:record.winner||null};
 return out;
}
module.exports={HAND_LOG_DAYS,logDay,trackHands,handLogUpdates};
