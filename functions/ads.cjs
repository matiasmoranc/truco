'use strict';
// Advertising. The administrator chooses who sees each place (adsAudience/{lobby|bar}): 'off' (nobody, not even the
// administrators), 'list' (the people added in adsAccess/{uid} and the administrators; the default) or 'all'
// (everyone with an account); the lobby banner also 'public' (everyone, signed in or not). The page publicidad.html
// opens to the list, and to everyone once a place is 'all' or 'public'.
// - adsLive/lobbyAds/{id}: the administrator's own ads for the lobby banner, each with its look:
//   {title,text,logo,link,bg,color,font,size,on,createdAt,until}. The banner runs the ones on, one after another.
// - adsSlots/{slot}: {price, discount:{percent,until}} set from the admin (the default price is used when there is
//   none). A discount lowers the price per week while it lasts (until empty: until it is taken off).
// - adsAdmin/seenAt: when the administrator last opened the Publicidad tab; newer requests are "new".
// - adsLive/{slot}: {name,logo,link,from,until,requestId}: the ad being shown; readable by those who can see the
//   lobby banner (the apps read it whole). adsBarLive/{bar1..3}: a copy of the bar's places, readable by those who
//   can see the bar's ad wall.
// - adRequests/{id}: what a business asked for: {uid,business,contact,slot,weeks,amount,logo,link,message,
//   mode:'pay'|'contact', status:'pending'|'paid'|'contact'|'approved'|'rejected'|'refunded'}. Functions only.
// - adMine/{uid}/{id}: true, so the page shows a person their own requests.
// A paid request waits for the administrator: approved, it goes live for the weeks paid; rejected, the payment is
// refunded. Mercado Pago payments carry external_reference "ad:{id}" (tournaments use "tid:uid").
const MP_API='https://api.mercadopago.com';
const SITE='https://trucouruguayo.uy/';
const WEEK=7*24*3600*1000;
const SLOTS={
 lobby:{name:'Banner del lobby',where:'La franja de abajo de la pantalla principal del juego. La ve todo el que entra a jugar.',price:1500,order:0},
 bar1:{name:'Cuadro 1 del Lobby Virtual',where:'Pared de publicidad del Lobby Virtual, el primero desde la entrada.',price:800,order:1},
 bar2:{name:'Cuadro 2 del Lobby Virtual',where:'Pared de publicidad del Lobby Virtual, el del medio.',price:800,order:2},
 bar3:{name:'Cuadro 3 del Lobby Virtual',where:'Pared de publicidad del Lobby Virtual, el del fondo.',price:800,order:3},
};
const AUDIENCES=['off','list','all','public'],PLACES=['lobby','bar'];
const FONTS=['dm','museomoderno','montserrat','poppins','fredoka','bebas','oswald','anton','righteous','bungee','playfair','merriweather','robotoslab','lobster','pacifico','caveat','marker','system'],COLOR=/^#[0-9a-fA-F]{6}$/,AD_IMAGE_MAX=200000;
// One ad of the lobby banner as the administrator wrote it, checked.
function cleanLobbyAd(input={}){
 const title=text(input.title,40),body=text(input.text,90);
 if(!title&&!body)throw new Error('Escribí un título o un texto.');
 let link=text(input.link,200);
 if(link&&!/^https?:\/\//i.test(link))link='https://'+link;
 if(link&&!/^https?:\/\/[^\s/$.?#][^\s]*\.[^\s]{2,}$/i.test(link))throw new Error('El link no parece válido.');
 const logo=typeof input.logo==='string'&&input.logo?input.logo:'';
 if(logo&&(!LOGO.test(logo)||logo.length>AD_IMAGE_MAX))throw new Error('La imagen tiene que ser PNG, JPG o WEBP liviana.');
 const bg=COLOR.test(input.bg)?input.bg.toLowerCase():'#3a3f3d',color=COLOR.test(input.color)?input.color.toLowerCase():'#ffffff';
 const font=FONTS.includes(input.font)?input.font:'dm',size=Math.round(Number(input.size));
 const until=Number(input.until)>0?Number(input.until):null;
 return {title,text:body,logo:logo||null,link:link||null,bg,color,font,size:size>=12&&size<=26?size:15,on:input.on!==false,until};
}
const ID=/^[A-Za-z0-9_-]{1,40}$/,UID=/^[A-Za-z0-9_-]{1,128}$/;
const LOGO=/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/,LOGO_MAX=450000;
const text=(v,max)=>typeof v==='string'?v.replace(/\s+/g,' ').trim().slice(0,max):'';

// What a business sends from the page, checked. The logo is a small image already shrunk by the page.
function cleanRequest(input={}){
 const business=text(input.business,60),contact=text(input.contact,120),message=text(input.message,500);
 const slot=String(input.slot||''),weeks=Number(input.weeks),mode=input.mode==='contact'?'contact':'pay';
 if(business.length<2)throw new Error('Escribí el nombre de tu marca.');
 if(contact.length<5)throw new Error('Dejanos un teléfono o un mail para hablar con vos.');
 if(!SLOTS[slot])throw new Error('Elegí un lugar.');
 if(!Number.isInteger(weeks)||weeks<1||weeks>12)throw new Error('Elegí de 1 a 12 semanas.');
 let link=text(input.link,200);
 if(link&&!/^https?:\/\//i.test(link))link='https://'+link;
 if(link&&!/^https?:\/\/[^\s/$.?#][^\s]*\.[^\s]{2,}$/i.test(link))throw new Error('El link de tu página no parece válido.');
 const logo=typeof input.logo==='string'&&input.logo?input.logo:'';
 if(logo&&(!LOGO.test(logo)||logo.length>LOGO_MAX))throw new Error('El logo tiene que ser una imagen PNG, JPG o WEBP liviana.');
 if(mode==='pay'&&!logo)throw new Error('Subí el logo de tu marca.');
 return {business,contact,message,slot,weeks,mode,link,logo};
}
const paymentCounts=(payment,amount)=>payment?.status==='approved'&&payment.currency_id==='UYU'&&Number(payment.transaction_amount)>=amount;

// The numbers on the page count from the week that began on 16 November 2026 (the game's audience before it was
// much smaller), in whole weeks only: Monday-to-Sunday blocks of 7 days starting that day.
const STATS_FROM='2026-11-16',DAY_MS=86400000,STATS_CACHE_MS=15*60000;
const isoDay=ms=>new Date(ms).toISOString().slice(0,10);
function statWeeks(today){
 const weeks=[];
 for(let start=Date.parse(STATS_FROM+'T12:00:00Z');;start+=7*DAY_MS){const days=[...Array(7)].map((_,i)=>isoDay(start+i*DAY_MS));if(days[6]>=today)break;weeks.push(days);}
 return weeks;
}

function createAdsService({db,mpToken,webhookUrl,fetchImpl=(...args)=>fetch(...args),now=()=>Date.now(),dayOf,countRegistered=async()=>0}){
 const val=async path=>(await db.ref(path).get()).val();
 async function mp(path,{method='GET',body,idempotency}={}){
  const token=mpToken();if(!token)throw new Error('Falta configurar Mercado Pago.');
  const res=await fetchImpl(MP_API+path,{method,headers:{authorization:'Bearer '+token,'content-type':'application/json',...(idempotency?{'x-idempotency-key':idempotency}:{})},body:body?JSON.stringify(body):undefined});
  const data=await res.json().catch(()=>({}));
  if(!res.ok)throw new Error('Mercado Pago respondió '+res.status+(data?.message?': '+data.message:''));
  return data;
 }
 async function audience(){const v=(await val('adsAudience'))||{};return Object.fromEntries(PLACES.map(p=>[p,AUDIENCES.includes(v[p])&&(p==='lobby'||v[p]!=='public')?v[p]:'list']));}
 async function allowed(uid){
  if(!UID.test(String(uid||'')))return false;
  const [access,admin,who]=await Promise.all([val('adsAccess/'+uid),val('administrators/'+uid),audience()]);
  return !!access||admin===true||Object.values(who).some(m=>m==='all'||m==='public');
 }
 // The bar's places as they are in adsLive, for the update that changes them.
 const barCopy=(slot,value)=>slot.startsWith('bar')?{['adsBarLive/'+slot]:value}:{};
 async function mustSee(user){if(!(await allowed(user.uid)))throw new Error('Esta página todavía no está abierta.');}
 // Each place with its price and until when it is taken (shown now, or paid and waiting for approval).
 async function slots(){
  const [stored,live,requests]=await Promise.all([val('adsSlots'),val('adsLive'),val('adRequests')]);
  const t=now();
  return Object.entries(SLOTS).sort((a,b)=>a[1].order-b[1].order).map(([id,s])=>{
   const price=Number(stored?.[id]?.price)>0?Number(stored[id].price):s.price;
   const on=live?.[id]&&Number(live[id].until)>t?live[id]:null;
   const held=Object.values(requests||{}).some(r=>r?.slot===id&&r.status==='paid');
   const d=stored?.[id]?.discount,percent=Math.round(Number(d?.percent)),cut=percent>0&&percent<=90&&!(Number(d?.until)>0&&Number(d.until)<=t);
   const discount=cut?{percent,until:Number(d.until)>0?Number(d.until):null}:null;
   return {id,name:s.name,where:s.where,price,discount,weekPrice:discount?Math.round(price*(100-percent)/100):price,busyUntil:on?Number(on.until):null,held};
  });
 }
 // The page's numbers: registered players (accounts, without the test ones), and per whole week since 16/11 the
 // visitors (devices that opened the game, once a day each, added up over the week) and the different players
 // (accounts that came in at least once that week). A finished week is kept in adsStats/weeks/{first day}.
 let statsCache=null;
 async function weekNumbers(days,test){
  const kept=await val('adsStats/weeks/'+days[0]);if(kept)return kept;
  const rows=await Promise.all(days.map(async day=>{const [visitors,users]=await Promise.all([val('adminMetrics/visits/'+day+'/visitors'),val('adminMetrics/days/'+day+'/users')]);
   return {visitors:Object.values(visitors||{}).reduce((a,b)=>a+(Number(b)||0),0),users:Object.keys(users||{}).filter(uid=>!test.has(uid))};}));
  const out={visitors:rows.reduce((a,r)=>a+r.visitors,0),players:new Set(rows.flatMap(r=>r.users)).size};
  await db.ref('adsStats/weeks/'+days[0]).set(out);
  return out;
 }
 async function stats(){
  if(statsCache&&now()-statsCache.at<STATS_CACHE_MS)return statsCache.value;
  const test=new Set(Object.keys((await val('adminConfig/testUsers'))||{}));
  const weeks=statWeeks(dayOf(now())),numbers=[];
  for(const days of weeks)numbers.push(await weekNumbers(days,test));
  const avg=k=>numbers.length?Math.round(numbers.reduce((a,n)=>a+n[k],0)/numbers.length):0;
  const value={registered:await countRegistered(test).catch(()=>0),visitorsWeek:avg('visitors'),playersWeek:avg('players'),weeks:numbers.length,from:STATS_FROM};
  statsCache={at:now(),value};return value;
 }
 async function info(user){await mustSee(user);const [list,numbers]=await Promise.all([slots(),stats()]);return {slots:list,stats:numbers,now:now()};}
 async function mine(user){
  await mustSee(user);
  const ids=Object.keys((await val('adMine/'+user.uid))||{}).filter(id=>ID.test(id)).slice(-30);
  const list=await Promise.all(ids.map(async id=>{const r=await val('adRequests/'+id);return r?{id,business:r.business,slot:r.slot,weeks:r.weeks,amount:r.amount,status:r.status,mode:r.mode,createdAt:r.createdAt,until:r.until||null}:null;}));
  return {requests:list.filter(Boolean).sort((a,b)=>b.createdAt-a.createdAt)};
 }
 // A business asks for a place: to pay now (Mercado Pago) or to be contacted first.
 async function request(user,input){
  await mustSee(user);
  const r=cleanRequest(input),list=await slots(),slot=list.find(s=>s.id===r.slot);
  if(r.mode==='pay'&&(slot.busyUntil||slot.held))throw new Error('Ese lugar está ocupado. Elegí otro o escribinos.');
  const amount=slot.weekPrice*r.weeks,ref=db.ref('adRequests').push(),id=ref.key;
  const record={...r,uid:user.uid,name:user.name||null,amount,discount:slot.discount?.percent||null,status:r.mode==='pay'?'pending':'contact',createdAt:now()};
  await db.ref().update({['adRequests/'+id]:record,['adMine/'+user.uid+'/'+id]:true});
  if(r.mode==='contact')return {id,contact:true};
  const back=SITE+'publicidad.html?pedido='+encodeURIComponent(id);
  const preference=await mp('/checkout/preferences',{method:'POST',body:{
   items:[{id:'ad-'+r.slot,title:(slot.name+' · '+r.weeks+(r.weeks===1?' semana':' semanas')).slice(0,120),quantity:1,unit_price:amount,currency_id:'UYU'}],
   external_reference:'ad:'+id,notification_url:webhookUrl,
   back_urls:{success:back,pending:back,failure:back},auto_return:'approved',
   payment_methods:{installments:1},statement_descriptor:'TRUCO UY'}});
  await db.ref('adRequests/'+id).update({preferenceId:preference.id||null});
  return {id,url:preference.init_point};
 }
 // Mercado Pago's notice for an ad ("ad:{id}"); anything else is not ours ({ignored:true}).
 async function paymentNotice(paymentId,payment=null){
  if(!/^\d{1,20}$/.test(String(paymentId||'')))return {ignored:true};
  payment=payment||await mp('/v1/payments/'+paymentId);
  const m=/^ad:([A-Za-z0-9_-]{1,40})$/.exec(String(payment.external_reference||''));if(!m)return {ignored:true};
  const id=m[1],r=await val('adRequests/'+id);if(!r)return {ignored:true};
  await db.ref('adPayments/'+paymentId).set({id,status:payment.status||null,amount:Number(payment.transaction_amount)||0,currency:payment.currency_id||null,at:now()});
  if(paymentCounts(payment,r.amount)){
   if(r.paymentId===String(paymentId))return {paid:true};
   if(r.status==='pending')await db.ref('adRequests/'+id).update({status:'paid',paymentId:String(paymentId),paidAt:now()});
   return {paid:true};
  }
  if(['refunded','charged_back','cancelled'].includes(payment.status)&&r.paymentId===String(paymentId)&&r.status!=='refunded')await db.ref('adRequests/'+id).update({status:'refunded',refundedAt:now()});
  return {status:payment.status};
 }

 // ---- Administrator ----
 async function adminList(){
  // Views and taps of each ad over the last 30 days (newest day first), and the visits to publicidad.html.
  const days=Array.from({length:30},(_,i)=>dayOf(now()-i*86400000));
  const [requests,access,live,list,who,seenAt,daily,pages]=await Promise.all([val('adRequests'),val('adsAccess'),val('adsLive'),slots(),audience(),val('adsAdmin/seenAt'),
   val('adsStats/daily'),Promise.all(days.map(d=>val('adminMetrics/visits/'+d+'/pages/publicidad').then(n=>[d,Number(n)||0])))]);
  return {seenAt:Number(seenAt)||0,requests:Object.entries(requests||{}).map(([id,r])=>({id,...r})).sort((a,b)=>b.createdAt-a.createdAt).slice(0,100),
   access:access||{},live:live||{},slots:list,audience:who,now:now(),
   adStats:{days,ads:require('./ad-stats.cjs').adStatsSummary(daily,days),pageVisits:Object.fromEntries(pages)}};
 }
 // Who sees a place; it also copies the bar's places again, so the wall shows what is on now.
 async function setAudience(place,mode){
  if(!PLACES.includes(place))throw new Error('Lugar inválido.');
  if(!AUDIENCES.includes(mode)||(place==='bar'&&mode==='public'))throw new Error('Opción inválida.');
  const live=(await val('adsLive'))||{},patch={['adsAudience/'+place]:mode};
  for(const slot of Object.keys(SLOTS).filter(s=>s.startsWith('bar')))patch['adsBarLive/'+slot]=live[slot]||null;
  await db.ref().update(patch);
 }
 async function setAccess({username,uid:given},add){
  let uid=given;
  if(!uid){const key=String(username||'').trim().toLowerCase().replace(/^@/,'').replaceAll('.','%2E');if(!key)throw new Error('Escribí el nombre de usuario.');uid=await val('usernames/'+key);}
  if(typeof uid!=='string'||!UID.test(uid))throw new Error('No encontré ese usuario.');
  if(!add){await db.ref('adsAccess/'+uid).remove();return;}
  const name=(await val('profiles/'+uid+'/name'))||String(username||'Jugador');
  await db.ref('adsAccess/'+uid).set({name,addedAt:now()});
 }
 // The administrator's own ads of the lobby banner: add or change one, or delete it.
 async function saveLobbyAd(id,input){
  const ad=cleanLobbyAd(input);
  if(id){if(!ID.test(id))throw new Error('Publicidad inválida.');const old=await val('adsLive/lobbyAds/'+id);if(!old)throw new Error('Esa publicidad ya no existe.');
   await db.ref('adsLive/lobbyAds/'+id).set({...ad,createdAt:old.createdAt||now()});return {id};}
  const count=Object.keys((await val('adsLive/lobbyAds'))||{}).length;if(count>=20)throw new Error('Hay 20 publicidades: borrá alguna primero.');
  const ref=db.ref('adsLive/lobbyAds').push();await ref.set({...ad,createdAt:now()});return {id:ref.key};
 }
 async function removeLobbyAd(id){if(!ID.test(String(id||'')))throw new Error('Publicidad inválida.');await db.ref('adsLive/lobbyAds/'+id).remove();}
 async function setPrice(slot,price){
  if(!SLOTS[slot])throw new Error('Lugar inválido.');
  price=Math.round(Number(price));if(!(price>=50&&price<=1000000))throw new Error('Poné un precio entre $ 50 y $ 1.000.000.');
  await db.ref('adsSlots/'+slot+'/price').set(price);
 }
 // A discount for a place, shown on the page: a percent (0 takes it off) and, if given, the day it ends.
 async function setDiscount(slot,percent,until){
  if(!SLOTS[slot])throw new Error('Lugar inválido.');
  percent=Math.round(Number(percent)||0);if(!(percent>=0&&percent<=90))throw new Error('Poné un descuento de 0 a 90 %.');
  until=Number(until)>0?Number(until):null;if(percent&&until&&until<=now())throw new Error('La fecha de fin ya pasó.');
  await db.ref('adsSlots/'+slot+'/discount').set(percent?{percent,until}:null);
 }
 // New requests for the panel: the ones that came in after the administrator last opened the Publicidad tab.
 async function unseen(){
  const [requests,seenAt]=await Promise.all([val('adRequests'),val('adsAdmin/seenAt')]);
  return Object.values(requests||{}).filter(r=>r&&r.status!=='pending'&&Number(r.createdAt)>(Number(seenAt)||0)).length;
 }
 async function markSeen(){await db.ref('adsAdmin/seenAt').set(now());}
 // Approving puts the ad on its place for the weeks asked for, from now (a "contact" one too, once agreed).
 async function approve(id){
  const r=await val('adRequests/'+id);if(!r)throw new Error('Ese pedido no existe.');
  if(!['paid','contact'].includes(r.status))throw new Error(r.status==='pending'?'Todavía no está pago.':'Ese pedido ya se resolvió.');
  const live=await val('adsLive/'+r.slot);
  if(live&&Number(live.until)>now()&&live.requestId!==id)throw new Error('Ese lugar está ocupado hasta el '+new Date(live.until).toLocaleDateString('es-UY',{timeZone:'America/Montevideo'})+'. Sacá el aviso de ahora primero.');
  const from=now(),until=from+r.weeks*WEEK;
  const ad={name:r.business,logo:r.logo||null,link:r.link||null,from,until,requestId:id};
  await db.ref().update({['adsLive/'+r.slot]:ad,...barCopy(r.slot,ad),
   ['adRequests/'+id+'/status']:'approved',['adRequests/'+id+'/from']:from,['adRequests/'+id+'/until']:until});
 }
 // Rejecting a paid request gives the money back.
 async function reject(id){
  const r=await val('adRequests/'+id);if(!r)throw new Error('Ese pedido no existe.');
  if(['rejected','refunded'].includes(r.status))return;
  if(r.status==='approved')throw new Error('Ya está publicado: sacalo de su lugar primero.');
  if(r.status==='paid'&&r.paymentId){await mp('/v1/payments/'+r.paymentId+'/refunds',{method:'POST',body:{},idempotency:'ad-refund-'+r.paymentId});
   await db.ref('adRequests/'+id).update({status:'refunded',refundedAt:now()});return;}
  await db.ref('adRequests/'+id).update({status:'rejected',rejectedAt:now()});
 }
 // Takes the ad off its place now (no refund).
 async function takeDown(slot){
  if(!SLOTS[slot])throw new Error('Lugar inválido.');
  const live=await val('adsLive/'+slot);
  const patch={['adsLive/'+slot]:null,...barCopy(slot,null)};if(live?.requestId)patch['adRequests/'+live.requestId+'/until']=now();
  await db.ref().update(patch);
 }
 // Deletes a request from the list (a test, or one already dealt with). If it is on its place now, it comes off too.
 // A paid one waiting for review is not deleted: rejecting it gives the money back first.
 async function removeRequest(id){
  const r=await val('adRequests/'+id);if(!r)return;
  if(r.status==='paid')throw new Error('Ese pedido está pago: rechazalo primero para devolver el dinero.');
  const live=r.slot?await val('adsLive/'+r.slot):null,patch={['adRequests/'+id]:null};
  if(r.uid&&UID.test(r.uid))patch['adMine/'+r.uid+'/'+id]=null;
  if(live?.requestId===id)Object.assign(patch,{['adsLive/'+r.slot]:null,...barCopy(r.slot,null)});
  await db.ref().update(patch);
 }
 return {allowed,audience,info,mine,request,paymentNotice,adminList,setAccess,setAudience,saveLobbyAd,removeLobbyAd,setPrice,setDiscount,unseen,markSeen,approve,reject,takeDown,removeRequest};
}
module.exports={createAdsService,cleanRequest,cleanLobbyAd,FONTS,paymentCounts,statWeeks,SLOTS,WEEK,AUDIENCES};
