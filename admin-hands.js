// The administrator panel's "Ver manos": a person's online games of the last 7 days, hand by hand
// (stored by the table server, see functions/hand-log.cjs), to check what happened when someone reports a problem.
// It shows each one's cards, the muestra, what the table said and the points, with the envido and flor
// each hand was worth (same rules as the game, in app.js).

const STYLE=`
.hl-back{position:fixed;inset:0;background:#0009;z-index:60;display:flex;justify-content:center;align-items:flex-start;padding:24px 12px;overflow:auto}
.hl-box{background:var(--surface);border:1px solid var(--line);border-radius:14px;max-width:880px;width:100%;padding:18px;display:flex;flex-direction:column;gap:12px}
.hl-head{display:flex;justify-content:space-between;gap:12px;align-items:flex-start}.hl-head h2{margin:0;font-size:18px}
.hl-games{display:flex;flex-direction:column;gap:6px}
.hl-game{display:flex;justify-content:space-between;gap:10px;text-align:left;font-weight:400;padding:8px 12px}
.hl-game.near{border-color:var(--gold)}
.hl-hand{border:1px solid var(--line);border-radius:12px;padding:12px;display:flex;flex-direction:column;gap:8px}
.hl-hand h3{margin:0;font-size:15px;display:flex;gap:10px;flex-wrap:wrap;align-items:baseline}.hl-hand h3 small{color:var(--muted);font-weight:400}
.hl-seats{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:8px}
.hl-seat{background:var(--surface-2);border-radius:10px;padding:8px 10px;display:flex;flex-direction:column;gap:4px}
.hl-seat b{font-size:13px}.hl-seat small{color:var(--muted);font-size:12px}
.hl-cards{display:flex;gap:6px}
.hl-card{min-width:42px;text-align:center;padding:4px 6px;border-radius:7px;background:#f4efe3;color:#1b1b1b;font-weight:700;font-size:15px}
.hl-card.red{color:#b3261e}.hl-card.piece{outline:2px solid var(--gold)}
.hl-feed{margin:0;padding-left:18px;font-size:13px;color:var(--muted);display:flex;flex-direction:column;gap:2px}
.hl-points{font-size:13px;display:flex;flex-direction:column;gap:2px}
.hl-note{font-size:12px;color:var(--muted);margin:0}
`;

// Cards are stored as rank + suit ("1♠"). Rules copied from app.js (pieceOrder, envidoValue, hasFlor, handEnvido, florValue).
const parse=text=>({rank:parseInt(text,10),suit:String(text).replace(/^\d+/,'')});
function pieceOrder(card,muestra){
  if(!muestra||card.suit!==muestra.suit)return 0;
  let rank=card.rank;
  if([2,4,5,10,11].includes(muestra.rank)){if(rank===muestra.rank)rank=12;else if(rank===12)rank=muestra.rank;}
  return ({2:5,4:4,5:3,11:2,10:1})[rank]||0;
}
function envidoValue(card,muestra){const p=pieceOrder(card,muestra);if(p)return ({5:30,4:29,3:28,2:27,1:27})[p];return [10,11,12].includes(card.rank)?0:card.rank;}
function hasFlor(hand,muestra){
  const pieces=hand.filter(c=>pieceOrder(c,muestra)>0),suits={};for(const c of hand)suits[c.suit]=(suits[c.suit]||0)+1;
  const common=hand.filter(c=>!pieceOrder(c,muestra)),two=common.length===2&&common[0].suit===common[1].suit;
  return Object.values(suits).some(n=>n===3)||pieces.length>=2||(pieces.length===1&&two);
}
function handEnvido(hand,muestra){
  const values=hand.map(c=>envidoValue(c,muestra));let best=Math.max(...values);
  const pieces=hand.map((c,i)=>pieceOrder(c,muestra)?i:-1).filter(i=>i>=0);
  if(pieces.length===1){const p=pieces[0],others=values.filter((_,i)=>i!==p);best=Math.max(best,values[p]+Math.max(...others));}
  for(let a=0;a<hand.length;a++)for(let b=a+1;b<hand.length;b++)if(!pieceOrder(hand[a],muestra)&&!pieceOrder(hand[b],muestra)&&hand[a].suit===hand[b].suit)best=Math.max(best,20+values[a]+values[b]);
  return best;
}
function florValue(hand,muestra){
  const pieces=hand.filter(c=>pieceOrder(c,muestra)>0).map(c=>envidoValue(c,muestra)).sort((a,b)=>b-a);
  const common=hand.filter(c=>!pieceOrder(c,muestra)).reduce((s,c)=>s+envidoValue(c,muestra),0);
  return pieces.length?pieces[0]+pieces.slice(1).reduce((s,v)=>s+v%10,0)+common:20+common;
}

