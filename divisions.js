// Divisionales: seasons of 10 online 1 vs 1 games between people, from Divisional 10 (the first) up to 1.
// Shared by the table server (which writes divisions/{uid}) and the game (which shows it).
// A season ends early when it is decided: reaching the wins to go up promotes right then,
// and once the wins to stay can no longer be reached the player goes down right then.
// It also ends once nothing is left to play for: the player already stays and can no longer
// go up (or be champion). While any of that can still happen, the season goes on.
// From Divisional FULL_FROM to 1 the 10 games are always played: up, down or champion only comes with the last one.
// FULL_FROM is 0 (nobody, unless they choose it) until the apps with 1.0.25 are out: the ones before show a decided season
// of 10 games as empty. Then it goes back to 5, here and in functions/division-admin.cjs.
// Each player may choose otherwise for every divisional (divisionPlan/{uid}): 'full', always the 10 games, or 'short', only
// the needed ones. A season says so (full, written with its first game) and ends the way it began.
// In Divisional 1, reaching the wins makes a champion: a cup, and a new season in Divisional 1.
// Divisionales open at level 6: only games where both people are level 6 or more count, and only they see it.
// Against the same person only the first RIVAL_GAMES games count in each divisional (rematches or not);
// the count starts again when the player changes divisional.
export const SEASON_GAMES=10,FIRST_DIVISION=10,DIVISION_LEVEL=6,RIVAL_GAMES=2,FULL_FROM=0;
// [wins to stay, wins to go up] per divisional (Divisional 10 cannot go down; in 1, "up" is champion).
// These are the rules from before the administrator could change them: DO NOT edit them. Changes are made in the panel
// (Divisionales → Cambiar reglas) and live in the database (divisionRules). A season keeps the rules it began with
// (need, written with its first game); the ones already going without need finish with these.
export const DIVISIONS={10:[0,2],9:[2,3],8:[3,4],7:[3,4],6:[3,4],5:[3,5],4:[4,6],3:[4,7],2:[5,8],1:[6,9]};
export const DIVISION_COLORS={10:'#8a8f8c',9:'#8a8f8c',8:'#b07a4a',7:'#b07a4a',6:'#c9ccd0',5:'#c9ccd0',4:'#e8c983',3:'#e8c983',2:'#7fd6e8',1:'#f0b4ff'};

const clampDiv=n=>{const d=Math.round(Number(n));return d>=1&&d<=10?d:FIRST_DIVISION;};
// The rules in use: what the administrator saved in divisionRules ({d1:[stay,up],…,d10:[0,up],at}), or DIVISIONS for whatever is missing.
const validNeed=(div,n)=>!!n&&typeof n==='object'&&Number.isInteger(n[0])&&Number.isInteger(n[1])&&n[1]<=SEASON_GAMES&&(div===FIRST_DIVISION?n[0]===0:n[0]>=1)&&n[0]<n[1];
export function cleanRules(raw){
 return Object.fromEntries(Array.from({length:FIRST_DIVISION},(_,i)=>i+1).map(d=>[d,validNeed(d,raw?.['d'+d])?[raw['d'+d][0],raw['d'+d][1]]:[...DIVISIONS[d]]]));
}
// Whether a season that starts now in this divisional plays its 10 games.
export const playsAll=(div,plan)=>plan==='full'||plan!=='short'&&div<=FULL_FROM;
// The stored record, with defaults: div, games ('w'/'l' of this season), cups ({at: {at,wins}}), best,
// rivals ({uid: games counted against that person in this divisional}), need ([stay,up] of this season: the ones it
// began with, or today's rules when it has no games yet).
export function divisionState(raw,rules=DIVISIONS,plan=null){
 const r=raw&&typeof raw==='object'?raw:{};
 const games=typeof r.games==='string'?r.games.replace(/[^wl]/g,'').slice(0,SEASON_GAMES):'';
 const div=clampDiv(r.div);
 const rivals=r.rivals&&typeof r.rivals==='object'?r.rivals:{};
 // A season saved before the early close that has nothing left to play for already starts the next one.
 const own=validNeed(div,r.need)?[r.need[0],r.need[1]]:DIVISIONS[div];
 const settled=r.full!==true&&games.length>0&&games.length<SEASON_GAMES&&seasonSettled(div,games,own);
 const full=games&&!settled?r.full===true:playsAll(div,plan);
 return {div,games:settled?'':games,need:[...(games&&!settled?own:rules[div])],...(full?{full}:{}),rivals,cups:r.cups&&typeof r.cups==='object'?r.cups:{},best:Math.min(div,clampDiv(r.best??div)),season:(Number(r.season)||1)+(settled?1:0),event:r.event||null};
}
export const winsOf=games=>(String(games||'').match(/w/g)||[]).length;
// Nothing left to play for in this season: it already stays and can no longer go up or be champion.
export function seasonSettled(div,games,need=DIVISIONS[clampDiv(div)]){
 const [stay,up]=need,wins=winsOf(games),left=SEASON_GAMES-String(games||'').length;
 return wins>=stay&&wins+left<up;
}
export const cupCount=state=>Object.keys(state?.cups||{}).length;
// The person already counted RIVAL_GAMES games against that rival in this divisional.
export const rivalFull=(raw,rival)=>!!rival&&(Number(divisionState(raw).rivals[rival])||0)>=RIVAL_GAMES;

