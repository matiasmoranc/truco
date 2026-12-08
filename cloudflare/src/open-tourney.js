// Open tournaments (kind 'open', see functions/tournament-core.cjs): no sign-up. While one is on, anyone who sees
// the Torneos section opens a table of it (the first person to sit there is the rival) or sits at one that is
// waiting. The table server checks who may sit, lists the tables in tournamentTables/{tid}/{code} for the game,
// and reports each game to tournamentResults like any tournament match (a Cloud Function counts the streaks).

// Why this person cannot open or join a table of this tournament now (null: they can).
export function openRefusal({t,uid,now,everyone,viewer,busy}){
 if(!t||t.kind!=='open')return 'Ese torneo no existe.';
 if(t.status==='canceled')return 'El torneo se canceló.';
 if(now<Number(t.startsAt))return 'El torneo todavía no empezó.';
 if(!(now<Number(t.closesAt)))return 'El torneo ya terminó.';
 if(!(everyone===true||viewer))return 'No tenés acceso a los torneos.';
 if(t.champions?.[uid])return 'Ya saliste campeón de este torneo. ¡Felicitaciones!';
 if(busy)return 'Ya estás en otra mesa de este torneo.';
 return null;
}

// Is this person already at another table of the tournament (tournamentTables/{tid})?
export function busyElsewhere(tables,uid,code){
 return Object.entries(tables||{}).some(([c,e])=>c!==code&&(e?.host?.uid===uid||e?.guest?.uid===uid));
}

// What the game lists for this table: who opened it, the rival once there, and whether it still waits.
// null once it has a result (the listing is removed).
export function openListing(t,m,presence={}){
 if(!t?.open||t.result||!m)return null;
 const [host,guest]=t.players||[];if(!host)return null;
 const seat=Object.entries(m.players||{}).find(([,p])=>p?.uid===host.uid)?.[0];
 const online=seat?presence?.[seat]?.uid!==host.uid||presence[seat].online!==false:false;
 return {host:{uid:host.uid,name:host.name||''},guest:guest?{uid:guest.uid,name:guest.name||''}:null,
  status:m.status==='waiting'&&!guest?'waiting':'playing',online,targetPoints:t.targetPoints||null,at:Number(t.openedAt)||0};
}
