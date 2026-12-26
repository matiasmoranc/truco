// A busy bar for the prototype, with no server: people standing, at the counter, on stools and playing.
let seed=27;const rnd=()=>{seed=(seed*1664525+1013904223)>>>0;return seed/4294967296;},pick=a=>a[Math.floor(rnd()*a.length)];
const until=async ok=>{while(!ok())await new Promise(r=>setTimeout(r,100));};
const look=g=>({g,s:Math.floor(rnd()*6),hc:Math.floor(rnd()*9),t:Math.floor(rnd()*18),p:Math.floor(rnd()*10),z:Math.floor(rnd()*3),n:'',ac:Math.floor(rnd()*12),d:15,q:pick(['jean','jean','chino','bermuda']),y:pick(['champion','running','alta','zapato']),
 h:g==='f'?pick(['long','ponytail','bob','bun','braids','curly','pigtails','wavy']):pick(['short','curly','afro','quiff','fade','manbun']),o:g==='f'?pick(['remera','buzo','vestido','pollera','rayas','sueter','campera']):pick(['remera','camisa','buzo','campera','rayas','camiseta','chomba','cuadros']),
 a:rnd()<.25?pick(['gorra','gaucho','vincha','boina']):'',e:rnd()<.2?'lentes':'',f:g==='m'&&rnd()<.35?pick(['barba','bigote']):'',m:rnd()<.12?'mate':'',r:g==='f'&&rnd()<.5});
const NAMES=['Ana','Juan','Marta','Pablo','Sofi','Lucas','Valen','Rodri','Cami','Seba','Agus','Jime','Nacho','Leti','Maxi','Pili','Fran','Gabi','Tati','Emi','Santi','Belu','Toto','Ceci'];let ni=0;
const SUITS=['♠','♥','♦','♣'],card=()=>({r:pick([1,2,3,4,5,6,7,10,11,12]),s:pick(SUITS)});
window.armar=async()=>{
 await until(()=>globalThis.barState);if(!barState.me)barState.me={uid:'yo',name:'Fede'};
 const D=barDemo(),W=(uid,name,x,y,a,s,lk,hold)=>{D.customLooks.set(uid,lk);barEvent({t:'walker',walker:{uid,name,x,y,a,s,look:lk,hold:hold||null}});};
 W('yo','Fede',700,520,0,false,look('m'));document.getElementById('status').hidden=true;
 [['c1',3,'f','cafe'],['c2',4,'m','cerveza'],['c3',9,'f','vino'],['c4',11,'m',null]].forEach(([u,i,g,h])=>W(u,NAMES[ni++],90+i*90,222,i%2?0:Math.PI,true,look(g),h));
 [['s1',620,232,Math.PI,'m'],['s2',720,232,0,'f'],['s3',560,430,.6,'f'],['s4',640,440,-.6,'m'],['s5',1150,470,2.4,'m']].forEach(([u,x,y,a,g])=>W(u,NAMES[ni++],x,y,a,false,look(g)));
 const cells={};for(const [cell,k] of [[0,'1v1'],[1,'2v2'],[2,'1v1'],[3,'1v1'],[4,'2v2'],[5,'1v1'],[6,'1v1'],[7,'2v2'],[8,'1v1']]){const n=k==='2v2'?4:2,players={};for(let i=1;i<=n;i++){const uid='u'+cell+'_'+i;players['player'+i]={uid,name:NAMES[ni++%NAMES.length]};D.customLooks.set(uid,look(rnd()<.5?'f':'m'));}
  barLobby({t:'bar-table',code:'T'+cell,live:{mode:k,players,scores:{player1:12,player2:9},targetPoints:30,finished:false,call:null,house:false,here:Object.fromEntries(Object.keys(players).map(s=>[s,true])),hand:3,dealer:'player'+n,muestra:card(),played:[],says:[],sign:null}});cells[cell]={k,c:'T'+cell};}
 barLobby({t:'bar-layout',cells});for(const s of barState.slots)s.placed=true;barState.trips.length=0;document.getElementById('hint').hidden=true;
 return {slots:barState.slots.length,gente:barState.walkers.size};
};
