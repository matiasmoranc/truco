// Player levels, shared by the game and the table server. Points are kept in tenths
// (12 = 1,2 points) so they add up exactly.
export const POINTS_SAME_OR_LOWER=10,POINTS_HIGHER=12;
// Points a level asks for: 3 up to level 5, 5 up to 10, 8 up to 20, 12 up to 37 and, from 38 on, harder: 20, 30
// (from 40), 50 (from 50) and 95 (from 75), so that level 100 takes about two years to who plays the most.
// Copies to keep in step: functions/admin-service.cjs, house-bot-stats.cjs and push-campaigns.cjs.
export function pointsForLevel(level){return level<=5?30:level<=10?50:level<=20?80:level<=37?120:level<=39?200:level<=49?300:level<=74?500:950;}
// The level a total of points reaches, with the progress inside it (all in tenths).
export function levelFor(tenths=0){
 let level=1,left=Math.max(0,Math.floor(Number(tenths)||0));
 while(left>=pointsForLevel(level)){left-=pointsForLevel(level);level++;}
 const need=pointsForLevel(level);
 return {level,points:left,need,progress:left/need};
}
// Beating someone of a higher level is worth more.
export const winPoints=(winnerLevel,rivalLevel)=>rivalLevel>winnerLevel?POINTS_HIGHER:POINTS_SAME_OR_LOWER;
// Total points (tenths) needed to reach a level.
export function pointsToReach(level){let total=0;for(let l=1;l<level;l++)total+=pointsForLevel(l);return total;}
// The Diamante room of the Lobby Virtual: level 30 or more (2280 points, in tenths).
export const DIAMOND_LEVEL=30,DIAMOND_TENTHS=pointsToReach(DIAMOND_LEVEL);
// A table "Nivel 6+" (Crear mesa · ¿Quién puede entrar?): only level 6 or more opens it or sits there.
export const TABLE_MIN_LEVEL=6,TABLE_MIN_TENTHS=pointsToReach(TABLE_MIN_LEVEL);
// House players named "Bot …" show the robot (players cannot pick it); the others, an icon their level has.
export function houseIcon(name){if(String(name||'').startsWith('Bot '))return 'robot';const level=houseLevel(name),open=ICONS.filter(i=>i.level<=level);let h=7;for(const ch of String(name||''))h=(h*17+ch.charCodeAt(0))>>>0;return open[h%open.length].id;}
// House players (the lobby's open tables) have a fixed level from their name, 1 to 5.
export function houseLevel(name){let h=0;for(const ch of String(name||''))h=(h*31+ch.charCodeAt(0))>>>0;return 1+h%5;}

// Badge by level, drawn over the edge of the profile picture.
export const BADGES=[{level:100,id:'leyenda',name:'Insignia Leyenda'},{level:75,id:'maestro',name:'Insignia Maestro'},{level:50,id:'rubi',name:'Insignia Rubí'},{level:40,id:'esmeralda',name:'Insignia Esmeralda'},{level:30,id:'diamante',name:'Insignia de diamante'},{level:20,id:'oro',name:'Insignia de oro'},{level:10,id:'plata',name:'Insignia de plata'},{level:5,id:'bronce',name:'Insignia de bronce'}];
export const badgeFor=level=>BADGES.find(b=>level>=b.level)||null;
// Card backs that a level unlocks, besides the red and the blue one (assets/cards/dorso-*.webp); the rivals see them.
export const BACKS=[{level:42,id:'esmeralda',name:'Dorso Esmeralda'},{level:52,id:'rubi',name:'Dorso Rubí'},{level:64,id:'noche',name:'Dorso Noche'},{level:70,id:'carnaval',name:'Dorso Carnaval'}];
// The back someone uses (id), if their level has it.
export const backFor=(id,level)=>BACKS.find(b=>b.id===id&&level>=b.level)?.id||null;
// Profile icons and the level that unlocks each; the own photo comes at PHOTO_LEVEL.
export const ICONS=[{id:'persona',level:1,name:'Muñequito'},{id:'mate',level:2,name:'Mate'},{id:'espada',level:3,name:'Ancho de espada'},{id:'bandera',level:4,name:'Bandera'},{id:'gaucho',level:6,name:'Escudo de Uruguay'},{id:'termo',level:8,name:'Termo'}];
export const PHOTO_LEVEL=6;
// Quick messages with an audio clip: each level unlocks one, switched on in the level details.
export const SOUND_MESSAGES=[{id:'fernando',level:2,text:'Andate Fernando!',name:'Audio Viral de Andate Fernando!',src:'assets/sounds/andate-fernando.mp3'},{id:'falta',level:3,text:'Falta envido y truco!',name:'Audio Viral de Falta envido y truco!',src:'assets/sounds/falta-envido-y-truco.mp3'}];
// Everything a level unlocks, in order, for the level details.
export function unlocks(){
 return [...ICONS.map(i=>({level:i.level,kind:'icon',id:i.id,name:'Ícono: '+i.name})),...BADGES.map(b=>({level:b.level,kind:'badge',id:b.id,name:b.name})),...BACKS.map(b=>({level:b.level,kind:'back',id:b.id,name:b.name})),{level:PHOTO_LEVEL,kind:'photo',id:'photo',name:'Tu foto de perfil'},...SOUND_MESSAGES.map(s=>({level:s.level,kind:'sound',id:s.id,name:s.name})),{level:6,kind:'feature',id:'divisionales',name:'Juego con divisionales'}].sort((a,b)=>a.level-b.level||(a.kind==='badge'?-1:1));
}

// Points each winning person gets for a finished online game: 1 against a rival of the
// same or lower level, 1,2 against a higher one (the highest rival counts in 2 vs 2).
// levels: {uid: total tenths}. House players use their fixed level; table bots count as level 1.
export function levelAwards(match,levels={}){
 if(match?.status!=='settled')return {};
 const room=match.session?.room,players=match.players||{};
 const team=seat=>match.mode==='2v2'?(seat==='player1'||seat==='player3'?'player1':'player2'):seat;
 const winning=match.mode==='2v2'?room?.matchResult?.winner:Object.keys(players).find(p=>players[p]?.uid===match.winner);
 if(!winning)return {};
 const isPerson=uid=>typeof uid==='string'&&!uid.startsWith('bot:')&&!uid.startsWith('house_');
 const levelOf=p=>p.uid?.startsWith('house_')?houseLevel(p.name):p.uid?.startsWith('bot:')?1:levelFor(levels[p.uid]||0).level;
 const rivals=Object.entries(players).filter(([seat,p])=>p&&team(seat)!==team(winning)).map(([,p])=>levelOf(p));
 if(!rivals.length)return {};
 const rival=Math.max(...rivals),out={};
 for(const [seat,p] of Object.entries(players))if(p&&team(seat)===team(winning)&&isPerson(p.uid))out[p.uid]=winPoints(levelFor(levels[p.uid]||0).level,rival);
 return out;
}
