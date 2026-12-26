'use strict';
// Notificaciones tab of the administrator panel: choose who gets a phone notification with filters,
// see how many it reaches, try it on your own phone, send it and look at what was sent.
// Only people with the app and notifications allowed can get one (pushTokens). Nobody who turned the
// reminders off in Mi cuenta (notifyPrefs/{uid}/promo === false) gets one, whatever the filters say.
const LIMITS={title:65,body:240};
const OPEN=['lobby','bar','friends'];
const DAY=86400000;
const pointsForLevel=level=>level<=5?30:level<=10?50:level<=20?80:level<=37?120:level<=39?200:level<=49?300:level<=74?500:950;
function levelOf(tenths){let level=1,left=Math.max(0,Math.floor(Number(tenths)||0));while(left>=pointsForLevel(level)){left-=pointsForLevel(level);level++;}return level;}
const chars=text=>[...String(text||'')].length;
const validKey=key=>typeof key==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(key);
// "1.0.9" < "1.0.21".
function versionBelow(version,limit){
 if(!/^\d+(\.\d+)*$/.test(String(version||'')))return false;
 const a=String(version).split('.').map(Number),b=String(limit||'').split('.').map(Number);
 if(!a.length||a.some(n=>!Number.isFinite(n)))return false;
 for(let i=0;i<Math.max(a.length,b.length);i++){const x=a[i]||0,y=b[i]||0;if(x!==y)return x<y;}
 return false;
}
const num=(value,min,max)=>{if(value===''||value==null)return null;const n=Number(value);return Number.isFinite(n)?Math.min(max,Math.max(min,Math.round(n))):null;};
// The filters as the panel sends them, checked and bounded. Anything unknown means "any".
function cleanFilters(f={}){
 const pick=(value,list,fallback)=>list.includes(value)?value:fallback;
 const divs=Array.isArray(f.divs)?[...new Set(f.divs.map(String).filter(d=>['none','1','2','3'].includes(d)))]:[];
 return {
  platform:pick(f.platform,['all','android','ios'],'all'),
  played:pick(f.played,['any','over','within','never'],'any'),playedDays:num(f.playedDays,1,3650)??14,includeNever:f.includeNever!==false,
  seen:pick(f.seen,['any','over','within'],'any'),seenDays:num(f.seenDays,1,3650)??14,
  joined:pick(f.joined,['any','over','within'],'any'),joinedDays:num(f.joinedDays,1,3650)??7,
  levelMin:num(f.levelMin,1,500),levelMax:num(f.levelMax,1,500),
  gamesMin:num(f.gamesMin,0,1000000),gamesMax:num(f.gamesMax,0,1000000),
  divs,
  versionBelow:/^\d+(\.\d+){0,3}$/.test(String(f.versionBelow||''))?String(f.versionBelow):'',
  test:pick(f.test,['exclude','include','only'],'exclude'),
  cooldownHours:num(f.cooldownHours,0,24*60)??24
 };
}
// Whether a person passes the filters (without the "already got one lately" rule, counted apart).
function matches(p,f,now){
 if(f.platform!=='all'&&!p.platforms.includes(f.platform))return false;
 if(f.test==='exclude'&&p.test)return false;
 if(f.test==='only'&&!p.test)return false;
 // Including test accounts: they always get it, whatever the other filters say.
 if(f.test==='include'&&p.test)return true;
 const ago=at=>at?now-at:Infinity;
 if(f.played==='never'&&p.lastPlayedAt)return false;
 if(f.played==='over'&&(p.lastPlayedAt?ago(p.lastPlayedAt)<f.playedDays*DAY:!f.includeNever))return false;
 if(f.played==='within'&&!(p.lastPlayedAt&&ago(p.lastPlayedAt)<=f.playedDays*DAY))return false;
 if(f.seen==='over'&&ago(p.lastSeenAt)<f.seenDays*DAY)return false;
 if(f.seen==='within'&&!(p.lastSeenAt&&ago(p.lastSeenAt)<=f.seenDays*DAY))return false;
 if(f.joined==='over'&&ago(p.createdAt)<f.joinedDays*DAY)return false;
 if(f.joined==='within'&&!(p.createdAt&&ago(p.createdAt)<=f.joinedDays*DAY))return false;
 if(f.levelMin!=null&&p.level<f.levelMin)return false;
 if(f.levelMax!=null&&p.level>f.levelMax)return false;
 if(f.gamesMin!=null&&p.games<f.gamesMin)return false;
 if(f.gamesMax!=null&&p.games>f.gamesMax)return false;
 if(f.divs.length&&!f.divs.includes(p.div?String(p.div):'none'))return false;
 if(f.versionBelow&&!(p.appVersion&&versionBelow(p.appVersion,f.versionBelow)))return false;
 return true;
}
// Who of the people gets it: the ones matching, minus who turned reminders off and who got one lately.
function selectAudience(people,filters,now){
 const f=cleanFilters(filters),chosen=[];let optedOut=0,recent=0;
 for(const p of people){
  if(!matches(p,f,now))continue;
  if(p.optedOut){optedOut++;continue;}
  if(f.cooldownHours&&!(f.test==='include'&&p.test)&&p.lastCampaignAt&&now-p.lastCampaignAt<f.cooldownHours*3600000){recent++;continue;}
  chosen.push(p);
 }
 return {filters:f,chosen,optedOut,recent};
}
function cleanMessage(m={}){
 const title=String(m.title||'').replace(/[\u0000-\u001f\u007f]/g,' ').trim(),body=String(m.body||'').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g,' ').trim();
 if(!title||!body)throw new Error('Escribí el título y el texto.');
 if(chars(title)>LIMITS.title)throw new Error('El título tiene más de '+LIMITS.title+' caracteres.');
 if(chars(body)>LIMITS.body)throw new Error('El texto tiene más de '+LIMITS.body+' caracteres.');
 return {title,body,open:OPEN.includes(m.open)?m.open:'lobby'};
}
// A short Spanish description of the filters, for the history.
function describe(f){
 const parts=[];
 if(f.platform!=='all')parts.push(f.platform==='ios'?'iPhone':'Android');
 if(f.played==='over')parts.push('sin jugar hace '+f.playedDays+'+ días'+(f.includeNever?' (o nunca)':''));
 if(f.played==='within')parts.push('jugaron en los últimos '+f.playedDays+' días');
 if(f.played==='never')parts.push('nunca jugaron');
 if(f.seen==='over')parts.push('sin entrar hace '+f.seenDays+'+ días');
 if(f.seen==='within')parts.push('entraron en los últimos '+f.seenDays+' días');
 if(f.joined==='over')parts.push('registrados hace '+f.joinedDays+'+ días');
 if(f.joined==='within')parts.push('registrados en los últimos '+f.joinedDays+' días');
 if(f.levelMin!=null||f.levelMax!=null)parts.push('nivel '+(f.levelMin??1)+'–'+(f.levelMax??'∞'));
 if(f.gamesMin!=null||f.gamesMax!=null)parts.push((f.gamesMin??0)+'–'+(f.gamesMax??'∞')+' partidas');
 if(f.divs.length)parts.push('divisional '+f.divs.map(d=>d==='none'?'ninguna':d).join(', '));
 if(f.versionBelow)parts.push('app anterior a '+f.versionBelow);
 if(f.test==='only')parts.push('solo cuentas de prueba');
 return parts.join(' · ')||'Todos con la app';
}

