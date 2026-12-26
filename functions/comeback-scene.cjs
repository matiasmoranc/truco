'use strict';
// The video "La remontada del día" (an Instagram story): a real game where one of the two was far behind and won.
// buildScene turns the record of a game (functions/hand-log.cjs) into what happens at each second and draw(t), the picture
// of that second. The hands before the comeback go by fast, only with the points; from there on the table is seen: the
// scorer with sticks, one player up on the right, who came back down on the left, the deck with the muestra, the cards in
// the middle and, beside each name, everything that was sung, answered and won.
const {esc,svgText:T,frame,exactWidth:width,shortName}=require('./division-post.cjs');
// The same as in functions/game-referee.cjs, where they live inside the referee (a test compares them).
function pieceOrder(card, muestra) {
  if (!muestra) return 0;
  let rank = Number(card.rank);
  if (card.suit !== muestra.suit) return 0;
  if ([2,4,5,10,11].includes(Number(muestra.rank))) {
    if (rank === Number(muestra.rank)) rank = 12;
    else if (rank === 12) rank = Number(muestra.rank);
  }
  return ({2:5,4:4,5:3,11:2,10:1})[rank] || 0;
}
function cardStrength(card, muestra) {
  const piece = pieceOrder(card, muestra);
  if (piece) return 100 + piece;
  const matas = {'♠-1':90,'♣-1':89,'♠-7':88,'♦-7':87};
  const mata = matas[`${card.suit}-${card.rank}`];
  if (mata) return mata;
  const common = {3:80,2:70,1:60,12:50,11:40,10:30,7:20,6:10,5:5,4:0};
  return common[card.rank] || 0;
}
const MAX=58.8,FPS=30;// a story lasts 60 seconds at most
const parseCard=c=>({rank:parseInt(c,10),suit:String(c).replace(/^\d+/,'')});
const list=x=>Array.isArray(x)?x.filter(Boolean):Object.values(x||{});
const handsOf=m=>list(m.hands).sort((a,b)=>a.n-b.n);

