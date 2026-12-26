'use strict';
// The daily image with the 10 best players of the divisionales (1080x1920, an Instagram story).
// buildPost picks the players and what each one still needs; postSvg draws it. The SVG only uses text in DM Sans and
// plain shapes (no emoji for the ticks and the cup), so any renderer draws it the same.
const {cleanRules,divisionState,DIVISIONS,SEASON_GAMES}=require('./division-admin.cjs');
const TOP=10,DAY=86400000,KEEP_DAYS=30,DEFAULT_HOUR=20;
const COLORS={1:['#f0c6f2','#5a1f5e'],2:['#8fd8ea','#0f3a48']},GOLD=['#e8c983','#3a2a10'];
const winsOf=games=>(games.match(/w/g)||[]).length;
const systemUid=uid=>/^(bot:|house_)/.test(uid);

// Best first: divisional, wins of the season, fewer losses, cups, and who played last.
function rankPlayers(all,{skip={},rules=DIVISIONS}={}){
 return Object.entries(all||{}).filter(([uid,r])=>r&&typeof r==='object'&&!systemUid(uid)&&!skip[uid]).map(([uid,raw])=>{
  const s=divisionState(raw,rules);
  return {uid,div:s.div,games:s.games,need:s.need,wins:winsOf(s.games),cups:Object.keys(s.cups).map(Number).filter(Number.isFinite).sort((a,b)=>a-b),event:s.event,updatedAt:Number(raw.updatedAt)||0};
 }).sort((a,b)=>a.div-b.div||b.wins-a.wins||a.games.length-b.games.length||b.cups.length-a.cups.length||b.updatedAt-a.updatedAt);
}
// How many more wins are missing to go up (or for the cup in the first divisional). When the games left are
// not enough for that, how many are missing to stay (stay: true).
function missing(div,games,rule=DIVISIONS[div]){const [stay,up]=rule,wins=winsOf(games);if(up-wins<=SEASON_GAMES-games.length)return {need:Math.max(0,up-wins),stay:false};return {need:Math.max(0,stay-wins),stay:true};}
// names: {uid: name}. Without a name there is no row (deleted account).
function buildPost(all,names,{skip={},now=Date.now(),rules=DIVISIONS}={}){
 const rows=rankPlayers(all,{skip,rules}).filter(r=>String(names[r.uid]||'').trim()).slice(0,TOP);
 return {at:now,rows:rows.map(({uid,div,games,wins,need,cups})=>({uid,name:String(names[uid]).trim(),div,games,wins,need,...(cups.length?{cups:cups.length}:{})}))};
}

