// Decorations of the BAR, turned on for everyone by the administrator (admin → Lobby Virtual; barDecor in the
// database; the list with names is decor-list.js). Built with simple shapes; made only when turned on, and taken
// away when turned off. Each phone moves its own cat and confetti: they are not the same for everyone.
import * as THREE from 'three';
import {U,SEAT_H} from './people.js?v=20261128-cambiador1';

const W=1600,COUNTER_TOP=1.37,COUNTER_BACK=120*U,COUNTER_FRONT=184*U,STOOLS=14,STOOL_Y=222;
const P=(x,y,h=0)=>new THREE.Vector3(x*U,h,y*U);
const mat=(color,o={})=>new THREE.MeshStandardMaterial({color,roughness:.6,...o});
const glow=(color,o={})=>new THREE.MeshBasicMaterial({color,toneMapped:false,...o});
function mesh(geometry,material,x=0,y=0,z=0){const m=new THREE.Mesh(geometry,material);m.position.set(x,y,z);m.castShadow=true;return m;}
const boxM=(w,h,d,m,x,y,z)=>mesh(new THREE.BoxGeometry(w,h,d),m,x,y,z);
function texture(w,h,draw){const c=document.createElement('canvas');c.width=w;c.height=h;draw(c.getContext('2d'),w,h);const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;t.anisotropy=4;return t;}
const plane=(w,h,map,o={})=>new THREE.Mesh(new THREE.PlaneGeometry(w,h),new THREE.MeshBasicMaterial({map,transparent:true,side:THREE.DoubleSide,toneMapped:false,...o}));
// Text on a sign: lines of [text,size,color].
function sign(w,h,bg,lines,{border='#f3cf73'}={}){
 return texture(w,h,(g)=>{g.fillStyle=bg;g.fillRect(0,0,w,h);if(border){g.strokeStyle=border;g.lineWidth=Math.max(6,w/80);g.strokeRect(10,10,w-20,h-20);}
  g.textAlign='center';g.textBaseline='middle';const total=lines.reduce((s,l)=>s+l[1]*1.25,0);let y=h/2-total/2;
  for(const [t,size,color] of lines){y+=size*.625;g.fillStyle=color;g.font=`800 ${size}px "DM Sans",sans-serif`;g.fillText(t,w/2,y);y+=size*.625;}});
}
// A string of little flags or bulbs between two points, hanging in a curve.
function swag(a,b,n,make,sag=.5){const g=new THREE.Group();for(let i=0;i<=n;i++){const k=i/n,p=a.clone().lerp(b,k);p.y-=Math.sin(k*Math.PI)*sag;const o=make(i);o.position.copy(p);g.add(o);}return g;}
const flagGeo=new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(-.12,0,0),new THREE.Vector3(.12,0,0),new THREE.Vector3(0,-.28,0)]);flagGeo.computeVertexNormals();
// A Santa hat for a head: red cone bent a little, white band and pompom.
function santaHat(){
 const g=new THREE.Group(),red=mat('#c8102e',{roughness:.8}),white=mat('#f6f3ea',{roughness:1});
 const cone=mesh(new THREE.ConeGeometry(.12,.3,18),red,0,.2,-.02);cone.rotation.x=-.35;g.add(cone);
 const band=mesh(new THREE.TorusGeometry(.12,.035,10,24),white,0,.06,0);band.rotation.x=Math.PI/2;g.add(band);
 g.add(mesh(new THREE.SphereGeometry(.045,10,8),white,0,.34,-.11));
 g.position.set(0,.16,-.01);g.scale.setScalar(1.35);return g;
}

