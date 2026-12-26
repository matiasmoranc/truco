// The ad wall of the BAR (first stage: only for the people added in admin → Publicidad and the administrators;
// bar3d.js shows it when adsLive can be read). On the bar's right wall, past the entrance: three framed pictures,
// bar1 (closest to the door), bar2 and bar3. Each shows the business that took it (logo and name) or, while free,
// an invitation to advertise; tapping one opens publicidad.html (or the business's page).
// World units as bar3d.js: x across (the bar is 0..1600), y deep; the wall stands at x = 1600, facing the bar.
import * as THREE from 'three';
import {U} from './people.js?v=20261223-cartas';

export const AD_WALL={x:1600,y0:700,y1:1700,frames:[{slot:'bar1',y:930},{slot:'bar2',y:1200},{slot:'bar3',y:1470}]};
const P=v=>v*U,H=4.2,FW=3.1,FH=2.1,FY=2.25,CW=768,CH=520,DETAIL=2;
const mat=(color,o={})=>new THREE.MeshStandardMaterial({color,roughness:.6,...o});
function box(w,h,d,m,x,y,z){const o=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),m);o.position.set(x,y,z);o.castShadow=o.receiveShadow=true;return o;}

function fitText(g,text,max,size,weight=800){let s=size;do{g.font=`${weight} ${s}px "DM Sans",sans-serif`;s-=2;}while(g.measureText(text).width>max&&s>12);}
// A free picture: cream paper, a gold double border and the invitation.
function drawFree(g,n){
 g.fillStyle='#f4ecd6';g.fillRect(0,0,CW,CH);
 g.strokeStyle='#c9a14e';g.lineWidth=10;g.strokeRect(26,26,CW-52,CH-52);g.lineWidth=3;g.strokeRect(46,46,CW-92,CH-92);
 g.textAlign='center';g.textBaseline='middle';
 g.fillStyle='#6d5a33';g.font='700 34px "DM Sans",sans-serif';g.fillText('Acá puede aparecer',CW/2,150);
 g.fillStyle='#1f4a36';fitText(g,'TU MARCA',CW-140,120,900);g.fillText('TU MARCA',CW/2,250);
 g.fillStyle='#b8862e';g.fillRect(CW/2-90,322,180,5);
 g.fillStyle='#4f4a3c';g.font='600 30px "DM Sans",sans-serif';g.fillText('Tocá para saber cómo',CW/2,380);
 g.fillStyle='#9a8659';g.font='800 22px "DM Sans",sans-serif';g.fillText('ESPACIO '+n+' · PUBLICIDAD',CW/2,440);
}
// A taken picture: white, the logo as big as it fits and the name under it.
function drawAd(g,ad,img){
 // An image made with the shape of the picture fills it whole: no white border, no name under it.
 if(img?.complete&&img.naturalWidth&&Math.abs(img.naturalWidth/img.naturalHeight/(CW/CH)-1)<.03){g.drawImage(img,0,0,CW,CH);return;}
 g.fillStyle='#ffffff';g.fillRect(0,0,CW,CH);
 g.strokeStyle='#e4dccb';g.lineWidth=4;g.strokeRect(18,18,CW-36,CH-36);
 g.textAlign='center';g.textBaseline='middle';
 const nameY=CH-62;
 if(img?.complete&&img.naturalWidth){const bw=CW-120,bh=nameY-90,k=Math.min(bw/img.naturalWidth,bh/img.naturalHeight);const w=img.naturalWidth*k,h=img.naturalHeight*k;g.drawImage(img,(CW-w)/2,40+(bh-h)/2+10,w,h);}
 else{g.fillStyle='#1f4a36';fitText(g,ad.name,CW-120,96,900);g.fillText(ad.name,CW/2,CH/2-30);}
 g.fillStyle='#2b2b2b';fitText(g,ad.name,CW-120,40,800);g.fillText(ad.name,CW/2,nameY);
}

