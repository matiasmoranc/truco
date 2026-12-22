'use strict';
// Publishes a daily image as an Instagram story: the one of the divisionales or any other (`kind`, see division-post.cjs).
// The drawing (division-post.cjs) becomes a JPG here; Instagram downloads it from a public address with a random
// key (divisionImages/{key}, served by divisionPostImage) that is deleted when done.
// On only with publish === true in its configuration (adminConfig/divisionPost/publish). A story is never sent twice for the same day: when it is not
// known whether Instagram took it (the last call failed without an answer), it is not tried again.
const path=require('path');
const {DIVISION,localDay,localHour,readConfig}=require('./division-post.cjs');
const {loadedTransaction}=require('./loaded-transaction.cjs');
const IG_ID='17841443264677648';
const TRIES=3,LOCK_MS=3*60000,CALL_MS=15000,WAIT_MS=2000,WAITS=12;

// The server only has DM Sans: decorated letters become plain ones, and what the font does not have (emoji, other alphabets) is left out.
function plainName(name){
 const s=String(name||'').normalize('NFKC').normalize('NFC').replace(/[^\p{Script=Latin}\u0020-\u007e\u00a1-\u00ff]/gu,'').replace(/\s+/g,' ').trim();
 return s||'Jugador';
}
function postJpg(post,kind=DIVISION){
 const {Resvg}=require('@resvg/resvg-js'),jpeg=require('jpeg-js'),fonts=['400','700'].map(w=>path.join(__dirname,'fonts','DMSans-'+w+'.ttf'));
 const svg=kind.svg({...post,rows:(post.rows||[]).map(r=>({...r,name:plainName(r.name)}))});
 const image=new Resvg(svg,{font:{loadSystemFonts:false,fontFiles:fonts,defaultFontFamily:'DM Sans'},background:'#0a2419'}).render();
 return jpeg.encode({data:Buffer.from(image.pixels),width:image.width,height:image.height},93).data;
}