// ---------- the decorations ----------
// Each: id, name, group (for the panel), where (to find it), build(ctx) -> Object3D with optional tick(now,dt) and dispose().
const ITEMS=[
 // Fechas especiales
 {id:'navidad',group:'Fechas especiales',name:'Navidad',where:'arbolito al fondo de la barra, guirnalda en la barra y gorros en los mozos',build(ctx){
  const g=new THREE.Group(),green=mat('#1f6b3a',{roughness:.8});
  const tree=new THREE.Group();tree.position.copy(P(1480,110));
  tree.add(mesh(new THREE.CylinderGeometry(.08,.1,.4,8),mat('#5a3820'),0,.2,0));
  [[.9,1.1,.9],[.72,.95,1.55],[.52,.8,2.15]].forEach(([r,h,y])=>tree.add(mesh(new THREE.ConeGeometry(r,h,14),green,0,y,0)));
  tree.add(mesh(new THREE.OctahedronGeometry(.16),glow('#ffd84a'),0,2.68,0));
  const bulbs=[];const colors=['#ff4a4a','#ffd84a','#4ab0ff','#7dff7a','#ff7ae0'];
  for(let i=0;i<34;i++){const t=i/34,y=.55+t*1.9,r=.95-t*.75,a=i*2.4;const b=mesh(new THREE.SphereGeometry(.045,8,6),glow(colors[i%5]),Math.cos(a)*r,y,Math.sin(a)*r);bulbs.push(b);tree.add(b);}
  g.add(tree);
  g.add(swag(P(40,192,1.18),P(1360,192,1.18),60,i=>{const b=mesh(new THREE.SphereGeometry(.05,8,6),glow(colors[i%5]));bulbs.push(b);return b;},.18));
  // The staff wear a Santa hat while this is on (waiters come and go: each new one gets it too).
  const hats=new Map();
  g.tick=now=>{bulbs.forEach((b,i)=>{b.visible=Math.sin(now/300+i*1.7)>-.3;});
   for(const p of ctx.staff())if(!hats.has(p)){const h=santaHat();p.head.add(h);hats.set(p,h);}
   for(const p of [...hats.keys()])if(!p.root.parent)hats.delete(p);};
  g.dispose=()=>{for(const [p,h] of hats)p.head.remove(h);hats.clear();};
  return g;}},
 {id:'findeano',group:'Fechas especiales',name:'Fin de año',where:'cartel «Feliz 2027» sobre las mesas, serpentinas y fuegos artificiales',build(){
  const g=new THREE.Group();
  const banner=plane(5,1.1,sign(1024,224,'#101a33',[['¡FELIZ 2027!',120,'#ffd84a']],{border:'#ffd84a'}));banner.position.copy(P(800,420,4.1));g.add(banner);
  const colors=['#ff4a4a','#ffd84a','#4ab0ff','#7dff7a','#ff7ae0','#ffffff'];
  for(let k=0;k<6;k++)g.add(swag(P(100+k*260,330,4.6),P(230+k*260,900,4.6),24,i=>mesh(new THREE.BoxGeometry(.18,.02,.05),glow(colors[(i+k)%6])),.9));
  // Fireworks: bursts of sparks high over the room, one after another.
  const sparkGeo=new THREE.SphereGeometry(.05,6,4),bursts=[];
  for(let b=0;b<3;b++){const burst=new THREE.Group(),sparks=[];for(let i=0;i<40;i++){const s=new THREE.Mesh(sparkGeo,glow(colors[(b*2+i)%6],{transparent:true}));s.userData.v=new THREE.Vector3().randomDirection();sparks.push(s);burst.add(s);}burst.userData={sparks,start:-1e9};bursts.push(burst);g.add(burst);}
  g.tick=now=>{bursts.forEach((burst,b)=>{const d=burst.userData;let k=(now-d.start)/1600;
   if(k>1.4){d.start=now+b*500;burst.position.copy(P(250+Math.random()*1100,500+Math.random()*900,4.3+Math.random()*.6));k=0;}
   for(const s of d.sparks){const r=Math.max(0,k)*1.6;s.position.copy(s.userData.v).multiplyScalar(r);s.position.y-=k*k*.6;s.material.opacity=Math.max(0,1-k);s.visible=k>=0&&k<1;}});};
  return g;}},
 {id:'carnaval',group:'Fechas especiales',name:'Carnaval',where:'banderines de colores sobre todo el bar',build(){
  const g=new THREE.Group(),colors=['#e63946','#f4a261','#2a9d8f','#e9c46a','#8338ec','#3a86ff'];
  for(let k=0;k<5;k++)g.add(swag(P(60,500+k*380,4.3),P(1560,560+k*380,4.3),40,i=>new THREE.Mesh(flagGeo,new THREE.MeshStandardMaterial({color:colors[(i+k)%6],side:THREE.DoubleSide})),.7));
  return g;}},
 {id:'nostalgia',group:'Fechas especiales',name:'Noche de la Nostalgia',where:'bola de espejos en el medio y luces de colores en el piso',build(){
  const g=new THREE.Group();
  const ball=mesh(new THREE.IcosahedronGeometry(.45,2),new THREE.MeshStandardMaterial({color:'#e8e8f0',metalness:.35,roughness:.2,emissive:'#6a6a7a',flatShading:true}));ball.position.copy(P(800,1100,4.2));
  g.add(ball,boxM(.02,.6,.02,mat('#222'),ball.position.x,4.75,ball.position.z));
  const spot=texture(128,128,(c)=>{const r=c.createRadialGradient(64,64,0,64,64,64);r.addColorStop(0,'rgba(255,255,255,.9)');r.addColorStop(1,'rgba(255,255,255,0)');c.fillStyle=r;c.fillRect(0,0,128,128);});
  const pools=['#ff3cac','#2bd2ff','#fffb7d','#7dff7a','#b967ff'].map(c=>{const m=new THREE.Mesh(new THREE.PlaneGeometry(3,3),new THREE.MeshBasicMaterial({map:spot,color:c,transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,opacity:.55}));m.rotation.x=-Math.PI/2;m.position.y=.02;g.add(m);return m;});
  g.tick=now=>{ball.rotation.y=now/1500;pools.forEach((m,i)=>{const a=now/2200+i*1.26,r=5+Math.sin(now/1700+i)*3;m.position.x=800*U+Math.cos(a)*r;m.position.z=1100*U+Math.sin(a)*r*1.4;});};
  return g;}},
 {id:'uruguay',group:'Fechas especiales',name:'Partido de Uruguay',where:'banderas celestes colgando y un cartel con el resultado',build(){
  const g=new THREE.Group();
  const flag=texture(512,340,(c,w,h)=>{c.fillStyle='#fff';c.fillRect(0,0,w,h);c.fillStyle='#3d7cc9';for(let i=1;i<9;i+=2)c.fillRect(0,i*h/9,w,h/9);c.fillStyle='#fff';c.fillRect(0,0,w*.38,h*5/9);c.fillStyle='#f2b705';c.beginPath();c.arc(w*.19,h*5/18,h*.17,0,Math.PI*2);c.fill();for(let i=0;i<16;i++){const a=i*Math.PI/8;c.beginPath();c.moveTo(w*.19+Math.cos(a)*h*.15,h*5/18+Math.sin(a)*h*.15);c.lineTo(w*.19+Math.cos(a+.1)*h*.24,h*5/18+Math.sin(a+.1)*h*.24);c.lineTo(w*.19+Math.cos(a+.2)*h*.15,h*5/18+Math.sin(a+.2)*h*.15);c.fill();}});
  for(const x of [200,560,1040,1400]){const f=plane(1.5,1,flag);f.position.copy(P(x,700,3.9));g.add(f,boxM(1.7,.04,.04,mat('#5a3820'),f.position.x,4.42,f.position.z));}
  const board=plane(3.4,1.2,sign(800,280,'#0f2a4a',[['URUGUAY 2 – 1 BRASIL',78,'#ffffff'],['Copa América · minuto 78',40,'#9fd0ff']],{border:'#6fb7ff'}));board.position.copy(P(800,300,3.6));g.add(board);
  return g;}},
 // Ambiente del bar
 {id:'pizarra',group:'Ambiente del bar',name:'Pizarra del día',where:'pizarra parada junto a la puerta, mirando al bar',build(){
  // A sidewalk chalkboard: a wooden frame on two legs, the board facing the room.
  const g=new THREE.Group();g.position.copy(P(1440,300));g.rotation.y=-.35;
  const wood=mat('#7a5230',{roughness:.7}),board=1.1,tall=.85;
  for(const s of [-1,1]){g.add(boxM(.07,1.75,.07,wood,s*(board/2+.04),.87,0));const back=boxM(.06,1.7,.06,wood,s*(board/2+.04),.85,-.35);back.rotation.x=.22;g.add(back);}
  g.add(boxM(board+.16,.08,.08,wood,0,1.75,0),boxM(board+.16,.08,.08,wood,0,1.75-tall-.08,0),boxM(board+.16,.05,.12,wood,0,.85,.02));
  const chalk=texture(640,500,(c,w,h)=>{c.fillStyle='#22312a';c.fillRect(0,0,w,h);
   c.globalAlpha=.08;c.fillStyle='#fff';for(let i=0;i<40;i++){c.beginPath();c.ellipse(Math.random()*w,Math.random()*h,60,14,Math.random()*3,0,7);c.fill();}c.globalAlpha=1;
   c.fillStyle='#f4f1e6';c.textAlign='center';c.font='700 64px "Segoe Print","Comic Sans MS",cursive';c.fillText('Hoy',w/2,92);
   c.strokeStyle='#f3cf73';c.lineWidth=4;c.beginPath();c.moveTo(w*.3,118);c.lineTo(w*.7,118);c.stroke();
   c.font='600 44px "Segoe Print","Comic Sans MS",cursive';c.fillStyle='#f4f1e6';c.fillText('Torneo a las 21 h',w/2,205);
   c.fillStyle='#ffd0a0';c.fillText('Chivito + refresco',w/2,290);c.fillStyle='#bfe8c8';c.fillText('¡Bienvenidos!',w/2,385);});
  const face=new THREE.Mesh(new THREE.PlaneGeometry(board,tall),new THREE.MeshBasicMaterial({map:chalk,toneMapped:false}));face.position.set(0,1.75-tall/2-.04,.045);g.add(face);
  return g;}},
 {id:'lluvia',group:'Ambiente del bar',name:'Lluvia en las ventanas',where:'ventanas a la derecha con lluvia (sin sonido en la muestra)',build(){
  const g=new THREE.Group(),frame=mat('#3a2412');
  const sky=texture(256,256,(c)=>{const h=(new Date(Date.now()-3*3600000)).getUTCHours(),night=h<6||h>=20,grad=c.createLinearGradient(0,0,0,256);grad.addColorStop(0,night?'#0b1020':'#55606e');grad.addColorStop(1,night?'#1a2030':'#8a949e');c.fillStyle=grad;c.fillRect(0,0,256,256);});
  const drops=texture(128,256,(c,w,h)=>{c.clearRect(0,0,w,h);c.strokeStyle='rgba(200,220,255,.75)';c.lineWidth=2;for(let i=0;i<60;i++){const x=Math.random()*w,y=Math.random()*h;c.beginPath();c.moveTo(x,y);c.lineTo(x-3,y+18);c.stroke();}});
  drops.wrapS=drops.wrapT=THREE.RepeatWrapping;
  for(const y of [700,1150,1600]){const w=new THREE.Group();w.position.copy(P(W-4,y));w.rotation.y=-Math.PI/2;
   const pane=new THREE.Mesh(new THREE.PlaneGeometry(2.2,1.6),new THREE.MeshBasicMaterial({map:sky,toneMapped:false}));pane.position.y=2.4;w.add(pane);
   const d=new THREE.Mesh(new THREE.PlaneGeometry(2.2,1.6),new THREE.MeshBasicMaterial({map:drops,transparent:true,toneMapped:false}));d.position.set(0,2.4,.01);w.add(d);
   w.add(boxM(2.4,.1,.12,frame,0,1.55,0),boxM(2.4,.1,.12,frame,0,3.25,0),boxM(.1,1.8,.12,frame,-1.15,2.4,0),boxM(.1,1.8,.12,frame,1.15,2.4,0),boxM(.06,1.6,.08,frame,0,2.4,0),boxM(2.2,.06,.08,frame,0,2.4,0));
   g.add(w);}
  // The drops run down the glass: moving the texture's window up its picture makes them fall on screen.
  g.tick=now=>{drops.offset.y=(now/700)%1;};
  return g;}},
 {id:'gato',group:'Ambiente del bar',name:'Gato del bar',where:'camina por el bar y por la barra, y se sienta en los bancos libres',build(ctx){return cat(ctx);}},
 // Cosas uruguayas
 {id:'vitrina',group:'Cosas uruguayas',name:'Vitrina con chivitos y alfajores',where:'sobre la barra',build(){
  const g=new THREE.Group();g.position.set(520*U,COUNTER_TOP,(COUNTER_BACK+COUNTER_FRONT)/2);
  const glass=new THREE.MeshStandardMaterial({color:'#cfe6ef',transparent:true,opacity:.25,roughness:.05});
  g.add(boxM(1.2,.04,.5,mat('#3a2412'),0,.02,0),boxM(1.2,.5,.5,glass,0,.27,0));
  const bun=mat('#d9a35a'),meat=mat('#5a2f1c'),choco=mat('#3a2112'),white=mat('#f4ecd8');
  for(let i=0;i<3;i++){const x=-.4+i*.25;g.add(mesh(new THREE.CylinderGeometry(.09,.09,.04,14),bun,x,.08,-.08),mesh(new THREE.CylinderGeometry(.095,.095,.025,14),meat,x,.11,-.08),mesh(new THREE.SphereGeometry(.09,14,8,0,Math.PI*2,0,Math.PI/2),bun,x,.12,-.08));}
  for(let i=0;i<4;i++){const x=.2+(i%2)*.18,z=-.06+Math.floor(i/2)*.16;g.add(mesh(new THREE.CylinderGeometry(.06,.06,.05,16),i%2?white:choco,x,.07,z));}
  const tag=plane(.5,.12,sign(256,60,'#f4ecd8',[['Chivitos · Alfajores',26,'#5a2f1c']],{border:null}));tag.position.set(0,.4,.26);g.add(tag);
  return g;}},
 // Eventos
 {id:'confeti',group:'Eventos',name:'Confeti',where:'cae alrededor tuyo',build(ctx){
  const n=260,colors=['#ff4a4a','#ffd84a','#4ab0ff','#7dff7a','#ff7ae0','#ffffff'];
  const inst=new THREE.InstancedMesh(new THREE.PlaneGeometry(.06,.1),new THREE.MeshBasicMaterial({side:THREE.DoubleSide,toneMapped:false}),n),o=new THREE.Object3D();
  const bits=Array.from({length:n},()=>({x:(Math.random()-.5)*14,z:(Math.random()-.5)*14,y:Math.random()*5,s:.4+Math.random()*.6,r:Math.random()*6}));
  bits.forEach((b,i)=>inst.setColorAt(i,new THREE.Color(colors[i%6])));
  inst.tick=(now,dt)=>{const c=ctx.center();bits.forEach((b,i)=>{b.y-=dt*b.s;if(b.y<0)b.y=5;b.r+=dt*3;o.position.set(c.x+b.x+Math.sin(now/600+i)*.2,b.y,c.z+b.z);o.rotation.set(b.r,b.r*.7,0);o.updateMatrix();inst.setMatrixAt(i,o.matrix);});inst.instanceMatrix.needsUpdate=true;};
  return inst;}},
 {id:'globos',group:'Eventos',name:'Globos',where:'racimos en las esquinas y junto a la barra',build(){
  const g=new THREE.Group(),colors=['#ff4a4a','#ffd84a','#4ab0ff','#7dff7a','#ff7ae0'],balls=[];
  for(const [x,y] of [[60,300],[1540,1100],[60,2300],[1540,2300],[700,260]]){const c=new THREE.Group();c.position.copy(P(x,y));
   for(let i=0;i<5;i++){const h=2.4+Math.random()*.8,b=mesh(new THREE.SphereGeometry(.22,16,12),mat(colors[(i+x)%5],{roughness:.2}),Math.cos(i*1.3)*.25,h,Math.sin(i*1.3)*.25);b.scale.y=1.2;c.add(b,boxM(.005,h,.005,mat('#eeeeee'),b.position.x/2,h/2,b.position.z/2));balls.push(b);}g.add(c);}
  g.tick=now=>balls.forEach((b,i)=>{b.position.y+=Math.sin(now/800+i)*.0015;});
  return g;}}
];

