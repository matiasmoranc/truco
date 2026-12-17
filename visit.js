// Counts one anonymous visit per page load for the admin statistics. It sends
// only the platform, the page and whether this device already came today.
const ENDPOINT='https://us-central1-truco-6553d.cloudfunctions.net/siteVisit';
const DAY_KEY='truco-visit-day',TEST_KEY='truco-test-device',GUEST_DAY_KEY='truco-guest-day';
const GUEST_ENDPOINT='https://us-central1-truco-6553d.cloudfunctions.net/guestVisit';
const USAGE_ENDPOINT='https://us-central1-truco-6553d.cloudfunctions.net/siteUsage';
const SESSION_ENDPOINT='https://us-central1-truco-6553d.cloudfunctions.net/siteSession';
const JOURNEY_KEY='truco-journey',USAGE_DAY_KEY='truco-usage-day',JOURNEY_PAGES=['anotador','aprender'];

// Static pages inside the app have no trucoNative, but the native bridge still
// injects Capacitor into every page.
function nativePlatform(){
 if(globalThis.trucoNative?.isNative)return globalThis.trucoNative.platform;
 const bridge=globalThis.Capacitor;
 return bridge?.isNativePlatform?.()?bridge.getPlatform():null;
}
export function visitPlatform(nav=globalThis.navigator,native=nativePlatform()){
 if(native)return native==='ios'?'app-ios':'app-android';
 const agent=nav?.userAgent||'';
 if(/iPhone|iPad|iPod/.test(agent)||(/Macintosh/.test(agent)&&nav?.maxTouchPoints>1))return 'web-ios';
 if(/Android/.test(agent))return 'web-android';
 return 'web-desktop';
}
export function visitPage(path=globalThis.location?.pathname||''){
 if(/descargar/.test(path))return 'descargar';
 if(/publicidad/.test(path))return 'publicidad';
 if(/anotador/.test(path))return 'anotador';
 if(/aprender/.test(path))return 'aprender';
 if(/\/$|index\.html$/.test(path))return 'juego';
 return 'otra';
}
// Where the visit came from: a campaign tag or the referring site's host.
export function visitReferrer(location=globalThis.location,referrer=globalThis.document?.referrer||''){
 let tag='';try{tag=new URLSearchParams(location?.search||'').get('utm_source')||'';}catch{}
 if(/^[a-z0-9.-]{1,80}$/i.test(tag))return tag.toLowerCase();
 try{const host=new URL(referrer).hostname;return host&&host!==location?.hostname?host.slice(0,80):'';}catch{return '';}
}
function uruguayDay(now=new Date()){return new Intl.DateTimeFormat('en-CA',{timeZone:'America/Montevideo'}).format(now);}
function storedDay(){try{return localStorage.getItem(DAY_KEY);}catch{return null;}}
function storeDay(day){try{localStorage.setItem(DAY_KEY,day);}catch{/* Private mode: every visit counts as new. */}}
// A device where a test account played: its visits count apart from the real ones.
function testDevice(){try{return localStorage.getItem(TEST_KEY)==='1';}catch{return false;}}
export function markTestDevice(test){try{if(test)localStorage.setItem(TEST_KEY,'1');else localStorage.removeItem(TEST_KEY);}catch{/* Storage unavailable. */}}

