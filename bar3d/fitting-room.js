// The fitting room: a screen of its own over everything else, with only my doll on a round floor and the
// editor (look-editor.js) under it. Used by the BAR (my look) and the test page (probador.html).
// Nothing of the place behind shows while it is open. Cancelar gives back the look it was opened with;
// Guardar hands the new one to onSave. Below the title: stand still, walk or sit, to see how things move.
import * as THREE from 'three';
import {SEAT_H,MAX_SPEED,customLooks} from './people.js?v=20261223-cartas';
import {looks,buildPerson,animate} from './munecos.js?v=20261223-cartas';
import {mountLookEditor} from './look-editor.js?v=20261223-cartas';

const KEY='fitting-room';
// What the camera frames for each part of the body (metres, for a doll of normal height): the height of the
// middle and how much is seen above and below it.
const AREAS={full:{y:1.05,h:2.3},face:{y:1.88,h:.75},head:{y:1.9,h:.9},neck:{y:1.66,h:.95},top:{y:1.38,h:1.2},mate:{y:1.3,h:1},wrist:{y:1.08,h:.75},waist:{y:1.05,h:1.1},legs:{y:.62,h:1.35},feet:{y:.18,h:.6}};
const esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'})[c]);

// look: where it starts. Returns {close()}.
export function openFittingRoom({look:start,title='Tu muñeco',tab,onSave,onClose,saveLabel='Guardar'}){
 const root=document.createElement('div');root.className='fr';
 root.innerHTML=`<canvas class="fr-scene" aria-label="Tu muñeco"></canvas>
  <header class="fr-top"><button type="button" class="fr-btn ghost" data-close>Cancelar</button><h2>${esc(title)}</h2><button type="button" class="fr-btn" data-save>${esc(saveLabel)}</button></header>
  <div class="fr-modes" role="group" aria-label="Cómo se ve"><button type="button" data-mode="stand" aria-pressed="true">Parado</button><button type="button" data-mode="walk" aria-pressed="false">Caminando</button><button type="button" data-mode="sit" aria-pressed="false">Sentado</button></div>
  <section class="fr-sheet"></section>`;
 document.body.appendChild(root);document.body.classList.add('fr-open');
 const $=s=>root.querySelector(s),canvas=$('.fr-scene'),sheetEl=$('.fr-sheet');

 const renderer=new THREE.WebGLRenderer({canvas,antialias:true});
 renderer.setPixelRatio(Math.min(2,devicePixelRatio));renderer.shadowMap.enabled=true;renderer.outputColorSpace=THREE.SRGBColorSpace;
 renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.05;
 const scene=new THREE.Scene();scene.background=new THREE.Color('#1b2f25');scene.fog=new THREE.Fog('#1b2f25',9,20);
 const camera=new THREE.PerspectiveCamera(32,1,.05,60);
 scene.add(new THREE.HemisphereLight('#fff3dc','#2a3a30',1.25));
 const key=new THREE.DirectionalLight('#fff1d6',2.2);key.position.set(2.5,5,4);key.castShadow=true;key.shadow.mapSize.set(1024,1024);
 key.shadow.bias=-.0004;key.shadow.normalBias=.03;Object.assign(key.shadow.camera,{left:-2,right:2,top:3,bottom:-1,near:.5,far:15});scene.add(key);
 const rim=new THREE.DirectionalLight('#9fd6ff',.7);rim.position.set(-3,3,-4);scene.add(rim);
 // A round wooden floor with a gold edge, and behind it a curtain like in a changing room.
 const own=[];const keep=o=>{own.push(o);return o;};
 const floor=new THREE.Mesh(keep(new THREE.CircleGeometry(1.6,64)),keep(new THREE.MeshStandardMaterial({color:'#6b4a2e',roughness:.85})));floor.rotation.x=-Math.PI/2;floor.receiveShadow=true;scene.add(floor);
 const edge=new THREE.Mesh(keep(new THREE.RingGeometry(1.55,1.6,64)),keep(new THREE.MeshBasicMaterial({color:'#f3cf73'})));edge.rotation.x=-Math.PI/2;edge.position.y=.002;scene.add(edge);
 const curtain=new THREE.Mesh(keep(new THREE.CylinderGeometry(3.2,3.2,4.2,64,1,true,Math.PI*.62,Math.PI*.76)),keep(new THREE.MeshStandardMaterial({color:'#5a1f22',roughness:.95,side:THREE.BackSide})));
 curtain.position.y=2.1;scene.add(curtain);
 // A chair, for "Sentado".
 const wood=keep(new THREE.MeshStandardMaterial({color:'#4a2f1c',roughness:.7})),chair=new THREE.Group(),boxGeo=keep(new THREE.BoxGeometry(1,1,1));
 const box=(w,h,d,x,y,z)=>{const m=new THREE.Mesh(boxGeo,wood);m.scale.set(w,h,d);m.position.set(x,y,z);m.castShadow=true;chair.add(m);};
 box(.6,.07,.58,0,SEAT_H,0);box(.6,.7,.07,0,SEAT_H+.36,-.28);for(const [x,z] of [[-.25,-.24],[.25,-.24],[-.25,.24],[.25,.24]])box(.06,SEAT_H,.06,x,SEAT_H/2,z);
 chair.position.z=-.06;chair.visible=false;scene.add(chair);

 let person=null,built='';
 function rebuild(){const k=JSON.stringify(customLooks.get(KEY));if(k===built)return;built=k;
  if(person){scene.remove(person.root);person.dispose();}person=buildPerson(looks(KEY,'Yo'));scene.add(person.root);}
 customLooks.set(KEY,{...start});rebuild();

 // The camera: in front of the doll, framing the part being changed in the space between the title and the sheet.
 const view={area:'full',yaw:0,yawTo:null,y:1.05,h:2.3,zoom:1};
 let W=1,H=1;
 const resize=()=>{W=innerWidth;H=innerHeight;renderer.setSize(W,H,false);camera.aspect=W/H;camera.updateProjectionMatrix();};
 addEventListener('resize',resize);resize();
 let mode='stand',sit=0;
 function place(dt){
  const top=$('.fr-modes').getBoundingClientRect().bottom+6,bottom=Math.min(H,sheetEl.getBoundingClientRect().top)-6;
  const free=Math.max(120,bottom-top),center=(top+bottom)/2,tan=Math.tan(THREE.MathUtils.degToRad(camera.fov/2));
  camera.setViewOffset(W,H,0,H/2-center,W,H);
  const want=AREAS[view.area]||AREAS.full,k=Math.min(1,dt*6),scale=person?.height||1,low=view.area==='full'&&mode==='sit'?.62:1;
  view.y+=(want.y*scale*low-view.y)*k;view.h+=(want.h*scale-view.h)*k;
  if(view.yawTo!=null){let d=view.yawTo-view.yaw;d=Math.atan2(Math.sin(d),Math.cos(d));view.yaw+=d*Math.min(1,dt*5);if(Math.abs(d)<.003)view.yawTo=null;}
  const dist=Math.min(12,Math.max(.9,view.h*H/(2*tan*free*.92)/view.zoom)),pitch=view.area==='feet'?.3:.1,h=Math.cos(pitch)*dist;
  camera.position.set(Math.sin(view.yaw)*h,view.y+Math.sin(pitch)*dist,Math.cos(view.yaw)*h);camera.lookAt(0,view.y,0);
 }
 // Drag to turn the doll around; pinch or wheel to zoom.
 const pts=new Map();
 canvas.addEventListener('pointerdown',e=>{canvas.setPointerCapture(e.pointerId);pts.set(e.pointerId,{x:e.clientX,y:e.clientY});});
 canvas.addEventListener('pointermove',e=>{const p=pts.get(e.pointerId);if(!p)return;
  if(pts.size===2){const [a,b]=[...pts.values()],d0=Math.hypot(a.x-b.x,a.y-b.y);p.x=e.clientX;p.y=e.clientY;const [c,f]=[...pts.values()],d1=Math.hypot(c.x-f.x,c.y-f.y);
   view.zoom=Math.min(3,Math.max(.6,view.zoom*d1/Math.max(1,d0)));return;}
  view.yawTo=null;view.yaw-=(e.clientX-p.x)*.011;p.x=e.clientX;p.y=e.clientY;});
 const up=e=>pts.delete(e.pointerId);canvas.addEventListener('pointerup',up);canvas.addEventListener('pointercancel',up);
 canvas.addEventListener('wheel',e=>{e.preventDefault();view.zoom=Math.min(3,Math.max(.6,view.zoom*(e.deltaY<0?1.1:.9)));},{passive:false});
 root.querySelectorAll('[data-mode]').forEach(b=>b.onclick=()=>{mode=b.dataset.mode;root.querySelectorAll('[data-mode]').forEach(x=>x.setAttribute('aria-pressed',String(x===b)));chair.visible=mode==='sit';});

 const editor=mountLookEditor(sheetEl,{look:start,tab,turnHost:root,
  onChange:l=>{customLooks.set(KEY,l);rebuild();},
  onFocus:f=>{view.area=f.area;view.zoom=1;view.yawTo=f.yaw||0;},
  onTurn:dir=>{view.yawTo=(view.yawTo??view.yaw)+dir*Math.PI/2;}});
 $('[data-save]').onclick=()=>{const l=editor.look,t=editor.tab;close();onSave?.(l,t);};
 $('[data-close]').onclick=()=>{const t=editor.tab;close();onClose?.(t);};

 let alive=true,last=performance.now();
 function frame(now){if(!alive)return;
  const dt=Math.min(.05,(now-last)/1000);last=now;
  if(!globalThis.fittingPause){
   if(person){sit+=((mode==='sit'?1:0)-sit)*Math.min(1,dt*3);person.root.position.z=sit*-.06;
    animate(person,{speed:mode==='walk'?MAX_SPEED*.55:0,sit,dt,now});}
   place(dt);renderer.render(scene,camera);}
  requestAnimationFrame(frame);}
 requestAnimationFrame(frame);
 // For checking: jump the camera to where it is going and draw once.
 function snap(){const want=AREAS[view.area]||AREAS.full,scale=person?.height||1;view.y=want.y*scale*(view.area==='full'&&mode==='sit'?.62:1);view.h=want.h*scale;if(view.yawTo!=null){view.yaw=view.yawTo;view.yawTo=null;}
  if(person){sit=mode==='sit'?1:0;animate(person,{speed:mode==='walk'?MAX_SPEED*.55:0,sit,dt:.016,now:performance.now()});}place(1);renderer.render(scene,camera);}
 function close(){if(!alive)return;alive=false;editor.close();removeEventListener('resize',resize);
  if(person){scene.remove(person.root);person.dispose();}customLooks.delete(KEY);
  for(const o of own)o.dispose();renderer.dispose();renderer.forceContextLoss?.();root.remove();document.body.classList.remove('fr-open');}
 globalThis.fittingRoom={view,snap,get person(){return person;},editor,close};
 return {close};
}
