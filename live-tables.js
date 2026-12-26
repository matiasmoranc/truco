// WebSocket client for the live table server (Cloudflare Durable Objects).
// Each table and the lobby keep one socket open; it reconnects on its own and
// the server pushes every change, so nothing waits on polling.
// Locally, scripts/serve-local.cjs forwards /live to `wrangler dev`.
export const LIVE_SERVER_URL=['localhost','127.0.0.1'].includes(globalThis.location?.hostname)&&!globalThis.trucoNative?.isNative
  ?globalThis.location.origin+'/live'
  :'https://truco-live.mati-moran-castro.workers.dev';

const CALL_TIMEOUT_MS=15000,MAX_BACKOFF_MS=5000,AUTH_TIMEOUT_MS=12000,CONNECT_TIMEOUT_MS=10000;
// After this long without news the socket is asked for a sign of life, and replaced if none comes in time.
// With a game in play it is much quicker: a turn lasts 40 s and nobody should lose it to a connection that
// died without the phone noticing.
const CHECK_MS=1000,CALM={quiet:25000,answer:30000},PLAYING={quiet:3000,answer:6000};

export class LiveError extends Error{constructor(message,code){super(message);this.code=code||null;}}

class Channel{
  constructor(url,token,onEvent){
    this.url=url;this.token=token;this.onEvent=onEvent;
    this.seq=0;this.pending=new Map();this.outbox=[];this.statusListeners=new Set();
    this.connected=false;this.authed=false;this.closed=false;this.backoff=250;this.playing=false;
    this.connect();
  }
  connect(){
    if(this.closed)return;
    const ws=new WebSocket(this.url);this.ws=ws;
    // With no network an attempt can hang for minutes: give up and try again.
    clearTimeout(this.connecting);this.connecting=setTimeout(()=>{if(this.ws===ws&&ws.readyState===0)this.drop(ws);},CONNECT_TIMEOUT_MS);
    ws.onopen=async()=>{
      let token;
      try{token=await this.token();}catch(error){console.error('[truco:live] token',error);ws.close();return;}
      if(this.ws!==ws)return;
      const id=String(++this.seq);
      // If the server rejects the session or never answers, close: onclose reconnects with a fresh token.
      const authTimer=setTimeout(()=>{if(this.ws===ws&&!this.authed){console.error('[truco:live] auth timeout');this.drop(ws);}},AUTH_TIMEOUT_MS);
      this.pending.set(id,{timer:authTimer,resolve:()=>{this.authed=true;this.backoff=250;this.setConnected(true);},reject:error=>{console.error('[truco:live] auth',error);if(this.ws===ws)ws.close();}});
      ws.send(JSON.stringify({t:'auth',id,token}));this.authSent=true;
      for(const message of this.outbox.splice(0))ws.send(message);
      // Pings expect an answer; a socket that stopped answering (half dead) is replaced.
      this.lastPong=Date.now();clearInterval(this.pinger);
      let asked=0,checked=Date.now();
      this.pinger=setInterval(()=>{
        if(this.ws!==ws||ws.readyState!==1)return;
        const now=Date.now(),{quiet,answer}=this.playing?PLAYING:CALM,slept=now-checked>CHECK_MS*3;checked=now;
        // The device was asleep: an answer may be waiting to be read, so ask again before judging.
        if(slept)asked=0;
        if(asked&&this.lastPong>=asked)asked=0;
        if(asked){if(now-asked>=answer){console.error('[truco:live] no pong');this.drop(ws);}return;}
        if(slept||now-this.lastPong>=quiet){asked=now;ws.send('ping');}
      },CHECK_MS);
    };
    ws.onmessage=event=>{
      // A replaced socket has nothing more to say.
      if(this.ws!==ws)return;
      this.lastPong=Date.now();
      if(event.data==='pong')return;
      let message;try{message=JSON.parse(event.data);}catch{return;}
      if(message.t==='res'){
        const call=this.pending.get(message.id);if(!call)return;
        this.pending.delete(message.id);clearTimeout(call.timer);
        if(message.ok)call.resolve(message.data);else call.reject(new LiveError(message.error,message.code));
        return;
      }
      this.onEvent(message);
    };
    ws.onclose=()=>{
      if(this.ws!==ws)return;
      this.ws=null;clearTimeout(this.connecting);clearInterval(this.pinger);this.authed=false;this.authSent=false;this.setConnected(false);
      for(const [id,call] of this.pending){clearTimeout(call.timer);call.reject(new LiveError('Se perdió la conexión con la mesa.','disconnected'));this.pending.delete(id);}
      if(this.closed)return;
      const wait=this.backoff;this.backoff=Math.min(this.backoff*2,MAX_BACKOFF_MS);
      clearTimeout(this.retry);this.retry=setTimeout(()=>this.connect(),wait);
    };
  }
  // Closing a dead socket can take long to be confirmed: it counts as closed right away.
  drop(ws){const closed=ws.onclose;try{ws.close();}catch{}closed?.();}
  // Called when the device comes back online or the app returns to the foreground.
  wake(){
    if(this.closed)return;
    // Back from the background: an open socket gets a ping; if no answer comes soon, it is replaced.
    if(this.ws?.readyState===1){const ws=this.ws,since=Date.now();try{ws.send('ping');}catch{}setTimeout(()=>{if(this.ws===ws&&ws.readyState===1&&this.lastPong<since)this.drop(ws);},5000);return;}
    if(this.ws&&this.ws.readyState===0)return;
    clearTimeout(this.retry);this.backoff=250;this.connect();
  }
  setConnected(value){if(this.connected===value)return;this.connected=value;for(const listener of this.statusListeners)listener(value);}
  call(t,data={}){
    const id=String(++this.seq),message=JSON.stringify({...data,t,id});
    return new Promise((resolve,reject)=>{
      // A call that timed out leaves the queue too, so it can't reach the server after the player saw the error.
      const timer=setTimeout(()=>{this.pending.delete(id);const queued=this.outbox.indexOf(message);if(queued>=0)this.outbox.splice(queued,1);reject(new LiveError('El servidor no respondió. Volvé a intentar.','timeout'));},CALL_TIMEOUT_MS);
      this.pending.set(id,{resolve,reject,timer});
      // Sent right behind auth on the same socket: the server handles messages in order.
      if(this.ws?.readyState===1&&this.authSent)this.ws.send(message);else this.outbox.push(message);
    });
  }
  // Closed on purpose (the player left the table): calls still waiting end quietly with
  // code 'closed' instead of looking like a lost connection when the socket finishes closing.
  close(){
    this.closed=true;clearTimeout(this.retry);clearTimeout(this.connecting);clearInterval(this.pinger);this.outbox.length=0;
    const ws=this.ws;this.ws=null;this.authed=false;this.authSent=false;this.setConnected(false);
    for(const [id,call] of this.pending){clearTimeout(call.timer);call.reject(new LiveError('La mesa se cerró.','closed'));this.pending.delete(id);}
    try{ws?.close();}catch{}
  }
}

