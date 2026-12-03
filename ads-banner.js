// The ads banner of the lobby (first stage: only for the people added in admin → Publicidad and the
// administrators; adsLive is readable by them only, so a refused read means "not for you").
// A place with an ad shows its logo and name running; an empty one invites to advertise (publicidad.html).
export function installAdsBanner({$,services,getState}){
 const banner=$('ads-banner');if(!banner)return {follow:async()=>{}};
 const native=!!globalThis.trucoNative?.isNative;
 let followed=null,stop=null,live=null,allowed=false;
 function render(){
  banner.hidden=!allowed;if(!allowed)return;
  const ad=live?.lobby&&Number(live.lobby.until)>Date.now()?live.lobby:null;
  const track=document.createElement('span');track.className='ads-track';
  const item=()=>{
   const s=document.createElement('span');s.className='ads-item';
   if(ad){if(ad.logo){const i=new Image();i.src=ad.logo;i.alt='';s.append(i);}s.append(Object.assign(document.createElement('b'),{textContent:ad.name}));}
   else s.innerHTML='<b>Acá puede aparecer tu marca</b><i>Tocá acá para ver las opciones ›</i>';
   return s;
  };
  // Two copies of the same run, so it loops with no gap.
  for(let k=0;k<2;k++){const half=document.createElement('span');half.className='ads-half';for(let i=0;i<3;i++)half.append(item());track.append(half);}
  banner.classList.toggle('has-ad',!!ad);banner.replaceChildren(track);
  banner.setAttribute('aria-label',ad?'Publicidad: '+ad.name:'Acá puede aparecer tu marca. Tocá acá para ver las opciones');
  banner.onclick=()=>{
   if(ad?.link){window.open(ad.link,'_blank','noopener');return;}
   // The apps open the page on the web (the system browser), where the payment works.
   location.href=(native?'https://trucouruguayo.uy':'')+'/publicidad.html?lugar=lobby';
  };
 }
 // Local only: ?ads (invitation) or ?ads=demo (an ad) to see the banner without the database.
 const demo=/^(localhost|127.0.0.1)$/.test(location.hostname)?new URLSearchParams(location.search).get('ads'):null;
 async function follow(){
  if(demo!=null){allowed=true;live=demo==='demo'?{lobby:{name:'Pizzería Sol',until:Date.now()+864e5}}:null;render();return;}
  const uid=getState().uid;if(uid===followed)return;
  followed=uid;try{stop?.();}catch{}stop=null;allowed=false;live=null;render();
  if(!uid)return;
  const fb=await services();
  stop=fb.onValue(fb.ref(fb.db,'adsLive'),snap=>{allowed=true;live=snap.val();render();},()=>{allowed=false;render();});
 }
 // An ad that ends while the page is open goes back to the invitation.
 setInterval(()=>{if(allowed&&live?.lobby&&Number(live.lobby.until)<=Date.now())render();},60000);
 return {follow};
}
