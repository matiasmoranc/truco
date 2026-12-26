// "Piques de la mesa": short animated demos (same look as the viral audios' "Cómo usar") that show how to use
// the table's hidden gestures: moving the tally, orejear, changing the card backs and seeing a partner's cards.
// Each demo plays twice and its window closes by itself.
const clamp=v=>Math.max(0,Math.min(1,v));
const ease=v=>v<.5?2*v*v:1-(-2*v+2)**2/2;
const seg=(t,a,b)=>ease(clamp((t-a)/(b-a)));
const lerp=(a,b,k)=>a+(b-a)*k;

function el(parent,cls,html=''){const n=document.createElement('i');n.className=cls;n.innerHTML=html;parent.append(n);return n;}
function place(n,x,y,r=0,extra=''){n.style.left=x+'px';n.style.top=y+'px';n.style.transform=`rotate(${r}deg)${extra}`;}
const face=(parent,file,col)=>{const n=el(parent,'howto-card');n.style.backgroundImage=`url(assets/cards/${file}.jpg)`;n.style.backgroundPosition=`${col/3*100}% 0`;return n;};
const back=(parent,cls='')=>el(parent,'howto-card howto-back '+cls);
// Finger path: keys [[time,x,y]]; between keys it glides.
function track(keys,t){let i=0;while(i<keys.length-1&&t>keys[i+1][0])i++;const a=keys[i],b=keys[Math.min(i+1,keys.length-1)];if(t<=a[0]||a===b)return [a[1],a[2]];const k=ease(clamp((t-a[0])/(b[0]-a[0])));return [lerp(a[1],b[1],k),lerp(a[2],b[2],k)];}
const captionAt=(steps,t)=>(steps.find(([,a,b])=>t>=a&&t<b)||steps[steps.length-1])[0];

// Small backs on top overlap like the opponent's hand in the game.
const OPP=[[-24,62,-5],[0,60,0],[24,62,5]];
// The common table: opponent's backs on top, deck with the muestra on the left, your hand at the bottom.
function table(stage,w,{opponent=true,deck=true}={}){
 const cx=w/2,parts={};
 if(opponent)parts.opp=OPP.map(([dx,y,r])=>{const n=back(stage,'howto-small');place(n,cx-18+dx,y,r);return n;});
 if(deck){parts.muestra=face(stage,4,0);parts.muestra.classList.add('howto-small');place(parts.muestra,23,130,90);parts.deck=back(stage,'howto-small howto-deck');place(parts.deck,12,130);}
 parts.fan=[{x:cx-25-38,y:214,r:-7},{x:cx-25,y:208,r:0},{x:cx-25+38,y:214,r:7}];
 parts.hand=[face(stage,1,0),face(stage,7,2),face(stage,3,1)];
 parts.hand.forEach((n,i)=>place(n,parts.fan[i].x,parts.fan[i].y,parts.fan[i].r));
 return parts;
}

