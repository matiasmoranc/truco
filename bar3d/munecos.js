// The people of the Lobby Virtual: a man and a woman with all their clothes (bar3d/munecos/*.glb, packed by
// scripts/build-munecos.cjs). Everything someone wears becomes ONE skinned mesh with its colors in the vertices: one draw
// per person. They are moved by the poses of people.js (animate), copied to their bones. Robots, and everybody
// while the files have not arrived (or if they fail), are the ones of people.js.
import * as THREE from 'three';
import * as P0 from './people.js?v=20261223-cartas';
import {clothesOf,sexOf} from './munecos-ropa.js?v=20261223-cartas';
const {HIP_H,HEIGHTS,FACES,SKINS,HAIRS,SHIRT_COLORS,PANTS,SHOES,BAGS,TERMOS,customLooks,defaultLook,isBot,lerp,smooth,clamp01}=P0;
export const PAL={HAIRS,SHIRT_COLORS,PANTS,SHOES};
const VERSION='20261223';
// Their units → the BAR's: the hips end at the same height as always.
const S=HIP_H/.8,HANG=15;

// ---------- the files ----------
const packs={};
function open(buffer){
 const d=new DataView(buffer);if(d.getUint32(0,true)!==0x46546C67)throw new Error('munecos: not a pack');
 const n=d.getUint32(12,true),J=JSON.parse(new TextDecoder().decode(new Uint8Array(buffer,20,n))),bin=new Uint8Array(buffer,28+n),by=new Map();
 for(const p of J.parts){let l=by.get(p.k);if(!l)by.set(p.k,l=[]);l.push(p);}
 return {bones:J.bones,items:J.items,parts:by,bin};
}
// Differences and split bytes back to numbers (see pack16/pack8 in the builder).
function decode(pack,p){
 if(p.data)return p.data;const b=pack.bin,v=p.v;let o=p.at;
 const pos=new Float32Array(v*3),nor=new Int8Array(v*3),unzig=x=>(x>>>1)^-(x&1);
 for(let c=0;c<3;c++){let last=0;for(let i=0;i<v;i++){const k=c*v+i;last=(last+unzig(b[o+k]|b[o+v*3+k]<<8))<<16>>16;pos[i*3+c]=last/1e4;}}o+=v*6;
 const bytes=(out,z)=>{for(let c=0;c<z;c++){let last=0;for(let i=0;i<v;i++){last=(last+b[o++])&255;out[i*z+c]=last;}}return out;};
 bytes(nor,3);let si=null,sw=null;if(p.r==null){si=bytes(new Uint8Array(v*4),4);sw=bytes(new Uint8Array(v*4),4);}
 const idx=new Uint16Array(p.t);let top=0;for(let i=0;i<p.t;i++){const back=b[o+i]|b[o+p.t+i]<<8;idx[i]=top-back;if(!back)top++;}
 return p.data={pos,nor,si,sw,idx};
}
let ready=false;const waiting=[];
async function fetchPack(k){let error;for(let i=0;i<3;i++){try{const r=await fetch(new URL('./munecos/'+k+'.glb?v='+VERSION,import.meta.url));if(!r.ok)throw new Error(k+' '+r.status);packs[k]=open(await r.arrayBuffer());return;}catch(e){error=e;await new Promise(r=>setTimeout(r,600*(i+1)));}}throw error;}
let loading=null;
export const loadPeople=()=>loading??=Promise.all(['hombre','mujer'].map(fetchPack)).then(()=>{ready=true;for(const f of waiting.splice(0))f();return true;}).catch(e=>{console.error('munecos',e);loading=null;return false;});
export const peopleReady=()=>ready;
export const whenReady=f=>{if(ready)f();else waiting.push(f);};
// Someone drawn before the files arrived is drawn again.
export const readyKey=()=>ready?'n':'';
export const lookKey=uid=>readyKey()+P0.lookKey(uid);
export const looks=(uid,name)=>{const l=P0.looks(uid,name);return l.robot?l:{...l,raw:customLooks.get(uid)||defaultLook(uid),bot:isBot(uid,name)};};

