// "Compartir resultado": a picker with your photo (share-photo.js) or one of three designs
// (Póster, Noche, Bloque) drawn on a 1080x1920 picture, plus a short video of the last hand.
// Everything that matters stays away from the top and bottom of the picture, where Instagram
// and other apps lay their own buttons and texts.
const W=1080,H=1920,K=3; // Drawn on a 360x640 grid, three times bigger.
const SAFE_TOP=86,SAFE_BOTTOM=530;
const FONTS_CSS='https://fonts.googleapis.com/css2?family=Anton&family=Instrument+Serif:ital@0;1&family=Manrope:wght@500;700;800&family=Unbounded:wght@500;700;800;900&display=swap';
const FLOR='M12 9.2a2.8 2.8 0 1 1 0 5.6 2.8 2.8 0 0 1 0-5.6ZM12 2.5c1.9 0 3.2 1.6 3.2 3.4 0 1.2-.6 2.3-1.4 3.1M12 2.5c-1.9 0-3.2 1.6-3.2 3.4 0 1.2.6 2.3 1.4 3.1M21.3 9.6c.6 1.8-.4 3.6-2.1 4.1-1.2.4-2.4.1-3.3-.5M21.3 9.6c-.6-1.8-2.5-2.6-4.2-2.1-1.1.4-2 1.2-2.4 2.3M17.7 20.4c-1.5 1.1-3.6.8-4.6-.7-.7-1-.9-2.2-.6-3.3M17.7 20.4c1.5-1.1 1.7-3.2.6-4.6-.7-1-1.8-1.5-3-1.6M6.3 20.4c-1.5-1.1-1.7-3.2-.6-4.6.7-1 1.8-1.5 3-1.6M6.3 20.4c1.5 1.1 3.6.8 4.6-.7.7-1 .9-2.2.6-3.3M2.7 9.6c-.6 1.8.4 3.6 2.1 4.1 1.2.4 2.4.1 3.3-.5M2.7 9.6c.6-1.8 2.5-2.6 4.2-2.1 1.1.4 2 1.2 2.4 2.3';
const SERIF="'Instrument Serif',Georgia,serif",ANTON="Anton,Impact,'Arial Narrow',sans-serif",SANS="Manrope,system-ui,sans-serif",ROUND="Unbounded,system-ui,sans-serif";
export const DESIGNS={poster:'Póster',noche:'Noche',bloque:'Bloque',video:'Video'};
const SHOW=[['versus','Entre ustedes'],['flowers','Flores'],['points','Puntos'],['date','Fecha']];

const ease={out:t=>1-(1-t)**3,inOut:t=>t<.5?4*t*t*t:1-(-2*t+2)**3/2,back:t=>1+2.7*(t-1)**3+1.7*(t-1)**2};
const clamp=(v,a=0,b=1)=>Math.min(b,Math.max(a,v));
const prog=(t,a,b)=>clamp((t-a)/(b-a));
function loadImage(src,cors=false){return new Promise((resolve,reject)=>{const img=new Image();if(cors)img.crossOrigin='anonymous';img.onload=()=>resolve(img);img.onerror=reject;img.src=src;});}
function rr(ctx,x,y,w,h,r){ctx.beginPath();ctx.moveTo(x+r,y);ctx.arcTo(x+w,y,x+w,y+h,r);ctx.arcTo(x+w,y+h,x,y+h,r);ctx.arcTo(x,y+h,x,y,r);ctx.arcTo(x,y,x+w,y,r);ctx.closePath();}
function font(ctx,size,family,weight=400,style=''){ctx.font=`${style} ${weight} ${size}px ${family}`.trim();}
// Letter spacing by hand (canvas letterSpacing is missing in older Safari).
function spaced(ctx,text,x,y,spacing,align='left'){
  const chars=[...text],widths=chars.map(c=>ctx.measureText(c).width),total=widths.reduce((a,b)=>a+b,0)+spacing*(chars.length-1);
  let cx=align==='center'?x-total/2:align==='right'?x-total:x;const keep=ctx.textAlign;ctx.textAlign='left';
  chars.forEach((c,i)=>{ctx.fillText(c,cx,y);cx+=widths[i]+spacing;});ctx.textAlign=keep;return total;
}
function fit(ctx,text,max){if(ctx.measureText(text).width<=max)return text;let t=text;while(t.length>1&&ctx.measureText(t+'…').width>max)t=t.slice(0,-1);return t+'…';}
let florPath=null;
function flower(ctx,x,y,size,color){florPath??=new Path2D(FLOR);ctx.save();ctx.translate(x,y);ctx.scale(size/24,size/24);ctx.strokeStyle=color;ctx.lineWidth=2;ctx.lineCap='round';ctx.lineJoin='round';ctx.stroke(florPath);ctx.restore();}
// One flower icon per flower dealt (a number past five), or "SIN FLOR".
function flowers(ctx,n,x,y,size,color,muted,align='left'){
  if(!n){font(ctx,size*.62,SANS,800);ctx.fillStyle=muted;ctx.textBaseline='middle';spaced(ctx,'SIN FLOR',x,y+size/2,1,align);ctx.textBaseline='alphabetic';return;}
  const shown=Math.min(n,5),gap=size*.25,w=shown*size+(shown-1)*gap+(n>5?size*1.6:0);
  let cx=align==='center'?x-w/2:align==='right'?x-w:x;
  for(let i=0;i<shown;i++){flower(ctx,cx,y,size,color);cx+=size+gap;}
  if(n>5){font(ctx,size*.75,SANS,800);ctx.fillStyle=color;ctx.textBaseline='middle';ctx.textAlign='left';ctx.fillText('× '+n,cx,y+size/2);ctx.textBaseline='alphabetic';}
}
// The last games between the two: filled dot won, hollow dot lost (oldest on the left).
function pips(ctx,list,x,y,size,on,off){list.forEach((r,i)=>{ctx.beginPath();ctx.arc(x+i*(size+5)+size/2,y+size/2,size/2-1,0,Math.PI*2);ctx.lineWidth=2;if(r==='w'){ctx.fillStyle=on;ctx.fill();ctx.strokeStyle=on;}else ctx.strokeStyle=off;ctx.stroke();});}
// Points split by kind: truco, envido, flor.
function segBar(ctx,x,y,w,h,parts,colors){
  const total=parts.reduce((a,b)=>a+b,0);if(!total)return;let cx=x;
  ctx.save();rr(ctx,x,y,w,h,h/2);ctx.clip();
  parts.forEach((p,i)=>{if(!p)return;const pw=w*p/total;ctx.fillStyle=colors[i];ctx.fillRect(cx,y,Math.max(0,pw-2),h);cx+=pw;});ctx.restore();
}
function legend(ctx,items,x,y,color){font(ctx,10,SANS,800);let cx=x;for(const [label,c] of items){ctx.fillStyle=c;rr(ctx,cx,y-8,8,8,2);ctx.fill();ctx.fillStyle=color;cx+=13+spaced(ctx,label.toUpperCase(),cx+13,y,.8)+12;}}
const today=()=>new Date();
const dateText=(d,sep=' · ')=>[d.getDate(),d.getMonth()+1,d.getFullYear()].join(sep);

