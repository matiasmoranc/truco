// Voice call against `wrangler dev` (DEV_MODE=1): invite, accept, relay, hang up, decline, and the
// call ending when someone leaves the table. Usage: node test/e2e-voice.mjs [http://127.0.0.1:8787]
const base=(process.argv[2]||'http://127.0.0.1:8787').replace(/^http/,'ws');
const alphabet='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const newCode=()=>Array.from({length:5},()=>alphabet[Math.floor(Math.random()*alphabet.length)]).join('');

function client(path,token){
 const ws=new WebSocket(base+path);let seq=0;const pending=new Map(),events=[];let waiters=[];
 ws.addEventListener('message',e=>{
  const m=JSON.parse(e.data);
  if(m.t==='res'){const p=pending.get(m.id);pending.delete(m.id);m.ok?p.resolve(m.data):p.reject(new Error(m.error));return;}
  events.push(m);waiters=waiters.filter(w=>!w(m));
 });
 const open=new Promise((r,j)=>{ws.addEventListener('open',r);ws.addEventListener('error',j);});
 const call=(t,data={})=>{const id=String(++seq);return new Promise((resolve,reject)=>{pending.set(id,{resolve,reject});ws.send(JSON.stringify({t,id,...data}));});};
 const next=(pred,ms=5000)=>new Promise((resolve,reject)=>{const found=events.find(pred);if(found){events.splice(events.indexOf(found),1);return resolve(found);}const timer=setTimeout(()=>reject(new Error('timeout')),ms);waiters.push(m=>{if(pred(m)){clearTimeout(timer);events.splice(events.indexOf(m),1);resolve(m);return true;}return false;});});
 return {ws,call,next,events,ready:open.then(()=>call('auth',{token}))};
}
const voice=status=>m=>m.t==='voice'&&m.call?.status===status;
const expectError=async(promise,pattern)=>{try{await promise;}catch(error){if(!pattern.test(error.message))throw new Error('unexpected error: '+error.message);return;}throw new Error('should have failed: '+pattern);};

const tag=Math.random().toString(36).slice(2,7),A='alice'+tag,B='bobby'+tag;
async function table(){
 const code=newCode(),a=client('/tables/'+code,'dev:'+A),b=client('/tables/'+code,'dev:'+B);
 await a.ready;await a.call('create',{stake:5,targetPoints:10,visibility:'public',mode:'1v1'});
 // Not during the waiting room.
 await a.call('voice',{op:'ready'});
 await expectError(a.call('voice',{op:'invite'}),/durante la partida/);
 await b.ready;await b.call('join',{});
 return {code,a,b};
}

{
 const {a,b}=await table();
 // Bobby's page did not say it can take calls yet.
 await expectError(a.call('voice',{op:'invite'}),/no puede recibir llamadas/);
 await b.call('voice',{op:'ready'});
 const invited=await a.call('voice',{op:'invite'});
 if(!invited.iceServers?.length)throw new Error('no ice servers');
 const ring=await b.next(voice('ringing'));
 if(ring.call.by!==A||ring.call.people.length!==2)throw new Error('bad invite '+JSON.stringify(ring.call));
 await expectError(a.call('voice',{op:'invite'}),/esperando respuesta/);
 // Signals only once the call is on.
 await expectError(a.call('voice',{op:'signal',callId:ring.call.id,to:B,data:{type:'hello'}}),/terminó/);
 await b.call('voice',{op:'answer',callId:ring.call.id,accept:true});
 await a.next(voice('active'));await b.next(voice('active'));
 await a.call('voice',{op:'signal',callId:ring.call.id,to:B,data:{type:'offer',id:'x',sdp:'v=0'}});
 const relayed=await b.next(m=>m.t==='voice-signal');
 if(relayed.from!==A||relayed.data.sdp!=='v=0')throw new Error('bad relay');
 // A reconnecting page learns the call is on.
 const again=await b.call('voice',{op:'ready'});if(again.call?.status!=='active')throw new Error('ready lost the call');
 await b.call('voice',{op:'end',callId:ring.call.id});
 const ended=await a.next(voice('ended'));
 if(ended.call.reason!=='hangup'||ended.call.endedBy!==B)throw new Error('bad end');
 console.log('invite, accept, relay, hang up: OK');
 // Turned down.
 const second=await a.call('voice',{op:'invite'});
 await b.next(voice('ringing'));
 await b.call('voice',{op:'answer',callId:second.call.id,accept:false});
 const declined=await a.next(voice('ended'));if(declined.call.reason!=='declined')throw new Error('not declined');
 console.log('declined: OK');
 // Someone leaves the table: the call ends.
 const third=await a.call('voice',{op:'invite'});
 await b.next(voice('ringing'));
 await b.call('voice',{op:'answer',callId:third.call.id,accept:true});
 await a.next(voice('active'));
 await b.call('act',{command:{kind:'abandon'},requestId:'q1'});
 const left=await a.next(voice('ended'));if(left.call.reason!=='left')throw new Error('not left: '+left.call.reason);
 console.log('left the table: OK');
 // Leaving on purpose says who left.
 const {a:c,b:d}=await table();await d.call('voice',{op:'ready'});const fourth=await c.call('voice',{op:'invite'});await d.next(voice('ringing'));
 await d.call('voice',{op:'answer',callId:fourth.call.id,accept:true});await c.next(voice('active'));
 await d.call('voice',{op:'end',callId:fourth.call.id,left:true});const gone=await c.next(voice('ended'));
 if(gone.call.reason!=='left'||gone.call.endedBy!==B)throw new Error('bad leave');console.log('leave on purpose: OK');c.ws.close();d.ws.close();
 a.ws.close();b.ws.close();
}
console.log('OK');