const DEMOS={
 anotador:{title:'Mover el anotador',loop:6.4,build(stage,w){
  const T=table(stage,w);
  const tally=el(stage,'howto-tally','<em><b>N</b><b>E</b></em><span class="v"></span><span class="m"></span>');
  const ok=el(stage,'howto-ok','✓');
  const from=[10,54],to=[w-68,104];
  const keys=[[0,w/2+40,290],[.9,from[0]+26,from[1]+44],[1.6,from[0]+26,from[1]+44],[3.1,to[0]+26,to[1]+44],[3.6,to[0]+26,to[1]+44],[4.4,w/2+60,300]];
  return {steps:[['Mantené apretado el anotador',0,1.6],['Arrastralo a donde te quede más cómodo',1.6,3.6],['Queda ahí durante toda la partida',3.6,9]],
   keys,holds:[[1.0,1.6]],
   frame(t){const k=seg(t,1.6,3.1);place(tally,lerp(from[0],to[0],k),lerp(from[1],to[1],k),0,` scale(${1+.08*(t>1.4&&t<3.3?1:0)})`);tally.classList.toggle('lifted',t>1.4&&t<3.3);
    const o=t>3.3&&t<5.6?1:0;ok.style.opacity=o;place(ok,to[0]+40,to[1]-16);}};
 }},
 orejear:{title:'Orejear tus cartas',loop:7.0,build(stage,w){
  const T=table(stage,w),cx=w/2,[c1,c7,c3]=T.hand,F=T.fan;
  const pill=el(stage,'howto-pill','');
  // A side card dragged to the middle (same height) and held still: orejear. The front card dragged to a side
  // (next to the others) and held still: back to the normal fan, with that card now on the right.
  const mid={x:cx-25,y:F[1].y,r:0},side={x:cx-25+46,y:F[1].y,r:0};
  const keys=[[0,cx+60,296],[.8,F[0].x+25,F[0].y+38],[1.0,F[0].x+25,F[0].y+38],[1.8,cx,mid.y+38],[2.6,cx,mid.y+38],[3.1,cx+60,292],[3.5,cx,mid.y+38],[3.9,cx,mid.y+38],[4.6,cx+46,mid.y+38],[5.4,cx+46,mid.y+38],[6.1,cx+70,300]];
  const at=(n,p,z)=>{place(n,p.x,p.y,p.r);n.style.zIndex=z;};
  const mix=(p,q,k)=>({x:lerp(p.x,q.x,k),y:lerp(p.y,q.y,k),r:lerp(p.r,q.r,k)});
  return {steps:[['Agarrá una carta del costado',0,1.0],['Llevala al medio y dejala quieta',1.0,2.4],['Ahora estás en modo orejear',2.4,3.5],['Agarrá la carta y llevala a un costado',3.5,4.6],['Dejala quieta y vuelve el modo normal',4.6,9]],
   keys,holds:[[.8,1.0],[1.8,2.4],[3.5,3.9],[4.6,5.2]],
   frame(t){
    // The card you move: side, middle (front of the pile), side, then the right end of the fan.
    let p1=F[0];
    if(t>=1.0)p1=mix(F[0],mid,seg(t,1.0,1.8));
    if(t>=3.9)p1=mix(mid,side,seg(t,3.9,4.6));
    if(t>=5.2)p1=mix(side,F[2],seg(t,5.2,5.6));
    at(c1,p1,t<1.0?0:12);
    // The other two gather behind it when orejear starts, and spread again when it ends.
    const pile=seg(t,2.4,2.8),apart=seg(t,5.2,5.6);
    const b7={x:mid.x,y:mid.y-5,r:0},b3={x:mid.x,y:mid.y-10,r:0};
    at(c7,t>=5.2?mix(b7,F[0],apart):mix(F[1],b7,pile),t>=2.4&&t<5.2?11:1);
    at(c3,t>=5.2?mix(b3,F[1],apart):mix(F[2],b3,pile),t>=2.4&&t<5.2?10:2);
    const orejear=t>=2.4&&t<5.2,normal=t>=5.2&&t<6.6;
    pill.textContent=orejear?'Modo orejear':'Modo normal';pill.style.opacity=orejear||normal?1:0;}};
 }},
 color:{title:'Cambiar el color de las cartas',loop:6.6,build(stage,w){
  const T=table(stage,w),backs=[T.deck,...T.opp];
  const dots=el(stage,'howto-dots','<b class="red"></b><b class="blue"></b>');
  const keys=[[0,w/2+50,296],[.8,30,162],[1.3,30,162],[2.0,w/2+70,280],[2.8,w/2+70,280],[3.4,30,162],[3.9,30,162],[4.6,w/2+50,296]];
  return {steps:[['Tocá el mazo',0,1.3],['Las cartas cambian de color',1.3,3.6],['Otro toque y vuelven a ser rojas',3.6,9]],
   keys,taps:[1.1,3.7],
   frame(t){const blue=t>=1.15&&t<3.75;backs.forEach(n=>n.classList.toggle('blue',blue));
    T.deck.classList.toggle('flash',(t>=1.15&&t<1.45)||(t>=3.75&&t<4.05));
    dots.querySelector('.red').classList.toggle('on',!blue);dots.querySelector('.blue').classList.toggle('on',blue);}};
 }},
 companero:{title:'Ver las cartas de tu compañero',loop:7.2,build(stage,w){
  const T=table(stage,w,{opponent:false,deck:false}),cx=w/2;
  el(stage,'howto-label','Compañero').style.cssText=`left:${cx}px;top:124px`;
  const spots=OPP.map(([dx,y,r])=>[dx-18,y,r]);
  const backs=spots.map(([dx,y,r])=>{const n=back(stage,'howto-small');place(n,cx+dx,y,r);return n;});
  const faces=[[2,1],[7,3],[3,0]].map(([f,c],i)=>{const n=face(stage,f,c);n.classList.add('howto-small');const [dx,y,r]=spots[i];place(n,cx+dx,y,r);return n;});
  for(const x of [34,w-34])[-22,0,22].forEach((dy,i)=>{const n=back(stage,'howto-small');place(n,x-18,147+dy,90+(i-1)*5*(x<cx?1:-1));});
  const timer=el(stage,'howto-timer','<b></b>');place(timer,cx+50,84);
  const keys=[[0,cx+60,296],[.8,cx,90],[1.3,cx,90],[2.0,cx+70,270],[5.2,cx+70,270],[6.2,cx+60,300]];
  return {steps:[['En 2 contra 2, tocá las cartas de tu compañero',0,1.3],['Las ves durante 3 segundos',1.3,4.8],['Podés volver a tocarlas cuando quieras',4.8,9]],
   keys,taps:[1.1],
   frame(t){const up=Math.min(seg(t,1.15,1.45),1-seg(t,4.45,4.75));
    backs.forEach((n,i)=>{const [dx,y,r]=spots[i],sx=Math.max(0,1-up*2);place(n,cx+dx,y,r,` scaleX(${sx})`);n.style.opacity=sx>0?1:0;});
    faces.forEach((n,i)=>{const [dx,y,r]=spots[i],sx=Math.max(0,up*2-1);place(n,cx+dx,y,r,` scaleX(${sx}) scale(${1+.15*sx})`);n.style.opacity=sx>0?1:0;});
    const on=t>=1.45&&t<4.45;timer.style.opacity=on?1:0;if(on){const left=(4.45-t)/3;timer.style.setProperty('--left',left);timer.querySelector('b').textContent=Math.ceil(left*3);}}};
 }},
 perfil:{title:'Volver a verlas',loop:6.2,build(stage,w){
  // The lobby with your user at the top right; tapping it opens Mi cuenta, where "Funcionalidades" is the second button.
  const user=el(stage,'howto-profile','<span>👤</span><b>Tu usuario</b><em>›</em>');
  el(stage,'howto-lobby','<b>Crear mesa</b><span><i>Aprender</i><i>Anotador</i><i>Amigos</i></span><b class="dim">Lobby Virtual</b>');
  const sheet=el(stage,'howto-account','<strong>Mi cuenta</strong><b></b><b class="hit">Funcionalidades</b><b></b><b></b><b></b><b></b>');
  // Second button: top 58 + padding 10 + title 22 + gap 5 + first 26 + gap 5 + half of it 13.
  const rowY=58+10+22+5+26+5+13;
  const keys=[[0,w/2-40,296],[1.0,w-58,40],[1.4,w-58,40],[2.1,w/2+50,250],[2.8,w/2+30,rowY+4],[9,w/2+30,rowY+4]];
  return {steps:[['Tocá tu usuario',0,9]],keys,taps:[1.2],
   frame(t){user.classList.toggle('glow',t>=.9&&t<1.6);
    const open=seg(t,1.35,1.75);sheet.style.opacity=open;sheet.style.transform=`translateY(${(1-open)*20}px)`;
    sheet.querySelector('.hit').classList.toggle('on',t>=2.7);}};
 }},
};
export const HOWTO_KEYS=Object.keys(DEMOS).filter(k=>k!=='perfil');
export function howtoTitle(key){return DEMOS[key]?.title||'';}