// ---------- the three pictures ----------
function sides(data){const [a,b]=data.sides;return a.winner||!b.winner?{win:a,lose:b}:{win:b,lose:a};}
function pointsLegend(data,colors){const items=[['Truco',colors[0]],['Envido',colors[1]]];if(data.sides.some(s=>s.breakdown?.flor))items.push(['Flor',colors[2]]);return items;}
function drawPoster(ctx,data,show,assets){
  const ink='#0f3b2b',soft='rgba(15,59,43,.45)',gold='#b08a3e',{win,lose}=sides(data);
  ctx.fillStyle='#efe9dc';ctx.fillRect(0,0,360,640);
  font(ctx,11,SANS,700);ctx.fillStyle=ink;spaced(ctx,'PARTIDA A '+data.target,30,SAFE_TOP+14,2);
  if(assets.logo){const h=26,w=h*assets.logo.width/assets.logo.height;ctx.drawImage(assets.logo,330-w,SAFE_TOP-4,w,h);}
  font(ctx,42,SERIF,400,'italic');ctx.fillStyle=ink;ctx.fillText(fit(ctx,'Ganó '+win.name,300),30,SAFE_TOP+70);
  const row=(s,y,muted)=>{font(ctx,112,ANTON);ctx.fillStyle=muted?'rgba(15,59,43,.27)':ink;ctx.fillText(String(s.points),30,y);const nx=30+ctx.measureText(String(s.points)).width+16;
    font(ctx,17,SANS,800);ctx.fillStyle=muted?soft:ink;ctx.fillText(fit(ctx,s.name,330-nx),nx,y-58);
    if(show.flowers&&s.flowers!=null)flowers(ctx,s.flowers,nx,y-46,17,muted?soft:gold,soft);};
  row(win,SAFE_TOP+184,false);row(lose,SAFE_TOP+290,true);
  // From the bottom up: footer, points, between you.
  let y=SAFE_BOTTOM-4;font(ctx,11,SANS,800);ctx.fillStyle=ink;
  if(show.date)spaced(ctx,dateText(today()),30,y,2);spaced(ctx,'TRUCOURUGUAYO.UY',330,y,2,'right');y-=30;
  if(show.points&&win.breakdown){const b=win.breakdown;legend(ctx,pointsLegend(data,[ink,gold,'#c0577a']).filter(([l])=>b[l.toLowerCase()]),30,y,ink);segBar(ctx,30,y-26,300,10,[b.truco,b.envido,b.flor],[ink,gold,'#c0577a']);
    font(ctx,10,SANS,800);ctx.fillStyle=soft;spaced(ctx,('Cómo hizo sus '+win.points+' '+win.name).toUpperCase(),30,y-36,2);y-=66;}
  if(show.versus&&data.versus){pips(ctx,data.versus.last,30,y-12,12,ink,'rgba(15,59,43,.33)');font(ctx,10,SANS,800);ctx.fillStyle=soft;spaced(ctx,'ENTRE USTEDES · '+data.versus.won+' A '+data.versus.lost,30,y-22,2);}
}
function avatar(ctx,img,name,x,y,r,ring){
  ctx.save();ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.fillStyle='#2c5a47';ctx.fill();ctx.clip();
  if(img){const s=Math.max(2*r/img.width,2*r/img.height);ctx.drawImage(img,x-img.width*s/2,y-img.height*s/2,img.width*s,img.height*s);}
  else{font(ctx,r,SANS,800);ctx.fillStyle='#f2efe6';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText((name||'?')[0].toUpperCase(),x,y+1);ctx.textAlign='left';ctx.textBaseline='alphabetic';}
  ctx.restore();ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.lineWidth=2;ctx.strokeStyle=ring;ctx.stroke();
}
function drawNoche(ctx,data,show,assets){
  const gold='#d9b66a',{win,lose}=sides(data);
  ctx.fillStyle='#0c1210';ctx.fillRect(0,0,360,640);
  const g=ctx.createRadialGradient(180,SAFE_TOP+40,10,180,SAFE_TOP+40,260);g.addColorStop(0,'rgba(201,164,90,.22)');g.addColorStop(1,'rgba(201,164,90,0)');ctx.fillStyle=g;ctx.fillRect(0,0,360,640);
  if(assets.logo){const h=28,w=h*assets.logo.width/assets.logo.height;ctx.drawImage(assets.logo,180-w/2,SAFE_TOP-2,w,h);}
  font(ctx,11,ROUND,700);ctx.fillStyle=gold;spaced(ctx,'PARTIDA A '+data.target+(show.date?' · '+dateText(today(),'.'):''),180,SAFE_TOP+52,3,'center');
  font(ctx,68,ROUND,800);ctx.textAlign='center';const a=String(win.points),b=String(lose.points),wa=ctx.measureText(a).width,wb=ctx.measureText(b).width,gap=48,total=wa+gap+wb,x0=180-total/2;
  ctx.fillStyle='#f2efe6';ctx.fillText(a,x0+wa/2,SAFE_TOP+124);ctx.fillStyle='rgba(255,255,255,.35)';ctx.fillText(b,x0+wa+gap+wb/2,SAFE_TOP+124);
  ctx.fillStyle='rgba(255,255,255,.25)';rr(ctx,x0+wa+gap/2-11,SAFE_TOP+100,22,4,2);ctx.fill();ctx.textAlign='left';
  [[win,95,gold,'#f2efe6'],[lose,265,'rgba(255,255,255,.3)','rgba(242,239,230,.7)']].forEach(([s,x,ring,c])=>{
    avatar(ctx,assets.avatars?.[s.seat],s.name,x,SAFE_TOP+170,26,ring);
    font(ctx,15,SANS,700);ctx.fillStyle=c;ctx.textAlign='center';ctx.fillText(fit(ctx,s.name,150),x,SAFE_TOP+218);ctx.textAlign='left';
    if(show.flowers&&s.flowers!=null)flowers(ctx,s.flowers,x,SAFE_TOP+228,16,gold,'rgba(255,255,255,.45)','center');
  });
  font(ctx,10,ROUND,500);ctx.fillStyle='rgba(255,255,255,.45)';spaced(ctx,'TRUCOURUGUAYO.UY',180,SAFE_BOTTOM-2,3,'center');
  const rows=[];if(show.versus&&data.versus)rows.push('versus');if(show.points&&data.sides.every(s=>s.breakdown))rows.push('points');
  if(!rows.length)return;
  const h=(rows.includes('versus')?52:0)+(rows.includes('points')?92:0)+18,top=SAFE_BOTTOM-24-h;
  rr(ctx,28,top,304,h,18);ctx.strokeStyle='rgba(255,255,255,.12)';ctx.lineWidth=1;ctx.stroke();let y=top+24;
  const cap=(t,yy)=>{font(ctx,10,SANS,800);ctx.fillStyle='rgba(242,239,230,.55)';spaced(ctx,t,44,yy,2);};
  if(rows.includes('versus')){cap('ENTRE USTEDES',y);font(ctx,13,ROUND,700);ctx.fillStyle='#f2efe6';ctx.textAlign='right';ctx.fillText(data.versus.won+' · '+data.versus.lost,316,y);ctx.textAlign='left';pips(ctx,data.versus.last,44,y+10,12,gold,'rgba(255,255,255,.25)');y+=52;}
  if(rows.includes('points')){const colors=[gold,'#8fd1b0','#f08aa6'];cap('PUNTOS',y);const max=Math.max(...data.sides.map(s=>s.points),1);
    [win,lose].forEach((s,i)=>{const yy=y+16+i*22,b=s.breakdown;font(ctx,12,SANS,700);ctx.fillStyle=i?'rgba(242,239,230,.6)':'#f2efe6';ctx.fillText(fit(ctx,s.name,64),44,yy+9);
      segBar(ctx,114,yy,170*s.points/max,10,[b.truco,b.envido,b.flor],colors);ctx.textAlign='right';ctx.fillText(String(s.points),316,yy+9);ctx.textAlign='left';});
    legend(ctx,pointsLegend(data,colors),44,y+72,'rgba(242,239,230,.8)');}
}
function drawBloque(ctx,data,show){
  const green='#1f6b4c',cream='#f4efe3',ink='#163d2e',{win,lose}=sides(data);
  ctx.fillStyle=green;ctx.fillRect(0,0,360,640);
  font(ctx,11,SANS,800);ctx.fillStyle='#fff';spaced(ctx,(show.date?dateText(today(),'.')+' · ':'')+'A '+data.target,28,SAFE_TOP+12,2);
  spaced(ctx,'TRUCO URUGUAYO',332,SAFE_TOP+12,2,'right');
  const line=(s,y,top)=>{ctx.globalAlpha=top?1:.55;font(ctx,100,ANTON);ctx.fillStyle='#fff';ctx.textAlign='right';ctx.fillText(String(s.points),332,y);const nw=ctx.measureText(String(s.points)).width;ctx.textAlign='left';
    if(top){font(ctx,10,SANS,800);spaced(ctx,'GANÓ',28,y-40,2);}
    font(ctx,36,SERIF);ctx.fillText(fit(ctx,s.name,304-nw-12),28,y-6);ctx.globalAlpha=1;
    if(top){ctx.fillRect(28,y+10,304,2);}};
  line(win,SAFE_TOP+134,true);line(lose,SAFE_TOP+256,false);
  const blocks=[];if(show.flowers&&data.sides.every(s=>s.flowers!=null))blocks.push('flowers');if(show.versus&&data.versus)blocks.push('versus');
  const top=SAFE_TOP+286;rr(ctx,0,top,360,640-top+30,26);ctx.fillStyle=cream;ctx.fill();
  let y=top+34;const cap=(t,x,yy)=>{font(ctx,10,SANS,800);ctx.fillStyle='rgba(22,61,46,.55)';spaced(ctx,t,x,yy,2);};
  if(blocks.includes('flowers')){const x=28,w=blocks.includes('versus')?140:304;cap('FLORES',x,y);[win,lose].forEach((s,i)=>{const yy=y+22+i*24;font(ctx,13,SANS,700);ctx.fillStyle=ink;ctx.fillText(fit(ctx,s.name,w-70),x,yy);
    if(s.flowers)flowers(ctx,s.flowers,x+w,yy-12,15,green,'rgba(22,61,46,.45)','right');else{ctx.fillStyle='rgba(22,61,46,.4)';ctx.textAlign='right';ctx.fillText('—',x+w,yy);ctx.textAlign='left';}});}
  if(blocks.includes('versus')){const x=blocks.includes('flowers')?192:28;cap('ENTRE USTEDES',x,y);font(ctx,40,ANTON);ctx.fillStyle=ink;const t=String(data.versus.won);ctx.fillText(t,x,y+46);let cx=x+ctx.measureText(t).width;ctx.fillStyle='rgba(22,61,46,.3)';ctx.fillText(' – ',cx,y+46);cx+=ctx.measureText(' – ').width;ctx.fillStyle=ink;ctx.fillText(String(data.versus.lost),cx,y+46);}
  if(blocks.length)y+=72;
  if(show.versus&&data.versus){pips(ctx,data.versus.last,28,y,12,green,'rgba(22,61,46,.25)');y+=30;}
  if(show.points&&win.breakdown&&y<SAFE_BOTTOM-60){const b=win.breakdown,colors=[green,'#b08a3e','#c0577a'];cap(('CÓMO HIZO SUS '+win.points+' '+win.name).toUpperCase(),28,y+4);segBar(ctx,28,y+14,304,10,[b.truco,b.envido,b.flor],colors);legend(ctx,pointsLegend(data,colors).filter(([l])=>b[l.toLowerCase()]),28,y+42,ink);}
  font(ctx,10,SANS,800);ctx.fillStyle=green;spaced(ctx,'TRUCOURUGUAYO.UY',28,SAFE_BOTTOM-4,2);spaced(ctx,'JUGÁ GRATIS',332,SAFE_BOTTOM-4,2,'right');
}

