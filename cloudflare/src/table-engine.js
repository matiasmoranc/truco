// Authoritative state of one table, held in memory by its Durable Object.
// Game rules are the same tested modules the Cloud Functions used; the credit
// bank is only touched when credits move (create, join, end, rematch, cancel),
// never for an ordinary card or call.
import tableService from '../../functions/table-service.cjs';
import teamBot from '../../functions/team-bot.cjs';
import duelBot from '../../functions/duel-bot.cjs';
import {ACTIVE,CodeTakenError} from './ledger-ops.js';
import {liveTableEntry,tourneyWaitEntry} from './bar-core.js';
import {openListing} from './open-tourney.js';

const {tableOperation,publicTable,privateTableHand,createTable,waitFor}=tableService;
const {SIGNAL_WAIT_MS,mustAct,awaitsSignal,signalFor,botCommands}=teamBot;
export {CodeTakenError,slimMatch} from './ledger-ops.js';

export const WAIT_MS=600000;
export const DISCONNECT_MS=45000;
// A player out of the waiting room for this long loses the seat (the creator, the room).
export const WAITING_DROP_MS=120000;
// A bot answers after a short pause, so people can follow the table; after
// another bot's move it waits longer, so a run of bot plays stays readable.
export const BOT_DELAY_MS=2000;
export const BOT_AFTER_BOT_MS=3000;
export const BOT_OVERDUE_MS=8000;
// The house player of a lobby table thinks a little, like a person would.
const houseDelay=()=>1500+Math.floor(Math.random()*2500);
const PROBE_BALANCE=1000000;
const findPlayer=(m,uid)=>Object.keys(m?.players||{}).find(p=>m.players[p]?.uid===uid)||null;

