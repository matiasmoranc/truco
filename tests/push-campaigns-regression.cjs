// Notificaciones tab: the audience filters, the message limits, sending once, and the opt-out.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const P=require('../functions/push-campaigns.cjs');

const DAY=86400000,NOW=Date.UTC(2026,11,18,15);
const person=(o={})=>({uid:'u'+Math.random().toString(36).slice(2,8),name:'X',devices:[{id:'d',token:'t'.repeat(30),platform:'android'}],platforms:['android'],level:3,games:5,div:0,
 lastPlayedAt:NOW-3*DAY,lastSeenAt:NOW-DAY,createdAt:NOW-60*DAY,appVersion:'1.0.21',test:false,optedOut:false,lastCampaignAt:null,...o});

test('Notificaciones: "sin jugar hace 14 días" picks only who stopped playing, never-played only when asked',()=>{
 const old=person({lastPlayedAt:NOW-20*DAY}),recent=person({lastPlayedAt:NOW-2*DAY}),never=person({lastPlayedAt:null});
 let r=P.selectAudience([old,recent,never],{played:'over',playedDays:14,includeNever:false},NOW);
 assert.deepEqual(r.chosen,[old]);
 r=P.selectAudience([old,recent,never],{played:'over',playedDays:14,includeNever:true},NOW);
 assert.deepEqual(r.chosen,[old,never]);
 r=P.selectAudience([old,recent,never],{played:'never'},NOW);
 assert.deepEqual(r.chosen,[never]);
 r=P.selectAudience([old,recent,never],{played:'within',playedDays:7},NOW);
 assert.deepEqual(r.chosen,[recent]);
});

test('Notificaciones: platform, level, games, divisional, version and test-account filters',()=>{
 const ios=person({platforms:['ios'],devices:[{id:'i',token:'i'.repeat(30),platform:'ios'}],level:8,games:40,div:2,appVersion:'1.0.19'});
 const android=person({level:2,games:1,div:0});
 const tester=person({test:true});
 const pick=f=>P.selectAudience([ios,android,tester],f,NOW).chosen;
 assert.deepEqual(pick({platform:'ios'}),[ios]);
 assert.deepEqual(pick({levelMin:6}),[ios]);
 assert.deepEqual(pick({levelMax:3}),[android]);
 assert.deepEqual(pick({gamesMin:10}),[ios]);
 assert.deepEqual(pick({divs:['2']}),[ios]);
 assert.deepEqual(pick({divs:['none']}),[android]);
 assert.deepEqual(pick({versionBelow:'1.0.21'}),[ios]);
 assert.deepEqual(pick({}),[ios,android],'test accounts are left out by default');
 assert.deepEqual(pick({test:'only'}),[tester]);
 assert.equal(pick({test:'include'}).length,3);
 assert.deepEqual(pick({test:'include',levelMin:6}),[ios,tester],'included test accounts skip the other filters');
});

test('Notificaciones: whoever turned reminders off, or got one lately, is left out and counted apart',()=>{
 const off=person({optedOut:true}),lately=person({lastCampaignAt:NOW-3600000}),fine=person({lastCampaignAt:NOW-3*DAY});
 const r=P.selectAudience([off,lately,fine],{cooldownHours:24},NOW);
 assert.deepEqual(r.chosen,[fine]);assert.equal(r.optedOut,1);assert.equal(r.recent,1);
 assert.equal(P.selectAudience([off,lately,fine],{cooldownHours:0},NOW).chosen.length,2,'the opt-out holds even without the pause');
});

test('Notificaciones: versions compare by number and bad filters fall back to "any"',()=>{
 assert.ok(P.versionBelow('1.0.9','1.0.21'));assert.ok(!P.versionBelow('1.0.21','1.0.21'));assert.ok(!P.versionBelow('','1.0.21'));
 const f=P.cleanFilters({platform:'nokia',played:'??',levelMin:'abc',divs:['9','1'],versionBelow:'x;y',test:'all'});
 assert.equal(f.platform,'all');assert.equal(f.played,'any');assert.equal(f.levelMin,null);assert.deepEqual(f.divs,['1']);assert.equal(f.versionBelow,'');assert.equal(f.test,'exclude');
});