// The bar's cat: walks on the floor and along the top of the counter, jumps onto a free stool and sits there a
// while (never on one someone is using; if a person comes to it, it leaves), lies on the counter, and wanders.
function cat(ctx){
 const g=new THREE.Group(),fur=mat('#e08a3c',{roughness:.9}),dark=mat('#8a4a1c',{roughness:.9});
 const body=new THREE.Group();g.add(body);
 const torso=mesh(new THREE.SphereGeometry(.17,16,12),fur);torso.scale.set(1.45,.75,.85);torso.position.y=.2;body.add(torso);
 const head=new THREE.Group();head.position.set(.25,.3,0);body.add(head);
 head.add(mesh(new THREE.SphereGeometry(.1,14,10),fur));
 for(const z of [-.05,.05])head.add(mesh(new THREE.ConeGeometry(.035,.07,8),dark,0,.09,z));
 for(const z of [-.035,.035])head.add(mesh(new THREE.SphereGeometry(.012,6,6),glow('#2a3a14'),.085,.02,z));
 const legs=[[.14,.07],[.14,-.07],[-.14,.07],[-.14,-.07]].map(([x,z])=>{const l=new THREE.Group();l.position.set(x,.14,z);l.add(mesh(new THREE.CylinderGeometry(.025,.022,.14,8),fur,0,-.07,0));body.add(l);return l;});
 const tail=new THREE.Group();tail.position.set(-.24,.24,0);tail.add(mesh(new THREE.CylinderGeometry(.022,.028,.32,8),dark,0,.15,0));tail.rotation.z=.9;body.add(tail);
 const FLOOR_Y=285,SPEED=130,stoolX=i=>90+i*90,STOOL_H=SEAT_H+.03;
 const counterSpot=()=>({x:80+Math.random()*1260,y:152,h:COUNTER_TOP+.01,where:'counter'});
 const c={x:stoolX(0),y:STOOL_Y,h:STOOL_H,heading:0,where:'stool',stool:0,path:[],seg:null,goal:null,rest:4000,sit:1};
 // Where next: a free stool, a spot on the counter, or somewhere on the floor near the counter.
 function nextGoal(){
  const r=Math.random(),free=Array.from({length:STOOLS},(_,i)=>i).filter(i=>!ctx.stoolTaken(i)&&i!==c.stool);
  if(r<.45&&free.length){const i=free[Math.floor(Math.random()*free.length)];return {x:stoolX(i),y:STOOL_Y,h:STOOL_H,where:'stool',stool:i};}
  if(r<.8)return counterSpot();
  return {x:150+Math.random()*1250,y:300+Math.random()*260,h:0,where:'floor'};
 }
 // Along the counter top when going from one spot on it to another; otherwise down to the floor, across, and up.
 function plan(goal){
  if(c.where==='counter'&&goal.where==='counter')return [{...goal}];
  const p=[];
  if(c.h>.05)p.push({x:c.x,y:FLOOR_Y,h:0,hop:true});
  if(goal.h>.05)p.push({x:goal.x,y:FLOOR_Y,h:0},{...goal,hop:true});else p.push({...goal});
  return p;
 }
 function go(goal){c.path=plan(goal);c.goal=goal;c.seg=null;c.where='moving';c.stool=null;}
 function startSeg(now){
  const t=c.path.shift();if(!t)return false;
  const dist=Math.hypot(t.x-c.x,t.y-c.y);
  c.seg={from:{x:c.x,y:c.y,h:c.h},to:t,start:now,dur:t.hop?520:Math.max(200,dist/SPEED*1000)};
  if(dist>2)c.heading=Math.atan2(t.y-c.y,t.x-c.x);
  return true;
 }
 g.tick=(now,dt)=>{
  // Someone sat down on its stool: it gets off right away.
  if(c.where==='stool'&&ctx.stoolTaken(c.stool))go(counterSpot());
  if(c.where!=='moving'){c.rest-=dt*1000;if(c.rest<=0)go(nextGoal());}
  if(c.where==='moving'){
   if(!c.seg&&!startSeg(now)){
    const goal=c.goal;
    // Arrived; a stool taken meanwhile is not sat on.
    if(goal.where==='stool'&&ctx.stoolTaken(goal.stool))go(counterSpot());
    else{c.where=goal.where;c.stool=goal.stool??null;c.rest=goal.where==='floor'?2500+Math.random()*3000:8000+Math.random()*12000;}
   }
   if(c.seg){const s=c.seg,k=Math.min(1,(now-s.start)/s.dur);
    c.x=s.from.x+(s.to.x-s.from.x)*k;c.y=s.from.y+(s.to.y-s.from.y)*k;
    c.h=s.from.h+(s.to.h-s.from.h)*k+(s.to.hop?Math.sin(k*Math.PI)*.45:0);
    if(k>=1)c.seg=null;}
  }
  const walking=c.where==='moving'&&c.seg&&!c.seg.to.hop,resting=c.where!=='moving';
  c.sit+=((resting?1:0)-c.sit)*Math.min(1,dt*4);
  g.position.copy(P(c.x,c.y,c.h));
  // Facing where it walks (the plan's y is the room's z).
  let d=-c.heading-g.rotation.y;d=Math.atan2(Math.sin(d),Math.cos(d));g.rotation.y+=d*Math.min(1,dt*8);
  const step=walking?Math.sin(now/90):0;
  legs.forEach((l,i)=>{l.rotation.z=(i%2?1:-1)*(i<2?1:-1)*step*.6;l.scale.y=1-c.sit*.55;});
  body.position.y=-c.sit*.07;torso.scale.y=.75+(resting?Math.sin(now/700)*.03:0);
  tail.rotation.x=Math.sin(now/(walking?250:900))*(walking?.3:.5);tail.rotation.z=.9-c.sit*.6;
  head.rotation.y=walking?0:Math.sin(now/2300)*.4;
 };
 return g;
}

// The decorations turned on for everyone (barDecor in the database): apply(ids) builds the new ones and takes
// away the ones turned off. ctx: {scene, staff() -> [person], stoolTaken(i) -> bool, center() -> Vector3}.
export function installDecor(ctx){
 const on=new Map();
 function apply(ids){
  const want=new Set(ids.filter(id=>ITEMS.some(i=>i.id===id)));
  for(const [id,o] of on)if(!want.has(id)){ctx.scene.remove(o);o.dispose?.();on.delete(id);}
  for(const id of want)if(!on.has(id)){try{const o=ITEMS.find(i=>i.id===id).build(ctx);ctx.scene.add(o);on.set(id,o);}catch(error){console.error('[decor]',id,error);}}
 }
 return {apply,tick(now,dt){for(const o of on.values())o.tick?.(now,dt);}};
}