export function createTableEngine({code,bank,clock=()=>Date.now()}){
 let m=null,presence={},botDueAt=null,botKey=null,lastMoveByBot=false,houseMemory=null;

 // The bot seat the table is waiting for, if any.
 const botSeat=()=>{
  if(m?.status!=='reserved'||!m.session)return null;
  if(m.house)return duelBot.mustAct(m.session,m.house)?m.house:null;
  return Object.keys(m.players||{}).find(p=>m.players[p]?.bot&&mustAct(m.session,p))||null;
 };
 // When the bot moves: after a short pause, or, if its human partner may signal
 // it, once the signal arrives or 12 s after its turn started.
 function scheduleBot(){
  const seat=botSeat();if(!seat){botDueAt=null;botKey=null;return;}
  if(m.house){const r=m.session.room,key=[seat,r.turnClock?.key||'',r.pendingBet?.id||r.pendingBet?.type||'',r.pendingBet?.revealTurn||''].join('|');if(key===botKey&&botDueAt!=null)return;botKey=key;botDueAt=clock()+houseDelay();return;}
  const r=m.session.room,signal=signalFor(r,seat),key=[seat,r.turnClock?.key||'',signal||''].join('|');
  if(key===botKey&&botDueAt!=null)return;
  const now=clock(),waitUntil=!signal&&awaitsSignal(m.session,seat)?(r.turnClock?.startedAt??now)+SIGNAL_WAIT_MS:0;
  botKey=key;botDueAt=Math.max(now+(lastMoveByBot?BOT_AFTER_BOT_MS:BOT_DELAY_MS),waitUntil);
 }
 // How long a bot may wait in its turn: a 2v2 bot also waits for its partner's signal.
 const overdueAfter=()=>m?.house?BOT_OVERDUE_MS:SIGNAL_WAIT_MS+BOT_OVERDUE_MS;
 // Tries the bot's moves best first; the referee rejects an illegal one unchanged.
 async function playBot(){
  const seat=botSeat();botDueAt=null;botKey=null;if(!seat)return false;
  let failure=null;
  const commands=m.house?duelBot.botCommands(m.session,seat,Math.random,houseMemory):botCommands(m.session,seat);
  for(const command of commands){
   // A move the referee ignores without an error leaves the game as it was: try the next one.
   const before=JSON.stringify(m.session);
   try{await operate({uid:m.players[seat].uid,command,requestId:null,presence});if(JSON.stringify(m?.session)===before)continue;lastMoveByBot=true;return true;}
   catch(error){failure=error;}
  }
  console.error('bot move failed',code,seat,failure?.message);
  return false;
 }

 // One accounting step in the bank (Firebase or Cloudflare). An administrator
 // may have closed the match in the ledger meanwhile: then the ledger wins.
 async function accounting(op,args,{creating=false,replaces=null,initial}={}){
  const now=clock();
  const result=await bank.apply({code,match:creating?null:m,op,args,now,...(replaces?{replaces}:{})},{initial});
  if(result.closedBy){adoptLedger(result.closedBy,now);return;}
  m=result.full;
 }

 // Cheap in-memory run; escalates to the bank only if credits would move.
 // The house player remembers what its rival showed in this match (duel-bot.cjs observe).
 async function operate(args,options){
  const before=m?.session;
  await operateNow(args,options);
  if(m?.house&&m.session&&m.session!==before){try{houseMemory=duelBot.observe(houseMemory,before,m.session,m.house);}catch(error){console.error('house memory',error);}}
 }
 async function operateNow(args,{forceLedger=false}={}){
  if(args.presence&&m){const live={};for(const [seat,p] of Object.entries(presence))if(p&&m.players?.[seat]?.uid===p.uid&&p.matchNumber===m.matchNumber)live[seat]=p;presence=live;args={...args,presence:live};}
  const op=(ledger,now)=>tableOperation(ledger,{...args,code,now});
  if(!m)throw new Error('La mesa ya no está disponible.');
  if(!forceLedger){
   const now=clock(),wallets={};
   for(const person of Object.values(m.players||{}))if(person)wallets[person.uid]={balance:PROBE_BALANCE,locked:ACTIVE.includes(m.status)?m.stake:0};
   const ledger={wallets:structuredClone(wallets),matches:{[m.id]:structuredClone(m)},tables:{[code]:m.id}};
   const next=op(ledger,now),nm=next.matches[next.tables[code]];
   const moved=next.tables[code]!==m.id||nm.status!==m.status||JSON.stringify(next.wallets)!==JSON.stringify(wallets);
   if(!moved){m=nm;return;}
   // A house table nobody joined closes without ever reaching the credit records.
   if(m.house&&m.status==='waiting'&&nm.status==='refunded'){m=nm;return;}
  }
  await accounting('operation',args);
 }

 // The ledger already ended this match. Its answer may have been lost on the way (the bank settled a finished
 // game and the table never knew): the table takes the ledger's status and result. Staying 'reserved' here made
 // the timer ask the bank again every 50 ms, for ever.
 function adoptLedger(stored,now){
  const {session,live,...record}=stored,revision=Math.max(m.revision||0,stored.revision||0)+1;
  if(stored.status==='settled'&&!stored.closedAt){
   const {closedAt,closeReason,...own}=m;m={...own,...record,revision};
   if(own.session){
    const {closeReason:dropped,...room}=own.session.room,saved=session?.room||{};
    m.session={...own.session,room:{...room,status:'complete',scores:saved.scores||room.scores,matchResult:saved.matchResult||{winner:findPlayer(m,m.winner),reason:'Partida ganada.'},
     endReveal:{done:true},turn:null,turnClock:null,pendingBet:null,pendingNextHand:null,resolvingTrick:false}};
   }
   return;
  }
  closeLocally(stored.closeReason||'admin',now);m.status=stored.status;
 }

 function closeLocally(reason,now){
  m={...m,status:m.status==='waiting'?'refunded':m.status,closedAt:now,closeReason:reason,revision:m.revision+1};
  if(m.session)m.session={...m.session,room:{...m.session.room,status:'closed',closeReason:reason}};
 }

 return {
  get match(){return m;},
  get presence(){return presence;},
  // The bot's pending move is saved too: a table put to sleep between moves must not push it back on every wake-up.
  load(saved){m=saved?.match||null;presence=saved?.presence||{};botDueAt=saved?.botDueAt??null;botKey=saved?.botKey??null;houseMemory=saved?.houseMemory??null;scheduleBot();},
  snapshot(){return {match:m,presence,botDueAt,botKey,houseMemory};},
  playerFor(uid){return findPlayer(m,uid);},
  async create(user,{id,stake,targetPoints,mode,secret,house=false,via=null,diamond=false,minLevel=0,initial}){
   if(m&&!(m.closedAt||['settled','refunded'].includes(m.status)))throw new CodeTakenError();
   const previous=m;m=null;presence={};houseMemory=null;
   // A closed match still holds this code in the ledger: the new one takes its place (a tournament table opened
   // again after the first player left its waiting room).
   const replaces=previous&&(previous.closedAt||['settled','refunded'].includes(previous.status))?previous.id:null;
   // A house table moves no credits until someone joins, so it lives only here until then.
   if(house){const next=createTable({wallets:{},matches:{},tables:{}},{code,id,uid:user.uid,name:user.name,stake,targetPoints,mode,secret,house:true,now:clock()});m=next.matches[id];return;}
   try{await accounting('create',{id,uid:user.uid,name:user.name,stake,targetPoints,mode,secret,...(house?{house:true}:{}),...(via==='bar'?{via:'bar'}:{}),...(diamond?{diamond:true}:{}),...(minLevel===6?{minLevel:6}:{})},{creating:true,replaces,initial});}
   catch(error){if(!m)m=previous;throw error;}
  },
  async join(user,{password='',team,friends=false,via=null,initial}){
   if(!m)throw new Error('La mesa ya no está disponible.');
   if(findPlayer(m,user.uid))return;
   await accounting('join',{uid:user.uid,name:user.name,password,team,friends,...(via==='bar'?{via:'bar'}:{})},{initial});
   if(m.house){const host=m.players[m.house];presence={...presence,[m.house]:{uid:host.uid,matchNumber:m.matchNumber,online:true}};}
   scheduleBot();
  },
  async act(uid,{command,requestId,expectedMatchId}){
   if(!command||typeof command.kind!=='string')throw new Error('Jugada inválida.');
   const forceLedger=['rematch','cancel','abandon'].includes(command.kind);
   await operate({uid,command,requestId:command.kind==='tick'?null:requestId,expectedMatchId,presence},{forceLedger});
   if(!['tick','chat','mute'].includes(command.kind))lastMoveByBot=false;
   // A bot that just took a seat ("Buscar gente en línea") is always present.
   // Whoever changed seats keeps being shown as connected in the new one.
   if(command.kind==='move-seat'&&m){const seat=findPlayer(m,uid);if(seat)presence={...presence,[seat]:{uid,matchNumber:m.matchNumber,online:true}};}
   if(command.kind==='add-bot'&&m?.house){const host=m.players[m.house];presence={...presence,[m.house]:{uid:host.uid,matchNumber:m.matchNumber,online:true}};}
   scheduleBot();
  },
  async tick(){
   // The house always takes a rematch: it accepts one second after it is asked (and starts playing again).
   // Only if accepting fails (the table can no longer be played) does it turn the request down.
   const rematch=m?.house&&m.status==='settled'?m.session?.room?.rematch:null;
   if(rematch?.status==='pending'&&rematch.requester!==m.house){
    if(clock()-(m.houseRematchSeenAt??=clock())>=1000){
     delete m.houseRematchSeenAt;const host=m.players[m.house].uid;
     try{await operate({uid:host,command:{kind:'rematch',value:'accept'},requestId:null,presence});}
     catch(error){console.warn('[house] rematch accept failed',error?.message);await operate({uid:host,command:{kind:'rematch',value:'decline'},requestId:null,presence});}
     if(m?.house){const seat=m.house,p=m.players[seat];presence={...presence,[seat]:{uid:p.uid,matchNumber:m.matchNumber,online:true}};}
     scheduleBot();
    }
    return;
   }
   if(!m||!ACTIVE.includes(m.status))return;
   // Safety net: a bot that has waited well past its pause plays now, whatever the schedule says.
   const r=m.session?.room,waited=botSeat()&&Number.isFinite(r?.turnClock?.startedAt)&&clock()-r.turnClock.startedAt>=overdueAfter();
   if(!((waited||botDueAt!=null&&clock()>=botDueAt)&&await playBot()))await operate({uid:m.player1,command:{kind:'tick'},presence});
   scheduleBot();
  },
  async adminClose({actor,requestId,reason}){
   if(!m)throw new Error('La mesa ya no está disponible.');
   await accounting('admin',{actor,action:'close-table',requestId,reason});
  },
  // Presence of a seat whose player left (or of a previous match) is dropped, so it never drives timers.
  prunePresence(){
   if(!m)return;const next={};for(const [seat,p] of Object.entries(presence))if(p&&m.players?.[seat]?.uid===p.uid&&p.matchNumber===m.matchNumber)next[seat]=p;
   if(Object.keys(next).length!==Object.keys(presence).length)presence=next;
  },
  // Returns true when the visible presence changed.
  setOnline(uid,online){
   const player=findPlayer(m,uid);if(!player)return false;
   const old=presence[player],now=clock();
   if(online&&old?.online===true&&old.matchNumber===m.matchNumber)return false;
   if(!online&&old?.online===false)return false;
   presence={...presence,[player]:online?{uid,matchNumber:m.matchNumber,online:true}:{uid,matchNumber:m.matchNumber,online:false,disconnectedAt:now}};
   return true;
  },
  publicRoom(){
   if(!m)return null;
   this.prunePresence();
   const room=publicTable(m);
   if(Object.keys(presence).length)room.connectionPresence=presence;
   return room;
  },
  handFor(uid){const player=findPlayer(m,uid);return player?privateTableHand(m,player):null;},
  lobbyEntry(){
   if(!m||m.status!=='waiting'||m.closedAt)return null;
   // The lobby only needs the table, not its waiting-room chat (that stays among the seated players).
   const room=publicTable(m);if(room.status!=='waiting')return null;delete room.lobbyChat;delete room.revision;return room;
  },
  // The BAR shows tables in play: who sits there, the score and the last call (see bar-core.js).
  liveEntry(){this.prunePresence();return liveTableEntry(m,presence);},
  // A tournament table before its game: who sat down in its waiting room (bar-core.js tourneyWaitEntry).
  tourneyWaitEntry(t){this.prunePresence();return tourneyWaitEntry(t,m,presence);},
  // An open tournament's table as the game lists it (open-tourney.js openListing).
  openListing(t){return openListing(t,m,presence);},
  isFinished(){return !m||!!m.closedAt||m.status==='refunded'||m.session?.room?.status==='closed';},
  nextDeadline(){
   if(!m)return null;
   this.prunePresence();
   const now=clock(),times=[];
   if(m.house&&m.status==='settled'&&m.session?.room?.rematch?.status==='pending'&&m.session.room.rematch.requester!==m.house)times.push(now+1000);
   if(m.status==='waiting'){times.push(m.createdAt+waitFor(m));
    // Someone who drops out of the waiting room loses the seat (the creator closes it) after WAITING_DROP_MS.
    for(const p of Object.values(presence))if(p?.online===false&&Number.isFinite(p.disconnectedAt))times.push(p.disconnectedAt+WAITING_DROP_MS);}
   const r=m.session?.room;
   if(m.status==='reserved'&&r){
    times.push(r.pendingBet?.florAt,r.introUntil>now?r.introUntil:null,r.florFollow?.at,r.resolutionEndsAt,r.pendingNextHand?.endsAt,r.status==='revealing'?r.endReveal?.endsAt:null,r.openingDraw?.resolveAt,r.openingDraw?.endsAt);
    if(r.turnClock?.startedAt)times.push(r.turnClock.startedAt+40000);
    times.push(botDueAt);
    if(botSeat()&&Number.isFinite(r.turnClock?.startedAt))times.push(r.turnClock.startedAt+overdueAfter());
    for(const p of Object.values(presence))if(p?.online===false&&Number.isFinite(p.disconnectedAt))times.push(p.disconnectedAt+DISCONNECT_MS);
    // Safety net for any timer the projection above does not know about.
    times.push(now+15000);
   }
   // Safety net: a closed match still marked as in play never repeats its timer quickly.
   if(m.closedAt&&ACTIVE.includes(m.status))return now+60000;
   const future=times.filter(t=>Number.isFinite(t)).map(t=>Math.max(t,now+50));
   return future.length?Math.min(...future):null;
  }
 };
}