test('Notificaciones: title and text are required and limited to 65 and 240 characters (emojis count as one)',()=>{
 assert.throws(()=>P.cleanMessage({title:'',body:'x'}),/título/);
 assert.throws(()=>P.cleanMessage({title:'a'.repeat(66),body:'x'}),/65/);
 assert.throws(()=>P.cleanMessage({title:'a',body:'b'.repeat(241)}),/240/);
 assert.equal(P.cleanMessage({title:'🃏'.repeat(65),body:'ok'}).title.length,130);
 assert.equal(P.cleanMessage({title:'a',body:'b',open:'evil'}).open,'lobby');
});

// A small in-memory Realtime Database with get/set/update/remove/transaction.
function fakeDb(root={}){
 const parts=p=>String(p||'').split('/').filter(Boolean);
 const read=p=>parts(p).reduce((n,k)=>n==null?undefined:n[k],root);
 const write=(p,v)=>{const ks=parts(p),last=ks.pop();let n=root;for(const k of ks){n[k]??={};n=n[k];}if(v==null)delete n[last];else n[last]=structuredClone(v);};
 const snap=(p)=>{const v=read(p);return {val:()=>v===undefined?null:structuredClone(v),exists:()=>v!==undefined};};
 return {root,ref:p=>({get:async()=>snap(p),set:async v=>write(p,v),remove:async()=>write(p,null),
  update:async o=>{for(const [k,v] of Object.entries(o))write((p?p+'/':'')+k,v);},
  transaction:async fn=>{const cur=read(p),next=fn(cur===undefined?null:structuredClone(cur));if(next===undefined)return {committed:false,snapshot:snap(p)};write(p,next);return {committed:true,snapshot:snap(p)};}})};
}
function setup(){
 const db=fakeDb({
  pushTokens:{A1:{d1:{token:'tokA'.padEnd(30,'x'),platform:'android',at:1}},B2:{d2:{token:'tokB'.padEnd(30,'x'),platform:'ios',at:1}},C3:{d3:{token:'dead'.padEnd(30,'x'),platform:'android',at:1}},ADM:{d4:{token:'adm'.padEnd(30,'x'),platform:'ios',at:1}}},
  profiles:{A1:{name:'Ana'},B2:{name:'Beto'},C3:{name:'Caro'},ADM:{name:'Admin'}},
  levels:{A1:{points:10},B2:{points:400}},
  notifyPrefs:{B2:{promo:false}},
  adminConfig:{testUsers:{ADM:true}}
 });
 const sent=[];
 const getMessaging=()=>({sendEachForMulticast:async m=>{sent.push(m);return {responses:m.tokens.map(t=>t.startsWith('dead')?{success:false,error:{code:'messaging/registration-token-not-registered'}}:{success:true})};}});
 const users={A1:{},B2:{},C3:{},ADM:{}};
 const getAuth=()=>({getUsers:async ids=>({users:ids.filter(i=>users[i.uid]).map(i=>({uid:i.uid,disabled:false,metadata:{creationTime:new Date(NOW-90*DAY).toUTCString(),lastRefreshTime:new Date(NOW-DAY).toUTCString()}}))})});
 const played={A1:NOW-20*DAY,B2:NOW-30*DAY,ADM:NOW-DAY};
 const svc=P.createPushCampaigns({db,getAuth,getMessaging,readLedger:async()=>({}),lastPlayed:()=>played,finishedTables:()=>({A1:3,B2:50}),clock:()=>NOW});
 return {db,sent,svc};
}

test('Notificaciones: preview counts the audience, send delivers once, logs it and removes dead phones',async()=>{
 const {db,sent,svc}=setup();
 const filters={played:'over',playedDays:14,includeNever:true};
 const preview=await svc.handle('ADM',{action:'preview',filters});
 assert.equal(preview.count,2,'Ana and Caro (never played); Beto turned reminders off; Admin is a test account');
 assert.equal(preview.optedOut,1);
 const message={title:'¡Volvé!',body:'Hay mesas esperando 🃏',open:'bar'};
 const r=await svc.handle('ADM',{action:'send',filters,message,expected:2,requestId:'req1'});
 assert.equal(r.recipients,2);assert.equal(r.delivered,1);assert.equal(r.removed,1);
 assert.equal(sent.length,1);assert.deepEqual(sent[0].data,{type:'campaign',campaign:'req1',open:'bar'});
 assert.equal(db.root.pushTokens.C3?.d3,undefined,'the dead phone is removed');
 assert.equal(db.root.pushCampaignLog.A1,NOW);
 assert.equal(db.root.pushCampaigns.req1.status,'sent');
 const again=await svc.handle('ADM',{action:'send',filters,message,expected:2,requestId:'req1'});
 assert.equal(again.already,true);assert.equal(sent.length,1,'a repeated tap never sends twice');
 const next=await svc.handle('ADM',{action:'preview',filters});
 assert.equal(next.count,0);assert.equal(next.recent,1,'Ana got one in the last 24 hours');
 const history=await svc.handle('ADM',{action:'history'});
 assert.equal(history.campaigns[0].title,'¡Volvé!');
});