const esc=s=>String(s??'').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function shield(cx,cy,div){
 const [bg,fg]=COLORS[div]||GOLD,w=42,h=50,x=cx-w/2,y=cy-h/2,p=[[.5,0],[1,.16],[1,.58],[.5,1],[0,.58],[0,.16]].map(([a,b])=>(x+a*w).toFixed(1)+','+(y+b*h).toFixed(1)).join(' ');
 return `<polygon points="${p}" fill="${bg}"/><text x="${cx}" y="${cy+7}" text-anchor="middle" font-size="22" font-weight="700" fill="${fg}">${div}</text>`;
}
function season(x,cy,games){
 let out='';
 for(let i=0;i<SEASON_GAMES;i++){
  const cx=x+i*30+12,g=games[i];
  out+=g==='w'?`<path d="M${cx-9} ${cy+1}l6 8 12-18" stroke="#8fe0a8" stroke-width="4"/>`:g==='l'?`<path d="M${cx-8} ${cy-9}l16 18m0-18l-16 18" stroke="#ff8a8a" stroke-width="4"/>`:`<path d="M${cx-6} ${cy}h12" stroke="#ffffff" stroke-opacity=".3" stroke-width="3"/>`;
 }
 return `<g fill="none" stroke-linecap="round" stroke-linejoin="round">${out}</g>`;
}
const cup=(cx,y,k)=>`<g transform="translate(${cx} ${y}) scale(${k})"><path d="M-30 8h-20c0 26 10 38 26 40M30 8h20c0 26-10 38-26 40" fill="none" stroke="#dcb565" stroke-width="8" stroke-linecap="round"/><path d="M-34 0h68v22c0 28-14 44-34 44s-34-16-34-44Z" fill="url(#gold)"/><path d="M-7 64h14v16h-14Z" fill="#dcb565"/><path d="M-28 80h56l6 22h-68Z" fill="#8d5b67"/><path d="M-14 87h28v8h-28Z" fill="#f0d596"/></g>`;
const svgText=(x,y,size,fill,s,extra='')=>`<text x="${x}" y="${y}" font-size="${size}" fill="${fill}" ${extra}>${esc(s)}</text>`;
// A name and, right after it, the cup of who won the first divisional: with how many inside when there is more than one.
// Exact advance of the letters of DM Sans bold, in hundredths of em, from the space to ~ (an accent does not change it).
const ADVANCES=[24,31,37,86,60,90,78,20,41,41,51,58,25,58,25,43,70,36,58,60,65,62,63,54,63,64,25,28,58,58,58,54,105,71,64,74,71,58,56,78,71,27,54,65,56,89,73,78,61,78,63,60,60,69,71,102,67,64,58,38,43,38,68,73,24,59,66,61,66,60,37,60,62,27,27,58,27,94,62,61,66,66,41,53,43,62,56,82,57,60,49,47,27,47,58];
const exactWidth=text=>[...String(text).normalize('NFD').replace(/\p{M}/gu,'')].reduce((n,c)=>n+(ADVANCES[c.codePointAt(0)-32]??110),0)/100;
const CUP_K=.46,CUP_W=50,CUP_GAP=10;
// Every name has the same size: up to NAME_MAX letters (CUP_NAME_MAX beside a cup), and a longer one ends in "..".
// A name of very wide letters may be cut a bit before, so it never runs over the next column.
const NAME_MAX=12,CUP_NAME_MAX=10;
function shortName(name,cups,size,width){
 const chars=[...String(name)],max=cups?CUP_NAME_MAX:NAME_MAX,fits=s=>exactWidth(s)*size<=width;
 if(chars.length<=max&&fits(name))return String(name);
 for(let n=Math.min(chars.length,max)-1;n>0;n--){const cut=chars.slice(0,n).join('').replace(/[_.\-\s]+$/,'')+'..';if(fits(cut))return cut;}
 return '..';
}
function nameWithCup(x,cy,size,width,name,cups){
 const n=Math.floor(Number(cups)||0),shown=shortName(name,n>0,size,n>0?width-CUP_W-CUP_GAP:width);
 let out=svgText(x,cy+Math.round(size*.35),size,'#f4eedc',shown,'font-weight="700"');
 if(n>0){
  const cx=Math.round(x+exactWidth(shown)*size+CUP_GAP+CUP_W/2);
  out+=cup(cx,cy-23,CUP_K)+(n>1?svgText(cx,cy-2,n>9?18:23,'#3a2a10',n,'text-anchor="middle" font-weight="700"'):'');
 }
 return out;
}
// What every daily image shares: the background, the card with its rows, the note under it and the app's name.
function frame({title,body,rows,note}){
 const X=64,W=952,top=446,H=66+110*Math.max(1,rows),text=svgText,bold='font-weight="700"',mid='text-anchor="middle"';
 let out=title;
 out+=`<rect x="${X}" y="${top}" width="${W}" height="${H}" rx="30" fill="#0d2b20" fill-opacity=".85"/><g clip-path="url(#card)">${body}</g><rect x="${X}" y="${top}" width="${W}" height="${H}" rx="30" fill="none" stroke="#ffffff" stroke-opacity=".1"/>`;
 out+=text(X+W,1656,26,'#cfdcd2',note||'','text-anchor="end"')+text(540,1730,34,'#ffffff','Descarga la App',bold+' '+mid)+text(540,1782,38,'#f0d596','trucouruguayo.uy',bold+' '+mid);
 return `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1920" viewBox="0 0 1080 1920" font-family="'DM Sans',system-ui,sans-serif"><defs><radialGradient id="bg" cx=".5" cy="0" r="1" gradientTransform="translate(-.1 0) scale(1.2 .7)"><stop offset="0" stop-color="#22603f"/><stop offset=".55" stop-color="#0f3424"/><stop offset="1" stop-color="#0a2419"/></radialGradient><linearGradient id="gold" x1="0" x2="1"><stop offset="0" stop-color="#e59a3c"/><stop offset=".6" stop-color="#fbe07a"/><stop offset="1" stop-color="#e8b04c"/></linearGradient><clipPath id="card"><rect x="${X}" y="${top}" width="${W}" height="${H}" rx="30"/></clipPath></defs><rect width="1080" height="1920" fill="url(#bg)"/>${out}</svg>`;
}
function postSvg(post){
 const X=64,W=952,text=svgText;
 const bold='font-weight="700"',mid='text-anchor="middle"',caps='letter-spacing="2.5"',rows=post.rows||[];
 const title=text(X,300,92,'#f4eedc','Divisionales',bold)+text(X,396,92,'#f0d596','Top '+TOP,bold);
 const top=446,head=66,row=110;
 let body=text(X+30,top+42,22,'#9fb4a6','JUGADOR',caps)+text(X+365,top+42,22,'#9fb4a6','DIV.',mid+' '+caps)+text(X+408,top+42,22,'#9fb4a6','PARTIDOS',caps)+text(X+734,top+42,22,'#f0d596','LE FALTA GANAR',bold+' letter-spacing="1"');
 rows.forEach((r,i)=>{
  const ry=top+head+i*row,cy=ry+row/2,{need,stay}=missing(r.div,r.games,r.need),x=X+734;
  body+=`<path d="M${X} ${ry}h${W}" stroke="#ffffff" stroke-opacity=".08"/>`;
  body+=text(X+44,cy+9,25,'#9fb4a6',i+1,bold+' '+mid)+nameWithCup(X+76,cy,30,258,r.name,r.cups)+shield(X+365,cy,r.div)+season(X+408,cy,r.games);
  // Already sure with games still to play: what happens to them, without a number.
  if(!need){body+=text(x+6,cy-3,25,'#f4eedc',stay?'Se mantiene':r.div===1?'Campeón':'Asciende',bold)+text(x+6,cy+26,22,'#cfdcd2',(stay?'en':'de')+' divisional')+(r.div===1&&!stay?cup(x+186,cy-25,.27):'');return;}
  body+=text(x+24,cy+18,52,'#f0d596',need,bold+' '+mid)+text(x+56,cy-3,25,'#f4eedc',need===1?'partido':'partidos',bold)+(stay?`<text x="${x+56}" y="${cy+26}" font-size="22" fill="#cfdcd2">para no <tspan fill="#ff8a80" font-weight="700">bajar</tspan></text>`:text(x+56,cy+26,22,'#cfdcd2',r.div===1?'para la copa':'para subir'))+(r.div===1&&!stay?cup(x+186,cy-25,.27):'');
 });
 if(!rows.length)body+=text(540,top+head+64,32,'#cfdcd2','Todavía no hay jugadores.',mid);
 return frame({title,body,rows:rows.length,note:SEASON_GAMES+' partidos por temporada'});
}