// ---------- the last hand, as a short film ----------
const CALL_NAMES=['¡TRUCO!','¡RETRUCO!','¡VALE CUATRO!'];
const other=seat=>seat==='player1'?'player2':'player1';
// The calls of the hand from how far the truco went and who raised last (they take turns).
function callLines(hand){
  const n=Math.max(0,Math.min(3,Number(hand.trucoLevel||1)-1));if(!n||!hand.lastCaller)return [];
  const callers=[];let c=hand.lastCaller;for(let i=n-1;i>=0;i--){callers[i]=c;c=other(c);}
  const lines=[{seat:callers[0],text:CALL_NAMES[0]}];
  for(let i=1;i<n;i++)lines.push({seat:callers[i],text:i===1?'¡QUIERO RETRUCO!':CALL_NAMES[i]});
  lines.push({seat:other(callers[n-1]),text:'¡QUIERO!'});
  return lines;
}
// When each thing happens. The table starts with the cards already played, the last card of the
// round before the last comes in, then the calls, then the last round card by card.
export function handTimeline(hand){
  const rounds=hand.rounds.filter(r=>r.played.length),events=[];let t=1.4;
  const last=rounds.length-1,lines=callLines(hand);
  rounds.forEach((r,i)=>r.played.forEach((p,j)=>{p.round=i;p.order=j;p.at=-1;}));
  if(last>=1){const prev=rounds[last-1].played,p=prev[prev.length-1];p.at=t;events.push({kind:'card',p});t+=1.6;}
  lines.forEach(l=>{events.push({kind:'call',...l,at:t,until:t+1.15});t+=1.3;});
  if(lines.length)t+=.3;
  rounds[last]?.played.forEach((p,j,list)=>{p.at=t;p.slow=j===list.length-1;t+=p.slow?2.2:1.6;});
  const end=t+.2;
  return {rounds,lines,cards:rounds.flatMap(r=>r.played),events,plusAt:end,tallyAt:end+.2,tallyEnd:end+1.4,duration:end+3.2,
    finalCard:rounds[last]?.played.at(-1)||null};
}
const SUIT_GROUP={'♦':0,'♥':3,'♠':6,'♣':9};
function drawCard(ctx,assets,card,x,y,w,h,rot,{dim=0,glow=false,alpha=1}={}){
  if(!card)return;const index=Number(card.rank)-1,img=assets.cards[(SUIT_GROUP[card.suit]??6)+Math.floor(index/4)+1];
  ctx.save();ctx.globalAlpha=alpha;ctx.translate(x,y);ctx.rotate(rot*Math.PI/180);
  ctx.shadowColor='rgba(0,0,0,.55)';ctx.shadowBlur=14;ctx.shadowOffsetY=6;rr(ctx,-w/2,-h/2,w,h,6);ctx.fillStyle='#f5f0df';ctx.fill();ctx.shadowColor='transparent';
  if(glow){ctx.shadowColor='rgba(232,201,131,.8)';ctx.shadowBlur=22;rr(ctx,-w/2,-h/2,w,h,6);ctx.lineWidth=3;ctx.strokeStyle='#e8c983';ctx.stroke();ctx.shadowColor='transparent';}
  ctx.save();rr(ctx,-w/2,-h/2,w,h,6);ctx.clip();
  if(img){const cw=img.width/4;ctx.drawImage(img,(index%4)*cw,0,cw,img.height,-w/2,-h/2,w,h);}
  if(dim){ctx.fillStyle=`rgba(0,0,0,${dim})`;ctx.fillRect(-w/2,-h/2,w,h);}
  ctx.restore();ctx.restore();
}
function drawBack(ctx,assets,x,y,w,h,rot=0,alpha=1){
  const img=assets.back;ctx.save();ctx.globalAlpha=alpha;ctx.translate(x,y);ctx.rotate(rot*Math.PI/180);ctx.shadowColor='rgba(0,0,0,.5)';ctx.shadowBlur=10;ctx.shadowOffsetY=4;
  rr(ctx,-w/2,-h/2,w,h,6);ctx.fillStyle='#7a1f2b';ctx.fill();ctx.shadowColor='transparent';ctx.clip();
  if(img){const cw=img.width/3;ctx.drawImage(img,2*cw,0,cw,img.height,-w/2,-h/2,w,h);}ctx.restore();
}
// Tally squares as on the table: four sides, then the diagonal; "malas" above the line.
function tallyColumn(ctx,x,y,points,target,size,color){
  const boxes=Math.ceil(target/5),half=target>=20?boxes/2:boxes,gap=size*.42;ctx.strokeStyle=color;ctx.lineWidth=Math.max(1.6,size*.17);ctx.lineCap='round';
  const n=Math.min(points,target);let cy=y;
  for(let b=0;b<boxes;b++){if(b===half&&half<boxes)cy+=gap*1.4;const c=clamp(n-b*5,0,5);const s=size,l=x,t=cy;
    // A box partly drawn (the points being added) is drawn stroke by stroke.
    const sides=[[l,t,l,t+s],[l,t+s,l+s,t+s],[l+s,t+s,l+s,t],[l+s,t,l,t],[l,t+s,l+s,t]];
    ctx.globalAlpha=.16;ctx.beginPath();sides.slice(0,4).forEach(([a,bb,c2,d])=>{ctx.moveTo(a,bb);ctx.lineTo(c2,d);});ctx.stroke();ctx.globalAlpha=1;
    const whole=Math.floor(c),part=c-whole;ctx.beginPath();sides.slice(0,whole).forEach(([a,bb,c2,d])=>{ctx.moveTo(a,bb);ctx.lineTo(c2,d);});
    if(part>0&&whole<5){const [a,bb,c2,d]=sides[whole];ctx.moveTo(a,bb);ctx.lineTo(a+(c2-a)*part,bb+(d-bb)*part);}ctx.stroke();
    cy+=size+gap;}
  return cy-y;
}
// The film at time t (seconds), on the 360x640 grid.
function drawHandFrame(ctx,data,assets,tl,t){
  const hand=data.hand,me=hand.me,rival=other(me),names={[me]:data.sides.find(s=>s.seat===me),[rival]:data.sides.find(s=>s.seat===rival)};
  ctx.fillStyle='#0c1210';ctx.fillRect(0,0,360,640);
  // The table: 332x432 drawn at 0.72 in the middle, between the safe lines.
  const S=.72,TX=(360-332*S)/2,TY=SAFE_TOP;
  ctx.save();ctx.translate(TX,TY);ctx.scale(S,S);
  rr(ctx,0,0,332,432,22);ctx.save();ctx.clip();
  const felt=ctx.createRadialGradient(166,216,10,166,216,300);felt.addColorStop(0,'#246047');felt.addColorStop(.58,'#123a2b');felt.addColorStop(1,'#06150f');ctx.fillStyle=felt;ctx.fillRect(0,0,332,432);
  // Camera: a slow push on the round that closes and a close-up on the last card.
  const SLOT=[184,198,212],TOP=150,BOT=262,CX=166,CY=216;let z=1.04,fx=CX,fy=CY,shake=0;
  const prev=tl.events.find(e=>e.kind==='card');
  if(prev){const k=Math.sin(Math.PI*prog(t,prev.p.at+.1,prev.p.at+1.4));z+=.22*k;fx+=(SLOT[prev.p.round%3]-CX)*k;fy+=((prev.p.seat===me?BOT:TOP)-CY)*.5*k;}
  const fin=tl.finalCard;if(fin){const k=ease.inOut(prog(t,fin.at+.1,fin.at+.9))*(1-ease.inOut(prog(t,fin.at+2,fin.at+2.7)));z+=1*k;fx+=(SLOT[fin.round%3]-CX)*k;fy+=((fin.seat===me?BOT:TOP)-CY)*k;}
  for(const e of tl.events)if(e.kind==='call'){const q=prog(t,e.at,e.at+.45);if(q>0&&q<1)shake+=Math.sin(q*44)*4*(1-q);}
  ctx.save();ctx.translate(CX+shake,CY);ctx.scale(z,z);ctx.translate(-fx,-fy);
  // Deck with the muestra under it, peeking toward the cards.
  const dk=ease.out(prog(t,.3,.8)),mx=46,my=240;
  drawCard(ctx,assets,hand.muestra,mx+28,my,58,90,90,{alpha:dk});for(let i=0;i<3;i++)drawBack(ctx,assets,mx+4+i*1.2,my-i*1.2,58,90,0,dk);
  const pre=ease.out(prog(t,.5,1));
  for(const p of tl.cards){
    const k=p.at<0?1:ease.out(prog(t,p.at,p.at+(p.slow?1.3:.75)));if(k<=0)continue;
    const mine=p.seat===me,x=SLOT[p.round%3],y=(mine?BOT:TOP)+[-4,0,4][p.round%3],from=mine?470:-130;
    const r=(mine?[-8,5,-2]:[7,-5,2])[p.round%3];
    const next=tl.cards.find(q=>q.seat===p.seat&&q.round===p.round+1),nk=!next?0:next.at<0?1:ease.out(prog(t,next.at,next.at+(next.slow?1.3:.75)));
    const won=tl.rounds[p.round].winner===p.seat&&(p.at<0||t>p.at+.8);
    drawCard(ctx,assets,p.card,x+(1-k)*(mine?-40:40),y+(from-y)*(1-k),58,90,r+(1-k)*(mine?-25:25),{dim:.38*nk,glow:won&&nk<.2,alpha:p.at<0?pre:1});
  }
  // Sparks around the last card.
  if(fin){for(let i=0;i<20;i++){const a=i/20*Math.PI*2,k=prog(t,fin.at+.95+i*.015,fin.at+1.9+i*.015);if(k<=0||k>=1)continue;const r=30+110*ease.out(k);
    ctx.globalAlpha=1-k;ctx.fillStyle='#ffe6a6';ctx.beginPath();ctx.arc(SLOT[fin.round%3]+Math.cos(a)*r,(fin.seat===me?BOT:TOP)+Math.sin(a)*r*.8,2,0,Math.PI*2);ctx.fill();ctx.globalAlpha=1;}}
  ctx.restore();
  // Flash when a winning card lands.
  const flashes=tl.cards.filter(p=>p.at>=0&&tl.rounds[p.round].winner===p.seat).map(p=>p.at+(p.slow?1:.6));
  const fl=flashes.reduce((a,at)=>Math.max(a,t>=at?1-prog(t,at,at+.3):0),0);if(fl){ctx.fillStyle=`rgba(255,255,255,${.28*fl})`;ctx.fillRect(0,0,332,432);}
  const vig=ctx.createRadialGradient(166,216,140,166,216,300);vig.addColorStop(0,'rgba(0,0,0,0)');vig.addColorStop(1,'rgba(0,0,0,.7)');ctx.fillStyle=vig;ctx.fillRect(0,0,332,432);
  // Names, each on their side.
  [[rival,34],[me,398]].forEach(([seat,y])=>{const s=names[seat];font(ctx,13,SANS,800);const w=ctx.measureText(s.name).width;const x=166-(w+34)/2;
    avatar(ctx,assets.avatars?.[seat],s.name,x+13,y,13,seat===me?'#e8c983':'rgba(255,255,255,.35)');ctx.fillStyle='#fff';ctx.fillText(s.name,x+34,y+5);});
  // Tally, top left.
  const size=Math.min(13,250/(Math.ceil(data.target/5)*1.5));
  const tallyAdd=ease.inOut(prog(t,tl.tallyAt,tl.tallyEnd));
  rr(ctx,10,40,54,Math.min(330,40+Math.ceil(data.target/5)*(size*1.42)+10),10);ctx.fillStyle='rgba(0,0,0,.55)';ctx.fill();ctx.strokeStyle='rgba(255,255,255,.1)';ctx.lineWidth=1;ctx.stroke();
  font(ctx,9,SANS,800);ctx.fillStyle='#cfd8d1';ctx.textAlign='center';ctx.fillText(names[me].name.slice(0,4).toUpperCase(),24,54);ctx.fillText(names[rival].name.slice(0,4).toUpperCase(),50,54);ctx.textAlign='left';
  [[me,17,'#e8c983'],[rival,43,'#cfd8d1']].forEach(([seat,x,c])=>tallyColumn(ctx,x,62,hand.before[seat]+hand.gained[seat]*tallyAdd,data.target,size,c));
  // Calls, on the side of whoever says them.
  for(const e of tl.events)if(e.kind==='call'){const k=prog(t,e.at,e.at+.35);if(k<=0||t>e.until)continue;const o=clamp(k*3)*(1-prog(t,e.until-.25,e.until)),s=ease.back(k)*(1.15-.15*k);
    ctx.save();ctx.globalAlpha=o;font(ctx,22,ROUND,900);const fitK=Math.min(1,250/ctx.measureText(e.text).width);ctx.translate(195,e.seat===me?352:84);ctx.scale(s*fitK,s*fitK);ctx.textAlign='center';ctx.fillStyle='#3b2b07';ctx.fillText(e.text,0,3);ctx.fillStyle='#e8c983';ctx.fillText(e.text,0,0);ctx.restore();}
  // +N, small, next to the tally.
  const gained=hand.gained[data.winnerSeat]||0,pk=prog(t,tl.plusAt,tl.plusAt+.35);
  if(gained&&pk>0){ctx.save();ctx.globalAlpha=clamp(pk*3);ctx.translate(74,74);ctx.scale(ease.back(pk),ease.back(pk));font(ctx,17,ROUND,900);const txt='+'+gained,w=ctx.measureText(txt).width+18;
    rr(ctx,0,-14,w,28,9);ctx.fillStyle='#f0d596';ctx.fill();ctx.lineWidth=2;ctx.strokeStyle='#10241b';ctx.stroke();ctx.fillStyle='#10241b';ctx.fillText(txt,9,7);ctx.restore();}
  // Letterbox bars slide in and out.
  const bars=ease.out(prog(t,0,.6))*(1-ease.inOut(prog(t,tl.duration-1.6,tl.duration-1)));ctx.fillStyle='#000';ctx.fillRect(0,-22+22*bars,332,22);ctx.fillRect(0,432-22*bars,332,22);
  ctx.restore();ctx.restore();
  // The result under the table.
  const done=t>=tl.tallyEnd,meSide=names[me],rivalSide=names[rival],add=tallyAdd;
  font(ctx,9,ROUND,700);ctx.fillStyle='#e8c983';spaced(ctx,done?('GANÓ '+names[data.winnerSeat].name).toUpperCase():'PARTIDA A '+data.target,180,412,4,'center');
  const score=seat=>Math.round(hand.before[seat]+hand.gained[seat]*add);
  font(ctx,34,ROUND,800);ctx.textAlign='center';const a=String(score(me)),b=String(score(rival));
  ctx.fillStyle=hand.gained[me]&&add>0?'#e8c983':'#fff';ctx.fillText(a,140,452);
  ctx.fillStyle='rgba(255,255,255,.35)';ctx.fillText(b,230,452);ctx.fillStyle='rgba(255,255,255,.25)';rr(ctx,178,438,14,3,2);ctx.fill();
  [[meSide,74,1],[rivalSide,286,.7]].forEach(([s,x,o])=>{font(ctx,13,SANS,800);ctx.globalAlpha=o;ctx.fillStyle='#fff';ctx.fillText(fit(ctx,s.name,88),x,430);ctx.globalAlpha=1;
    if(data.show.flowers&&s.flowers!=null)flowers(ctx,s.flowers,x,440,13,'#e8c983','rgba(255,255,255,.4)','center');});
  ctx.textAlign='left';
  if(data.show.versus&&data.versus){rr(ctx,40,478,280,30,14);ctx.strokeStyle='rgba(255,255,255,.1)';ctx.stroke();font(ctx,9,SANS,800);ctx.fillStyle='rgba(255,255,255,.55)';spaced(ctx,'ENTRE USTEDES · '+data.versus.won+' A '+data.versus.lost,52,496,2);
    pips(ctx,data.versus.last,308-data.versus.last.length*14,487,9,'#e8c983','rgba(255,255,255,.25)');}
  font(ctx,9,ROUND,500);ctx.fillStyle='rgba(255,255,255,.4)';spaced(ctx,'TRUCOURUGUAYO.UY',180,SAFE_BOTTOM-4,3,'center');
}