// ---------- what is seen of what is worn (some garments hide others) ----------
function visibleParts(pack,worn){
 const I=pack.items,w={cuerpo:'base',...worn};if(w.vestido){delete w.torso;delete w.piernas;}
 // Under a hat the hair is its short version, except for a headband or a flower.
 const hair=I.pelo?.[w.pelo];if(w.sombrero&&hair?.cs&&!(I.sombrero[w.sombrero]?.pc&&!hair.vl))w.pelo=hair.cs;
 const coat=w.abrigo?pack.parts.get('abrigo/'+w.abrigo)||[]:[],coatInfo=I.abrigo?.[w.abrigo],bone=p=>pack.bones[p.b].n;
 const sleeves=coat.some(p=>bone(p)==='uarmR'),closed=coatInfo?.ce,bulk=!sleeves?9:coatInfo.se?1:2;
 const list=[],hidden=new Set();for(const slot in w)for(const p of pack.parts.get(slot+'/'+w[slot])||[]){list.push([slot,p]);for(const t of p.ta||[])hidden.add(t);}
 return list.filter(([slot,p])=>!(p.n&&hidden.has(p.n))&&!(p.cu&&w.cuello)&&!(sleeves&&(slot==='torso'||slot==='vestido')&&(/^(uarm|farm)/.test(bone(p))||p.vo))
  &&!(closed&&(slot==='torso'||slot==='vestido'||slot==='piernas')&&/^(torso|uarm|farm)/.test(bone(p)))&&!(p.bu>=bulk)&&!(p.br&&(w.torso||w.vestido)));
}