// The comeback starts at the biggest difference while the rival had at least LEAD % of the points of the game (with the same
// difference, when the rival was nearer to winning): {w, l: seats, at: hands played by then, low: [points, rival's], diff}.
// Null when there is none, or the record is not a 1 vs 1 game played to the end with every hand written down.
const LEAD=65;
function comeback(m){
 if(!m||m.mode==='2v2'||m.status!=='settled'||m.reason)return null;
 const p=m.players||{},w=['player1','player2'].find(s=>p[s]?.uid&&p[s].uid===m.winner),l=w==='player1'?'player2':'player1',goal=Number(m.targetPoints),hands=handsOf(m);
 if(!w||!p[l]?.uid||!goal||!hands.length||hands.some(h=>!h.result))return null;
 const path=[[0,0]];for(const h of hands){const [a,b]=path.at(-1);path.push([a+(Number(h.result.totals?.[w])||0),b+(Number(h.result.totals?.[l])||0)]);}
 const end=path.at(-1);if(end[0]!==Number(m.scores?.[w])||end[1]!==Number(m.scores?.[l])||end[0]<goal)return null;
 let at=-1,diff=0;path.slice(0,-1).forEach(([a,b],i)=>{if(b*100>=goal*LEAD&&b>a&&b-a>=diff){diff=b-a;at=i;}});
 return at<0?null:{w,l,at,low:path[at],final:end,diff};
}
// What the table says (functions/game-referee.cjs) -> [what is read, the recording of the voice].
const SAY={flor:'¡Flor!',truco:'¡Truco!',retruco:'¡Retruco!','vale cuatro':'¡Vale cuatro!',envido:'¡Envido!','real envido':'¡Real envido!','falta envido':'¡Falta envido!'};
function callOf(x){
 let k=x.match(/^canta (.+)\.$/)?.[1];
 if(k&&SAY[k])return [SAY[k],k.replace(/ /g,'-')];
 if(k&&/^\d+ (tantos?|son mejores|de flor)$/.test(k))return [k[0].toUpperCase()+k.slice(1),k.replace(/ /g,'-')];
 if(x===': son buenas.')return ['Son buenas','son-buenas'];
 if(x==='dice QUIERO'||x.startsWith('quiere.'))return ['¡Quiero!','quiero'];
 if(x==='no quiere.')return ['No quiero','no-quiero'];
 if(x.startsWith('responde contra flor al resto'))return ['¡Contra flor al resto!','contra-flor-al-resto'];
 if(x.startsWith('responde con flor envido'))return ['¡Con flor envido!','con-flor-envido'];
 if(x.startsWith('responde: la mía es flor'))return ['La mía es flor','la-mia-es-flor'];
 if(x.startsWith('se fue al mazo'))return ['Me voy al mazo','me-voy-al-mazo'];
 return null;
}
// Everything that happened in a hand, in order. q is 'w' (who came back) or 'r' (the rival).
function eventsOf(m,h,until,info){
 const name={w:m.players[info.w].name,r:m.players[info.l].name},longest=name.w.length>=name.r.length?['w','r']:['r','w'],ev=[],muestra=parseCard(h.muestra);
 const plays=list(h.plays).map(p=>{const [n,card,at]=p.split(':');return {q:'player'+n===info.w?'w':'r',card,at:h.at+Number(at)*1000};});
 plays.forEach((p,i)=>{
  ev.push({at:p.at,o:0,play:[p.q,p.card]});
  // Every two cards a round ends; with the same strength nobody wins it.
  if(i%2){const a=plays[i-1],d=cardStrength(parseCard(a.card),muestra)-cardStrength(parseCard(p.card),muestra);ev.push({at:p.at,o:1,round:d===0?'tie':d>0?a.q:p.q});}
 });
 for(const f of list(m.feed)){
  if(f.at<h.at||f.at>=until)continue;
  const q=longest.find(q=>f.text.startsWith(name[q]+' ')||f.text.startsWith(name[q]+':'));if(!q)continue;
  const rest=f.text.slice(name[q].length),x=rest.startsWith(':')?rest:rest.slice(1),plus=x.match(/\(\+(\d+)\)\.$/),call=callOf(x);
  if(plus)ev.push({at:f.at,o:3,points:[q,Number(plus[1])]});
  else if(call)ev.push({at:f.at,o:2,call:[q,...call]});
  const other=longest.find(q=>x.startsWith('no quiere. '+name[q]+' suma '));
  if(other)ev.push({at:f.at,o:3,points:[other,Number(x.match(/ suma (\d+)\.$/)?.[1])||0]});
 }
 return ev.sort((a,b)=>a.at-b.at||a.o-b.o);
}
// Whether the cards of the whole comeback were written down: at least two for each round the table announced.
function hasCards(m,info=comeback(m)){
 if(!info)return false;const hands=handsOf(m),names=[m.players[info.w].name,m.players[info.l].name];
 return hands.slice(info.at).every((h,i,all)=>{const until=all[i+1]?.at??Infinity,wins=list(m.feed).filter(f=>f.at>=h.at&&f.at<until&&names.some(n=>f.text===n+' se lleva la ronda.')).length;return list(h.plays).length>=wins*2;})&&hands.slice(info.at).some(h=>list(h.plays).length);
}
function timeline(m,info){
 const hands=handsOf(m),goal=Number(m.targetPoints),events=hands.map((h,i)=>eventsOf(m,h,hands[i+1]?.at??Infinity,info)),lastHand=hands.length-1;
 const total=h=>({w:Number(h.result.totals?.[info.w])||0,r:Number(h.result.totals?.[info.l])||0});
 function build(K,skip){
  const steps=[{t:0,s:[0,0],dur:.3}],caps=[],voices=[],cards=[],shown=[],snaps=[],gains=[];let t=1.2,s=[0,0],low=0,go=0,last=0,win=0;
  const tell=(q,n,d)=>{if(!n)return;for(const g of gains)if(g.q===q&&g.b>t)g.b=t;gains.push({a:t,b:t+d,q,text:'+'+n+(n===1?' punto':' puntos')});};
  const score=(q,n)=>{s=q==='w'?[Math.min(goal,s[0]+n),s[1]]:[s[0],Math.min(goal,s[1]+n)];steps.push({t,s,dur:.45});tell(q,n,1.25);};
  const quick=(sum,d,dur)=>{s=[s[0]+sum.w,s[1]+sum.r];steps.push({t,s,dur});tell('w',sum.w,d);tell('r',sum.r,d);};
  hands.forEach((h,i)=>{
   const end=i===lastHand,k=K*(end?1.15:1),sum=total(h);
   if(i<info.at){quick(sum,.8,Math.min(.38,2.4/info.at));t+=Math.min(.4,2.5/info.at);return;}
   if(skip.has(i)){if(shown.length)shown.at(-1).b=Math.min(shown.at(-1).b,t);const d=Math.min(.6,14/skip.size);quick(sum,d+.3,d*.75);t+=d;return;}
   if(i===info.at){low=t+.1;t=low;caps.push({a:t,b:t+1.7,kind:'low'});t+=1.8;go=t;t+=.6;}
   if(end&&i>info.at){last=t;caps.push({a:t,b:t+1.4,kind:'last'});t+=1.5;}
   const hi=shown.length,open={},shut=q=>{if(open[q]){open[q].b=t;open[q]=null;}};
   if(hi)shown[hi-1].b=Math.min(shown[hi-1].b,t);shown.push({a:t,b:1e9,muestra:h.muestra});t+=.5*k;
   const got={w:0,r:0},n={w:0,r:0};
   for(const e of events[i]){
    if(e.play){shut('w');shut('r');const [q,c]=e.play;cards.push({t,q,c,col:n[q]++,hand:hi,round:1e9});snaps.push([t+.28,.8]);t+=.95*k;}
    else if(e.round){for(const c of cards)if(c.hand===hi&&c.round===1e9){c.round=t;c.won=e.round==='tie'?null:c.q===e.round;}t+=.75*k;}
    else if(e.points){const [q,v]=e.points,left=Math.min(v,sum[q]-got[q]);if(left>0){got[q]+=left;t-=.4*k;score(q,left);t+=.4*k;}}
    else{const [q,text,file]=e.call;shut(q);caps.push(open[q]={a:t,b:1e9,kind:q,text});voices.push([t+.08,q,file]);t+=Math.max(.92,.95*k)+(text.length>14?.25:0);}
   }
   if(end)win=t+=.15;
   for(const q of ['w','r'])if(sum[q]-got[q]>0)score(q,sum[q]-got[q]);
   t+=.6*k;shut('w');shut('r');if(end)for(const c of caps)if(c.b>win&&c.kind!=='win')c.b=win+.1;
  });
  caps.push({a:win+.15,b:1e9,kind:'win'});
  return {steps,caps,voices,cards,hands:shown,snaps,gains,low,go,last:last||win,win,duration:win+3.8};
 }
 // The hands with the fewest calls go by fast (only their points) until the others fit at a pace that can be followed.
 const calls=events.map(e=>e.filter(x=>x.call).length),order=hands.map((_,i)=>i).filter(i=>i>info.at&&i<lastHand).sort((a,b)=>calls[a]-calls[b]||a-b),skip=new Set();
 while(order.length&&build(.97,skip).duration>MAX)skip.add(order.shift());
 let K=1.35;while(K>.7&&build(K,skip).duration>MAX)K-=.01;
 return build(K,skip);
}
const clamp=v=>Math.max(0,Math.min(1,v)),ease=v=>v*v*(3-2*v),back=v=>1+2.9*Math.pow(v-1,3)+1.9*Math.pow(v-1,2);
const G='#f0d596',L='#f4eedc',S='#cfdcd2',RED='#ff8a80',GREEN='#3ecf6e',INK='#12301f',B='font-weight="700"',M='text-anchor="middle"',E='text-anchor="end"';
const X=64,CW=952,TOP=446,CWD=170,CHT=262,MW=138,MH=213,ROWS=9.75,BOT=TOP+66+110*ROWS;
const PILE={w:[420,TOP+680],r:[645,TOP+392]},DOTS={w:262,r:803},SEAT={w:[X+84,BOT-128],r:[X+CW-84,TOP+84]},DECK=[886,BOT-132],BUBBLE=470;
const zoom=(k,ox,oy,body,op=1)=>`<g opacity="${op.toFixed(3)}" transform="translate(${ox} ${oy}) scale(${k.toFixed(4)}) translate(${-ox} ${-oy})">${body}</g>`;
const HEAD=T(X,300,92,L,'La remontada',B)+T(X,396,92,G,'del día',B),CLIPS=`<clipPath id="mc"><rect width="${MW}" height="${MH}" rx="12"/></clipPath><clipPath id="cc"><rect width="${CWD}" height="${CHT}" rx="13"/></clipPath></defs>`;
const page=(body,note,over='')=>frame({title:HEAD,body,rows:ROWS,note}).replace('</defs>',()=>CLIPS).replace(/<\/svg>$/,()=>over+'</svg>');
// art(card) -> the address of its picture ('back' is the back). names: {w, r}, what is written for each one.
function buildScene({game:m,names,art,note=''}){
 const info=comeback(m),line=timeline(m,info),{steps,caps,cards,hands,gains,low,win}=line,goal=Number(m.targetPoints);
 const name={w:shortName(names.w,0,34,260),r:shortName(names.r,0,34,260)};
 const small=(c,extra='')=>`<g transform="translate(${-MW/2} ${-MH/2})"><g clip-path="url(#mc)"><rect width="${MW}" height="${MH}" fill="#fff"/><image href="${art(c)}" width="${MW}" height="${MH}" preserveAspectRatio="none"/></g>${extra}</g>`;
 const deck=`<g transform="rotate(90)">${[8,4,0].map(o=>`<g transform="translate(${o} ${o})">`+small('back',`<rect width="${MW}" height="${MH}" rx="12" fill="none" stroke="#0a2419" stroke-opacity=".45" stroke-width="2"/>`)+'</g>').join('')}</g>`;
 // The scorer of the game (scorer.js): squares of five sticks, one column each, with the line between the two halves.
 function scorer(h){
  const slots=goal/10,u=Math.min(58,Math.floor(300/(slots*2+.6))-12),gap=12,half=slots*(u+gap)+10,x=X+34,y=TOP+74,col=150;let o='';
  [['w',G],['r',L]].forEach(([q,c],n)=>{
   const cx=x+n*col+col/2,x0=cx-u/2;let left=h[n];o+=T(cx,TOP+48,20,c,shortName(names[q],0,20,138),B+' '+M);
   for(let k=0;left>1e-3;k++,left-=1){
    const g=Math.floor(k/5),yy=y+(g%slots)*(u+gap)+(g>=slots?half:0),f=Math.min(1,left),[a,b,c2,d]=[[x0,yy,x0,yy+u],[x0,yy+u,x0+u,yy+u],[x0+u,yy+u,x0+u,yy],[x0+u,yy,x0,yy],[x0,yy+u,x0+u,yy]][k%5];
    o+=`<path d="M${a} ${b}L${(a+(c2-a)*f).toFixed(1)} ${(b+(d-b)*f).toFixed(1)}" stroke="${c}" stroke-width="${u<40?5:7}" stroke-linecap="round"/>`;
   }
  });
  return o+`<path d="M${x+col} ${TOP+30}V${y+half*2-14}M${x} ${y+half-10}H${x+col*2}" stroke="#fff" stroke-opacity=".3" stroke-width="3"/>`;
 }
 function draw(t){
  let i=0;while(i+1<steps.length&&steps[i+1].t<=t)i++;
  const cur=steps[i],prev=steps[Math.max(0,i-1)],k=i?ease(clamp((t-cur.t)/cur.dur)):1,live=c=>t>=c.a&&t<c.b,won=t>=win+.3;
  const said=caps.findLast(c=>(c.kind==='w'||c.kind==='r')&&live(c));
  let b=scorer([0,1].map(j=>prev.s[j]+(cur.s[j]-prev.s[j])*k));
  // Who plays: one up on the right, the other down on the left.
  for(const [q,col] of [['w',G],['r',L]]){
   const [x,y]=SEAT[q],on=said?.kind===q||(won&&q==='w'),p=said?.kind===q?1+.1*Math.sin(Math.PI*clamp((t-said.a)/.35)):1;
   b+=zoom(p,x,y,`<circle cx="${x}" cy="${y}" r="50" fill="${col}" fill-opacity="${on?1:.16}" stroke="${col}" stroke-width="5"/>`+T(x,y+19,54,on?INK:col,([...name[q]][0]||'?').toUpperCase(),B+' '+M))+T(q==='w'?X+34:X+CW-34,y+96,34,col,name[q],B+(q==='w'?'':' '+E));
  }
  const hi=hands.findLastIndex(q=>t>=q.a);let muestra='';
  if(hi>=0){
   const H=hands[hi],out=clamp((H.b-t)/.12),q0=ease(clamp((t-H.a)/.35)),mine=cards.filter(c=>c.hand===hi),count={w:0,r:0};
   muestra=`<g transform="translate(0 ${(-20-72*q0).toFixed(1)})" opacity="${(out*q0).toFixed(3)}">${small(H.muestra)}</g>`;
   for(const c of mine)if(t>=c.t)count[c.q]+=c.col?ease(clamp((t-c.t)/.42)):1;
   // Thrown from each one's place to the middle of the table, each card over the one before.
   for(const c of mine)if(t>=c.t){
    const q=ease(clamp((t-c.t)/.42)),[px,py]=PILE[c.q],[sx,sy]=SEAT[c.q],tx=px+(c.col-(count[c.q]-1)/2)*30,ty=py+c.col*3,rot=(1-q)*(c.q==='w'?-35:35);
    b+=`<g transform="translate(${(sx+(tx-sx)*q).toFixed(1)} ${(sy+(ty-sy)*q).toFixed(1)}) rotate(${rot.toFixed(1)}) scale(${(.55+.45*q).toFixed(3)}) translate(${-CWD/2} ${-CHT/2})" opacity="${(clamp((t-c.t)/.12)*out).toFixed(3)}"><g clip-path="url(#cc)"><rect width="${CWD}" height="${CHT}" fill="#fff"/><image href="${art(c.c)}" width="${CWD}" height="${CHT}" preserveAspectRatio="none"/></g><rect x="1" y="1" width="${CWD-2}" height="${CHT-2}" rx="12" fill="none" stroke="#0a2419" stroke-opacity=".6" stroke-width="2"/></g>`;
   }
   // The rounds of the hand: green for who won it, red for who lost it, light when nobody did.
   for(const q of ['w','r'])for(let n=0;n<3;n++){
    const c=mine.find(c=>c.q===q&&c.col===n&&t>=c.round),x=DOTS[q],y=PILE[q][1]+(n-1)*56;
    b+=`<g opacity="${out.toFixed(3)}"><circle cx="${x}" cy="${y}" r="17" fill="none" stroke="#fff" stroke-opacity=".3" stroke-width="3"/>${c?`<circle cx="${x}" cy="${y}" r="${(20*back(clamp((t-c.round)/.3))).toFixed(1)}" fill="${c.won===null?S:c.won?GREEN:'#f0524a'}"/>`:''}</g>`;
   }
  }
  b+=`<g transform="translate(${DECK.join(' ')}) rotate(-45)">${muestra}${deck}</g>`;
  for(const g of gains)if(live(g)){
   const w=g.q==='w',size=42,bw=Math.round(width(g.text)*size)+52,cy=w?BOT-226:TOP+184,x=w?X+162:X+CW-312-bw;
   b+=zoom(.6+.4*back(clamp((t-g.a)/.24)),w?x:x+bw,cy,`<rect x="${x}" y="${cy-33}" width="${bw}" height="66" rx="33" fill="${GREEN}"/>`+T(x+bw/2,cy+15,size,'#0d2b20',g.text,B+' '+M),clamp((t-g.a)/.08)*clamp((g.b-t)/.1));
  }
  for(const c of caps)if(live(c)){
   const q=clamp((t-c.a)/.24),op=clamp((t-c.a)/.1)*clamp((c.b-t)/.08);
   if(c.kind==='w'||c.kind==='r'){
    // The bubble comes out of who says it; the newest one is the bright one.
    const w=c.kind==='w',size=Math.min(50,Math.floor((BUBBLE-56)/width(c.text))),bw=Math.round(width(c.text)*size)+56,[sx,cy]=SEAT[c.kind],bx=w?sx+82:sx-82-bw,tip=w?sx+56:sx-56,base=w?bx+16:bx+bw-16,fill=w?G:L;
    b+=zoom(.5+.5*back(q),tip,cy,`<path d="M${base} ${cy-20}L${tip} ${cy}L${base} ${cy+20}Z" fill="${fill}"/><rect x="${bx}" y="${cy-44}" width="${bw}" height="88" rx="30" fill="${fill}"/>`+T(bx+bw/2,cy+size*.36,size,INK,c.text,B+' '+M),op*(c===said?1:.6));
   }else{
    const cy=TOP+540,p=c.kind==='low'?[[L,'Perdía '],[RED,info.low.join(' a ')]]:c.kind==='last'?[[L,'Última mano']]:[[L,'¡Lo dio vuelta '],[G,info.final.join(' a ')+'!']],size=c.kind==='win'?72:84,bw=width(p.map(x=>x[1]).join(''))*size+90;
    b+=zoom(.7+.3*back(q),540,cy,`<rect x="${540-bw/2}" y="${cy-72}" width="${bw}" height="144" rx="40" fill="#081c14" fill-opacity=".93"/><text x="540" y="${cy+size*.35}" font-size="${size}" ${B} ${M}>${p.map(([f,s])=>`<tspan fill="${f}">${esc(s)}</tspan>`).join('')}</text>`,op);
   }
  }
  let paper='';
  if(won){
   let seed=7;const rnd=()=>(seed=(seed*16807)%2147483647)/2147483647;
   for(let n=0;n<70;n++){const a=rnd()*1080,v=500+rnd()*500,z=t-win-.3-rnd()*1.1,r=rnd()*360,y=-40+v*z;if(z>0&&y<1960)paper+=`<rect x="${(a+Math.sin(z*4+n)*30).toFixed(1)}" y="${y.toFixed(1)}" width="14" height="22" rx="3" fill="${[G,'#8fe0a8',L,'#e59a3c'][n%4]}" transform="rotate(${(r+z*260).toFixed(0)} ${a.toFixed(0)} ${y.toFixed(0)})"/>`;}
  }
  return page(b,note,paper);
 }
 return {...line,info,draw,poster:()=>draw(low+.9)};
}
const emptyPage=()=>page(T(540,TOP+540,32,S,'Todavía no hay una remontada de ayer.',M),'');
const fits=m=>timeline(m,comeback(m)).duration<=59.5;
module.exports={handsOf,list,pieceOrder,cardStrength,MAX,FPS,comeback,hasCards,fits,callOf,eventsOf,buildScene,emptyPage,parseCard};
