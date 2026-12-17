// Tables "Nivel 6+" against `wrangler dev` (DEV_MODE=1, where an id with "nivel6" counts as level 6 or more):
// only level 6 or more opens one or sits there; the lobby sees minLevel. Usage: node test/e2e-level6.mjs [http://127.0.0.1:8787]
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
const expectError=async(promise,pattern)=>{try{await promise;}catch(error){if(!pattern.test(error.message))throw new Error('unexpected error: '+error.message);return;}throw new Error('should have failed: '+pattern);};
const tag=Math.random().toString(36).slice(2,7),HIGH='nivel6a'+tag,HIGH2='nivel6b'+tag,LOW='novato'+tag;
// Someone below level 6 cannot open one.
{const c=client('/tables/'+newCode(),'dev:'+LOW);await c.ready;await expectError(c.call('create',{stake:0,targetPoints:10,visibility:'public',mode:'1v1',minLevel:6}),/nivel 6 o más/);c.ws.close();}
// Level 6 opens one: someone below cannot sit, someone at level 6 can.
{const code=newCode(),a=client('/tables/'+code,'dev:'+HIGH),low=client('/tables/'+code,'dev:'+LOW),b=client('/tables/'+code,'dev:'+HIGH2);
 await a.ready;const made=await a.call('create',{stake:0,targetPoints:10,visibility:'public',mode:'1v1',minLevel:6});
 if(JSON.stringify(made).indexOf('"minLevel":6')<0)throw new Error('minLevel not in the table: '+JSON.stringify(made).slice(0,300));
 await low.ready;await expectError(low.call('join',{}),/nivel 6 o más/);
 await b.ready;await b.call('join',{});
 for(const c of [a,low,b])c.ws.close();}
// Without the option nothing changes.
{const code=newCode(),a=client('/tables/'+code,'dev:'+HIGH+'x'),low=client('/tables/'+code,'dev:'+LOW+'x');
 await a.ready;await a.call('create',{stake:0,targetPoints:10,visibility:'public',mode:'1v1'});
 await low.ready;await low.call('join',{});for(const c of [a,low])c.ws.close();}
console.log('e2e level 6: ok');process.exit(0);
