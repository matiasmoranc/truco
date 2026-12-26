const {test}=require('node:test');const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),{pathToFileURL}=require('node:url');
const root=path.join(__dirname,'..'),at=f=>pathToFileURL(path.join(root,f)).href;
const load=()=>Promise.all([import(at('bar3d/munecos-ropa.js')),import(at('bar3d/munecos-catalogo.js')),import(at('cloudflare/src/bar-core.js'))]);
// The palettes, read from people.js (it needs three.js, which is not here).
const people=fs.readFileSync(path.join(root,'bar3d/people.js'),'utf8'),list=k=>[...new RegExp('export const '+k+'=\\[([^\\]]*)\\]').exec(people)[1].matchAll(/#[0-9a-f]{6}/g)].map(m=>m[0]);
const PAL=Object.fromEntries(['HAIRS','SHIRT_COLORS','PANTS','SHOES'].map(k=>[k,list(k)]));
const ORDER={h:'h',o:'o',a:'a',e:'e',n:'n',f:'f',q:'q',y:'y',m:'m',j:'j'};

test('Every look chosen with the old editor gets clothes that exist',async()=>{
 const [R,,B]=await load();
 for(const g of ['m','f'])for(const k in ORDER)for(const v of B.LOOK_OPTIONS[k]){
  const l=B.cleanLook({g,[k]:v,t:3,p:4,hc:5,z:2,ac:6}),w=R.convert(l,PAL),sex=R.sexOf(l);
  for(const slot in w.p)assert.ok(R.has(sex,slot,w.p[slot]),[g,k,v,slot,w.p[slot]].join(' '));
  assert.ok(w.p.pelo&&w.p.calzado&&(w.p.vestido||w.p.torso&&w.p.piernas),g+k+v);
  assert.deepEqual(R.cleanClothes(w,sex),w,'nothing is lost when it is checked: '+g+k+v);
 }
 const shirt=R.convert(B.cleanLook({g:'m',o:'camiseta',t:11,p:3,a:'gorra',ac:2}),PAL);
 assert.equal(shirt.c.torso,PAL.SHIRT_COLORS[11]);assert.equal(shirt.c.piernas,PAL.PANTS[3]);assert.equal(shirt.c.sombrero,PAL.SHIRT_COLORS[2]);
});
test('Every new garment gives the apps not updated yet a look they know',async()=>{
 const [R,C,B]=await load();
 for(const g of ['m','f']){const sex=R.sexOf({g});for(const slot in C.CATALOGO[sex])for(const [item] of C.CATALOGO[sex][slot]){
  const nu=R.cleanClothes({p:{[slot]:item},c:{}},sex),old=R.toOld({...B.cleanLook({g}),nu},PAL),clean=B.cleanLook(old,{clothes:true});
  for(const k in clean)assert.deepEqual(clean[k],old[k],[g,slot,item,k].join(' '));}}
});
test('The server keeps the new clothes only from an editor that knows them, and only real ones',async()=>{
 const [,,B]=await load();
 const nu={p:{torso:'cuadros',piernas:'jeans',pelo:'rulos',calzado:'botas',sombrero:'corona'},c:{torso:'#112233',pelo:'rojo'}};
 assert.equal(B.cleanLook({g:'m',nu}).nu,undefined,'an app not updated hands back old clothes: dropped');
 assert.deepEqual(B.cleanLook({g:'m',nu},{clothes:true}).nu,{p:nu.p,c:{torso:'#112233'}});
 const bad=B.cleanLook({g:'f',nu:{p:{torso:'<b>',vestido:'constructor',mano:'pistola',sombrero:'galera'},c:{sombrero:'url(x)'},x:1}},{clothes:true}).nu;
 assert.deepEqual(bad,{p:{sombrero:'galera',torso:'remera',piernas:'jeans',pelo:'largo',calzado:'blancos'},c:{}});
 assert.deepEqual(B.cleanLook({g:'f',nu:{p:{vestido:'solero',torso:'remera',piernas:'jeans'}}},{clothes:true}).nu.p,{vestido:'solero',pelo:'largo',calzado:'blancos'});
 const all=B.cleanLook({g:'m',nu:{p:Object.fromEntries(Object.entries((await load())[1].CATALOGO.hombre).map(([s,l])=>[s,l[0][0]])),c:{}}},{clothes:true});
 assert.ok(JSON.stringify(all).length<1500);
 assert.match(fs.readFileSync(path.join(root,'cloudflare/src/bar.js'),'utf8'),/cleanLook\(message\.look,\{clothes:message\.v===2\}\)/);
 assert.match(fs.readFileSync(path.join(root,'bar3d/bar3d.js'),'utf8'),/\{t:'look',v:2,look\}/);
});
test('The files of the people hold every garment, and go in the app',async()=>{
 const [,C]=await load();
 for(const sex of ['hombre','mujer']){
  const b=fs.readFileSync(path.join(root,'bar3d/munecos',sex+'.glb'));assert.equal(b.readUInt32LE(0),0x46546C67);assert.equal(b.readUInt32LE(8),b.length);
  const n=b.readUInt32LE(12),J=JSON.parse(b.subarray(20,20+n)),bin=b.length-28-n,have=new Set(J.parts.map(p=>p.k));
  for(const slot in C.CATALOGO[sex])for(const [item,label,color] of C.CATALOGO[sex][slot]){assert.ok(have.has(slot+'/'+item),sex+' '+slot+' '+item);assert.ok(label);assert.match(color,/^#[0-9a-f]{6}$/i);}
  for(const p of J.parts)assert.ok(p.at+p.v*(p.r==null?17:9)+p.t*2<=bin&&p.t%3===0&&p.v<65536,p.k);
 }
 const build=fs.readFileSync(path.join(root,'scripts/build-mobile.cjs'),'utf8');assert.match(build,/bar3d\/munecos'\),path\.join\(root,'www\/bar3d\/munecos'\)/);
});
