// The tournament room: a room of its own beside the BAR, on its left wall closer to the counter (the Diamante
// room is further back on the same wall). Only the people signed up in a tournament that is open or being played
// see it and go in (the server says so: state.me.tourney); they come into the lobby straight inside it.
// Inside: the tournament's matches being played (tables of the layout, cells 200-205, drawn by bar3d.js) and two
// giant screens on the far wall: the cruces as they move on (drawBoard) and a match of the tournament at random
// (the same TV as the bar's, see bar3d.js).
// World units as bar3d.js: x across (the bar is 0..1600, this room is x < 0), y deep.
import * as THREE from 'three';
import {U} from './people.js?v=20261128-cambiador1';

export const TOR={x0:-820,x1:0,y0:500,y1:1340,door:{y0:860,y1:1000}};
// Where its six tables stand (cells 200..205 of the layout).
export const TOR_TABLES=[{x:-560,y:680},{x:-560,y:920},{x:-560,y:1160},{x:-250,y:680},{x:-250,y:920},{x:-250,y:1160}];
const H=4.6,P=v=>v*U;
// The two screens on the far wall, 16:9, as big as the wall lets them.
export const SCREEN={w:5.2,h:5.2*9/16,cy:2.33,board:{y:750},tv:{y:1090}};

function canvasTexture(w,h,draw){const c=document.createElement('canvas');c.width=w;c.height=h;draw(c.getContext('2d'),w,h);const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;t.anisotropy=4;return t;}
const mat=(color,o={})=>new THREE.MeshStandardMaterial({color,roughness:.55,...o});
function box(w,h,d,m,x,y,z){const o=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),m);o.position.set(x,y,z);o.castShadow=o.receiveShadow=true;return o;}
// Faces the bar (towards larger x).
const TO_BAR=Math.PI/2;

// The cup, drawn with lines (never an emoji): used on the signs and the board.
export function drawTrophy(g,x,y,s,fill='#e8c35c',line='#8a6418'){
 g.save();g.translate(x,y);g.scale(s/24,s/24);g.lineJoin='round';g.lineCap='round';g.lineWidth=1.6;g.strokeStyle=line;g.fillStyle=fill;
 g.beginPath();g.moveTo(7,3);g.lineTo(17,3);g.lineTo(17,8);g.bezierCurveTo(17,11,14.8,13,12,13);g.bezierCurveTo(9.2,13,7,11,7,8);g.closePath();g.fill();g.stroke();
 g.beginPath();g.moveTo(7,5);g.lineTo(4.5,5);g.bezierCurveTo(3,5,2.4,8.6,7.1,9.4);g.moveTo(17,5);g.lineTo(19.5,5);g.bezierCurveTo(21,5,21.6,8.6,16.9,9.4);g.stroke();
 g.beginPath();g.moveTo(12,13);g.lineTo(12,16.5);g.stroke();
 g.beginPath();g.moveTo(9.3,17.5);g.lineTo(14.7,17.5);g.lineTo(15.5,21);g.lineTo(8.5,21);g.closePath();g.fill();g.stroke();
 g.restore();
}

