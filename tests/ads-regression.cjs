'use strict';
const test=require('node:test');const assert=require('node:assert/strict');
const {createAdsService,cleanRequest}=require('../functions/ads.cjs');
function memoryDb(data={}){
 const get=path=>path.split('/').filter(Boolean).reduce((o,k)=>o?.[k],data);
 const set=(path,value)=>{const keys=path.split('/').filter(Boolean),last=keys.pop();let o=data;for(const k of keys)o=o[k]??={};if(value==null)delete o[last];else o[last]=structuredClone(value);};
 let n=0;
 const ref=(path='')=>({key:path.split('/').pop(),
  get:async()=>({val:()=>structuredClone(get(path)??null)}),
  set:async v=>set(path,v),remove:async()=>set(path,null),
  update:async v=>{for(const [k,x] of Object.entries(v)){if(path)set(path+'/'+k,x);else set(k,x);}},
  push:()=>ref(path+'/r'+(++n))});
 return {data,ref};
}
const LOGO='data:image/png;base64,iVBORw0KGgo=';
function setup(extra={}){
 const db=memoryDb({adsAccess:{u1:{name:'Ana'}},administrators:{boss:true},...extra});
 const calls=[];let clock=1000;
 const fetchImpl=async(url,o)=>{calls.push({url,o});
  if(url.includes('/checkout/preferences'))return {ok:true,json:async()=>({id:'pref1',init_point:'https://mp/pay'})};
  if(url.includes('/refunds'))return {ok:true,json:async()=>({})};
  return {ok:true,json:async()=>pay};};
 let pay={};
 const service=createAdsService({db,mpToken:()=>'TEST',webhookUrl:'https://hook',fetchImpl,now:()=>clock,dayOf:t=>new Date(t).toISOString().slice(0,10)});
 return {db,service,calls,setPay:p=>{pay=p;},tick:ms=>{clock+=ms;}};
}
test('Only people added (or administrators) see the ads page',async()=>{
 const {service}=setup();
 await assert.rejects(service.info({uid:'u2'}));
 assert.equal((await service.info({uid:'u1'})).slots.length,4);
 assert.equal((await service.info({uid:'boss'})).slots[0].id,'lobby');
});
test('The request is checked: name, contact, place, weeks and a logo to pay',()=>{
 assert.throws(()=>cleanRequest({business:'X',contact:'099123456',slot:'lobby',weeks:1}));
 assert.throws(()=>cleanRequest({business:'Pizzería',contact:'099123456',slot:'lobby',weeks:1,mode:'pay'}),/logo/);
 assert.throws(()=>cleanRequest({business:'Pizzería',contact:'099123456',slot:'nada',weeks:1,mode:'contact'}));
 assert.equal(cleanRequest({business:'Pizzería',contact:'099123456',slot:'bar1',weeks:2,mode:'contact',link:'pizza.uy'}).link,'https://pizza.uy');
});
test('Pay, approve, it shows for the weeks paid; the place is taken meanwhile',async()=>{
 const {db,service,setPay,tick}=setup();
 const r=await service.request({uid:'u1',name:'Ana'},{business:'Pizzería Sol',contact:'099123456',slot:'lobby',weeks:2,mode:'pay',logo:LOGO});
 assert.equal(r.url,'https://mp/pay');
 const id=r.id;assert.equal(db.data.adRequests[id].amount,3000);
 await assert.rejects(service.approve(id),/pago/);
 setPay({status:'approved',currency_id:'UYU',transaction_amount:3000,external_reference:'ad:'+id});
 assert.deepEqual(await service.paymentNotice('55'),{paid:true});
 assert.equal(db.data.adRequests[id].status,'paid');
 assert.equal((await service.info({uid:'u1'})).slots[0].held,true);
 await assert.rejects(service.request({uid:'u1'},{business:'Otra marca',contact:'099123456',slot:'lobby',weeks:1,mode:'pay',logo:LOGO}),/ocupado/);
 await service.approve(id);
 assert.equal(db.data.adsLive.lobby.name,'Pizzería Sol');assert.equal(db.data.adsLive.lobby.until,1000+14*86400000);
 assert.equal((await service.mine({uid:'u1'})).requests[0].status,'approved');
 tick(15*86400000);
 assert.equal((await service.info({uid:'u1'})).slots[0].busyUntil,null);
});
test('A tournament payment is not taken as an ad; rejecting a paid ad refunds it',async()=>{
 const {db,service,setPay,calls}=setup();
 setPay({status:'approved',currency_id:'UYU',transaction_amount:100,external_reference:'t1:u1'});
 assert.deepEqual(await service.paymentNotice('9'),{ignored:true});
 const {id}=await service.request({uid:'u1'},{business:'Bar Luna',contact:'luna@mail.com',slot:'bar2',weeks:1,mode:'pay',logo:LOGO});
 setPay({status:'approved',currency_id:'UYU',transaction_amount:800,external_reference:'ad:'+id});
 await service.paymentNotice('77');
 await service.reject(id);
 assert.equal(db.data.adRequests[id].status,'refunded');
 assert.ok(calls.some(c=>c.url.endsWith('/v1/payments/77/refunds')));
});
test('Contact requests need no logo; the admin adds people and sets prices',async()=>{
 const {db,service}=setup({usernames:{pepe:'u9'},profiles:{u9:{name:'Pepe'}}});
 const r=await service.request({uid:'u1'},{business:'Almacén',contact:'099000111',slot:'bar3',weeks:4,mode:'contact'});
 assert.equal(r.contact,true);assert.equal(db.data.adRequests[r.id].status,'contact');
 await service.setAccess({username:'@Pepe'},true);assert.equal(db.data.adsAccess.u9.name,'Pepe');
 await service.setPrice('bar3',1200);assert.equal((await service.info({uid:'u9'})).slots[3].price,1200);
 await service.approve(r.id);assert.equal(db.data.adsLive.bar3.logo,null);
 await service.takeDown('bar3');assert.equal(db.data.adsLive?.bar3,undefined);
});
test('The page numbers: whole weeks from 16/11 only, test accounts left out, finished weeks kept',async()=>{
 const {statWeeks}=require('../functions/ads.cjs');
 assert.equal(statWeeks('2026-11-22').length,0);
 assert.deepEqual(statWeeks('2026-11-23').map(w=>w[0]),['2026-11-16']);
 assert.deepEqual(statWeeks('2026-12-02').map(w=>[w[0],w[6]]),[['2026-11-16','2026-11-22'],['2026-11-23','2026-11-29']]);
 const visits={},days={};
 for(let i=0;i<14;i++){const d=new Date(Date.parse('2026-11-16')+i*864e5).toISOString().slice(0,10);visits[d]={visitors:{'web-ios':10,'app-android':5}};days[d]={users:i<7?{a:true,b:true,t:true}:{a:true}};}
 const db=memoryDb({adsAccess:{u1:{name:'Ana'}},adminConfig:{testUsers:{t:true}},adminMetrics:{visits,days}});
 const service=createAdsService({db,mpToken:()=>'T',webhookUrl:'h',now:()=>Date.parse('2026-12-02T15:00:00Z'),dayOf:t=>new Date(t-10800000).toISOString().slice(0,10),countRegistered:async test=>test.has('t')?41:99});
 const {stats}=await service.info({uid:'u1'});
 assert.equal(stats.visitorsWeek,105);assert.equal(stats.playersWeek,2); // (2 + 1) / 2, roundedassert.equal(stats.registered,41);assert.equal(stats.weeks,2);
 assert.deepEqual(db.data.adsStats.weeks['2026-11-23'],{visitors:105,players:1});
});
test('Who sees each place: the list by default, everyone or nobody, chosen by the administrator',async()=>{
 const {db,service}=setup();
 assert.deepEqual(await service.audience(),{lobby:'list',bar:'list'});
 await assert.rejects(service.info({uid:'u2'}));
 await service.setAudience('bar','all');
 assert.equal(db.data.adsAudience.bar,'all');
 assert.equal((await service.info({uid:'u2'})).slots.length,4,'a place for everyone opens the page to everyone');
 await service.setAudience('bar','off');await service.setAudience('lobby','off');
 await assert.rejects(service.info({uid:'u2'}));
 assert.ok(await service.allowed('u1'),'the list still sees the page');
 await assert.rejects(service.setAudience('bar','todos'));
 await assert.rejects(service.setAudience('pared','all'));
 assert.deepEqual((await service.adminList()).audience,{lobby:'off',bar:'off'});
});
test('The bar places are copied for the wall: on approve, on take down and when the audience changes',async()=>{
 const {db,service}=setup({adsLive:{bar2:{name:'Bar Sol',until:9e12}},adRequests:{q1:{status:'contact',slot:'bar1',weeks:1,business:'Pizzería',amount:800},q2:{status:'contact',slot:'lobby',weeks:1,business:'Kiosco',amount:1500}}});
 await service.setAudience('bar','all');
 assert.equal(db.data.adsBarLive.bar2.name,'Bar Sol','what was already on is copied');
 await service.approve('q1');
 assert.equal(db.data.adsBarLive.bar1.name,'Pizzería');
 await service.approve('q2');
 assert.equal(db.data.adsBarLive.lobby,undefined,'the lobby banner is not a bar place');
 await service.takeDown('bar1');
 assert.equal(db.data.adsBarLive.bar1,undefined);
 assert.equal(db.data.adsLive.bar1,undefined);
});
test('The administrator\'s own lobby ads: checked, saved with their look, paused, changed and deleted',async()=>{
 const {db,service}=setup();
 await assert.rejects(service.saveLobbyAd(null,{}),/título/);
 await assert.rejects(service.saveLobbyAd(null,{title:'X',logo:'data:text/html;base64,AAAA'}),/imagen/);
 const {id}=await service.saveLobbyAd(null,{title:'Parrilla',text:'2x1',bg:'#7A1F1F',color:'nada',font:'playfair',size:40,link:'fogon.uy'});
 const ad=db.data.adsLive.lobbyAds[id];
 assert.equal(ad.bg,'#7a1f1f');assert.equal(ad.color,'#ffffff');assert.equal(ad.font,'playfair');assert.equal(ad.size,15);assert.equal(ad.link,'https://fogon.uy');assert.equal(ad.on,true);
 await service.saveLobbyAd(id,{...ad,on:false,size:20});
 assert.equal(db.data.adsLive.lobbyAds[id].on,false);assert.equal(db.data.adsLive.lobbyAds[id].size,20);assert.equal(db.data.adsLive.lobbyAds[id].createdAt,ad.createdAt);
 await assert.rejects(service.saveLobbyAd('nadie',{title:'Y'}),/ya no existe/);
 await service.removeLobbyAd(id);
 assert.equal(db.data.adsLive.lobbyAds?.[id],undefined);
});
test('Everyone, also without an account: only for the lobby banner, and it opens the page',async()=>{
 const {service}=setup();
 await assert.rejects(service.setAudience('bar','public'));
 await service.setAudience('lobby','public');
 assert.deepEqual(await service.audience(),{lobby:'public',bar:'list'});
 assert.ok(await service.allowed('u9'));
});
test('A discount lowers the price per week while it lasts, and new requests are counted for the panel',async()=>{
 const {db,service,tick}=setup();
 await assert.rejects(service.setDiscount('lobby',95),/90/);
 await service.setDiscount('lobby',20,1000+3*86400000);
 let lobby=(await service.info({uid:'u1'})).slots[0];
 assert.deepEqual(lobby.discount,{percent:20,until:1000+3*86400000});assert.equal(lobby.price,1500);assert.equal(lobby.weekPrice,1200);
 assert.equal((await service.info({uid:'u1'})).slots[1].discount,null);
 assert.equal(await service.unseen(),0);
 tick(1);
 const {id}=await service.request({uid:'u1'},{business:'Pizzería Sol',contact:'099123456',slot:'lobby',weeks:2,mode:'contact'});
 assert.equal(db.data.adRequests[id].amount,2400);assert.equal(db.data.adRequests[id].discount,20);
 assert.equal(await service.unseen(),1);
 await service.markSeen();assert.equal(await service.unseen(),0);
 assert.equal((await service.adminList()).seenAt,1001);
 tick(4*86400000);
 lobby=(await service.info({uid:'u1'})).slots[0];assert.equal(lobby.discount,null);assert.equal(lobby.weekPrice,1500);
 await service.setDiscount('lobby',0);assert.equal(db.data.adsSlots.lobby.discount,undefined);
});
test('The administrator deletes a request; if it is on its place it comes off; a paid one must be rejected first',async()=>{
 const {db,service,setPay}=setup();
 const {id}=await service.request({uid:'u1'},{business:'test',contact:'099123456',slot:'bar1',weeks:1,mode:'contact'});
 await service.approve(id);assert.equal(db.data.adsBarLive.bar1.requestId,id);
 await service.removeRequest(id);
 assert.equal(db.data.adRequests?.[id],undefined);assert.equal(db.data.adMine.u1?.[id],undefined);
 assert.equal(db.data.adsLive?.bar1,undefined);assert.equal(db.data.adsBarLive?.bar1,undefined);
 const paid=await service.request({uid:'u1'},{business:'Pizzería',contact:'099123456',slot:'lobby',weeks:1,mode:'pay',logo:LOGO});
 setPay({status:'approved',currency_id:'UYU',transaction_amount:1500,external_reference:'ad:'+paid.id});await service.paymentNotice('77');
 await assert.rejects(service.removeRequest(paid.id),/rechazalo/);
});

test('With "Nadie" the ads are hidden from the administrators too',()=>{
 const rules=require('../firebase.database.rules.json').rules;
 for(const [key,place] of [['adsLive','lobby'],['adsBarLive','bar']]){
  const read=rules[key]['.read'];
  assert.match(read,new RegExp(`auth != null && root\\.child\\('adsAudience'\\)\\.child\\('${place}'\\)\\.val\\(\\) !== 'off' && \\(root\\.child\\('administrators'\\)`));
 }
});
