'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {readToken,plainName,postJpg,sendStory,storyTick,publishNow,serveImage}=require('../functions/division-publish.cjs');
const {dailyTick,panelData}=require('../functions/division-post.cjs');
const now=Date.UTC(2026,11,21,23,0),H=3600000;// 20:00 in Uruguay
// These draw with the functions' own packages: skipped where they are not installed (the apps' cloud build).
const drawing={skip:!require('node:fs').existsSync(require('node:path').join(__dirname,'../functions/node_modules/@resvg/resvg-js'))&&'functions packages not installed'};
const KEY='EAA'+'secret'.repeat(12);
function fakeDb(data){
 const at=p=>p.split('/').reduce((o,k)=>o?.[k],data),snap=v=>({val:()=>v==null?null:structuredClone(v),exists:()=>v!=null});
 const put=(p,v)=>{const k=p.split('/'),l=k.pop();let o=data;for(const x of k)o=o[x]??={};if(v===null)delete o[l];else o[l]=structuredClone(v);};
 const ref=p=>({get:async()=>snap(at(p)),child:c=>ref(p+'/'+c),set:async v=>put(p,v),update:async v=>{for(const [k,x] of Object.entries(v))put(p+'/'+k,x);},
  atomicUpdate:async f=>{const v=f(at(p)??null);if(v===undefined)return {committed:false};put(p,v);return {committed:true};},
  orderByKey:()=>({endAt:e=>({get:async()=>snap(Object.fromEntries(Object.entries(at(p)||{}).filter(([k])=>k<=e)))}),limitToLast:n=>({get:async()=>snap(Object.fromEntries(Object.entries(at(p)||{}).sort().slice(-n)))})})});
 return {ref};
}
const answer=(body,status=200)=>({ok:status<400,status,json:async()=>body});
// A stand-in for Instagram. publish: what the last call does.
function instagram({publish=()=>answer({id:'99'}),states=['IN_PROGRESS','FINISHED'],onImage}={}){
 const calls=[];let i=0;
 const fetcher=async(url,opts)=>{
  calls.push({url,method:opts.method,auth:opts.headers.Authorization,body:opts.body&&JSON.parse(opts.body)});
  if(url.endsWith('/media')){await onImage?.(JSON.parse(opts.body).image_url);return answer({id:'55'});}
  if(url.includes('status_code'))return answer({status_code:states[Math.min(i++,states.length-1)]});
  return publish();
 };
 return {calls,env:{token:'\x16 '+KEY+'\r\n',imageUrl:k=>'https://x.test/'+k+'.jpg',fetcher,wait:async()=>{}},published:()=>calls.filter(c=>c.url.endsWith('/media_publish')).length};
}
const world=(publish=true)=>({divisions:{a:{div:1,games:'w'}},profiles:{a:{name:'Ana'}},adminConfig:{divisionPost:{publish}}});