// ---------- assets and drawing ----------
let fontsReady=null;
function loadFonts(document){
  fontsReady??=(async()=>{
    if(!document.querySelector('link[data-share-fonts]')){const l=document.createElement('link');l.rel='stylesheet';l.href=FONTS_CSS;l.dataset.shareFonts='1';document.head.append(l);
      await new Promise(r=>{l.onload=r;l.onerror=r;setTimeout(r,3000);});}
    await Promise.race([Promise.all(['400 40px Anton','italic 400 40px "Instrument Serif"','400 40px "Instrument Serif"','800 20px Manrope','700 20px Manrope','800 20px Unbounded','900 20px Unbounded','700 20px Unbounded','500 20px Unbounded'].map(f=>document.fonts?.load(f).catch(()=>null))),new Promise(r=>setTimeout(r,3500))]);
  })();
  return fontsReady;
}
async function loadAssets(data){
  const logo=await loadImage('assets/truco-uruguayo.png').catch(()=>null);
  const avatars={};await Promise.all(data.sides.map(async s=>{if(s.avatar)avatars[s.seat]=await loadImage(s.avatar,/^https?:/.test(s.avatar)&&!s.avatar.startsWith(location.origin)).catch(()=>null);}));
  const cards={};let back=null;
  if(data.hand){const need=new Set(data.hand.rounds.flatMap(r=>r.played.map(p=>p.card)).concat(data.hand.muestra||[]).filter(Boolean).map(c=>(SUIT_GROUP[c.suit]??6)+Math.floor((Number(c.rank)-1)/4)+1));
    await Promise.all([...need].map(async n=>{cards[n]=await loadImage('assets/cards/'+n+'.jpg').catch(()=>null);}));back=await loadImage('assets/cards/13.jpg').catch(()=>null);}
  return {logo,avatars,cards,back};
}
export function drawDesign(canvas,design,data,show,assets,t=0,tl=null){
  const ctx=canvas.getContext('2d');ctx.setTransform(K,0,0,K,0,0);ctx.textAlign='left';ctx.textBaseline='alphabetic';ctx.globalAlpha=1;
  if(design==='poster')drawPoster(ctx,data,show,assets);
  else if(design==='noche')drawNoche(ctx,data,show,assets);
  else if(design==='bloque')drawBloque(ctx,data,show,assets);
  else if(design==='video')drawHandFrame(ctx,{...data,show},assets,tl,t);
  ctx.setTransform(1,0,0,1,0,0);
}
function videoType(){
  if(typeof MediaRecorder==='undefined')return null;
  return ['video/mp4;codecs=avc1.42E01F','video/mp4;codecs=avc1','video/mp4','video/webm;codecs=vp9','video/webm;codecs=vp8','video/webm'].find(t=>MediaRecorder.isTypeSupported?.(t))||null;
}
// Records the film in real time from the canvas (the browser has no faster way to encode it).
async function recordVideo(canvas,draw,duration,onProgress){
  const type=videoType();if(!type||!canvas.captureStream)throw new Error('no-video');
  const stream=canvas.captureStream(30),rec=new MediaRecorder(stream,{mimeType:type,videoBitsPerSecond:6_000_000}),chunks=[];
  rec.ondataavailable=e=>{if(e.data?.size)chunks.push(e.data);};
  const stopped=new Promise(r=>{rec.onstop=r;});
  draw(0);rec.start(250);const start=performance.now();
  await new Promise(resolve=>{const tick=()=>{const t=(performance.now()-start)/1000;draw(Math.min(t,duration));onProgress?.(Math.min(1,t/duration));if(t>=duration){resolve();return;}requestAnimationFrame(tick);};
    // Hidden tabs slow requestAnimationFrame down; a timer keeps the frames coming.
    tick();const timer=setInterval(()=>{if(document.hidden){const t=(performance.now()-start)/1000;draw(Math.min(t,duration));}},1000/30);stopped.then(()=>clearInterval(timer));});
  rec.stop();await stopped;stream.getTracks().forEach(tr=>tr.stop());
  return new Blob(chunks,{type:type.split(';')[0]});
}