export function installAdWall({scene,anisotropy=4}){
 const g=new THREE.Group();g.visible=false;scene.add(g);
 const x=P(AD_WALL.x),z0=P(AD_WALL.y0),z1=P(AD_WALL.y1),len=z1-z0,cz=(z0+z1)/2;
 const wall=mat('#1d3b2c',{roughness:.9}),wood=mat('#5a3820',{roughness:.7}),frameMat=mat('#c9a14e',{roughness:.35,metalness:.4,emissive:'#5a4210',emissiveIntensity:.6}),lampMat=new THREE.MeshBasicMaterial({color:'#ffe7a8',toneMapped:false});
 const mats=[wall,wood,frameMat];
 // The wall itself, with a wooden wainscot and a top rail like the back wall's shelves.
 g.add(box(.25,H,len,wall,x+.12,H/2,cz),box(.06,1,len,wood,x-.03,.5,cz),box(.08,.08,len,wood,x-.04,1.02,cz),box(.1,.1,len,wood,x-.05,H-.05,cz));
 const frames=[];
 for(const [i,f] of AD_WALL.frames.entries()){
  const z=P(f.y),canvas=document.createElement('canvas');canvas.width=CW*DETAIL;canvas.height=CH*DETAIL;
  const tex=new THREE.CanvasTexture(canvas);tex.colorSpace=THREE.SRGBColorSpace;tex.anisotropy=anisotropy;
  const picture=new THREE.Mesh(new THREE.PlaneGeometry(FW,FH),new THREE.MeshBasicMaterial({map:tex,toneMapped:false,transparent:true,fog:false}));
  picture.rotation.y=-Math.PI/2;picture.position.set(x-.07,FY,z);
  // The frame: four gilded bars around the picture, and a little lamp above it.
  const t=.14;
  g.add(box(.1,t,FW+2*t,frameMat,x-.05,FY+FH/2+t/2,z),box(.1,t,FW+2*t,frameMat,x-.05,FY-FH/2-t/2,z),box(.1,FH,t,frameMat,x-.05,FY,z-FW/2-t/2),box(.1,FH,t,frameMat,x-.05,FY,z+FW/2+t/2));
  g.add(box(.3,.05,.05,wood,x-.15,FY+FH/2+.38,z),box(.12,.08,1.1,lampMat,x-.3,FY+FH/2+.36,z));
  g.add(picture);mats.push(picture.material);
  const item={slot:f.slot,n:i+1,mesh:picture,canvas,tex,ad:null,img:null,key:''};
  frames.push(item);draw(item);
 }
 function draw(item){
  const c=item.canvas.getContext('2d');c.setTransform(DETAIL,0,0,DETAIL,0,0);c.imageSmoothingQuality='high';
  if(item.ad)drawAd(c,item.ad,item.img);else drawFree(c,item.n);
  item.tex.needsUpdate=true;
 }
 // live: adsLive from the database ({bar1:{name,logo,link,until},...}).
 function set(live){
  const now=Date.now();
  for(const item of frames){
   const ad=live?.[item.slot]&&Number(live[item.slot].until)>now?live[item.slot]:null;
   const key=ad?ad.name+'|'+(ad.logo||'').length+'|'+ad.until:'';
   if(key===item.key)continue;item.key=key;item.ad=ad;item.img=null;
   if(ad?.logo){const img=new Image();img.onload=()=>{if(item.img===img)draw(item);};img.src=ad.logo;item.img=img;}
   draw(item);
  }
 }
 // The picture a ray goes through, if any: {slot,ad}.
 function hit(ray){if(!g.visible)return null;for(const item of frames)if(ray.intersectObject(item.mesh).length)return {slot:item.slot,ad:item.ad};return null;}
 // Is a business's picture in front of the camera, big enough to read (minPx tall on a screen H pixels tall)?
 const frustum=new THREE.Frustum(),view=new THREE.Matrix4();
 function readable(camera,H,minPx=50){
  if(!g.visible||camera.position.x>=x||!frames.some(i=>i.ad))return false;
  frustum.setFromProjectionMatrix(view.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
  return frames.some(i=>i.ad&&frustum.intersectsObject(i.mesh)&&FH/(2*camera.position.distanceTo(i.mesh.position)*Math.tan(camera.fov*Math.PI/360))*H>=minPx);
 }
 return {group:g,mats,set,hit,readable};
}
