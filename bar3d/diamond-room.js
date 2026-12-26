// The Diamante room: a room of its own beside the BAR (on its left wall, towards the back). Glass walls with a gold frame so everyone sees inside; its door opens on the
// bar's side wall, with a sign over it ("SOLO NIVEL DIAMANTE") and a doorman beside it; inside, tables for
// Diamante players only (drawn by bar3d.js as tables of the layout, cells 100-102) and velvet sofas to sit on.
// It is built as if on the right of the bar and mirrored to the left (x' = 1600 - x).
// World units as bar3d.js: x across (the bar is 0..1600), y deep.
import * as THREE from 'three';
import {U} from './people.js?v=20261223-cartas';
import {buildPerson,animate,peopleReady,whenReady} from './munecos.js?v=20261223-cartas';

const ROOM={x0:1600,x1:2420,y0:1420,y1:2260},DOOR={y0:1770,y1:1910},H=3.4;
const P=v=>v*U;

function canvasTexture(w,h,draw){const c=document.createElement('canvas');c.width=w;c.height=h;draw(c.getContext('2d'),w,h);const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;t.anisotropy=4;return t;}
const mat=(color,o={})=>new THREE.MeshStandardMaterial({color,roughness:.5,...o});
function box(w,h,d,m,x,y,z){const o=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),m);o.position.set(x,y,z);o.castShadow=o.receiveShadow=true;return o;}
// Faces the bar (towards smaller x).
const TO_BAR=-Math.PI/2;