export function installTournamentRoom({scene,boardTexture,tvTexture}){
 const g=new THREE.Group();scene.add(g);g.visible=false;
 const gold=mat('#d9b45a',{metalness:.85,roughness:.25}),green=mat('#123826',{roughness:.9}),wood=mat('#5a3820',{roughness:.7});
 const glass=new THREE.MeshPhysicalMaterial({color:'#cfeedd',transparent:true,opacity:.14,roughness:.05,metalness:0,depthWrite:false});
 const x0=P(TOR.x0),x1=P(TOR.x1),z0=P(TOR.y0),z1=P(TOR.y1),w=x1-x0,d=z1-z0,cx=(x0+x1)/2,cz=(z0+z1)/2;

 // A green carpet with gold borders, like a big card table.
 const carpet=canvasTexture(512,512,(c,W,Hh)=>{c.fillStyle='#14432c';c.fillRect(0,0,W,Hh);
  for(let i=0;i<2600;i++){c.fillStyle=Math.random()<.5?'rgba(0,0,0,.06)':'rgba(255,255,255,.035)';c.fillRect(Math.random()*W,Math.random()*Hh,2,2);}
  c.strokeStyle='rgba(217,180,90,.35)';c.lineWidth=3;c.strokeRect(24,24,W-48,Hh-48);c.strokeRect(36,36,W-72,Hh-72);});
 carpet.wrapS=carpet.wrapT=THREE.RepeatWrapping;carpet.repeat.set(w/6.8,d/7);
 const floor=new THREE.Mesh(new THREE.PlaneGeometry(w,d),mat('#ffffff',{map:carpet,roughness:.95}));
 floor.rotation.x=-Math.PI/2;floor.position.set(cx,.003,cz);floor.receiveShadow=true;g.add(floor);

 // Glass walls in a gold frame on the bar side (with the door), front and back; the far wall holds the screens.
 const along=(x,za,zb)=>g.add(box(.04,H,zb-za,glass,x,H/2,(za+zb)/2));
 const across=(xa,xb,z)=>g.add(box(xb-xa,H,.04,glass,(xa+xb)/2,H/2,z));
 along(x1,z0,P(TOR.door.y0));along(x1,P(TOR.door.y1),z1);across(x0,x1,z0);across(x0,x1,z1);
 for(let y=TOR.y0;y<=TOR.y1;y+=84)if(y<=TOR.door.y0||y>=TOR.door.y1)g.add(box(.07,H,.07,gold,x1,H/2,P(y)));
 for(const z of [z0,z1])for(let x=TOR.x0;x<=TOR.x1;x+=82)g.add(box(.07,H,.07,gold,P(x),H/2,z));
 g.add(box(.1,.1,d+.1,gold,x1,H,cz),box(.08,.06,d+.1,gold,x1,.04,cz));
 for(const z of [z0,z1])g.add(box(w,.1,.1,gold,cx,H,z));
 const edge=mat('#0b2418');
 g.add(box(w+.3,.18,.3,edge,cx,H+.09,z0),box(w+.3,.18,.3,edge,cx,H+.09,z1),box(.3,.18,d+.3,edge,x0,H+.09,cz),box(.3,.18,d+.3,edge,x1,H+.09,cz));
 // The far wall: dark green with thin gold stripes.
 const backTex=canvasTexture(1024,256,(c,W,Hh)=>{c.fillStyle='#0f2a1d';c.fillRect(0,0,W,Hh);c.fillStyle='rgba(217,180,90,.18)';for(let x=0;x<W;x+=48)c.fillRect(x,0,3,Hh);});
 g.add(box(.25,H,d,mat('#ffffff',{map:backTex,roughness:.85}),x0,H/2,cz));

 // The two giant screens, framed, facing the bar; a light strip under each.
 const frame=mat('#111',{roughness:.35,metalness:.4});
 const screens={};
 for(const [key,tex] of [['board',boardTexture],['tv',tvTexture]]){
  const z=P(SCREEN[key].y);
  g.add(box(.12,SCREEN.h+.22,SCREEN.w+.22,frame,x0+.18,SCREEN.cy,z));
  const m=new THREE.Mesh(new THREE.PlaneGeometry(SCREEN.w,SCREEN.h),new THREE.MeshBasicMaterial({map:tex,toneMapped:false}));
  m.rotation.y=TO_BAR;m.position.set(x0+.25,SCREEN.cy,z);g.add(m);screens[key]=m;
  g.add(box(.1,.05,SCREEN.w,gold,x0+.3,SCREEN.cy-SCREEN.h/2-.2,z));
 }
 // Over the screens, the name of the room.
 const title=canvasTexture(1024,160,(c,W,Hh)=>{c.textAlign='center';c.textBaseline='middle';c.font='900 96px DM Sans, sans-serif';
  c.shadowColor='#ffd77a';c.shadowBlur=22;c.fillStyle='#ffe7a8';c.fillText('SALÓN DEL TORNEO',W/2+40,Hh/2+6);c.shadowBlur=0;drawTrophy(c,40,Hh/2-58,116);});
 const titleSign=new THREE.Mesh(new THREE.PlaneGeometry(3.85,.6),new THREE.MeshBasicMaterial({map:title,transparent:true}));
 titleSign.rotation.y=TO_BAR;titleSign.position.set(x0+.16,H-.34,cz);g.add(titleSign);

 // The door on the bar's side wall: an open gold frame and a sign over it, read from the bar.
 const dz=P((TOR.door.y0+TOR.door.y1)/2),dw=P(TOR.door.y1-TOR.door.y0);
 g.add(box(.12,2.9,.12,gold,x1,1.45,P(TOR.door.y0)),box(.12,2.9,.12,gold,x1,1.45,P(TOR.door.y1)),box(.14,.14,dw+.12,gold,x1,2.9,dz));
 const plate=canvasTexture(1024,256,(c,W,Hh)=>{c.fillStyle='#0f2a1d';c.fillRect(0,0,W,Hh);c.strokeStyle='#d9b45a';c.lineWidth=10;c.strokeRect(10,10,W-20,Hh-20);
  drawTrophy(c,60,Hh/2-66,132);c.textAlign='center';c.textBaseline='middle';c.fillStyle='#ffe7a8';c.font='900 80px DM Sans, sans-serif';c.fillText('TORNEO',W/2+70,Hh/2-24);
  c.fillStyle='#cfe3d6';c.font='700 44px DM Sans, sans-serif';c.fillText('Solo inscriptos',W/2+70,Hh/2+60);});
 const sign=new THREE.Mesh(new THREE.PlaneGeometry(3.4,.85),new THREE.MeshBasicMaterial({map:plate}));sign.rotation.y=TO_BAR;sign.position.set(x1+.06,3.45,dz);g.add(sign);

 // The cup on a pedestal by the door, and banners on the side walls.
 const cupAt={x:-90,y:560};
 {const px=P(cupAt.x),pz=P(cupAt.y),cup=new THREE.Group();
  cup.add(box(.7,1.1,.7,wood,0,.55,0),box(.78,.06,.78,gold,0,1.12,0));
  const bowl=new THREE.Mesh(new THREE.CylinderGeometry(.32,.16,.42,24,1,true),gold);bowl.position.y=1.62;bowl.material.side=THREE.DoubleSide;cup.add(bowl);
  const stem=new THREE.Mesh(new THREE.CylinderGeometry(.05,.08,.22,12),gold);stem.position.y=1.3;cup.add(stem);
  const base=new THREE.Mesh(new THREE.CylinderGeometry(.18,.2,.08,20),gold);base.position.y=1.19;cup.add(base);
  for(const s of [-1,1]){const handle=new THREE.Mesh(new THREE.TorusGeometry(.13,.025,8,20,Math.PI),gold);handle.position.set(s*.32,1.66,0);handle.rotation.z=s>0?-Math.PI/2:Math.PI/2;cup.add(handle);}
  cup.position.set(px,0,pz);g.add(cup);
  const shine=new THREE.PointLight('#ffd98a',4,4,1.6);shine.position.set(px,2.4,pz);g.add(shine);}
 const banner=(z,flip)=>{const tex=canvasTexture(256,512,(c,W,Hh)=>{c.fillStyle='#7a1f2a';c.fillRect(0,0,W,Hh-60);c.beginPath();c.moveTo(0,Hh-60);c.lineTo(W/2,Hh);c.lineTo(W,Hh-60);c.fill();
   c.strokeStyle='#d9b45a';c.lineWidth=8;c.strokeRect(14,14,W-28,Hh-100);drawTrophy(c,W/2-70,90,140);c.fillStyle='#ffe7a8';c.textAlign='center';c.font='900 40px DM Sans, sans-serif';c.fillText('COPA',W/2,300);c.fillText('TRUCO',W/2,350);});
  for(const x of [-680,-400,-130]){const b=new THREE.Mesh(new THREE.PlaneGeometry(.9,1.8),new THREE.MeshStandardMaterial({map:tex,roughness:.9,side:THREE.DoubleSide}));
   b.position.set(P(x),H-1.2,z+(flip?-.05:.05));if(flip)b.rotation.y=Math.PI;g.add(b);}};
 banner(z0,false);banner(z1,true);

 // Light: warm light over the tables (no lamps hanging, they would hide the tables from above) and a cool wash on the screens.
 for(const t of TOR_TABLES){const l=new THREE.PointLight('#ffe2b0',6,7,1.6);l.position.set(P(t.x),3.4,P(t.y));g.add(l);}
 const wash=new THREE.PointLight('#bfe0ff',5,8,1.4);wash.position.set(x0+2.2,3.2,cz);g.add(wash);

 // In world units: what one cannot walk through (the cup on its pedestal).
 const blocks=[{x0:cupAt.x-24,x1:cupAt.x+24,y0:cupAt.y-24,y1:cupAt.y+24}];
 return {group:g,screens,blocks,door:{x:TOR.x1,y:(TOR.door.y0+TOR.door.y1)/2}};
}