export function installHandLog({call,formatTime=at=>new Date(at).toLocaleString('es-UY')}){
  const style=document.createElement('style');style.textContent=STYLE;document.head.append(style);
  const el=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e;};
  const btn=(text,onClick)=>{const b=el('button','',text);b.type='button';b.onclick=onClick;return b;};
  let back=null;
  function close(){back?.remove();back=null;}
  function frame(title){
    close();back=el('div','hl-back');const box=el('div','hl-box'),head=el('div','hl-head');
    head.append(el('h2','',title),btn('Cerrar',close));box.append(head);back.append(box);
    back.onclick=e=>{if(e.target===back)close();};document.body.append(back);return box;
  }
  // uid: whose games; name: to show; near: the report time, to mark the game closest before it.
  async function open({uid,name,near}){
    const box=frame('Partidas de '+(name||'el jugador'));box.append(el('p','hl-note','Cargando…'));
    let games;
    try{games=(await call({action:'hand-games',uid})).data.games||[];}catch(e){box.lastChild.textContent=e?.message||'No se pudieron cargar.';return;}
    box.lastChild.remove();
    box.append(el('p','hl-note','Partidas online de los últimos 7 días (se guardan desde el 20/12/2026). Tocá una para ver cada mano.'+(near?' La marcada es la última que terminó antes del reporte.':'')));
    if(!games.length){box.append(el('p','hl-note','No tiene partidas guardadas en estos días.'));return;}
    const closest=near?games.filter(g=>g.at<=near).sort((a,b)=>b.at-a.at)[0]:null;
    const list=el('div','hl-games');
    for(const g of games){
      const names=Object.values(g.names||{}).join(' vs '),b=btn('',()=>show(g,{uid,name,near}));b.className='hl-game'+(g===closest?' near':'');
      b.append(el('span','',names+' · mesa '+g.code),el('small','',formatTime(g.at)));list.append(b);
    }
    box.append(list);
  }
  async function show(g,back){
    const box=frame('Mesa '+g.code+' · '+formatTime(g.at));box.append(el('p','hl-note','Cargando…'));
    let game;
    try{game=(await call({action:'hand-log',day:g.day,id:g.id})).data.game;}catch(e){box.lastChild.textContent=e?.message||'No se pudo cargar.';return;}
    box.lastChild.remove();
    const head=box.querySelector('.hl-head');head.insertBefore(btn('← Volver',()=>open(back)),head.lastChild);
    const names=game.players||{},nameOf=p=>names[p]?.name||p;
    const team=p=>game.mode==='2v2'?(['player1','player3'].includes(p)?'player1':'player2'):p;
    const teamName=t=>game.mode==='2v2'?Object.keys(names).filter(p=>team(p)===t).map(nameOf).join(' y '):nameOf(t);
    const winner=game.winner?Object.keys(names).find(p=>names[p].uid===game.winner):null;
    box.append(el('p','',`${Object.keys(names).map(nameOf).join(' vs ')} · a ${game.targetPoints||'—'} puntos · `+(winner?'Ganó '+nameOf(winner):'Sin ganador')+(game.scores?` (${teamName('player1')} ${game.scores.player1??0} – ${game.scores.player2??0} ${teamName('player2')})`:'')+(game.reason&&game.reason!=='played'?' · '+game.reason:'')));
    const hands=game.hands||[],feed=game.feed||[];
    hands.forEach((h,i)=>{
      const card=el('article','hl-hand'),muestra=parse(h.muestra);
      const title=el('h3','','Mano '+h.n);title.append(el('small','','Muestra '+h.muestra+(h.mano?' · es mano '+nameOf(h.mano):'')));card.append(title);
      const seats=el('div','hl-seats');
      for(const [p,list] of Object.entries(h.cards||{})){
        const hand=list.map(parse),s=el('div','hl-seat'),cards=el('div','hl-cards');
        s.append(el('b','',nameOf(p)));
        for(const c of hand){const x=el('span','hl-card'+(['♥','♦'].includes(c.suit)?' red':'')+(pieceOrder(c,muestra)?' piece':''),c.rank+c.suit);x.title=pieceOrder(c,muestra)?'Pieza':'';cards.append(x);}
        const ok=hand.length===3&&hand.every(c=>c.rank&&c.suit);
        s.append(cards,el('small','',ok?(hasFlor(hand,muestra)?'Flor de '+florValue(hand,muestra):'Envido '+handEnvido(hand,muestra)):''));
        seats.append(s);
      }
      card.append(seats);
      const until=hands[i+1]?.at??Infinity,said=feed.filter(f=>f.at>=h.at&&f.at<until);
      if(said.length){const ol=el('ol','hl-feed');for(const f of said)ol.append(el('li','',f.text));card.append(ol);}
      const pts=el('div','hl-points');
      for(const e of h.result?.entries||[])if(e.points>0)pts.append(el('span','','+'+e.points+' '+teamName(e.player)+': '+e.detail));
      if(!h.result)pts.append(el('span','hl-note','Mano sin terminar (la partida se cortó acá).'));
      card.append(pts);box.append(card);
    });
    box.append(el('p','hl-note','Las cartas con borde dorado son piezas. "Flor de" y "Envido" se calculan con las reglas del juego a partir de las cartas repartidas.'));
  }
  return {open};
}