// Gives back 'tap' when the phone wants a new tap to share (iPhone, after the long recording); then askTap decides what to say.
async function shareBlob(blob,name,toast,{download=false,askTap=false}={}){
  try{
    if(!download&&globalThis.trucoNative?.shareImage&&blob.type.startsWith('image/')){
      const base64=await new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(String(r.result).split(',')[1]);r.onerror=reject;r.readAsDataURL(blob);});
      await globalThis.trucoNative.shareImage(base64,name);return;
    }
    const file=new File([blob],name,{type:blob.type});
    if(!download&&navigator.canShare?.({files:[file]})){await navigator.share({files:[file]});return;}
    const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),8000);
    toast(blob.type.startsWith('video/')?'Guardamos el video en tu dispositivo.':'Guardamos la imagen en tu dispositivo.');
  }catch(error){if(askTap&&error?.name==='NotAllowedError')return 'tap';if(error?.name!=='AbortError'&&!/cancel/i.test(error?.message||''))toast('No se pudo compartir.',true);}
}

// The picker. data(): the match (see app.js shareData); photo(): opens the camera flow.
export function installShareDesigns({$,document,toast,data:getData,photo}){
  const dialog=$('share-dialog'),canvas=$('share-canvas'),opts=$('share-options'),chips=$('share-chips'),busy=$('share-busy');
  let design='poster',show={versus:true,flowers:true,points:true,date:true},data=null,assets=null,tl=null,raf=0,playStart=0,recording=false;
  try{const s=JSON.parse(localStorage.getItem('truco-share')||'null');if(s?.design&&DESIGNS[s.design])design=s.design;if(s?.show)show={...show,...s.show};}catch{}
  const save=()=>{try{localStorage.setItem('truco-share',JSON.stringify({design,show}));}catch{}};
  const canVideo=()=>!!(data?.hand&&tl&&videoType()&&canvas.captureStream&&!globalThis.trucoNative);
  const available=key=>key==='versus'?!!data?.versus:key==='flowers'?data?.sides.every(s=>s.flowers!=null):key==='points'?data?.sides.every(s=>s.breakdown):true;
  function stop(){cancelAnimationFrame(raf);raf=0;}
  function render(){
    stop();label();if(!data||!assets)return;
    if(design==='video'){playStart=performance.now();const loop=()=>{const t=((performance.now()-playStart)/1000)%(tl.duration+.6);drawDesign(canvas,'video',data,show,assets,Math.min(t,tl.duration),tl);raf=requestAnimationFrame(loop);};loop();}
    else drawDesign(canvas,design,data,show,assets);
  }
  function renderOptions(){
    const items=[['photo','Sacar foto'],...Object.entries(DESIGNS).filter(([k])=>k!=='video'||canVideo())];
    opts.replaceChildren(...items.map(([key,label])=>{const b=document.createElement('button');b.type='button';b.className='share-opt share-opt-'+key+(key===design?' on':'');b.setAttribute('aria-pressed',String(key===design));
      b.innerHTML=`<span class="share-thumb" aria-hidden="true">${key==='photo'?'<svg viewBox="0 0 24 24"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>':key==='video'?'<svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>':key==='poster'?'20':key==='noche'?'20-16':'20'}</span>`;
      b.append(label);
      b.onclick=()=>{if(recording)return;if(key==='photo'){dialog.close();photo();return;}design=key;save();renderOptions();renderChips();render();};return b;}));
  }
  function renderChips(){
    chips.replaceChildren(...SHOW.filter(([k])=>available(k)&&!(design==='video'&&['points','date'].includes(k))).map(([key,label])=>{const b=document.createElement('button');b.type='button';b.className='share-chip'+(show[key]?' on':'');b.textContent=label;b.setAttribute('aria-pressed',String(!!show[key]));
      b.onclick=()=>{show={...show,[key]:!show[key]};save();renderChips();render();};return b;}));
  }
  async function open(){
    data=getData();if(!data){toast('No encontramos el resultado.',true);return;}
    tl=data.hand?.rounds?.some(r=>r.played.length)?handTimeline(data.hand):null;
    if(design==='video'&&!canVideo())design='poster';
    renderOptions();renderChips();busy.hidden=true;dialog.showModal();
    const ctx=canvas.getContext('2d');ctx.fillStyle='#0c1210';ctx.fillRect(0,0,W,H);
    await loadFonts(document);assets=await loadAssets(data);
    if(data.versusPromise){data.versusPromise.then(v=>{if(v&&dialog.open){data.versus=v;renderChips();render();}}).catch(()=>{});}
    renderOptions();render();
  }
  dialog.addEventListener('close',()=>{stop();film=null;label();});
  $('share-close').onclick=()=>{if(!recording)dialog.close();};
  const fileName=ext=>'truco-uruguayo-'+Date.now()+'.'+ext;
  // The finished film is kept while nothing in it changes: the next tap shares or saves it at once, without recording again.
  let film=null;
  const filmKey=()=>JSON.stringify([show,data?.versus||null]),filmReady=()=>film&&film.data===data&&film.key===filmKey();
  function label(){$('share-go').textContent=design==='video'&&filmReady()&&film.waiting?'Video listo: compartir':'Compartir';}
  async function output(download){
    if(!data||!assets||recording)return;
    // No await before this: the share must come straight from the tap.
    if(design==='video'&&filmReady()){const ready=film;await shareBlob(ready.blob,ready.name,toast,{download});if(!download)ready.waiting=false;label();return;}
    if(design!=='video'){const blob=await new Promise(r=>canvas.toBlob(r,'image/jpeg',.92));if(blob)await shareBlob(blob,fileName('jpg'),toast,{download});else toast('No se pudo preparar la imagen.',true);return;}
    recording=true;stop();busy.hidden=false;const bar=$('share-busy-bar');
    try{
      const blob=await recordVideo(canvas,t=>drawDesign(canvas,'video',data,show,assets,t,tl),tl.duration,p=>{bar.style.width=Math.round(p*100)+'%';});
      busy.hidden=true;recording=false;
      film={blob,name:fileName(blob.type.includes('mp4')?'mp4':'webm'),data,key:filmKey(),waiting:false};render();
      // Sharing needs a fresh tap after the long recording on some phones: the button says so.
      film.waiting=await shareBlob(blob,film.name,toast,{download,askTap:true})==='tap';label();
    }catch(error){console.error('[truco:share-video]',error);toast('No se pudo armar el video en este dispositivo.',true);busy.hidden=true;recording=false;render();}
  }
  $('share-go').onclick=()=>output(false);
  $('share-download').onclick=()=>output(true);
  $('share-download').hidden=!!globalThis.trucoNative;
  return {open};
}