// side 'left' (default): the room is built on the right of the bar and mirrored to the left (x' = 1600 - x),
// next to the sign; the signs are flipped back so they read right.
export function installDiamondRoom({scene,side='left'}){
 const g=new THREE.Group();scene.add(g);
 const gold=mat('#d9b45a',{metalness:.9,roughness:.22}),velvet=mat('#26346e',{roughness:.95});
 const glass=new THREE.MeshPhysicalMaterial({color:'#bfe6ff',transparent:true,opacity:.16,roughness:.05,metalness:0,depthWrite:false});
 const x0=P(ROOM.x0),x1=P(ROOM.x1),z0=P(ROOM.y0),z1=P(ROOM.y1),w=x1-x0,d=z1-z0,cx=(x0+x1)/2,cz=(z0+z1)/2;

 // Marble floor with gold lines.
 const marble=canvasTexture(512,512,(c,W,Hh)=>{c.fillStyle='#10162a';c.fillRect(0,0,W,Hh);
  for(let i=0;i<4;i++)for(let j=0;j<4;j++){c.fillStyle=(i+j)%2?'#141c35':'#0d1326';c.fillRect(i*128,j*128,128,128);}
  c.strokeStyle='rgba(217,180,90,.55)';c.lineWidth=3;for(let i=0;i<=4;i++){c.beginPath();c.moveTo(i*128,0);c.lineTo(i*128,512);c.stroke();c.beginPath();c.moveTo(0,i*128);c.lineTo(512,i*128);c.stroke();}
  c.strokeStyle='rgba(200,220,255,.12)';c.lineWidth=2;for(let k=0;k<14;k++){c.beginPath();let x=Math.random()*512,y=Math.random()*512;c.moveTo(x,y);for(let s=0;s<6;s++){x+=(Math.random()-.5)*120;y+=Math.random()*80;c.lineTo(x,y);}c.stroke();}});
 marble.wrapS=marble.wrapT=THREE.RepeatWrapping;marble.repeat.set(w/4,d/4);
 const floor=new THREE.Mesh(new THREE.PlaneGeometry(w,d),mat('#ffffff',{map:marble,roughness:.25,metalness:.1}));
 floor.rotation.x=-Math.PI/2;floor.position.set(cx,.003,cz);floor.receiveShadow=true;g.add(floor);

 // Glass walls in a gold frame: the bar side (with the door), front and back; a solid far wall.
 const along=(x,za,zb)=>g.add(box(.04,H,zb-za,glass,x,H/2,(za+zb)/2));
 const across=(xa,xb,z)=>g.add(box(xb-xa,H,.04,glass,(xa+xb)/2,H/2,z));
 along(x0,z0,P(DOOR.y0));along(x0,P(DOOR.y1),z1);across(x0,x1,z0);across(x0,x1,z1);
 for(let y=ROOM.y0;y<=ROOM.y1;y+=92)if(y<=DOOR.y0||y>=DOOR.y1)g.add(box(.07,H,.07,gold,x0,H/2,P(y)));
 for(const z of [z0,z1])for(let x=ROOM.x0;x<=ROOM.x1;x+=91)g.add(box(.07,H,.07,gold,P(x),H/2,z));
 g.add(box(.1,.1,d+.1,gold,x0,H,cz),box(.08,.06,d+.1,gold,x0,.04,cz));
 for(const z of [z0,z1])g.add(box(w,.1,.1,gold,cx,H,z));
 // The far wall: dark blue with gold diamonds, and the name in light.
 const backTex=canvasTexture(1024,256,(c,W,Hh)=>{c.fillStyle='#0f1630';c.fillRect(0,0,W,Hh);c.strokeStyle='rgba(217,180,90,.35)';c.lineWidth=2;
  for(let x=-64;x<W+64;x+=64)for(let y=-64;y<Hh+64;y+=64){c.beginPath();c.moveTo(x,y-32);c.lineTo(x+32,y);c.lineTo(x,y+32);c.lineTo(x-32,y);c.closePath();c.stroke();}});
 g.add(box(.25,H,d,mat('#ffffff',{map:backTex,roughness:.8}),x1,H/2,cz));
 const neon=canvasTexture(1024,200,(c,W,Hh)=>{c.font='900 120px DM Sans, sans-serif';c.textAlign='center';c.textBaseline='middle';
  c.shadowColor='#7fd8ff';c.shadowBlur=28;c.fillStyle='#d9f4ff';c.fillText('💎 DIAMANTE',W/2,Hh/2+6);});
 const neonSign=new THREE.Mesh(new THREE.PlaneGeometry(5.2,1),new THREE.MeshBasicMaterial({map:neon,transparent:true}));
 neonSign.rotation.y=TO_BAR;neonSign.position.set(x1-.14,2.55,cz);g.add(neonSign);
 // A dark roof edge so it reads as a room of its own from above.
 const edge=mat('#0d1326');
 g.add(box(w+.3,.18,.3,edge,cx,H+.09,z0),box(w+.3,.18,.3,edge,cx,H+.09,z1),box(.3,.18,d+.3,edge,x0,H+.09,cz),box(.3,.18,d+.3,edge,x1,H+.09,cz));

 // The door on the bar's side wall: an open gold frame, the sign over it.
 const dz=P((DOOR.y0+DOOR.y1)/2),dw=P(DOOR.y1-DOOR.y0);
 g.add(box(.12,2.7,.12,gold,x0,1.35,P(DOOR.y0)),box(.12,2.7,.12,gold,x0,1.35,P(DOOR.y1)),box(.14,.14,dw+.12,gold,x0,2.7,dz));
 const plate=canvasTexture(1024,256,(c,W,Hh)=>{c.fillStyle='#0d1326';c.fillRect(0,0,W,Hh);c.strokeStyle='#d9b45a';c.lineWidth=10;c.strokeRect(10,10,W-20,Hh-20);
  c.textAlign='center';c.textBaseline='middle';c.fillStyle='#bfe9ff';c.font='900 76px DM Sans, sans-serif';c.fillText('💎 SOLO NIVEL DIAMANTE',W/2,Hh/2-22);
  c.fillStyle='#d9b45a';c.font='700 44px DM Sans, sans-serif';c.fillText('Nivel 30 o más',W/2,Hh/2+62);});
 const sign=new THREE.Mesh(new THREE.PlaneGeometry(3.8,.95),new THREE.MeshBasicMaterial({map:plate}));sign.rotation.y=TO_BAR;sign.position.set(x0-.06,3.15,dz);g.add(sign);
 // A velvet rope on gold posts on each side of the door, out in the bar.
 const rope=mat('#7a1f3a',{roughness:.9});
 for(const side of [-1,1]){
  const za=dz+side*(dw/2+.35),zb=dz+side*(dw/2+1.75),x=x0-.55;
  for(const z of [za,zb]){g.add(box(.08,1,.08,gold,x,.5,z));const ball=new THREE.Mesh(new THREE.SphereGeometry(.08,16,12),gold);ball.position.set(x,1.04,z);g.add(ball);g.add(box(.3,.04,.3,gold,x,.02,z));}
  const curve=new THREE.CatmullRomCurve3([new THREE.Vector3(x,.92,za),new THREE.Vector3(x,.7,(za+zb)/2),new THREE.Vector3(x,.92,zb)]);
  const tube=new THREE.Mesh(new THREE.TubeGeometry(curve,20,.035,8),rope);tube.castShadow=true;g.add(tube);
 }
 // The doorman beside the door, facing the bar.
 let doorman=null;const stand=()=>{if(doorman){g.remove(doorman.root);doorman.dispose();}doorman=buildPerson({skin:'#c98e62',hair:'#1f1a17',style:'short',face:'bigote'},{waiter:true});
  doorman.root.position.set(x0-1.05,0,dz-dw/2-.75);doorman.root.rotation.y=TO_BAR;g.add(doorman.root);
  try{animate(doorman,{dt:.016});}catch{}};
 stand();if(!peopleReady())whenReady(stand);

 // The tables are the layout's (bar3d.js): at x 1900 (mirrored: -300), y 1600, 1840 and 2080.

 // Sofas against the far wall and in the corners: velvet with gold feet, low tables with drinks, plants.
 const sofa=(x,z,len,ry)=>{const s=new THREE.Group();
  s.add(box(len,.42,.95,velvet,0,.33,0),box(len,.75,.25,velvet,0,.75,-.42),box(.25,.62,.95,velvet,-len/2+.12,.5,0),box(.25,.62,.95,velvet,len/2-.12,.5,0));
  const n=Math.max(2,Math.round(len/1.1));for(let i=0;i<n;i++)s.add(box(len/n-.06,.14,.7,mat('#2e3f85',{roughness:.95}),-len/2+len/n*(i+.5),.6,.08));
  for(const a of [-1,1])for(const b of [-1,1])s.add(box(.07,.12,.07,gold,a*(len/2-.1),.06,b*.4));
  s.position.set(x,0,z);s.rotation.y=ry;g.add(s);};
 sofa(x1-.85,P(1620),3.2,TO_BAR);sofa(x1-.85,P(2060),3.2,TO_BAR);
 sofa(P(2230),z0+.8,2.4,0);sofa(P(2230),z1-.8,2.4,Math.PI);
 const low=(x,z)=>{g.add(box(.7,.08,1.3,mat('#0b0f1d',{roughness:.15,metalness:.3}),x,.42,z),box(.6,.38,1.2,gold,x,.19,z));
  for(const [oz,c] of [[-.3,'#e8c983'],[.25,'#b84a5a']]){const glassM=new THREE.Mesh(new THREE.CylinderGeometry(.05,.04,.18,12),mat(c,{transparent:true,opacity:.8}));glassM.position.set(x,.55,z+oz);g.add(glassM);}};
 low(x1-2.6,P(1620));low(x1-2.6,P(2060));
 const plant=(x,z)=>{g.add(box(.5,.6,.5,gold,x,.3,z));const leaves=new THREE.Mesh(new THREE.SphereGeometry(.55,14,10),mat('#2f6a3a',{roughness:.9}));leaves.position.set(x,1.1,z);leaves.scale.y=1.4;leaves.castShadow=true;g.add(leaves);};
 plant(x1-.7,cz);plant(x0+.6,z0+.6);plant(x0+.6,z1-.6);

 // Light: chandeliers with crystal drops over the tables, a cool glow by the sofas.
 for(const y of [1600,1840,2080]){
  const ch=new THREE.Group(),crystal=new THREE.MeshStandardMaterial({color:'#e6f6ff',emissive:'#9fdcff',emissiveIntensity:.9,roughness:.05,metalness:.3});
  const hoop=new THREE.Mesh(new THREE.TorusGeometry(.45,.03,8,32),gold);hoop.rotation.x=Math.PI/2;ch.add(hoop);
  for(let i=0;i<14;i++){const a=i/14*Math.PI*2,drop=new THREE.Mesh(new THREE.OctahedronGeometry(.06),crystal);drop.position.set(Math.cos(a)*.45,-.12-(i%3)*.06,Math.sin(a)*.45);ch.add(drop);}
  const core=new THREE.Mesh(new THREE.OctahedronGeometry(.16),crystal);core.position.y=-.2;core.scale.y=1.6;ch.add(core);
  ch.position.set(P(1900),3.05,P(y));g.add(ch);
  const light=new THREE.PointLight('#cfe9ff',9,9,1.6);light.position.set(P(1900),2.7,P(y));g.add(light);
 }
 const glow=new THREE.PointLight('#8fd0ff',6,8,1.5);glow.position.set(x1-1.6,2.2,cz);g.add(glow);
 if(side==='left'){g.scale.x=-1;g.position.x=1600*U;neonSign.scale.x=-1;sign.scale.x=-1;}
 const mirror=x=>side==='left'?1600-x:x,mx=(a,b)=>[Math.min(mirror(a),mirror(b)),Math.max(mirror(a),mirror(b))];
 // In world units: what one cannot walk through (sofas, low tables, plants, the rope, the doorman)…
 const rect=(xa,xb,ya,yb)=>{const [x0r,x1r]=mx(xa,xb);return {x0:x0r,x1:x1r,y0:ya,y1:yb};};
 const blocks=[rect(2340,2398,1524,1716),rect(2340,2398,1964,2156),rect(2158,2302,1440,1496),rect(2158,2302,2184,2240),
  rect(2243,2285,1581,1659),rect(2243,2285,2021,2099),rect(2363,2393,1825,1855),rect(1621,1651,1441,1471),rect(1621,1651,2209,2239),
  rect(1559,1575,1665,1749),rect(1559,1575,1931,2015),rect(1522,1552,1710,1740)];
 // …and where one sits on the sofas: x,y on the seat, side (where one stands up), face (heading).
 const face=a=>side==='left'?-a:a,seats=[];
 for(const [y0,len] of [[1620,192],[2060,192]])for(const k of [-1,0,1])seats.push({x:mirror(2362),y:y0+k*len/3,side:{x:mirror(2312),y:y0+k*len/3},face:face(-Math.PI/2)});
 for(const k of [-1,1]){seats.push({x:mirror(2230+k*36),y:1474,side:{x:mirror(2230+k*36),y:1530},face:0});seats.push({x:mirror(2230+k*36),y:2206,side:{x:mirror(2230+k*36),y:2150},face:Math.PI});}
 const [rx0,rx1]=mx(ROOM.x0,ROOM.x1);
 return {group:g,get doorman(){return doorman;},blocks,seats,room:{...ROOM,x0:rx0,x1:rx1},door:{x:mirror(ROOM.x0),y:(DOOR.y0+DOOR.y1)/2},doormanAt:{x:mirror(1537),y:1725}};
}