// ---------- the board: how the cruces move on ----------
const asList=v=>Array.isArray(v)?v:Object.keys(v||{}).sort((a,b)=>a-b).map(k=>v[k]).filter(x=>x!=null);
const ROUND=left=>({1:'Final',2:'Semifinales',3:'Cuartos',4:'Octavos',5:'16avos',6:'32avos'})[left]||'Ronda';
const short=n=>{const s=String(n||'');return s.length>16?s.slice(0,15)+'…':s;};
function rr(g,x,y,w,h,r){g.beginPath();g.moveTo(x+r,y);g.arcTo(x+w,y,x+w,y+h,r);g.arcTo(x+w,y+h,x,y+h,r);g.arcTo(x,y+h,x,y,r);g.arcTo(x,y,x+w,y,r);g.closePath();}
const font=(w,px)=>w+' '+px+'px "DM Sans",sans-serif';
// Before the start: the day and hour in Uruguay, and how long is left (also used by the room's giant TV).
const ZONE='America/Montevideo';
export function startDate(ms){
 const d=new Date(ms).toLocaleDateString('es-UY',{timeZone:ZONE,weekday:'long',day:'numeric',month:'long'});
 return d.charAt(0).toUpperCase()+d.slice(1)+' · '+new Date(ms).toLocaleTimeString('es-UY',{timeZone:ZONE,hour:'2-digit',minute:'2-digit',hourCycle:'h23'})+' h';
}
export function startClock(ms,now){
 const sec=Math.max(0,Math.floor((ms-now)/1000)),d=Math.floor(sec/86400),h=Math.floor(sec%86400/3600),m=Math.floor(sec%3600/60),s=sec%60,two=n=>String(n).padStart(2,'0');
 if(!sec)return 'Empieza en un momento';
 return d?d+(d===1?' día ':' días ')+h+' h '+two(m)+' min':h?h+' h '+two(m)+' min '+two(s)+' s':two(m)+' min '+two(s)+' s';
}
// The tournament as it would start (t.draw: the cruces by seat while it fills up, «Lugar libre» for empty seats), or as it is.
function shown(t){
 if(t?.status==='open'&&t.draw){
  if(t.draw.groups)return {...t,phase:'groups',groups:t.draw.groups,preview:true};
  const rounds=asList(t.draw.rounds).map(asList).map((round,r)=>round.map(m=>{const x={...m};if(r===0&&!!x.a!==!!x.b)Object.assign(x,{status:'done',reason:'bye',winner:(x.a||x.b).uid});return x;}));
  return {...t,rounds,preview:true};
 }
 return t;
}
// live: {code: entry of the BAR (players by seat, scores by seat)} for the matches being played.
function livePoints(m,live){
 const L=m?.code&&live?.[m.code];if(!L||L.finished&&m.status==='done')return null;
 const out={};for(const [seat,p] of Object.entries(L.players||{}))if(p?.uid)out[p.uid]=Number(L.scores?.[seat==='player3'?'player1':seat==='player4'?'player2':seat])||0;
 return out;
}
export function drawBoard(g,W,H,t,live,now){
 const bg=g.createLinearGradient(0,0,0,H);bg.addColorStop(0,'#0f3424');bg.addColorStop(1,'#08180f');g.fillStyle=bg;g.fillRect(0,0,W,H);
 g.textBaseline='middle';
 if(!t){g.fillStyle='#e9d9a8';g.textAlign='center';g.font=font(800,34);g.fillText('Cargando el torneo…',W/2,H/2);return;}
 const view=shown(t),rounds=asList(view.rounds).map(asList),groups=asList(view.groups);
 // The head: the cup, the name and where it stands.
 g.fillStyle='#00000066';g.fillRect(0,0,W,74);drawTrophy(g,18,8,58);
 g.textAlign='left';g.fillStyle='#ffe7a8';g.font=font(900,34);g.fillText(short(t.name).toUpperCase(),88,30);
 const blink=1;// steady: a blinking dot would send the whole picture to the graphics card twice a second
 let state='';
 if(t.status==='done')state='Campeón: '+(t.champion?.name||'—');
 else if(t.status==='open'){const n=Object.keys(t.players||{}).length;state=n>=t.size?'Completo · así arranca':'Inscriptos '+n+' de '+t.size;}
 else if(t.format==='groups'&&t.phase!=='cup')state='Fase de grupos';
 else{const i=rounds.findIndex(r=>r.some(m=>m.status!=='done'));state=i<0?'Final':ROUND(rounds.length-i);}
 g.fillStyle='#cfe3d6';g.font=font(700,22);g.fillText(state,88,60);
 if(t.status==='playing'){g.textAlign='right';g.fillStyle=blink?'#ff4d4d':'#a33';g.beginPath();g.arc(W-130,37,9,0,Math.PI*2);g.fill();g.fillStyle='#fff';g.font=font(900,22);g.fillText('EN VIVO',W-18,38);}
 const top=92;
 // Not started yet: the date and hour, and the countdown, big (the cruces drawn so far go on the TV's side).
 if(t.status==='open'&&t.startsAt){
  const cy=top+(H-top)/2;
  g.textAlign='center';g.fillStyle='#cfe3d6';g.font=font(800,30);g.fillText(startDate(t.startsAt),W/2,cy-110);
  g.fillStyle='#ffffff99';g.font=font(700,24);g.fillText('EMPIEZA EN',W/2,cy-58);
  g.fillStyle='#ffe7a8';g.font=font(900,70);g.fillText(startClock(t.startsAt,Date.now()).replace(/^Empieza en /,''),W/2,cy+2);
  g.fillStyle='#cfe3d6';g.font=font(700,26);
  {const n=Object.keys(t.players||{}).length;g.fillText(n>=t.size?'¡Completo! Ya están los cruces':'Inscriptos '+n+' de '+t.size+(t.draw?' · los cruces se van armando':''),W/2,cy+82);}
  return;
 }
 if(groups.length&&view.phase!=='cup'){drawGroups(g,W,H,top,view,groups,live);return;}
 if(rounds.length)drawBracket(g,W,H,top,view,rounds,live,blink);
}
function drawGroups(g,W,H,top,t,groups,live){
 const n=groups.length,cols=n<=2?n:n<=4?2:n<=6?3:n<=8?4:5,rows=Math.ceil(n/cols),q=Number(t.qualify)||1;
 const gap=14,bw=(W-gap*(cols+1))/cols,bh=(H-top-gap*rows)/rows;
 groups.forEach((gr,i)=>{
  const x=gap+(i%cols)*(bw+gap),y=top+Math.floor(i/cols)*(bh+gap);
  g.fillStyle='#ffffff10';rr(g,x,y,bw,bh,14);g.fill();
  g.textAlign='left';g.fillStyle='#ffe7a8';g.font=font(900,24);g.fillText('Grupo '+gr.name,x+14,y+24);
  const matches=asList(gr.matches),table=asList(gr.table),players=asList(gr.players);
  const rowsList=table.length?table:players.map((p,k)=>({...p,pos:k+1,pg:0,pj:0}));
  const lh=Math.min(36,(bh-52)/Math.max(1,rowsList.length));
  g.textAlign='right';g.fillStyle='#cfe3d6aa';g.font=font(700,15);g.fillText('PJ   G',x+bw-14,y+24);
  rowsList.forEach((r,k)=>{const yy=y+50+k*lh+lh/2,qual=r.pos<=q;
   const playing=matches.some(m=>m.status!=='done'&&(m.a?.uid===r.uid||m.b?.uid===r.uid)&&livePoints(m,live));
   g.fillStyle=qual?'#e8c35c':'#ffffff44';g.fillRect(x+12,yy-lh/2+4,4,lh-8);
   g.textAlign='left';g.fillStyle='#fff';g.font=font(800,Math.min(22,lh*.62));g.fillText(short(r.name),x+24,yy);
   if(playing){g.fillStyle='#ff5a4d';g.beginPath();g.arc(x+bw-96,yy,6,0,Math.PI*2);g.fill();}
   g.textAlign='right';g.fillStyle='#e9efe9';g.fillText(String(r.pj||0)+'   '+String(r.pg||0),x+bw-14,yy);});
 });
}
function drawBracket(g,W,H,top,t,rounds,live,blink){
 // From the round being played when it has 8 matches or fewer, else from the first with 4 or fewer, so the names
 // read from across the room; the rounds before say only how they went.
 const now=Math.max(0,rounds.findIndex(r=>r.some(m=>m.status!=='done'))),small=rounds.findIndex(r=>r.length<=4);
 let from=rounds[now]?.length<=8?Math.min(now,small<0?now:small):rounds.findIndex(r=>r.length<=8);if(from<0)from=rounds.length-1;
 if(t.status==='done')from=Math.max(0,small);
 const cols=rounds.length-from,colW=(W-40)/cols,boxW=Math.min(330,colW-34);
 let y0=top;
 if(from>0){const done=rounds.slice(0,from).flat().filter(m=>m.reason!=='bye'),over=done.filter(m=>m.status==='done').length;
  g.textAlign='left';g.fillStyle='#cfe3d6';g.font=font(700,18);g.fillText(ROUND(rounds.length)+' → '+over+' de '+done.length+' partidas jugadas',24,top+4);y0+=22;}
 const span=H-y0-14,first=rounds[from].length,boxH=Math.min(74,span/first-6);
 const centers=[];
 for(let c=0;c<cols;c++){
  const r=from+c,list=rounds[r],x=20+c*colW+(colW-boxW)/2;
  g.textAlign='center';g.fillStyle='#e8c35c';g.font=font(900,18);g.fillText(ROUND(rounds.length-r).toUpperCase(),x+boxW/2,y0+4);
  centers[c]=list.map((m,i)=>{const slot=span/list.length,cy=y0+16+slot*i+slot/2;return cy;});
  list.forEach((m,i)=>{
   const cy=centers[c][i],y=cy-boxH/2;
   // Lines to the next round.
   if(c<cols-1){const ny=y0+16+(span/(list.length/2))*Math.floor(i/2)+(span/(list.length/2))/2;
    g.strokeStyle=m.status==='done'?'#e8c35c88':'#ffffff33';g.lineWidth=2.5;g.beginPath();g.moveTo(x+boxW,cy);g.lineTo(x+boxW+(colW-boxW)/2,cy);g.lineTo(x+boxW+(colW-boxW)/2,ny);g.lineTo(x+colW,ny);g.stroke();}
   const pts=livePoints(m,live),isLive=!!pts&&m.status!=='done';
   g.fillStyle=isLive?'#3a1414':'#ffffff12';rr(g,x,y,boxW,boxH,10);g.fill();
   if(isLive){g.strokeStyle=blink?'#ff5a4d':'#a33';g.lineWidth=3;rr(g,x,y,boxW,boxH,10);g.stroke();}
   const bye=m.reason==='bye';
   [m.a,m.b].forEach((p,k)=>{
    const yy=y+boxH*(k?.73:.27),win=m.status==='done'&&p&&m.winner===p.uid,lose=m.status==='done'&&p&&m.winner&&m.winner!==p.uid;
    g.textAlign='left';g.font=font(win?900:700,Math.min(22,boxH*.4));g.fillStyle=win?'#ffe7a8':lose?'#ffffff55':p?'#fff':'#ffffff44';
    g.fillText(p?short(p.name):bye?'Pasa directo':'A definir',x+12,yy);
    const score=pts?pts[p?.uid]:m.points?.[p?.uid];
    if(p&&score!=null&&!bye){g.textAlign='right';g.fillStyle=win?'#ffe7a8':'#e9efe9';g.fillText(String(score),x+boxW-12,yy);}
    else if(win){g.textAlign='right';g.fillStyle='#8fd19e';g.fillText('✓',x+boxW-12,yy);}
   });
   if(!bye){g.strokeStyle='#ffffff1a';g.lineWidth=1;g.beginPath();g.moveTo(x+10,y+boxH/2);g.lineTo(x+boxW-10,y+boxH/2);g.stroke();}
  });
 }
 // The champion at the end.
 if(t.status==='done'&&t.champion){g.fillStyle='#000000aa';rr(g,W/2-300,H-112,600,96,18);g.fill();drawTrophy(g,W/2-290,H-104,80);
  g.textAlign='center';g.fillStyle='#ffe7a8';g.font=font(900,40);g.fillText('¡'+short(t.champion.name)+' campeón!',W/2+40,H-64);}
}