// ---------- one mesh per person ----------
const col=new THREE.Color(),LOOSE=new Set(['vestido','piernas','abrigo']);
function bake(pack,clothes,skin){
 const list=visibleParts(pack,clothes.p).map(([slot,p])=>[slot,p,decode(pack,p)]);let nv=0,ni=0;for(const [,,d] of list){nv+=d.pos.length/3;ni+=d.idx.length;}
 const pos=new Float32Array(nv*3),nor=new Int8Array(nv*4),color=new Float32Array(nv*3),si=new Uint8Array(nv*4),sw=new Uint8Array(nv*4),idx=nv>65535?new Uint32Array(ni):new Uint16Array(ni),cloth=[],cape=new Set();
 let v=0,q=0,hang=null;const bone=n=>pack.bones.findIndex(b=>b.n===n),left=bone('handL'),right=bone('handR');
 for(const [slot,p,d] of list){const n=d.pos.length/3,flip=slot==='mano'&&p.b===right?-1:1;
  // What goes in the right hand moves to the left one: the right one throws the cards and holds the drinks.
  col.set(p.m&&clothes.c[slot]||p.s&&skin||p.c);
  for(let i=0;i<n;i++){const a=(v+i)*3,b=(v+i)*4,s=i*3;pos[a]=d.pos[s]*flip;pos[a+1]=d.pos[s+1];pos[a+2]=d.pos[s+2];nor[b]=d.nor[s]*flip;nor[b+1]=d.nor[s+1];nor[b+2]=d.nor[s+2];color[a]=col.r;color[a+1]=col.g;color[a+2]=col.b;
   if(d.si){for(let j=0;j<4;j++){si[b+j]=d.si[i*4+j];sw[b+j]=d.sw[i*4+j];}if(LOOSE.has(slot)&&pos[a+1]<(slot==='abrigo'?.78:.84))cloth.push(v+i);if(p.k==='abrigo/capa')cape.add(v+i);}
   else{si[b]=p.co?HANG:flip<0?left:p.r;sw[b]=255;}}
  if(p.co){hang??={x0:9,x1:-9,y:-9,z0:9,z1:-9};for(let i=v;i<v+n;i++){hang.x0=Math.min(hang.x0,pos[i*3]);hang.x1=Math.max(hang.x1,pos[i*3]);hang.y=Math.max(hang.y,pos[i*3+1]);hang.z0=Math.min(hang.z0,pos[i*3+2]);hang.z1=Math.max(hang.z1,pos[i*3+2]);}}
  for(let i=0;i<d.idx.length;i+=3){idx[q++]=v+d.idx[i];idx[q++]=v+d.idx[i+(flip<0?2:1)];idx[q++]=v+d.idx[i+(flip<0?1:2)];}
  v+=n;}
 const g=new THREE.BufferGeometry(),B=(a,z,norm)=>new THREE.BufferAttribute(a,z,norm);
 g.setAttribute('position',B(pos,3));g.setAttribute('normal',B(nor,4,true));g.setAttribute('color',B(color,3));g.setAttribute('skinIndex',B(si,4));g.setAttribute('skinWeight',B(sw,4,true));g.setIndex(B(idx,1));
 // Skirts: while sitting the cloth lies on the thighs and hangs over the shins (the same mesh with other weights,
 // and close to the legs: a wide hem would stand open in front). A cape just hangs.
 let seated=null;
 if(cloth.length){const ap=new Float32Array(pos),ai=new Uint8Array(si),aw=new Uint8Array(sw),near=(x,r,k)=>Math.abs(x)>r?Math.sign(x)*(r+(Math.abs(x)-r)*k):x,st=(a,b,x)=>smooth(clamp01((x-a)/(b-a))),T=[bone('pelvis'),bone('thighL'),bone('thighR'),bone('shinL'),bone('shinR')];
  for(const i of cloth){if(cape.has(i)){ai.set([T[0],0,0,0],i*4);aw.set([255,0,0,0],i*4);continue;}
   const x=pos[i*3],y=pos[i*3+1],z=pos[i*3+2],l=st(-.09,.09,x),hip=st(.72,.82,y),knee=st(.46,.36,y)*st(-.05,.05,z),f=1-hip,snug=st(.8,.68,y);
   ap[i*3]=lerp(x,near(x,.18,.2),snug);ap[i*3+2]=lerp(z,near(z,.086,.4),snug);
   const w=[[T[0],hip],[T[1],f*l*(1-knee)],[T[2],f*(1-l)*(1-knee)],[T[3],f*l*knee],[T[4],f*(1-l)*knee]].sort((a,b)=>b[1]-a[1]).slice(0,4),t=w.reduce((a,b)=>a+b[1],0);
   w.forEach(([b,k],j)=>{ai[i*4+j]=b;aw[i*4+j]=Math.round(255*k/t);});}
  seated=new THREE.BufferGeometry();seated.setAttribute('position',B(ap,3));for(const k of ['normal','color'])seated.setAttribute(k,g.attributes[k]);seated.setAttribute('skinIndex',B(ai,4));seated.setAttribute('skinWeight',B(aw,4,true));seated.setIndex(g.index);}
 return {g,seated,wide:list.some(([,p])=>p.an),hang:hang&&[(hang.x0+hang.x1)/2,hang.y-.015,(hang.z0+hang.z1)/2]};
}
// The same clothes are kept ready: someone who sits down or comes back does not have to be dressed again.
const wardrobe=new Map(),KEEP=24;
function dressed(sex,clothes,skin){
 const key=sex+JSON.stringify(clothes)+skin;let w=wardrobe.get(key);if(!w){w={...bake(packs[sex],clothes,skin),refs:0};}else wardrobe.delete(key);
 wardrobe.set(key,w);w.refs++;
 if(wardrobe.size>KEEP)for(const [k,x] of wardrobe){if(wardrobe.size<=KEEP)break;if(!x.refs){x.g.dispose();x.seated?.dispose();wardrobe.delete(k);}}
 return w;
}
const material=new THREE.MeshStandardMaterial({vertexColors:true,roughness:.78,side:THREE.DoubleSide});
const REACH=new THREE.Sphere(new THREE.Vector3(0,.85,0),1.5);
const WAITER={p:{torso:'camisa',piernas:'entallado',calzado:'zapatos',cuello:'monito'},c:{torso:'#f4f1ea',piernas:'#1e1e22',cuello:'#7a2f2f'}};
const WAITER_HAIR={short:'raya',curly:'rulos',long:'largo',bun:'rodete',bald:'pelado'},WAITER_FACE={bigote:'bigote',barba:'barba'};
export function buildPerson(look,o={}){
 if(!ready||look.robot||!look.raw&&!o.waiter)return P0.buildPerson(look,o);
 const raw=look.raw||{g:'m'},sex=sexOf(raw),pack=packs[sex],skin=look.skin||SKINS[raw.s]||SKINS[0];
 const clothes=look.raw?clothesOf(raw,PAL):{p:{...WAITER.p,pelo:WAITER_HAIR[look.style]||'raya',...(look.beard||look.face?{barba:WAITER_FACE[look.face]||'barba'}:{})},c:{...WAITER.c,pelo:look.hair,barba:look.hair}};
 const w=dressed(sex,clothes,skin),height=look.raw?HEIGHTS[raw.k??2]||1:1,face=look.raw?FACES[raw.w??2]||1:1,G=()=>new THREE.Group();
 const root=G(),body=G();root.add(body);body.scale.setScalar(S*height);
 const bones=pack.bones.map(b=>{const x=new THREE.Bone();x.name=b.n;x.position.fromArray(b.p);return x;}),by=Object.fromEntries(bones.map(b=>[b.name,b]));
 pack.bones.forEach((b,i)=>(b.parent<0?body:bones[b.parent]).add(bones[i]));
 // Where each bone is at rest (no turns: only added up), for the skeleton and for a handbag, which hangs from its own.
 const rest=pack.bones.map(b=>[...b.p]);pack.bones.forEach((b,i)=>{if(b.parent>=0)for(let j=0;j<3;j++)rest[i][j]+=rest[b.parent][j];});
 const hang=new THREE.Bone(),handL=pack.bones.findIndex(b=>b.n==='handL'),at=w.hang||rest[handL];hang.position.set(at[0]-rest[handL][0],at[1]-rest[handL][1],at[2]-rest[handL][2]);by.handL.add(hang);bones.push(hang);rest.push(at);
 const mesh=new THREE.SkinnedMesh(w.g,material);mesh.castShadow=true;mesh.receiveShadow=true;mesh.boundingSphere=REACH;body.add(mesh);
 mesh.bind(new THREE.Skeleton(bones,rest.map(r=>new THREE.Matrix4().makeTranslation(-r[0],-r[1],-r[2]))),new THREE.Matrix4());
 by.head.scale.set(face,1,lerp(1,face,.5));
 // The same skeleton the poses of people.js move; afterwards it is copied to the bones.
 const limb=(a,b)=>({[a]:G(),[b]:G()}),d={hips:G(),spine:G(),neck:G(),arms:{'-1':limb('shoulder','elbow'),1:limb('shoulder','elbow')},legs:{'-1':limb('thigh','knee'),1:limb('thigh','knee')}};
 // The hand that holds a drink (the right one).
 const grip=G();grip.scale.setScalar(1/S);grip.position.y=.055;by.farmR.add(grip);d.arms[1].elbow.add=x=>{grip.add(x);return d.arms[1].elbow;};
 // Places with the measures of people.js, for what is made there: bags, headphones, the thermos, a Santa hat. (Mirrored: there the left hand was the other one.)
 const head=G(),spine=G(),bags=G();head.scale.set(-HEAD.k,HEAD.k,HEAD.k);head.position.set(0,HEAD[sex],0);by.head.add(head);spine.scale.set(-1/S,1/S,1/S);bags.scale.set(...BAGS_FIT[sex]);by.torso.add(spine,bags);
 const held=clothes.p.mano,mate=held==='mate'||held==='mateceramica',arm=held&&held!=='cartera'?{rotation:{x:0}}:null;let extras=null;
 if(look.raw&&(raw.x||raw.u||mate||sex==='hombre'&&raw.r))extras=P0.buildCarried(spine,bags,head,{bag:raw.x||'',bagColor:BAGS[raw.xc??0]||BAGS[0],phones:raw.u||'',hat:clothes.p.sombrero||'',accent:look.accent,mate:mate?'termo':'',termo:TERMOS[raw.tc??0]||TERMOS[0],ears:sex==='hombre'&&raw.r},sex==='mujer');
 root.add(P0.shadowBlob());
 let gone=false;
 return {root,body,...d,head,tails:[],height,bones:by,hang,mesh,standing:w.g,seated:w.seated,wide:w.wide,mate:arm,termo:!!arm,grip:GRIPS[sex],gripBusy:held==='cartera'?GRIPS.bag:arm&&GRIPS[sex+'Busy'],phase:Math.random()*6,t:Math.random()*10,sit:0,lean:0,side:0,look:0,sway:0,
  dispose(){if(gone)return;gone=true;w.refs--;mesh.skeleton.dispose();extras?.dispose();}};
}
// The middle of the head over its bone, and its size against the one of people.js.
// The chest here is lower and narrower: what goes around it is made smaller.
const BAGS_FIT={hombre:[-.8,.68,.72],mujer:[-.72,.68,.7]};
// How the arms go to hold the cards at the table (see GRIP in people.js), and the left one when it already holds something.
const GRIPS={hombre:[-1.07,-.87,.13,-1.45],mujer:[-1.03,-.76,.11,-1.48],hombreBusy:[-.8,.12,.2,-1.62],mujerBusy:[-.82,.12,.2,-1.6],bag:[-.1,0,.2,-.2]};
const HEAD={k:.78,hombre:.196,mujer:.2};
const turn=new THREE.Quaternion(),mine=new THREE.Quaternion();
export function animate(p,o){
 P0.animate(p,o);if(!p.bones)return;
 const b=p.bones,sit=clamp01(o.sit||0);p.mesh.geometry=p.seated&&sit>.02?p.seated:p.standing;
 b.pelvis.position.set(0,p.hips.position.y/S,p.hips.position.z/S);b.pelvis.rotation.set(0,-p.hips.rotation.y,-p.hips.rotation.z);
 b.torso.rotation.set(p.spine.rotation.x,-p.spine.rotation.y,p.spine.rotation.z);b.torso.scale.y=p.spine.scale.y;
 b.head.rotation.set(p.neck.rotation.x,-p.neck.rotation.y,0);
 // Side 1 is the hand that throws: the right one (x < 0), so its sideways angles are mirrored. A wide skirt keeps the arms a bit out.
 const out=.05+(p.wide?.12*(1-sit):0);
 for(const [side,L] of SIDES){const A=p.arms[side],l=p.legs[side];
  b['uarm'+L].rotation.set(A.shoulder.rotation.x,-A.shoulder.rotation.y,-A.shoulder.rotation.z-side*out);b['farm'+L].rotation.x=A.elbow.rotation.x;
  b['thigh'+L].rotation.set(l.thigh.rotation.x,0,-l.thigh.rotation.z);b['shin'+L].rotation.x=l.knee.rotation.x;
  b['foot'+L].rotation.x=-(l.thigh.rotation.x+l.knee.rotation.x)*(sit>0?1:.45);}
 // The handbag stays upright whatever the arm does.
 turn.identity();for(const k of ['pelvis','torso','uarmL','farmL','handL'])turn.multiply(mine.copy(b[k].quaternion));p.hang.quaternion.copy(turn.invert());
}
const SIDES=[[1,'R'],[-1,'L']];
