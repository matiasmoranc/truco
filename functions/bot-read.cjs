'use strict';
// What the house bot can work out about its rival's hand, using only what anyone at the table sees:
// the cards the rival already played, the envido points it declared ("son buenas" too), whether it sang
// flor (or, having played a card without singing it, that it has none), and the muestra. Every 3-card hand
// that fits is a candidate. Then, for each candidate, the rest of the hand is played out with both sides
// playing their best (each knowing the other's cards): the share of candidates the bot wins is its chance.
// Example: the rival declared 33, then played a 3 and a 12. The only hand that fits holds the 2 of the
// muestra (30 + 3): the bot knows it cannot win the truco.
const {strength,flower,envido}=require('./team-referee.cjs');

const DECK=[['♦','oro'],['♥','copa'],['♠','espada'],['♣','basto']].flatMap(([suit,name])=>[1,2,3,4,5,6,7,10,11,12].map(rank=>({id:name+'-'+rank,suit,rank})));
const other=p=>p==='player1'?'player2':'player1';
const MAX_CANDIDATES=500;

// Who wins the hand with these trick winners (null: a tie, "parda"); null while undecided.
function settle(winners,mano){
 if(winners.length<2)return null;
 const [a,b,c]=winners;
 if(a&&(!b||a===b))return a;
 if(!a&&b)return b;
 if(winners.length<3)return null;
 return c||a||mano;
}

// Both play their best from here, each seeing the other's cards. 1: p wins the hand, 0: it loses.
function solve(mine,theirs,winners,table,mover,p,mano,m){
 const decided=settle(winners,mano);if(decided)return decided===p?1:0;
 const q=other(p),cards=mover===p?mine:theirs;
 if(!cards.length)return mano===p?1:0;
 let best=mover===p?-1:2;
 for(const c of cards){
  const restMine=mover===p?mine.filter(x=>x!==c):mine,restTheirs=mover===p?theirs:theirs.filter(x=>x!==c);
  let v;
  if(table){
   const a=strength(table.card,m),b=strength(c,m),w=a===b?null:a>b?table.who:mover;
   v=solve(restMine,restTheirs,[...winners,w],null,w||mano,p,mano,m);
  }else v=solve(restMine,restTheirs,winners,{who:mover,card:c},mover===p?q:p,p,mano,m);
  if(mover===p?v>best:v<best)best=v;
  if(mover===p&&best===1||mover!==p&&best===0)break;
 }
 return best;
}

function played(r,who){return [...(r.tricks||[]).flatMap(t=>t.played||[]),...(r.trickCards||[])].filter(c=>c?.playerId===who&&c.card).map(c=>c.card);}

// What the rival showed in this hand.
function clues(s,p){
 const r=s.room,q=other(p),cards=played(r,q),florOn=r.practiceRules?.flor!==false;
 const audit=r.envidoAudit&&Number(r.envidoAudit.handNumber)===Number(r.handNumber)?r.envidoAudit:null;
 const reveals=audit?.reveals||r.pendingBet?.reveals||{};
 const declared=Number.isInteger(reveals[q])?reveals[q]:null;
 // "Son buenas": the rival had less than (or, not being mano, as much as) the best said before.
 const buenasUnder=declared==null&&audit&&Number.isInteger(reveals[p])?reveals[p]+(r.mano===q?0:1):null;
 const sangFlor=r.flors?.[q]!=null;
 // A flor must be sung before the first card: a rival who played without singing it has none.
 const noFlor=florOn&&!sangFlor&&(cards.length>0||declared!=null);
 return {cards,declared,buenasUnder,sangFlor,noFlor,florOn};
}

