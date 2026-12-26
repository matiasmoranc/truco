'use strict';
// The administrator fixes a player's divisional season after a game failure: add a won or lost game,
// take one out, or turn a win into a loss (or the other way). Same rules as divisions.js (in the game
// root, which the table server uses); tests/division-admin-regression.cjs checks both agree.
// The count against each rival is not touched. If the change decides the season (up, down, champion
// or nothing left to play for), it closes right then, the same way a real game would.
const SEASON_GAMES=10,FIRST_DIVISION=10,FULL_FROM=0; // FULL_FROM: see divisions.js
// The rules from before the panel could change them (see divisions.js): do not edit. Today's are in divisionRules.
const DIVISIONS={10:[0,2],9:[2,3],8:[3,4],7:[3,4],6:[3,4],5:[3,5],4:[4,6],3:[4,7],2:[5,8],1:[6,9]};
const clampDiv=n=>{const d=Math.round(Number(n));return d>=1&&d<=10?d:FIRST_DIVISION;};
// The rules in use: what the administrator saved in divisionRules ({d1:[stay,up],…,d10:[0,up],at}), or DIVISIONS for whatever is missing.
const validNeed=(div,n)=>!!n&&typeof n==='object'&&Number.isInteger(n[0])&&Number.isInteger(n[1])&&n[1]<=SEASON_GAMES&&(div===FIRST_DIVISION?n[0]===0:n[0]>=1)&&n[0]<n[1];
function cleanRules(raw){
 return Object.fromEntries(Array.from({length:FIRST_DIVISION},(_,i)=>i+1).map(d=>[d,validNeed(d,raw?.['d'+d])?[raw['d'+d][0],raw['d'+d][1]]:[...DIVISIONS[d]]]));
}
// What the panel sends ({1:[stay,up],…}), checked: the record for divisionRules, or an error saying which divisional is wrong.
function rulesRecord(input,now=Date.now()){
 const out={at:now};
 for(let d=1;d<=FIRST_DIVISION;d++){const n=input?.[d];if(!validNeed(d,n))throw new Error('Revisá la Divisional '+d+': para ascender hay que pedir más ganadas que para mantenerse, hasta '+SEASON_GAMES+'.');out['d'+d]=[n[0],n[1]];}
 return out;
}
const winsOf=games=>(String(games||'').match(/w/g)||[]).length;
function seasonSettled(div,games,need=DIVISIONS[clampDiv(div)]){
 const [stay,up]=need,wins=winsOf(games),left=SEASON_GAMES-String(games||'').length;
 return wins>=stay&&wins+left<up;
}
// plan: the player's choice, 'full' or 'short' for every divisional (divisionPlan/{uid}); without it, full from FULL_FROM up.
const playsAll=(div,plan)=>plan==='full'||plan!=='short'&&div<=FULL_FROM;
function divisionState(raw,rules=DIVISIONS,plan=null){
 const r=raw&&typeof raw==='object'?raw:{};
 const games=typeof r.games==='string'?r.games.replace(/[^wl]/g,'').slice(0,SEASON_GAMES):'';
 const div=clampDiv(r.div),rivals=r.rivals&&typeof r.rivals==='object'?r.rivals:{};
 const own=validNeed(div,r.need)?[r.need[0],r.need[1]]:DIVISIONS[div];
 const settled=r.full!==true&&games.length>0&&games.length<SEASON_GAMES&&seasonSettled(div,games,own);
 const full=games&&!settled?r.full===true:playsAll(div,plan);
 return {div,games:settled?'':games,need:[...(games&&!settled?own:rules[div])],...(full?{full}:{}),rivals,cups:r.cups&&typeof r.cups==='object'?r.cups:{},best:Math.min(div,clampDiv(r.best??div)),season:(Number(r.season)||1)+(settled?1:0),event:r.event||null};
}
// The season with these games: closed if they decide it (as applyResult in divisions.js does).
function withGames(raw,games,now,extraEvent={},rules=DIVISIONS,plan=null){
 const s=divisionState(raw,rules,plan),wins=winsOf(games),played=games.length;
 const [stay,up]=s.need,base={...s,games,updatedAt:now},{need,full,...closed}=base;
 const next=(kind,to,extra={})=>({...closed,...extra,div:to,best:Math.min(s.best,to),games:'',season:s.season+1,...(to!==s.div?{rivals:{}}:{}),
  event:{kind,from:s.div,to,wins,games:played,need,at:now,...extraEvent}});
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
// op: 'win' / 'loss' add a game at the end; 'remove' takes out game number index (0-based);
// 'flip' turns game index into the other result. expected: the games the panel showed (so two
// changes at once do not step on each other).
function editDivision(raw,{op,index,expected,now=Date.now(),rules=DIVISIONS,plan=null}){
 const s=divisionState(raw),games=s.games;
 if(typeof expected!=='string'||expected!==games)throw new Error('La temporada cambió mientras la mirabas. Actualizá y probá de nuevo.');
 const i=Number(index);
 let next;
 if(op==='win'||op==='loss'){if(games.length>=SEASON_GAMES)throw new Error('La temporada ya tiene 10 partidos.');next=games+(op==='win'?'w':'l');}
 else if(op==='remove'||op==='flip'){
  if(!Number.isInteger(i)||i<0||i>=games.length)throw new Error('Ese partido no existe.');
  next=op==='remove'?games.slice(0,i)+games.slice(i+1):games.slice(0,i)+(games[i]==='w'?'l':'w')+games.slice(i+1);
 }else throw new Error('Cambio inválido.');
 return withGames(raw,next,now,{admin:true},rules,plan);
}
module.exports={cleanRules,rulesRecord,editDivision,divisionState,DIVISIONS,SEASON_GAMES};
