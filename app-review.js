// Rating the app in the stores, from inside the game (apps only, never the web). The store's own window is
// asked for (Apple's and Google's in-app review): the store decides whether it really shows (Apple at most
// 3 times a year), and nothing is asked before it ("do you like it?") nor given for it.
// When: on the result screen, 2 seconds after winning 2 games in a row, by someone who finished at least 5
// games on 5 different days, and at most once every 60 days. Kept in this phone only.
const KEY='truco-review-v1';
export const REVIEW_MIN_GAMES=5,REVIEW_MIN_DAYS=5,REVIEW_STREAK=2,REVIEW_EVERY_MS=60*86400000;
// The day in Uruguay (UTC-3), so a night of games counts as one day.
const uyDay=at=>new Date(at-3*3600000).toISOString().slice(0,10);

export function installAppReview({native=globalThis.trucoNative,storage=globalThis.localStorage,now=()=>Date.now(),wait=ms=>new Promise(done=>setTimeout(done,ms))}={}){
 const load=()=>{try{const s=JSON.parse(storage.getItem(KEY)||'null');if(s&&typeof s==='object')return {games:Number(s.games)||0,days:Array.isArray(s.days)?s.days:[],streak:Number(s.streak)||0,askedAt:Number(s.askedAt)||0,seen:Array.isArray(s.seen)?s.seen:[]};}catch{}return {games:0,days:[],streak:0,askedAt:0,seen:[]};};
 const save=s=>{try{storage.setItem(KEY,JSON.stringify(s));}catch{}};
 // A finished game, once per game (key). won: true, false, or null when it cannot tell (it then only counts the game).
 function record(key,won){
  if(!native?.isNative||!key)return false;
  const s=load();if(s.seen.includes(key))return false;
  s.seen=[...s.seen,key].slice(-30);s.games++;
  const day=uyDay(now());if(!s.days.includes(day))s.days=[...s.days,day].slice(-10);
  if(won===true)s.streak++;else if(won===false)s.streak=0;
  const ready=s.games>=REVIEW_MIN_GAMES&&s.days.length>=REVIEW_MIN_DAYS&&s.streak>=REVIEW_STREAK&&(!s.askedAt||now()-s.askedAt>=REVIEW_EVERY_MS);
  if(ready){s.askedAt=now();s.streak=0;}
  save(s);
  // A moment after the result shows, never in the middle of a game.
  if(ready&&native.requestReview)wait(2000).then(()=>native.requestReview()).catch(()=>{});
  return ready;
 }
 // "Calificar la app": the game's page in the store (always works, even when the review window no longer shows).
 async function openStore(){if(native?.isNative&&native.openStoreListing)await native.openStoreListing();}
 return {record,openStore,available:()=>!!native?.isNative};
}