// The hour of a daily image: on the hour or half past (21.5 is 21:30).
const validHour=raw=>typeof raw==='number'&&Number.isInteger(raw*2)&&raw>=0&&raw<24;
const POST_HOUR=(raw,other)=>validHour(raw)?raw:other;
// Uruguay is UTC-3 all year.
const localDay=now=>new Date(now-3*3600000).toISOString().slice(0,10),localHour=now=>{const d=new Date(now-3*3600000);return d.getUTCHours()+(d.getUTCMinutes()>=30?.5:0);};
// The functions from here on work for any daily image; `kind` says which (DIVISION below, WINS in wins-post.cjs):
// config and store are its paths, current(db,config,now) reads its data and svg(post) draws it.
async function readConfig(db,kind=DIVISION){const c=(await db.ref(kind.config).get()).val()||{};return {hour:POST_HOUR(c.hour,kind.hour),hidden:c.hidden||{},publish:c.publish===true,last:c.last||null};}
// The names of the first ones of an order ([{uid}]), without the blocked accounts. Asked in small groups, until there are enough.
async function namesFor(db,order){
 const names={};
 for(let i=0;i<order.length&&Object.keys(names).length<TOP;i+=20)await Promise.all(order.slice(i,i+20).map(async({uid})=>{
  const [name,blocked]=await Promise.all([db.ref('profiles/'+uid+'/name').get(),db.ref('userAccess/'+uid+'/blocked').get()]);
  if(name.val()&&blocked.val()!==true)names[uid]=String(name.val());
 }));
 return names;
}
// Reads what today's image of the divisionales needs.
async function currentPost(db,config,now=Date.now()){
 const [divs,tests,saved]=await Promise.all([db.ref('divisions').get(),db.ref('adminConfig/testUsers').get(),db.ref('divisionRules').get()]),rules=cleanRules(saved.val());
 const all=divs.val()||{},skip={...(tests.val()||{}),...config.hidden},order=rankPlayers(all,{skip});
 return buildPost(all,await namesFor(db,order),{skip,now,rules});
}
const DIVISION={config:'adminConfig/divisionPost',store:'divisionPosts',hour:DEFAULT_HOUR,current:currentPost,svg:postSvg,task:'division-story',story:'la historia de las divisionales',panel:'Top 10 de divisionales',empty:'Todavía no hay jugadores para mostrar.'};
// Runs every half hour; at the chosen one it keeps the image of the day (once) and drops the old ones.
async function dailyTick(db,now=Date.now(),kind=DIVISION){
 const config=await readConfig(db,kind);if(localHour(now)!==config.hour)return null;
 const day=localDay(now),ref=db.ref(kind.store+'/'+day);
 if((await ref.child('at').get()).exists())return null;
 const post=await kind.current(db,config,now);if(!post.rows.length)return null;
 await ref.set(post);
 const old=(await db.ref(kind.store).orderByKey().endAt(localDay(now-KEEP_DAYS*DAY)).get()).val()||{};
 if(Object.keys(old).length)await db.ref(kind.store).update(Object.fromEntries(Object.keys(old).map(d=>[d,null])));
 await kind.clean?.(db,now);
 return day;
}
// For the panel: how it would look right now, the hidden players and the images kept.
async function panelData(db,now=Date.now(),kind=DIVISION){
 const config=await readConfig(db,kind),[post,saved,hidden]=await Promise.all([kind.current(db,config,now),db.ref(kind.store).orderByKey().limitToLast(14).get(),
  Promise.all(Object.keys(config.hidden).map(async uid=>({uid,name:(await db.ref('profiles/'+uid+'/name').get()).val()||'Sin nombre'})))]);
 return {hour:config.hour,publish:config.publish,last:config.last,hidden,now:{svg:kind.svg(post),rows:post.rows.map(({uid,name})=>({uid,name}))},days:Object.entries(saved.val()||{}).map(([day,p])=>({day,at:p.at,svg:kind.svg(p)})).reverse()};
}
module.exports={exactWidth,shortName,nameWithCup,validHour,DIVISION,TOP,esc,svgText,frame,namesFor,readConfig,currentPost,buildPost,missing,rankPlayers,postSvg,dailyTick,panelData,localDay,localHour,DEFAULT_HOUR};