// Draws one demo on a stage: returns its length and draw(t) for any second of one play.
function playScene(key,stage,step){
 const demo=DEMOS[key];stage.replaceChildren();
 const w=stage.clientWidth,scene=demo.build(stage,w);
 const ring=el(stage,'howto-ring'),finger=el(stage,'howto-finger','👆');let shown='';
 return {loop:demo.loop,draw(t){
  scene.frame(t);
  const [x,y]=track(scene.keys,t);place(finger,x,y);finger.style.opacity=t<demo.loop-.5?1:1-clamp((t-(demo.loop-.5))/.4);
  // Holding: a ring that fills; a tap: a quick pulse.
  const hold=(scene.holds||[]).find(([a,b])=>t>=a&&t<b+.25),tap=(scene.taps||[]).find(a=>t>=a&&t<a+.35);
  if(hold){const k=clamp((t-hold[0])/(hold[1]-hold[0]));ring.style.opacity=t<hold[1]?.9:.9*(1-(t-hold[1])/.25);place(ring,x,y,0,` scale(${.5+.5*k})`);}
  else if(tap){const k=(t-tap)/.35;ring.style.opacity=.9*(1-k);place(ring,x,y,0,` scale(${.5+.7*k})`);}
  else ring.style.opacity=0;
  const text=captionAt(scene.steps,t);if(text!==shown){shown=text;step.textContent=text;}
 }};
}

// Builds a demo inside a dialog and returns its length and a draw(t) for any second of one play.
export function mountHowTo(key,dialog){
 const demo=DEMOS[key];
 dialog.className='credit-join-dialog sound-howto-dialog howto-dialog';
 dialog.innerHTML=`<div class="friends-head"><h2></h2><button class="icon-button" type="button" aria-label="Cerrar">×</button></div><p class="sound-howto-label howto-step" aria-live="polite"></p><div class="howto-demo" aria-hidden="true"></div>`;
 dialog.querySelector('h2').textContent=demo.title;
 return {loop:demo.loop,start(){return playScene(key,dialog.querySelector('.howto-demo'),dialog.querySelector('.howto-step')).draw;}};
}

