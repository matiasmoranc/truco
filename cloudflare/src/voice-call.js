// Voice calls among the people at a table (WebRTC). The table only keeps who was invited,
// who accepted and whether the call is on; the audio goes straight between the phones.
// A call starts only once every person at the table accepted it; it lasts through the
// rematch window and ends when someone hangs up, turns it down or leaves the table.

export const RING_MS=30000;
// Someone whose connection dropped this long is taken as gone: the call ends.
export const VOICE_OFFLINE_MS=20000;
const PLAYABLE=['reserved','settled'];

const isBot=p=>!p||p.bot||String(p.uid||'').startsWith('bot:')||String(p.uid||'').startsWith('house_');
// The people (not bots) seated at the match, in seat order.
export function voicePeople(match){
 return Object.keys(match?.players||{}).sort().map(seat=>match.players[seat]).filter(p=>!isBot(p)).map(p=>({uid:p.uid,name:String(p.name||'Jugador').slice(0,40)}));
}

// May this person invite the table to a call now? Returns an error message, or null.
export function inviteRefusal({match,finished,uid,call,capable}){
 if(!match||finished||!PLAYABLE.includes(match.status))return 'La llamada se puede hacer durante la partida.';
 const people=voicePeople(match);
 if(!people.some(p=>p.uid===uid))return 'Solo los jugadores de la mesa pueden hacer una llamada.';
 if(people.length<2)return 'No hay otras personas en la mesa para llamar.';
 if(call&&call.status!=='ended')return call.status==='active'?'Ya hay una llamada en curso.':'Ya hay una invitación a una llamada esperando respuesta.';
 const missing=people.find(p=>p.uid!==uid&&!capable(p.uid));
 if(missing)return missing.name+' no puede recibir llamadas ahora (tiene que estar en la mesa desde la web).';
 return null;
}

export function createCall({match,uid,now,id}){
 return {id,by:uid,people:voicePeople(match),accepted:[uid],status:'ringing',at:now,startedAt:null};
}

// An answer to the invitation. Returns the new call (status 'active' once everyone accepted, 'ended' if turned down).
export function answerCall(call,uid,accept,now){
 if(!call||call.status!=='ringing')throw new Error('La invitación a la llamada ya no está vigente.');
 if(!call.people.some(p=>p.uid===uid))throw new Error('Esta llamada no es para vos.');
 if(!accept)return {...call,status:'ended',reason:'declined',endedBy:uid,endedAt:now};
 const accepted=[...new Set([...call.accepted,uid])];
 const everyone=call.people.every(p=>accepted.includes(p.uid));
 return {...call,accepted,status:everyone?'active':'ringing',startedAt:everyone?now:null};
}

// Why the call must end now (or null): someone left, the table closed, nobody answered in time
// or a connection stayed down. presence: the engine's {seat:{uid,online,disconnectedAt}}.
export function endReason(call,{match,finished,presence,now}){
 if(!call||call.status==='ended')return null;
 if(!match||finished||!PLAYABLE.includes(match.status))return 'left';
 const seated=new Set(voicePeople(match).map(p=>p.uid));
 if(call.people.some(p=>!seated.has(p.uid)))return 'left';
 if(call.status==='ringing'&&now-call.at>=RING_MS)return 'timeout';
 for(const p of Object.values(presence||{}))if(p&&p.online===false&&call.people.some(person=>person.uid===p.uid)&&Number.isFinite(p.disconnectedAt)&&now-p.disconnectedAt>=VOICE_OFFLINE_MS)return 'left';
 return null;
}

// When endReason may change without anyone acting (for the table's alarm).
export function voiceDeadline(call,presence){
 if(!call||call.status==='ended')return null;
 const times=[];
 if(call.status==='ringing')times.push(call.at+RING_MS);
 for(const p of Object.values(presence||{}))if(p&&p.online===false&&call.people.some(person=>person.uid===p.uid)&&Number.isFinite(p.disconnectedAt))times.push(p.disconnectedAt+VOICE_OFFLINE_MS);
 return times.length?Math.min(...times):null;
}

// What the players see.
export function callView(call){
 if(!call)return null;
 const {id,by,people,accepted,status,reason=null,endedBy=null}=call;
 return {id,by,people,accepted,status,reason,endedBy};
}

// STUN always; Cloudflare TURN too when its key is set (secrets TURN_KEY_ID and TURN_KEY_API_TOKEN),
// for networks where the phones cannot reach each other directly.
const STUN=[{urls:['stun:stun.cloudflare.com:3478','stun:stun.l.google.com:19302']}];
let turnCache=null;
export async function iceServers(env,fetcher=fetch){
 if(!env?.TURN_KEY_ID||!env?.TURN_KEY_API_TOKEN)return STUN;
 if(turnCache&&Date.now()<turnCache.until)return turnCache.servers;
 try{
  const response=await fetcher('https://rtc.live.cloudflare.com/v1/turn/keys/'+env.TURN_KEY_ID+'/credentials/generate-ice-servers',{method:'POST',headers:{authorization:'Bearer '+env.TURN_KEY_API_TOKEN,'content-type':'application/json'},body:JSON.stringify({ttl:86400})});
  if(!response.ok)throw new Error('status '+response.status);
  const body=await response.json(),list=Array.isArray(body.iceServers)?body.iceServers:body.iceServers?[body.iceServers]:[];
  const servers=[...STUN,...list];
  turnCache={servers,until:Date.now()+6*3600000};return servers;
 }catch(error){console.error('turn credentials',error?.message);return STUN;}
}