test('Division story: names keep only what the font has, and the picture is a JPG of the right size',drawing,()=>{
 assert.equal(plainName('𝓐𝓷𝓪 🔥'),'Ana');assert.equal(plainName('Ñandú Pérez'),'Ñandú Pérez');assert.equal(plainName('🔥🔥'),'Jugador');assert.equal(plainName('李雷'),'Jugador');assert.equal(plainName('Mica_99 (2)'),'Mica_99 (2)');
 const jpg=postJpg({rows:[{name:'Ana 🔥',div:1,games:'wl',wins:1}]}),{width,height}=require('../functions/node_modules/jpeg-js').decode(jpg);
 assert.deepEqual([...jpg.subarray(0,3)],[255,216,255]);assert.deepEqual([width,height],[1080,1920]);assert.ok(jpg.length<8e6);
});
test('Division story: off unless the panel turns it on',async()=>{
 const data=world(false),db=fakeDb(data),ig=instagram();await dailyTick(db,now);
 assert.equal(await storyTick(db,ig.env,now),null);assert.equal(ig.calls.length,0);
 delete data.adminConfig;assert.equal(await storyTick(db,ig.env,now),null);assert.equal(ig.calls.length,0);
});
test('Division story: once a day at the chosen hour; Instagram can read the picture only while it is sent',drawing,async()=>{
 const data=world(),db=fakeDb(data);let served,url;
 const res=()=>{const r={headers:{},set:(k,v)=>{r.headers[k]=v;return r;},status:s=>{r.code=s;return r;},send:b=>{r.body=b;return r;}};return r;};
 const ig=instagram({onImage:async u=>{url=u;served=res();await serveImage(db,{path:new URL(u).pathname},served);}});
 await dailyTick(db,now);assert.equal(await storyTick(db,ig.env,now),'ok');
 assert.equal(served.code,200);assert.equal(served.headers['Content-Type'],'image/jpeg');assert.equal(served.body[0],255);
 const after=res();await serveImage(db,{path:new URL(url).pathname},after);assert.equal(after.code,404);assert.deepEqual(data.divisionImages,{});
 const bad=res();await serveImage(db,{path:'/../adminConfig'},bad);assert.equal(bad.code,404);
 assert.deepEqual(ig.calls[0].body,{image_url:url,media_type:'STORIES'});assert.ok(ig.calls.every(c=>c.url.startsWith('https://graph.facebook.com/')&&c.auth==='Bearer '+KEY&&!c.url.includes('secret')));assert.deepEqual(ig.calls.at(-1).body,{creation_id:'55'});
 for(const h of [0,1,2])assert.equal(await storyTick(db,ig.env,now+h*H),null);
 assert.equal(ig.published(),1);assert.equal(data.divisionPosts['2026-12-21'].story.state,'ok');assert.equal(data.adminConfig.divisionPost.lock,undefined);
 const panel=await panelData(db,now);assert.equal(panel.publish,true);assert.equal(panel.last.state,'ok');
});
test('Division story: turned on after the hour, it waits for the next day',drawing,async()=>{
 const data=world(false),db=fakeDb(data),ig=instagram();await dailyTick(db,now);data.adminConfig.divisionPost.publish=true;
 assert.equal(await storyTick(db,ig.env,now+H),null);assert.equal(ig.calls.length,0);
 await dailyTick(db,now+24*H);assert.equal(await storyTick(db,ig.env,now+24*H),'ok');
});
test('Division story: a refusal is tried again in the next hours, 3 times, and then it is a task of the admin',drawing,async()=>{
 const data=world(),db=fakeDb(data),ig=instagram({publish:()=>answer({error:{message:'No permission',code:10}},400)});await dailyTick(db,now);
 assert.equal(await storyTick(db,ig.env,now),'error');assert.equal(data.adminTasks,undefined);
 assert.match(data.adminConfig.divisionPost.last.error,/No permission \(10\)/);assert.ok(!JSON.stringify(data).includes('secret'));
 assert.equal(await storyTick(db,ig.env,now+H),'error');assert.equal(await storyTick(db,ig.env,now+2*H),'error');assert.equal(await storyTick(db,ig.env,now+3*H),null);
 assert.equal(ig.published(),3);assert.match(Object.values(data.adminTasks)[0].title,/21\/12/);
});
test('Division story: with no answer to the last call it is not repeated',drawing,async()=>{
 const data=world(),db=fakeDb(data),ig=instagram({publish:()=>{throw new Error('timeout');}});await dailyTick(db,now);
 assert.equal(await storyTick(db,ig.env,now),'unsure');assert.equal(await storyTick(db,ig.env,now+H),null);
 assert.equal(ig.published(),1);assert.equal(Object.keys(data.adminTasks).length,1);
});
test('Division story: publishing by hand works with the switch off, one at a time, and leaves the one of the day alone',drawing,async()=>{
 const data=world(false),db=fakeDb(data),ig=instagram();
 const both=await Promise.allSettled([publishNow(db,ig.env,now-5*H),publishNow(db,ig.env,now-5*H)]);
 assert.deepEqual(both.map(r=>r.status).sort(),['fulfilled','rejected']);assert.equal(ig.published(),1);assert.equal(data.adminConfig.divisionPost.last.kind,'manual');
 data.adminConfig.divisionPost.publish=true;await dailyTick(db,now);assert.equal(await storyTick(db,ig.env,now),'ok');
});
test('Division story: a picture Instagram cannot process is never published',async()=>{
 const ig=instagram({states:['ERROR']});await assert.rejects(sendStory({...ig.env,url:'https://x.test/a.jpg'}),/no pudo procesar/);assert.equal(ig.published(),0);
 await assert.rejects(sendStory({...ig.env,token:'',url:'x'}),/Falta la clave/);
});
test('Division story: a wrong key is explained without showing it, and Instagram-login keys go to their own address',async()=>{
 assert.throws(()=>readToken('npx firebase algo'),e=>/no es una clave.*\(15 caracteres|no es una clave.*tiene 15/.test(e.message)&&!e.message.includes('npx'));
 assert.throws(()=>readToken('EAAcorta'),/no es una clave/);
 const ig=instagram();await sendStory({...ig.env,token:'IGAA'+'x'.repeat(80),url:'https://x.test/a.jpg'});assert.ok(ig.calls.every(c=>c.url.startsWith('https://graph.instagram.com/')));
});
test('Division story: the Redes tab says when the next one goes out',async()=>{
 const src=require('node:fs').readFileSync(require('node:path').join(__dirname,'../admin-division-post.js'),'utf8'),hourText=eval(src.match(/export const hourText=(.*);\r?\n/)[1]),nextText=eval(src.match(/export const nextText=(.*);\r?\n/)[1]);
 assert.equal(hourText(9.5),'09:30');assert.equal(nextText(true,20.5,now+20*60000),'Hoy a las 20:30');assert.equal(nextText(true,20.5,now+30*60000),'Mañana a las 20:30');
 assert.equal(nextText(true,21,now),'Hoy a las 21:00');assert.equal(nextText(true,20,now),'Mañana a las 20:00');assert.match(nextText(false,21,now),/apagada/);
 assert.equal(nextText(true,9,Date.UTC(2026,11,22,2,30)),'Mañana a las 09:00');
 const read=f=>require('node:fs').readFileSync(require('node:path').join(__dirname,'..',f),'utf8');
 assert.match(read('admin.html'),/data-tab="social"/);assert.match(read('admin.html'),/<section id="social" hidden>/);assert.match(read('admin.js'),/social:'Redes'/);assert.doesNotMatch(read('admin-divisions.js'),/installDivisionPost/);
});