export function recordVisit({fetch=globalThis.fetch,nav=globalThis.navigator,location=globalThis.location}={}){
 if(!location||typeof fetch!=='function')return null;
 // Local copies, crawlers and automated browsers stay out of the numbers.
 if(!nativePlatform()&&/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location?.hostname||''))return null;
 // Claude's own browser checks the live site while working on it: not a visitor.
 if(nav?.webdriver||/bot|crawl|spider|slurp|lighthouse|headless|Claude\//i.test(nav?.userAgent||''))return null;
 const day=uruguayDay(),known=storedDay()!==null,first=storedDay()!==day;storeDay(day);
 const data={platform:visitPlatform(nav),page:visitPage(location?.pathname),first,ref:visitReferrer(location),...(testDevice()?{test:true}:{})};
 usageContext={fetch,platform:data.platform};
 startSessionClock({fetch,platform:data.platform,page:data.page});
 if(!known&&JOURNEY_PAGES.includes(data.page))startJourney({page:data.page,ref:data.ref,day});
 if(data.page==='juego')journeyStep('game');
 if(readStored(JOURNEY_KEY)?.day!==day&&readStored(JOURNEY_KEY))journeyStep('returned');
 return visitRequest=fetch(ENDPOINT,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({data}),keepalive:true})
  .then(response=>response?.json?.()).then(body=>{const r=body?.result;if(r?.id&&r?.day)pendingVisit={visitId:r.id,visitDay:r.day};}).catch(()=>null);
}
// Time spent: one session per page load (or app launch). It says it started, then sends
// 30 seconds each time the page has been on screen that long (hidden time does not count).
// The game tells which part is open (lobby, waiting room, match…) and whether someone signed in.
const SESSION_AREAS=['inicio','lobby','sala','partida','bot','aprender','anotador','otra'];
export function startSessionClock({fetch=globalThis.fetch,platform,page,doc=globalThis.document,now=()=>Date.now(),every=5000}={}){
 if(typeof fetch!=='function'||!doc)return null;
 const sid=now().toString(36)+'-'+Math.random().toString(36).slice(2,10);
 const area=()=>{let a=null;try{a=globalThis.trucoArea?.();}catch{/* The game is still loading. */}return SESSION_AREAS.includes(a)?a:page==='juego'?'inicio':SESSION_AREAS.includes(page)?page:'otra';};
 const signed=()=>{try{return !!globalThis.trucoSignedIn?.();}catch{return false;}};
 const tick=seconds=>fetch(SESSION_ENDPOINT,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({data:{sid,platform,page,area:area(),signed:signed(),seconds,...(testDevice()?{test:true}:{})}}),keepalive:true})?.catch?.(()=>null);
 tick(0);
 let last=now(),onScreen=0;
 const check=()=>{const t=now(),visible=doc.visibilityState!=='hidden';if(visible)onScreen+=Math.min(t-last,every*3);last=t;while(onScreen>=30000){onScreen-=30000;tick(30);}};
 doc.addEventListener?.('visibilitychange',check);
 const timer=setInterval(check,every);timer?.unref?.();
 return {sid,check,stop:()=>clearInterval(timer)};
}
// The visit that opened this page, handed once to the first signal after signing in.
// In the app the session comes back before the visit is answered, so the first signal
// waits for it a few seconds instead of going out without it.
let pendingVisit=null,visitRequest=null;
export async function takeVisit(wait=4000){
 if(!pendingVisit&&visitRequest)await Promise.race([visitRequest,new Promise(done=>setTimeout(done,wait))]);
 visitRequest=null;const visit=pendingVisit;pendingVisit=null;return visit;
}
// "Jugar sin cuenta": marks this page's visit as a guest one, once per page load. The
// visit stays available, so it can still be claimed if the guest signs in later.
let guestMarked=false;
export async function markGuestVisit({fetch=globalThis.fetch,wait=6000}={}){
 if(guestMarked||typeof fetch!=='function')return false;
 guestMarked=true;
 if(!pendingVisit&&visitRequest)await Promise.race([visitRequest,new Promise(done=>setTimeout(done,wait))]);
 const visit=pendingVisit;if(!visit)return false;
 const day=uruguayDay();let first=true;
 try{first=localStorage.getItem(GUEST_DAY_KEY)!==day;localStorage.setItem(GUEST_DAY_KEY,day);}catch{/* Private mode: counts as a new guest. */}
 await fetch(GUEST_ENDPOINT,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({data:{...visit,first}}),keepalive:true}).catch(()=>null);
 return true;
}
// Use of the scorer and the learning section. It stays silent where visits are not counted.
let usageContext=null;
function readStored(key){try{return JSON.parse(localStorage.getItem(key));}catch{return null;}}
function store(key,value){try{localStorage.setItem(key,JSON.stringify(value));return true;}catch{return false;}}
function sendUsage(data){
 if(!usageContext)return;
 const body={platform:usageContext.platform,...data,...(testDevice()?{test:true}:{})};
 // A bare call: the browser fetch fails ("Illegal invocation") when called as a method of another object.
 const send=usageContext.fetch;
 send(USAGE_ENDPOINT,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({data:body}),keepalive:true})?.catch?.(()=>null);
}
// A device that first came through the scorer or the guide keeps that landing, and each
// next step counts once for it. Devices that already knew the site have no journey.
function claimStep(step){
 const journey=readStored(JOURNEY_KEY);
 if(!usageContext||!step||!journey||journey.steps?.includes(step))return null;
 if(!store(JOURNEY_KEY,{...journey,steps:[...(journey.steps||[]),step]}))return null;
 return {step,landing:{page:journey.page,ref:journey.ref,day:journey.day}};
}
function startJourney({page,ref,day}){if(store(JOURNEY_KEY,{page,ref,day,steps:[]}))journeyStep('landing');}
export function journeyStep(step){const data=claimStep(step);if(data)sendUsage(data);}
function eventStep(event){
 if(event==='anotador-game-open')return 'scorer';
 if(event==='aprender-game-open')return 'learn';
 const page=readStored(JOURNEY_KEY)?.page;
 if(page==='anotador')return {'anotador-web-start':'used','anotador-web-finish':'finished'}[event]||null;
 return page==='aprender'&&event==='aprender-web-end'?'used':null;
}
// extra: the points chosen when a scorer match starts.
export function trackUsage(event,extra={}){
 if(!usageContext)return;
 const day=uruguayDay(),stored=readStored(USAGE_DAY_KEY),seen=stored?.day===day&&Array.isArray(stored.events)?stored.events:[],first=!seen.includes(event);
 if(first)store(USAGE_DAY_KEY,{day,events:[...seen,event]});
 sendUsage({event,first,...extra,...claimStep(eventStep(event))});
}
recordVisit();
