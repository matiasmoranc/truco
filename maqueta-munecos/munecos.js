// Prototype: the new characters (hombre.glb, mujer.glb) moved by the same poses as today's people (bar3d/people.js animate).
// Each person's visible clothes become ONE skinned mesh with vertex colors: one draw call per person.
import * as THREE from 'three';
import {Personaje} from './personaje.js';
import {animate as pose,HIP_H} from '../bar3d/people.js?original';
export const BONES=['pelvis','torso','head','uarmR','farmR','handR','thighR','shinR','footR','uarmL','farmL','handL','thighL','shinL','footL'];
// New units → the BAR's: the hips end at the same height as today's.
export const S=HIP_H/.8;
const base={};
export async function load(){await Promise.all(['hombre','mujer'].map(async k=>{const p=await Personaje.cargar(new URL('./'+k+'.glb',import.meta.url).href);p.objeto.updateMatrixWorld(true);base[k]=p;}));return base;}
const material=new THREE.MeshStandardMaterial({vertexColors:true,roughness:.75,side:THREE.DoubleSide});
const v=new THREE.Vector3(),n=new THREE.Vector3(),n2=new THREE.Vector3(),sum=new THREE.Vector3(),bm=new THREE.Matrix4(),m3=new THREE.Matrix3();
// look: {quien, puesto:{slot:item}, colores:{slot:'#rrggbb'}, piel, alto}
export function bakeLook(look){
 const p=base[look.quien];p.importar({puesto:{cuerpo:'base',...look.puesto},colores:look.colores||{}});p.objeto.updateMatrixWorld(true);
 const pos=[],nor=[],col=[],si=[],sw=[],idx=[],cloth=[],skinBase=p.quien==='hombre'?'#d9a26c':'#e0aa7c',skin=look.piel&&new THREE.Color(look.piel);
 for(const slot in p.catalogo)for(const item in p.catalogo[slot])for(const node of p.catalogo[slot][item].mallas){if(!node.visible)continue;
  // What goes in the right hand moves to the left one: the right one throws the cards and holds the drinks.
  const mirror=slot==='mano'&&node.userData.bone==='handR';
  node.traverse(m=>{if(!m.isMesh)return;
   const g=m.geometry,P=g.attributes.position,N=g.attributes.normal,start=pos.length/3,c=node.userData.color===skinBase&&skin?skin:m.material.color;
   const SI=g.attributes.skinIndex,SW=g.attributes.skinWeight,skinned=m.isSkinnedMesh&&SI,names=skinned&&m.skeleton.bones.map(b=>BONES.indexOf(b.name));
   if(skinned)m.skeleton.update();m3.getNormalMatrix(m.matrixWorld);
   const rigid=BONES.indexOf(mirror?'handL':node.userData.bone);
   for(let i=0;i<P.count;i++){v.fromBufferAttribute(P,i);if(N)n.fromBufferAttribute(N,i);else n.set(0,1,0);
    if(skinned){n2.copy(v).add(n.clone().multiplyScalar(.001));m.applyBoneTransform(i,v);m.applyBoneTransform(i,n2);v.applyMatrix4(m.matrixWorld);n2.applyMatrix4(m.matrixWorld);n.copy(n2.sub(v)).normalize();
     const w=[SW.getX(i),SW.getY(i),SW.getZ(i),SW.getW(i)],t=w.reduce((a,b)=>a+b,0)||1;si.push(...[SI.getX(i),SI.getY(i),SI.getZ(i),SI.getW(i)].map(k=>Math.max(0,names[k]??0)));sw.push(...w.map(x=>x/t));}
    else{v.applyMatrix4(m.matrixWorld);n.applyMatrix3(m3).normalize();si.push(Math.max(0,rigid),0,0,0);sw.push(1,0,0,0);}
    if(mirror){v.x*=-1;n.x*=-1;}
    pos.push(v.x,v.y,v.z);nor.push(n.x,n.y,n.z);col.push(c.r,c.g,c.b);}
   if(skinned&&(slot==='vestido'||slot==='piernas'))for(let i=start;i<start+P.count;i++)if(pos[i*3+1]<.84)cloth.push(i);
   const I=g.index,cnt=I?I.count:P.count;for(let i=0;i<cnt;i+=3){const a=I?I.getX(i):i,b=I?I.getX(i+1):i+1,d=I?I.getX(i+2):i+2;mirror?idx.push(start+a,start+d,start+b):idx.push(start+a,start+b,start+d);}
  });}
 const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));g.setAttribute('normal',new THREE.Float32BufferAttribute(nor,3));g.setAttribute('color',new THREE.Float32BufferAttribute(col,3));
 g.setAttribute('skinIndex',new THREE.Uint16BufferAttribute(si,4));g.setAttribute('skinWeight',new THREE.Float32BufferAttribute(sw,4));g.setIndex(idx);
 // Skirts: while sitting the cloth lies on the thighs and hangs over the shins (a second set of weights, see animate).
 if(cloth.length){const ai=new Uint16Array(si),aw=new Float32Array(sw),st=(a,b,x)=>{const t=Math.max(0,Math.min(1,(x-a)/(b-a)));return t*t*(3-2*t);};
  for(const i of cloth){const x=pos[i*3],y=pos[i*3+1],z=pos[i*3+2],left=st(-.09,.09,x),hip=st(.72,.82,y),knee=st(.46,.36,y)*st(-.05,.05,z);
   const w=[[0,hip],[12,(1-hip)*left*(1-knee)],[6,(1-hip)*(1-left)*(1-knee)],[13,(1-hip)*left*knee],[7,(1-hip)*(1-left)*knee]].sort((a,b)=>b[1]-a[1]).slice(0,4),t=w.reduce((a,b)=>a+b[1],0);
   w.forEach(([b,k],j)=>{ai[i*4+j]=b;aw[i*4+j]=k/t;});}
  g.setAttribute('sitIndex',new THREE.BufferAttribute(ai,4));g.setAttribute('sitWeight',new THREE.BufferAttribute(aw,4));}
 return g;
}
// The light version for a full room: vertices closer than `cell` (meters) with the same color, side and bone become one.
export function lighten(g,cell){
 const P=g.attributes.position,N=g.attributes.normal,C=g.attributes.color,SI=g.attributes.skinIndex,map=new Map(),rep=new Uint32Array(P.count);
 for(let i=0;i<P.count;i++){const head=SI.getX(i)===2,c=head?cell*.6:cell,ax=Math.abs(N.getX(i)),ay=Math.abs(N.getY(i)),az=Math.abs(N.getZ(i)),side=ax>ay&&ax>az?(N.getX(i)>0?0:1):ay>az?(N.getY(i)>0?2:3):(N.getZ(i)>0?4:5);
  const k=Math.round(P.getX(i)/c)+'|'+Math.round(P.getY(i)/c)+'|'+Math.round(P.getZ(i)/c)+'|'+side+'|'+Math.round(C.getX(i)*99)+'|'+Math.round(C.getY(i)*99)+'|'+Math.round(C.getZ(i)*99)+'|'+SI.getX(i);
  let r=map.get(k);if(r===undefined)map.set(k,r=i);rep[i]=r;}
 const idx=[],seen=new Set(),used=new Map(),I=g.index;for(let i=0;i<I.count;i+=3){const a=rep[I.getX(i)],b=rep[I.getX(i+1)],c=rep[I.getX(i+2)];if(a===b||b===c||a===c)continue;const k=[a,b,c].sort((x,y)=>x-y).join();if(seen.has(k))continue;seen.add(k);for(const v of [a,b,c]){if(!used.has(v))used.set(v,used.size);idx.push(used.get(v));}}
 const out=new THREE.BufferGeometry(),from=[...used.keys()];for(const name in g.attributes){const A=g.attributes[name],z=A.itemSize,arr=new A.array.constructor(from.length*z);from.forEach((v,i)=>{for(let j=0;j<z;j++)arr[i*z+j]=A.array[v*z+j];});out.setAttribute(name,new THREE.BufferAttribute(arr,z));}
 out.setIndex(idx);return out;
}
export function buildPerson(look,{cell=0}={}){
 const src=base[look.quien],g=cell?lighten(bakeLook(look),cell):bakeLook(look),height=look.alto||1;
 const root=new THREE.Group(),body=new THREE.Group();root.add(body);body.scale.setScalar(S*height);
 const bones=BONES.map(name=>{const b=new THREE.Bone();b.name=name;b.position.copy(src.huesos[name].position);return b;}),by=Object.fromEntries(bones.map(b=>[b.name,b]));
 for(const b of bones){const parent=by[src.huesos[b.name].parent?.name];if(parent)parent.add(b);else body.add(b);}
 body.updateWorldMatrix(true,true);const inv=body.matrixWorld.clone().invert(),inverses=bones.map(b=>new THREE.Matrix4().multiplyMatrices(inv,b.matrixWorld).invert());
 const walkW=[g.attributes.skinIndex,g.attributes.skinWeight],sitW=g.attributes.sitIndex?[g.attributes.sitIndex,g.attributes.sitWeight]:null;g.deleteAttribute('sitIndex');g.deleteAttribute('sitWeight');
 const cloth=sitW&&(sit=>{const w=sit?sitW:walkW;if(g.attributes.skinIndex!==w[0]){g.setAttribute('skinIndex',w[0]);g.setAttribute('skinWeight',w[1]);}});
 const mesh=new THREE.SkinnedMesh(g,material);mesh.castShadow=true;mesh.receiveShadow=true;mesh.frustumCulled=false;body.add(mesh);mesh.bind(new THREE.Skeleton(bones,inverses),new THREE.Matrix4());
 // The same skeleton today's poses move; afterwards it is copied to the bones.
 const G=()=>new THREE.Group(),limb=(a,b)=>({[a]:G(),[b]:G()}),d={hips:G(),spine:G(),neck:G(),arms:{'-1':limb('shoulder','elbow'),1:limb('shoulder','elbow')},legs:{'-1':limb('thigh','knee'),1:limb('thigh','knee')}};
 // The hand that holds a drink (the right one).
 const grip=G();grip.scale.setScalar(1/S);grip.position.y=.055;by.farmR.add(grip);d.arms[1].elbow.add=o=>{grip.add(o);return d.arms[1].elbow;};
 const held=look.puesto.mano,mate=held&&held!=='cartera'?{rotation:{x:0}}:null;
 return {root,body,...d,tails:[],height,bones:by,mesh,cloth,mate,termo:held==='termo'||!!mate,phase:Math.random()*6,t:Math.random()*10,sit:0,lean:0,side:0,look:0,sway:0,dispose:()=>g.dispose()};
}
export function animate(p,o){
 pose(p,o);p.cloth?.((o.sit||0)>.02);const b=p.bones,sit=Math.max(0,Math.min(1,o.sit||0)),stand=1-sit;
 b.pelvis.position.set(0,p.hips.position.y/S,p.hips.position.z/S);b.pelvis.rotation.set(0,-p.hips.rotation.y,-p.hips.rotation.z);
 b.torso.rotation.set(p.spine.rotation.x,-p.spine.rotation.y,p.spine.rotation.z);b.torso.scale.y=p.spine.scale.y;
 b.head.rotation.set(p.neck.rotation.x,-p.neck.rotation.y,0);
 // Side 1 is the hand that throws: the right one (x < 0), so its sideways angles are mirrored.
 for(const [side,L] of [[1,'R'],[-1,'L']]){const A=p.arms[side],l=p.legs[side];
  b['uarm'+L].rotation.set(A.shoulder.rotation.x,0,-A.shoulder.rotation.z-side*.05);b['farm'+L].rotation.x=A.elbow.rotation.x;
  b['thigh'+L].rotation.set(l.thigh.rotation.x,0,-l.thigh.rotation.z);b['shin'+L].rotation.x=l.knee.rotation.x;
  b['foot'+L].rotation.x=-(l.thigh.rotation.x+l.knee.rotation.x)*(sit>0?1:.45);}
}
