// Counts how many saw and tapped each ad (admin → Publicidad). Each ad on screen sends one "view" per page load,
// and each tap a "tap". "first" says this device had not sent that for that ad yet today (people per day).
// Ad ids: an own ad of the banner (its id), a paid one ('req-'+request id), the invitation ('invite',
// 'invite-bar1..3' on the wall of the Lobby Virtual). Only that and the device's test flag are sent.
const ENDPOINT='https://us-central1-truco-6553d.cloudfunctions.net/adEvent';
const DAY_KEY='truco-ad-day',TEST_KEY='truco-test-device';
const viewed=new Set();let queue=[],timer=null;
const native=()=>!!(globalThis.trucoNative?.isNative||globalThis.Capacitor?.isNativePlatform?.());
function silent(){
 if(!native()&&/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname))return true;
 return !!navigator.webdriver||/bot|crawl|spider|slurp|lighthouse|headless|Claude\//i.test(navigator.userAgent||'');
}
function uruguayDay(){return new Intl.DateTimeFormat('en-CA',{timeZone:'America/Montevideo'}).format(new Date());}
// First time today on this device for this ad and kind.
function firstToday(key){
 const day=uruguayDay();let seen={};
 try{const s=JSON.parse(localStorage.getItem(DAY_KEY));if(s?.day===day)seen=s.seen||{};}catch{}
 if(seen[key])return false;seen[key]=1;
 try{localStorage.setItem(DAY_KEY,JSON.stringify({day,seen}));}catch{/* Private mode: counts as new. */}
 return true;
}
function test(){try{return localStorage.getItem(TEST_KEY)==='1';}catch{return false;}}
function flush(){
 timer=null;const events=queue.splice(0,30);if(!events.length)return;
 fetch(ENDPOINT,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({data:{events,...(test()?{test:true}:{})}}),keepalive:true}).catch(()=>null);
 if(queue.length)timer=setTimeout(flush,800);
}
function send(ad,kind){
 if(typeof ad!=='string'||!ad||silent())return;
 queue.push({ad,kind,first:firstToday(kind+':'+ad)});
 if(kind==='tap')flush();else if(!timer)timer=setTimeout(flush,800);
}
// Ads now on screen: each counts once per page load.
export function adViews(ids){for(const id of ids)if(id&&!viewed.has(id)){viewed.add(id);send(id,'view');}}
export function adTap(id){send(id,'tap');}