// Square n of the strip (1..10, "if you win n"): 'd' goes down, 's' stays, 'u' goes up, 'c' champion.
export function stripZone(div,n,need=DIVISIONS[clampDiv(div)]){
 const [stay,up]=need;
 return n<stay?'d':n<up?'s':div===1?'c':'u';
}

// One finished game against rival. Returns the new record (undefined: it does not count, the rival
// already had its RIVAL_GAMES here); event says what happened at that game
// ({kind:'up'|'down'|'champ'|'end', from, to, wins, games, need, at}) or stays the previous one.
// rules: today's (cleanRules), and plan: the player's choice; only a season that starts with this game takes them.
export function applyResult(raw,won,now=Date.now(),rival=null,rules=DIVISIONS,plan=null){
 if(rivalFull(raw,rival))return undefined;
 const s=divisionState(raw,rules,plan),games=s.games+(won?'w':'l'),wins=winsOf(games),played=games.length;
 const rivals=rival?{...s.rivals,[rival]:(Number(s.rivals[rival])||0)+1}:s.rivals;
 const [stay,up]=s.need,base={...s,games,rivals,updatedAt:now},{need,full,...closed}=base;
 // A new divisional starts the count against each person again. The next season takes its rules with its first game.
 const next=(kind,to,extra={})=>({...closed,...extra,div:to,best:Math.min(s.best,to),games:'',season:s.season+1,...(to!==s.div?{rivals:{}}:{}),
  event:{kind,from:s.div,to,wins,games:played,need,at:now}});
 // In a full season nothing is decided until the 10 games are played.
 const over=!s.full||played>=SEASON_GAMES;
 if(over&&wins>=up){
  if(s.div===1)return next('champ',1,{cups:{...s.cups,[now]:{at:now,wins,games:played}}});
  return next('up',s.div-1);
 }
 if(over&&s.div<FIRST_DIVISION&&wins+(SEASON_GAMES-played)<stay)return next('down',s.div+1);
 if(played>=SEASON_GAMES||over&&seasonSettled(s.div,games,need))return next('end',s.div);
 return base;
}

// Counts only a finished online 1 vs 1 between two people (no bots of the house, no 2 vs 2, no tournaments).
export function divisionPlayers(m,{tournament=false}={}){
 if(!m||m.status!=='settled'||m.mode==='2v2'||m.house||tournament||typeof m.winner!=='string')return null;
 const uids=['player1','player2'].map(seat=>m.players?.[seat]?.uid);
 if(uids.some(uid=>typeof uid!=='string'||uid.startsWith('bot:')||uid.startsWith('house_'))||uids[0]===uids[1])return null;
 if(!uids.includes(m.winner))return null;
 return uids.map(uid=>({uid,won:uid===m.winner}));
}