function createPushCampaigns({db,getAuth,getMessaging,readLedger,lastPlayed,finishedTables,clock=()=>Date.now()}){
 const val=async path=>(await db.ref(path).get()).val();
 // Everyone who can get a notification, with what the filters look at. Loading it reads the whole game
 // history, so one load is shared by the requests that arrive together and reused for a minute while the
 // administrator moves the filters (sending always loads it fresh).
 let cached=null;
 function people({fresh=false}={}){
  const now=clock();
  if(!fresh&&cached&&(cached.pending||now-cached.at<60000))return cached.promise;
  const entry={at:now,pending:true};
  entry.promise=loadPeople().then(list=>{entry.pending=false;entry.at=clock();return list;},error=>{if(cached===entry)cached=null;throw error;});
  cached=entry;return entry.promise;
 }
 async function loadPeople(){
  const [tokens,tests,ledger,divisions,lastPlatform,prefs,log]=await Promise.all([val('pushTokens'),val('adminConfig/testUsers'),readLedger(),val('divisions'),val('adminMetrics/lastPlatform'),val('notifyPrefs'),val('pushCampaignLog')]);
  const played=lastPlayed(ledger||{}),games=finishedTables(ledger||{});
  const uids=Object.keys(tokens||{}).filter(uid=>validKey(uid)&&Object.values(tokens[uid]||{}).some(t=>typeof t?.token==='string'));
  const users=new Map();
  for(let i=0;i<uids.length;i+=100){
   const result=await getAuth().getUsers(uids.slice(i,i+100).map(uid=>({uid})));
   for(const u of result.users)users.set(u.uid,u);
  }
  const levels=await Promise.all(uids.map(uid=>val('levels/'+uid+'/points'))),names=await Promise.all(uids.map(uid=>val('profiles/'+uid+'/name')));
  const out=[];
  uids.forEach((uid,i)=>{
   const u=users.get(uid);if(!u||u.disabled)return;
   const devices=Object.entries(tokens[uid]).filter(([,t])=>typeof t?.token==='string').map(([id,t])=>({id,token:t.token,platform:t.platform==='ios'?'ios':'android'}));
   const seen=[Date.parse(u.metadata?.lastRefreshTime||'')||0,Date.parse(u.metadata?.lastSignInTime||'')||0,Number(lastPlatform?.[uid]?.at)||0];
   const version=lastPlatform?.[uid]?.platform?.startsWith('app-')?lastPlatform[uid].version||'':'';
   out.push({uid,name:names[i]||'',devices,platforms:[...new Set(devices.map(d=>d.platform))],level:levelOf(levels[i]),games:games[uid]||0,
    div:Number(divisions?.[uid]?.div)||0,lastPlayedAt:played[uid]||null,lastSeenAt:Math.max(...seen)||null,createdAt:Date.parse(u.metadata?.creationTime||'')||null,
    appVersion:version,test:!!tests?.[uid],optedOut:prefs?.[uid]?.promo===false,lastCampaignAt:Number(log?.[uid])||null});
  });
  return out;
 }
 function summary(all,picked){
  const devices=picked.chosen.reduce((n,p)=>n+p.devices.length,0),android=picked.chosen.filter(p=>p.platforms.includes('android')).length,ios=picked.chosen.filter(p=>p.platforms.includes('ios')).length;
  return {count:picked.chosen.length,devices,android,ios,optedOut:picked.optedOut,recent:picked.recent,reachable:all.length,
   sample:picked.chosen.slice().sort((a,b)=>(b.lastPlayedAt||0)-(a.lastPlayedAt||0)).slice(0,30).map(p=>({name:p.name||'(sin nombre)',level:p.level,lastPlayedAt:p.lastPlayedAt,platforms:p.platforms,test:p.test})),
   description:describe(picked.filters)};
 }
 // Sends to the given people, 500 phones per request; phones Google says are gone are removed.
 async function deliver(list,message,campaign){
  const targets=list.flatMap(p=>p.devices.map(d=>({uid:p.uid,...d})));
  let delivered=0,failed=0;const dead={};
  for(let i=0;i<targets.length;i+=500){
   const batch=targets.slice(i,i+500);
   const result=await getMessaging().sendEachForMulticast({tokens:batch.map(t=>t.token),notification:{title:message.title,body:message.body},
    data:{type:'campaign',campaign,open:message.open},android:{priority:'high',notification:{channelId:'invitaciones',sound:'default'}},apns:{payload:{aps:{sound:'default'}}}});
   result.responses.forEach((r,k)=>{if(r.success)delivered++;else{failed++;if(/registration-token-not-registered|invalid-registration-token|invalid-argument/.test(r.error?.code||''))dead['pushTokens/'+batch[k].uid+'/'+batch[k].id]=null;}});
  }
  if(Object.keys(dead).length)await db.ref().update(dead);
  return {delivered,failed,removed:Object.keys(dead).length};
 }
 async function handle(adminUid,data={}){
  const now=clock(),action=data.action;
  if(action==='options'){
   const all=await people(),versions=[...new Set(all.map(p=>p.appVersion).filter(Boolean))].sort((a,b)=>versionBelow(a,b)?1:versionBelow(b,a)?-1:0);
   return {limits:LIMITS,reachable:all.length,android:all.filter(p=>p.platforms.includes('android')).length,ios:all.filter(p=>p.platforms.includes('ios')).length,optedOut:all.filter(p=>p.optedOut).length,versions};
  }
  if(action==='preview'){const all=await people();return summary(all,selectAudience(all,data.filters,now));}
  if(action==='test'){
   const message=cleanMessage(data.message);
   const me=(await people()).filter(p=>p.uid===adminUid);
   if(!me.length)throw new Error('Tu cuenta no tiene la app con notificaciones activas. Abrí la app en tu teléfono con esta cuenta y permití las notificaciones.');
   const result=await deliver(me,message,'test');
   return {...result,devices:me[0].devices.length};
  }
  if(action==='send'){
   const message=cleanMessage(data.message);
   if(!validKey(data.requestId))throw new Error('Pedido inválido.');
   const id=data.requestId,ref=db.ref('pushCampaigns/'+id);
   const lock=await ref.transaction(current=>current?undefined:{status:'sending',at:now,by:adminUid});
   if(!lock.committed){const old=lock.snapshot.val()||{};return {id,already:true,recipients:old.recipients||0,delivered:old.delivered||0};}
   try{
    const all=await people({fresh:true}),picked=selectAudience(all,data.filters,now);
    if(!picked.chosen.length)throw new Error('Ningún jugador cumple esos filtros.');
    if(Number.isFinite(data.expected)&&Math.abs(picked.chosen.length-data.expected)>Math.max(5,data.expected*0.2))throw new Error('El público cambió mientras tanto ('+picked.chosen.length+' personas). Revisalo y volvé a enviar.');
    const result=await deliver(picked.chosen,message,id);cached=null;
    const log={};for(const p of picked.chosen)log['pushCampaignLog/'+p.uid]=now;
    await db.ref().update({...log,['pushCampaigns/'+id]:{status:'sent',at:now,by:adminUid,title:message.title,body:message.body,open:message.open,
     filters:picked.filters,description:describe(picked.filters),recipients:picked.chosen.length,devices:picked.chosen.reduce((n,p)=>n+p.devices.length,0),...result,opens:0}});
    return {id,recipients:picked.chosen.length,...result};
   }catch(error){await ref.remove().catch(()=>{});throw error;}
  }
  if(action==='history'){
   const list=Object.entries(await val('pushCampaigns')||{}).map(([id,v])=>({id,...(v||{})})).filter(v=>v.status==='sent').sort((a,b)=>(b.at||0)-(a.at||0)).slice(0,40);
   return {campaigns:list.map(v=>({id:v.id,at:v.at,title:v.title,body:v.body,open:v.open,description:v.description,recipients:v.recipients||0,devices:v.devices||0,delivered:v.delivered||0,failed:v.failed||0,opens:v.opens||0}))};
  }
  throw new Error('Acción inválida.');
 }
 return {handle,people};
}
module.exports={createPushCampaigns,cleanFilters,selectAudience,matches,cleanMessage,describe,versionBelow,levelOf,LIMITS};