test('Notificaciones: a failed send leaves no record, and the test goes only to the administrator',async()=>{
 const {db,sent,svc}=setup();
 await assert.rejects(svc.handle('ADM',{action:'send',filters:{levelMin:400},message:{title:'a',body:'b'},requestId:'req2'}),/Ningún jugador/);
 assert.equal(db.root.pushCampaigns?.req2,undefined);
 await assert.rejects(svc.handle('ADM',{action:'send',filters:{},message:{title:'a',body:'b'},expected:100,requestId:'req3'}),/cambió/);
 const t=await svc.handle('ADM',{action:'test',message:{title:'Prueba',body:'Hola'}});
 assert.equal(t.delivered,1);assert.equal(sent.length,1);assert.deepEqual(sent[0].tokens,['adm'.padEnd(30,'x')]);
 await assert.rejects(svc.handle('NOPE',{action:'test',message:{title:'a',body:'b'}}),/no tiene la app/);
});

test('Notificaciones: the player can turn reminders off and taps are counted once',async()=>{
 const src=fs.readFileSync(path.join(__dirname,'../functions/social.cjs'),'utf8');
 assert.match(src,/case 'push-prefs'/);assert.match(src,/notifyPrefs\/'\+user\.uid\+'\/promo/);
 assert.match(src,/case 'push-open'/);assert.match(src,/pushCampaignOpens\/'\+user\.uid/);
 const del=fs.readFileSync(path.join(__dirname,'../functions/self-deletion.cjs'),'utf8');
 for(const b of ['notifyPrefs','pushCampaignLog','pushCampaignOpens'])assert.match(del,new RegExp("'"+b+"'"),'deleting the account removes '+b);
 const app=fs.readFileSync(path.join(__dirname,'../app.js'),'utf8');
 assert.match(app,/data\?\.type==='campaign'\)openCampaign\(data\)/);
 assert.match(fs.readFileSync(path.join(__dirname,'../index.html'),'utf8'),/id="account-push-promo"/);
});

test('Notificaciones: the admin has the tab, wired to adminPush',()=>{
 const html=fs.readFileSync(path.join(__dirname,'../admin.html'),'utf8'),js=fs.readFileSync(path.join(__dirname,'../admin.js'),'utf8');
 assert.match(html,/data-tab="push"/);assert.match(html,/<section id="push" hidden><\/section>/);
 assert.match(js,/installNotifications\(\{root:\$\('push'\)/);assert.match(js,/'adminPush'/);
 assert.match(fs.readFileSync(path.join(__dirname,'../functions/index.cjs'),'utf8'),/exports\.adminPush=onCall/);
});

test('Notificaciones: requests that arrive together load the players once (the function ran out of memory)',async()=>{
 let loads=0,now=NOW;
 const db={ref:()=>({get:async()=>({val:()=>null})})};
 const svc=P.createPushCampaigns({db,getAuth:()=>({getUsers:async()=>({users:[]})}),getMessaging:()=>({}),readLedger:async()=>{loads++;await new Promise(r=>setTimeout(r,20));return {};},lastPlayed:()=>({}),finishedTables:()=>({}),clock:()=>now});
 await Promise.all([svc.handle('A',{action:'options'}),svc.handle('A',{action:'preview',filters:{}}),svc.handle('A',{action:'preview',filters:{platform:'ios'}})]);
 assert.equal(loads,1);
 await svc.handle('A',{action:'preview',filters:{}});assert.equal(loads,1,'reused within a minute');
 now+=61000;await svc.handle('A',{action:'preview',filters:{}});assert.equal(loads,2,'reloaded after a minute');
 assert.match(fs.readFileSync(path.join(__dirname,'../functions/index.cjs'),'utf8'),/exports\.adminPush=onCall\(\{[^}]*memory:'1GiB'/);
});
