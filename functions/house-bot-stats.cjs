'use strict';
// How the house bots do against people: share of finished 1 vs 1 games the bot won, by the person's level
// (their level today), per week, and before/after each change to the bots (HOUSE_BOT_UPDATES).
// A game counts once it is settled. Games the person lost by leaving, by time or by disconnecting are left
// out unless includeQuits: those say nothing about how well the bot plays.
const DAY_MS=86400000;
const dayOf=at=>new Date(at-3*3600000).toISOString().slice(0,10);
const addDays=(day,n)=>new Date(Date.parse(day+'T12:00:00Z')+n*DAY_MS).toISOString().slice(0,10);
const weekStart=day=>{const d=new Date(day+'T12:00:00Z').getUTCDay();return addDays(day,-((d+6)%7));};
const isHouse=uid=>typeof uid==='string'&&uid.startsWith('house_');
const QUITS=['abandon','inactivity','disconnect'];

// The changes to the bots, newest last: the admin marks them on the chart and compares before and after.
// at: when the table server with the change went out (games settled before it count as before).
const HOUSE_BOT_UPDATES=[{day:'2026-12-01',at:Date.parse('2026-12-01T16:27:27Z'),name:'Leen tus cartas (envido, flor y lo tirado) y esconden el envido'}];

// Same as levels.js levelFor (points in tenths).
const pointsForLevel=level=>level<=5?30:level<=10?50:level<=20?80:level<=37?120:level<=39?200:level<=49?300:level<=74?500:950;
function levelOf(tenths=0){let level=1,left=Math.max(0,Math.floor(Number(tenths)||0));while(left>=pointsForLevel(level)){left-=pointsForLevel(level);level++;}return level;}

const BANDS=[{label:'Nivel 1 a 4',min:1,max:4},{label:'Nivel 5 a 9',min:5,max:9},{label:'Nivel 10 a 14',min:10,max:14},{label:'Nivel 15 a 19',min:15,max:19},{label:'Nivel 20 o más',min:20,max:Infinity}];

// One row per settled game between one person and a house bot.
function houseGames(matches,exclude=new Set()){
 const rows=[];
 for(const m of Object.values(matches||{})){
  const at=Number(m?.settledAt);if(m?.status!=='settled'||!Number.isFinite(at)||at<=0||m.mode==='2v2')continue;
  const players=Object.values(m.players||{}).filter(Boolean),bots=players.filter(p=>isHouse(p.uid)),people=players.filter(p=>!isHouse(p.uid)&&!String(p.uid||'').startsWith('bot:'));
  if(bots.length!==1||people.length!==1||exclude.has(people[0].uid))continue;
  const winner=m.winner,reason=m.session?.room?.matchResult?.reason||null;
  if(winner!==bots[0].uid&&winner!==people[0].uid)continue;
  rows.push({at,day:dayOf(at),uid:people[0].uid,bot:bots[0].name||'Bot',botWon:winner===bots[0].uid,quit:winner===bots[0].uid&&QUITS.includes(reason)});
 }
 return rows.sort((a,b)=>a.at-b.at);
}

const tally=list=>{const games=list.length,botWins=list.filter(r=>r.botWon).length;return {games,botWins,pct:games?botWins/games:null,people:new Set(list.map(r=>r.uid)).size};};

// levels: {uid: {points}}; minLevel: only people at that level or more.
function summary(rows,levels={},{now=Date.now(),minLevel=1,includeQuits=false,weeks=10}={}){
 const today=dayOf(now);
 const withLevel=rows.map(r=>({...r,level:levelOf(levels[r.uid]?.points)})).filter(r=>includeQuits||!r.quit);
 const list=withLevel.filter(r=>r.level>=minLevel);
 const inRange=(from,to)=>list.filter(r=>r.day>=from&&r.day<=to);
 const last7=tally(inRange(addDays(today,-6),today)),prev7=tally(inRange(addDays(today,-13),addDays(today,-7)));
 const firstWeek=addDays(weekStart(today),-7*(weeks-1));
 const weekly=Array.from({length:weeks},(_,i)=>{const from=addDays(firstWeek,7*i),to=addDays(from,6);return {from,to,...tally(inRange(from,to)),update:HOUSE_BOT_UPDATES.find(u=>u.day>=from&&u.day<=to)?.name||null};});
 const bands=BANDS.map(b=>{const all=withLevel.filter(r=>r.level>=b.min&&r.level<=b.max);return {label:b.label,min:b.min,...tally(all),recent:tally(all.filter(r=>r.day>=addDays(today,-6)))};});
 // Each change: the 14 days before it against the days since (up to 14).
 const updates=HOUSE_BOT_UPDATES.map(u=>({...u,before:tally(list.filter(r=>r.at<u.at&&r.at>=u.at-14*DAY_MS)),after:tally(list.filter(r=>r.at>=u.at&&r.at<u.at+14*DAY_MS))}));
 return {today,minLevel,includeQuits,total:tally(list),last7,prev7,weekly,bands,updates,quits:withLevel.length<rows.length?rows.length-withLevel.length:0,firstDay:rows[0]?.day||null};
}

module.exports={HOUSE_BOT_UPDATES,BANDS,houseGames,summary,levelOf};