export function createLiveTables({url=LIVE_SERVER_URL,token}){
  const base=url.replace(/^http/,'ws');
  const tables=new Map();
  let lobby=null;

  function table(code){
    let entry=tables.get(code);
    if(entry)return entry;
    entry={latest:null,listeners:new Set(),voiceListeners:new Set()};
    entry.channel=new Channel(base+'/tables/'+code,token,message=>{
      // Voice calls among the players (voice-call.js): the call itself and the WebRTC messages.
      if(message.t==='voice'||message.t==='voice-signal'){for(const listener of entry.voiceListeners)listener(message);return;}
      if(message.t!=='state')return;
      entry.latest={room:message.room,hand:message.hand};
      entry.channel.playing=['drawing','started','revealing'].includes(message.room?.status);
      // Server time minus local time. Network delay only lowers a sample, so keep the highest recent one.
      if(Number.isFinite(message.now)){entry.clockSamples=[...(entry.clockSamples||[]).slice(-9),message.now-Date.now()];entry.clockOffset=Math.max(...entry.clockSamples);}
      for(const listener of entry.listeners)listener(entry.latest);
    });
    tables.set(code,entry);return entry;
  }
  function firstState(entry){
    if(entry.latest)return Promise.resolve(entry.latest);
    return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>{entry.listeners.delete(listener);reject(new LiveError('No pudimos conectar la mesa.','timeout'));},CALL_TIMEOUT_MS);
      const listener=latest=>{clearTimeout(timer);entry.listeners.delete(listener);resolve(latest);};
      entry.listeners.add(listener);
    });
  }
  function ensureLobby(){
    if(lobby)return lobby;
    lobby={rooms:null,playing:{},listeners:new Set(),config:null,configWaiters:[]};
    lobby.channel=new Channel(base+'/lobby',token,message=>{
      if(message.t==='config'){lobby.config=message;for(const resolve of lobby.configWaiters.splice(0))resolve(message);return;}
      if(message.t==='lobby')lobby.rooms=Object.fromEntries(Object.entries(message.rooms||{}).map(([code,room])=>[code,{public:room}]));
      else if(message.t==='lobby-playing-all'){lobby.playing=message.tables||{};if(!lobby.rooms)return;}
      else if(message.t==='lobby-playing'){lobby.playing={...lobby.playing};if(message.table)lobby.playing[message.code]=message.table;else delete lobby.playing[message.code];if(!lobby.rooms)return;}
      else if(message.t==='lobby-update'){lobby.rooms={...(lobby.rooms||{})};if(message.room)lobby.rooms[message.code]={public:message.room};else delete lobby.rooms[message.code];}
      else return;
      for(const fn of lobby.listeners)fn(lobby.rooms);
    });
    return lobby;
  }
  // Live balance from the credit bank: {watch, get, claim}.
  let bank=null;
  function ensureBank(){
    if(bank)return bank;
    bank={wallet:undefined,listeners:new Set()};
    bank.channel=new Channel(base+'/bank',token,message=>{
      if(message.t!=='wallet')return;
      bank.wallet=message.wallet??null;for(const fn of bank.listeners)fn(bank.wallet);
    });
    return bank;
  }
  function onWake(){for(const entry of tables.values())entry.channel.wake();lobby?.channel.wake();bank?.channel.wake();}
  globalThis.addEventListener?.('online',onWake);
  globalThis.document?.addEventListener?.('visibilitychange',()=>{if(document.visibilityState==='visible')onWake();});

  return {
    // Room and private hand pushed by the table; returns an unsubscribe function.
    watchTable(code,listener){
      const entry=table(code);entry.listeners.add(listener);
      if(entry.latest)queueMicrotask(()=>{if(entry.listeners.has(listener))listener(entry.latest);});
      return ()=>entry.listeners.delete(listener);
    },
    async readTable(code){return firstState(table(code));},
    onTableConnection(code,listener){const entry=table(code);entry.channel.statusListeners.add(listener);return ()=>entry.channel.statusListeners.delete(listener);},
    tableConnected(code){return !!tables.get(code)?.channel.connected;},
    // Milliseconds to add to Date.now() to get the table server's time (null until it reports).
    clockOffset(code){return tables.get(code)?.clockOffset??null;},
    call(code,t,data){return table(code).channel.call(t,data);},
    // Voice-call messages of a table ({t:'voice',call} and {t:'voice-signal',from,callId,data}).
    watchVoice(code,listener){const entry=table(code);entry.voiceListeners.add(listener);return ()=>entry.voiceListeners.delete(listener);},
    closeTable(code){const entry=tables.get(code);if(!entry)return;entry.channel.close();tables.delete(code);},
    closeAllTables(){for(const key of [...tables.keys()])this.closeTable(key);},
    // Open tables as {code:{public:room}}, the shape the lobby renderer reads.
    watchLobby(listener){
      ensureLobby();
      lobby.listeners.add(listener);
      if(lobby.rooms)queueMicrotask(()=>{if(lobby?.listeners.has(listener))listener(lobby.rooms);});
      return ()=>{lobby?.listeners.delete(listener);};
    },
    lobbyRoom(code){return lobby?.rooms?.[code]?.public||null;},
    // Tables in play now, {code:{mode,players,scores,targetPoints}} (Están jugando).
    lobbyPlaying(){return lobby?.playing||{};},
    // Where credits live ('firebase' or 'bank'), as the server reports on connect.
    creditsBackend(){
      const current=ensureLobby();
      return current.config?Promise.resolve(current.config.creditsBackend):new Promise(resolve=>current.configWaiters.push(message=>resolve(message.creditsBackend)));
    },
    wallet:{
      watch(listener,onError){
        const current=ensureBank();current.listeners.add(listener);
        if(current.wallet!==undefined)queueMicrotask(()=>{if(current.listeners.has(listener))listener(current.wallet);});
        return ()=>current.listeners.delete(listener);
      },
      get(){
        const current=ensureBank();
        if(current.wallet!==undefined)return Promise.resolve(current.wallet);
        return new Promise((resolve,reject)=>{
          const timer=setTimeout(()=>{current.listeners.delete(listener);reject(new LiveError('No pudimos confirmar tu saldo.','timeout'));},CALL_TIMEOUT_MS);
          const listener=wallet=>{clearTimeout(timer);current.listeners.delete(listener);resolve(wallet);};
          current.listeners.add(listener);
        });
      },
      async claim(){return (await ensureBank().channel.call('claim')).wallet;}
    }
  };
}