export function showHowTo(key){
 if(!DEMOS[key])return;
 const dialog=document.createElement('dialog'),demo=mountHowTo(key,dialog);
 let raf=0;const close=()=>{cancelAnimationFrame(raf);if(dialog.open)dialog.close();};
 dialog.querySelector('.icon-button').onclick=close;dialog.onclose=()=>{cancelAnimationFrame(raf);dialog.remove();};
 dialog.onclick=event=>{if(event.target===dialog)close();};
 document.body.append(dialog);dialog.showModal();
 const draw=demo.start(),runs=2,start=performance.now();
 const tick=now=>{
  const elapsed=(now-start)/1000,run=Math.floor(elapsed/demo.loop);
  if(run>=runs){setTimeout(close,400);return;}
  draw(elapsed-run*demo.loop);raf=requestAnimationFrame(tick);
 };
 raf=requestAnimationFrame(tick);
}

// "Funcionalidades": every demo in a row, with Anterior / Siguiente; the last one shows where to find them again.
export const ALL_FEATURE_KEYS=['anotador','orejear','color','companero','perfil'];
export function showFeatures({onLast,withProfile=true}={}){
 const FEATURE_KEYS=withProfile?ALL_FEATURE_KEYS:ALL_FEATURE_KEYS.filter(k=>k!=='perfil');
 const dialog=document.createElement('dialog');dialog.className='credit-join-dialog sound-howto-dialog howto-dialog features-dialog';
 dialog.setAttribute('aria-labelledby','features-title');
 dialog.innerHTML=`<div class="friends-head"><h2 id="features-title">Funcionalidades</h2><button class="icon-button" type="button" aria-label="Cerrar">×</button></div>
  <p class="features-count"></p><h3 class="features-name"></h3><p class="sound-howto-label howto-step" aria-live="polite"></p><div class="howto-demo" aria-hidden="true"></div>
  <div class="features-nav"><button type="button" class="button secondary" data-prev>Anterior</button><button type="button" class="button primary" data-next>Siguiente</button></div>`;
 let raf=0,index=0,scene=null,start=0;
 const close=()=>{cancelAnimationFrame(raf);if(dialog.open)dialog.close();};
 dialog.querySelector('.icon-button').onclick=close;dialog.onclose=()=>{cancelAnimationFrame(raf);dialog.remove();};
 const prev=dialog.querySelector('[data-prev]'),next=dialog.querySelector('[data-next]');
 const show=i=>{
  index=Math.max(0,Math.min(FEATURE_KEYS.length-1,i));const key=FEATURE_KEYS[index],last=index===FEATURE_KEYS.length-1;
  dialog.querySelector('.features-count').textContent=(index+1)+' de '+FEATURE_KEYS.length;
  dialog.querySelector('.features-name').textContent=DEMOS[key].title;
  prev.disabled=index===0;next.textContent=last?'Listo':'Siguiente';
  scene=playScene(key,dialog.querySelector('.howto-demo'),dialog.querySelector('.howto-step'));start=performance.now();
  if(last)onLast?.();
 };
 prev.onclick=()=>show(index-1);
 next.onclick=()=>{if(index===FEATURE_KEYS.length-1)close();else show(index+1);};
 document.body.append(dialog);dialog.showModal();show(0);
 // Each demo loops while it is on screen.
 const tick=now=>{scene.draw(((now-start)/1000)%scene.loop);raf=requestAnimationFrame(tick);};
 raf=requestAnimationFrame(tick);
 return dialog;
}

// When "Funcionalidades" shows by itself: once a day, in the lobby, after two games played that day,
// until the person reaches its last video or it was shown 3 times. Kept on this device.
export function featureTour(storage=globalThis.localStorage,today=()=>new Date().toLocaleDateString('sv')){
 const KEY='truco-features-tour',TIMES=3;
 // Before the times were counted, only the last day it showed was kept: that is one.
 const times=s=>s.shown??(s.shownDay?1:0);
 const read=()=>{try{return JSON.parse(storage.getItem(KEY)||'{}')||{};}catch{return {};}};
 const write=v=>{try{storage.setItem(KEY,JSON.stringify(v));}catch{}};
 return {
  recordGame(key){const s=read(),d=today();if(s.done)return;if(s.day!==d){s.day=d;s.games=[];}s.games??=[];if(key&&!s.games.includes(key)){s.games.push(key);s.games=s.games.slice(-10);}write(s);},
  shouldShow(){const s=read(),d=today();return !s.done&&times(s)<TIMES&&s.shownDay!==d&&s.day===d&&(s.games||[]).length>=2;},
  markShown(){const s=read();s.shown=times(s)+1;s.shownDay=today();write(s);},
  markDone(){const s=read();s.done=true;write(s);},
 };
}