// Every hand the rival could hold (its 3 original cards), most likely first is not tracked: all weigh the same.
function candidates(s,p,random=Math.random){
 const r=s.room,m=r.muestra,c=clues(s,p);
 const seen=new Set([...(s.originals?.[p]||s.hands?.[p]||[]),...played(r,p),m,...c.cards].filter(Boolean).map(x=>x.id));
 const unseen=DECK.filter(x=>!seen.has(x.id)),need=3-c.cards.length,out=[];
 const fits=(h,strict)=>{
  if(c.sangFlor&&!flower(h,m))return false;
  if(c.noFlor&&flower(h,m))return false;
  if(strict&&c.declared!=null&&envido(h,m)!==c.declared)return false;
  if(strict&&c.buenasUnder!=null&&envido(h,m)>=c.buenasUnder)return false;
  return true;
 };
 const pick=(start,chosen,strict)=>{
  if(chosen.length===need){const h=[...c.cards,...chosen];if(fits(h,strict))out.push(h.slice(c.cards.length));return;}
  for(let i=start;i<unseen.length;i++)pick(i+1,[...chosen,unseen[i]],strict);
 };
 if(need<=0)return [[]];
 pick(0,[],true);
 // Somebody who lied about the envido: drop that clue rather than know nothing.
 if(!out.length)pick(0,[],false);
 if(out.length<=MAX_CANDIDATES)return out;
 const sample=[];const pool=[...out];
 for(let i=0;i<MAX_CANDIDATES;i++){const j=i+Math.floor(random()*(pool.length-i));[pool[i],pool[j]]=[pool[j],pool[i]];sample.push(pool[i]);}
 return sample;
}

// The bot's chance of winning the hand (0..1) if nobody goes to the deck. Each candidate counts the same,
// unless the rival called (or raised) the truco: then the hands it wins with weigh more, as a rival calls
// with good cards (bluff: 0..1, how much the bot doubts it, lowers that).
// first: if given, the bot's next card is this one (to compare cards).
function chance(s,p,{random=Math.random,rivalCalled=false,bluff=0,first=null,list=null}={}){
 const r=s.room,m=r.muestra,q=other(p),mine=[...(s.hands?.[p]||[])];
 if(!mine.length)return null;
 const winners=(r.tricks||[]).map(t=>t.winner||null),onTable=(r.trickCards||[]).find(t=>t.playerId===q);
 const table=onTable?{who:q,card:onTable.card}:null,mano=r.mano||'player1';
 const mover=table?p:(r.turn===q?q:p);
 const hands=list||candidates(s,p,random);
 let sum=0,weight=0;
 for(const theirs of hands){
  let v;
  if(first&&mover===p){
   const rest=mine.filter(x=>x.id!==first.id);
   if(table){const a=strength(table.card,m),b=strength(first,m),w=a===b?null:a>b?q:p;v=solve(rest,theirs,[...winners,w],null,w||mano,p,mano,m);}
   else v=solve(rest,theirs,winners,{who:p,card:first},q,p,mano,m);
  }else v=solve(mine,theirs,winners,table,mover,p,mano,m);
  const w=rivalCalled?0.25+(1-v)*(1-0.6*bluff):1;
  sum+=v*w;weight+=w;
 }
 return weight?sum/weight:null;
}

// How the rival's envido looks to the bot: the share of candidates it beats with `mine` points.
// rivalCalled: the rival sang the envido, so higher points weigh more.
function envidoChance(s,p,mine,{random=Math.random,rivalCalled=false,bluff=0}={}){
 const r=s.room,m=r.muestra,c=clues(s,p),hands=candidates(s,p,random);
 let sum=0,weight=0;
 for(const rest of hands){
  const e=envido([...c.cards,...rest],m),win=mine>e||mine===e&&r.mano===p?1:0;
  const w=rivalCalled?1+Math.max(0,e-23)*(1-0.6*bluff)/3:1;
  sum+=win*w;weight+=w;
 }
 return weight?sum/weight:0.5;
}

// The rival showed something this hand (a card, its envido, its flor): the reading is worth more than a guess.
function hasClues(s,p){const c=clues(s,p);return c.cards.length>0||c.declared!=null||c.buenasUnder!=null||c.sangFlor;}

module.exports={settle,solve,clues,candidates,chance,envidoChance,hasClues};
