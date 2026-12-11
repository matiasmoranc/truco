'use strict';
// A game counts once every player could see their first cards: a card was played or something was called,
// or the first hand has been on the table (after the friends' notebook) for CARDS_SEEN_MS. Someone leaving
// or dropping out before that closes the table with no winner and the stakes go back (1 vs 1 and 2 vs 2).
// A flor dealt is registered by itself (and closes the envido, and may open the flor bet for the rival to answer):
// that alone does not mean anyone saw the cards.
const CARDS_SEEN_MS=10000;
function cardsSeen(room,at){
 if(!room||['waiting','drawing'].includes(room.status))return false;
 if(Number(room.handNumber)>1||Number(room.playedCount)>0||Number(room.trucoLevel||1)>1||room.pendingBet&&room.pendingBet.type!=='flor'||room.envidoClosed&&!Object.keys(room.flors||{}).length)return true;
 const from=Number(room.turnClock?.startedAt)||Math.max(Number(room.introUntil)||0,Number(room.createdAt)||0);
 return !!from&&at-from>=CARDS_SEEN_MS;
}
module.exports={CARDS_SEEN_MS,cardsSeen};
