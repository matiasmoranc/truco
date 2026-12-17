// The ads banner of the lobby. Who sees it is chosen in admin → Publicidad (nobody, the list, everyone with an
// account, or everyone); adsLive is readable only by them, so a refused read means "not for you".
// It runs the administrator's own ads (adsLive/lobbyAds, each with its colors, font, size, image and text) and the
// paid ad of the lobby (adsLive/lobby), one after another. With none, it invites to advertise (publicidad.html).
import {adViews,adTap} from './ad-track.js?v=20261215-adstats';
// The fonts an ad can use. The ones not loaded by the game come from Google Fonts only when an ad uses them.
export const AD_FONTS={dm:{css:"'DM Sans',sans-serif",google:null},
 museomoderno:{css:"'MuseoModerno',sans-serif",google:"MuseoModerno:wght@500;700"},
 montserrat:{css:"'Montserrat',sans-serif",google:"Montserrat:wght@500;800"},
 poppins:{css:"'Poppins',sans-serif",google:"Poppins:wght@500;700"},
 fredoka:{css:"'Fredoka',sans-serif",google:"Fredoka:wght@500;700"},
 bebas:{css:"'Bebas Neue',sans-serif",google:"Bebas+Neue"},
 oswald:{css:"'Oswald',sans-serif",google:"Oswald:wght@500;700"},
 anton:{css:"'Anton',sans-serif",google:"Anton"},
 righteous:{css:"'Righteous',sans-serif",google:"Righteous"},
 bungee:{css:"'Bungee',sans-serif",google:"Bungee"},
 playfair:{css:"'Playfair Display',serif",google:null},
 merriweather:{css:"'Merriweather',serif",google:"Merriweather:wght@400;700"},
 robotoslab:{css:"'Roboto Slab',serif",google:"Roboto+Slab:wght@500;700"},
 lobster:{css:"'Lobster',cursive",google:"Lobster"},
 pacifico:{css:"'Pacifico',cursive",google:"Pacifico"},
 caveat:{css:"'Caveat',cursive",google:null},
 marker:{css:"'Permanent Marker',cursive",google:"Permanent+Marker"},
 system:{css:"system-ui,sans-serif",google:null}};
const loadedFonts=new Set();
export function loadAdFont(key){const g=AD_FONTS[key]?.google;if(!g||loadedFonts.has(key))return;loadedFonts.add(key);
 const l=document.createElement('link');l.rel='stylesheet';l.href='https://fonts.googleapis.com/css2?family='+g+'&display=swap';document.head.append(l);}
// One ad as the banner shows it; the administrator panel uses it too for its preview.
export function adItem(ad){
 const s=document.createElement('span');s.className='ads-item';
 if(ad.bg){s.style.background=ad.bg;s.classList.add('styled');}
 if(ad.color)s.style.color=ad.color;
 const font=AD_FONTS[ad.font]?ad.font:'dm';loadAdFont(font);s.style.fontFamily=AD_FONTS[font].css;
 const size=Number(ad.size)||15;s.style.fontSize=size+'px';
 if(ad.logo){const i=new Image();i.src=ad.logo;i.alt='';i.style.height=Math.round(Math.min(36,size*2.1))+'px';s.append(i);}
 if(ad.title)s.append(Object.assign(document.createElement('b'),{textContent:ad.title}));
 if(ad.text)s.append(Object.assign(document.createElement('i'),{textContent:ad.text,className:ad.title?'':'alone'}));
 return s;
}
export function liveLobbyAds(live,now=Date.now()){
 const own=Object.entries(live?.lobbyAds||{}).map(([id,a])=>a&&{...a,id}).filter(a=>a&&a.on!==false&&!(Number(a.until)>0&&Number(a.until)<=now)).sort((a,b)=>(a.createdAt||0)-(b.createdAt||0));
 const paid=live?.lobby&&Number(live.lobby.until)>now?[{id:'req-'+(live.lobby.requestId||'lobby'),title:live.lobby.name,logo:live.lobby.logo,link:live.lobby.link}]:[];
 return [...own,...paid];
}
export function installAdsBanner({$,services,getState}){
 const banner=$('ads-banner');if(!banner)return {follow:async()=>{}};
 const native=!!globalThis.trucoNative?.isNative;
 let followed,stop=null,live=null,allowed=false;
 const invite=()=>{const s=document.createElement('span');s.className='ads-item';s.innerHTML='<b>Acá puede aparecer tu marca</b><i>Tocá acá para ver las opciones ›</i>';return s;};
 const openInvite=()=>{location.href=(native?'https://trucouruguayo.uy':'')+'/publicidad.html?lugar=lobby';};
 function render(){
  banner.hidden=!allowed;if(!allowed)return;
  const ads=liveLobbyAds(live);shown=JSON.stringify(ads);
  const track=document.createElement('span');track.className='ads-track';
  // Two copies of the same run, so it loops with no gap; a short run repeats to fill the strip.
  const run=ads.length?ads:[null],per=Math.max(run.length,Math.ceil(3/run.length)*run.length);
  for(let k=0;k<2;k++){const half=document.createElement('span');half.className='ads-half';
   for(let i=0;i<per;i++){const ad=run[i%run.length],item=ad?adItem(ad):invite();
    item.addEventListener('click',event=>{event.stopPropagation();adTap(ad?ad.id:'invite');if(ad?.link)window.open(ad.link,'_blank','noopener');else openInvite();});half.append(item);}
   track.append(half);}
  // Long runs go slower, so each ad stays readable.
  track.style.animationDuration=Math.max(24,per*8)+'s';
  banner.classList.toggle('has-ad',ads.length>0);banner.replaceChildren(track);
  banner.setAttribute('aria-label',ads.length?'Publicidad: '+ads.map(a=>a.title||a.text).join(', '):'Acá puede aparecer tu marca. Tocá acá para ver las opciones');
  banner.onclick=()=>{const first=ads.find(a=>a.link);adTap(first?first.id:'invite');if(first)window.open(first.link,'_blank','noopener');else openInvite();};
 }
 // Local only: ?ads (invitation) or ?ads=demo (two ads) to see the banner without the database.
 const demo=/^(localhost|127.0.0.1)$/.test(location.hostname)?new URLSearchParams(location.search).get('ads'):null;
 async function follow(){
  if(demo!=null){allowed=true;live=demo==='demo'?{lobby:{name:'Pizzería Sol',until:Date.now()+864e5},lobbyAds:{a:{title:'Parrilla El Fogón',text:'2x1 los jueves',bg:'#7a1f1f',color:'#ffe9b0',font:'playfair',size:17,on:true}}}:null;render();return;}
  // Signed in or not: when the administrator opens the banner to everyone, the database lets guests read it too.
  const uid=getState().uid||'';if(uid===followed)return;
  followed=uid;try{stop?.();}catch{}stop=null;allowed=false;live=null;render();
  const fb=await services();
  stop=fb.onValue(fb.ref(fb.db,'adsLive'),snap=>{allowed=true;live=snap.val();render();},()=>{allowed=false;render();});
 }
 // An ad that ends while the page is open leaves the run (only then, so the strip does not jump).
 let shown='';
 setInterval(()=>{const key=JSON.stringify(liveLobbyAds(live));if(allowed&&key!==shown)render();},60000);
 // Views: the ads of the strip count once per page load, when the banner is really on screen.
 setInterval(()=>{if(!allowed||demo!=null||document.visibilityState!=='visible'||!banner.getClientRects().length)return;const ads=liveLobbyAds(live);adViews(ads.length?ads.map(a=>a.id):['invite']);},3000);
 return {follow};
}