// `unsure`: the story may be published even though there was no good answer.
// The key as saved, without what a paste may add (spaces, quotes, control characters). Keys made with the Facebook login
// start with EA and the ones of the Instagram login with IG: each has its own address. The error never shows the key.
function readToken(raw){
 const token=String(raw||'').replace(/[^\x21-\x7e]|["'`]/g,'');
 if(!token)throw new StoryError('Falta la clave de Instagram.');
 if(!/^(EA|IG)[A-Za-z0-9_-]{50,}$/.test(token))throw new StoryError(`Lo que está guardado no es una clave de Instagram completa (tiene ${token.length} caracteres). Hay que volver a guardarla.`);
 return token;
}
const graphOf=token=>'https://graph.'+(token.startsWith('IG')?'instagram':'facebook')+'.com/v27.0';
class StoryError extends Error{constructor(message,unsure=false){super(message);this.unsure=unsure;}}
async function graph(fetcher,token,route,body,sending=false){
 let res,data;
 try{
  res=await fetcher(graphOf(token)+'/'+route,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+token,...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(CALL_MS)});
  data=await res.json();
 }catch{throw new StoryError('Instagram no respondió.',sending);}
 if(!res.ok||data?.error)throw new StoryError('Instagram respondió: '+String(data?.error?.error_user_msg||data?.error?.message||'error '+res.status).slice(0,240)+(data?.error?.code?' ('+data.error.code+')':''),sending&&res.status>=500);
 return data;
}
async function sendStory({token,url,fetcher=fetch,wait=ms=>new Promise(ok=>setTimeout(ok,ms))}){
 token=readToken(token);
 const box=await graph(fetcher,token,IG_ID+'/media',{image_url:url,media_type:'STORIES'});
 if(!box.id)throw new StoryError('Instagram no aceptó la imagen.');
 for(let i=0;;i++){
  const {status_code:status}=await graph(fetcher,token,box.id+'?fields=status_code');
  if(status==='FINISHED')break;
  if(status==='ERROR'||status==='EXPIRED')throw new StoryError('Instagram no pudo procesar la imagen.');
  if(i>=WAITS)throw new StoryError('Instagram tardó demasiado en procesar la imagen.');
  await wait(WAIT_MS);
 }
 const done=await graph(fetcher,token,IG_ID+'/media_publish',{creation_id:box.id},true);
 if(!done.id)throw new StoryError('Instagram no confirmó la historia.',true);
 return String(done.id);
}

// Keeps the picture, sends it, and always removes it. env: {token, imageUrl(key), fetcher, wait, jpg}
async function publishPost(db,post,env,kind){
 const key=require('crypto').randomBytes(18).toString('hex'),ref=db.ref('divisionImages/'+key);
 try{
  await ref.set({at:Date.now(),jpg:(env.jpg||postJpg)(post,kind).toString('base64')});
  return await sendStory({token:env.token,url:env.imageUrl(key),fetcher:env.fetcher,wait:env.wait});
 }finally{await ref.set(null).catch(()=>{});}
}
const saveLast=(db,kind,last)=>db.ref(kind.config+'/last').set(last);
// A day that could not be published also becomes a task of the admin, so it is seen without opening this panel.
async function tellAdmin(db,kind,{day,error},now){
 const {applyTask}=require('./admin-tasks.cjs'),fields={title:'No salió '+kind.story+' del '+day.split('-').reverse().slice(0,2).join('/'),notes:error+' Mirá la historia de Instagram y, si no está, publicala desde Redes → '+kind.panel+'.',priority:'alta',area:'marketing'};
 await db.ref('adminTasks/'+kind.task+'-'+day).set(applyTask(null,{kind:'create',fields},{now,who:{uid:'system',name:'Sistema'}})).catch(()=>{});
}
const messageOf=e=>e instanceof StoryError?e.message:'No se pudo armar la imagen.';
async function locked(db,kind,now,run){
 const ref=db.ref(kind.config+'/lock'),got=await loadedTransaction(ref,at=>at&&now-at<LOCK_MS&&now>=at?undefined:now);
 if(!got.committed)return null;
 try{return await run();}finally{await ref.set(null).catch(()=>{});}
}

// Every half hour, after dailyTick: at the chosen hour sends the image of the day. If it failed, tries again in the next
// half hours (3 times in all).
async function storyTick(db,env,now=Date.now(),kind=DIVISION){
 const config=await readConfig(db,kind);if(config.publish!==true)return null;
 const hour=localHour(now),day=localDay(now),ref=db.ref(kind.store+'/'+day),post=(await ref.get()).val(),story=post?.story;
 if(!(hour===config.hour&&!story)&&!(hour>=config.hour&&story?.state==='error'&&story.tries<TRIES))return null;
 if(!post?.rows?.length){const error='No se guardó la imagen del día.';await saveLast(db,kind,{at:now,day,kind:'daily',state:'error',error});await tellAdmin(db,kind,{day,error},now);return 'error';}
 return locked(db,kind,now,async()=>{
  const tries=(story?.tries||0)+1;
  // Marked before sending: if the server stops half way, it does not go out twice.
  await ref.child('story').set({state:'sending',at:now,tries});
  try{
   const id=await publishPost(db,post,env,kind);
   await ref.child('story').set({state:'ok',at:now,tries,id});await saveLast(db,kind,{at:now,day,kind:'daily',state:'ok'});return 'ok';
  }catch(e){
   console.error('Division story failed',{day,tries,error:e.message});
   const state=e.unsure?'unsure':'error',error=messageOf(e);
   await ref.child('story').set({state,at:now,tries,error});await saveLast(db,kind,{at:now,day,kind:'daily',state,error});
   if(e.unsure||tries>=TRIES||hour===23.5)await tellAdmin(db,kind,{day,error},now);
   return state;
  }
 });
}
// "Publicar ahora": the image as it is at this moment. It does not count as the one of the day.
async function publishNow(db,env,now=Date.now(),kind=DIVISION){
 const config=await readConfig(db,kind),post=await kind.current(db,config,now);if(!post.rows.length)throw new StoryError(kind.empty);
 const day=localDay(now),out=await locked(db,kind,now,async()=>{
  try{await publishPost(db,post,env,kind);await saveLast(db,kind,{at:now,day,kind:'manual',state:'ok'});return 'ok';}
  catch(e){console.error('Division story failed',{day,error:e.message});const state=e.unsure?'unsure':'error';await saveLast(db,kind,{at:now,day,kind:'manual',state,error:messageOf(e)});return state;}
 });
 if(!out)throw new StoryError('Ya hay una publicación en curso. Esperá unos minutos.');
 return out;
}
// The public address Instagram reads: only pictures being sent right now exist.
async function serveImage(db,req,res){
 const key=String(req.path||'').match(/^\/([a-f0-9]{36})\.jpg$/)?.[1],jpg=key&&(await db.ref('divisionImages/'+key+'/jpg').get()).val();
 res.set('Cache-Control','no-store');
 if(!jpg)return res.status(404).send('');
 return res.status(200).set('Content-Type','image/jpeg').send(Buffer.from(jpg,'base64'));
}
module.exports={readToken,plainName,postJpg,sendStory,storyTick,publishNow,serveImage,StoryError,IG_ID};
