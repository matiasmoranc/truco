import './chat-moderation.js?v=20261013-moderation1';
import { visitPlatform,takeVisit,markTestDevice,markGuestVisit,trackUsage,journeyStep } from './visit.js?v=20261115-time1';
import { installFriends } from './friends.js?v=20261215-senal';
import { installPlayerPanel } from './player-panel.js?v=20261211-div2';
import { installDivisions } from './divisions-ui.js?v=20261225-niveles';
import { createVersus,installMatchNotebook,installFriendCard } from './friend-notebook.js?v=20261214-nivbot';
import { installTournamentScreen } from './tournament-ui.js?v=20261222-bases';
import { installFlashTourney } from './flash-tourney.js?v=20261222-bases';
import { installCupTourney } from './cup-tourney.js?v=20261222-rondas';
import { installAdsBanner } from './ads-banner.js?v=20261215-adstats';
import { keepScreenAwake } from './screen-awake.js?v=20261223';
import { installAppReview } from './app-review.js?v=20261223-review5';
import { installScorer,renderCompactTally } from './scorer.js?v=20261207-nueva1';
import { installActivity } from './activity.js?v=20261010-adminstats32';
import { installCredits } from './credits.js?v=20261025-claim1';
import { installAccount } from './account.js?v=20261118-mesas4';
import { initializeGameAuth } from './auth-init.js?v=20261016-android-google';
import {installTeamTable,TEAM_SEATS,playerTeam,positionDealerDeck,renderTeamLobbySeats,renderWaitingSeats} from './team-table-ui.js?v=20261226-anotador2v2';
import {installTablePeople} from './table-people.js?v=20261112-qa1';
import {createLiveTables,LiveError,LIVE_SERVER_URL} from './live-tables.js?v=20261224-corte2';
import {installMatchPhoto} from './share-photo.js?v=20261225-sticker';
import {installShareDesigns} from './share-designs.js?v=20261223-compartir2';
import {installProfiles,SOUND_MESSAGES} from './profile-level.js?v=20261225-niveles';
import {showHowTo,showFeatures,featureTour} from './howto-demos.js?v=20261223-tres';
import {installIosPromo} from './ios-promo.js?v=20261211-descarga';
import {CARD_SIGNS,signFaceSvg} from './card-signs.js?v=20261109-signs3';
import {installVoiceCall} from './voice-call.js?v=20261219-altavoz';
import {installSoundSettings} from './sound-settings.js?v=20261222-tomas';
import {TABLE_MIN_LEVEL} from './levels.js?v=20261225-niveles';
const FIREBASE_VERSION = '12.4.0';
const $ = (id) => document.getElementById(id);
const appReview=installAppReview();
keepScreenAwake();
const views = ['welcome-view', 'invite-view', 'setup-view', 'waiting-view', 'game-view', 'config-view', 'learn-view', 'scorer-view', 'friends-view', 'tournament-view', 'flash-view', 'cup-view'];
const storageKey = 'truco-firebase-config';
let state = { joining: false, config: null, firebase: null, roomCode: null, selectedRoom: null, uid: null, playerId: null, unsubscribe: null, privateUnsubscribe: null, lobbyUnsubscribe: null, room: null, hand: [], handOrder: [], handOrderKey: null, localGame: false, localHands: {}, nextAction: null, resolutionTimer: null, resolutionTimerKey: null, playActionInFlight: false, legacyRepairKey: null, emptyHandRepairKey: null };
const teamTable=installTeamTable({$,getState:()=>state,command:creditCommand,runAction:runLiveAction,renderPlayerHand,orderedHand,cardImageStyle,cardAccessibleName,escapeHtml,renderTally:renderCompactTally,syncHeader:syncMobileGameHeader,setTurnBadge,syncControls:syncLiveControls,gameTime,hasFlor:roomHasFlor,florPoints:florValue,envidoPoints:handEnvido,speakCall,mountDeclarationWheel,backClass});
function roomSeats(room=state.room){return room?.mode==='2v2'?TEAM_SEATS:['player1','player2'];}

const opponentFlights=new Map();
let opponentPlaySnapshot={scope:null,keys:new Set()};

let mobileTallyPosition=readMobileTallyPosition();
let mobileTallyDrag=null,tallyIgnoreClickUntil=0;
const cardImageCache=[];
let cardImagesPromise=null;
function preloadCardImages(){
  if(cardImagesPromise)return cardImagesPromise;
  cardImagesPromise=Promise.all(Array.from({length:13},(_,index)=>new Promise((resolve,reject)=>{
    const image=new Image();cardImageCache.push(image);
    image.decoding='async';
    image.onload=()=>{(typeof image.decode==='function'?image.decode():Promise.resolve()).then(resolve,reject);};
    image.onerror=()=>reject(new Error('No se pudo cargar la imagen de cartas '+(index+1)));
    image.src=new URL('./assets/cards/'+(index+1)+'.jpg',document.baseURI).href;
  }))).catch(error=>{cardImagesPromise=null;cardImageCache.length=0;throw error;});
  return cardImagesPromise;
}
async function prepareCardImages(){
  try{await preloadCardImages();return true;}
  catch(error){console.error('[truco:cards]',error);toast('No se pudieron cargar las cartas. Volvé a intentar.',true);return false;}
}
// Keep the decoded originals in memory throughout the game.
// Card images are warmed after authentication so slow connections prioritize sign-in.

const CHAT_LIMIT=40,CHAT_NOTICE_MS=4000;
const chatModeration=globalThis.TrucoChatModeration;
const moderationMessage=reason=>reason==='threat'?'No se puede enviar una amenaza. Mantené el respeto en la mesa.':'No se pudo enviar el mensaje porque contiene lenguaje ofensivo. Mantené el respeto en la mesa.';
let chatMuted=false;
let chatPlayerBlocked=false;

const matchChat={key:null,messages:[],pendingOwn:[],seen:new Set(),reported:new Set(),reporting:false,open:false,unread:0,sending:false,noticeTimers:new Map(),signature:''};
function chatAvailable(){return !!(state.room&&!state.localGame&&roomSeats().includes(state.playerId)&&roomSeats().every(p=>state.room.players?.[p]?.uid)&&!['waiting','closed'].includes(state.room.status)&&!state.room.tableClosed);}
function chatPeerId(){return state.room?.mode==='2v2'?($('chat-block-target')?.value||roomSeats().find(p=>p!==state.playerId)):otherPlayer(state.playerId);}
function peerChatMuted(room=state.room){
  if(room?.mode==='2v2')return false;
  const peer=otherPlayer(state.playerId),preference=room?.chatPreferences?.[peer];
  return !!(preference?.muted&&preference.uid===room?.players?.[peer]?.uid);
}
function renderChatComposer(){
  const blocked=chatMuted||peerChatMuted(),input=$('chat-input');
  $('chat-muted').disabled=liveActionsBlocked()||chatPlayerBlocked;
  if($('chat-player-blocked')){$('chat-player-blocked').checked=chatPlayerBlocked;$('chat-player-blocked').disabled=liveActionsBlocked();}
  input.disabled=blocked||liveActionsBlocked()||matchChat.sending;input.classList.toggle('hidden',blocked);
  $('chat-send').disabled=blocked||matchChat.sending||liveActionsBlocked();$('chat-send').classList.toggle('hidden',blocked);
  $('chat-count').classList.toggle('hidden',blocked);
  $('chat-blocked').classList.toggle('hidden',!blocked);
  $('chat-blocked').textContent=blocked?(chatPlayerBlocked?'Bloqueaste a este jugador. El chat está cerrado y no podrán entrar juntos a futuras mesas.':chatMuted?'Silenciaste los mensajes. El chat está cerrado para ambos en esta partida.':`${state.room.players[otherPlayer(state.playerId)].name||'El rival'} silenció los mensajes. El chat está cerrado en esta partida.`):'';
  if(blocked)$('chat-error').classList.add('hidden');
}
let publishingChatMute=false;
async function publishChatMute(){
  if(liveActionsBlocked()||!chatAvailable()||publishingChatMute)return;
  const preference=state.room.chatPreferences?.[state.playerId];
  if(!!preference?.muted===chatMuted&&(!preference||preference.uid===state.uid))return;
  const key=chatContextKey(),desired=chatMuted,player=state.playerId,uid=state.uid,matchNumber=Number(state.room.matchNumber||1),fb=state.firebase;
  publishingChatMute=true;
  try{
    if(state.room?.managedCredits)await creditCommand({kind:'mute',value:desired});
    else{
      const result=await fb.runTransaction(fb.ref(fb.db,`rooms/${state.roomCode}/public`),room=>{
        if(!room||room.status==='closed'||Number(room.matchNumber||1)!==matchNumber||room.players?.[player]?.uid!==uid)return;
        return {...room,chatPreferences:{...(room.chatPreferences||{}),[player]:{uid,muted:desired}}};
      },{applyLocally:false});
      if(!result.committed)throw new Error('chat-unavailable');
    }
    if(key!==chatContextKey())return;
  }catch(error){
    console.error('[truco:chat-mute]',error);
    if(key===chatContextKey()&&chatMuted===desired){
      const current=state.room?.chatPreferences?.[player];chatMuted=!!(current?.muted&&current.uid===uid);
      $('chat-muted').checked=chatMuted;updateChatUnread();
      $('chat-error').textContent='No se pudo actualizar el silencio. Volvé a intentar.';$('chat-error').classList.remove('hidden');
    }
  }finally{
    publishingChatMute=false;
    if(key!==chatContextKey()||chatMuted!==desired)publishChatMute();
  }
}
async function loadPersistentChatBlock(key){
  const uid=state.uid,targetUid=state.room?.players?.[chatPeerId()]?.uid;
  if(!uid||!targetUid)return;
  try{
    const snapshot=await state.firebase.get(state.firebase.ref(state.firebase.db,`userBlocks/${uid}/${targetUid}`));
    if(key!==chatContextKey())return;
    const storedBlock=snapshot.val(),blocked=storedBlock===true||storedBlock?.blocked===true,preference=state.room.chatPreferences?.[state.playerId];
    chatPlayerBlocked=blocked;
    if(blocked)chatMuted=true;
    $('chat-muted').checked=chatMuted;updateChatUnread();renderChatComposer();
    if(blocked&&(!preference?.muted||preference.uid!==uid))publishChatMute();
  }catch(error){console.error('[truco:chat-block-read]',error);}
}
function chatContextKey(){return `${state.roomCode}:${state.room?.createdAt||''}:${state.room?.matchNumber||1}:${state.playerId}`;}
function setChatReporting(enabled){
  matchChat.reporting=enabled;
  $('chat-report-mode')?.setAttribute('aria-pressed',String(enabled));
  if($('chat-report-mode'))$('chat-report-mode').textContent=enabled?'Cancelar reporte':'Reportar un mensaje';
  $('chat-report-hint')?.classList.toggle('hidden',!enabled);
  renderChatHistory();
}
let publishingChatBlock=false;
async function changeChatPlayerBlock(){
  if(publishingChatBlock||!chatAvailable()||liveActionsBlocked())return;
  const key=chatContextKey(),uid=state.uid,peer=state.room.players?.[chatPeerId()],desired=$('chat-player-blocked').checked;
  if(!uid||!peer?.uid)return;
  publishingChatBlock=true;$('chat-player-blocked').disabled=true;
  try{
    await state.firebase.set(state.firebase.ref(state.firebase.db,`userBlocks/${uid}/${peer.uid}`),desired?{blocked:true,name:peer.name||'Jugador',blockedAt:Date.now()}:null);
    if(key!==chatContextKey())return;
    chatPlayerBlocked=desired;
    if(desired){chatMuted=true;$('chat-muted').checked=true;clearChatNotices();}
    updateChatUnread();renderChatComposer();
    if(desired)await publishChatMute();
  }catch(error){
    if(key!==chatContextKey())return;
    $('chat-error').textContent='No se pudo actualizar el bloqueo. Volvé a intentar.';$('chat-error').classList.remove('hidden');
  }finally{
    publishingChatBlock=false;
    if(key===chatContextKey()){$('chat-player-blocked').checked=chatPlayerBlocked;$('chat-player-blocked').disabled=liveActionsBlocked();}
  }
}
function clearChatNotices(){
  for(const timer of matchChat.noticeTimers.values())clearTimeout(timer);
  matchChat.noticeTimers.clear();$('chat-notices')?.replaceChildren();
}
function closeMatchChat(clearNotices=false){
  const options=$('chat-options');if(options)options.open=false;
  matchChat.open=false;$('game-view')?.classList.remove('chat-open');$('chat-backdrop')?.classList.add('hidden');$('match-chat')?.classList.add('hidden');$('chat-toggle')?.setAttribute('aria-expanded','false');
  if(clearNotices)clearChatNotices();
}
function chatMessageList(room){
  return Object.entries(room?.chatMessages||{}).filter(([,message])=>message&&roomSeats(room).includes(message.sender)&&typeof message.text==='string'&&message.text.trim()&&message.text.length<=CHAT_LIMIT&&Number.isFinite(message.at)).map(([id,message])=>({id,...message})).sort((a,b)=>a.at-b.at||a.id.localeCompare(b.id));
}
function renderChatHistory(){
  const history=$('chat-history');
  const previousScroll=history.scrollTop;
  const nearBottom=history.scrollHeight-history.scrollTop-history.clientHeight<32;
  history.replaceChildren();
  if(!matchChat.messages.length){const empty=document.createElement('p');empty.className='chat-empty';empty.textContent='Todavía no hay mensajes.';history.append(empty);}
  for(const message of matchChat.messages){
    const item=document.createElement('div');item.className='chat-message'+(message.sender===state.playerId?' chat-message-mine':'');
    const name=document.createElement('strong');name.textContent=message.sender===state.playerId?'Vos':state.room.players?.[message.sender]?.name||'Rival';
    const text=document.createElement('p');text.textContent=message.text;
    item.append(name,text);
    if(message.sender!==state.playerId&&matchChat.reporting){
      const report=document.createElement('button');report.type='button';report.className='chat-report-message';report.textContent=matchChat.reported.has(message.id)?'Reporte enviado':'Reportar mensaje';report.disabled=matchChat.reported.has(message.id);report.setAttribute('aria-label','Reportar este mensaje de '+name.textContent);
      report.addEventListener('click',()=>reportChatMessage(message,report));item.append(report);
    }
    history.append(item);
  }
  history.scrollTop=nearBottom||!matchChat.open?history.scrollHeight:previousScroll;
}
async function reportChatMessage(message,button){
  if(matchChat.reported.has(message.id)||!chatAvailable())return;
  button.disabled=true;button.textContent='Enviando…';
  try{
    const player=state.room.players?.[message.sender],playerName=player?.name||'Rival';
    const reportText=`Reporte de chat. Usuario: ${playerName} (${player?.uid||'sin ID'}). Mensaje: «${message.text}»`;
    const report={action:'report',message:reportText,requestId:crypto.randomUUID(),localId:state.roomCode,mode:'online'};
    if(state.room.creditMatch?.id)report.matchId=state.room.creditMatch.id;
    await creditApi('playerConsole',report);
    matchChat.reported.add(message.id);setChatReporting(false);toast('Reporte enviado.');
  }catch(error){
    button.disabled=false;button.textContent='No se pudo reportar';
    $('chat-error').textContent=error.message||'No se pudo enviar el reporte. Volvé a intentar.';$('chat-error').classList.remove('hidden');
  }
}
function updateChatUnread(){
  $('chat-toggle').setAttribute('aria-label',(chatMuted?'Abrir chat, mensajes silenciados':'Abrir chat')+(matchChat.unread?`, ${matchChat.unread} mensajes nuevos`:''));
  $('chat-toggle').classList.toggle('chat-is-muted',chatMuted);
}
function showChatNotice(message){
  const notice=document.createElement('div');notice.className='chat-notice';
  const content=document.createElement('div'),name=document.createElement('strong'),text=document.createElement('p'),close=document.createElement('button');
  name.textContent=message.sender===state.playerId?'Vos':state.room.players?.[message.sender]?.name||'Rival';text.textContent=message.text;
  close.type='button';close.textContent='×';close.setAttribute('aria-label','Cerrar mensaje');
  const dismiss=()=>{clearTimeout(matchChat.noticeTimers.get(message.id));matchChat.noticeTimers.delete(message.id);notice.remove();};
  close.addEventListener('click',dismiss);content.append(name,text);notice.append(content,close);$('chat-notices').append(notice);
  matchChat.noticeTimers.set(message.id,setTimeout(dismiss,CHAT_NOTICE_MS));
  return dismiss;
}
function syncMatchChat(){
  const available=chatAvailable();$('chat-toggle').classList.toggle('hidden',!available);
  if(!available){closeMatchChat(true);return;}
  const key=chatContextKey(),messages=chatMessageList(state.room),fresh=matchChat.key!==key;
  if(fresh){
    if(state.room.mode==='2v2'){
      let select=$('chat-block-target');
      if(!select){select=document.createElement('select');select.id='chat-block-target';select.className='table-mode-select';select.setAttribute('aria-label','Jugador para bloquear');document.querySelector('.chat-options-panel').prepend(select);select.addEventListener('change',()=>loadPersistentChatBlock(chatContextKey()));}
      select.innerHTML=roomSeats().filter(p=>p!==state.playerId&&state.room.players?.[p]&&!state.room.players[p].bot).map(p=>'<option value="'+p+'">'+escapeHtml(state.room.players[p].name||'Jugador')+'</option>').join('');
    }
    if($('chat-block-target'))$('chat-block-target').hidden=state.room.mode!=='2v2';
    chatPlayerBlocked=false;matchChat.reporting=false;
    $('chat-report-mode')?.setAttribute('aria-pressed','false');
    if($('chat-report-mode'))$('chat-report-mode').textContent='Reportar un mensaje';
    $('chat-report-hint')?.classList.add('hidden');
    const ownPreference=state.room.chatPreferences?.[state.playerId];chatMuted=!!(ownPreference?.muted&&ownPreference.uid===state.uid);
    closeMatchChat(true);matchChat.key=key;matchChat.seen=new Set(messages.map(message=>message.id));matchChat.reported=new Set();matchChat.unread=0;matchChat.signature='';matchChat.sending=false;matchChat.pendingOwn=[];
    $('chat-input').value='';$('chat-count').textContent='0/'+CHAT_LIMIT;$('chat-send').disabled=false;$('chat-error').classList.add('hidden');
  }
  if(!fresh)for(const message of messages){
    if(matchChat.seen.has(message.id))continue;
    matchChat.seen.add(message.id);
    if(message.sender===state.playerId){
      // Already shown when it was sent.
      const pending=matchChat.pendingOwn.findIndex(item=>item.text===message.text);
      if(pending>=0){matchChat.pendingOwn.splice(pending,1);continue;}
      if(!chatMuted&&!matchChat.open&&!tablePeople?.endVisible()&&$('game-view').classList.contains('active'))showChatNotice(message);
      continue;
    }
    playChatSound(message.text,state.room.players?.[message.sender]?.uid);
    if(!matchChat.open&&!chatMuted&&!tablePeople?.endVisible())matchChat.unread++;
    if(!chatMuted&&!matchChat.open&&!tablePeople?.endVisible()&&$('game-view').classList.contains('active'))showChatNotice(message);
  }
  matchChat.messages=messages;
  const signature=JSON.stringify(messages);
  if(signature!==matchChat.signature){matchChat.signature=signature;renderChatHistory();}
  $('chat-muted').checked=chatMuted;updateChatUnread();renderChatComposer();
  if(fresh)loadPersistentChatBlock(key);
}
function openMatchChat(){
  syncMatchChat();if(!chatAvailable())return;
  matchChat.open=true;matchChat.unread=0;clearChatNotices();updateChatUnread();
  $('game-view').classList.add('chat-open');$('chat-backdrop').classList.remove('hidden');$('match-chat').classList.remove('hidden');$('chat-toggle').setAttribute('aria-expanded','true');
  $('chat-history').scrollTop=$('chat-history').scrollHeight;$('chat-close').focus();
}
// preset: a quick message sent without touching the typed draft. quiet: sent from the
// result screen, which shows the message itself; the error comes back instead of opening the chat.
async function sendMatchChat(event,preset,quiet=false){
  event?.preventDefault();if(liveActionsBlocked()||!chatAvailable()||matchChat.sending||chatMuted||peerChatMuted()){renderChatComposer();return quiet?'No se puede enviar ahora.':undefined;}
  const input=$('chat-input'),draft=preset??input.value,text=draft.trim();
  if(!text||text.length>CHAT_LIMIT)return;
  const moderationReason=chatModeration?.blockedChatReason(text);
  if(moderationReason){const reason=moderationMessage(moderationReason);if(quiet)return reason;$('chat-error').textContent=reason;$('chat-error').classList.remove('hidden');return;}
  const code=state.roomCode,key=chatContextKey(),sender=state.playerId,uid=state.uid,matchNumber=Number(state.room.matchNumber||1);
  matchChat.sending=true;$('chat-send').disabled=true;$('chat-error').classList.add('hidden');
  // Close at once and show the message the way the rival sees it; the server copy is then skipped.
  const own={id:`local-${Date.now()}`,sender,text};matchChat.pendingOwn.push(own);
  let dismissOwn=()=>{};if(!quiet){closeMatchChat();dismissOwn=showChatNotice(own);}playChatSound(text,state.uid);
  if(preset==null){input.value='';$('chat-count').textContent='0/'+CHAT_LIMIT;}
  try{
    if(state.room?.managedCredits){await creditCommand({kind:'chat',text});return;}
    const fb=state.firebase,messageRef=fb.push(fb.ref(fb.db,`rooms/${code}/public/chatMessages`));
    const result=await fb.runTransaction(fb.ref(fb.db,`rooms/${code}/public`),room=>{
      if(!room||room.status==='closed'||Number(room.matchNumber||1)!==matchNumber||room.players?.[sender]?.uid!==uid||!room.players?.[otherPlayer(sender)]||peerChatMuted(room))return;
      return {...room,chatMessages:{...(room.chatMessages||{}),[messageRef.key]:{sender,text,at:gameTime()}}};
    },{applyLocally:false});
    if(!result.committed){
      if(key===chatContextKey()&&peerChatMuted(result.snapshot?.val())){matchChat.pendingOwn=matchChat.pendingOwn.filter(item=>item!==own);dismissOwn();state.room=result.snapshot.val();renderChatComposer();return;}
      throw new Error('chat-unavailable');
    }
  }catch(error){
    console.error('[truco:chat]',error);
    if(key===chatContextKey()){
      matchChat.pendingOwn=matchChat.pendingOwn.filter(item=>item!==own);dismissOwn();
      if(quiet)return 'No se pudo enviar. Volvé a intentar.';
      if(preset==null&&!input.value){input.value=draft;$('chat-count').textContent=`${draft.length}/${CHAT_LIMIT}`;}
      openMatchChat();$('chat-error').textContent='No se pudo enviar. Volvé a intentar.';$('chat-error').classList.remove('hidden');
    }
  }finally{if(key===chatContextKey()){matchChat.sending=false;renderChatComposer();}}
}
// Another person at the table whose connection the table server saw drop (they closed the
// page or the app): on the result screen that means they left.
function offlinePeer(room=state.room){
  if(!room)return null;
  return roomSeats(room).find(seat=>{
    const presence=room.connectionPresence?.[seat],person=room.players?.[seat];
    return seat!==state.playerId&&person?.uid&&!person.bot&&presence?.online===false&&presence.uid===person.uid&&Number(presence.matchNumber)===Number(room.matchNumber||1);
  })||null;
}
// The result screen's chat: the table chat's messages and why it cannot be used, if so.
function endChatState(){
  const room=state.room,left=room?.tableClosed;
  const unavailable=left?(room.mode==='2v2'?'Un jugador se fue de la mesa: el chat se cerró.':(room.players?.[otherPlayer(state.playerId)]?.name||'Tu rival')+' se fue de la mesa. Ya no puede leer mensajes.'):
    !chatAvailable()?'El chat no está disponible.':liveActionsBlocked()?'Sin conexión. Esperá un momento.':chatMuted?'Silenciaste los mensajes de esta mesa.':peerChatMuted()?'Tu rival silenció los mensajes.':'';
  // Someone left (abandoned, dropped or closed the table): nobody is there to read, so no chat.
  const gone=!!left||['abandon','disconnect'].includes(room?.matchResult?.reason)||!!offlinePeer(room);
  return {messages:matchChat.messages||[],pending:matchChat.pendingOwn||[],sending:!!matchChat.sending,unavailable,gone};
}
function sendEndChat(text){return sendMatchChat(null,text,true);}
function showView(id) { document.getElementById('tab-island')?.classList.remove('compact'); if(id==='game-view')journeyStep('played'); if(!$(id).classList.contains('active'))clearToast(); if(id!=='game-view'){state.preparingRoom=null;$('game-view').classList.remove('table-preparing');}document.documentElement.classList.remove('opening-invitation'); views.forEach((name) => $(name).classList.toggle('active', name === id)); document.querySelectorAll('.tab-island-item').forEach(tab=>tab.classList.toggle('active',tab.dataset.view===id)); placeIslandPill(); if(id!=='game-view'){closeMatchChat(true);closeTableTips();} if(id==='welcome-view'){requestAnimationFrame(showLobbyOnboarding);setTimeout(maybeShowFeatures,1500);} }
function liveActionsBlocked(){
  return !!(state.room&&!state.localGame&&!state.room.tableClosed&&(navigator.onLine===false||!roomTransportConnected()||state.connectionReady!==true));
}
// Credit tables live on the table server socket; the old RTDB rooms used Firebase.
function roomTransportConnected(){
  return state.room?.managedCredits?state.liveConnected===true:state.firebaseConnected===true;
}
let liveTablesClient=null,voiceCall=null;
function liveTables(){
  return liveTablesClient??=createLiveTables({token:async()=>{
    const user=state.firebase?.auth?.currentUser;
    if(!user)throw new Error('Iniciá sesión con tu cuenta.');
    return user.getIdToken();
  }});
}
// The table server says where credits live; with the bank, the balance comes from its socket.
async function creditWalletSource(){
  await firebaseServices();
  const live=liveTables();
  return (await live.creditsBackend())==='bank'?live.wallet:null;
}
function liveSnapshot(value){return {exists:()=>value!=null,val:()=>value??null};}
const TABLE_CODE_ALPHABET='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function newTableCode(){
  return Array.from(crypto.getRandomValues(new Uint32Array(5)),n=>TABLE_CODE_ALPHABET[n%TABLE_CODE_ALPHABET.length]).join('');
}
// Same shape as the server's waiting table, shown until the server confirms it.
function provisionalTable({stake,targetPoints,mode,visibility},name){
  const person={uid:state.uid,name,online:true};
  return {managedCredits:true,mode,creditMatch:{id:null,stake,pot:stake*(mode==='2v2'?4:2),hasPassword:visibility==='password'},revision:0,status:'waiting',deviceMode:'two',createdAt:Date.now(),targetPoints,table:person,players:{player1:person},scores:{player1:0,player2:0},handNumber:1,trickCards:[],feed:[]};
}
async function confirmCreatedTable(code,data){
  try{
    // Apply the confirmed table at once: until then it has no match id and commands are ignored.
    applyActionReceipt(await liveTables().call(code,'create',data),code);
    void credits.sync().catch(error=>console.error('[truco:wallet-sync]',error));
    if(state.pendingCreate===code)state.pendingCreate=null;
    // The player left while the reservation was being confirmed.
    if(state.cancelAfterCreate===code&&state.roomCode===code){state.cancelAfterCreate=null;await creditCommand({kind:'cancel'});returnToLobby();}
  }catch(error){
    console.error('[truco:create] failed',error);
    if(state.pendingCreate===code)state.pendingCreate=null;
    if(state.roomCode===code)returnToLobby();else liveTables().closeTable(code);
    if(error?.code!=='closed')toast(error.code==='code-taken'?'No pudimos crear la mesa. Volvé a intentar.':firebaseError(error),true);
  }
}
async function liveTableApi(name,data){
  await firebaseServices();
  const live=liveTables();
  if(name==='creditCreateTable'){
    // The table server owns one object per code; a taken code is retried with a new one.
    for(let attempt=0;attempt<5;attempt++){
      const code=newTableCode();
      try{return await live.call(code,'create',data);}
      catch(error){live.closeTable(code);if(error.code!=='code-taken')throw error;}
    }
    throw new Error('No pudimos crear la mesa. Volvé a intentar.');
  }
  const {code,...rest}=data;
  return live.call(code,name==='creditJoinTable'?'join':'act',rest);
}
// Socket state of the current table drives the reconnection banner and resync.
let liveConnectionWatch=null;
function watchLiveConnection(code){
  if(liveConnectionWatch?.code===code)return;
  liveConnectionWatch?.stop();
  const live=liveTables();
  state.liveConnected=live.tableConnected(code);
  const stop=live.onTableConnection(code,connected=>{
    if(state.roomCode!==code)return;
    state.liveConnected=connected;
    state.connectionEpoch=(state.connectionEpoch||0)+1;state.connectionReady=false;
    if(connected)refreshLiveConnection();
    if(state.room){renderTurnTimer();syncLiveControls();}
  });
  liveConnectionWatch={code,stop};
  voiceCall?.attach(code);
}
function stopLiveTable(){
  voiceCall?.detach();
  liveConnectionWatch?.stop();liveConnectionWatch=null;state.liveConnected=false;
  liveTablesClient?.closeAllTables();
}
function syncLiveControls(){
  const blocked=liveActionsBlocked(),busy=!!(state.liveAction||state.playActionInFlight||state.foldInFlight);
  $('game-view').classList.toggle('connection-recovering',blocked);
  $('game-view').classList.toggle('action-sending',busy);
  for(const button of document.querySelectorAll('#player-actions button,#envido-picker button,#draw-deck,#request-rematch,#accept-rematch,#decline-rematch'))button.disabled=blocked||busy||rematchInFlight;
  syncRematchCreditControls();
  $('fold-hand').disabled=blocked||busy||!canFoldHand(state.room,state.playerId);
  for(const card of $('hand').querySelectorAll('.hand-card'))card.disabled=blocked||busy;
}
async function refreshLiveConnection(){
  if(!state.room||state.room.tableClosed||state.localGame||!roomTransportConnected())return;
  const code=state.roomCode,epoch=state.connectionEpoch||0,key=code+':'+epoch;
  if(state.connectionSyncKey===key)return;
  state.connectionSyncKey=key;state.connectionReady=false;
  try{
    const fb=state.firebase,player=state.playerId;
    const [publicSnap,privateSnap]=state.room.managedCredits
      ?await liveTables().readTable(code).then(({room,hand})=>[liveSnapshot(room),liveSnapshot(hand)])
      :await Promise.all([
        fb.get(fb.ref(fb.db,'rooms/'+code+'/public')),
        fb.get(fb.ref(fb.db,'hands/'+code+'/'+state.uid))
      ]);
    if(state.localGame||state.roomCode!==code||(state.connectionEpoch||0)!==epoch||!roomTransportConnected())return;
    const room=publicSnap.val();
    if(!room&&state.pendingCreate===code)throw new Error('create-pending');
    if(!room||room.status==='closed'){if(keepFinishedResult(room||state.room))return;returnToLobby('La mesa ya no está disponible.');return;}
    if(roomSeatForUid(room,state.uid)!==player){returnToLobby('Tu lugar ya no está disponible.');return;}
    const deal=privateSnap?.val();
    if(['started','timed-out'].includes(room.status)&&!privateHandMatchesRoom(deal,room))throw new Error('hand-sync-pending');
    state.room=room;state.privateDeal=deal||null;syncPrivateHand();
    await syncRoomPresence();
    if(state.roomCode!==code||state.localGame||(state.connectionEpoch||0)!==epoch||!roomTransportConnected())return;
    if(['started','timed-out'].includes(state.room.status)&&!privateHandMatchesRoom(state.privateDeal,state.room))throw new Error('hand-sync-pending');
    state.connectionReady=true;
    if(state.room.status==='waiting')renderWaiting();else{renderGame();publishChatMute();}
  }catch(error){
    console.warn('[truco:resync]',error);
    if(state.roomCode===code&&(state.connectionEpoch||0)===epoch&&roomTransportConnected()){
      clearTimeout(state.connectionSyncRetry);
      state.connectionSyncRetry=setTimeout(refreshLiveConnection,1000);
    }
  }finally{if(state.connectionSyncKey===key)state.connectionSyncKey=null;syncLiveControls();}
}
function touchFeedback(button){
  if(!button)return;
  button.animate?.([{filter:'brightness(1)'},{filter:'brightness(1.3)'},{filter:'brightness(1)'}],{duration:220});
}
async function runLiveAction(button,action){
  if(liveActionsBlocked()||state.liveAction||state.playActionInFlight||state.foldInFlight)return;
  touchFeedback(button);
  if(state.localGame){await action();return;}
  const token={code:state.roomCode,buttonId:button?.id,action:button?.dataset?.action};state.liveAction=token;
  button?.classList.add('action-pending');button?.setAttribute('aria-busy','true');syncLiveControls();renderConnectionNotice();
  try{await action();}
  catch(error){console.error('[truco:action]',error);toast(firebaseError(error),true);}
  finally{
    if(state.liveAction===token)state.liveAction=null;
    button?.classList.remove('action-pending');button?.removeAttribute('aria-busy');
    if(state.roomCode===token.code){renderGame();syncLiveControls();}
  }
}
function suitSvg(suit){
  const paths={
    oro:'<path d="M24 3 42 24 24 45 6 24 24 3Z"/><path d="m24 11 11 13-11 13-11-13 11-13Z" class="suit-cutout"/>',
    copa:'<path d="M5 8h38v5c0 12-7 20-16 22v5h9v5H12v-5h9v-5C12 33 5 25 5 13V8Z"/><path d="M10 13c0 9 5 15 14 18 9-3 14-9 14-18H10Z" class="suit-cutout"/>',
    espada:'<path d="M24 3C19 12 6 20 6 31c0 8 6 12 13 10l-5 5h20l-5-5c7 2 13-2 13-10C42 20 29 12 24 3Z"/><path d="M24 12 12 29c-2 4 0 8 4 8 3 0 5-2 8-6 3 4 5 6 8 6 4 0 6-4 4-8L24 12Z" class="suit-cutout"/>',
    basto:'<path d="M19 5c-8-6-17 2-12 10-9 4-5 17 5 16 3 0 5-1 7-4l2 7-7 7v4h20v-4l-7-7 2-7c2 3 4 4 7 4 10 1 14-12 5-16 5-8-4-16-12-10l-5 5-5-5Z"/><path d="M14 12c-3-3-6 0-4 3-4 1-3 6 1 6 2 0 3-1 4-3l5 11 2 1 2-1 5-11c1 2 2 3 4 3 4 0 5-5 1-6 2-3-1-6-4-3l-6 6-6-6Z" class="suit-cutout"/>'
  };
  return `<svg class="suit-icon suit-${suit}" viewBox="0 0 48 48" aria-hidden="true" focusable="false">${paths[suit]||paths.basto}</svg>`;
}
function setupSuitIcons(root=document){root.querySelectorAll('[data-suit-icon]').forEach(el=>{el.innerHTML=suitSvg(el.dataset.suitIcon);});}

function renderPointsPicker(){
  const menu=$('points-picker-menu'),select=$('target-points');
  menu.innerHTML=[10,20,30,40].map(points=>`<button type="button" class="points-option ${Number(select.value)===points?'selected':''}" aria-pressed="${Number(select.value)===points}" data-points="${points}">${points}<span>puntos</span></button>`).join('');
  $('points-picker-trigger').querySelector('span').textContent=`${select.value} puntos`;
  menu.querySelectorAll('[data-points]').forEach(option=>option.addEventListener('click',()=>{
    select.value=option.dataset.points;renderPointsPicker();$('points-picker-trigger').setAttribute('aria-expanded','false');
  }));
}
function toast(message, global = false, duration = 2400) {
  const el = $(global ? 'global-toast' : 'toast'); el.textContent = message; el.classList.add('show');
  clearTimeout(el._timer); el._timer = setTimeout(() => {el.classList.remove('show');el.textContent='';}, duration);
}
function clearToast(){const el=$('toast');clearTimeout(el._timer);el.classList.remove('show');el.textContent='';}
function makeCode() { return Array.from({length:5}, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[Math.floor(Math.random()*32)]).join(''); }
const callSeen=new Map();
const receivedCallNotices=new Map();
// The voice of the calls starts on (like the sound messages); only the speaker button turns it off.
let soundEnabled=(()=>{try{return localStorage.getItem('truco-call-sound')!=='off';}catch{return true;}})();
let voiceUnlocked=false;
let activeVoiceUtterance=null;
// The sound messages play unless the player turned the voice off on purpose.
const chatSoundsMuted=()=>{try{return localStorage.getItem('truco-call-sound')==='off';}catch{return false;}};
// The Android app speaks the calls with the phone's own voice (its web view has no speech synthesis).
const nativeVoice=()=>globalThis.trucoNative?.nativeVoice||null;
// For the time-spent statistics: which part of the game is open, and whether someone signed in.
globalThis.trucoSignedIn=()=>!!state.uid;
globalThis.trucoArea=()=>{
  const view=document.querySelector('.view.active')?.id;
  if(view==='game-view')return state.learning?'aprender':state.localGame?'bot':'partida';
  return {'welcome-view':'inicio','setup-view':'lobby','friends-view':'lobby','invite-view':'lobby','waiting-view':'sala','learn-view':'aprender','scorer-view':'anotador'}[view]||'otra';
};
function unlockVoice(){
  // The calls play as clips through the same audio as the sound messages.
  if(!chatSoundsMuted()||soundEnabled)unlockChatSounds();
  if(soundEnabled&&nativeVoice()){voiceUnlocked=true;return;}
  if(voiceUnlocked||!soundEnabled||!('speechSynthesis' in window))return;
  // Start a silent synthesis session directly inside the user's gesture on iOS.
  try{
    const synth=window.speechSynthesis;
    const primer=new SpeechSynthesisUtterance('.');
    primer.lang='es-ES';primer.volume=0;
    activeVoiceUtterance=primer;
    synth.speak(primer);
    synth.resume();
    voiceUnlocked=true;
  }catch(error){console.warn('[truco:voice] unlock failed',error);}
}
// Quick messages with their own audio clip, heard by the whole table when the voice is on.
const chatSoundKey=text=>String(text||'').toLocaleLowerCase('es').replace(/[^a-záéíóúñ ]/g,'').trim();
const CHAT_SOUNDS=Object.fromEntries(SOUND_MESSAGES.map(sound=>[chatSoundKey(sound.text),sound]));
// The clips play through Web Audio: iOS only lets sound start from a gesture, so every tap
// resumes the context (iOS also suspends it in the background) and the clips are decoded ahead.
let chatAudioContext=null,chatStuck=false,chatBackground=false;const chatBuffers=new Map();
// Coming back from another app, iOS often leaves the context "running" but silent (or suspended
// for good): the first tap after returning makes a fresh one, and meanwhile it is asked to resume.
function chatLeftApp(){if(chatAudioContext&&touchDevice())chatBackground=true;}
function chatBackToApp(){const ctx=chatAudioContext;if(ctx&&ctx.state!=='running')ctx.resume().catch(()=>{});}
document.addEventListener('visibilitychange',()=>{if(document.hidden)chatLeftApp();else chatBackToApp();});
window.addEventListener('pagehide',chatLeftApp);
window.addEventListener('pageshow',chatBackToApp);
function chatContext(){const Context=window.AudioContext||window.webkitAudioContext;if(!Context)return null;chatAudioContext??=new Context();return chatAudioContext;}
function loadChatSound(src){
  const ctx=chatContext();if(!ctx)return Promise.reject(new Error('no audio'));
  if(!chatBuffers.has(src))chatBuffers.set(src,fetch(src).then(r=>r.arrayBuffer()).then(data=>new Promise((resolve,reject)=>ctx.decodeAudioData(data,resolve,reject))).catch(error=>{chatBuffers.delete(src);throw error;}));
  return chatBuffers.get(src);
}
// Desktop Safari can leave Web Audio suspended (or "interrupted") and then drops the clip
// silently, so computers also keep a plain audio element per clip, started once inside a
// tap so it may play later without one.
const touchDevice=()=>navigator.maxTouchPoints>0;
const chatElements=new Map();
function chatElement(src){
  let audio=chatElements.get(src);
  if(!audio){audio=new Audio(src);audio.preload='auto';chatElements.set(src,audio);}
  return audio;
}
function primeChatElements(){
  for(const sound of Object.values(CHAT_SOUNDS)){
    if(chatElements.has(sound.src))continue;
    const audio=chatElement(sound.src);audio.muted=true;
    audio.play().then(()=>{audio.pause();audio.currentTime=0;}).catch(()=>{}).finally(()=>{audio.muted=false;});
  }
}
function playChatElement(src){const audio=chatElement(src);try{audio.currentTime=0;}catch{/* Not loaded yet. */}audio.play().catch(()=>{});}
function unlockChatSounds(){
  if(!touchDevice())primeChatElements();
  let ctx=chatContext();if(!ctx)return;
  if(ctx.state!=='running'||chatBackground){
    // iOS can leave a context stuck after an interruption (a call, another app's audio, the background):
    // it never runs again, so a fresh one is made inside this tap (decoded clips still work in it).
    if(ctx.state==='interrupted'||chatStuck||chatBackground){try{ctx.close().catch(()=>{});}catch{/* Already closed. */}chatAudioContext=null;chatStuck=false;ctx=chatContext();}
    ctx.resume().catch(()=>{});const silent=ctx.createBufferSource();silent.buffer=ctx.createBuffer(1,1,22050);silent.connect(ctx.destination);silent.start(0);
    setTimeout(()=>{if(ctx===chatAudioContext&&ctx.state!=='running')chatStuck=true;},600);
    chatBackground=false;
  }
  for(const sound of Object.values(CHAT_SOUNDS))loadChatSound(sound.src).catch(()=>{});
  preloadCallClips();
}
// iOS keeps web sounds quiet with the silent switch on; while a clip plays the page asks
// for media playback (iOS 17+), and afterwards gives the sound back to the other apps.
let chatClipsPlaying=0;
function mediaSession(type){try{if(navigator.audioSession&&touchDevice())navigator.audioSession.type=type;}catch{/* Not supported. */}}
function startChatSound(src){
  const ctx=chatContext();
  if(!ctx){playChatElement(src);return;}
  loadChatSound(src).then(async buffer=>{
    if(ctx.state!=='running')await Promise.race([ctx.resume().catch(()=>{}),new Promise(done=>setTimeout(done,300))]);
    // Still not running: the computer plays it through the audio element instead.
    if(ctx.state!=='running'&&!touchDevice()){playChatElement(src);return;}
    // Still not running on a phone: the next tap makes a fresh context.
    if(ctx.state!=='running')chatStuck=true;
    mediaSession('playback');
    const source=ctx.createBufferSource();source.buffer=buffer;source.connect(ctx.destination);
    chatClipsPlaying++;source.onended=()=>{if(--chatClipsPlaying===0)mediaSession('auto');};
    source.start(0);
  }).catch(()=>{if(!touchDevice())playChatElement(src);});
}
// Anyone hears it (voice on, chat not muted); it plays only if the sender's level has it.
function playChatSound(text,senderUid){
  const sound=CHAT_SOUNDS[chatSoundKey(text)];if(!sound||chatSoundsMuted()||chatMuted)return;
  const level=senderUid?profiles.levelNumber(senderUid):null;if(level!=null&&level<sound.level)return;
  startChatSound(sound.src);
}
// A rival (anyone else at the table) who muted the chat gets no sound messages.
function someoneMutedChat(room=state.room){return roomSeats().some(p=>{if(p===state.playerId)return false;const preference=room?.chatPreferences?.[p];return !!(preference?.muted&&preference.uid===room?.players?.[p]?.uid);});}
let callNoticeTimer=null;
const CALL_NOTICE_DURATION=4000;
function spokenCall(text=''){
  if(/\bdice QUIERO\b/i.test(text))return 'Quiero';
  if(/\bresponde:\s*tiene\b/i.test(text))return 'Tiene';
  if(/\bla m[ií]a es flor\b/i.test(text))return 'La mía es flor';
  if(/se fue al mazo/i.test(text))return 'Me voy al mazo';
  const points=text.match(/\bcanta (\d+) (tantos?|son mejores|son iguales|de flor)\b/i);
  if(points)return `${points[1]} ${points[2]}`;
  if(/: son buenas\./i.test(text))return 'Son buenas';
  if(!/\b(canta|dice|responde|quiere)\b/i.test(text))return null;
  if(/no quiere/i.test(text))return 'No quiero';
  if(/quiere/i.test(text))return 'Quiero';
  return ['contra flor al resto','con flor envido','falta envido','real envido','envido','vale cuatro','retruco','truco','flor'].find(call=>text.toLowerCase().includes(call))||null;
}
function callNoticeText(text=''){
  return text.replace(/\bcanta (?=(?:envido|real envido|falta envido|truco|retruco|vale cuatro)\b)/gi,'dice ').replace(/(\bcanta flor\.)[\s\S]*$/i,'$1');
}
function ownCallVerb(main,bet){
  const call=main.toLocaleLowerCase('es-UY');
  if(call==='truco')return 'Gritaste';
  if(call==='flor')return 'Cantaste';
  if(call==='envido'&&!(bet?.calls?.length>1)&&!(bet?.accepted>0))return 'Tocaste';
  return 'Dijiste';
}
function callNoticeHtml(notice,room=state.room,compact=false){
  const main=notice.spoken||spokenCall(notice.text||'');
  if(!main)return escapeHtml(callNoticeText(notice.text||''));
  if(compact)return `<strong>${escapeHtml(main.toLocaleUpperCase('es-UY'))}</strong>`;
  if(notice.from===state.playerId){
    return `${escapeHtml(notice.selfVerb||'Dijiste')} <strong>${escapeHtml(main.toLocaleUpperCase('es-UY'))}</strong>`;
  }
  const name=room?.players?.[notice.from]?.name||'Tu rival';
  const verb=main.toLowerCase()==='flor'?'canta':'dice';
  return `${escapeHtml(name)} ${verb} <strong>${escapeHtml(main.toLocaleUpperCase('es-UY'))}</strong>`;
}
function makeCallNotice(text,bet=state.room?.pendingBet){
  text=callNoticeText(text);
  // The call is read after the speaker's name: a name like "Nonono" must not turn "quiere" into "no quiere".
  const speaker=state.room?.players?.[state.playerId]?.name||'';
  const spoken=spokenCall(speaker&&text.startsWith(speaker)?text.slice(speaker.length):text);
  if(!spoken||!['player1','player2'].includes(state.playerId))return null;
  return {...(spoken==='Me voy al mazo'?{kind:'fold'}:{}),id:crypto.randomUUID(),from:state.playerId,to:state.playerId==='player1'?'player2':'player1',text:spoken==='Tiene'||spoken==='Me voy al mazo'?text.split('.')[0]+'.':/\bcanta \d+ (tantos?|son mejores|son iguales|de flor)\b/i.test(text)?spoken:text,spoken,selfVerb:ownCallVerb(spoken,bet),time:Date.now(),handNumber:state.room?.handNumber||1};
}

// Practice gives a little more time to read each result.
const PRACTICE_PAUSE_MS=5000;
// Cards stay on the table this long after the last one of a round (online and against the bot; Aprender keeps PRACTICE_PAUSE_MS).
const TRICK_PAUSE_MS=1500;
// End of a hand showing cards (envido, flor, a wrong declaration) and the pause before the next hand
// after a fold, a "no quiero" or a side bet that ends the match.
const REVEAL_PAUSE_MS=3000,NEXT_HAND_PAUSE_MS=2000;
// A turn: 30 s, then 10 s of warning; after that the hand is lost.
const TURN_LIMIT_MS=40000;
let roundPauseTimer=null;
const roundPauseArrivals=new Map();
// Live tables set their deadlines with the table server clock; count down with that clock.
function gameTime(){
  if(state.localGame)return Date.now();
  const live=state.room?.managedCredits?liveTablesClient?.clockOffset(state.roomCode):null;
  return Date.now()+(live??(Number(state.serverTimeOffset)||0));
}
function roundPauseInfo(room=state.room){
  if(!room)return null;
  let key,endsAt,duration,label;
  if(room.resolvingTrick){
    key='trick:'+room.resolutionId;endsAt=room.resolutionEndsAt;duration=state.learning?PRACTICE_PAUSE_MS:TRICK_PAUSE_MS;
    const next=room.resolvedTrickWinner||room.mano;
    label=room.handComplete?'Siguiente mano':next===state.playerId?'Jugás en':'Pausa';
  }else if(room.status==='revealing'&&room.endReveal){
    key='reveal:'+room.endReveal.id;endsAt=room.endReveal.endsAt;duration=state.learning?PRACTICE_PAUSE_MS:REVEAL_PAUSE_MS;label='Siguiente mano';
  }else if(room.pendingNextHand){
    key='redeal:'+room.pendingNextHand.id;endsAt=room.pendingNextHand.endsAt;duration=state.learning?PRACTICE_PAUSE_MS:NEXT_HAND_PAUSE_MS;label='Siguiente mano';
  }else return null;
  const arrivalKey=`${state.roomCode}:${room.handNumber}:${key}`;
  if(!Number.isFinite(Number(endsAt))||endsAt==null){
    if(!roundPauseArrivals.has(arrivalKey))roundPauseArrivals.set(arrivalKey,gameTime()+duration);
    endsAt=roundPauseArrivals.get(arrivalKey);
  }
  // The round pause (1.5 s) counts "2 s" for half a second, then "1 s".
  return {key,label,endsAt:Number(endsAt),seconds:Math.max(0,Math.ceil((Number(endsAt)-(state.learning?.paused?(state.learning.pausedAt??gameTime()):gameTime()))/1000))};
}
function pauseMessage(){
  const pause=roundPauseInfo();
  if(!pause)return null;
  return pause.seconds>0?`Pausa entre jugadas: faltan ${pause.seconds} ${pause.seconds===1?'segundo':'segundos'}.`:'La pausa terminó. Esperá un instante mientras continúa la partida.';
}
function renderRoundPauseTimer(){
  clearTimeout(roundPauseTimer);roundPauseTimer=null;
  const el=$('round-pause-timer'),pause=roundPauseInfo();
  const visible=!!pause&&$('game-view').classList.contains('active');
  el.classList.toggle('hidden',!visible);
  $('turn-badge').classList.toggle('pause-countdown',!!pause);
  if(!visible){el.textContent='';return;}
  if(el.parentElement!==$('turn-badge'))$('turn-badge').append(el);
  el.textContent=pause.seconds+' s';
  roundPauseTimer=setTimeout(()=>renderRoundPauseTimer(),200);
}

// The calls are recorded clips (assets/voces/<voz>/<frase>.mp3) with the voice of whoever sings:
// each player picks theirs ("Tu voz en la mesa", Tomás by default; bots are Tomás). "Voz que
// escuchás" can force one voice for everybody. A phrase without a clip uses the device voice.
// Tomás replaced Ramón: whoever had 'ramon' saved hears and plays with Tomás.
const CALL_VOICES=['tomas','malena'];
const VOICE_PHRASES=new Set(['truco','retruco','vale-cuatro','quiero','no-quiero','envido','real-envido','falta-envido','flor','con-flor-envido','contra-flor-al-resto','la-mia-es-flor','son-buenas','tiene','me-voy-al-mazo','paso','flor-y-me-voy-al-mazo',
  ...[0,1,2,3,4,5,6,7,20,21,22,23,24,25,26,27,28,29,30,31,32,33,34,35,36,37].flatMap(n=>[n+(n===1?'-tanto':'-tantos'),n+'-son-mejores']),...Array.from({length:19},(_,i)=>(20+i)+'-de-flor')]);
const voiceKey=text=>String(text||'').toLocaleLowerCase('es').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9 ]/g,' ').trim().replace(/\s+/g,'-');
const storedVoice=key=>{try{return localStorage.getItem(key);}catch{return null;}};
function listenVoice(){const v=storedVoice('truco-voz-escucha');if(v==='ramon')return 'tomas';return CALL_VOICES.includes(v)?v:'auto';}
function myCallVoice(){const v=profiles?.mine?.()?.voice||storedVoice('truco-voz-propia');return CALL_VOICES.includes(v)?v:'tomas';}
function callVoiceOf(seat){
  const forced=listenVoice();if(forced!=='auto')return forced;
  if(!seat||seat===state.playerId)return myCallVoice();
  const person=state.room?.players?.[seat],uid=person?.uid;
  if(!uid||person.bot||String(uid).startsWith('house_')||String(uid).startsWith('bot:'))return 'tomas';
  const v=profiles?.profileOf?.(uid,person.name)?.voice;return CALL_VOICES.includes(v)?v:'tomas';
}
let callClip=null;
function playCallClip(src){
  const ctx=chatContext();
  if(!ctx)return Promise.reject(new Error('no audio'));
  return loadChatSound(src).then(async buffer=>{
    if(ctx.state!=='running')await Promise.race([ctx.resume().catch(()=>{}),new Promise(done=>setTimeout(done,300))]);
    if(ctx.state!=='running'){if(touchDevice())chatStuck=true;throw new Error('audio suspended');}
    try{callClip?.stop();}catch{/* Already over. */}
    mediaSession('playback');
    const source=ctx.createBufferSource();source.buffer=buffer;source.connect(ctx.destination);callClip=source;
    chatClipsPlaying++;source.onended=()=>{if(callClip===source)callClip=null;if(--chatClipsPlaying===0)mediaSession('auto');};
    source.start(0);
  });
}
// The clips of the calls are decoded ahead (both voices) once sound is unlocked.
let callClipsLoaded=false;
function preloadCallClips(){
  if(callClipsLoaded||!chatContext())return;callClipsLoaded=true;
  for(const v of CALL_VOICES)for(const key of ['truco','retruco','vale-cuatro','quiero','no-quiero','envido','real-envido','falta-envido','flor','son-buenas','tiene','me-voy-al-mazo'])loadChatSound(`./assets/voces/${v}/${key}.mp3`).catch(()=>{});
}
function speakCall(text,seat){
  if(!text||!soundEnabled||!voiceUnlocked)return;
  const key=voiceKey(text);
  if(VOICE_PHRASES.has(key)){
    if(!nativeVoice())window.speechSynthesis?.cancel();
    playCallClip(`./assets/voces/${callVoiceOf(seat)}/${key}.mp3`).catch(()=>speakDeviceVoice(text));
    return;
  }
  speakDeviceVoice(text);
}
function speakDeviceVoice(text){
  if(nativeVoice()){nativeVoice().speak(text);return;}
  if(!('speechSynthesis' in window))return;
  window.speechSynthesis.cancel();
  const utterance=new SpeechSynthesisUtterance(text);
  utterance.lang='es-UY';utterance.rate=.88;utterance.pitch=.55;
  const voices=window.speechSynthesis.getVoices();
  utterance.voice=voices.find(v=>v.lang==='es-UY')||voices.find(v=>/^es[-_]/i.test(v.lang))||null;
  utterance.lang=utterance.voice?.lang||'es-ES';
  activeVoiceUtterance=utterance;
  utterance.volume=1;
  window.speechSynthesis.resume();
  window.speechSynthesis.speak(utterance);
}
function renderCallNotice(){
  if(state.botActing)return;
  const role=state.playerId,key=`${state.roomCode}:${role}`;
  const liveNotice=state.room?.callNotice;
  const cached=receivedCallNotices.get(key)?.notice;
  const notice=liveNotice||cached;
  const button=$('player-sound-toggle');
  button.classList.remove('hidden');
  button.innerHTML=`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9H4Z"/>${soundEnabled?'<path d="M16 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14"/>':'<path d="m3 3 18 18"/>'}</svg>`;
  button.setAttribute('aria-label',soundEnabled?'Silenciar voz':'Activar voz');
  button.title=soundEnabled?'Silenciar voz':'Activar voz';
  button.setAttribute('aria-pressed',String(soundEnabled));
  if(state.room?.mode==='2v2'){$('call-notice').classList.add('hidden');return;}
  const el=$('call-notice');
  clearTimeout(callNoticeTimer);callNoticeTimer=null;
  const incoming=notice?.to===role;
  const own=notice?.from===role;
  const addressed=(incoming||own)&&(notice.kind==='fold'||!notice.handNumber||notice.handNumber===state.room?.handNumber);
  let received=receivedCallNotices.get(key);
  if(addressed&&received?.id!==notice.id){
    received={id:notice.id,at:Date.now(),pinned:false,notice};
    receivedCallNotices.set(key,received);
  }
  const remaining=received&&notice&&received.id===notice.id?(Number(notice.duration)||CALL_NOTICE_DURATION)-(Date.now()-received.at):0;
  const pending=state.room?.pendingBet;
  const awaitingResponse=incoming&&addressed&&notice?.kind!=='fold'&&pending&&notice.from===pending.caller&&
    (pending.revealMode?pending.revealTurn===role:pending.responder===role);
  if(awaitingResponse&&received)received.pinned=true;
  const foldVisible=notice?.kind==='fold'&&remaining>0;
  const visible=addressed&&(foldVisible||(notice?.kind!=='fold'&&(awaitingResponse||(!received?.pinned&&remaining>0))));
  const helpOpen=!!state.learning&&!!document.querySelector('.learn-coach-dialog[open]');
  const helpNotice=$('learning-call-notice');
  helpNotice.classList.add('hidden');helpNotice.innerHTML='';
  const evidenceOpen=state.room?.status==='revealing'&&!!state.room.endReveal;
  el.classList.toggle('hidden',!visible||helpOpen||evidenceOpen);
  el.setAttribute('data-speaker',own?'self':'opponent');
  el.innerHTML=visible&&!helpOpen&&!evidenceOpen?callNoticeHtml(notice,state.room,true):'';
  requestAnimationFrame(positionMobileCallNotice);
  if(!visible)return;
  if(!awaitingResponse&&!helpOpen)callNoticeTimer=setTimeout(()=>{callNoticeTimer=null;renderCallNotice();},Math.max(0,remaining));
  if(callSeen.get(key)!==notice.id){
    callSeen.set(key,notice.id);
    speakCall(notice.spoken,notice.from);
  }
}
function cleanName(value, fallback) { return value.trim().slice(0,18) || fallback; }
function savedPlayerName() {
  try { return localStorage.getItem('truco-player-name') || ''; } catch { return ''; }
}
function rememberPlayerName(name) {
  try {
    if(name) localStorage.setItem('truco-player-name', name);
    else localStorage.removeItem('truco-player-name');
  } catch { /* The game can still be used when browser storage is unavailable. */ }
}
$('player-name').value = savedPlayerName();
$('player-name').addEventListener('input', event => {
  rememberPlayerName(cleanName(event.target.value, ''));
});

function isCoordinator() { return !state.room?.managedCredits && state.room?.table?.uid === state.uid; }
// Crear mesa opens with what was chosen the last time a table was created on this device (never the key of a private one).
const TABLE_CHOICE_KEY='truco-table-choice';
function savedTableChoice(){
  let c=null;try{c=JSON.parse(localStorage.getItem(TABLE_CHOICE_KEY)||'null');}catch{}
  const one=(value,options)=>options.includes(value)?value:options[0];
  return {mode:one(c?.mode,['1v1','2v2','bot']),points:one(c?.points,['20','10','30','40']),visibility:one(c?.visibility,['public','password']),level:one(c?.level,['0','6'])};
}
function rememberTableChoice(){
  // A table for an invited friend is not a preference; what was not on screen stays as it was.
  if(state.joining||state.setupForFriend)return;
  const choice={...savedTableChoice(),points:$('target-points').value},bot=$('play-bot').checked;
  if(!account.isGuest())choice.mode=bot?'bot':$('table-mode').value;
  if(!bot){choice.visibility=$('table-visibility').value;if(!$('table-level-row').hidden)choice.level=$('table-level-row').dataset.levelChoice;}
  try{localStorage.setItem(TABLE_CHOICE_KEY,JSON.stringify(choice));}catch{}
}
// fresh: the table comes chosen from elsewhere (the BAR). friend: to invite someone, so no bot and any level.
function configureSetup({fresh=false,friend=false}={}) {
  const last=fresh?{mode:'1v1',points:'20',visibility:'public',level:'0'}:savedTableChoice();
  if(friend){last.level='0';if(last.mode==='bot')last.mode='1v1';}
  state.setupForFriend=friend;
  state.navigationEpoch=(state.navigationEpoch||0)+1;
  state.invitationEntry=false;
  $('table-visibility').value=last.visibility;$('table-password-row').hidden=last.visibility!=='password';
  document.querySelectorAll('[data-visibility]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.visibility===last.visibility)));
  $('target-points').value=last.points;renderPointsPicker();
  // ¿Quién puede entrar?: only someone at level 6 or more sees it.
  $('table-level-row').hidden=!(profiles.levelOf(profiles.mine()?.points).level>=TABLE_MIN_LEVEL);setMinLevel($('table-level-row').hidden?'0':last.level);
  // Guests can only practice against the bot.
  if(last.mode!=='bot')$('table-mode').value=last.mode;
  $('play-bot').checked=account.isGuest()||last.mode==='bot';updateBotSetup();
  state.joining = false;
  if(!state.enteringRoom)$('enter-room').disabled=false;
  showView('setup-view');
}
function firebaseConfigValid(config) { return !!(config && config.apiKey && config.databaseURL && config.projectId && config.appId); }
function loadConfig() {
  try { return JSON.parse(localStorage.getItem(storageKey) || 'null'); } catch { return null; }
}
let firebaseReadyPromise=null;
let creditFunctionsPromise=null,creditTickPending=false;
// In the apps: register this phone for push notifications after signing in. A tap on a
// friend request opens Amigos; a table invitation is shown by the live listener.
async function registerPush(){
  const native=globalThis.trucoNative;if(!native?.registerPush||!state.uid)return;
  const token=await native.registerPush(data=>{if(data?.type==='friend-request')friends.open();else if(data?.type==='tournament-turn'){const other=()=>tournamentScreen?.open(data.tid||null);if(data.tid&&cupTourney)cupTourney.pushed(data.tid,other);else other();}else if(data?.type==='campaign')openCampaign(data);});
  if(token)await creditApi('playerSocial',{action:'register-push',token,platform:native.platform});
}
// A notification sent from the panel's Notificaciones tab: count the tap, then open what it says.
function openCampaign(data){
  if(data.campaign&&data.campaign!=='test')creditApi('playerSocial',{action:'push-open',campaign:String(data.campaign)}).catch(()=>{});
  if(data.open==='friends')setTimeout(()=>friends.open(),300);
  else if(data.open==='bar'&&!state.room)setTimeout(()=>$('virtual-lobby')?.click(),600);
}
// Mi cuenta, in the apps: reminders and news by notification on or off (they are on unless turned off).
async function loadPushPref(){
  const row=$('account-push-row'),input=$('account-push-promo');if(!row||!globalThis.trucoNative?.registerPush||!state.uid)return;
  row.hidden=false;input.disabled=true;
  try{input.checked=(await creditApi('playerSocial',{action:'push-prefs'}))?.on!==false;}catch{}
  input.disabled=false;
}
$('account-push-promo')?.addEventListener('change',async event=>{
  const input=event.currentTarget,on=input.checked;input.disabled=true;
  try{input.checked=(await creditApi('playerSocial',{action:'push-prefs',on}))?.on!==false;toast(on?'Vas a recibir recordatorios y novedades.':'No vas a recibir más recordatorios ni novedades.',true,2600);}
  catch{input.checked=!on;toast('No se pudo guardar. Probá de nuevo.',true,2600);}
  finally{input.disabled=false;}
});
$('account-open')?.addEventListener('click',()=>{loadPushPref();});
// Levels and profile pictures (profile-level.js); the lobby re-renders when a rival's level arrives.
// Pictures at the table, player cards and the people on the result screen (table-people.js).
let tablePeople=null;
const profiles=installProfiles({$,document,services:firebaseServices,getState:()=>state,toast:message=>toast(message,true,2600),onChange:()=>{try{divisions.refresh();}catch{}try{syncCardBack();showRivalBack();}catch{}if(state.lobbyRooms&&$('welcome-view').classList.contains('active'))renderLobby(state.lobbyRooms);refreshFriends();tablePeople?.refresh();}});
// Sonido (Mi cuenta): the ▶ button says "Truco" with that voice.
const soundSettings=installSoundSettings({$,getState:()=>state,services:firebaseServices,profiles,toast:message=>toast(message,true,2600),preview:voice=>{unlockChatSounds();const src=`./assets/voces/${voice}/truco.mp3`;playCallClip(src).catch(()=>{const audio=new Audio(src);audio.play().catch(()=>{});});}});
$('account-sound')?.addEventListener('click',()=>soundSettings.open());
// Friends' avatars arrive after the list: redraw it then (friends is installed just below).
function refreshFriends(){try{if($('friends-view').classList.contains('active'))friends.render();}catch{}}
// Friends and table invitations (friends.js).
// Games against each friend: the notebook on the table, the friend's card and the stats tab.
const versus=createVersus({api:creditApi});
// Divisionales: the lobby card, its screen, promotion and champion, and everyone's shields (divisions-ui.js).
const divisions=installDivisions({$,document,services:firebaseServices,getState:()=>state,myLevel:()=>profiles.mine()?profiles.levelOf(profiles.mine().points).level:0,playerName:()=>$('account-username')?.textContent||'',toast:message=>toast(message,true,3200)});
const friendCard=installFriendCard({document,versus,profiles,divisions,onInvite:f=>friends.inviteFriend(f),toast:(message,error=false)=>toast(message,true,2600)});
const friends=installFriends({$,api:creditApi,versus,openCard:f=>friendCard.open(f),services:firebaseServices,getState:()=>state,document,showView,profiles,createTable:()=>{warmGameConnection();configureSetup({friend:true});},isPlaying:()=>!!state.room&&!state.learning&&$("game-view").classList.contains("active")&&!["waiting","complete"].includes(state.room.status),balance:()=>credits.wallet()?.balance,canClaim:()=>credits.canClaim(),claimCredits:()=>credits.claim(),openLobby:()=>openLobby(),onChange:()=>tablePeople?.refresh(),
  toast:(message,error=false,duration=2600)=>toast(message,true,duration),
  // Who already sits at my table: they are left out of the invite list.
  seatedAtTable:()=>Object.values(state.room?.players||{}).map(p=>p?.uid).filter(Boolean),
  tableToInvite:()=>{const room=state.room;if(!state.roomCode||state.localGame||room?.status!=='waiting')return null;
    return {code:state.roomCode,mode:room.mode==='2v2'?'2v2':'1v1',targetPoints:Number(room.targetPoints)||null,stake:Number(room.creditMatch?.stake)||null,password:state.hostTablePassword?.code===state.roomCode?state.hostTablePassword.password:''};},
  joinInvite:async(code,password)=>{
    if(state.roomCode){toast('Salí de tu mesa actual para entrar a la invitación.',true);return;}
    state.invitePassword=password?{code,password}:null;state.directJoin=code;
    await openInvitation(code);
  }});
tablePeople=installTablePeople({$,document,getState:()=>state,profiles,friends,signedIn:()=>!!state.uid&&!account.isGuest(),escapeHtml,toast:message=>toast(message,true,2600),chat:{state:endChatState,send:sendEndChat}});
// Share the final score on a photo (share-photo.js), read from the result panel.
const matchPhoto=installMatchPhoto({$,document,toast:message=>toast(message,true,2600),score:()=>({target:normalizeTargetPoints(state.room?.targetPoints),sides:[...$('match-end-score').querySelectorAll(':scope>div')].map(d=>({name:(d.querySelector('.match-score-name')||d.querySelector('span'))?.textContent||'',points:Number(d.querySelector('strong')?.textContent)||0,winner:d.classList.contains('match-score-winner')}))})});
// The new picker: your photo (the flow above) or a design, with a short film of the last hand in 1 vs 1.
function shareAvatar(seat){
  const room=state.room,p=room?.players?.[seat],own=seat===state.playerId&&state.uid;
  const profile=(own?profiles.profileOf(state.uid,p?.name):p?.uid?profiles.profileOf(p.uid,p.name):null)||{};
  const src=/<img[^>]+src="([^"]+)"/.exec(profiles.avatarHtml(profile)||'')?.[1];
  return src?new URL(src.replace(/&amp;/g,'&'),document.baseURI).href:null;
}
// Points of the match split by kind, from the hand history; null when the history does not add up.
function sharePointsBreakdown(room,final){
  const out={player1:{truco:0,envido:0,flor:0},player2:{truco:0,envido:0,flor:0}};
  for(const hand of Object.values(handScoreHistory(room)))for(const e of hand.entries||[]){
    const pts=Number(e.points)||0;if(!pts||!out[e.player])continue;const d=String(e.detail||'');
    out[e.player][/flor/i.test(d)?'flor':/envido|falta/i.test(d)?'envido':'truco']+=pts;
  }
  for(const seat of ['player1','player2']){const b=out[seat],sum=b.truco+b.envido+b.flor;if(sum<final[seat])b.truco+=final[seat]-sum;else if(sum>final[seat])return null;}
  return out;
}
function shareData(){
  const room=state.room;if(!room||!matchFinished(room))return null;
  const target=normalizeTargetPoints(room.targetPoints),winner=matchWinner(room);
  if(room.mode==='2v2'){
    const panel=[...$('match-end-score').querySelectorAll(':scope>div')].map((d,i)=>({seat:'player'+(i+1),name:(d.querySelector('.match-score-name')||d.querySelector('span'))?.textContent||'',points:Number(d.querySelector('strong')?.textContent)||0,winner:d.classList.contains('match-score-winner'),flowers:null,breakdown:null,avatar:null}));
    return panel.length===2?{target,sides:panel,winnerSeat:panel.find(s=>s.winner)?.seat||'player1',versus:null,hand:null}:null;
  }
  const me=['player1','player2'].includes(state.playerId)?state.playerId:'player1',rival=otherPlayer(me),final=capScores(room,room.scores);
  const flowers=room.florCount||(state.localGame&&!room.managedCredits?state.localFlorCount:null),breakdown=sharePointsBreakdown(room,final);
  const side=seat=>({seat,name:room.players?.[seat]?.name||'Jugador',points:Number(final[seat])||0,winner:seat===winner,flowers:flowers?Number(flowers[seat])||0:null,breakdown:breakdown?.[seat]||null,avatar:shareAvatar(seat)});
  let hand=null;
  const last=room.lastHandScore?.handNumber===room.handNumber?room.lastHandScore:null;
  const rounds=(room.tricks||[]).map(t=>({winner:t.winner,played:(t.played||[]).filter(p=>p?.card).map(p=>({seat:p.playerId,card:p.card}))}));
  if((room.trickCards||[]).length)rounds.push({winner:null,played:room.trickCards.filter(p=>p?.card).map(p=>({seat:p.playerId,card:p.card}))});
  if(!room.matchResult?.reason&&last&&room.muestra&&rounds.some(r=>r.played.length)){
    const gained={},before={};for(const seat of ['player1','player2']){before[seat]=Math.max(0,(Number(final[seat])||0)-(Number(last.totals?.[seat])||0));gained[seat]=(Number(final[seat])||0)-before[seat];}
    hand={me,muestra:room.muestra,rounds,trucoLevel:room.trucoLevel,lastCaller:room.lastTrucoCaller,before,gained};
  }
  const rivalUid=room.players?.[rival]?.uid;
  const versusPromise=state.uid&&!account.isGuest()&&rivalUid&&!state.localGame?versus.one(rivalUid).then(s=>{if(!s)return null;
    const lastGames=(s.last||[]).filter(g=>!g.together&&g.result!=='tied').slice(0,8).reverse().map(g=>g.result==='won'?'w':'l');
    return (s.won||s.lost)?{won:s.won,lost:s.lost,last:lastGames}:null;}):null;
  return {target,sides:[side(me),side(rival)],winnerSeat:winner,versus:null,versusPromise,hand};
}
// An open dialog covers the page: its messages are shown inside it, and the toast goes back when it closes.
const globalToastHome=$('global-toast').parentElement;
$('share-dialog').addEventListener('close',()=>globalToastHome.append($('global-toast')));
const shareDesigns=installShareDesigns({$,document,toast:message=>{if($('share-dialog').open)$('share-dialog').append($('global-toast'));toast(message,true,2600);},data:shareData,photo:()=>matchPhoto.start()});
$('share-match').onclick=()=>shareDesigns.open();
installIosPromo({document});
// In the apps: when Google Play or the App Store has a newer version, offer it once per start.
async function offerAppUpdate(){
  const native=globalThis.trucoNative;if(!native?.checkForUpdate)return;
  const update=await native.checkForUpdate();if(!update)return;
  const dialog=$('update-dialog');if(dialog.open)return;
  $('update-now').onclick=async()=>{dialog.close();try{await native.installUpdate();}catch(error){console.error('[truco:update]',error);}};
  $('update-later').onclick=()=>dialog.close();
  const show=()=>{if(dialog.open)return;if(document.querySelector('dialog[open]')||$('game-view').classList.contains('active')){setTimeout(show,2000);return;}dialog.showModal();};
  show();
}
setTimeout(()=>{offerAppUpdate().catch(()=>{});},3000);
// The apps also say which version is installed (from 1.0.11 on).
const appVersion=async()=>{try{const version=await globalThis.trucoNative?.appVersion?.();return version?{appVersion:version}:null;}catch{return null;}};
const activity=installActivity({send:async data=>{const result=await creditApi('playerActivity',{...data,platform:visitPlatform(),...(data.visible?await appVersion():null),...(data.visible?await takeVisit():null)});if(typeof result?.testDevice==='boolean')markTestDevice(result.testDevice);return result;},getUid:()=>state.uid,document});
// Coming from the scorer page (?anotador): sign in or create the account first, then the
// scorer opens by itself, full screen.
let scorerAfterSignIn=new URLSearchParams(location.search).has('anotador');
if(scorerAfterSignIn)$('auth-title').textContent='Iniciá sesión o creá tu cuenta para usar el anotador';
const account=installAccount({api:creditApi,services:firebaseServices,getState:()=>state,rememberName:rememberPlayerName,document,onReady:async()=>{
  journeyStep('entered');
  const initialCredits=credits.start().then(()=>credits.whenReady());
  loadCreditFunctions().catch(()=>{});activity.start();friends?.start().catch(()=>{});profiles.start().catch(()=>{});divisions.start().catch(()=>{});registerPush().catch(()=>{});
  await Promise.all([openInitialRoom(),initialCredits]);
  if(scorerAfterSignIn&&!state.room){scorerAfterSignIn=false;history.replaceState(null,'',location.pathname);$('open-scorer').click();}
  else showLobbyOnboarding();
},onIdentityChange:(...args)=>{friends?.stop();profiles.stop();divisions.stop();return resetAccountRoom(...args);},onNameChanged:()=>showView('welcome-view'),onRegistered:uid=>{journeyStep('registered');state.lobbyOnboardingUid=uid;requestAnimationFrame(showLobbyOnboarding);},onGuest:()=>{
  journeyStep('entered');showView('welcome-view');markGuestVisit().catch(()=>{});
  if(scorerAfterSignIn){scorerAfterSignIn=false;history.replaceState(null,'',location.pathname);$('open-scorer').click();}
},guestAllowed:()=>!new URLSearchParams(location.search).has('mesa'),inRoom:()=>!!state.room&&!$('welcome-view').classList.contains('active')});
const credits=installCredits({services:firebaseServices,walletSource:creditWalletSource,api:creditApi,getState:()=>state,document,notify:message=>toast(message,true,2000),onChange:()=>{showLobbyOnboarding();if(state.lobbyRooms)renderLobby(state.lobbyRooms);
  if(state.room)renderMatchEnd();$('table-stake-available').textContent=String(credits.wallet()?.balance??'—');updateStakeControl();}});
let lobbyWelcomeDialog=null,lobbyWelcomeStep=0,lobbyWelcomeTarget=null;
const lobbyWelcomeSteps=[
 {target:'level-open',title:'Tu nivel',text:'Ganá partidas en línea para subir de nivel y desbloquear íconos, insignias y tu foto de perfil. Tocá acá para ver cómo vas.'},
 {target:'tab-scorer|open-scorer',title:'Anotador',text:'Si vas a jugar con cartas reales y necesitás un anotador, acá tenés uno. Mientras lo tengas abierto, tu pantalla no se bloqueará.'},
 {target:'tab-learn|learn-game',title:'Aprendé a jugar',text:'¿No sabés jugar al truco? Acá te enseñamos de una manera divertida.'}
];
function positionLobbyWelcomeArrow(){
 if(!lobbyWelcomeDialog?.open||!lobbyWelcomeTarget)return;
 const target=lobbyWelcomeTarget.getBoundingClientRect();
 if(lobbyWelcomeStep>0){
  const height=lobbyWelcomeDialog.getBoundingClientRect().height;
  const top=target.top>innerHeight/2?target.top-64-height:Math.min(innerHeight-height-16,target.bottom+64);
  lobbyWelcomeDialog.style.top=Math.max(16,top)+'px';
  lobbyWelcomeDialog.style.bottom='auto';lobbyWelcomeDialog.style.margin='0 auto';
 }else{
  lobbyWelcomeDialog.style.removeProperty('top');lobbyWelcomeDialog.style.removeProperty('bottom');lobbyWelcomeDialog.style.removeProperty('margin');
 }
 const box=lobbyWelcomeDialog.getBoundingClientRect();
 const up=target.top+target.height/2<box.top+box.height/2,x1=box.left+box.width/2,y1=up?box.top-2:box.bottom+2;
 const x2=target.left+target.width/2,y2=up?target.bottom+8:target.top-8,bend=Math.max(24,Math.min(80,Math.abs(y2-y1)*.35));
 const svg=lobbyWelcomeDialog.querySelector('svg');svg.setAttribute('viewBox','0 0 '+innerWidth+' '+innerHeight);
 // Keep a straight terminal segment so the arrowhead aligns with the shaft.
 const neckY=y2+(up?20:-20);
 svg.querySelector('.lobby-welcome-path').setAttribute('d','M '+x1+' '+y1+' C '+x1+' '+(y1+(up?-bend:bend))+' '+x2+' '+(neckY+(up?bend:-bend))+' '+x2+' '+neckY+' L '+x2+' '+y2);
}
function showLobbyOnboarding(){
 if(!state.lobbyOnboardingUid||state.lobbyOnboardingUid!==state.uid||!account.isReady()||!$('welcome-view').classList.contains('active')||state.room||typeof credits.wallet()?.balance!=='number')return;
 if(lobbyWelcomeDialog?.open)return;
 if(!lobbyWelcomeDialog){
  lobbyWelcomeDialog=document.createElement('dialog');lobbyWelcomeDialog.className='lobby-welcome-dialog';lobbyWelcomeDialog.setAttribute('aria-labelledby','lobby-welcome-title');
  lobbyWelcomeDialog.innerHTML='<svg class="lobby-welcome-arrow" aria-hidden="true"><defs><marker id="lobby-welcome-tip" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0 0 L10 5 L0 10 Z" fill="#ead39b"/></marker></defs><path class="lobby-welcome-path" fill="none" stroke="#ead39b" stroke-width="3" marker-end="url(#lobby-welcome-tip)"/></svg><button type="button" class="learn-close" aria-label="Cerrar aviso">×</button><h2 id="lobby-welcome-title"></h2><div class="lobby-welcome-copy"></div><p class="lobby-welcome-step"></p>';
  document.body.append(lobbyWelcomeDialog);
  lobbyWelcomeDialog.querySelector('button').onclick=advanceLobbyWelcome;
  lobbyWelcomeDialog.addEventListener('cancel',event=>{event.preventDefault();advanceLobbyWelcome();});
  window.addEventListener('resize',positionLobbyWelcomeArrow);window.addEventListener('scroll',positionLobbyWelcomeArrow,true);
 }
 lobbyWelcomeStep=0;renderLobbyWelcomeStep();lobbyWelcomeDialog.showModal();requestAnimationFrame(positionLobbyWelcomeArrow);
}
// Table tips: when a table starts, one card points at the tally and then one at the chat
// button. Each comes back at every new table until the player asks not to see it again.
const TABLE_TIPS=[
 {id:'score',title:'El marcador',text:'Tocando el marcador podés ver qué puntos se anotaron en cada mano.',target:()=>[...document.querySelectorAll('.mobile-score,.scoreboard')].find(el=>el.getBoundingClientRect().width&&el.getBoundingClientRect().height)},
 {id:'chat',title:'Mensajes',text:'Dejando apretado este botón podés enviar mensajes rápidos. Tocándolo una vez podés escribir un mensaje.',target:()=>chatAvailable()&&!$('chat-toggle').classList.contains('hidden')?$('chat-toggle'):null}
];
let tableTipDialog=null,tableTipQueue=[],tableTipTarget=null,tableTipsKey=null;
const tableTipHidden=id=>{try{return localStorage.getItem('truco-tip-'+id)==='off';}catch{return false;}};
function maybeShowTableTips(){
 const room=state.room;
 if(!room||state.learning||!$('game-view').classList.contains('active')||['waiting','closed','complete'].includes(room.status)||room.tableClosed)return;
 // Online tables wait until every seat is taken, so the chat button is there.
 if(!state.localGame&&!chatAvailable())return;
 const key=(state.localGame?'local:':state.roomCode+':')+(room.createdAt||'');
 if(tableTipsKey===key)return;
 tableTipsKey=key;tableTipQueue=TABLE_TIPS.filter(tip=>!tableTipHidden(tip.id));
 showNextTableTip();
}
function showNextTableTip(){
 tableTipTarget?.classList.remove('lobby-welcome-highlight');tableTipTarget=null;
 let tip,target;
 while((tip=tableTipQueue.shift())&&!(target=tip.target()));
 if(!tip){tableTipDialog?.close();return;}
 if(!tableTipDialog){
  tableTipDialog=document.createElement('dialog');tableTipDialog.className='lobby-welcome-dialog table-tip-dialog';tableTipDialog.setAttribute('aria-labelledby','table-tip-title');
  tableTipDialog.innerHTML='<svg class="lobby-welcome-arrow" aria-hidden="true"><defs><marker id="table-tip-head" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0 0 L10 5 L0 10 Z" fill="#ead39b"/></marker></defs><path class="lobby-welcome-path" fill="none" stroke="#ead39b" stroke-width="3" marker-end="url(#table-tip-head)"/></svg><h2 id="table-tip-title"></h2><p class="table-tip-text"></p><div class="table-tip-actions"><button type="button" class="table-tip-ok" data-tip="ok">Entendido</button><button type="button" class="table-tip-never" data-tip="never">No volver a mostrar</button></div>';
  document.body.append(tableTipDialog);
  tableTipDialog.addEventListener('click',event=>{
   const action=event.target.closest('[data-tip]')?.dataset.tip;if(!action)return;
   if(action==='never')try{localStorage.setItem('truco-tip-'+tableTipDialog.dataset.tip,'off');}catch{}
   showNextTableTip();
  });
  tableTipDialog.addEventListener('cancel',event=>{event.preventDefault();showNextTableTip();});
  window.addEventListener('resize',positionTableTip);window.addEventListener('scroll',positionTableTip,true);
 }
 tableTipDialog.dataset.tip=tip.id;tableTipDialog.querySelector('h2').textContent=tip.title;tableTipDialog.querySelector('.table-tip-text').textContent=tip.text;
 tableTipTarget=target;target.classList.add('lobby-welcome-highlight');
 clearTimeout(tableTipTimer);tableTipTimer=setTimeout(()=>{if(tableTipDialog?.open&&tableTipDialog.dataset.tip===tip.id)showNextTableTip();},9000);
 // Not modal: the turn clock keeps running, so the table stays playable underneath.
 if(!tableTipDialog.open)tableTipDialog.show();
 requestAnimationFrame(positionTableTip);
}
let tableTipTimer=null;
function closeTableTips(){tableTipQueue=[];clearTimeout(tableTipTimer);if(tableTipDialog?.open)showNextTableTip();}
function positionTableTip(){
 if(!tableTipDialog?.open||!tableTipTarget)return;
 const target=tableTipTarget.getBoundingClientRect(),height=tableTipDialog.getBoundingClientRect().height;
 // Below the target when it sits in the upper half of the screen, above it otherwise.
 const below=target.top+target.height/2<innerHeight/2;
 const top=below?Math.min(innerHeight-height-16,target.bottom+56):Math.max(16,target.top-56-height);
 tableTipDialog.style.top=Math.max(16,top)+'px';tableTipDialog.style.bottom='auto';tableTipDialog.style.margin='0 auto';
 const box=tableTipDialog.getBoundingClientRect(),x1=box.left+box.width/2,y1=below?box.top-2:box.bottom+2;
 const x2=target.left+target.width/2,y2=below?target.bottom+8:target.top-8,bend=Math.max(20,Math.min(60,Math.abs(y2-y1)*.35)),neckY=y2+(below?16:-16);
 const svg=tableTipDialog.querySelector('svg');svg.setAttribute('viewBox','0 0 '+innerWidth+' '+innerHeight);
 svg.querySelector('path.lobby-welcome-path').setAttribute('d','M '+x1+' '+y1+' C '+x1+' '+(y1+(below?bend:-bend))+' '+x2+' '+(neckY+(below?-bend:bend))+' '+x2+' '+neckY+' L '+x2+' '+y2);
}
function renderLobbyWelcomeStep(){
 lobbyWelcomeTarget?.classList.remove('lobby-welcome-highlight');
 const step=lobbyWelcomeSteps[lobbyWelcomeStep];lobbyWelcomeTarget=step.target==='credits-open'?document.querySelector('.home-wallet-summary'):step.target.split('|').map(id=>$(id)).find(el=>el?.getClientRects().length)||$(step.target.split('|')[0]);
 lobbyWelcomeTarget.classList.add('lobby-welcome-highlight');
 lobbyWelcomeDialog.querySelector('h2').textContent=step.title;
 const copy=lobbyWelcomeDialog.querySelector('.lobby-welcome-copy');copy.replaceChildren();
 step.text.split(/(?<=\.)\s+/).forEach(text=>{const p=document.createElement('p');p.textContent=text;copy.append(p);});
 lobbyWelcomeDialog.querySelector('.lobby-welcome-step').textContent=(lobbyWelcomeStep+1)+' / 3';requestAnimationFrame(positionLobbyWelcomeArrow);
}
function advanceLobbyWelcome(){
 if(++lobbyWelcomeStep<lobbyWelcomeSteps.length){renderLobbyWelcomeStep();return;}
 lobbyWelcomeTarget?.classList.remove('lobby-welcome-highlight');lobbyWelcomeTarget=null;state.lobbyOnboardingUid=null;lobbyWelcomeDialog.close();
}
function resetAccountRoom(){
  activity.stop();
  credits.stop();
  stopRoomPresence();stopLiveTable();stopBot();forgetRoomSeat();
  state.roomWatchVersion=(state.roomWatchVersion||0)+1;
  state.navigationEpoch=(state.navigationEpoch||0)+1;
  if(state.unsubscribe)state.unsubscribe();
  if(state.privateUnsubscribe)state.privateUnsubscribe();
  if(state.lobbyUnsubscribe)state.lobbyUnsubscribe();
  state.unsubscribe=null;state.privateUnsubscribe=null;state.lobbyUnsubscribe=null;
  state.room=null;state.hand=[];state.localGame=false;state.restorePending=null;
  state.privateHandKey=null;state.connectionReady=false;
  showView('welcome-view');
}
async function firebaseServices() {
  if(state.firebase)return state.firebase;
  if(firebaseReadyPromise)return firebaseReadyPromise;
  firebaseReadyPromise=(async()=>{
    state.authLoadingStage='modules';
    const [appSdk,dbSdk,authSdk]=await Promise.all([
      import(`https://www.gstatic.com/firebasejs/${FIREBASE_VERSION}/firebase-app.js`),
      import(`https://www.gstatic.com/firebasejs/${FIREBASE_VERSION}/firebase-database.js`),
      import(`https://www.gstatic.com/firebasejs/${FIREBASE_VERSION}/firebase-auth.js`)
    ]);
    const app=appSdk.getApps().length?appSdk.getApp():appSdk.initializeApp(state.config);
    const auth=await initializeGameAuth(authSdk,app,{onStage:stage=>{state.authLoadingStage=stage;}});
    state.uid=auth.currentUser?.uid||null;
    state.firebase={db:dbSdk.getDatabase(app,state.config.databaseURL),...dbSdk,auth,authSdk};
    authSdk.onAuthStateChanged(auth,user=>{
      account.observe(state.firebase,user);
      // Private tournaments follow the signed-in person (the Torneo button shows only for those invited).
      setTimeout(()=>{try{tournamentScreen?.follow().catch(error=>console.error('[truco:tournament]',error));flashTourney?.follow().catch(error=>console.error('[truco:flash]',error));cupTourney?.follow().catch(error=>console.error('[truco:cup]',error));}catch{}},0);
      // The ads banner (first stage: only for the people added in admin → Publicidad).
      setTimeout(()=>{try{adsBanner?.follow().catch(error=>console.error('[truco:ads]',error));}catch{}},0);
    });
    dbSdk.onValue(dbSdk.ref(state.firebase.db,'.info/serverTimeOffset'),snapshot=>{state.serverTimeOffset=Number(snapshot.val())||0;},error=>console.error('[truco:clock]',error));
    dbSdk.onValue(dbSdk.ref(state.firebase.db,'.info/connected'),snapshot=>{
      state.firebaseConnected=snapshot.val()===true;
      credits.refresh();
      state.connectionEpoch=(state.connectionEpoch||0)+1;state.connectionReady=false;
      if(state.firebaseConnected){warmGameConnection();roomPresenceContext=null;presenceWriteSerial++;syncRoomPresence();retryRoomRestore();refreshLiveConnection();}
      if(state.room)renderTurnTimer();
    },error=>console.error('[truco:connection]',error));
    console.info('[truco:connection] authentication ready');
    return state.firebase;
  })().catch(error=>{firebaseReadyPromise=null;throw error;});
  return firebaseReadyPromise;
}
async function runPendingAction() {
  const action = state.nextAction; state.nextAction = null;
  if (action === 'enter') await enterRoom();
  if (action === 'lobby') await openLobby();
}
function showConfig() {
  $('firebase-config').value = state.config ? JSON.stringify(state.config, null, 2) : '';
  showView('config-view');
}
function roomSeatForUid(room,uid){
  if(!room||!uid)return null;
  return (room.mode==='2v2'?['player1','player2','player3','player4']:['player1','player2']).find(key=>room.players?.[key]?.uid===uid);
}
function claimRoomSeat(current,person){
  // An uncached null must be retried against the server, not treated as a full table.
  if(current===null)return null;
  if(current.status==='closed'||roomExpired(current))return;
  if(roomSeatForUid(current,person.uid))return current;
  if(current.status!=='waiting')return;
  const players=current.players||{};

  const seat=!players.player1?'player1':!players.player2?'player2':null;
  if(!seat)return;
  return {...current,players:{...players,[seat]:person}};
}

function savedRoomSeat(){
  try{
    const seat=JSON.parse(localStorage.getItem('truco-last-seat')||'null');
    return /^[A-Z2-9]{5}$/.test(seat?.code||'')?seat:null;
  }catch{return null;}
}
function setRoomUrl(code){
  const url=new URL(location.href);
  if(code)url.searchParams.set('mesa',code);else url.searchParams.delete('mesa');
  history.replaceState(null,'',url);
}
function forgetRoomSeat(code){
  const saved=savedRoomSeat();
  if(!code||saved?.code===code){try{localStorage.removeItem('truco-last-seat');}catch{}}
  if(!code||new URLSearchParams(location.search).get('mesa')===code)setRoomUrl(null);
}
function rememberRoomSeat(){
  state.persistedRoomCreatedAt=state.room?.createdAt;
  if(state.room?.status==='complete'){forgetRoomSeat(state.roomCode);return;}
  setRoomUrl(state.roomCode);
  try{localStorage.setItem('truco-last-seat',JSON.stringify({code:state.roomCode,role:state.playerId,uid:state.uid,createdAt:state.room?.createdAt}));}catch{}
}
function attachLiveRoom(code,seat,room,privateHand=null){
  state.privateUnsubscribe?.();state.privateUnsubscribe=null;state.privateHandKey=null;state.privateDeal=privateHand;
  state.preparingRoom=code;$('game-view').classList.add('table-preparing');
  state.roomCode=code;state.playerId=seat;state.joining=false;state.invitationEntry=false;
  state.localGame=false;state.hand=[];state.room=room;state.restorePending=null;state.connectionReady=false;
  state.lobbyUnsubscribe?.();state.lobbyUnsubscribe=null;
  rememberRoomSeat();
  showView(['drawing','started','revealing','complete','timed-out'].includes(room.status)?'game-view':'waiting-view');
  if(room.managedCredits)watchLiveConnection(code);
  const confirmed=room.players?.[seat]?.uid===state.uid&&(room.status==='waiting'||privateHandMatchesRoom(privateHand,room));
  state.connectionReady=confirmed&&roomTransportConnected();
  watchRoom();watchPrivateHand();
  if(room.status==='waiting'){renderWaiting();state.preparingRoom=null;state.joinIntent=null;}
  else {renderGame();}
  if(confirmed){void syncRoomPresence();}else void refreshLiveConnection();
}
async function restoreRoom(code){
  if(!/^[A-Z2-9]{5}$/.test(code||'')||!firebaseConfigValid(state.config))return false;
  const epoch=state.navigationEpoch||0;
  try{
    const fb=await firebaseServices();
    if(epoch!==(state.navigationEpoch||0))return false;
    const snapshot=liveSnapshot((await liveTables().readTable(code)).room);
    if(epoch!==(state.navigationEpoch||0))return false;
    const room=snapshot.val(),saved=savedRoomSeat();
    const seat=roomSeatForUid(room,state.uid);
    if(!room||room.status==='closed'||room.status==='complete'||roomExpired(room)){
      forgetRoomSeat(code);return false;
    }
    if(!seat||(saved?.code===code&&saved.createdAt!=null&&saved.createdAt!==room.createdAt)){
      if(saved?.code===code){try{localStorage.removeItem('truco-last-seat');}catch{}}
      return false;
    }
    attachLiveRoom(code,seat,room);
    return true;
  }catch(error){
    console.error('[truco:restore]',error);
    if(epoch===(state.navigationEpoch||0))state.restorePending={code,epoch};
    return false;
  }
}
async function retryRoomRestore(){
  if(!account.isReady())return;
  const pending=state.restorePending;
  if(!pending||state.room||pending.epoch!==(state.navigationEpoch||0))return;
  state.restorePending=null;
  await restoreRoom(pending.code);
}
async function openInitialRoom(){
  if(!account.isReady())return;
  const epoch=state.navigationEpoch||0;
  const invitedRoom=new URLSearchParams(location.search).get('mesa');
  const code=invitedRoom||savedRoomSeat()?.code;
  if(code&&await restoreRoom(code)){if(await leaveForBarTable())openTableFromBar();return;}
  if(epoch!==(state.navigationEpoch||0)||state.room)return;
  if(invitedRoom&&new URLSearchParams(location.search).get('mesa')===invitedRoom){
    if(invitedRoom===barTableCode)state.directJoin=invitedRoom;
    await openInvitation(invitedRoom);
  }
  else if(firebaseConfigValid(state.config)){await openLobby();openTableFromBar();}
}
// Coming from the BAR to open a table while an older table of mine is still waiting with only me at it
// (a "Buscar gente en línea" left open, say): that one is closed, so the table opened is the one chosen in
// the BAR (its kind and points). A table with other people at it, or a game in play, is kept.
async function leaveForBarTable(){
  const params=new URLSearchParams(location.search),mode=params.get('crear'),points=Number(params.get('puntos'))||20;
  const room=state.room;if(!['1v1','2v2'].includes(mode)||!room||room.status!=='waiting')return false;
  if((room.mode||'1v1')===mode&&Number(room.targetPoints)===points)return false;
  if(Object.values(room.players||{}).filter(p=>p?.uid).length>1){toast('Ya estás esperando en otra mesa con gente.',true);return false;}
  state.cancelingWaitingRoom=state.roomCode;
  try{if(room.managedCredits)await creditCommand({kind:'cancel'});}catch(error){state.cancelingWaitingRoom=null;console.warn('[truco:bar] could not leave the old table',error);return false;}
  returnToLobby();return true;
}
// The BAR (bar/) sends people here to sit at a free table: ?crear=1v1|2v2&puntos=10|20|30|40
// opens a public table with those choices, as if they had pressed Crear mesa themselves.
// Coming from the Lobby Virtual (?desde=bar): the next table created or joined is marked as opened from there
// (admin statistics), once. Going back to the lobby forgets it.
let fromBar=new URLSearchParams(location.search).get('desde')==='bar';
// A table chosen in the BAR ("Sentarme y jugar"): the player already saw it there, so it is entered straight away
// (only a private table still asks for its key), and leaving without sitting goes back to the BAR.
const barTableCode=fromBar?new URLSearchParams(location.search).get('mesa'):null;
if(fromBar){const url=new URL(location.href);url.searchParams.delete('desde');history.replaceState(null,'',url);}
// A free table of the Diamante room (?diamante=1): the table created is one of them.
let barDiamond=fromBar&&new URLSearchParams(location.search).get('diamante')==='1';
if(barDiamond){const url=new URL(location.href);url.searchParams.delete('diamante');history.replaceState(null,'',url);}
// A table "Nivel 6+" opened in the BAR (?nivel6=1).
let barLevelSix=fromBar&&new URLSearchParams(location.search).get('nivel6')==='1';
if(barLevelSix){const url=new URL(location.href);url.searchParams.delete('nivel6');history.replaceState(null,'',url);}
const takeBarOrigin=()=>{const via=fromBar?{via:'bar',...(barDiamond?{diamond:true}:{}),...(barLevelSix?{minLevel:6}:{})}:{};fromBar=false;barDiamond=false;barLevelSix=false;return via;};
function openTableFromBar(){
  const params=new URLSearchParams(location.search),mode=params.get('crear'),points=params.get('puntos');
  if(!['1v1','2v2'].includes(mode)||account.isGuest()||state.room)return;
  const url=new URL(location.href);url.searchParams.delete('crear');url.searchParams.delete('puntos');history.replaceState(null,'',url);
  configureSetup({fresh:true});
  document.querySelector(`[data-table-mode="${mode}"]`)?.click();
  if(['10','20','30','40'].includes(points)){$('target-points').value=points;renderPointsPicker();}
  // The kind is set directly too, so nothing on the way leaves the default 1 vs 1.
  $('play-bot').checked=false;$('table-mode').value=mode;$('table-mode').dispatchEvent(new Event('change'));updateBotSetup();
  void createChosenTable();
}

async function enterRoom() {
  if(!account.isReady()&&!(account.isGuest()&&!state.joining&&$('play-bot').checked))return;
  if(state.enteringRoom)return;
  if(!state.joining&&(!$('play-bot').checked||!account.isGuest())){
    // The wallet subscription is already live; the server checks the reservation atomically.
    // Tables no longer use credits; an older reservation must still be finished first.
    const wallet=credits.wallet();
    if(wallet?.locked>0){toast('Tenés una partida anterior sin terminar. Volvé a tu mesa.',true);return;}
  }
  const entryEpoch=state.navigationEpoch;
  state.enteringRoom=true;$('enter-room').disabled=true;
  // Do not serialize the entry request behind all thirteen image decodes.
  void prepareCardImages();
  if(state.navigationEpoch!==entryEpoch){state.enteringRoom=false;$('enter-room').disabled=false;return;}
  // Leaving before the table request (bot game, missing name or setup) frees the button again.
  const release=()=>{state.enteringRoom=false;$('enter-room').disabled=false;};
  if(state.invitationEntry&&!$('player-name').value.trim()){release();showInvitationForm();$('invite-name').focus();return;}
  const name=cleanName($('player-name').value,'Jugador');
  // Against a bot: a guest plays it on this device; with an account it is an online table where the bot
  // sits at once (createChosenTable), so the server referees it and the win adds level points.
  const vsBot=!state.joining&&$('play-bot').checked;
  if(vsBot&&account.isGuest()){try{await startBotGame(name);}finally{release();}return;}
  if(!firebaseConfigValid(state.config)){release();state.nextAction='enter';showConfig();return;}
  state.enteringRoom=true;
  state.navigationEpoch=(state.navigationEpoch||0)+1;
  const request={joining:state.joining,code:state.selectedRoom};
  $('enter-room').disabled=true;
  console.info('[truco:join] begin',{joining:request.joining,code:request.code||null});
  try{
    const fb=await firebaseServices();
    let joinedRoom,joinedHand=null;
    if(request.joining){
      const code=request.code,roomRef=fb.ref(fb.db,`rooms/${code}/public`);
      // The lobby already holds open tables; invitations ask the table itself.
      const snap=liveSnapshot(liveTables().lobbyRoom(code)||(await liveTables().readTable(code)).room);
      if(!snap.exists()){if($('join-credit-dialog').open)throw new Error('La invitación ya no está disponible.');toast('La invitación ya no está disponible.',true);await openLobby();return;}
      let room=snap.val(),seat=roomSeatForUid(room,state.uid);
      if(room.status==='closed'||roomExpired(room)){if($('join-credit-dialog').open)throw new Error('La mesa ya está cerrada.');toast('La mesa ya está cerrada.',true);await openLobby();return;}
      // Several friends may be invited at once: whoever arrives after the last seat is taken hears it plainly.
      if(!seat&&!roomSeats(room).some(p=>!room.players?.[p])){if($('join-credit-dialog').open)throw new Error('La mesa ya se llenó.');toast('La mesa ya se llenó.',true);await openLobby();return;}
      if(room.managedCredits){
        // Entering a table spends credits: always confirm with its details first.
        // From the open tables list or a friend's invitation the player already saw the table's
        // details, so they go straight in; a shared link, or a private table without its key, asks first.
        const known=state.invitePassword?.code===code?state.invitePassword.password:'';
        const direct=state.directJoin===code&&(!room.creditMatch?.hasPassword||!!known);state.directJoin=null;
        if(!seat&&!state.joinConfirmed&&!direct){openCreditJoin(code,room);return;}
        const result=await creditApi('creditJoinTable',{code,...takeBarOrigin(),password:(state.joinConfirmed?state.joinPassword:known||state.joinPassword)||'',...(room.mode==='2v2'?{team:state.joinConfirmed?$('join-credit-team').value:state.joinTeam}:{})});
        room=result.room;joinedHand=result.privateHand||null;seat=roomSeatForUid(room,state.uid);state.joinPassword='';state.joinConfirmed=false;
        if(!seat)throw new Error('La mesa ya no tiene lugares disponibles.');
      }
      // Existing players may reconnect even after the automatic start.
      if(!seat){
        if(room.status!=='waiting'){toast('La partida ya empezó y no tenés un lugar en esta mesa.',true);await openLobby();return;}
        const person={uid:state.uid,name,online:true};
        const claim=await fb.runTransaction(roomRef,current=>claimRoomSeat(current,person),{applyLocally:false});
        room=claim.snapshot.val();
        seat=roomSeatForUid(room,state.uid);
        if(!seat||room?.status==='closed'||roomExpired(room)){
          toast('La mesa se cerró o ya no hay lugares disponibles.',true);await openLobby();return;
        }
      }
      state.roomCode=code;state.playerId=seat;joinedRoom=room;
    }else{
      const stake=0,visibility=$('table-visibility').value;
      const data={stake,targetPoints:normalizeTargetPoints($('target-points').value),mode:vsBot?'1v1':$('table-mode').value,visibility:vsBot?'public':visibility,password:!vsBot&&visibility==='password'?$('table-password').value:'',...(!vsBot&&!$('table-level-row').hidden&&$('table-level-row').dataset.levelChoice==='6'?{minLevel:6}:{}),...takeBarOrigin()};
      // The table appears at once; the server confirms the credit reservation behind it.
      const code=newTableCode();
      state.pendingCreate=code;state.cancelAfterCreate=null;
      // Kept so the host can hand a private table's password to an invited friend.
      state.hostTablePassword=data.password?{code,password:data.password}:null;
      rememberPlayerName(name);
      // Against a bot the server seats it while creating: wait for that answer and open the table
      // already started, so the waiting screen never shows.
      if(vsBot){
        let receipt;
        try{receipt=await liveTables().call(code,'create',{...data,bot:true});}
        catch(error){state.pendingCreate=null;liveTables().closeTable(code);throw error;}
        state.pendingCreate=null;
        attachLiveRoom(code,'player1',provisionalTable(data,name),null);
        applyActionReceipt(receipt,code);
        void credits.sync().catch(error=>console.error('[truco:wallet-sync]',error));
        return;
      }
      attachLiveRoom(code,'player1',provisionalTable(data,name),null);
      void confirmCreatedTable(code,data);
      return;
    }
    if($('join-credit-dialog').open)$('join-credit-dialog').close();
    rememberPlayerName(name);
    attachLiveRoom(state.roomCode,state.playerId,joinedRoom,joinedHand);
    console.info('[truco:join] seated',{code:state.roomCode,role:state.playerId,status:joinedRoom.status});
  }catch(error){
    console.error('[truco:join] failed',error);
    if(/deadline-exceeded|unavailable|internal/.test(error.code||'')){
      const recoveredCode=request.joining?request.code:Object.entries(state.lobbyRooms||{}).find(([,item])=>item.public&&['waiting','started','revealing'].includes(item.public.status)&&roomSeatForUid(item.public,state.uid))?.[0];
      if(recoveredCode&&await restoreRoom(recoveredCode))return;
    }
    state.joinPassword='';state.joinConfirmed=false;
    if($('join-credit-dialog').open){
      const message=firebaseError(error);
      $('join-credit-error').textContent=/clave.*correcta/i.test(message)?'Clave incorrecta':message;
    }else{
      // From a link or the BAR, enterFromInvitation takes the player back with this message showing.
      toast(firebaseError(error),true);
    }
  }finally{
    state.enteringRoom=false;$('enter-room').disabled=false;
  }
}
function invitationLink(code){
  const url=new URL(globalThis.trucoNative?.isNative ? globalThis.trucoNative.publicUrl : location.href);url.search='';url.hash='';url.searchParams.set('mesa',code);return url.href;
}
// A tournament table: only its two players sit there, so instead of inviting the button tells the rival to come.
function tournamentRival(){
  const tour=state.room?.tournament,rival=tour?.players?.find(p=>p.uid!==state.uid);
  if(!tour||!rival||String(rival.uid).startsWith('house_'))return null;
  return Object.values(state.room.players||{}).some(p=>p?.uid===rival.uid)?null:rival;
}
function updateInvitation(){
  const link=$('invite-whatsapp'),tour=!!state.room?.tournament,rival=tournamentRival();
  link.classList.toggle('hidden',!state.roomCode||state.localGame||state.room?.status!=='waiting'||tour);
  $('invite-friend').classList.toggle('hidden',!state.roomCode||state.localGame||state.room?.status!=='waiting'||!state.uid||tour&&!rival);
  const label=$('invite-friend').querySelector('span'),text=rival?'Avisale a '+rival.name:'Invitar amigo';if(label&&label.textContent!==text)label.textContent=text;
  if(state.roomCode){const message=`Te da para un truquito? Entra a mi mesa: ${invitationLink(state.roomCode)}`;link.href=`https://wa.me/?text=${encodeURIComponent(message)}`;}
}
function showInvitationForm(){
  showView('invite-view');
  $('invite-loading').classList.add('hidden');
  $('invite-form').classList.remove('hidden');
  $('invite-name').focus();
}
// Entering a table from a link, a friend's invitation or the BAR: one step. The table's card (what it is, its
// points, its key if private) is the only thing asked; from the BAR or a friend's invitation not even that.
// Closing that card, or anything that stops the entry, goes back to where the player came from: never a
// "Entrando a la mesa…" left spinning.
async function openInvitation(code){
  showView('invite-view');
  if(!/^[A-Z2-9]{5}$/.test(code)){toast('La invitación no es válida.',true);await leaveInvitation();return;}
  state.joining=true;state.invitationEntry=true;state.selectedRoom=code;state.joinTeam=null;
  $('invite-name').value=savedPlayerName();
  await enterFromInvitation();
}
async function enterFromInvitation(){
  const name=$('invite-name').value.trim()||savedPlayerName()||'Jugador';
  $('player-name').value=name;
  $('invite-form').classList.add('hidden');
  $('invite-loading').classList.remove('hidden');
  showView('invite-view');
  try{await enterRoom();}
  finally{if(stuckOnInvitation())await leaveInvitation();}
}
function stuckOnInvitation(){
  return $('invite-view').classList.contains('active')&&!state.room&&!state.roomCode&&!$('join-credit-dialog').open&&!state.enteringRoom&&!state.joinSubmitting;
}
async function leaveInvitation(){
  const code=state.selectedRoom;
  state.invitationEntry=false;state.joining=false;state.directJoin=null;
  const url=new URL(location.href);url.searchParams.delete('mesa');history.replaceState(null,'',url);
  if(code&&code===barTableCode){location.href=globalThis.trucoNative?.isNative?'/bar/index.html':'/bar';return;}
  await openLobby();
}
$('invite-form').addEventListener('submit',async event=>{event.preventDefault();await enterFromInvitation();});
$('invite-cancel').addEventListener('click',()=>{if(!state.enteringRoom)void leaveInvitation();});
async function openLobby() {
  if(!account.isReady())return;
  if (!firebaseConfigValid(state.config)) { state.nextAction = 'lobby'; showConfig(); return; }
  try {
    const navigationEpoch=state.navigationEpoch||0;
    const fb = await firebaseServices();
    if(navigationEpoch!==(state.navigationEpoch||0))return;
    showView('welcome-view');
    warmGameConnection();
    // The list remembers what it last drew: a placeholder must clear that, or the same tables would never come back.
    $('open-room-list').innerHTML = '<p class="muted">Buscando mesas abiertas…</p>';delete $('open-room-list').dataset.html;
    if (state.lobbyUnsubscribe) state.lobbyUnsubscribe();
    state.lobbyUnsubscribe = liveTables().watchLobby((rooms) => {state.lobbyRooms=rooms||{};renderLobby(state.lobbyRooms);});
  } catch (error) {
    console.error(error);
    $('open-room-list').innerHTML = '<p class="muted">No pudimos cargar las mesas. Revisá tu conexión y volvé a intentar.</p>';delete $('open-room-list').dataset.html;
    toast(firebaseError(error));
  }
}
const ROOM_WAIT_LIMIT=10*60*1000;
// Tables say how long they wait for a rival (house tables wait longer); older ones wait 10 minutes.
function roomExpired(room,now=Date.now()){
  const limit=Number(room?.waitLimit)||ROOM_WAIT_LIMIT;
  return room?.status==='waiting' && !(room.mode==='2v2'?['player1','player2','player3','player4']:['player1','player2']).every(p=>room.players?.[p]) && Number.isFinite(room.createdAt) && now-room.createdAt>=limit;
}
const closingRooms=new Set();
async function closeExpiredRoom(code){
  if(state.lobbyRooms?.[code]?.public?.managedCredits||state.room?.managedCredits&&state.roomCode===code)return;
  if(!state.firebase||closingRooms.has(code))return;
  closingRooms.add(code);
  try {const fb=state.firebase;await fb.runTransaction(fb.ref(fb.db,`rooms/${code}/public`),room=>roomExpired(room)?{...room,status:'closed',closedAt:Date.now()}:undefined);}
  catch(error){console.error(error);}
  finally{closingRooms.delete(code);}
}
setInterval(()=>{
  if(state.lobbyUnsubscribe&&state.lobbyRooms)renderLobby(state.lobbyRooms);
  if(!state.localGame&&roomExpired(state.room))closeExpiredRoom(state.roomCode);
},1000);
function renderLobby(rooms) {
  Object.entries(rooms).forEach(([code,value])=>{if(roomExpired(value?.public))closeExpiredRoom(code);});
  // Tables with credits come from older app versions: they are no longer listed.
  // Tables of the Diamante room (Lobby Virtual): only shown to someone at level 30 or more.
  const diamondOk=profiles.levelOf(profiles.mine()?.points).level>=30;
  const open = Object.entries(rooms).filter(([, value]) => value?.public?.status === 'waiting' && (!value.public.diamond||diamondOk) && !(Number(value.public.creditMatch?.stake)>0) && !roomExpired(value.public) && (value.public.mode==='2v2'?Object.keys(value.public.players||{}).length<4:(!value.public.players?.player1 || !value.public.players?.player2))).sort((a,b) => houseTable(a[1].public)-houseTable(b[1].public) || (b[1].public.createdAt || 0) - (a[1].public.createdAt || 0));
  const list=$('open-room-list'),paint=html=>{if(list.dataset.html===html)return false;list.innerHTML=html;list.dataset.html=html;return true;};
  const card=([code, value]) => {
    const room = value.public, players = room.players || {}, seats = [['player1','Jugador 1',players.player1],['player2','Jugador 2',players.player2]];
    const title = room.table?.name || players.player1?.name || players.player2?.name || 'Mesa abierta';
    const available = seats.filter(([, , person]) => !person);
    const actions=[];
    if(room.mode!=='2v2'&&roomSeats(room).some(p=>!players[p]))actions.push(['player','Entrar']);
    const joinDisabled=false;
    // A table "Nivel 6+" seen by someone below level 6: a locked button instead of "Entrar".
    const levelLocked=Number(room.minLevel)>0&&profiles.levelOf(profiles.mine()?.points).level<Number(room.minLevel);
    const teamSeats=room.mode==='2v2'?renderTeamLobbySeats(code,room,escapeHtml,joinDisabled):`<div class="lobby-team-row lobby-solo-row"><div class="lobby-team"><span class="lobby-team-name">${escapeHtml(title)}</span></div><span class="lobby-team-versus">vs</span><div class="lobby-team">${actions.map(([key,label])=>`<button class="lobby-team-join" data-room="${escapeHtml(code)}" data-seat="${key}" ${joinDisabled?'disabled':''}>${label}</button>`).join('')}</div></div>`;
    const lockedSeats=levelLocked?teamSeats.replace(/<button class="lobby-team-join"[^>]*>[^<]*<\/button>/g,`<button type="button" class="lobby-team-join level-locked" data-level-locked="${Number(room.minLevel)}" aria-label="Mesa para nivel ${Number(room.minLevel)} o más"><svg viewBox="0 0 46 54" aria-hidden="true"><path d="M23 3 42 9.5v16.5c0 12.5-8.6 21-19 25C12.6 47 4 38.5 4 26V9.5Z"/></svg>Nivel ${Number(room.minLevel)}+</button>`):teamSeats;
    const privateTable=!!(room.managedCredits&&room.creditMatch?.hasPassword);
    const owner=room.table?.uid||room.players?.player1?.uid,ownerProfile=profiles.profileOf(owner,room.table?.name||room.players?.player1?.name),ownerLevel=ownerProfile?profiles.levelOf(ownerProfile.points).level:'—';
    const coins='<svg class="credit-coin-icon" viewBox="-2 -2 52 54" aria-hidden="true"><g transform="rotate(-9 21 35)"><path d="M6 35v7a15 6 0 0 0 30 0v-7"/><ellipse cx="21" cy="35" rx="15" ry="6"/></g><g transform="rotate(9 27 23)"><path d="M12 23v7a15 6 0 0 0 30 0v-7"/><ellipse cx="27" cy="23" rx="15" ry="6"/></g><g transform="rotate(-12 20 12)"><path d="M5 12v7a15 6 0 0 0 30 0v-7"/><ellipse cx="20" cy="12" rx="15" ry="6"/></g></svg>';
    const lock='<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="10" width="14" height="11" rx="2"/><path d="'+(privateTable?'M8 10V6a4 4 0 0 1 8 0v4':'M8 10V6a4 4 0 0 1 8 0')+'"/><path d="M12 14v3"/></svg>';
    return `<article class="lobby-card compact-room has-team-seats${houseTable(room)?' bot-room':''}"><div class="compact-room-owner">${profiles.avatarHtml(ownerProfile||{},'player-avatar room-avatar')}<h3>${room.diamond?'💎 ':''}${escapeHtml(title)}</h3></div><div class="compact-room-stat"><strong>${targetPoints(room)}</strong><span>puntos</span></div><div class="compact-room-stat level-stat"><span>nivel</span><strong>${ownerLevel}</strong></div><div class="compact-room-privacy ${privateTable?'is-private':'is-public'}" role="img" aria-label="${privateTable?'Mesa privada':'Mesa pública'}" title="${privateTable?'Mesa privada':'Mesa pública'}">${lock}</div><div class="lobby-join-options">${actions.map(([key,label])=>`<button class="button lobby-player-button" data-room="${escapeHtml(code)}" data-seat="${key}" ${room.managedCredits&&Number(room.creditMatch?.stake)>0&&!roomSeatForUid(room,state.uid)&&((credits.wallet()?.balance??0)<room.creditMatch.stake||(credits.wallet()?.locked??0)>0)?'disabled':''}>${label}</button>`).join('')}</div>${lockedSeats}</article>`;
  };
  // House tables (the bots) are only in the Lobby Virtual; the common Lobby shows tables from people.
  const people=open.filter(([,value])=>!houseTable(value.public));
  // Without tables from people: one short line, and a button that opens one and looks for someone.
  renderPlaying();
  paint(people.length?people.map(card).join(''):'<div class="lobby-empty-row"><span>Las mesas<br>están llenas</span><button type="button" class="search-people-button" data-search-people><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6"/><path d="m20 20-4.5-4.5"/></svg>Buscar gente en línea</button></div>');
  syncLobbyJoinFeedback();
}
// Están jugando: the tables in play now (between people or against a bot), to look at only: no buttons.
// With none, neither the title nor the list shows.
function renderPlaying(){
  const tables=Object.entries(liveTablesClient?.lobbyPlaying()||{}).filter(([,t])=>Object.keys(t?.players||{}).length>=2);
  const box=$('playing-tables'),list=$('playing-room-list');if(!box||!list)return;
  const isBot=p=>/^(bot:|house_)/.test(String(p?.uid||''))||String(p?.name||'').startsWith('Bot ');
  // One row per side: its people (a bot partner dimmed), the score, and a bar toward the target. The one ahead in gold.
  const side=(team,score,target,lead)=>{
    const people=team.filter(Boolean),human=people.find(p=>!isBot(p));
    // A person's picture opens their card (showPlayingPerson); a bot's does nothing.
    const avatar=human?`<button type="button" class="playing-pic" data-player-uid="${escapeHtml(human.uid||'')}" data-player-name="${escapeHtml(human.name||'Jugador')}" aria-label="Ver el perfil de ${escapeHtml(human.name||'Jugador')}">${profiles.avatarHtml(profiles.profileOf(human.uid,human.name)||{},'player-avatar playing-avatar')}</button>`:profiles.avatarHtml({icon:'robot'},'player-avatar playing-avatar is-bot');
    const names=people.map((p,i)=>(i?(isBot(p)&&human?'<span class="playing-bot"> y ':' y '):(isBot(p)&&human?'<span class="playing-bot">':''))+escapeHtml(p.name||'Jugador')+(isBot(p)&&human?'</span>':'')).join('');
    const pct=target?Math.min(100,Math.round(score/target*100)):0;
    return `<div class="playing-row${lead?' lead':''}">${avatar}<span class="playing-names">${names}</span><span class="playing-score">${score}</span></div><div class="playing-bar"><i style="width:${pct}%"></i></div>`;
  };
  // Games between people first; then the ones with bots (fewer bots first). Same order on every page.
  const bots=t=>Object.values(t.players||{}).filter(isBot).length;
  const html=tables.sort(([a,ta],[b,tb])=>bots(ta)-bots(tb)||a.localeCompare(b)).map(([code,t])=>{
    const p=t.players||{},two=t.mode==='2v2',target=Number(t.targetPoints)||0,s1=Number(t.scores?.player1)||0,s2=Number(t.scores?.player2)||0;
    // A person against a bot in 1 vs 1: the person always on top, the bot below.
    const top=side(two?[p.player1,p.player3]:[p.player1],s1,target,s1>s2),bottom=side(two?[p.player2,p.player4]:[p.player2],s2,target,s2>s1),flip=!two&&isBot(p.player1)&&!isBot(p.player2);
    return `<article class="playing-card"><div class="playing-meta"><span>${two?'2 vs 2':'1 vs 1'}</span><span>a <b>${target||'—'}</b> puntos</span></div>${flip?bottom+top:top+bottom}</article>`;
  }).join('');
  if(list.dataset.html!==html){list.innerHTML=html;list.dataset.html=html;}
  box.classList.toggle('hidden',!tables.length);
}
// Tapping a person's picture in "Están jugando": the picture big, the level and the divisional (from level 6).
function showPlayingPerson(uid,name){
  if(!uid)return;
  document.querySelector('dialog.playing-person')?.close();
  const profile=profiles.profileOf(uid,name)||{},level=profile.points!=null?profiles.levelOf(profile.points).level:null;
  const dialog=document.createElement('dialog');dialog.className='player-card-dialog playing-person';dialog.setAttribute('aria-label','Perfil de '+name);
  dialog.innerHTML=`<div class="player-card-avatar">${profiles.avatarHtml(profile,'player-avatar')}</div><strong class="player-card-name">${escapeHtml(name)}</strong>${level?`<span class="player-card-level">Nivel ${level}</span>`:''}<div class="player-card-division" hidden></div><button class="button secondary player-card-close" type="button">Cerrar</button>`;
  const close=dialog.querySelector('.player-card-close');close.onclick=()=>dialog.close();
  dialog.addEventListener('click',e=>{if(e.target===dialog)dialog.close();});
  dialog.addEventListener('close',()=>dialog.remove());
  document.body.append(dialog);dialog.showModal();close.focus({preventScroll:true});
  divisions.of(uid,{always:true}).then(info=>{
    if(!info||!dialog.isConnected)return;
    const box=dialog.querySelector('.player-card-division');box.innerHTML=divisions.shieldHtml(info.div,'md')+'<b>Divisional '+Number(info.div)+'</b>';box.hidden=false;
  }).catch(()=>{});
}
$('playing-room-list')?.addEventListener('click',event=>{const pic=event.target.closest('[data-player-uid]');if(pic)showPlayingPerson(pic.dataset.playerUid,pic.dataset.playerName);});
function syncLobbyJoinFeedback(){
  const intent=state.joinIntent;
  for(const button of document.querySelectorAll('#open-room-list [data-room]')){
    if(intent){
      if(button.dataset.joinWasDisabled==null)button.dataset.joinWasDisabled=String(button.disabled);
      button.disabled=true;
      if(button.dataset.room===intent.code&&button.dataset.seat===intent.seat&&(!intent.team||button.dataset.team===intent.team)){
        if(button.dataset.joinLabel==null)button.dataset.joinLabel=button.textContent;
        button.textContent='Entrando…';button.setAttribute('aria-busy','true');
      }
    }else if(button.dataset.joinWasDisabled!=null){
      button.disabled=button.dataset.joinWasDisabled==='true';delete button.dataset.joinWasDisabled;
      if(button.dataset.joinLabel!=null){button.textContent=button.dataset.joinLabel;delete button.dataset.joinLabel;}
      button.removeAttribute('aria-busy');
    }
  }
}
// Open tables hosted by the lobby's house players: listed after the ones people opened.
const houseTable=room=>String(room?.players?.player1?.uid||'').startsWith('house_')?1:0;
function joinOpenRoom(code, seat, team=null) {
  if(state.enteringRoom||state.joinSubmitting||state.joinIntent)return;
  state.joinIntent={code,seat,team};state.directJoin=code;
  state.joinTeam=['player1','player2'].includes(team)?team:null;
  state.joining = true; state.selectedRoom = code;
  const name = cleanName($('player-name').value||savedPlayerName(), 'Jugador');
  $('player-name').value = name;
  syncLobbyJoinFeedback();
  void enterRoom().finally(()=>{if(state.roomCode!==code||!state.room){state.joinIntent=null;syncLobbyJoinFeedback();}});
}
// A server call that failed for the connection says so in words, keeping its code for whoever checks it.
// Without this, a weak signal shows Firebase's own words ("deadline-exceeded", "internal").
function connectionError(error){
  const code=String(error?.code||'').replace(/^functions\//,'');
  const offline=globalThis.navigator?.onLine===false;
  const raw=String(error?.message||'').trim().toLowerCase();
  let message=null;
  if(offline)message='Estás sin conexión. Revisá tu internet y volvé a intentar.';
  else if(code==='deadline-exceeded')message='Tu conexión está muy lenta y no llegó la respuesta. Revisá la señal y volvé a intentar.';
  else if(code==='unavailable'||/failed to fetch|network|load failed/.test(raw))message='No pudimos conectar con el servidor. Revisá tu internet y volvé a intentar.';
  else if(code==='internal'&&(!raw||raw==='internal'))message='Se cortó la conexión con el servidor. Revisá tu internet y volvé a intentar.';
  if(!message)return error;
  const wrapped=new Error(message);wrapped.code=error?.code;wrapped.details=error?.details;wrapped.cause=error;wrapped.connection=true;
  return wrapped;
}
function firebaseError(error) {
  if (error instanceof LiveError) return error.message;
  // Players never see setup or provider details: only what happened and what to do.
  if (error?.code === 'auth/operation-not-allowed') return 'No pudimos iniciar tu sesión. Volvé a intentar en un momento.';
  if (error?.code?.includes('permission-denied')) return 'No pudimos completar la acción. Volvé a intentar.';
  if (error?.message?.includes('Failed to fetch')) return 'No hay conexión. Revisá tu internet y volvé a intentar.';
  if(error?.code?.startsWith('functions/'))return error.code==='functions/not-found'?'Falta habilitar el servidor de las mesas.':error.message||'No pudimos conectar con el servidor.';
  return 'No pudimos completar la acción. Volvé a intentar.';
}
function watchRoom() {
  const fb = state.firebase,code=state.roomCode;
  const version=(state.roomWatchVersion||0)+1;state.roomWatchVersion=version;
  if (state.unsubscribe) state.unsubscribe();
  const onRoom = (snapshot) => {
    if(code!==state.roomCode||version!==state.roomWatchVersion)return;
    if (!snapshot.exists()) { if(state.unsubscribe){state.unsubscribe();state.unsubscribe=null;}console.warn('[truco:room] unavailable',{code});if(keepFinishedResult(state.room))return;returnToLobby('La mesa ya no está disponible.');return; }
    const incoming=snapshot.val();
    if(isOlderRoom(incoming,state.room))return;
    if(Number(incoming.matchNumber||1)!==Number(state.room?.matchNumber||1)){
      state.privateUnsubscribe?.();state.privateUnsubscribe=null;state.privateHandKey=null;state.privateDeal=null;
      state.hand=[];state.handOrder=[];state.renderedHandNumber=null;state.finalEvidenceKey=null;state.verifiedEnvido=null;
      clearTimeout(state.resolutionTimer);state.resolutionTimer=null;state.resolutionTimerKey=null;
    }
    state.room = incoming;followMySeat();
    if(incoming.status==='complete'||state.persistedRoomCreatedAt!==incoming.createdAt)rememberRoomSeat();
    syncRoomPresence();
    if(state.room.status==='closed'||roomExpired(state.room)){if(roomExpired(state.room))closeExpiredRoom(state.roomCode);if(state.unsubscribe){state.unsubscribe();state.unsubscribe=null;}if(keepFinishedResult(state.room))return;const reason=state.room.closeReason;returnToLobby(state.cancelingWaitingRoom===state.roomCode||reason==='waiting-canceled'?'':reason==='creator-left'?(state.playerId==='player1'?'':'Quien creó la sala se fue, así que la sala se cerró.'):reason==='waiting-expired'?'La sala se cerró porque pasaron 10 minutos sin completarse.':reason==='match-left'?(state.room.tournament&&cupTourney?.owns(state.room.tournament.tid)?'':'La mesa terminó. Volviste al lobby.'):reason==='draw-timeout'?'Se acabó el tiempo para elegir carta. La partida no comenzó.':['draw-left','draw-cancel'].includes(reason)?'Un participante salió del sorteo. La partida no comenzó.':reason==='left-before-start'?'La mesa ya no está disponible: la partida no llegó a empezar.':'La mesa cerró por inactividad.');return;}
    if(isCoordinator()&&state.room.status==='started'&&!state.room.resolvingTrick&&state.room.trickCards?.length===2&&(state.room.tricks||[]).length>0)recoverLegacyTrick(state.room);
    if(isCoordinator()&&state.room.status==='complete'&&!state.room.endReveal&&(Object.keys(state.room.flors||{}).length||state.room.envidoAudit)){
      const key=`${state.roomCode}:${state.room.handNumber}`;
      if(state.finalEvidenceKey!==key){
        state.finalEvidenceKey=key;
        finishLiveHand(state.room.mano,state.room.scores||{},state.room.feed?.[0]?.text||'Partida terminada.').catch(error=>{state.finalEvidenceKey=null;toast(firebaseError(error));});
      }
    }
    if (isCoordinator()) scheduleTableResolution();
    if (['drawing','started','revealing','complete','timed-out'].includes(state.room.status)) { if(!$('game-view').classList.contains('active')){state.preparingRoom=code;$('game-view').classList.add('table-preparing');}showView('game-view'); if(state.room.status!=='drawing')watchPrivateHand(); renderGame(); }
    if(isCoordinator()&&state.room.status==='drawing')finishOpeningDraw().catch(error=>toast(firebaseError(error)));
    else if (state.room.status === 'waiting') { renderWaiting(); if (!$('waiting-view').classList.contains('active')) showView('waiting-view'); }
  };
  if(state.room?.managedCredits){
    watchLiveConnection(code);
    // Room and private hand arrive together; apply the hand first so one render sees both.
    state.unsubscribe=liveTables().watchTable(code,({room,hand})=>{
      if(code!==state.roomCode||version!==state.roomWatchVersion)return;
      // Until the server confirms a new table it reports none; keep the provisional one.
      if(!room&&state.pendingCreate===code)return;
      if(state.privateUnsubscribe&&state.privateHandKey===`${code}:${state.uid}`&&Number(room?.matchNumber||1)===Number(state.room?.matchNumber||1)){state.privateDeal=hand||null;state.privateDealJson=JSON.stringify(hand??null);}
      onRoom(liveSnapshot(room));
    });
    return;
  }
  state.unsubscribe = fb.onValue(fb.ref(fb.db, `rooms/${code}/public`), onRoom, error=>{if(code!==state.roomCode||version!==state.roomWatchVersion)return;console.error('[truco:room] subscription failed',{code,error});toast(firebaseError(error),true);});
}
function privateHandMatchesRoom(deal,room){
  if(room?.managedCredits&&deal?.creditMatchId!==room.creditMatch?.id)return false;
  if(!deal||!room||(deal.handNumber!=null&&Number(deal.handNumber)!==Number(room.handNumber||1)))return false;
  const expected=room.handCounts?.[state.playerId];
  return expected==null||(deal.hand||[]).length===Number(expected);
}
function syncPrivateHand(){
  if(state.localGame)return;
  const handNumber=state.room?.handNumber||1;
  const sameHand=state.renderedHandNumber===handNumber;
  if(state.renderedHandNumber!==handNumber){
    state.renderedHandNumber=handNumber;state.handGestureActive=false;handGesture=null;
    state.cardLaunchOrigin=null;state.launchingCardId=null;
  }
  const matches=privateHandMatchesRoom(state.privateDeal,state.room);
  const deal=state.privateDeal,room=state.room;
  const sameDeal=!!deal&&Number(deal.handNumber||1)===Number(room?.handNumber||1)&&(!room?.managedCredits||deal.creditMatchId===room.creditMatch?.id);
  const played=new Set((room?.trickCards||[]).filter(item=>item.playerId===state.playerId).map(item=>item.card.id));
  state.hand=(matches||(sameDeal&&Number(deal.revision)>=Number(room.revision))?deal.hand||[]:sameHand?state.hand:[]).filter(card=>!played.has(card.id));
  state.partnerHand=(matches||sameDeal)&&state.room.mode==='2v2'?(state.privateDeal.partnerHand||[]):[];
  reconcilePendingPlay();
}
function watchPrivateHand() {
  const subscriptionKey=`${state.roomCode}:${state.uid}`;
  if(state.privateUnsubscribe&&state.privateHandKey===subscriptionKey)return;
  if(state.privateUnsubscribe)state.privateUnsubscribe();
  state.privateHandKey=subscriptionKey;
  const fb = state.firebase;
  if(state.room?.managedCredits){
    state.privateDealJson=null;
    const apply=({hand})=>{
      if(state.privateHandKey!==subscriptionKey)return;
      // Already applied by the room listener for this same message.
      const key=JSON.stringify(hand??null);if(key===state.privateDealJson)return;state.privateDealJson=key;
      state.privateDeal=hand||null;syncPrivateHand();renderGame();
    };
    state.privateUnsubscribe=liveTables().watchTable(state.roomCode,apply);
    return;
  }
  state.privateUnsubscribe = fb.onValue(fb.ref(fb.db, `hands/${state.roomCode}/${state.uid}`), (snapshot) => {
    if(state.privateHandKey!==subscriptionKey)return;
    const deal=snapshot.val();
    if(deal?.creditMatchId===state.privateDeal?.creditMatchId&&Number(deal?.revision)<Number(state.privateDeal?.revision))return;
    state.privateDeal=deal;
    syncPrivateHand();if(state.room?.status!=='waiting')renderGame();
  },error=>{if(state.privateHandKey!==subscriptionKey)return;console.error('[truco:hand] subscription failed',error);toast(firebaseError(error),true);});
}
// Waiting-room chat (2 vs 2, online tables): a see-through panel that opens and closes over the room.
// It also says who comes in and who leaves. The server keeps it in room.lobbyChat.
const waitingChat={key:null,open:false,seen:new Set(),unread:0,sending:false};
function waitingChatAvailable(){const r=state.room;return !!(r?.managedCredits&&r.mode==='2v2'&&r.status==='waiting'&&state.playerId&&r.players?.[state.playerId]?.uid===state.uid);}
function renderWaitingChat(){
  const on=waitingChatAvailable(),toggle=$('waiting-chat-toggle'),panel=$('waiting-chat');
  toggle.classList.toggle('hidden',!on);if(!on){panel.classList.add('hidden');$('waiting-view').classList.remove('chat-open');return;}
  const key=state.roomCode+':'+(state.room.creditMatch?.id||'');
  if(waitingChat.key!==key){Object.assign(waitingChat,{key,open:true,seen:new Set(Object.keys(state.room.lobbyChat||{})),unread:0,sending:false});$('waiting-chat-input').value='';$('waiting-chat-error').classList.add('hidden');}
  const lines=Object.entries(state.room.lobbyChat||{}).filter(([,x])=>x&&typeof x.text==='string'&&Number.isFinite(x.at)).sort((x,y)=>x[1].at-y[1].at||x[0].localeCompare(y[0]));
  for(const [id,x] of lines)if(!waitingChat.seen.has(id)){waitingChat.seen.add(id);if(!waitingChat.open&&x.sender!==state.playerId)waitingChat.unread++;}
  const log=$('waiting-chat-log'),near=log.scrollHeight-log.scrollTop-log.clientHeight<24;
  log.replaceChildren(...(lines.length?lines.map(([,x])=>{const row=document.createElement('p');
    if(x.system){row.className='waiting-chat-line system';row.textContent=x.text;return row;}
    row.className='waiting-chat-line'+(x.sender===state.playerId?' mine':'');const who=document.createElement('strong');who.textContent=(x.sender===state.playerId?'Vos':x.name||state.room.players?.[x.sender]?.name||'Jugador')+':';row.append(who,' '+x.text);return row;}):[Object.assign(document.createElement('p'),{className:'waiting-chat-line system',textContent:'Saludá mientras entran los demás 👋'})]));
  if(near||waitingChat.open)log.scrollTop=log.scrollHeight;
  panel.classList.toggle('hidden',!waitingChat.open);$('waiting-view').classList.toggle('chat-open',on&&waitingChat.open);toggle.setAttribute('aria-expanded',String(waitingChat.open));toggle.classList.toggle('open',waitingChat.open);
  $('waiting-chat-unread').textContent=waitingChat.unread>9?'9+':String(waitingChat.unread);$('waiting-chat-unread').classList.toggle('hidden',!waitingChat.unread||waitingChat.open);
  $('waiting-chat-input').disabled=waitingChat.sending;
}
async function sendWaitingChat(event){
  event.preventDefault();if(!waitingChatAvailable()||waitingChat.sending)return;
  const input=$('waiting-chat-input'),text=input.value.trim(),error=$('waiting-chat-error');if(!text)return;
  const reason=chatModeration?.blockedChatReason(text);
  if(reason){error.textContent=moderationMessage(reason);error.classList.remove('hidden');return;}
  waitingChat.sending=true;error.classList.add('hidden');renderWaitingChat();
  try{await creditCommand({kind:'chat',text});input.value='';}
  catch(e){error.textContent=e?.message||'No se pudo enviar el mensaje.';error.classList.remove('hidden');}
  finally{waitingChat.sending=false;renderWaitingChat();if(waitingChat.open)input.focus();}
}
// "Buscar gente en línea": opens a public table (1 vs 1, 20 points) and waits for someone, showing it in
// the lobby. While alone the creator can change the points or the kind of table; after 60 seconds a bot
// takes the empty seats, unless they turned that off.
const SEARCH_BOT_MS=30000;
async function searchPeople({mode='1v1',points=20,botOff=false}={}){
  if(!account.isReady()){$('guest-signin-open')?.click();return;}
  if(state.enteringRoom||state.roomCode){console.warn('[truco:search] busy',{entering:!!state.enteringRoom,code:state.roomCode});return;}
  $('play-bot').checked=false;$('table-mode').value=mode;$('target-points').value=String(points);$('table-visibility').value='public';setMinLevel('0');
  state.joining=false;state.selectedRoom=null;
  state.search={mode,points,botAt:Date.now()+SEARCH_BOT_MS,botOff,botSent:false,busy:false,code:null};
  await enterRoom();
  if(state.search&&state.roomCode)state.search.code=state.roomCode;else state.search=null;
  renderSearchPanel();
}
// "Crear" (the table chosen in the setup): it also shows that it is looking for people, without the points or the
// kind of table to change (they were just chosen). 1 vs 1: a bot sits down after 60 seconds unless that is
// turned off. 2 vs 2: no bot comes by itself, only with "Añadir bot".
async function createChosenTable(){
  const vsBot=!state.joining&&$('play-bot').checked&&!account.isGuest()&&!state.roomCode&&!state.enteringRoom;
  const creating=!state.joining&&(!$('play-bot').checked||vsBot)&&!state.roomCode&&!state.enteringRoom;
  const mode=vsBot?'1v1':$('table-mode').value==='2v2'?'2v2':'1v1';
  // Against a bot (with an account): the bot is asked for at once (fillWithBots).
  if(creating)state.search={mode,points:Number($('target-points').value)||20,botAt:vsBot?Date.now():Date.now()+SEARCH_BOT_MS,botOff:mode==='2v2',botSent:false,busy:false,code:null,fromCreate:true,vsBot};
  await enterRoom();
  if(creating&&state.search?.fromCreate){if(state.roomCode&&!state.localGame)state.search.code=state.roomCode;else state.search=null;renderSearchPanel();}
}
function searchActive(){
  const r=state.room;
  return !!(state.search?.code&&state.search.code===state.roomCode&&r?.managedCredits&&r.status==='waiting'&&state.playerId==='player1');
}
function renderSearchPanel(){
  clearTimeout(state.searchTimer);state.searchTimer=null;
  const on=searchActive(),panel=$('search-panel');
  panel.classList.toggle('hidden',!on);$('waiting-view').classList.toggle('searching',on);
  if(!on)return;
  // Against a bot: no search to show, the bot is asked for straight away.
  if(state.search.vsBot){panel.classList.add('hidden');$('waiting-view').classList.remove('searching');if(!state.search.botSent&&Date.now()>=state.search.botAt)void fillWithBots();else if(!state.search.botSent)state.searchTimer=setTimeout(renderSearchPanel,500);return;}
  const r=state.room,search=state.search,alone=roomSeats(r).filter(p=>r.players?.[p]).length===1,locked=!alone||search.busy;
  // From "Crear": no settings to change, and in 2 vs 2 no automatic bot (only "Añadir bot").
  panel.querySelector('.search-settings').hidden=!!search.fromCreate;
  $('search-bot').hidden=!!search.fromCreate&&r.mode==='2v2';
  panel.querySelector('.search-status small').textContent=r.creditMatch?.hasPassword?'Mesa privada: entran quienes tengan la clave':'Tu mesa ya aparece en «Mesas abiertas»';
  if(search.fromCreate&&r.mode==='2v2')return;
  for(const b of panel.querySelectorAll('[data-search-mode]')){b.classList.toggle('on',b.dataset.searchMode===(r.mode||'1v1'));b.disabled=locked;}
  for(const b of panel.querySelectorAll('[data-search-points]')){b.classList.toggle('on',Number(b.dataset.searchPoints)===targetPoints(r));b.disabled=locked;}
  const left=Math.max(0,Math.ceil((search.botAt-Date.now())/1000));
  $('search-bot').classList.toggle('off',search.botOff);
  if(search.botOff){
    $('search-bot-text').textContent='No se va a asignar un bot: la mesa espera a que entre alguien.';
    $('search-bot-toggle').textContent='Activar bot';$('search-bot-seconds').textContent='';$('search-bot').style.setProperty('--left','0');
  }else{
    $('search-bot-text').innerHTML='Se asignará un <b>bot</b> a la partida en 30 segundos si no se une nadie';
    $('search-bot-toggle').textContent='No quiero bot';$('search-bot-seconds').textContent=String(left);
    $('search-bot').style.setProperty('--left',String(left/(SEARCH_BOT_MS/1000)));
    if(left<=0&&!search.botSent){void fillWithBots();return;}
  }
  state.searchTimer=setTimeout(renderSearchPanel,500);
}
async function fillWithBots(){
  const search=state.search;if(!search||search.botSent||!searchActive())return;
  search.botSent=true;
  try{
    // A table created a moment ago gets its match id when the server confirms it.
    for(let i=0;i<50&&!state.room?.creditMatch?.id;i++)await new Promise(resolve=>setTimeout(resolve,100));
    if(!searchActive())return;
    // Not confirmed yet (a slow server): nothing was sent, so ask again in a moment instead of waiting forever.
    if(!state.room?.creditMatch?.id){search.botSent=false;search.botAt=Date.now()+2000;renderSearchPanel();return;}
    if(state.room.mode==='2v2'){for(const seat of roomSeats(state.room).filter(p=>!state.room.players?.[p]))await creditCommand({kind:'add-bot',seat});}
    else await creditCommand({kind:'add-bot'});
  }catch(error){
    // Try again a little later (for example, a moment without connection).
    search.botSent=false;search.botAt=Date.now()+15000;console.warn('[truco:search] bot',error);
    if(searchActive())renderSearchPanel();
  }
}
// A table opened a moment ago may still be connecting to the table server: wait a little
// instead of answering the first tap with a connection error.
async function waitForTableConnection(limit=8000){
  for(let waited=0;waited<limit&&liveActionsBlocked()&&navigator.onLine!==false;waited+=100)await new Promise(resolve=>setTimeout(resolve,100));
}
$('search-points').addEventListener('click',async event=>{
  const button=event.target.closest('[data-search-points]');if(!button||button.disabled||!searchActive())return;
  const value=Number(button.dataset.searchPoints);if(value===targetPoints(state.room))return;
  state.search.busy=true;renderSearchPanel();
  try{await waitForTableConnection();if(!searchActive())return;await creditCommand({kind:'set-points',value});state.search.points=value;}
  catch(error){toast(error.message||'No pudimos cambiar los puntos.',true);}
  finally{if(state.search){state.search.busy=false;renderSearchPanel();}}
});
// Another kind of table is another table: this one closes and a new one opens with the same points.
$('search-mode').addEventListener('click',async event=>{
  const button=event.target.closest('[data-search-mode]');if(!button||button.disabled||!searchActive())return;
  const mode=button.dataset.searchMode;if(mode===(state.room.mode||'1v1'))return;
  const points=targetPoints(state.room),botOff=state.search.botOff;
  state.search.busy=true;renderSearchPanel();
  await waitForTableConnection();if(!searchActive()){if(state.search){state.search.busy=false;renderSearchPanel();}return;}
  const code=state.roomCode;state.cancelingWaitingRoom=code;
  try{await creditCommand({kind:'cancel'});}
  catch(error){
    // The table may already be closed (the answer arrives after it): that is what we wanted.
    if(state.roomCode===code&&state.room?.status==='waiting'){state.cancelingWaitingRoom=null;if(state.search){state.search.busy=false;renderSearchPanel();}toast(error.message||'No pudimos cambiar la mesa.',true);return;}
  }
  if(state.roomCode===code)returnToLobby();
  console.info('[truco:search] new table',{mode,points});
  await searchPeople({mode,points,botOff});
});
$('search-bot-toggle').addEventListener('click',()=>{
  const search=state.search;if(!search||!searchActive())return;
  search.botOff=!search.botOff;if(!search.botOff){search.botAt=Date.now()+SEARCH_BOT_MS;search.botSent=false;}
  renderSearchPanel();
});
function renderWaiting() {
  if (!state.room) return;
  // Out of the room for too long, the seat was freed: back to the lobby, saying why.
  if(state.room.managedCredits&&state.room.status==='waiting'&&state.uid&&Object.keys(state.room.players||{}).length&&!roomSeatForUid(state.room,state.uid)&&state.cancelingWaitingRoom!==state.roomCode){returnToLobby('Perdiste tu lugar en la sala porque estuviste desconectado un rato.');return;}
  updateInvitation();
  const players = state.room.players || {};
  const ready = !!(state.room.table && roomSeats().every(p=>players[p]));
  $('room-status').textContent = ready?'Todo listo':'Esperando rival';
  $('seats').className='seats waiting-table'+(state.room.mode==='2v2'?' waiting-table-teams':'');
  // Redraw only when the seats change, so an identical update never swaps a button under the finger.
  const seatsHtml=renderWaitingSeats(state.room,state.playerId,escapeHtml);
  if($('seats').dataset.html!==seatsHtml){$('seats').innerHTML=seatsHtml;$('seats').dataset.html=seatsHtml;}
  if(ready&&isCoordinator()&&!state.room.managedCredits)startGame().catch(error=>toast(firebaseError(error),true));
  $('game-room-code').textContent = 'MESA ABIERTA';
  renderWaitingChat();
  renderSearchPanel();
}
function shuffleDeck() {
  const suits = [{name:'oro',symbol:'♦',red:true},{name:'copa',symbol:'♥',red:true},{name:'espada',symbol:'♠',red:false},{name:'basto',symbol:'♣',red:false}];
  const deck = [];
  for (const suit of suits) for (const rank of [1,2,3,4,5,6,7,10,11,12]) deck.push({id:`${suit.name}-${rank}`, rank, suit:suit.symbol, red:suit.red, label:String(rank)});
  for (let i=deck.length-1;i>0;i--) { const j=Math.floor(Math.random()*(i+1)); [deck[i],deck[j]]=[deck[j],deck[i]]; }
  return deck;
}
let startingGame=false;
async function startGame() {
  if(startingGame||state.room?.status!=='waiting'||!isCoordinator()||!state.room.table||!state.room.players?.player1||!state.room.players?.player2)return;
  startingGame=true;
  try{
    const fb=state.firebase,pool=shuffleDeck();
    await fb.runTransaction(fb.ref(fb.db,`rooms/${state.roomCode}/public`),room=>{
      if(room===null)return null;
      if(room.status!=='waiting'||!room.table||!room.players?.player1||!room.players?.player2)return;
      return {...room,status:'drawing',openingDraw:newOpeningDraw(pool),feed:topFeed(room,'Cada jugador toca el mazo para sortear quién reparte.')};
    },{applyLocally:false});
  }finally{startingGame=false;}
}
const OPENING_DRAW_SECONDS=30;
function newOpeningDraw(pool=shuffleDeck()){
  return {pool,cards:{},endsAt:gameTime()+OPENING_DRAW_SECONDS*1000};
}
function openingDrawExpired(room,now=gameTime()){
  const draw=room?.openingDraw;
  return room?.status==='drawing'&&Number.isFinite(draw?.endsAt)&&now>=draw.endsAt&&!(draw.cards?.player1&&draw.cards?.player2);
}
function returnToLobby(message=''){
  for(const key of opponentFlights.keys())clearOpponentFlight(key);
  opponentPlaySnapshot={scope:null,keys:new Set()};
  state.cancelingWaitingRoom=null;
  removeCardFlight();
  stopRoomPresence();stopLiveTable();
  stopBot();
  clearTimeout(openingTimerHandle);openingTimerHandle=null;
  state.roomWatchVersion=(state.roomWatchVersion||0)+1;
  state.navigationEpoch=(state.navigationEpoch||0)+1;
  state.unsubscribe?.();state.unsubscribe=null;
  state.privateUnsubscribe?.();state.privateUnsubscribe=null;
  state.privateHandKey=null;state.privateDeal=null;
  clearTimeout(state.resolutionTimer);state.resolutionTimer=null;state.resolutionTimerKey=null;
  state.room=null;state.roomCode=null;state.localGame=false;state.hand=[];
  forgetRoomSeat();
  showView('welcome-view');openLobby();
  if(message)toast(message,true);
}
let openingTimerHandle=null,closingOpeningDraw=false;
async function closeOpeningDraw(reason){
  if(closingOpeningDraw||state.room?.status!=='drawing')return;
  closingOpeningDraw=true;
  try{
    if(state.room?.managedCredits){await creditCommand(reason==='draw-timeout'?{kind:'tick'}:{kind:'cancel',reason:'draw-cancel'});return;}
    if(state.localGame){returnToLobby(reason==='draw-timeout'?'Se acabó el tiempo para elegir carta. La partida no comenzó.':'Volviste al inicio.');return;}
    const fb=state.firebase,code=state.roomCode;
    await fb.runTransaction(fb.ref(fb.db,`rooms/${code}/public`),room=>{
      if(room===null)return null;
      if(room.status!=='drawing'||(reason==='draw-timeout'&&!openingDrawExpired(room)))return;
      return {...room,status:'closed',closedAt:gameTime(),closeReason:reason};
    },{applyLocally:false});
  }catch(error){console.error('[truco:draw-close]',error);toast(firebaseError(error));}
  finally{closingOpeningDraw=false;}
}
function renderOpeningTimer(){
  clearTimeout(openingTimerHandle);openingTimerHandle=null;
  const room=state.room,el=$('opening-timer');
  if(room?.status!=='drawing'||!$('game-view').classList.contains('active'))return;
  const draw=room.openingDraw;
  if(draw?.cards?.player1&&draw?.cards?.player2){
    if(el){el.textContent='Sorteo completo';el.classList.remove('draw-timer-warning');}
    return;
  }
  if(Number.isFinite(draw?.endsAt)){
    const seconds=Math.max(0,Math.ceil((draw.endsAt-gameTime())/1000));
    if(el){el.textContent=seconds+' s para elegir';el.classList.toggle('draw-timer-warning',seconds<=10);}
    if(openingDrawExpired(room))closeOpeningDraw('draw-timeout');
  }else if(state.localGame)room.openingDraw=newOpeningDraw();
  else if(isCoordinator()&&!closingOpeningDraw){
    // Add a shared deadline to rooms created before this version.
    closingOpeningDraw=true;
    const fb=state.firebase,code=state.roomCode;
    fb.runTransaction(fb.ref(fb.db,`rooms/${code}/public`),current=>{
      if(current===null)return null;
      if(current.status!=='drawing'||Number.isFinite(current.openingDraw?.endsAt))return;
      return {...current,openingDraw:{...(current.openingDraw||newOpeningDraw()),endsAt:gameTime()+OPENING_DRAW_SECONDS*1000}};
    },{applyLocally:false}).catch(console.error).finally(()=>closingOpeningDraw=false);
  }
  openingTimerHandle=setTimeout(renderOpeningTimer,200);
}
let finishingDraw=false;
let drawInFlight=false;
function otherPlayer(player){return player==='player1'?'player2':'player1';}
async function drawOpeningCard(){
  if(liveActionsBlocked())return;
  const player=state.playerId;
  if(drawInFlight||state.room?.status!=='drawing'||!['player1','player2'].includes(player)||state.room.openingDraw?.cards?.[player])return;
  drawInFlight=true;
  try{
    if(state.room?.managedCredits){await creditCommand({kind:'draw'});return;}
    if(state.localGame){
      const opening=state.room.openingDraw||newOpeningDraw();
      if(openingDrawExpired(state.room)){await closeOpeningDraw('draw-timeout');return;}
      if(!opening.pool?.length)return;
      opening.cards={...(opening.cards||{}),[player]:opening.pool[0]};
      opening.pool=opening.pool.slice(1);
      state.room.openingDraw=opening;renderGame();
      if(opening.cards.player1&&opening.cards.player2)finishOpeningDraw();
      return;
    }
    const fb=state.firebase;
    await fb.runTransaction(fb.ref(fb.db,`rooms/${state.roomCode}/public`),room=>{
      if(room===null)return null;
      const current=room.openingDraw;
      if(room.status!=='drawing'||openingDrawExpired(room)||current?.cards?.[player]||!current?.pool?.length)return;
      return {...room,openingDraw:{...current,cards:{...(current.cards||{}),[player]:current.pool[0]},pool:current.pool.slice(1)}};
    },{applyLocally:false});
  }finally{drawInFlight=false;renderGame();}
}
async function finishOpeningDraw() {
  if(state.room?.status!=='drawing'||finishingDraw||state.room.managedCredits)return;
  finishingDraw=true;
  try{await dealOpeningHand('player2');}finally{finishingDraw=false;}
}
async function dealOpeningHand(dealer) {
  const code=state.roomCode,drawDeadline=state.room.openingDraw?.endsAt;
  const fb = state.firebase; const deck = shuffleDeck(); const players = state.room.players;
  const hand1 = deck.slice(0,3); const hand2 = deck.slice(3,6);
  const muestra = deck[6];
  const patches = {};
  patches[`hands/${code}/${players.player1.uid}/hand`] = hand1;
  patches[`hands/${code}/${players.player2.uid}/hand`] = hand2;
  patches[`hands/${code}/${players.player1.uid}/handNumber`] = state.room.handNumber||1;
  patches[`hands/${code}/${players.player2.uid}/handNumber`] = state.room.handNumber||1;
  patches[`hands/${code}/${state.room.table.uid}/envidoTruth`] = {player1:handEnvido(hand1,muestra),player2:handEnvido(hand2,muestra)};
  patches[`hands/${code}/${state.room.table.uid}/originalHands`] = {player1:hand1,player2:hand2};
  patches[`rooms/${code}/public/endReveal`] = null;
  patches[`rooms/${code}/public/status`] = 'started';
  patches[`rooms/${code}/public/deckCount`] = 33;
  patches[`rooms/${code}/public/muestra`] = muestra;
  patches[`rooms/${code}/public/handCounts`] = {player1:3,player2:3};
  patches[`rooms/${code}/public/handClaims`] = {player1:3,player2:3};
  patches[`rooms/${code}/public/dealer`] = dealer;
  patches[`rooms/${code}/public/turn`] = otherPlayer(dealer);
  patches[`rooms/${code}/public/mano`] = otherPlayer(dealer);
  patches[`rooms/${code}/public/trickCards`] = [];
  patches[`rooms/${code}/public/trickNo`] = 1;
  patches[`rooms/${code}/public/tricks`] = [];
  patches[`rooms/${code}/public/trucoLevel`] = 1;
  patches[`rooms/${code}/public/lastTrucoCaller`] = null;
  patches[`rooms/${code}/public/pendingBet`] = null;
  patches[`rooms/${code}/public/florCompared`] = false;
  patches[`rooms/${code}/public/florSettled`] = false;
  patches[`rooms/${code}/public/flors`] = {};
  patches[`rooms/${code}/public/envidoClosed`] = false;
  patches[`rooms/${code}/public/playedCount`] = 0;
  patches[`rooms/${code}/public/feed`] = [{text:`${players[dealer].name} reparte. Empieza ${players[otherPlayer(dealer)].name}.`,time:Date.now()}];
  const publicPrefix=`rooms/${code}/public/`,privatePatches={},publicChanges={};
  for(const [path,value] of Object.entries(patches)){
    if(path.startsWith(publicPrefix))publicChanges[path.slice(publicPrefix.length)]=value;
    else privatePatches[path]=value;
  }
  await fb.update(fb.ref(fb.db),privatePatches);
  await fb.runTransaction(fb.ref(fb.db,`rooms/${code}/public`),room=>{
    if(room===null)return null;
    if(room.status!=='drawing'||room.openingDraw?.endsAt!==drawDeadline)return;
    return {...room,...publicChanges};
  },{applyLocally:false});
}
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
function envidoValue(card, muestra) {
  const piece = pieceOrder(card, muestra);
  if (piece) return ({5:30,4:29,3:28,2:27,1:27})[piece];
  return [10,11,12].includes(Number(card.rank)) ? 0 : Number(card.rank);
}
function hasFlor(hand, muestra) {
  // Flor: tres del mismo palo, dos o más piezas, o una pieza y dos del mismo palo.
  const pieces = hand.filter((card)=>pieceOrder(card,muestra)>0);
  const suits = hand.reduce((all,card)=>{all[card.suit]=(all[card.suit]||0)+1;return all;},{});
  const nonPieces=hand.filter((card)=>!pieceOrder(card,muestra));
  const twoSameSuit=nonPieces.length===2&&nonPieces[0].suit===nonPieces[1].suit;
  const threeSameSuit=Object.values(suits).some((n)=>n===3);
  return threeSameSuit || pieces.length>=2 || (pieces.length===1&&twoSameSuit);
}
function handEnvido(hand, muestra) {
  const values=hand.map((card)=>envidoValue(card,muestra));let best=Math.max(...values);
  const pieces=hand.map((card,index)=>pieceOrder(card,muestra)?index:-1).filter((index)=>index>=0);
  if(pieces.length===1){const p=pieces[0],others=values.filter((_,index)=>index!==p);best=Math.max(best,values[p]+Math.max(...others));}
  for(let a=0;a<hand.length;a++)for(let b=a+1;b<hand.length;b++)if(!pieceOrder(hand[a],muestra)&&!pieceOrder(hand[b],muestra)&&hand[a].suit===hand[b].suit)best=Math.max(best,20+values[a]+values[b]);
  return best;
}
function florValue(hand,muestra) {
  const pieces=hand.filter(card=>pieceOrder(card,muestra)>0).map(card=>envidoValue(card,muestra)).sort((a,b)=>b-a);
  const common=hand.filter(card=>!pieceOrder(card,muestra)).reduce((sum,card)=>sum+envidoValue(card,muestra),0);
  return pieces.length?pieces[0]+pieces.slice(1).reduce((sum,value)=>sum+value%10,0)+common:20+common;
}
function topFeed(room,text) { return [{text,time:Date.now()},...(room.feed||[]).slice(0,7)]; }
const VALID_TARGET_POINTS=[10,20,30,40,50,60];
function normalizeTargetPoints(value) {
  const parsed=Number(value);
  return VALID_TARGET_POINTS.includes(parsed)?parsed:30;
}
function capScores(room,scores){
  const maximum=targetPoints(room);
  return Object.fromEntries(Object.entries(scores||{}).map(([player,value])=>[player,Math.min(maximum,Math.max(0,Number(value)||0))]));
}
function florAnswers(bet,hasFlower){
  if(bet.single)return hasFlower?[['yes','FLOR'],['raise-conflor','CON FLOR ENVIDO'],['raise-faltaflor','CONTRA FLOR AL RESTO']]:[['no','TIENE']];
  if(bet.called==='falta')return [['yes','QUIERO'],['no','NO QUIERO']];
  // Whoever already defended with their flor cannot attack after it: only quiero or no quiero.
  if(bet.called==='conflor')return bet.defended?[['yes','QUIERO'],['no','NO QUIERO']]:[['yes','QUIERO'],['no','NO QUIERO'],['raise-faltaflor','CONTRA FLOR AL RESTO']];
  return [['yes','LA MÍA ES FLOR'],['raise-conflor','CON FLOR ENVIDO'],['raise-faltaflor','CONTRA FLOR AL RESTO']];
}
function targetPoints(room) { return normalizeTargetPoints(room?.targetPoints); }
function faltanParaGanar(room) { return Math.max(1,targetPoints(room)-Math.max(Number(room.scores?.player1)||0,Number(room.scores?.player2)||0)); }
// The envido never plays for more than the leader still needs to win the match.
function faltaEnvidoPoints(room){ return faltanParaGanar(room); }
function envidoBetPoints(room,kind,base=0){
  if(kind==='falta')return faltaEnvidoPoints(room);
  return Math.min((Number(base)||0)+(kind==='real'?3:2),faltanParaGanar(room));
}
function florBetPoints(room,kind){
  return kind==='falta'?targetPoints(room):5;
}
function declinedFlorPoints(bet){
  return bet.called==='conflor'?3:(Number(bet.accepted)||3);
}
// Short lines for the points history: "1 punto por envido no querido", "3 puntos por retruco".
function ptsText(n){return Number(n)===1?'1 punto':n+' puntos';}
function trucoName(level){return {1:'truco',2:'truco',3:'retruco',4:'vale cuatro'}[Number(level)]||'truco';}
function trucoPointsText(points,level){return ptsText(points)+(Number(level)>1?' por '+trucoName(level):' de la mano');}


function betCallNames(bet){
  const names=bet.type==='flor'?{flor:'Flor',conflor:'Con flor envido',falta:'Contra flor al resto'}:{envido:'Envido',real:'Real envido',falta:'Falta envido'};
  return (bet.calls?.length?bet.calls:[bet.called||(bet.type==='flor'?'flor':'envido')]).map(kind=>names[kind]||kind);
}
function declinedBetExplanation(room,bet){
  const points=bet.type==='flor'?declinedFlorPoints(bet):(Number(bet.accepted)||1);
  return ptsText(points)+' por '+betCallNames(bet).at(-1).toLowerCase()+' no querido';
}
function acceptedEnvidoExplanation(audit){
  const calls=betCallNames({...audit,type:'envido'});
  return ptsText(Number(audit.stake)||0)+' por '+calls.map(call=>call.toLowerCase()).join(' y ');
}

function scoringEntries(room,scores,reason,truth=null){
  const entries=[...(room.handScoreEntries||[])];
  const remaining={player1:Number(scores.player1||0)-Number(room.scores?.player1||0),player2:Number(scores.player2||0)-Number(room.scores?.player2||0)};
  const add=(player,points,detail)=>{if(points>0){entries.push({player,points,detail});remaining[player]-=points;}};
  if(room.envidoAudit&&truth){
    const audit=room.envidoAudit,award=auditEnvidoScores(room,{player1:0,player2:0},truth);
    const names=p=>room.players?.[p]?.name||'Jugador';
    const liars=Object.keys(audit.reveals||{}).filter(p=>Number(audit.reveals[p])!==Number(truth[p]));
    const liar=liars.length?envidoAuditResult(room,truth).liars[0]||liars[0]:null;
    const tie=audit.reveals?.player1===audit.reveals?.player2&&audit.reveals?.player1!=null;
    const detail=acceptedEnvidoExplanation(audit)+(liar?` (${names(liar)} dijo mal los puntos: dijo ${audit.reveals[liar]} y tenía ${truth[liar]})`:tie?' (empate: gana el mano)':'');
    for(const p of ['player1','player2'])if(award[p]>0&&remaining[p]>=award[p])add(p,award[p],detail);
    if(!award.player1&&!award.player2)entries.push({player:room.mano||'player1',points:0,detail});
  }
  if(['envido','flor'].includes(room.pendingBet?.type)&&/no (?:quiere|querido)|responde: tiene/i.test(reason||'')){
    for(const player of ['player1','player2'])if(remaining[player]>0)add(player,remaining[player],declinedBetExplanation(room,room.pendingBet));
    return entries;
  }
  if(room.pendingBet?.type==='flor'&&room.pendingBet.called==='conflor'){
    for(const player of ['player1','player2'])if(remaining[player]>=5){
      add(player,3,'3 puntos por flor');
      add(player,2,'2 puntos por con flor envido');
    }
  }
  const flowers=Object.keys(room.flors||{});
  if(flowers.length===1&&!room.florSettled&&remaining[flowers[0]]>=3)add(flowers[0],3,'3 puntos por flor');
  if(room.florAudit&&!room.florAudit.settled){
    const audit=room.florAudit,{winner,liars,truth:florTruth}=florAuditResult(room,state.localOriginalHands||{}),stake=Number(audit.stake)||3;
    const name=audit.called==='conflor'?'con flor envido':audit.called==='falta'?'contra flor al resto':'flor';
    const liar=liars[0];
    if(winner&&remaining[winner]>=stake)add(winner,stake,ptsText(stake)+' por '+name+(liar?` (${room.players?.[liar]?.name||'Jugador'} dijo mal los puntos de la flor: dijo ${audit.reveals[liar]} y tenía ${florTruth[liar]})`:''));
  }
  if(flowers.length===2&&room.florDeferred&&!room.florSettled){
    const winner=Number(room.flors.player1)===Number(room.flors.player2)?room.mano:Number(room.flors.player1)>Number(room.flors.player2)?'player1':'player2';
    if(remaining[winner]>=Number(room.florDeferred))add(winner,Number(room.florDeferred),ptsText(Number(room.florDeferred))+' por flor');
  }
  for(const p of ['player1','player2'])if(remaining[p]>0)add(p,remaining[p],reason||trucoPointsText(remaining[p],room.trucoLevel));
  return entries;
}
function verifiedHandTruth(room){
  const audit=state.verifiedEnvido;
  return state.localGame?state.localTruth:(audit?.code===state.roomCode&&audit?.handNumber===room.handNumber?audit.truth:null);
}
function buildHandSummary(room,scores,reason,truth=verifiedHandTruth(room)){
  const entries=scoringEntries(room,scores,reason,truth);
  const totals={player1:0,player2:0};
  entries.forEach(entry=>{totals[entry.player]+=Number(entry.points)||0;});
  return {handNumber:room.handNumber||1,totals,entries,names:{player1:room.players?.player1?.name||'Jugador 1',player2:room.players?.player2?.name||'Jugador 2'},time:Date.now()};
}
function handScoreHistory(room, summary=null){
  const history={...(room?.handScoreHistory||{})};
  for(const hand of [room?.lastHandScore,summary]){
    if(hand)history[hand.handNumber]=hand;
  }
  return history;
}
function openScoreDetails(){
  renderScoreDetails();
  $('score-details-content').scrollTop=0;
  $('score-details').showModal();
}
// Drawn again while open, so a hand that ends meanwhile shows up.
function renderScoreDetails(){
  const history=Object.values(handScoreHistory(state.room)).sort((a,b)=>b.handNumber-a.handNumber);
  // Points already added in the hand being played (flor, envido) show before the hand ends.
  const room=state.room,live=Object.values(room?.handScoreEntries||{}).filter(entry=>Number(entry?.points)!==0);
  if(live.length&&!['complete','closed'].includes(room.status)&&!history.some(hand=>hand.handNumber===room.handNumber)){
    const totals={player1:0,player2:0};live.forEach(entry=>{totals[entry.player]=(totals[entry.player]||0)+Number(entry.points);});
    const names=room.mode==='2v2'?{player1:'Equipo 1',player2:'Equipo 2'}:{player1:room.players?.player1?.name||'Jugador 1',player2:room.players?.player2?.name||'Jugador 2'};
    history.unshift({handNumber:(room.handNumber||1)+' (en juego)',totals,entries:live,names});
  }
  $('score-details-title').textContent='Historial de manos';
  $('score-session-score').textContent=state.learning?'':sessionScoreText(state.room);
  $('score-details-content').innerHTML=history.length?history.map(summary=>`<section class="score-detail-hand"><h3>Mano ${summary.handNumber}</h3>${['player1','player2'].map(player=>`<section class="score-detail-player"><header><strong>${escapeHtml(summary.names[player])}</strong><b>+${summary.totals[player]||0} puntos</b></header>${(summary.entries||[]).filter(entry=>entry.player===player).map(entry=>`<p><span>${Number(entry.points)<0?'−'+Math.abs(entry.points):'+'+entry.points}</span>${escapeHtml(entry.detail)}</p>`).join('')||'<p>No sumó puntos en esta mano.</p>'}</section>`).join('')}</section>`).join(''):'<p class="score-details-empty">Todavía no terminó ninguna mano.</p>';
}

async function writeRoom(changes) {
  if(changes.scores)changes={...changes,scores:capScores(state.room,changes.scores)};
  if(changes.scores&&!changes.lastHandScore){
    const bet=state.room.pendingBet;
    const label=bet?({envido:bet.called==='real'?'Real envido':bet.called==='falta'?'Falta envido':'Envido',flor:'Flor',truco:Number(bet.stake)===3?'Retruco':Number(bet.stake)===4?'Vale cuatro':'Truco'}[bet.type]||''):'';
    const detail=(label?label+' · ':'')+(changes.feed?.[0]?.text||'Puntos de la mano.');
    const entries=scoringEntries(state.room,changes.scores,detail);
    changes={...changes,handScoreEntries:entries};
    if(changes.status==='complete')changes={...changes,lastHandScore:buildHandSummary(state.room,changes.scores,detail),handScoreEntries:[]};
  }
  if(changes.lastHandScore)changes={...changes,handScoreHistory:handScoreHistory(state.room,changes.lastHandScore)};
  const fb=state.firebase; const updates={};
  const newBet=changes.pendingBet;
  const callLabel=newBet?.caller===state.playerId&&!newBet.revealMode
    ?(newBet.type==='envido'?({envido:'envido',real:'real envido',falta:'falta envido'}[newBet.called]||'envido'):newBet.type==='truco'?({2:'truco',3:'retruco',4:'vale cuatro'}[newBet.stake]||'truco'):null):null;
  const notice=makeCallNotice(callLabel?`${state.room.players[state.playerId].name} dice ${callLabel}.`:changes.feed?.[0]?.text,newBet);
  if(notice)changes={...changes,callNotice:notice};
  for(const [key,value] of Object.entries(changes)) updates[`rooms/${state.roomCode}/public/${key}`]=value;
  await fb.update(fb.ref(fb.db),updates);
}
async function addPoints(playerId,points,description) {
  const scores={...state.room.scores}; scores[playerId]=(scores[playerId]||0)+Math.max(0,Number(points)||0);
  const won=scores[playerId]>=targetPoints(state.room);
  await writeRoom({scores,status:won?'complete':'started',feed:topFeed(state.room,`${state.room.players[playerId].name} ${description} (+${points}).`)});
}
function canCallFirstRoundEnvido(room,player,hand){
  if(!room||room.practiceRules?.envido===false||room.status!=='started'||!['player1','player2'].includes(player)||room.resolvingTrick||room.pendingNextHand||Number(room.trickNo||1)!==1)return false;
  // Once a truco is accepted (raising it also accepts it) the envido is gone; an unanswered truco still allows it.
  if(Number(room.trucoLevel||1)>1)return false;
  if(room.envidoClosed||Object.keys(room.flors||{}).length>0||room.pendingBet?.type==='flor'||room.florSettled||Number(room.playedCount||0)>=2||(room.trickCards||[]).some(item=>item.playerId===player))return false;
  return !!hand?.length&&!room.flors?.[player]&&!room.flors?.[otherPlayer(player)]&&!roomHasFlor(room,hand);
}

async function callBet(kind) {
  if(state.room?.managedCredits)return creditCommand({kind:'call',value:kind});
  if(liveActionsBlocked())return;
  if(state.localGame){localCallAction(kind);return;}
  const room=state.room, caller=state.playerId, other=caller==='player1'?'player2':'player1', pending=room.pendingBet;
  const overTruco=pending?.type==='truco'&&pending.responder===caller;
  const isEnvido=['envido','real','falta'].includes(kind);
  if(!room||(pending&&!overTruco)||room.status!=='started'||room.resolvingTrick||room.pendingNextHand||!state.hand.length)return;
  const played=Number(room.playedCount)||0;
  if(kind==='envido'||kind==='real'||kind==='falta'){
    if(!canCallFirstRoundEnvido(room,caller,state.hand)){toast('Cantá envido antes de tirar.');return;}
    if(roomHasFlor(room,state.hand)){toast('Tenés flor. Cantá flor.');return;}
    if(room.flors?.[other]){toast('Hay flor. No hay envido.');return;}
    const base=pending?.type==='envido'?(pending.stake||0):0;
    const stake=envidoBetPoints(room,kind,base);
    await writeRoom({pendingBet:{type:'envido',caller,responder:other,stake,accepted:base,first:!pending,called:kind,calls:[kind],reveals:{},suspendedBet:overTruco?pending:null},feed:topFeed(room,`${room.players[caller].name} canta ${kind==='real'?'real envido':kind==='falta'?'falta envido':'envido'}.`)});
    return;
  }
  if(kind==='truco'||kind==='retruco'||kind==='vale4'){
    const current=Number(room.trucoLevel)||1;
    const wanted={truco:2,retruco:3,vale4:4}[kind];
    if(pending||wanted!==current+1||current>=4||(current>1&&room.lastTrucoCaller===caller)){toast('Ese canto no está disponible.');return;}
    await writeRoom({pendingBet:{type:'truco',caller,responder:other,stake:wanted},lastTrucoCaller:caller,feed:topFeed(room,`${room.players[caller].name} canta ${kind==='vale4'?'vale cuatro':kind}.`)});
  }
}
function declinedTrucoChanges(room,player){
  const bet=room.pendingBet,points=Math.max(1,Number(bet.stake||2)-1);
  const message=(room.players?.[player]?.name||'El jugador')+' no quiere. '+(room.players?.[bet.caller]?.name||'El rival')+' suma '+points+'.';
  return {turn:null,turnClock:null,pendingBet:null,envidoClosed:true,
    pendingNextHand:{id:'declined:'+crypto.randomUUID(),winner:bet.caller,foldPoints:points,message,endsAt:gameTime()+(state.learning?3000:NEXT_HAND_PAUSE_MS)},
    callNotice:makeCallNotice((room.players?.[player]?.name||'El jugador')+' no quiere.'),
    feed:topFeed(room,message)};
}
function scheduleLocalNextHand(room){
  const pending=room.pendingNextHand;
  if(!pending)return;
  clearTimeout(state.resolutionTimer);state.resolutionTimerKey=pending.id;
  if(state.learning)pending.endsAt=gameTime()+PRACTICE_PAUSE_MS;
  state.resolutionTimer=scheduleLocalTransition(room,()=>{
    if(!state.localGame||state.room!==room||room.pendingNextHand?.id!==pending.id)return;
    room.pendingNextHand=null;state.resolutionTimer=null;state.resolutionTimerKey=null;
    localFinishHand(pending.winner,pending.foldPoints,pending.id.startsWith('fold:')?'fold':pending.id.startsWith('envido:')?'falta':pending.id.startsWith('flor:')?'flor':'declined');
  },Math.max(0,pending.endsAt-gameTime()));
}

// Declining an envido pays what was accepted before (1 if nothing).
// Raises never go down: any number of envidos, then any number of real envidos, then the falta (nothing after it).
// When the leader needs a single point, only the falta envido is offered; when they need two, only the
// envido, and it is answered with quiero or no quiero (no raises).
function envidoRaiseKinds(bet,room=state.room){
  if(bet?.type!=='envido'||bet.revealMode)return [];
  const calls=bet.calls?.length?bet.calls:[bet.called||'envido'];
  if(calls.includes('falta'))return [];
  if(room&&faltanParaGanar(room)===1)return ['falta'];
  if(room&&faltanParaGanar(room)===2)return [];
  return calls.includes('real')?['real','falta']:['envido','real','falta'];
}
// The envido calls offered to start one: all three; only the falta when the leader needs a single point;
// only the envido when they need two.
function envidoCallKinds(room=state.room){const left=room&&faltanParaGanar(room);return left===1?['falta']:left===2?['envido']:['envido','real','falta'];}
function envidoCallButtons(room,short=false){
  const labels=short?{envido:'ENVIDO',real:'REAL',falta:'FALTA'}:{envido:'ENVIDO',real:'REAL ENVIDO',falta:'FALTA ENVIDO'};
  return envidoCallKinds(room).map(kind=>'<button class="pass-button" data-action="'+kind+'"><strong>'+labels[kind]+'</strong></button>').join('');
}
function canRaiseEnvido(bet){return envidoRaiseKinds(bet).length>0;}
function envidoRaiseButtons(bet){
  const labels={envido:'ENVIDO',real:'REAL ENVIDO',falta:'FALTA ENVIDO'};
  return envidoRaiseKinds(bet).map(kind=>'<button class="pass-button" data-action="raise-'+kind+'"><strong>'+labels[kind]+'</strong></button>').join('');
}

async function answerBet(answer) {
  if(state.room?.managedCredits)return creditCommand({kind:'call',value:answer});
  if(liveActionsBlocked())return;
  if(state.room?.turnClock?.key===turnClockKey()&&turnClockRemaining(state.room.turnClock).expired){renderTurnTimer();return;}
  const bet=state.room?.pendingBet;if(!bet||bet.responder!==state.playerId)return;
  if(bet.type==='envido'&&roomHasFlor(state.room,state.hand)){toast('Tenés flor. Cantá flor.');return;}
  if(bet.type==='flor'&&!florAnswers(bet,roomHasFlor(state.room,state.hand)).some(([action])=>action===answer))return;
  if(bet.type==='flor' && bet.single && answer==='yes'){ await callFlor(); return; }
  if(answer==='raise'){
    if(bet.type==='truco'){
      const raised=Number(bet.stake)===2?'retruco':'vale4',value=raised==='retruco'?3:4;
      await writeRoom({trucoLevel:Number(bet.stake),pendingBet:{...bet,caller:state.playerId,responder:bet.caller,stake:value},lastTrucoCaller:state.playerId,feed:topFeed(state.room,`${state.room.players[state.playerId].name} canta ${raised==='vale4'?'vale cuatro':raised}.`)});return;
    }
  }
  if(answer.startsWith('raise-')&&bet.type==='envido'){
    const kind=answer.slice(6);if(!envidoRaiseKinds(bet).includes(kind))return;
    const stake=envidoBetPoints(state.room,kind,bet.stake);
    await writeRoom({pendingBet:{...bet,caller:state.playerId,responder:bet.caller,accepted:bet.stake,stake,called:kind,calls:[...(bet.calls||[bet.called||'envido']),kind],reveals:{}},feed:topFeed(state.room,`${state.room.players[state.playerId].name} canta ${kind==='falta'?'falta envido':kind==='real'?'real envido':'envido'}.`)});return;
  }
  if(bet.type==='flor'&&(answer==='raise-conflor'||answer==='raise-faltaflor')){
    const kind=answer==='raise-faltaflor'?'falta':'conflor',stake=florBetPoints(state.room,kind);
    await writeRoom({flors:{...state.room.flors,[state.playerId]:florValue(state.hand,state.room.muestra)},pendingBet:{...bet,single:false,defended:!bet.single&&bet.called==='flor',caller:state.playerId,responder:bet.caller,accepted:bet.stake,stake,called:kind,calls:[...(bet.calls||[bet.called||'flor']),kind]},feed:topFeed(state.room,`${state.room.players[state.playerId].name} canta ${kind==='falta'?'contra flor al resto':'con flor envido'}.`)});return;
  }
  if(answer==='no'){
    if(bet.type==='truco'){await writeRoom(declinedTrucoChanges(state.room,state.playerId));return;}
    const points=bet.type==='truco'?Math.max(1,(bet.stake||2)-1):bet.type==='flor'?declinedFlorPoints(bet):(bet.accepted||((bet.stake>1)?1:0)||1);
    const scores={...state.room.scores};scores[bet.caller]=(scores[bet.caller]||0)+points;
    const status=scores[bet.caller]>=targetPoints(state.room)&&!state.room.envidoAudit?'complete':'started';
    const msg=`${state.room.players[bet.responder].name} ${bet.type==='flor'&&bet.single?'responde: tiene':'no quiere'}. ${state.room.players[bet.caller].name} suma ${points}.`;
    await writeRoom({scores,status,...(bet.type==='flor'?{florSettled:true}:{}),pendingBet:status==='complete'?null:(bet.suspendedBet||null),envidoClosed:true,pendingNextHand:null,feed:topFeed(state.room,msg)});
    return;
  }
  if(bet.type==='envido'){
    await writeRoom({pendingBet:{...bet,reveals:{},revealMode:true,revealTurn:state.room.mano},feed:topFeed(state.room,`${state.room.players[state.playerId].name} quiere el envido. Declara primero ${state.room.players[state.room.mano].name}.`)});return;
  }
  if(bet.type==='flor'){
    const flowers=state.room.flors||{},winner=flowers.player1===flowers.player2?(state.room.mano||'player1'):(flowers.player1>flowers.player2?'player1':'player2');
    const scores={...state.room.scores};scores[winner]=(scores[winner]||0)+bet.stake;
    const status=scores[winner]>=targetPoints(state.room)?'complete':'started';
    await writeRoom({scores,florCompared:bet.called==='conflor'||bet.called==='falta',florSettled:true,pendingBet:status==='complete'?null:(bet.suspendedBet||null),envidoClosed:true,feed:topFeed(state.room,`${state.room.players[state.playerId].name} quiere. Flores: ${flowers.player1} a ${flowers.player2}. ${state.room.players[winner].name} suma ${bet.stake}.`),status});return;
  }
  await writeRoom({trucoLevel:bet.stake,pendingBet:null,feed:topFeed(state.room,`${state.room.players[state.playerId].name} dice QUIERO`) });
}
async function revealEnvido(good=false,declaredNumber=null) {
  if(state.room?.managedCredits)return creditCommand({kind:'declare',good,value:Number(declaredNumber??$('envido-picker').dataset.value)});
  if(liveActionsBlocked())return;
  if(state.learning?.paused)return;
  if(state.room?.turnClock?.key===turnClockKey()&&turnClockRemaining(state.room.turnClock).expired){renderTurnTimer();return;}
  const room=state.room,bet=room?.pendingBet,player=state.playerId;
  if(bet?.type==='flor'&&bet.revealMode&&bet.revealTurn===player&&state.localGame){
    // As with the envido, any number can be said: a wrong one is found when the hand ends and the first who lied loses the flor.
    const first=room.mano,second=otherPlayer(first),number=Number(declaredNumber??($('envido-picker').dataset.value||0));
    if(good&&player!==second){toast('El mano declara primero los puntos de su flor.');return;}
    if(!good&&(!Number.isInteger(number)||number<0||number>47)){toast('Elegí un valor entre 0 y 47.');return;}
    // A flower that does not beat the number the rival said can only answer son buenas.
    if(!good&&player===second&&Number(room.flors?.[player])<=Number(bet.reveals?.[first])){toast('Tu flor no supera la del rival: decí son buenas.');return;}
    if(!good&&player===second&&number<=Number(bet.reveals?.[first])){toast('No superás la flor del rival: decí son buenas.');return;}
    const reveals={...(bet.reveals||{})};if(!good)reveals[player]=number;
    const text=good?`${room.players[player].name}: son buenas.`:`${room.players[player].name} canta ${number} de flor.`;
    queueLearningAction(good?'good':'declare',bet);localFeed(text);const notice=makeCallNotice(text);if(notice)room.callNotice=notice;
    if(player===first){room.pendingBet={...bet,reveals,revealTurn:second};renderGame();return;}
    room.pendingBet={...bet,reveals};localResolveFlor(room.pendingBet,good||number<=Number(reveals[first])?first:second);renderGame();return;
  }
  if(bet?.type!=='envido'||!bet.revealMode||bet.revealTurn!==player)return;
  const first=room.mano,second=otherPlayer(first),number=Number(declaredNumber??($('envido-picker').dataset.value||0));
  if(good&&player!==second)return;
  if(!good&&(!Number.isInteger(number)||number<0||number>37||(player===second&&number<=Number(bet.reveals?.[first])))){toast('Para cantar tenés que superar los tantos del rival. Si no, decí son buenas.');return;}
  const reveals={...(bet.reveals||{})};if(!good)reveals[player]=number;
  let changes;
  if(player===first){changes={pendingBet:{...bet,reveals,revealTurn:second},feed:topFeed(room,`${room.players[player].name} canta ${number} ${number===1?'tanto':'tantos'}.`)};}
  else{
    const winner=good?first:second;
    changes={pendingBet:bet.suspendedBet||null,envidoClosed:true,envidoAudit:{reveals,declarationOrder:[first,second].filter(p=>reveals[p]!=null),winner,stake:bet.stake,called:bet.called||'envido',calls:bet.calls||[bet.called||'envido'],handNumber:room.handNumber},feed:topFeed(room,good?`${room.players[player].name}: son buenas.`:`${room.players[player].name} canta ${number} son mejores.`)};
  }
  // An envido (falta envido included) whose points reach the target: the hand stops. The last call stays
  // 3 seconds and then the cards are shown: the points go to the winner, or to the rival if they lied.
  // A falta envido won by the side that is behind does not end the match, so the hand goes on.
  const decides=player===second&&(Number(room.scores?.[changes.envidoAudit?.winner])||0)+(Number(bet.stake)||0)>=targetPoints(room);
  if(decides){changes={...changes,pendingBet:null,turn:null,turnClock:null,pendingNextHand:{id:'envido:'+crypto.randomUUID(),winner:changes.envidoAudit.winner,foldPoints:0,endsAt:gameTime()+(state.learning?3000:NEXT_HAND_PAUSE_MS),message:'Se verifican los tantos del envido.'}};}
  if(state.localGame){queueLearningAction(good?'good':'declare',bet);const notice=makeCallNotice(changes.feed?.[0]?.text);if(notice)changes.callNotice=notice;Object.assign(room,changes);renderGame();if(decides)scheduleLocalNextHand(room);}else await writeRoom(changes);
}
// The declared flowers: the first who said wrong points loses the flor to the rival; otherwise the best declared wins.
function florAuditResult(room,originals){
  const audit=room.florAudit;if(!audit)return {liars:[],winner:null,truth:{}};
  const truth=Object.fromEntries(audit.order.map(p=>[p,originals?.[p]?.length===3?florValue(originals[p],room.muestra):Number(room.flors?.[p])]));
  const liars=audit.order.filter(p=>audit.reveals?.[p]!=null&&Number(audit.reveals[p])!==Number(truth[p]));
  return {liars,truth,winner:liars.length?otherPlayer(liars[0]):audit.winner};
}
function settleSingleFlor(room,scores,originals=null) {
  const flowers=Object.keys(room.flors||{});
  if(room.florAudit&&!room.florAudit.settled){const {winner}=florAuditResult(room,originals||state.localOriginalHands||{});return winner?{...scores,[winner]:(Number(scores[winner])||0)+Number(room.florAudit.stake||3)}:scores;}
  if(room.florSettled)return scores;
  if(flowers.length===2&&room.florDeferred){
    const player=Number(room.flors.player1)===Number(room.flors.player2)?room.mano:Number(room.flors.player1)>Number(room.flors.player2)?'player1':'player2';
    return {...scores,[player]:(Number(scores[player])||0)+Number(room.florDeferred)};
  }
  if(flowers.length!==1)return scores;
  const player=flowers[0];return {...scores,[player]:(Number(scores[player])||0)+3};
}
function envidoAuditResult(room,truth){
  const audit=room.envidoAudit;
  if(!audit)return {liars:[],winner:null};
  const order=audit.declarationOrder||[room.mano||'player1',otherPlayer(room.mano||'player1')];
  const liars=order.filter(player=>audit.reveals?.[player]!=null&&Number(audit.reveals[player])!==Number(truth[player]));
  const declaredWinner=audit.reveals?.player1!=null&&audit.reveals.player1===audit.reveals.player2?room.mano:audit.winner;
  return {liars,winner:liars.length?otherPlayer(liars[0]):declaredWinner};
}
function auditEnvidoScores(room,scores,truth){
  if(!room.envidoAudit)return scores;
  const {winner}=envidoAuditResult(room,truth),result={...scores};
  if(winner)result[winner]=(result[winner]||0)+Number(room.envidoAudit.stake);
  return result;
}
function settleAuditedHand(room,scores,truth,winner,points){
  const result=auditEnvidoScores(room,scores,truth),audit=envidoAuditResult(room,truth);
  const handWinner=audit.liars.length?audit.winner:winner;
  const handPoints=audit.liars.length?(Number(points)||Number(room.trucoLevel)||1):Number(points)||0;
  if(handWinner&&handPoints)result[handWinner]=(Number(result[handWinner])||0)+handPoints;
  return result;
}
async function verifyEnvido(scores,winner=null,points=0){
  if(!state.room.envidoAudit)return settleAuditedHand(state.room,scores,{},winner,points);
  const fb=state.firebase,snapshot=await fb.get(fb.ref(fb.db,`hands/${state.roomCode}/${state.room.table.uid}/envidoTruth`));
  if(!snapshot.exists())throw new Error('Faltan las cartas originales para verificar el envido.');
  const truth=snapshot.val(),result=settleAuditedHand(state.room,scores,truth,winner,points);
  state.verifiedEnvido={code:state.roomCode,handNumber:state.room.handNumber,truth};
  return result;
}
async function callFlor() {
  if(state.room?.managedCredits)return creditCommand({kind:'call',value:'flor'});
  if(liveActionsBlocked())return;
  const room=state.room,player=state.playerId;if(!room||state.hand.length!==3||room.flors?.[player]!=null||!roomHasFlor(room,state.hand)){toast('No tenés flor.');return;}
  const flors={...(room.flors||{}),[player]:florValue(state.hand,room.muestra)};
  const other=player==='player1'?'player2':'player1';
  const suspendedBet=room.pendingBet?.type==='truco'?room.pendingBet:(room.pendingBet?.suspendedBet||null);
  if(room.pendingBet?.type==='envido'&&room.pendingBet.responder===player&&!flors[other]){
    await writeRoom({flors,envidoClosed:true,florSettled:true,pendingBet:(Number(room.scores?.[player])||0)+3>=targetPoints(room)?null:suspendedBet,
      status:(Number(room.scores?.[player])||0)+3>=targetPoints(room)?'complete':'started',
      scores:capScores(room,{...room.scores,[player]:(Number(room.scores?.[player])||0)+3}),
      feed:topFeed(room,`${room.players[player].name} canta flor. Suma 3 puntos; se cancela el envido.`)});
    return;
  }
  if(flors[other]){
    await writeRoom({flors,envidoClosed:true,pendingBet:{type:'flor',caller:player,responder:other,stake:3,accepted:0,called:'flor',suspendedBet},feed:topFeed(room,`${room.players[player].name} también canta flor. ¿La mía?`)});
  }else{
    await writeRoom({flors,envidoClosed:true,pendingBet:{type:'flor',single:true,caller:player,responder:other,stake:3,accepted:0,called:'flor',suspendedBet},feed:topFeed(room,`${room.players[player].name} canta flor. El rival debe responder si tiene flor.`)});
  }
}
function settleHand(tricks,room){
  if(tricks.length<2)return null;
  const first=tricks[0].winner,second=tricks[1].winner;
  if(first&&(!second||first===second))return first;
  if(!first&&second)return second;
  if(tricks.length<3)return null;
  return tricks[2].winner||first||room.mano||'player1';
}
async function nextHand(winner, scores, handNumber, message, envidoVerified=false) {
  if(!envidoVerified){scores=await verifyEnvido(scores);scores=settleSingleFlor(state.room,scores);}
  scores=capScores(state.room,scores);
  const summary=state.room.endReveal?.summary||buildHandSummary(state.room,scores,message);
  const deck=shuffleDeck(),p1=state.room.players.player1,p2=state.room.players.player2,muestra=deck[6];
  const mano=otherPlayer(state.room.mano||'player1'),dealer=otherPlayer(mano);
  const patches={};
  patches[`rooms/${state.roomCode}/public/lastHandScore`]=summary;
  patches[`rooms/${state.roomCode}/public/handScoreHistory`]=handScoreHistory(state.room,summary);
  patches[`rooms/${state.roomCode}/public/handScoreEntries`]=[];
  patches[`hands/${state.roomCode}/${p1.uid}/hand`]=deck.slice(0,3);patches[`hands/${state.roomCode}/${p2.uid}/hand`]=deck.slice(3,6);
  patches[`hands/${state.roomCode}/${p1.uid}/handNumber`]=handNumber+1;
  patches[`hands/${state.roomCode}/${p2.uid}/handNumber`]=handNumber+1;
  patches[`hands/${state.roomCode}/${state.room.table.uid}/envidoTruth`]={player1:handEnvido(deck.slice(0,3),muestra),player2:handEnvido(deck.slice(3,6),muestra)};
  patches[`hands/${state.roomCode}/${state.room.table.uid}/originalHands`]={player1:deck.slice(0,3),player2:deck.slice(3,6)};
  patches[`rooms/${state.roomCode}/public/endReveal`]=null;
  patches[`rooms/${state.roomCode}/public/status`]=Math.max(...Object.values(scores))>=targetPoints(state.room)?'complete':'started';
  patches[`rooms/${state.roomCode}/public/scores`]=scores;patches[`rooms/${state.roomCode}/public/handNumber`]=handNumber+1;
  patches[`rooms/${state.roomCode}/public/trickNo`]=1;patches[`rooms/${state.roomCode}/public/trickCards`]=[];patches[`rooms/${state.roomCode}/public/tricks`]=[];
  patches[`rooms/${state.roomCode}/public/deckCount`]=33;patches[`rooms/${state.roomCode}/public/muestra`]=muestra;
  patches[`rooms/${state.roomCode}/public/handCounts`]={player1:3,player2:3};
  patches[`rooms/${state.roomCode}/public/handClaims`]={player1:3,player2:3};
  patches[`rooms/${state.roomCode}/public/turn`]=mano;patches[`rooms/${state.roomCode}/public/mano`]=mano;patches[`rooms/${state.roomCode}/public/dealer`]=dealer;
  patches[`rooms/${state.roomCode}/public/envidoAudit`]=null;
  patches[`rooms/${state.roomCode}/public/trucoLevel`]=1;patches[`rooms/${state.roomCode}/public/pendingBet`]=null;
  patches[`rooms/${state.roomCode}/public/lastTrucoCaller`]=null;
  patches[`rooms/${state.roomCode}/public/florCompared`]=false;patches[`rooms/${state.roomCode}/public/florSettled`]=false;patches[`rooms/${state.roomCode}/public/flors`]={};patches[`rooms/${state.roomCode}/public/envidoClosed`]=false;patches[`rooms/${state.roomCode}/public/playedCount`]=0;
  patches[`rooms/${state.roomCode}/public/resolutionEndsAt`]=null;
  patches[`rooms/${state.roomCode}/public/resolvingTrick`]=false;patches[`rooms/${state.roomCode}/public/resolutionId`]=null;patches[`rooms/${state.roomCode}/public/resolvedWinner`]=null;patches[`rooms/${state.roomCode}/public/resolvedTrickWinner`]=null;patches[`rooms/${state.roomCode}/public/handComplete`]=false;patches[`rooms/${state.roomCode}/public/pendingNextHand`]=null;
  patches[`rooms/${state.roomCode}/public/feed`]=[{text:`${message} Se reparte la siguiente mano.`,time:Date.now()},...(state.room.feed||[]).slice(0,6)];
  await state.firebase.update(state.firebase.ref(state.firebase.db),patches);
}

function envidoEvidenceCards(hand,muestra){
  if(!hand?.length)return [];
  const options=hand.map(card=>({cards:[card],value:envidoValue(card,muestra)}));
  for(let a=0;a<hand.length;a++)for(let b=a+1;b<hand.length;b++){
    const x=hand[a],y=hand[b],px=pieceOrder(x,muestra),py=pieceOrder(y,muestra);
    if(px||py)options.push({cards:[x,y],value:envidoValue(x,muestra)+envidoValue(y,muestra)});
    else if(x.suit===y.suit)options.push({cards:[x,y],value:20+envidoValue(x,muestra)+envidoValue(y,muestra)});
  }
  return options.find(option=>option.value===handEnvido(hand,muestra))?.cards||hand;
}
function buildEndEvidence(room,originals){
  const groups=[];
  const flowers=Object.keys(room.flors||{});
  const florWinner=room.flors?.[room.florWinner]!=null?room.florWinner:flowers.length===1?flowers[0]:flowers.length>1?(Number(room.flors.player1)===Number(room.flors.player2)?room.mano:Number(room.flors.player1)>Number(room.flors.player2)?'player1':'player2'):null;
  const florLie=florAuditResult(room,originals);
  if(florLie.liars.length){
    const liar=florLie.liars[0],cards=originals[liar]||[];
    if(cards.length===3)groups.push({player:liar,label:'Dijo '+room.florAudit.reveals[liar]+' y tenía '+florLie.truth[liar],cards,florLiar:true});
  }else if(florWinner){
    const cards=originals[florWinner]||[];
    if(cards.length===3)groups.push({player:florWinner,label:room.florCompared||room.florDeferred?'Flor · '+florValue(cards,room.muestra)+' tantos':'Flor',cards});
  }
  const audit=room.envidoAudit;
  if(audit){
    const truth={player1:handEnvido(originals.player1||[],room.muestra),player2:handEnvido(originals.player2||[],room.muestra)};
    const {liars,winner}=envidoAuditResult(room,truth);
    for(const player of liars.length?liars:[winner]){
      if(originals[player]?.length!==3)continue;
      const declared=audit.reveals?.[player];
      const label=liars.includes(player)?`Dijo mal los puntos: dijo ${declared} y tenía ${truth[player]}`:`Envido · ${truth[player]} ${truth[player]===1?'tanto':'tantos'}`;
      groups.push({player,label,cards:envidoEvidenceCards(originals[player],room.muestra),envidoAward:{player:winner,points:Math.min(Number(audit.stake),Math.max(0,targetPoints(room)-Number(room.scores?.[winner]||0))),liars,penalty:liars.length?((room.players?.[liars[0]]?.name||'El jugador')+' dijo mal los puntos'+(liars.length>1?' primero':'')+': dijo '+audit.reveals?.[liars[0]]+' y tenía '+truth[liars[0]]+'.'):''}});
    }
  }
  return groups;
}
async function finishLiveHand(winner,scores,message){
  scores=capScores(state.room,scores);
  const current=state.room;
  const snapshot=await state.firebase.get(state.firebase.ref(state.firebase.db,`hands/${state.roomCode}/${current.table.uid}/originalHands`));
  const auditResult=envidoAuditResult(current,verifiedHandTruth(current)||{});
  if(auditResult.liars.length)message=`${current.players[auditResult.liars[0]].name} declaró mal${auditResult.liars.length>1?' primero':''}. ${current.players[auditResult.winner].name} gana el envido y la mano.`;
  const groups=buildEndEvidence(current,snapshot.val()||{});
  const summary=current.lastHandScore?.handNumber===current.handNumber&&current.status==='complete'?current.lastHandScore:buildHandSummary(current,scores,message);
  const terminal=Math.max(...Object.values(scores))>=targetPoints(current);
  if(groups.length){
    await writeRoom({status:'revealing',scores,lastHandScore:summary,handScoreEntries:[],turn:null,pendingBet:null,pendingNextHand:null,trickCards:[],resolvingTrick:false,resolutionId:null,handComplete:false,
      endReveal:{id:crypto.randomUUID(),endsAt:gameTime()+REVEAL_PAUSE_MS,handNumber:current.handNumber,winner:winner||current.mano,scores,message,summary,terminal,groups},feed:topFeed(current,message)});
  }else if(terminal){
    await writeRoom({scores,lastHandScore:summary,handScoreEntries:[],envidoAudit:null,status:'complete',trickCards:[],resolvingTrick:false,resolutionId:null,resolvedWinner:null,resolvedTrickWinner:null,handComplete:false,pendingNextHand:null,endReveal:{done:true},feed:topFeed(current,message)});
  }else await nextHand(winner,scores,current.handNumber||1,message,true);
}
function renderEndEvidence(room,sharedTable){
  const el=$('end-hand-reveal'),active=room.status==='revealing'&&!!room.endReveal;
  el.classList.toggle('hidden',!active||!sharedTable);
  if(!active||!sharedTable){el.innerHTML='';return;}
  const award=room.endReveal.groups.find(group=>group.envidoAward)?.envidoAward;
  const incorrect=!!award?.liars?.length;
  const penalty=award?.penalty&&!incorrect?`<div class="end-evidence-penalty">${award.penalty.split(/\n|\. (?=[^ ]+ gana)/).map(text=>`<p>${escapeHtml(text)}</p>`).join('')}</div>`:'';
  el.classList.toggle('multiple-evidence',room.endReveal.groups.length>1);
  // Only the cards with each one's tantos (no "X puntos para …" line above them).
  el.innerHTML=penalty+room.endReveal.groups.map(group=>`<section class="end-reveal-group"><h3>${escapeHtml((room.players[group.player]?.name||'Jugador')+(group.florLiar?' dijo mal los puntos de la flor':award?.liars?.includes(group.player)&&!group.florLiar?' dijo mal los puntos':''))}<span>${escapeHtml(!group.florLiar&&award?.liars?.includes(group.player)?group.label.replace(/^Dijo mal los puntos: d/,'D'):group.label)}</span></h3><div class="end-reveal-cards">${group.cards.map(card=>`<div class="end-reveal-card sprite-card" style="${cardImageStyle(card)}" role="img" aria-label="${cardAccessibleName(card)}"></div>`).join('')}</div></section>`).join('');
}

function scheduleTableResolution() {
  const room=state.room;
  if(!room||!isCoordinator()||liveActionsBlocked())return;
  const isReveal=room.status==='revealing'&&!!room.endReveal;
  const isTrick=room.resolvingTrick&&room.trickCards?.length===2;
  const isRedeal=!!room.pendingNextHand;
  if(!isTrick&&!isRedeal&&!isReveal){state.resolutionTimerKey=null;clearTimeout(state.resolutionTimer);state.resolutionTimer=null;return;}
  const key=isReveal?`reveal:${room.endReveal.id}`:isTrick?`trick:${room.resolutionId}`:`redeal:${room.pendingNextHand.id}`;
  const pause=roundPauseInfo(room),delay=Math.max(0,(pause?.endsAt||gameTime()+(isReveal?5000:3000))-gameTime());
  if(state.resolutionTimerKey===key)return;
  clearTimeout(state.resolutionTimer);state.resolutionTimerKey=key;
  state.resolutionTimer=setTimeout(async()=>{
    try{
      const current=state.room;
      if(isReveal&&current?.status==='revealing'&&current.endReveal?.id===room.endReveal.id){
        const result=current.endReveal;
        if(result.terminal)await writeRoom({status:'complete',envidoAudit:null});
        else await nextHand(result.winner,result.scores,result.handNumber,result.message,true);
      }else if(isTrick&&current?.resolvingTrick&&current.resolutionId===room.resolutionId){
        const winner=current.resolvedWinner, trickWinner=current.resolvedTrickWinner;
        if(current.handComplete&&winner){
          let scores={...current.scores};const points=Number(current.trucoLevel)||1;
          const florists=Object.keys(current.flors||{});
          scores=settleSingleFlor(current,scores);
          scores=await verifyEnvido(scores,winner,points);
          const msg=`${current.players[winner].name} gana la mano y suma ${points} ${points===1?'tanto':'tantos'}.${florists.length===1&&!current.florSettled?' Además cobra 3 por la flor.':''}`;
          await finishLiveHand(winner,scores,msg);
        }else{
          await writeRoom({trickCards:[],resolvingTrick:false,resolutionId:null,resolutionEndsAt:null,resolvedWinner:null,resolvedTrickWinner:null,handComplete:false,trickNo:(Number(current.trickNo)||1)+1,turn:trickWinner||current.mano||'player1',feed:topFeed(current,trickWinner?`${current.players[trickWinner].name} gana la ronda.`:'Ronda parda. Sigue la mano.')});
        }
      }else if(isRedeal&&state.room?.pendingNextHand?.id===room.pendingNextHand.id){
        const pending=state.room.pendingNextHand;
        if(state.room.status!=='complete'){
          let scores=await verifyEnvido(state.room.scores||{},pending.winner,pending.foldPoints||0);
          scores=settleSingleFlor(state.room,scores);
          await finishLiveHand(pending.winner,scores,pending.message||'La mano terminó.');
        }
        else await writeRoom({pendingNextHand:null});
      }
    }catch(error){console.error(error);toast(firebaseError(error));}
    finally{if(state.resolutionTimerKey===key){state.resolutionTimer=null;state.resolutionTimerKey=null;}}
  },delay);
}
async function recoverLegacyTrick(room) {
  const key=`${state.roomCode}:${room.handNumber||1}:${room.trickNo||1}`;
  if(state.legacyRepairKey===key)return;
  state.legacyRepairKey=key;
  try{
    const tricks=Array.isArray(room.tricks)?room.tricks:[],wins={player1:0,player2:0};
    for(const trick of tricks)if(trick.winner)wins[trick.winner]++;
    const handWasOver=wins.player1>=2||wins.player2>=2||(Number(room.trickNo)||1)>3;
    if(handWasOver){
      const winner=await settleHand(tricks,room)||room.mano||'player1';
      await writeRoom({trickCards:[],pendingNextHand:{id:`recovery:${key}`,winner,message:'La mano anterior terminó. Se reparte una nueva.'}});
    }else{
      const previousWinner=tricks.at(-1)?.winner;
      await writeRoom({trickCards:[],turn:previousWinner||room.mano||'player1'});
    }
  }catch(error){console.error(error);state.legacyRepairKey=null;toast(firebaseError(error));}
}
function canFoldHand(room,player){
  if(room?.mode==='2v2')return room.status==='started'&&!!room.players?.[player]&&!room.folded?.[player]&&!room.resolvingTrick&&!room.pendingNextHand;
  return !!room&&['player1','player2'].includes(player)&&room.status==='started'&&!room.resolvingTrick&&!room.pendingNextHand;
}
// An envido or flor still open when a player leaves the hand (mazo or out of time): the rival
// scores what was already accepted (1 if nothing was), or the whole stake while declaring.
// The points go in now, with their own line in the hand history.
function pendingSideAward(room,winner){
  const bet=room.pendingBet;if(!bet||!['envido','flor'].includes(bet.type))return null;
  // Whoever calls an envido and goes to the deck before the answer pays it as if it was accepted and lost.
  const callerLeft=bet.type==='envido'&&!bet.revealMode&&bet.caller&&bet.caller!==winner;
  const points=bet.revealMode||callerLeft?Number(bet.stake)||0:bet.type==='flor'?declinedFlorPoints(bet):Number(bet.accepted)||1;
  if(!points)return null;
  const detail=callerLeft?ptsText(points)+' por '+betCallNames(bet).map(call=>call.toLowerCase()).join(' y ')+' ('+(room.players?.[bet.caller]?.name||'El rival')+' se fue al mazo sin esperar la respuesta)':bet.revealMode?ptsText(points)+' por '+betCallNames(bet).map(call=>call.toLowerCase()).join(' y '):declinedBetExplanation(room,bet);
  return sideScore(room,winner,points,detail,{envidoClosed:true,...(bet.type==='flor'?{florSettled:true}:{})});
}
function sideScore(room,player,points,detail,extra){
  const scores=capScores(room,{...room.scores,[player]:(Number(room.scores?.[player])||0)+points});
  return {...(extra||{}),scores,handScoreEntries:[...(room.handScoreEntries||[]),{player,points:scores[player]-(Number(room.scores?.[player])||0),detail}]};
}
function foldHandChanges(room,loser){
  const winner=otherPlayer(loser);
  // A flower already sung counts even if its holder goes to the deck: it is compared and shown when the hand ends
  // (an unsung one of whoever leaves does not count; an unsung one of whoever stays is sung now, scored and shown,
  // whatever was played or called before). A flor call still open (con flor envido, contra flor al resto) is won by the
  // one who stays, and only their flower is shown. A plain flor against a sung flor is compared as "la mía es flor".
  const open=room.pendingBet,bothFlors=room.flors?.[winner]!=null&&room.flors?.[loser]!=null;
  const compare=open?.type==='flor'&&open.called==='flor'&&!open.revealMode&&bothFlors;
  const extra=compare?{florDeferred:open.stake||3,pendingBet:null,envidoClosed:true}:open?.type==='flor'&&room.flors?.[winner]!=null?{florWinner:winner}:{};
  room={...room,...extra};
  const unopened=Number(room.playedCount||0)===0&&Number(room.trucoLevel||1)===1&&!room.pendingBet&&!room.envidoClosed&&!room.envidoAudit&&!Object.keys(room.flors||{}).length;
  const winnerCards=state.localOriginalHands?.[winner]||[];
  const unsungFlor=winnerCards.length===3&&room.flors?.[winner]==null&&!room.florSettled&&room.practiceRules?.flor!==false&&hasFlor(winnerCards,room.muestra);
  const earlyFlor=unopened&&unsungFlor,lateFlor=!unopened&&unsungFlor;
  // A truco, retruco or vale cuatro still unanswered that the one leaving called (also under an envido) is won by the rival as if accepted.
  const openTruco=room.pendingBet?.type==='truco'?room.pendingBet:room.pendingBet?.suspendedBet?.type==='truco'?room.pendingBet.suspendedBet:null;
  const calledTruco=openTruco&&openTruco.caller===loser?Number(openTruco.stake)||0:0;
  const points=unopened?(earlyFlor?4:2):Math.max(calledTruco,Number(room.trucoLevel)||1);
  const message=(room.players?.[loser]?.name||'El jugador')+' se fue al mazo. '+(room.players?.[winner]?.name||'El rival')+(earlyFlor?' canta FLOR y suma 4 puntos (3 de flor y 1 de la mano).':lateFlor?' canta FLOR y suma '+(points+3)+' puntos (3 de flor y '+points+' de la mano).':unopened?' suma 2 puntos por irse al mazo antes de jugar o cantar.':' gana la mano y suma '+points+' '+(points===1?'tanto.':'tantos.'));
  const bet=room.pendingBet,sideChanges=earlyFlor?{flors:{[winner]:florValue(winnerCards,room.muestra)},florSettled:true,envidoClosed:true}:{};
  // The flower annuls an envido still open; against a flor already sung by the one leaving it wins those points.
  if(lateFlor)Object.assign(sideChanges,(bet?.type==='flor'&&pendingSideAward(room,winner))||sideScore(room,winner,3,'3 puntos por flor'),{flors:{...(room.flors||{}),[winner]:florValue(winnerCards,room.muestra)},florWinner:winner,florSettled:true,envidoClosed:true,...(room.envidoAudit&&!room.envidoAudit.settled?{envidoAudit:null}:{})});
  else if(bet&&['envido','flor'].includes(bet.type))Object.assign(sideChanges,pendingSideAward(room,winner)||{envidoClosed:true});
  const notice={kind:'fold',id:crypto.randomUUID(),from:loser,to:winner,text:(room.players?.[loser]?.name||'El rival')+' se fue al mazo.',spoken:'Me voy al mazo',time:Date.now(),handNumber:room.handNumber||1};
  if(unsungFlor)Object.assign(notice,{kind:'flor',from:winner,to:loser,text:(room.players?.[winner]?.name||'El rival')+' canta FLOR.',spoken:'Flor',selfVerb:'Cantaste'});
  if(calledTruco)sideChanges.trucoLevel=calledTruco;
  return {...extra,...sideChanges,callNotice:notice,turn:null,turnClock:null,pendingBet:null,pendingNextHand:{id:'fold:'+crypto.randomUUID(),winner,foldPoints:points,message,endsAt:gameTime()+(state.learning?3000:NEXT_HAND_PAUSE_MS)},feed:topFeed(room,message)};
}
// Cards leaving the table fly to the deck, turning face down on the way and ending the
// size of the deck. Each card is measured now, so the caller may remove it right after.
function flyCardsToDeck(nodes,stagger=80){
  const deck=$('deck-stack'),target=deck?.getBoundingClientRect();
  if(!target?.width||!nodes.length||matchMedia('(prefers-reduced-motion: reduce)').matches)return false;
  const back=getComputedStyle(deck),duration=700;
  nodes.forEach((source,index)=>{
    const rect=source.getBoundingClientRect(),width=source.offsetWidth||rect.width,height=source.offsetHeight||rect.height;
    if(!rect.width||!width||!height)return;
    const look=getComputedStyle(source),matrix=look.transform==='none'?null:new DOMMatrixReadOnly(look.transform);
    const angle=matrix?Math.atan2(matrix.b,matrix.a)*180/Math.PI:0;
    const flight=document.createElement('div'),front=document.createElement('div'),face=document.createElement('div');
    flight.className='deck-flight';flight.setAttribute('aria-hidden','true');
    front.className='deck-flight-face';face.className='deck-flight-face deck-flight-back';
    for(const prop of ['backgroundImage','backgroundSize','backgroundPosition','backgroundColor','borderRadius','boxShadow'])front.style[prop]=look[prop];
    for(const prop of ['backgroundImage','backgroundSize','backgroundPosition','backgroundColor','borderRadius'])face.style[prop]=back[prop];
    flight.append(front,face);
    Object.assign(flight.style,{left:(rect.left+rect.width/2-width/2)+'px',top:(rect.top+rect.height/2-height/2)+'px',width:width+'px',height:height+'px'});
    document.body.append(flight);
    const dx=target.left+target.width/2-(rect.left+rect.width/2),dy=target.top+target.height/2-(rect.top+rect.height/2);
    const sx=target.width/width,sy=target.height/height;
    const animation=flight.animate([
      {transform:`perspective(900px) translate(0,0) rotate(${angle}deg) rotateY(0deg) scale(1)`},
      {transform:`perspective(900px) translate(${dx*.55}px,${dy*.55}px) rotate(${angle/2}deg) rotateY(90deg) scale(${(1+sx)/2},${(1+sy)/2})`,offset:.5},
      {transform:`perspective(900px) translate(${dx}px,${dy}px) rotate(0deg) rotateY(180deg) scale(${sx},${sy})`}
    ],{duration,delay:index*stagger,easing:'cubic-bezier(.4,0,.2,1)',fill:'both'});
    animation.finished.then(()=>flight.remove(),()=>flight.remove());
  });
  return true;
}
function animateFoldedHand(){
  const room=state.room,notice=room?.callNotice;
  const folding=!!(room?.pendingNextHand?.id?.startsWith('fold:')&&notice?.from===state.playerId&&notice.kind==='fold');
  $('game-view').classList.toggle('folding-hand',folding);
  if(!folding||state.foldAnimationKey===room.pendingNextHand.id)return;
  const cards=[...$('hand').querySelectorAll('.hand-card')],deck=$('deck-stack');
  if(!cards.length||!deck)return;
  state.foldAnimationKey=room.pendingNextHand.id;
  flyCardsToDeck(cards);
}
async function foldHand(){
  if(liveActionsBlocked())return;
  if(state.foldInFlight||state.playActionInFlight||!canFoldHand(state.room,state.playerId))return;
  state.foldInFlight=true;
  try{
    if(state.room?.managedCredits){await creditCommand({kind:'fold'});return;}
    if(state.localGame){
      const room=state.room,changes=foldHandChanges(room,state.playerId),pending=changes.pendingNextHand;
      queueLearningAction('fold');Object.assign(room,changes);
      // Keep the fold notice and the pending hand alive for the full 3-second pause.
      renderGame();
      scheduleLocalNextHand(room);
      return;
    }
    const fb=state.firebase,code=state.roomCode,player=state.playerId,handNumber=state.room.handNumber;
    const result=await fb.runTransaction(fb.ref(fb.db,'rooms/'+code+'/public'),current=>{
      if(current===null)return null;
      if(!canFoldHand(current,player)||current.handNumber!==handNumber||current.players?.[player]?.uid!==state.uid)return;
      return {...current,...foldHandChanges(current,player)};
    },{applyLocally:false});
    if(state.roomCode!==code||state.localGame)return;
    if(result.committed){state.room=result.snapshot.val();renderGame();}
    else{toast('La mano cambió. Volvé a intentar irte al mazo.');}
  }catch(error){console.error('[truco:fold]',error);toast(firebaseError(error));}
  finally{state.foldInFlight=false;renderGame();}
}
function reconcilePendingPlay(){
  const token=state.playActionToken,room=state.room;
  if(!token||token.code!==state.roomCode||!room)return;
  const dealt=room.handNumber!==token.hand;
  const played=room.trickCards?.some(item=>item.playerId===state.playerId&&item.card.id===token.cardId);
  if(dealt||(played&&!state.hand.some(card=>card.id===token.cardId))||room.status==='complete'){
    state.playActionToken=null;state.playActionInFlight=false;state.pendingCardId=null;
  }
}
async function playManagedCard(card){
  if(liveActionsBlocked()||state.liveAction||state.playActionInFlight||state.room.status!=='started'||!state.hand.some(c=>c.id===card.id))return;
  if(state.room.resolvingTrick||state.room.pendingNextHand||state.room.turn!==state.playerId||state.room.pendingBet){shakeTurnBadge();return;}
  if(mustSingFlor(state.room,state.playerId,state.hand)){toast('Tenés flor. Cantá flor antes de tirar una carta.');return;}
  const token={code:state.roomCode,hand:state.room.handNumber,cardId:card.id};
  state.playActionToken=token;state.playActionInFlight=true;state.pendingCardId=card.id;syncLiveControls();
  const origin=state.cardLaunchOrigin;state.cardLaunchOrigin=null;
  // Team tables animate the card once, into its own slot, from where it left the hand.
  if(state.room.mode==='2v2'){const source=$('hand').querySelector('[data-card="'+CSS.escape(card.id)+'"]');state.teamPlayOrigin=source?{cardId:card.id,rect:origin?.cardId===card.id?origin.rect:source.getBoundingClientRect()}:null;}
  else animatePlayedHandCard(card,origin);
  try{await creditCommand({kind:'play',cardId:card.id});}
  catch(error){console.error('[truco:play]',error);if(state.roomCode===token.code){removeCardFlight();void refreshLiveConnection();}}
  finally{if(state.playActionToken===token){state.playActionToken=null;state.playActionInFlight=false;state.pendingCardId=null;}if(state.roomCode===token.code){renderGame();syncLiveControls();}}
}
async function playCard(card) {
  if(state.room?.managedCredits){await playManagedCard(card);return;}
  if(liveActionsBlocked())return;
  syncPrivateHand();
  if(state.room?.turnClock?.key===turnClockKey()&&turnClockRemaining(state.room.turnClock).expired){renderTurnTimer();return;}
  const launchOrigin=state.cardLaunchOrigin;
  state.cardLaunchOrigin=null;
  if (state.localGame) { localPlay(card,launchOrigin); return; }
  if (!state.room || state.room.status!=='started' || !state.hand.some((item)=>item.id===card.id)) return;
  const players=state.room.players||{};
  const other=state.playerId==='player1'?'player2':'player1';
  if (!players[state.playerId] || !players[other]) { toast('Esperando al otro jugador.'); return; }
  const pause=pauseMessage();
  if(pause){renderRoundPauseTimer();shakeTurnBadge();return;}
  if(state.room.pendingBet){shakeTurnBadge();return;}
  if (state.room.turn !== state.playerId) {
    shakeTurnBadge();
    return;
  }
  if (state.playActionInFlight) return;
  state.playActionInFlight=true;state.pendingCardId=card.id;
  syncLiveControls();
  animatePlayedHandCard(card,launchOrigin);
  const fb = state.firebase; const newHand = state.hand.filter((item) => item.id !== card.id);
  const previousTrick = state.room.trickCards || [];
  const played = [...previousTrick.slice(-1), { playerId:state.playerId, name:players[state.playerId].name, card }];
  const patches = {};
  patches[`hands/${state.roomCode}/${state.uid}/hand`] = newHand;
  patches[`hands/${state.roomCode}/${state.uid}/handNumber`] = state.room.handNumber||1;
  const handCounts={...(state.room.handCounts||{}),[state.playerId]:newHand.length};
  patches[`rooms/${state.roomCode}/public/handCounts`]=handCounts;
  patches[`rooms/${state.roomCode}/public/handClaims/${state.playerId}`]=newHand.length;
  if (played.length < 2) {
    patches[`rooms/${state.roomCode}/public/trickCards`] = played;
    patches[`rooms/${state.roomCode}/public/turn`] = other;
    patches[`rooms/${state.roomCode}/public/playedCount`] = (state.room.playedCount||0)+1;
    patches[`rooms/${state.roomCode}/public/envidoClosed`] = state.room.envidoClosed||false;
    patches[`rooms/${state.roomCode}/public/feed`] = topFeed(state.room,`${players[state.playerId].name} jugó ${card.label} ${card.suit}.`);
  } else {
    const muestra=state.room.muestra;
    const a = played[0], b = played[1], winner = cardStrength(a.card,muestra) === cardStrength(b.card,muestra) ? null : cardStrength(a.card,muestra)>cardStrength(b.card,muestra) ? a.playerId : b.playerId;
    const tricks=[...(state.room.tricks||[]),{winner,played}], trickNo=(state.room.trickNo||1);
    const decided=await settleHand(tricks,state.room), ended=!!decided || trickNo>=3;
    const handWinner=ended?(decided||await settleHand(tricks,state.room)):null;
    const resolutionId=`${state.room.handNumber||1}:${trickNo}:${Date.now()}`;
    patches[`rooms/${state.roomCode}/public/trickCards`] = played;
    patches[`rooms/${state.roomCode}/public/tricks`] = tricks;
    patches[`rooms/${state.roomCode}/public/turn`] = null;
    patches[`rooms/${state.roomCode}/public/resolvingTrick`] = true;
    patches[`rooms/${state.roomCode}/public/resolutionEndsAt`] = gameTime()+3000;
    patches[`rooms/${state.roomCode}/public/resolutionId`] = resolutionId;
    patches[`rooms/${state.roomCode}/public/resolvedTrickWinner`] = winner;
    patches[`rooms/${state.roomCode}/public/resolvedWinner`] = handWinner;
    patches[`rooms/${state.roomCode}/public/handComplete`] = ended;
    patches[`rooms/${state.roomCode}/public/playedCount`] = (state.room.playedCount||0)+1;
    patches[`rooms/${state.roomCode}/public/feed`] = topFeed(state.room,winner?`${state.room.players[winner].name} gana la ronda.`:'Ronda parda.');
  }
  try{
    if(state.room?.managedCredits){await creditCommand({kind:'play',cardId:card.id});return;}await fb.update(fb.ref(fb.db), patches);}catch(error){removeCardFlight();console.error(error);toast(firebaseError(error));}finally{state.playActionInFlight=false;state.pendingCardId=null;renderGame();syncLiveControls();}
}
function cardImage(card){
  const rank=Number(card.rank);
  const suitGroups={'♦':0,'♥':3,'♠':6,'♣':9};
  const index=rank-1,group=Math.floor(index/4),column=index%4;
  const file=(suitGroups[card.suit]??6)+group+1;
  const imageUrl=new URL(`./assets/cards/${file}.jpg`,document.baseURI).href;
  return {image:`url('${imageUrl}')`,position:`${column/3*100}% 0%`};
}
function cardImageStyle(card){
  const {image,position}=cardImage(card);
  return `--sprite-image:${image};--sprite-position:${position}`;
}
function cardAccessibleName(card) {
  const suits={'♠':'espadas','♥':'copas','♦':'oros','♣':'bastos'};
  return `${card.label} de ${suits[card.suit]||card.suit}`;
}

function handOrderKey(){return `truco-hand-order:${state.roomCode||'local'}:${state.playerId||'player1'}`;}
function orderedHand(){
  const key=handOrderKey();
  if(state.handOrderKey!==key){
    state.handOrderKey=key;
    try{state.handOrder=JSON.parse(localStorage.getItem(key)||'[]');}catch{state.handOrder=[];}
    if(!Array.isArray(state.handOrder))state.handOrder=[];
  }
  const cards=state.hand||[],valid=new Set(cards.map(card=>card.id));
  let order=(state.handOrder||[]).filter(id=>valid.has(id));
  for(const card of cards)if(!order.includes(card.id))order.push(card.id);
  if(order.length!==(state.handOrder||[]).length||order.some((id,index)=>id!==state.handOrder[index])){
    state.handOrder=order;
    try{localStorage.setItem(handOrderKey(),JSON.stringify(order));}catch{}
  }
  return order.map(id=>cards.find(card=>card.id===id)).filter(Boolean);
}
function saveHandOrder(order){
  state.handOrder=order;state.handOrderKey=handOrderKey();
  try{localStorage.setItem(state.handOrderKey,JSON.stringify(order));}catch{}
}

let turnTimerHandle=null,turnClockWritePending=false,turnTimeoutSettling=false;
const turnClockDisplayCache=new Map();
function beginTurnClockWrite(){
  if(turnClockWritePending&&gameTime()-turnClockWritePending.startedAt<10000)return null;
  const token={startedAt:gameTime()};turnClockWritePending=token;return token;
}
function endTurnClockWrite(token){
  if(turnClockWritePending===token)turnClockWritePending=false;
}
// The flower is sung, any envido waiting is cancelled by it, and the hand goes to the rival.
function turnClockPlayer(room=state.room){
  if(room?.status==='timed-out')return room.turnTimeout?.loser||otherPlayer(room.turnTimeout?.winner);
  if(room?.pendingBet)return room.pendingBet.revealMode?room.pendingBet.revealTurn:room.pendingBet.responder;
  return room?.turn;
}
function turnClockKey(room=state.room){
  if(room?.mode==='2v2')return room.turnClock?.key||null;
  if(state.learning&&state.localGame)return null;
  if(room?.status==='timed-out'&&room.turnTimeout)return ['timeout',room.handNumber||1,room.turnTimeout.loser||otherPlayer(room.turnTimeout.winner),room.timeoutCounts?.[room.turnTimeout.loser||otherPlayer(room.turnTimeout.winner)]||1].join(':');
  if(!room||room.status!=='started'||room.resolvingTrick||room.pendingNextHand||room.endReveal&&!room.endReveal.done)return null;
  const player=turnClockPlayer(room);
  if(!['player1','player2'].includes(player))return null;
  const bet=room.pendingBet;
  if(bet)return ['bet',room.handNumber||1,room.trickNo||1,room.playedCount||0,bet.type,bet.called||'',bet.stake||0,bet.caller,player,bet.revealMode?'reveal':'answer',Object.keys(bet.reveals||{}).length].join(':');
  return [room.handNumber||1,room.trickNo||1,room.playedCount||0,player].join(':');
}
function turnClockRemaining(clock,now=gameTime()){
  const elapsed=Math.max(0,now-Number(clock.startedAt));
  return {extra:elapsed>=30000,seconds:Math.max(0,Math.ceil(((elapsed<30000?30000:TURN_LIMIT_MS)-elapsed)/1000)),expired:elapsed>=TURN_LIMIT_MS};
}
async function settleTurnTimeout(room){
  if(turnTimeoutSettling||room.status!=='timed-out'||!room.turnTimeout||(!state.localGame&&!isCoordinator()))return;
  turnTimeoutSettling=true;
  try{
    const winner=room.turnTimeout.winner,points=(Number(room.trucoLevel)||1)+(Number(room.turnTimeout.florPoints)||0);
    if(state.localGame){localFeed(room.turnTimeout.message);localFinishHand(winner,points,'timeout');return;}
    let scores=await verifyEnvido({...room.scores},winner,points);
    scores=settleSingleFlor(room,scores);
    await finishLiveHand(winner,scores,room.turnTimeout.message);
  }catch(error){console.error('[truco:turn-timeout]',error);toast(firebaseError(error));}
  finally{turnTimeoutSettling=false;}
}
function turnTimeoutChanges(room){
  const loser=turnClockPlayer(room),winner=otherPlayer(loser);
  const timeoutCounts={...(room.timeoutCounts||{})};
  timeoutCounts[loser]=(Number(timeoutCounts[loser])||0)+1;
  const name=room.players?.[loser]?.name||'El jugador';
  if(timeoutCounts[loser]<3){
    // Running out of time costs exactly the same as going to the deck.
    const fold=foldHandChanges(room,loser),pending=fold.pendingNextHand;
    const message=name+' agotó su tiempo ('+timeoutCounts[loser]+' de 3 faltas por inactividad) y pierde la mano. '+String(pending.message||'').replace(/^.*? se fue al mazo\. /,'');
    return {...fold,timeoutCounts,callNotice:{...fold.callNotice,text:name+' agotó su tiempo.',spoken:''},pendingNextHand:{...pending,message},feed:topFeed(room,message)};
  }
  const message=name+' agotó los 40 segundos por tercera vez y pierde la partida. '+(room.players?.[winner]?.name||'El rival')+' gana por inactividad.';
  return {timeoutCounts,status:'complete',turn:null,turnClock:null,turnTimeout:null,
    scores:{...room.scores,[winner]:targetPoints(room)},
    matchResult:{winner,loser,reason:'inactivity',message},
    pendingBet:null,pendingNextHand:null,resolvingTrick:false,resolutionId:null,resolutionEndsAt:null,
    resolvedWinner:null,resolvedTrickWinner:null,handComplete:false,trickCards:[],envidoAudit:null,
    endReveal:{done:true},feed:topFeed(room,message)};
}
async function expireTurnClock(clock){
  if(state.room?.managedCredits)return creditCommand({kind:'tick'});
  const token=beginTurnClockWrite();if(!token)return;
  try{
    if(state.localGame){
      if(turnClockKey()!==clock.key||!turnClockRemaining(clock).expired)return;
      Object.assign(state.room,turnTimeoutChanges(state.room));
      if(state.room.pendingNextHand)scheduleLocalNextHand(state.room);
      await settleTurnTimeout(state.room);renderGame();return;
    }
    const fb=state.firebase,code=state.roomCode;
    const result=await fb.runTransaction(fb.ref(fb.db,'rooms/'+code+'/public'),current=>{
      if(!current||turnClockKey(current)!==clock.key||current.turnClock?.key!==clock.key||!turnClockRemaining(current.turnClock).expired)return;
      return {...current,...turnTimeoutChanges(current)};
    },{applyLocally:false});
    if(result.committed&&state.roomCode===code){state.room=result.snapshot.val();renderGame();settleTurnTimeout(state.room);}
  }catch(error){console.error('[truco:turn-clock]',error);}
  finally{endTurnClockWrite(token);}
}
function shakeTurnBadge(){
  const badge=$('turn-badge');
  if(!badge)return;
  badge.getAnimations?.().forEach(animation=>animation.cancel());
  clearTimeout(badge._shakeTimer);
  badge.classList.add('turn-rejected');
  badge.animate?.([{translate:'0 0'},{translate:'-6px 0'},{translate:'6px 0'},{translate:'-5px 0'},{translate:'5px 0'},{translate:'-3px 0'},{translate:'3px 0'},{translate:'0 0'}],{duration:600,easing:'ease-out'});
  badge._shakeTimer=setTimeout(()=>badge.classList.remove('turn-rejected'),600);
}
function waitingTurnLabel(room=state.room){
  const pending=room?.pendingBet;
  const player=pending?(pending.revealMode?pending.revealTurn:pending.responder):(room?.turn||otherPlayer(state.playerId));
  return 'Turno de '+(room?.players?.[player]?.name||'tu rival');
}
function inactivityWarningLabel(room=state.room,viewer=state.playerId){
  const player=turnClockPlayer(room);
  if(!turnClockKey(room)||room.turnClock?.key!==turnClockKey(room)||Number(room.timeoutCounts?.[player]||0)<2||!turnClockRemaining(room.turnClock).extra)return '';
  return player===viewer?'Perderás el partido en:':(room.players?.[player]?.name||'Tu rival')+' perderá el partido en:';
}
function inactivityLifeStatus(room=state.room){
  const player=room?.mode==='2v2'?room.turnClock?.player:turnClockPlayer(room);
  if(!turnClockKey(room)||!['player1','player2','player3','player4'].includes(player))return null;
  const lost=Math.min(2,Math.max(0,Number(room.timeoutCounts?.[player])||0));
  return {player,lost,name:room.players?.[player]?.name||'Jugador'};
}
function renderInactivityLife(){
  let el=$('inactivity-life');
  if(!el){el=document.createElement('span');el.id='inactivity-life';el.className='inactivity-life';el.setAttribute('role','img');$('turn-badge').append(el);}
  const status=inactivityLifeStatus();
  el.classList.toggle('hidden',!status);
  if(!status){el.replaceChildren();return;}
  el.setAttribute('aria-label',status.name+': '+(3-status.lost)+' vidas restantes');
  el.innerHTML=[0,1].map(index=>'<i class="inactivity-circle'+(index<status.lost?' life-lost':'')+'" aria-hidden="true"></i>').join('');
}
function setTurnBadge(text){
  text=roundPauseInfo()?'':inactivityWarningLabel()||text;
  if(text==='ESPERÁ'||text==='ESPERANDO')text=waitingTurnLabel();
  if(state.learning&&state.localGame&&!roundPauseInfo()){
    const player=turnClockPlayer(state.room),name=state.room?.players?.[player]?.name;
    text=player===state.playerId?'TU TURNO':name?'Turno de '+name:'';
  }
  const badge=$('turn-badge');
  let label=badge.querySelector('.turn-badge-label');
  if(!label){
    Array.from(badge.childNodes).filter(node=>node.nodeType===3).forEach(node=>node.remove());
    label=document.createElement('span');label.className='turn-badge-label';badge.prepend(label);
  }
  label.textContent=text;
}

const RECONNECT_GRACE_MS=45000;
let roomPresenceContext=null,presenceWriteSerial=0,disconnectExpiryPending=null;
function disconnectedPlayer(room,now=gameTime()){
  if(!room||!['started','timed-out','revealing'].includes(room.status))return null;
  for(const player of (room.mode==='2v2'?['player1','player2','player3','player4']:['player1','player2'])){
    const presence=room.connectionPresence?.[player];
    if(presence?.uid!==room.players?.[player]?.uid||Number(presence?.matchNumber)!==Number(room.matchNumber||1)||presence.online!==false||!Number.isFinite(presence.disconnectedAt))continue;
    return {player,presence,seconds:Math.max(0,Math.ceil((presence.disconnectedAt+RECONNECT_GRACE_MS-now)/1000))};
  }
  return null;
}
function stopRoomPresence({offline=true}={}){
  const previous=roomPresenceContext;roomPresenceContext=null;presenceWriteSerial++;
  if(previous){
    const canceled=Promise.resolve(previous.ready).then(()=>previous.disconnect.cancel()).catch(console.error);
    const tasks=[canceled];
    const room=state.room,same=state.roomCode===previous.code&&Number(room?.matchNumber||1)===previous.matchNumber&&room?.createdAt===previous.createdAt;
    if(offline&&same&&['drawing','started','revealing','timed-out'].includes(room.status))tasks.push(canceled.then(()=>{
      if(state.roomCode!==previous.code||Number(state.room?.matchNumber||1)!==previous.matchNumber)return;
      return state.firebase.set(previous.ref,{uid:previous.uid,matchNumber:previous.matchNumber,session:previous.session,online:false,disconnectedAt:state.firebase.serverTimestamp()});
    }).catch(console.error));
    return Promise.all(tasks);
  }
  return Promise.resolve();
}
async function syncRoomPresence(){
  // The table server tracks presence from the open socket itself.
  if(state.room?.managedCredits)return;
  if(state.localGame||!state.firebase||!state.room||!roomSeats().includes(state.playerId)||state.firebaseConnected!==true)return;
  const room=state.room,code=state.roomCode,player=state.playerId,uid=state.uid,matchNumber=Number(room.matchNumber||1);
  if(!['drawing','started','revealing','timed-out'].includes(room.status)){if(roomPresenceContext)await stopRoomPresence({offline:false});return;}
  if(room.players?.[player]?.uid!==uid)return;
  const key=[code,room.createdAt,matchNumber,player,uid].join(':');
  if(roomPresenceContext?.key===key)return;
  const stopped=stopRoomPresence({offline:false});
  const fb=state.firebase,ref=fb.ref(fb.db,'rooms/'+code+'/public/connectionPresence/'+player),disconnect=fb.onDisconnect(ref);
  const serial=++presenceWriteSerial,session=crypto.randomUUID(),context={key,ref,disconnect,uid,matchNumber,session,code,createdAt:room.createdAt};
  roomPresenceContext=context;
  context.ready=(async()=>{try{
    await stopped;
    if(serial!==presenceWriteSerial||state.firebaseConnected!==true||state.roomCode!==code)return;
    await disconnect.set({uid,matchNumber,session,online:false,disconnectedAt:fb.serverTimestamp()});
    if(serial!==presenceWriteSerial||state.firebaseConnected!==true||state.roomCode!==code)return;
    await fb.set(ref,{uid,matchNumber,session,online:true});
  }catch(error){
    if(serial===presenceWriteSerial&&state.roomCode===code)console.error('[truco:presence]',error);
    if(roomPresenceContext===context)roomPresenceContext=null;
  }})();await context.ready;
}
function disconnectMatchChanges(room,loser){
  const winner=otherPlayer(loser),message=(room.players?.[loser]?.name||'El rival')+' no volvió a conectarse y pierde la partida.';
  return {status:'complete',scores:capScores(room,{...room.scores,[winner]:targetPoints(room)}),
    matchResult:{winner,loser,reason:'disconnect',message},turn:null,turnClock:null,turnTimeout:null,
    pendingBet:null,pendingNextHand:null,resolvingTrick:false,resolutionId:null,resolutionEndsAt:null,
    handComplete:false,trickCards:[],envidoAudit:null,endReveal:{done:true},feed:topFeed(room,message)};
}
async function expireDisconnectedPlayer(info){
  if(state.room?.managedCredits)return creditCommand({kind:'tick'});
  if(state.firebaseConnected!==true||state.playerId===info.player)return;
  const code=state.roomCode,matchNumber=Number(state.room.matchNumber||1),key=[code,matchNumber,info.player,info.presence.session].join(':');
  if(disconnectExpiryPending===key)return;disconnectExpiryPending=key;
  try{
    const fb=state.firebase;
    const result=await fb.runTransaction(fb.ref(fb.db,'rooms/'+code+'/public'),room=>{
      if(!room||Number(room.matchNumber||1)!==matchNumber)return;
      const current=disconnectedPlayer(room);
      if(!current||current.player!==info.player||current.presence.session!==info.presence.session||current.seconds>0)return;
      return {...room,...disconnectMatchChanges(room,info.player)};
    },{applyLocally:false});
    if(result.committed&&state.roomCode===code){state.room=result.snapshot.val();renderGame();}
  }catch(error){console.error('[truco:disconnect-expiry]',error);}
  finally{if(disconnectExpiryPending===key)disconnectExpiryPending=null;}
}
function renderConnectionNotice(){
  let el=$('connection-notice');
  if(!el){el=document.createElement('div');el.id='connection-notice';el.className='connection-notice hidden';el.setAttribute('role','status');$('game-view').append(el);}
  const room=state.room,playing=room&&room.status!=='closed'&&!room.tableClosed&&!state.localGame;
  const info=playing&&disconnectedPlayer(room),ownOffline=liveActionsBlocked();
  el.classList.toggle('hidden',!playing||(!info&&!ownOffline));
  syncLiveControls();
  if(!playing)return null;
  if(ownOffline){el.textContent='Reconectando…';return null;}
  if(info){
    const mine=info.player===state.playerId,name=room.players?.[info.player]?.name||'El rival';
    el.textContent=mine?'Reconectando…':name+' perdió la conexión. Tiene '+info.seconds+' s para volver.';
    if(info.seconds===0)expireDisconnectedPlayer(info);
    return info;
  }
  return null;
}

function renderTurnTimer(){
  syncRoomPresence();
  const disconnected=renderConnectionNotice();
  renderInactivityLife();
  clearTimeout(turnTimerHandle);turnTimerHandle=null;
  let el=$('turn-timer');
  if(!el){el=document.createElement('div');el.id='turn-timer';el.className='turn-timer hidden';el.setAttribute('role','timer');$('turn-badge').append(el);}
  if(el.parentElement!==$('turn-badge'))$('turn-badge').append(el);
  const room=state.room,key=turnClockKey(room),visible=$('game-view').classList.contains('active');
  el.classList.toggle('hidden',!visible||!key);
  if(!visible||!room)return;
  if(liveActionsBlocked()){el.classList.add('hidden');turnTimerHandle=setTimeout(renderTurnTimer,250);return;}
  if(disconnected){el.classList.add('hidden');turnTimerHandle=setTimeout(renderTurnTimer,250);return;}
  if(room.status==='timed-out')settleTurnTimeout(room);
  if(!key){
    turnTimerHandle=setTimeout(renderTurnTimer,250);return;
  }
  const cacheKey=[state.roomCode,room.createdAt,room.matchNumber||1,key].join(':');
  let clock=room.turnClock;
  if(clock?.key===key)turnClockDisplayCache.set(cacheKey,clock);
  else{
    if(state.localGame){clock=room.turnClock={key,startedAt:gameTime()};}
    else{
      // Keep a visible clock while the shared start is confirmed or retried.
      clock=turnClockDisplayCache.get(cacheKey)||{key,startedAt:gameTime()};
      turnClockDisplayCache.set(cacheKey,clock);
      if(!room.managedCredits&&(isCoordinator()||['player1','player2'].includes(state.playerId))){
        const token=beginTurnClockWrite();
        if(token){
          const fb=state.firebase,code=state.roomCode,matchNumber=Number(room.matchNumber||1);
          fb.runTransaction(fb.ref(fb.db,'rooms/'+code+'/public'),current=>{
            if(!current||Number(current.matchNumber||1)!==matchNumber||turnClockKey(current)!==key||current.turnClock?.key===key)return;
            return {...current,turnClock:{key,startedAt:gameTime()}};
          },{applyLocally:false}).then(result=>{
            if(result.committed&&state.roomCode===code&&turnClockKey()===key){state.room=result.snapshot.val();renderTurnTimer();}
          }).catch(error=>console.error('[truco:clock-start]',error)).finally(()=>endTurnClockWrite(token));
        }
      }
    }
  }
  if(turnClockDisplayCache.size>100)turnClockDisplayCache.delete(turnClockDisplayCache.keys().next().value);
  if(clock?.key===key){
    const remaining=turnClockRemaining(clock),name=room.players?.[turnClockPlayer(room)]?.name||'Jugador';
    // The last 15 seconds of my turn: the hand history and the table tips step aside so the table is in view.
    if(remaining.extra&&(room.mode==='2v2'?room.turnClock?.player:turnClockPlayer(room))===state.playerId){if($('score-details').open)$('score-details').close();closeTableTips();}
    el.classList.toggle('turn-timer-warning',remaining.extra);
    const tick=clock.key+':'+remaining.seconds;
    if(remaining.extra&&el.dataset.warningTick!==tick){
      el.dataset.warningTick=tick;
      el.animate?.([{transform:'translateX(0)'},{transform:'translateX(-3px)'},{transform:'translateX(3px)'},{transform:'translateX(-2px)'},{transform:'translateX(0)'}],{duration:280});
    }
    if(!remaining.extra)delete el.dataset.warningTick;
    const warning=inactivityWarningLabel(room);if(warning)setTurnBadge(warning);
    if(room.status==='timed-out')setTurnBadge(name+' · Inactividad');
    el.textContent=remaining.seconds+' s';
    el.setAttribute('aria-label',name+(remaining.extra?(Number(room.timeoutCounts?.[turnClockPlayer(room)]||0)>=2?' perderá el partido en ':' perderá la mano en '):' tiene ')+remaining.seconds+' segundos');
    if(remaining.expired&&room.turnClock?.key===key&&(state.localGame||isCoordinator()||['player1','player2'].includes(state.playerId)))expireTurnClock(clock);
  }
  turnTimerHandle=setTimeout(renderTurnTimer,200);
}

function finishRoomPreparation(){
  if(!state.preparingRoom||state.preparingRoom!==state.roomCode||state.room?.status==='waiting')return;
  if(state.room?.status==='started'&&!privateHandMatchesRoom(state.privateDeal,state.room))return;
  const code=state.roomCode;
  requestAnimationFrame(()=>{
    if(state.roomCode!==code||state.preparingRoom!==code)return;
    positionMobileTable();
    positionDealerDeck($,state.room.dealer||(state.room.mode==='2v2'?'player4':otherPlayer(state.room.mano||'player1')),state.playerId,state.room.mode==='2v2',[state.roomCode,state.room.matchNumber,state.room.handNumber].join(':'));
    requestAnimationFrame(()=>{if(state.roomCode!==code||state.preparingRoom!==code)return;state.preparingRoom=null;state.joinIntent=null;$('game-view').classList.remove('table-preparing');});
  });
}
function renderGame() {
  if($('score-details').open)renderScoreDetails();
  if (!state.room||state.botActing) return;
  queueMicrotask(maybeShowTableTips);
  $('game-view').classList.toggle('team-mode',state.room.mode==='2v2');
  // Team tables count down their pauses (tricks, shown flowers and envidos) like 1v1.
  if(state.room.mode==='2v2'){syncPrivateHand();syncMatchChat();renderCallNotice();teamTable.render();tablePeople.decorateTeamSeats();tablePeople.renderEnd();tablePeople.renderSeats();renderTurnTimer();renderRoundPauseTimer();placeMyFlor();finishRoomPreparation();return;}
  try{matchNotebook?.check();}catch(error){console.error('[truco:notebook]',error);}
  try{divisions?.checkTable(state);}catch(error){console.error('[truco:divisions]',error);}
  $('opponent-hand').classList.remove('hidden');
  $('team-seats')?.remove();
  syncMatchChat();
  tablePeople.renderSeats();
  renderLearning();
  scheduleBot();
  renderMatchEnd();
  syncPrivateHand();
  if(state.localGame&&state.room.status==='complete'&&!state.room.endReveal){
    const groups=buildEndEvidence(state.room,state.localOriginalHands||{});
    if(groups.length)localShowEvidence(groups);
  }
  $('game-sheet').classList.toggle('hidden',!state.learning);
  syncMobileGameHeader();
  renderCallNotice();
  renderTurnTimer();
  const room = state.room, players=room.players||{}, mine=players[state.playerId], opponent=players[state.playerId==='player1'?'player2':'player1'];
  document.documentElement.style.setProperty('--tally-board-height',`${50+(targetPoints(room)/10*42+12)*2}px`);
  const compactTallyHeight=Math.max(76,20+(targetPoints(room)/10)*56);
  document.documentElement.style.setProperty('--compact-tally-height',compactTallyHeight+'px');
  $('game-view').classList.toggle('reveal-mode',room.status==='revealing');
  $('game-view').classList.toggle('player-mode', true);
  const sharedTable = true;
  renderEndEvidence(room,sharedTable);
  renderRoundPauseTimer();
  placeMyFlor();
  $('game-view').classList.toggle('two-device-mode', true);
  const mobileMarker=document.querySelector('.mobile-score'),felt=$('felt-area');
  if(mobileMarker.parentElement!==felt)felt.append(mobileMarker);
  const drawing=room.status==='drawing';
  $('game-view').classList.toggle('drawing-mode',drawing);
  $('game-home').setAttribute('aria-label','Abandonar la partida');
  mobileMarker.classList.toggle('hidden',drawing);
  $('opening-draw').classList.toggle('hidden',!drawing);
  if(drawing){
    $('opening-draw').classList.add('hidden');
    if(isCoordinator())finishOpeningDraw().catch(error=>toast(firebaseError(error)));
    return;
  }
  clearTimeout(openingTimerHandle);openingTimerHandle=null;
  $('tally-1').innerHTML=renderTally(room.scores?.player1||0,targetPoints(room));$('tally-2').innerHTML=renderTally(room.scores?.player2||0,targetPoints(room));
  const tallyRenderer=renderCompactTally;
  const leftPlayer=state.playerId,rightPlayer=otherPlayer(leftPlayer);
  $('mobile-tally-1').innerHTML=tallyRenderer(room.scores?.[leftPlayer]||0,targetPoints(room));$('mobile-tally-2').innerHTML=tallyRenderer(room.scores?.[rightPlayer]||0,targetPoints(room));
  $('deck-count').textContent=room.deckCount??40;
  $('game-room-code').textContent=state.learning?'PRÁCTICA':state.bot?'CONTRA BOT':'MESA ABIERTA';
  $('my-name').textContent=(mine?.name||'Vos'); $('my-avatar').textContent=((mine?.name||'V')).slice(0,1).toUpperCase();
  $('opponent-name').textContent=(opponent?.name||'Esperando rival'); $('opponent-avatar').textContent=((opponent?.name||'J').slice(0,1)).toUpperCase();
  const myTurn=room.turn===state.playerId&&room.status==='started'&&!room.resolvingTrick&&state.hand.length>0&&!room.pendingBet&&!room.pendingNextHand;
  setTurnBadge(myTurn?'TU TURNO':'ESPERÁ'); $('turn-badge').classList.toggle('waiting-turn',!myTurn);
  const visibleHand=orderedHand();
  if(!state.handGestureActive)renderPlayerHand(visibleHand,myTurn);
  animateFoldedHand();

  $('game-view').dataset.deckSide=(room.dealer||otherPlayer(room.mano||'player1'))===state.playerId?'right':'left';
  renderPlayedCards(room);
  renderOpponentHand(room);
  const sample=room.muestra;
  $('muestra-card').classList.toggle('hidden',!sharedTable||!sample);
  $('muestra-card').classList.toggle('sprite-card',!!(sharedTable&&sample));
  if (sample && $('muestra-card').dataset.cardId !== sample.id) {
    $('muestra-card').dataset.cardId = sample.id;
    $('muestra-card').style.setProperty('--muestra-dx','0px');
    $('muestra-card').style.setProperty('--muestra-dy','0px');
  }
  const sampleImage=sample?cardImage(sample):null;
  $('muestra-card').style.setProperty('--sprite-image',sampleImage?.image||'none');
  $('muestra-card').style.setProperty('--sprite-position',sampleImage?.position||'0% 0%');
  $('muestra-card').setAttribute('aria-label',sample?`${cardAccessibleName(sample)}, muestra`:'Muestra');
  $('muestra-card').innerHTML=sharedTable&&sample?`<span class="sr-only">${cardAccessibleName(sample)}, muestra</span>`:'';
  $('deck-stack').classList.toggle('hidden',!sharedTable);
  positionDealerDeck($,room.dealer||otherPlayer(room.mano||'player1'),state.playerId);
  const visibleFeed=(room.feed||[]).filter(({text=''})=>!/\bjug[oó]/i.test(text));
  $('round-feed').innerHTML=visibleFeed.slice(0,7).map(({text})=>`<div class="feed-item"><i></i><span>${escapeHtml(text)}</span></div>`).join('');
  $('fold-hand').classList.remove('hidden');
  $('fold-hand').disabled=state.foldInFlight||state.playActionInFlight||!canFoldHand(room,state.playerId);
  const actions=$('player-actions');actions.classList.toggle('hidden',room.status==='complete');
  const pending=room.pendingBet, other=state.playerId==='player1'?'player2':'player1';
  const canEnvido=canCallFirstRoundEnvido(room,state.playerId,state.hand);
  const mustDeclareFlor=pending?.type==='envido'&&pending.responder===state.playerId&&roomHasFlor(room,state.hand)&&!room.flors?.[state.playerId];
  let buttons=[];
  if(mustDeclareFlor){buttons.push('<button class="call-button" data-action="flor"><strong>FLOR</strong></button>');}
  else if(pending?.revealMode){buttons.push('<span class="action-wait">'+(pending.revealTurn===state.playerId?'Deslizá para elegir tus tantos':'Esperando los tantos del rival…')+'</span>');}
  else if(pending?.type==='flor'){if(pending.responder===state.playerId)buttons.push(...florAnswers(pending,roomHasFlor(room,state.hand)).map(([action,label])=>`<button class="${action==='yes'?'call-button':'pass-button'}" data-action="${action}">${label}</button>`));else buttons.push('<span class="action-wait">ESPERANDO RESPUESTA…</span>');}
  else if(pending){if(pending.responder===state.playerId){if(['envido','truco'].includes(pending.type)&&state.hand.length===3&&roomHasFlor(room,state.hand)&&!room.flors?.[state.playerId])buttons.push('<button class="call-button" data-action="flor"><strong>FLOR</strong></button>');if(pending.type==='truco'&&canEnvido)buttons.push(envidoCallButtons(room));if(canRaiseEnvido(pending)&&!Object.keys(room.flors||{}).length){buttons.push('<div class="envido-action-grid"><div class="envido-action-row envido-raises">'+envidoRaiseButtons(pending)+'</div><div class="envido-action-row envido-answer"><button class="call-button" data-action="yes">QUIERO</button><button class="pass-button" data-action="no">NO QUIERO</button></div></div>');}else{buttons.push(`${pending.type==='flor'?florAnswers(pending,roomHasFlor(room,state.hand)).map(([action,label])=>`<button class="${action==='yes'?'call-button':'pass-button'}" data-action="${action}">${label}</button>`).join(''):'<button class="call-button" data-action="yes">QUIERO</button><button class="pass-button" data-action="no">NO QUIERO</button>'}`);}if(pending.type==='truco'&&pending.stake<4)buttons.push(`<button class="pass-button" data-action="raise">${pending.stake===2?'RETRUCO':'VALE 4'}</button>`);}else buttons.push('<span class="action-wait">ESPERANDO RESPUESTA…</span>');}
  else {
    if(state.hand.length===3&&roomHasFlor(room,state.hand)&&!room.flors?.[state.playerId])buttons.push('<button class="call-button" data-action="flor"><strong>FLOR</strong></button>');
    if(canEnvido)buttons.push(envidoCallButtons(room,true));
    if(room.status==='started'&&state.hand.length&&!room.resolvingTrick&&!room.pendingNextHand){
    const level=Number(room.trucoLevel)||1;if(level<4&&(level===1||room.lastTrucoCaller!==state.playerId))buttons.push(`<button class="call-button" data-action="${level===1?'truco':level===2?'retruco':'vale4'}"><strong>${level===1?'TRUCO':level===2?'RETRUCO':'VALE 4'}</strong></button>`);
    }else if(!buttons.length)buttons.push('<span class="action-wait">ESPERÁ TU TURNO</span>');
  }
  const foldButton=$('fold-hand');
  if(foldButton.parentElement===actions)actions.parentElement.append(foldButton);
  const canAct=room.status==='started'&&!room.resolvingTrick&&!room.pendingNextHand;
  const myActionTurn=pending?(pending.revealMode?pending.revealTurn===state.playerId:pending.responder===state.playerId):room.turn===state.playerId;
  const availableButtons=canAct&&myActionTurn?buttons.filter(button=>button.includes('data-action=')):[];
  actions.innerHTML=availableButtons.length?'<div class="action-buttons compact-actions">'+availableButtons.join('')+'</div>':'';
  const actionContainer=actions.querySelector('.compact-actions');
  if(actionContainer&&pending?.responder===state.playerId){
    const actionButtons=[...actionContainer.querySelectorAll('[data-action]')];
    const answers=actionButtons.filter(button=>['yes','no'].includes(button.dataset.action));
    if(answers.length){
      const options=document.createElement('div');options.className='bet-options-row';
      const response=document.createElement('div');response.className='bet-answers-row';
      for(const button of actionButtons)(answers.includes(button)?response:options).append(button);
      actionContainer.replaceChildren(...(options.children.length?[options]:[]),response);
    }
  }
  foldButton.classList.toggle('hidden',!!state.learning?.complete);
  renderEnvidoPicker(room);
  alignHandWithControls();
  actions.querySelectorAll('[data-action]').forEach((button)=>button.addEventListener('click',()=>runLiveAction(button,()=>{const act=button.dataset.action;if(state.localGame)return localAction(act);if(['yes','no','raise'].includes(act)||act.startsWith('raise-'))return answerBet(act);if(act==='reveal')return revealEnvido();if(act==='flor')return callFlor();return callBet(act);})));
  setTurnBadge(roundPauseInfo(room)?'ESPERÁ':pending?(pending.responder===state.playerId?'RESPONDÉ':'ESPERANDO'):myTurn?'TU TURNO':'ESPERÁ');$('turn-badge').classList.toggle('waiting-turn',!myTurn||!!pending);
  renderMatchEnd();tablePeople.renderSeats();syncLiveControls();finishRoomPreparation();
}
// One finished game, the same however its end screen changes (a rematch asked, someone leaving).
// "Funcionalidades" (howto-demos.js): after two games in a day it shows by itself in the lobby, once a day,
// until the person reaches its last video or it was shown 3 times. It also opens from "Mi cuenta".
const tour=featureTour();
function recordFeatureGame(room){tour.recordGame(reviewGameKey(room));}
// From Mi cuenta: only the four videos. By itself in the lobby: also the last one, showing where to find them.
function openFeatures(){trackUsage('funcionalidades-abiertas');showFeatures({withProfile:false});}
function openFeaturesTour(){trackUsage('funcionalidades-auto');showFeatures({onLast:()=>{tour.markDone();trackUsage('funcionalidades-completas');}});}
function maybeShowFeatures(){
  if(!$('welcome-view').classList.contains('active')||state.room||state.learning||document.querySelector('dialog[open]')||!tour.shouldShow())return;
  tour.markShown();openFeaturesTour();
}
function reviewGameKey(room){return [state.roomCode||'local',room?.creditMatch?.id||'',room?.matchNumber||1,room?.createdAt||''].join(':');}
function matchEndKey(room=state.room){
  return [state.roomCode,room?.matchNumber||1,room?.rematch?.id||'',room?.rematch?.status||''].join(':');
}
function matchWinner(room){
  return room.matchResult?.winner||['player1','player2'].find(player=>Number(room.scores?.[player])>=targetPoints(room))||null;
}
function matchFinished(room){
  return room?.status==='complete'&&!!(room.endReveal||(!room.envidoAudit&&!Object.keys(room.flors||{}).length));
}
function sessionMatchResults(room){
  const results={...(room?.sessionResults||{})},winner=room&&matchWinner(room);
  if(room&&matchFinished(room)&&winner)results[String(room.matchNumber||1)]={winner,scores:capScores(room,room.scores)};
  return results;
}
function sessionWins(room){
  const wins={player1:0,player2:0};
  for(const result of Object.values(sessionMatchResults(room)))if(result?.winner in wins)wins[result.winner]++;
  return wins;
}
function sessionScoreText(room){
  const wins=sessionWins(room);
  return 'Partidas de esta mesa: '+(room.players?.player1?.name||'Jugador 1')+' '+wins.player1+' – '+wins.player2+' '+(room.players?.player2?.name||'Jugador 2');
}
function rematchRoom(room){
  return {
    deviceMode:room.deviceMode,targetPoints:targetPoints(room),table:room.table,players:room.players,
    sessionResults:sessionMatchResults(room),
    matchNumber:Number(room.matchNumber||1)+1,status:'drawing',createdAt:gameTime(),
    scores:{player1:0,player2:0},handNumber:1,deckCount:40,trickNo:1,playedCount:0,trucoLevel:1,lastTrucoCaller:null,pendingBet:null,flors:{},florCompared:false,florSettled:false,envidoClosed:false,timeoutCounts:{},turnClock:null,trickCards:[],tricks:[],
    openingDraw:newOpeningDraw(),feed:topFeed({feed:[]},'Revancha. Elegí una carta para sortear quién reparte.')
  };
}
function rematchChanges(room,player,action,id){
  if(!matchFinished(room)||!room.players?.[player]||room.matchResult?.reason==='abandon')return null;
  const request=room.rematch;
  if(action==='request'){
    if(request?.status==='pending')return request.requester===player?null:rematchRoom(room);
    return {rematch:{id,requester:player,status:'pending'}};
  }
  if(request?.status!=='pending'||request.id!==id||request.requester===player)return null;
  if(action==='accept')return rematchRoom(room);
  if(action==='decline')return {rematch:{...request,status:'declined'}};
  return null;
}
let rematchInFlight=false;
async function respondRematch(action){
  if(state.room?.tableClosed)return;
  if(state.room?.mode==='2v2'){await creditCommand({kind:'rematch',value:action});return;}
  if(state.room?.matchResult?.reason==='abandon')return;
  if(liveActionsBlocked())return;
  if(rematchInFlight||!['player1','player2'].includes(state.playerId))return;
  rematchInFlight=true;
  const code=state.roomCode,player=state.playerId,matchNumber=Number(state.room?.matchNumber||1);
  const id=action==='request'?crypto.randomUUID():state.room?.rematch?.id;
  try{
    if(state.room?.managedCredits){await creditCommand({kind:'rematch',value:action});return;}
    if(state.localGame){
      const changes=rematchChanges(state.room,player,action,id);
      if(changes){
        if(changes.status==='drawing'){
          clearTimeout(state.botTimer);state.botTimer=null;state.botTimerKey=null;state.botTimerRoom=null;state.botMemory=null;
          clearTimeout(state.resolutionTimer);state.resolutionTimer=null;state.resolutionTimerKey=null;
          state.playActionInFlight=false;state.foldInFlight=false;state.pendingCardId=null;state.launchingCardId=null;
          state.dismissedMatchEnd=null;state.focusedMatchEnd=null;state.handGestureActive=false;state.handOrder=[];
          state.room=changes;state.hand=[];
          const deck=shuffleDeck();state.localHands={player1:deck.slice(0,3),player2:deck.slice(3,6)};
          state.localOriginalHands=structuredClone(state.localHands);
          state.localTruth={player1:handEnvido(state.localHands.player1,deck[6]),player2:handEnvido(state.localHands.player2,deck[6])};
          state.room.muestra=deck[6];countHandFlowers({...state.room,handNumber:1});state.room.status='started';state.room.dealer='player2';state.room.mano='player1';state.room.turn='player1';state.room.deckCount=33;state.room.openingDraw=null;state.hand=[...state.localHands[player]];state.finalEvidenceKey=null;state.verifiedEnvido=null;
        }else Object.assign(state.room,changes);
      }
    }else{
      const fb=state.firebase;
      await fb.runTransaction(fb.ref(fb.db,`rooms/${code}/public`),room=>{
        if(room===null)return null;
        if(Number(room.matchNumber||1)!==matchNumber||room.players?.[player]?.uid!==state.uid)return;
        const changes=rematchChanges(room,player,action,id);
        if(!changes)return;
        return changes.status==='drawing'?changes:{...room,...changes};
      },{applyLocally:false});
    }
  }catch(error){console.error('[truco:rematch]',error);toast(firebaseError(error));}
  finally{rematchInFlight=false;renderGame();}
}
function syncRematchCreditControls(){
  const insufficient=!!state.room?.managedCredits&&Number(state.room.creditMatch?.stake)>0&&((credits.wallet()?.balance??0)<state.room.creditMatch.stake||(credits.wallet()?.locked??0)>0);
  for(const [id,label] of [['request-rematch','Revancha'],['accept-rematch','Aceptar revancha']]){
    $(id).textContent=insufficient?'Créditos insuficientes':label;
    if(insufficient)$(id).disabled=true;
  }
}
// Flowers someone was dealt in the match: one icon each (the one used at the table).
function matchFlowersHtml(count){
  const n=Math.max(0,Math.floor(Number(count)||0)),icon=$('opponent-flor')?.innerHTML||'';
  const label=n?n+(n===1?' flor':' flores'):'Sin flor';
  return `<span class="match-flores" role="img" aria-label="${label}">${!n?'<em>Sin flor</em>':n>5?icon+'<em>× '+n+'</em>':icon.repeat(n)}</span>`;
}
function renderMatchEnd(){
  // The result never sits under a table tip or the hand history.
  if(matchFinished(state.room)){closeTableTips();if($('score-details').open)$('score-details').close();}
  if(!state.learning&&matchFinished(state.room))recordFeatureGame(state.room);
  if(state.room?.mode==='2v2'){
    // 2 vs 2 counts as a game played (days and games), without touching the streak.
    if(!state.learning&&matchFinished(state.room))appReview.record(reviewGameKey(state.room),null);
    teamTable.renderEnd();
    const gone=!state.room.tableClosed&&offlinePeer(state.room);
    if(gone&&!$('match-end').classList.contains('hidden')){const m=$('match-end-message');m.textContent=(state.room.players?.[gone]?.name||'Un jugador')+' salió de la mesa.';m.hidden=false;m.className='match-end-status is-left';$('request-rematch').classList.add('hidden');}
    tablePeople?.renderEnd();return;
  }
  const panel=$('match-end'),room=state.room,winner=room&&matchWinner(room);
  // Apps: each finished game counts toward asking for a rating (after a win, once 5 days were played; see app-review.js).
  if(!state.learning&&matchFinished(room)&&winner&&['player1','player2'].includes(state.playerId))appReview.record(reviewGameKey(room),winner===state.playerId);
  $('match-report').classList.toggle('hidden',account.isGuest());
  const visible=!state.learning&&matchFinished(room)&&!!winner&&state.dismissedMatchEnd!==matchEndKey(room);
  panel.classList.toggle('hidden',!visible);
  if(!visible)return;
  const player=state.playerId,isPlayer=['player1','player2'].includes(player),rival=otherPlayer(player);
  const name=room.players?.[winner]?.name||'Jugador',rivalName=room.players?.[rival]?.name||'Tu rival',won=isPlayer&&winner===player;
  $('match-end-title').textContent=won?'¡Ganaste!':'Ganó '+name;
  panel.classList.toggle('is-win',won);panel.classList.toggle('is-loss',isPlayer&&!won);
  const reason=room.matchResult?.reason;
  $('match-end-kicker').textContent=!isPlayer?'Partida terminada':reason==='inactivity'?(won?rivalName+' no jugó a tiempo':'Se te terminó el tiempo'):reason==='disconnect'?(won?rivalName+' se desconectó':'Te desconectaste'):reason==='abandon'?(won?rivalName+' abandonó la partida':'Abandonaste la partida'):'Partida terminada';
  const wins=sessionWins(room),totalMatches=wins.player1+wins.player2;
  const sessionScore=$('match-session-score');
  sessionScore.textContent=totalMatches>=2?'Partidas ganadas: '+(room.players?.player1?.name||'Jugador 1')+' '+wins.player1+' – '+wins.player2+' '+(room.players?.player2?.name||'Jugador 2'):'';
  sessionScore.classList.toggle('hidden',totalMatches<2);
  const avatarOf=seat=>{const p=room.players?.[seat],own=seat===player&&state.uid;const profile=(own?profiles.profileOf(state.uid,p?.name):p?.uid?profiles.profileOf(p.uid,p.name):null)||{};return profiles.avatarHtml(profile,'player-avatar match-score-avatar');};
  const flowers=room.florCount||(state.localGame&&!room.managedCredits?state.localFlorCount:null);
  $('match-end-score').innerHTML=['player1','player2'].map(seat=>`<div class="${seat===winner?'match-score-winner':''}">${avatarOf(seat)}<strong>${capScores(room,room.scores)[seat]||0}</strong><span class="match-score-name">${escapeHtml(room.players?.[seat]?.name||'Jugador')}</span>${flowers?matchFlowersHtml(flowers[seat]):''}</div>`).join('<b aria-hidden="true">–</b>');
  const request=room.rematch;
  // A tournament match has no rematch: the winner goes on in the tournament.
  const tourney=!!room.tournament;
  const canRematch=reason!=='abandon'&&!room.tableClosed&&!tourney;
  const pending=canRematch&&request?.status==='pending',incoming=pending&&request.requester!==player;
  // What the other side is doing: it asks for a rematch, waits for one or left the table.
  const gone=!room.tableClosed&&isPlayer&&!!offlinePeer(room);
  const status=room.tableClosed?(room.closeReason==='match-left'?rivalName+' se fue de la mesa.':'La mesa se cerró.'):gone?rivalName+' salió de la mesa.':pending?(incoming?rivalName+' quiere jugar la revancha.':'Revancha enviada. Esperando a '+rivalName+'…'):request?.status==='declined'?'La revancha no fue aceptada.':'';
  const message=$('match-end-message');message.textContent=status;message.hidden=!status;
  message.className='match-end-status'+(room.tableClosed||gone?' is-left':incoming?' is-asking':'');
  $('request-rematch').classList.toggle('hidden',!isPlayer||!canRematch||pending||gone);
  $('accept-rematch').classList.toggle('hidden',!isPlayer||!canRematch||!incoming||gone);
  $('decline-rematch').classList.toggle('hidden',!isPlayer);
  $('decline-rematch').textContent=tourney?cupTourney?.ended(room)||'Volver al torneo':room.tableClosed?'Volver al inicio':'Salir de la mesa';
  for(const id of ['request-rematch','accept-rematch'])$(id).disabled=rematchInFlight||liveActionsBlocked();
  $('decline-rematch').disabled=rematchInFlight||(!room.tableClosed&&liveActionsBlocked());
  syncRematchCreditControls();
  tablePeople?.renderEnd();
  if(state.focusedMatchEnd!==matchEndKey(room)){
    state.focusedMatchEnd=matchEndKey(room);
    (isPlayer&&canRematch?(incoming?$('accept-rematch'):pending?$('close-match-end'):$('request-rematch')):$('close-match-end')).focus({preventScroll:true});
  }
}
// A table can close while its result is on screen: the result stays so it can still be shared.
function keepFinishedResult(room){
  const result={...room,status:'complete'};
  if(state.leavingRoom===state.roomCode||!matchFinished(result)||!matchWinner(result))return false;
  state.unsubscribe?.();state.unsubscribe=null;
  stopRoomPresence();stopLiveTable();
  state.room={...result,rematch:null,tableClosed:true};
  renderGame();
  return true;
}
function closeFinishedRoomChanges(room,player,uid,matchNumber){
  if(!room||!matchFinished(room)||!['player1','player2'].includes(player)||room.players?.[player]?.uid!==uid||Number(room.matchNumber||1)!==matchNumber)return null;
  return {...room,status:'closed',closedAt:gameTime(),closeReason:'match-left',turn:null,turnClock:null,pendingBet:null,rematch:null};
}
async function closeFinishedRoom(){
  if(rematchInFlight)return;
  if(state.room?.tableClosed){returnToLobby();return;}
  const room=state.room,code=state.roomCode,player=state.playerId,uid=state.uid,matchNumber=Number(room?.matchNumber||1);
  if(!matchFinished(room))return;
  if(!roomSeats(room).includes(player)){returnToLobby();return;}
  if(liveActionsBlocked()){toast('Esperá a recuperar la conexión para salir de la mesa.');return;}
  rematchInFlight=true;state.leavingRoom=code;$('close-match-end').disabled=true;
  try{
    if(state.room?.managedCredits){const closed=await creditCommand({kind:'cancel'});if(closed&&state.roomCode===code)returnToLobby();return;}
    if(state.localGame){returnToLobby();return;}
    const fb=state.firebase;
    const result=await fb.runTransaction(fb.ref(fb.db,`rooms/${code}/public`),current=>{
      if(current===null)return null;
      const changes=closeFinishedRoomChanges(current,player,uid,matchNumber);
      return changes||undefined;
    },{applyLocally:false});
    if(result.committed&&state.roomCode===code)returnToLobby();
  }catch(error){console.error('[truco:close-finished]',error);toast(firebaseError(error));}
  finally{rematchInFlight=false;state.leavingRoom=null;$('close-match-end').disabled=false;}
}
$('close-match-end').addEventListener('click',()=>closeFinishedRoom());
$('request-rematch').addEventListener('click',event=>runLiveAction(event.currentTarget,()=>respondRematch('request')));
$('accept-rematch').addEventListener('click',event=>runLiveAction(event.currentTarget,()=>respondRematch('accept')));
$('decline-rematch').addEventListener('click',async()=>{const tid=state.room?.tournament?.tid||null,tourney=!!state.room?.tournament;await closeFinishedRoom();if(tourney&&!state.roomCode){if(tid&&cupTourney?.owns(tid))cupTourney.open(tid);else if(tid&&flashTourney?.owns(tid))flashTourney.open(tid);else tournamentScreen?.open();}});
$('match-end').addEventListener('keydown',event=>{
  if(event.key==='Escape'){if(event.target.closest?.('input,textarea')){event.preventDefault();event.target.blur();return;}$('close-match-end').click();return;}
  if(event.key!=='Tab')return;
  const buttons=[...$('match-end').querySelectorAll('button')].filter(button=>!button.disabled&&!button.classList.contains('hidden'));
  const first=buttons[0],last=buttons.at(-1);
  if(event.shiftKey&&document.activeElement===first){event.preventDefault();last?.focus();}
  else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first?.focus();}
});

function alignHandWithControls(){
  requestAnimationFrame(()=>{
    if($('game-view').classList.contains('two-device-mode')){positionMobileTable();positionMobileCallNotice();return;}
    if(state.handGestureActive)return;
    const hand=$('hand'),controls=document.querySelector('.player-controls');
    const cards=hand?.querySelectorAll('.hand-card:not(.launching-card)');
    if(!controls||!cards?.length||!$('game-view').classList.contains('player-mode'))return;
    const left=Math.min(...Array.from(cards,card=>card.getBoundingClientRect().left));
    const offset=Number.parseFloat(hand.style.getPropertyValue('--hand-edge-offset'))||0;
    hand.style.setProperty('--hand-edge-offset',(offset+controls.getBoundingClientRect().left-left)+'px');
  });
}
function renderTally(points,target){
  const limit=normalizeTargetPoints(target),n=Math.min(Math.max(0,Math.floor(Number(points)||0)),limit);
  const halfHeight=(limit/10)*42+12,height=halfHeight*2;
  const lines=[];
  const line=(x1,y1,x2,y2)=>`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`;
  for(let group=0;group<Math.ceil(n/5);group++){
    const size=Math.min(5,n-group*5),slots=limit/10;
    const y=6+(group%slots)*42+(group>=slots?halfHeight:0),x=6,s=30;
    const sides=[[x,y,x,y+s],[x,y+s,x+s,y+s],[x+s,y+s,x+s,y],[x+s,y,x,y],[x,y+s,x+s,y]];
    lines.push(...sides.slice(0,size).map(coords=>line(...coords)));
  }
  return `<svg class="score-sticks" xmlns="http://www.w3.org/2000/svg" width="90" height="${height}" viewBox="0 0 90 ${height}" role="img" aria-label="${n} puntos de ${limit}" style="display:block;width:100%;height:${height}px;overflow:visible"><line x1="0" y1="${halfHeight}" x2="90" y2="${halfHeight}" stroke="#efebd7" stroke-opacity=".42" stroke-width="2"/><g fill="none" stroke="#f0eee2" stroke-width="4" stroke-linecap="round">${lines.join('')}</g></svg>`;
}
function enableMouseWheelDrag(wheel,stopHint,syncWheel){
  let drag=null,suppressClick=false;
  wheel.addEventListener('pointerdown',event=>{
    if(event.pointerType!=='mouse'||event.button!==0)return;
    stopHint();suppressClick=false;
    drag={id:event.pointerId,x:event.clientX,left:wheel.scrollLeft,moved:false};
  });
  wheel.addEventListener('pointermove',event=>{
    if(!drag||event.pointerId!==drag.id)return;
    const delta=event.clientX-drag.x;
    if(!drag.moved&&Math.abs(delta)<4)return;
    if(!drag.moved){drag.moved=true;wheel.setPointerCapture(event.pointerId);wheel.style.scrollSnapType='none';wheel.classList.add('mouse-dragging');}
    event.preventDefault();wheel.scrollLeft=drag.left-delta;syncWheel();
  });
  const finish=event=>{
    if(!drag||event.pointerId!==drag.id)return;
    suppressClick=drag.moved;
    if(wheel.hasPointerCapture(event.pointerId))wheel.releasePointerCapture(event.pointerId);
    wheel.style.scrollSnapType='';wheel.classList.remove('mouse-dragging');
    if(drag.moved){const step=wheel.querySelector('[data-number]').getBoundingClientRect().width;wheel.scrollTo({left:Math.round(wheel.scrollLeft/step)*step,behavior:'smooth'});}
    drag=null;
  };
  wheel.addEventListener('pointerup',finish);
  wheel.addEventListener('pointercancel',finish);
  wheel.addEventListener('pointerleave',event=>{if(drag&&!drag.moved)drag=null;});
  wheel.addEventListener('click',event=>{if(suppressClick){event.preventDefault();event.stopImmediatePropagation();suppressClick=false;}},true);
}
function envidoPickerMinimum(room,player){
  const opponent=otherPlayer(player),points=room.pendingBet?.reveals?.[opponent];
  return points==null?0:Number(points)+(room.mano===player?0:1);
}
// My envido points from the three cards of this hand: the ones in my hand and the ones already played.
// NaN when they cannot all be seen (then the wheel lets any number be declared, as before).
function myEnvidoPoints(room,player){
  const played=[...(room.tricks||[]).flatMap(trick=>trick.played||[]),...(room.trickCards||[])].filter(item=>item?.playerId===player&&item.card).map(item=>item.card);
  const full=[...(state.hand||[]),...played];
  return room.muestra&&full.length===3?handEnvido(full,room.muestra):NaN;
}
function renderEnvidoPicker(room){
  const el=$('envido-picker'),bet=room.pendingBet,active=bet?.revealMode&&bet.revealTurn===state.playerId;
  el.classList.toggle('hidden',!active);
  $('game-view').classList.toggle('declaring-envido',!!active);
  if(!active){el.stopWheelHint?.();el.dataset.key='';return;}
  const opponentPoints=bet.reveals?.[otherPlayer(state.playerId)],second=opponentPoints!=null,min=envidoPickerMinimum(room,state.playerId);
  const flower=bet.type==='flor',own=flower?Number(room.flors?.[state.playerId]):second?myEnvidoPoints(room,state.playerId):NaN;
  mountDeclarationWheel(el,{key:`${room.handNumber}:${state.playerId}:${opponentPoints??'first'}`,flower,min,own,goodLabel:second?'SON BUENAS':'',
    onDeclare:button=>runLiveAction(button,()=>revealEnvido()),onGood:button=>runLiveAction(button,()=>revealEnvido(true))});
}
// The number wheel to declare envido or flor points, shared by 1v1 and 2v2 tables. `min` is the lowest
// number that still beats the best one declared, `own` the real flower points, and an empty
// `goodLabel` hides the SON BUENAS (or PASO) button. The chosen number stays in el.dataset.value.
function mountDeclarationWheel(el,{key:baseKey,flower=false,min=0,own=NaN,goodLabel='',onDeclare,onGood}){
  const max=flower?47:37,key=`${max}:${baseKey}`;
  if(el.dataset.key===key)return;el.stopWheelHint?.();el.dataset.key=key;// The flower points are not shown: the wheel starts at 20, or at the rival's number to beat.
  const initial=flower?Math.min(max,Math.max(20,min)):Number.isFinite(own)&&own>=min?own:Math.min(max,Math.max(20,min));el.dataset.value=String(initial);
  el.innerHTML=`<p>Arrastrá los números para seleccionar</p><div class="number-wheel" role="listbox" aria-label="Tantos del ${min} al ${max}">${Array.from({length:Math.max(0,max+1-min)},(_,index)=>{const number=min+index;return `<button role="option" aria-selected="${number===min}" ${''} data-number="${number}">${number}</button>`;}).join('')}</div><div class="declaration-buttons">${min<=max?'<button id="declare-points" class="call-button">DECLARAR <span id="selected-points">'+min+'</span></button>':''}${goodLabel?'<button id="good-points" class="pass-button">'+goodLabel+'</button>':''}</div>`;
  const good=()=>$('good-points')?.addEventListener('click',event=>onGood(event.currentTarget));
  // Nothing left to declare: the best one is the maximum, or my real points (flower or envido) cannot beat
  // it, so declaring would only be a lie that loses anyway. Only SON BUENAS (or PASO).
  const cannotBeatFlower=!!goodLabel&&Number.isFinite(own)&&own<min;
  el.classList.toggle('only-good',min>max||!!cannotBeatFlower);
  if(min>max||cannotBeatFlower){el.querySelector('.number-wheel').classList.add('hidden');$('declare-points')?.remove();el.querySelector('p').textContent=min>max?(flower?'El rival declaró la flor más alta.':'El rival declaró el máximo de tantos.'):flower?'Tu flor no supera la del rival.':goodLabel==='PASO'?'Tu compañero tiene más tantos.':'Tus tantos no superan los del rival.';good();return;}
  const wheel=el.querySelector('.number-wheel');
  const step=()=>wheel.querySelector('[data-number]').getBoundingClientRect().width;
  let hintRunning=false,hintFrame=null;
  const select=number=>{el.dataset.value=String(number);el.querySelectorAll('[data-number]').forEach(button=>{const distance=Math.abs(Number(button.dataset.number)-number);button.setAttribute('aria-selected',String(distance===0));button.dataset.distance=String(Math.min(distance,4));});const label=$('selected-points');if(label)label.textContent=number;};
  const syncWheel=()=>{const buttons=[...wheel.querySelectorAll('[data-number]')],center=wheel.getBoundingClientRect().left+wheel.clientWidth/2;let nearest=null,best=Infinity;buttons.forEach(button=>{const rect=button.getBoundingClientRect(),distance=Math.abs((rect.left+rect.width/2)-center);if(distance<best){best=distance;nearest=button;}const steps=distance/step();button.style.opacity=String(steps<.65?1:steps<1.65?.78:steps<2.65?.48:steps<3.65?.25:.1);});if(nearest&&!hintRunning)select(Math.max(Math.min(max,min),Number(nearest.dataset.number)));};
  const stopHint=()=>{
    if(!hintRunning)return;
    hintRunning=false;cancelAnimationFrame(hintFrame);
    wheel.style.scrollSnapType='';wheel.scrollLeft=(initial-min)*step();select(initial);syncWheel();
  };
  el.stopWheelHint=stopHint;
  wheel.addEventListener('pointerdown',stopHint,{once:true,passive:true});
  wheel.addEventListener('touchstart',stopHint,{once:true,passive:true});
  wheel.addEventListener('keydown',stopHint,{once:true});
  enableMouseWheelDrag(wheel,stopHint,syncWheel);
  wheel.addEventListener('scroll',syncWheel,{passive:true});
  wheel.querySelectorAll('[data-number]').forEach(button=>button.addEventListener('click',()=>{stopHint();select(Number(button.dataset.number));wheel.scrollTo({left:(Number(button.dataset.number)-min)*step(),behavior:'smooth'});}));
  wheel.scrollLeft=(initial-min)*step();select(initial);requestAnimationFrame(syncWheel);
  if(!window.matchMedia('(prefers-reduced-motion: reduce)').matches){
    hintRunning=true;wheel.style.scrollSnapType='none';
    let started=null;
    const animate=now=>{
      if(!hintRunning)return;
      if(el.classList.contains('hidden')||el.dataset.key!==key){stopHint();return;}
      started??=now;
      const progress=Math.min(1,(now-started)/2400);
      wheel.scrollLeft=Math.max(0,initial-min+2*Math.sin(progress*2*Math.PI))*step();syncWheel();
      if(progress<1)hintFrame=requestAnimationFrame(animate);else stopHint();
    };
    hintFrame=requestAnimationFrame(animate);
  }
  $('declare-points')?.addEventListener('click',event=>{stopHint();onDeclare(event.currentTarget);});
  good();
}
function escapeHtml(value='') { return String(value).replace(/[&<>"']/g,(ch)=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch])); }


function updateBotSetup(){
  const enabled=$('play-bot').checked;
  document.querySelectorAll('[data-table-mode]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.tableMode===(enabled?'bot':$('table-mode').value))));
  $('credit-table-settings').classList.toggle('hidden',enabled);
  $('enter-room').textContent=enabled?'Jugar contra Bot':'Crear mesa';
  $('table-stake-available').textContent=String(credits.wallet()?.balance??'—');
  updateStakeControl();
}
function stopBot(){clearTimeout(state.learning?.transition?.timer);$('learning-hint')?.close();state.learning=null;$('learning-toolbar')?.classList.add('hidden');$('game-view').classList.remove('learning-mode');clearTimeout(state.botTimer);state.botTimer=null;state.bot=false;state.botMemory=null;}
async function startBotGame(name){
  if(!await startLocalBotGame())return;
  state.bot=true;state.botDifficulty='hard';
  state.roomCode='BOT1';state.room.targetPoints=Number($('target-points').value);
  state.room.players={player1:{name},player2:{name:'Bot'}};
  try{localStorage.setItem('truco-player-name',name);}catch{}
  // The first hand is dealt here, not in localDealAfterHand: its flower is sung on its own right away too.
  state.dismissedMatchEnd=null;localAction('auto-flor');renderGame();
}
// Estimate the remaining hand from public cards and sampled unseen rival cards.
function botDeck(){
  const suits=[['oro','♦'],['copa','♥'],['espada','♠'],['basto','♣']];
  return suits.flatMap(([name,suit])=>[1,2,3,4,5,6,7,10,11,12].map(rank=>({id:name+'-'+rank,suit,rank})));
}
function botHandOutcome(room,mine,rival,winners,turn,pending=null,forced=null){
  const tricks=winners.map(winner=>({winner})),winner=settleHand(tricks,room);
  if(winner)return winner==='player2'?1:0;
  const cards=turn==='player2'?mine:rival;
  if(!cards.length)return room.mano==='player2'?1:0;
  const choices=forced?cards.filter(card=>card.id===forced.id):cards;
  const outcomes=choices.map(card=>{
    const nextMine=turn==='player2'?mine.filter(c=>c.id!==card.id):mine;
    const nextRival=turn==='player1'?rival.filter(c=>c.id!==card.id):rival;
    if(!pending)return botHandOutcome(room,nextMine,nextRival,winners,otherPlayer(turn),{playerId:turn,card});
    const first=cardStrength(pending.card,room.muestra),second=cardStrength(card,room.muestra);
    const won=first===second?null:first>second?pending.playerId:turn;
    return botHandOutcome(room,nextMine,nextRival,[...winners,won],won||room.mano);
  });
  return turn==='player2'?Math.max(...outcomes):Math.min(...outcomes);
}
function rememberBotCards(room,memory){
  memory.played??=[];
  const cards=[...(room.tricks||[]).flatMap(trick=>trick.played||[]),...(room.trickCards||[])];
  for(const item of cards)if(item.card&&!memory.played.some(card=>card.id===item.card.id))memory.played.push({...item.card});
}
function botRiskAdjustment(room,stake){
  const target=targetPoints(room),mine=target-Number(room.scores?.player2||0),rival=target-Number(room.scores?.player1||0);
  // Avoid risking the match unnecessarily; press a real advantage when it can finish it.
  return (rival<=stake?0.12:rival<=stake*2?0.05:0)-(mine<=stake?0.05:0);
}
// The rival's unplayed cards that fit what the table showed: the cards it played, the envido it
// declared (or its son buenas), and a flor it sang or declared. A rival that played without singing
// flor most likely has none. Only public information is used, never the rival's hidden cards.
function botRivalHands(room,count,unseen){
  const muestra=room.muestra,shown=[...(room.tricks||[]).flatMap(trick=>trick.played||[]),...(room.trickCards||[])].filter(item=>item.playerId==='player1').map(item=>item.card);
  if(!muestra||!count||shown.length+count!==3)return null;
  const bet=room.pendingBet,audit=room.envidoAudit,reveals=audit?.reveals||(bet?.type==='envido'?bet.reveals:null)||{};
  const said=Number.isInteger(reveals.player1)?reveals.player1:null;
  const passed=said==null&&!!audit&&Number.isInteger(reveals.player2)?reveals.player2:null;
  const sangFlor=room.flors?.player1!=null;
  const florSaid=bet?.type==='flor'&&Number.isInteger(bet.reveals?.player1)?bet.reveals.player1:sangFlor&&room.florCompared?Number(room.flors.player1):null;
  const quietFlor=room.practiceRules?.flor!==false&&!sangFlor&&shown.length>0;
  if(said==null&&passed==null&&!sangFlor&&!quietFlor)return null;
  const fits=[],weights=[];
  const visit=(start,combo)=>{
    if(combo.length===count){
      const full=[...shown,...combo],flower=hasFlor(full,muestra);
      if(said!=null&&(flower||handEnvido(full,muestra)!==said))return;
      if(passed!=null&&handEnvido(full,muestra)>passed)return;
      if(sangFlor&&!flower)return;
      if(florSaid!=null&&florValue(full,muestra)!==florSaid)return;
      fits.push(combo);weights.push(quietFlor&&flower?0.15:1);return;
    }
    for(let i=start;i<unseen.length;i++)visit(i+1,[...combo,unseen[i]]);
  };
  visit(0,[]);
  if(!fits.length)return null;
  const total=weights.reduce((sum,weight)=>sum+weight,0);
  return random=>{let pick=random()*total;for(let i=0;i<fits.length;i++){pick-=weights[i];if(pick<0)return fits[i];}return fits.at(-1);};
}
function assessBotHand(room,hand,level,memory,random=Math.random){
  rememberBotCards(room,memory);
  const played=room.trickCards||[],pending=played.length===1?played[0]:null;
  const known=new Set([...hand,...(memory.played||[]),...played.map(item=>item.card),room.muestra].filter(Boolean).map(card=>card.id));
  const unseen=botDeck().filter(card=>!known.has(card.id));
  const count=Math.max(0,3-(room.tricks||[]).length-played.filter(item=>item.playerId==='player1').length);
  const samples=level==='hard'?144:level==='normal'?72:36;
  const totals=new Map(hand.map(card=>[card.id,0]));
  const winners=(room.tricks||[]).map(trick=>trick.winner);
  // The hard bot reasons from what the rival declared and played; the others guess blindly.
  const rivalHand=level==='hard'?botRivalHands(room,count,unseen):null;
  let wins=0;
  for(let sample=0;sample<samples;sample++){
    const pool=[...unseen],rival=rivalHand?[...rivalHand(random)]:[];
    if(!rivalHand)for(let i=0;i<count&&pool.length;i++)rival.push(pool.splice(Math.min(pool.length-1,Math.floor(random()*pool.length)),1)[0]);
    const turn=pending?otherPlayer(pending.playerId):room.turn||room.mano;
    if(turn==='player2'){
      let best=0;
      for(const card of hand){const result=botHandOutcome(room,hand,rival,winners,turn,pending,card);totals.set(card.id,totals.get(card.id)+result);best=Math.max(best,result);}
      wins+=best;
    }else wins+=botHandOutcome(room,hand,rival,winners,turn,pending);
  }
  return {chance:wins/samples,cards:hand.map(card=>({card,chance:totals.get(card.id)/samples}))};
}
// The policy never receives the rival's hand or the original deal.
function chooseBotDecision(room,hand,level,memory,random=Math.random){
  const me='player2',bet=room.pendingBet,flower=roomHasFlor(room,hand);
  const tantos=handEnvido(hand,room.muestra);
  const easy=level==='easy',hard=level==='hard';
  let assessment;
  const evaluate=()=>assessment||(assessment=assessBotHand(room,hand,level,memory,random));
  if(bet?.revealMode){
    if(bet.revealTurn!==me)return null;
    // Flower declarations use the flower's points; the bot only says son buenas when it does not beat the mano.
    if(bet.type==='flor'){const value=Number(room.flors?.[me])||0;return {kind:'reveal',value,good:room.mano!==me&&value<=Number(bet.reveals?.[room.mano])};}
    return {kind:'reveal',value:tantos,good:room.mano!==me&&tantos<=Number(bet.reveals?.[room.mano])};
  }
  if(bet&&bet.responder!==me)return null;
  // Flor is sung on the bot's own turn before its first card, or as it answers a call; never during the rival's turn.
  if((bet||room.turn===me)&&hand.length===3&&flower&&room.flors?.[me]==null)return {kind:'action',value:'flor'};
  if(bet){
    if(bet.type==='flor'){
      if(bet.single)return {kind:'action',value:flower?'yes':'no'};
      const value=room.flors?.[me]||0;
      if(hard&&value>=38&&!memory.florRaised&&bet.called!=='falta'&&!(bet.called==='conflor'&&bet.defended)){
        memory.florRaised=true;return {kind:'action',value:bet.called==='conflor'?'raise-faltaflor':'raise-conflor'};
      }
      return {kind:'action',value:bet.called==='falta'&&value<32?'no':'yes'};
    }
    if(bet.type==='envido'){
      
      const raise=envidoRaiseKinds(bet).find(kind=>kind!=='envido');
      if(hard&&tantos>=32&&!memory.envidoRaised&&raise){
        memory.envidoRaised=true;return {kind:'action',value:'raise-'+raise};
      }
      const threshold=(bet.called==='falta'?30:bet.called==='real'?26:23)+Math.round(botRiskAdjustment(room,bet.stake)*20);
      return {kind:'action',value:(easy?random()<0.65:tantos>=threshold)?'yes':'no'};
    }
    if(bet.type==='truco'){
      if(!memory.envidoCalled&&tantos>=27&&canCallFirstRoundEnvido(room,me,hand)){
        memory.envidoCalled=true;return {kind:'action',value:'envido'};
      }
      const chance=evaluate().chance;
      if(chance===0)return {kind:'action',value:'no'};
      if(hard&&bet.stake<4&&chance>=(bet.stake===2?0.84:0.93)+botRiskAdjustment(room,bet.stake+1))return {kind:'action',value:'raise'};
      const threshold=bet.stake>=4?0.68:bet.stake>=3?0.56:0.44;
      const accepts=easy?chance>=0.3&&random()<0.65:chance>=threshold+(hard?0.04:0)+botRiskAdjustment(room,bet.stake);
      return {kind:'action',value:accepts?'yes':'no'};
    }
    return null;
  }
  if(room.turn!==me||!hand.length)return null;
  if(!memory.envidoCalled&&canCallFirstRoundEnvido(room,me,hand)){
    memory.envidoCalled=true;
    if(easy?random()<0.4:tantos>=25)return {kind:'action',value:hard&&tantos>=33?'real':'envido'};
  }
  const trucoLevel=Number(room.trucoLevel)||1;
  if(!state.learning?.guided&&trucoLevel<4&&(trucoLevel===1||room.lastTrucoCaller!==me)&&!memory.trucoCalled){
    const chance=evaluate().chance;
    if(chance>=(trucoLevel===1?0.7:trucoLevel===2?0.82:0.92)+botRiskAdjustment(room,trucoLevel+1)&&(easy?random()<0.25:true)){memory.trucoCalled=true;return {kind:'action',value:trucoLevel===1?'truco':trucoLevel===2?'retruco':'vale4'};}
  }
  const sorted=[...hand].sort((a,b)=>cardStrength(a,room.muestra)-cardStrength(b,room.muestra));
  let card;
  if(easy)card=hand[Math.min(hand.length-1,Math.floor(random()*hand.length))];
  else if(!easy){
    const options=evaluate().cards.sort((a,b)=>b.chance-a.chance||cardStrength(a.card,room.muestra)-cardStrength(b.card,room.muestra));
    card=options[0].card;
  }
  return {kind:'play',card};
}
function scheduleBot(){
  const room=state.room;
  if(!state.bot||!room){clearTimeout(state.botTimer);state.botTimer=null;return;}
  const key=(room.matchNumber||1)+':'+room.handNumber;
  if(state.botMemory?.key!==key)state.botMemory={key,played:[]};
  rememberBotCards(room,state.botMemory);
  if(state.botActing||state.learning?.paused){clearTimeout(state.botTimer);state.botTimer=null;return;}
  if(room.resolvingTrick||room.pendingNextHand||room.status==='revealing'){clearTimeout(state.botTimer);state.botTimer=null;return;}
  // Whoever's turn it is sings their flower now (the human too, before they act).
  if(room.status==='started'&&localAction('auto-flor'))return;
  const ready=room.status==='drawing'?!room.openingDraw?.cards?.player2:
    room.status==='complete'?room.rematch?.status==='pending'&&room.rematch.requester==='player1':
    room.status==='started'&&(room.pendingBet?(room.pendingBet.revealMode?room.pendingBet.revealTurn==='player2':room.pendingBet.responder==='player2'):room.turn==='player2');
  if(!ready){clearTimeout(state.botTimer);state.botTimer=null;return;}
  const actionKey=room.status==='drawing'?key+':draw:'+room.openingDraw?.endsAt:
    room.status==='complete'?key+':rematch:'+room.rematch?.id:
    key+':'+turnClockKey(room)+':'+room.trucoLevel+':'+(room.flors?.player2??'');
  if(state.botTimer&&state.botTimerRoom===room&&state.botTimerKey===actionKey)return;
  clearTimeout(state.botTimer);state.botTimerRoom=room;state.botTimerKey=actionKey;
  const delay=3000;
  state.botTimer=setTimeout(()=>{
    state.botTimer=null;if(!state.bot||state.room!==room||state.learning?.paused)return;
    const action=room.status==='drawing'?{kind:'draw'}:room.status==='complete'?{kind:'rematch'}:
      chooseBotDecision(room,[...localHand('player2')],state.botDifficulty,state.botMemory);
    if(!action)return;
    const human=state.playerId;state.botActing=true;state.playerId='player2';state.hand=[...localHand('player2')];
    try{
      if(action.kind==='draw')drawOpeningCard();
      else if(action.kind==='rematch')respondRematch('accept');
      else if(action.kind==='reveal')revealEnvido(action.good,action.value);
      else if(action.kind==='play')localPlay(action.card);
      else localAction(action.value);
    }finally{
      state.playerId=human;state.hand=state.room?.status==='drawing'?[]:[...localHand(human)];state.botActing=false;renderGame();
    }
  },delay);
}

async function startLocalBotGame() {
  const role='player1',deviceMode='two';
  if(!await prepareCardImages())return false;
  forgetRoomSeat();
  stopBot();state.lobbyUnsubscribe?.();state.lobbyUnsubscribe=null;
  if(state.unsubscribe)state.unsubscribe();
  if(state.privateUnsubscribe)state.privateUnsubscribe();
  state.unsubscribe=null;state.privateUnsubscribe=null;state.privateHandKey=null;
  clearTimeout(state.resolutionTimer);state.resolutionTimer=null;state.resolutionTimerKey=null;
  drawInFlight=false;finishingDraw=false;
  state.localGame=true;state.roomCode='BOT1';state.playerId=role;const deck=shuffleDeck();
  state.localHands={player1:deck.slice(0,3),player2:deck.slice(3,6)};state.localOriginalHands=structuredClone(state.localHands);state.hand=[...state.localHands[role]];
  state.room={deviceMode,status:'started',createdAt:Date.now(),targetPoints:30,muestra:deck[6],table:{name:'La mesa'},players:{player1:{name:cleanName($('player-name').value,'Jugador')},player2:{name:'Bot'}},scores:{player1:0,player2:0},handNumber:1,deckCount:34,turn:'player1',mano:'player1',trickNo:1,trickCards:[],tricks:[],feed:[],playedCount:0,trucoLevel:1,lastTrucoCaller:null,pendingBet:null,flors:{},envidoClosed:false};
  state.room.dealer='player2';state.room.openingDraw=null;countHandFlowers(state.room);
  state.localTruth={player1:handEnvido(state.localHands.player1,deck[6]),player2:handEnvido(state.localHands.player2,deck[6])};
  $('game-room-code').textContent='CONTRA BOT';renderGame();showView('game-view');return true;
}
function localHand(player){return state.localHands?.[player]||[];}
function localFeed(text){state.room.feed=[{text,time:Date.now()},...(state.room.feed||[])].slice(0,8);const notice=makeCallNotice(text);if(notice)state.room.callNotice=notice;}
function localScore(player,points,description){
  const amount=Math.max(0,Number(points)||0);if(!amount)return;
  const before={...state.room,scores:{...state.room.scores}};
  state.room.scores[player]=Math.min(targetPoints(state.room),(state.room.scores[player]||0)+amount);
  state.room.handScoreEntries=scoringEntries(before,state.room.scores,description);
  queueLearningPoints(before,state.room.scores,state.room.handScoreEntries);
  localFeed(`${state.room.players[player].name} ${description} (+${amount}).`);
  if(state.room.scores[player]>=targetPoints(state.room)){state.room.status='complete';state.room.lastHandScore=buildHandSummary(before,state.room.scores,description,null);state.room.handScoreHistory=handScoreHistory(state.room,state.room.lastHandScore);}
}
// declared: the winner of the declarations, when the players already declared their flowers.
function localResolveFlor(bet,declared=null){
  const values=state.room.flors||{};if(values.player1==null||values.player2==null)return;
  // Declared points are checked when the hand ends, as with the envido (see florAuditResult).
  if(declared&&bet.reveals){
    const room=state.room,stake=bet.stake||3,order=[room.mano,otherPlayer(room.mano)].filter(p=>bet.reveals[p]!=null);
    room.florAudit={reveals:{...bet.reveals},order,stake,called:bet.called||'flor',winner:declared};
    Object.assign(room,{florWinner:declared,florCompared:true,pendingBet:bet.suspendedBet||null,envidoClosed:true,florSettled:true});
    // Flor points that would end the match: the hand stops and the points are checked first.
    if((Number(room.scores?.[declared])||0)+stake>=targetPoints(room)){Object.assign(room,{pendingBet:null,turn:null,turnClock:null,pendingNextHand:{id:'flor:'+crypto.randomUUID(),winner:declared,foldPoints:0,endsAt:gameTime()+(state.learning?3000:NEXT_HAND_PAUSE_MS),message:'Se verifican los puntos de la flor.'}});scheduleLocalNextHand(room);}
    return;
  }
  const winner=declared||(values.player1===values.player2?(state.room.mano||'player1'):(values.player1>values.player2?'player1':'player2'));
  localScore(winner,bet.stake||3,ptsText(bet.stake||3)+' por flor');
  state.room.florWinner=winner;state.room.florCompared=bet.called==='conflor'||bet.called==='falta';state.room.pendingBet=bet.suspendedBet||null;state.room.envidoClosed=true;state.room.florSettled=true;
}
function localCallAction(kind){
  if(state.learning?.paused)return;
  const room=state.room,caller=state.playerId;if(!room||room.status!=='started'||room.resolvingTrick||room.pendingNextHand||!localHand(caller).length)return;
  const other=otherPlayer(caller),pending=room.pendingBet;
  const overTruco=pending?.type==='truco'&&pending.responder===caller;
  
  if(pending&&!overTruco){toast('Respondé el canto.');return;}
  if(!overTruco&&room.turn!==caller)return;
  if(['envido','real','falta'].includes(kind)){
    if(!canCallFirstRoundEnvido(room,caller,localHand(caller))){toast('El envido está cerrado o hay flor.');return;}
    // Two points from winning: any envido call (a bot's, an older app's) is played as an envido.
    if(faltanParaGanar(room)===2)kind='envido';
    const base=pending?.type==='envido'?(pending.stake||0):0;
    room.pendingBet={type:'envido',caller,responder:other,stake:envidoBetPoints(room,kind,base),accepted:base,called:kind,calls:[kind],reveals:{},suspendedBet:overTruco?pending:null};
    queueLearningAction(kind);localFeed(`${room.players[caller].name} canta ${kind==='real'?'real envido':kind==='falta'?'falta envido':'envido'}.`);renderGame();return;
  }
  if(['truco','retruco','vale4'].includes(kind)){
    const wanted={truco:2,retruco:3,vale4:4}[kind],level=Number(room.trucoLevel)||1;
    if(pending||wanted!==level+1||level>=4||(level>1&&room.lastTrucoCaller===caller)){toast('Ese canto no está disponible.');return;}
    room.pendingBet={type:'truco',caller,responder:other,stake:wanted};room.lastTrucoCaller=caller;
    queueLearningTrucoCall(wanted,caller);
    localFeed(`${room.players[caller].name} canta ${kind==='vale4'?'vale cuatro':kind}.`);renderGame();
  }
}
function localAnswerAction(answer){
  if(state.learning?.paused)return;
  if(state.room?.turnClock?.key===turnClockKey()&&turnClockRemaining(state.room.turnClock).expired){renderTurnTimer();return;}
  const room=state.room,bet=room?.pendingBet,player=state.playerId;if(!bet)return;
  if(bet.type==='envido'&&bet.revealMode&&answer==='yes'){
    revealEnvido();return;
  }
  if(bet.responder!==player)return;
  if(bet.type==='envido'&&roomHasFlor(room,localHand(player))){toast('Tenés flor. Cantá flor.');return;}
  if(bet.type==='flor'&&!florAnswers(bet,roomHasFlor(room,localHand(player))).some(([action])=>action===answer))return;
  if(bet.type==='flor'&&bet.single&&answer==='yes'){localAction('flor');return;}
  if(answer==='raise'&&bet.type==='truco'){
    // Raising accepts the call it answers: from now on the hand is worth at least that.
    const value=bet.stake===2?3:4;room.trucoLevel=bet.stake;room.pendingBet={...bet,caller:player,responder:bet.caller,stake:value};room.lastTrucoCaller=player;queueLearningTrucoCall(value,player);localFeed(`${room.players[player].name} canta ${value===3?'retruco':'vale cuatro'}.`);renderGame();return;
  }
  if(answer.startsWith('raise-')&&bet.type==='envido'){
    const kind=answer.slice(6);if(!envidoRaiseKinds(bet).includes(kind))return;
    const value=envidoBetPoints(room,kind,bet.stake);
    room.pendingBet={...bet,caller:player,responder:bet.caller,accepted:bet.stake,stake:value,called:kind,calls:[...(bet.calls||[bet.called||'envido']),kind],reveals:{}};queueLearningAction(answer);localFeed(`${room.players[player].name} canta ${kind==='falta'?'falta envido':kind==='real'?'real envido':'envido'}.`);renderGame();return;
  }
  if(bet.type==='flor'&&(answer==='raise-conflor'||answer==='raise-faltaflor')){
    const kind=answer==='raise-faltaflor'?'falta':'conflor',value=florBetPoints(room,kind);room.flors={...room.flors,[player]:florValue(localHand(player),room.muestra)};room.pendingBet={...bet,single:false,defended:!bet.single&&bet.called==='flor',caller:player,responder:bet.caller,accepted:bet.stake,stake:value,called:kind,calls:[...(bet.calls||[bet.called||'flor']),kind]};queueLearningAction(answer);localFeed(`${room.players[player].name} responde ${kind==='conflor'?'con flor envido':'contra flor al resto'}.`);renderGame();return;
  }
  if(answer==='yes'||answer==='no')queueLearningAction(answer,bet);
  if(answer==='no'){
    localFeed(`${room.players[player].name} ${bet.type==='flor'&&bet.single?'responde: tiene':'no quiere'}.`);
    const points=bet.type==='truco'?Math.max(1,(bet.stake||2)-1):bet.type==='flor'?declinedFlorPoints(bet):(bet.accepted||1);
    if(bet.type==='truco'){Object.assign(room,declinedTrucoChanges(room,player));renderGame();scheduleLocalNextHand(room);return;}
    // A declined flor call is won by who called it: that flower is the one shown when the hand ends, even if the other is higher.
    if(bet.type==='flor'){room.florSettled=true;if(room.flors?.[bet.caller]!=null)room.florWinner=bet.caller;}
    localScore(bet.caller,points,`${bet.type==='envido'?'Envido':bet.type==='flor'?'Flor':'Truco'} no querido por ${room.players[player].name}`);room.pendingBet=bet.suspendedBet||null;room.envidoClosed=true;renderGame();return;
  }
  if(bet.type==='envido'){
    room.pendingBet={...bet,reveals:{},revealMode:true,revealTurn:room.mano};localFeed(`${room.players[player].name} quiere. Declara primero ${room.players[room.mano].name}.`);renderGame();return;
  }
  if(bet.type==='flor'){
    // Two flowers in play: the mano declares first, then the other one beats it or says son buenas.
    // "La mía es flor": play goes on and the higher flower takes the stake when the hand ends.
    if(room.flors?.player1!=null&&room.flors?.player2!=null&&bet.called==='flor'){room.florDeferred=bet.stake||3;room.pendingBet=bet.suspendedBet||null;room.envidoClosed=true;localFeed(`${room.players[player].name} responde: la mía es flor.`);renderGame();return;}
    if(room.flors?.player1!=null&&room.flors?.player2!=null){room.pendingBet={...bet,reveals:{},revealMode:true,revealTurn:room.mano};localFeed(`${room.players[player].name} quiere. Declara primero ${room.players[room.mano].name}.`);renderGame();return;}
    localFeed(`${room.players[player].name} quiere.`);localResolveFlor(bet);renderGame();return;
  }
  room.trucoLevel=bet.stake;room.pendingBet=null;localFeed(`${room.players[player].name} dice QUIERO`);renderGame();
}
function localAction(action){
  if(state.learning?.paused)return;
  if(action==='auto-flor'){
    // A flower is sung for its holder when their turn comes (to play, or to answer a call),
    // never on the rival's turn. The first one sung opens the flor; the other holder answers it.
    // Returns whether it was sung now.
    const room=state.room;
    // In Aprender the player practises singing the flower: there it stays manual.
    if(state.learning||state.singingAutoFlor||room?.status!=='started'||room.resolvingTrick||room.pendingNextHand||Object.keys(room.flors||{}).length||room.florSettled)return false;
    // Two friends' notebook is still on the table: the flower waits until it leaves.
    if(gameTime()<Number(room.introUntil||0))return false;
    const bet=room.pendingBet;if(bet?.revealMode||bet?.type==='flor')return false;
    const holder=bet?bet.responder:room.turn;
    if(!holder||localHand(holder).length!==3||!roomHasFlor(room,localHand(holder)))return false;
    // Answering an envido, the flower waits a second so the caller first sees their own call.
    if(bet?.type==='envido'&&holder===bet.responder){
      if(!Number.isFinite(bet.florAt))bet.florAt=Date.now()+1000;
      const wait=bet.florAt-Date.now();
      if(wait>0){clearTimeout(state.florTimer);state.florTimer=setTimeout(()=>{if(state.room?.pendingBet?.florAt===bet.florAt){localAction('auto-flor');renderGame();}},wait+20);return true;}
    }
    const current=state.playerId,hand=state.hand,acting=state.botActing;
    state.singingAutoFlor=true;state.botActing=true;state.playerId=holder;state.hand=[...localHand(holder)];
    try{localAction('flor');}finally{state.playerId=current;state.hand=hand;state.botActing=acting;state.singingAutoFlor=false;}
    renderGame();return true;
  }
  // A hand dealt outside localDealAfterHand sings it before its first move (singing it by hand needs no wait).
  if(action!=='flor'&&localAction('auto-flor'))return;
  if(action==='reveal')localAnswerAction('yes');
  else if(action==='flor'){
    // Already sung for them (it is automatic on their turn): pressing FLOR again changes nothing.
    const room=state.room,player=state.playerId;if(room.flors?.[player]!=null&&!state.singingAutoFlor){renderGame();return;}if(localHand(player).length!==3||room.flors?.[player]!=null||!roomHasFlor(room,localHand(player))){toast('No tenés flor.');return;}
    const overEnvido=room.pendingBet?.type==='envido'&&room.pendingBet.responder===player;
    const other=otherPlayer(player);room.flors={...(room.flors||{}),[player]:florValue(localHand(player),room.muestra)};room.envidoClosed=true;
    const suspendedBet=room.pendingBet?.type==='truco'?room.pendingBet:(room.pendingBet?.suspendedBet||null);
    room.pendingBet={type:'flor',called:'flor',single:!room.flors[other],caller:player,responder:other,stake:3,accepted:0,suspendedBet};
    queueLearningAction('flor');localFeed(`${room.players[player].name} canta flor.`);
    // A rival without a flower has nothing to answer: the flower scores now, the call shows for 3 s and play goes on.
    if(room.flors[other]==null&&!roomHasFlor(room,localHand(other))){
      if(room.callNotice)room.callNotice={...room.callNotice,duration:3000};
      // A flower that wins the match: "Flor" shows for 3 s, then the hand ends with the flower on view
      // (its 3 points are added when the hand is settled).
      if((Number(room.scores?.[player])||0)+3>=targetPoints(room)){
        Object.assign(room,{pendingBet:null,turn:null,turnClock:null,pendingNextHand:{id:'flor:'+crypto.randomUUID(),winner:player,foldPoints:0,endsAt:gameTime()+(state.learning?3000:NEXT_HAND_PAUSE_MS),message:room.players[player].name+' canta flor.'}});
      }else{
        room.florSettled=true;room.pendingBet=suspendedBet;
        localScore(player,3,'3 puntos por flor');
      }
    }
    renderGame();
  } else if(['yes','no','raise'].includes(action)||action.startsWith('raise-'))localAnswerAction(action);
  else localCallAction(action);
}
function localPlay(card,launchOrigin=null) {
  if(state.learning?.paused)return;
  if(localAction('auto-flor'))return;
  if(state.room?.turnClock?.key===turnClockKey()&&turnClockRemaining(state.room.turnClock).expired){renderTurnTimer();return;}
  const player=state.playerId;
  const pause=pauseMessage();if(pause){renderRoundPauseTimer();shakeTurnBadge();return;}
  if(state.room.status!=='started')return;
  if(state.room.pendingBet){shakeTurnBadge();return;}
  if(state.room.turn!==player){shakeTurnBadge();return;}
  if(mustSingFlor(state.room,player,localHand(player))){toast('Tenés flor. Cantá flor antes de tirar una carta.');return;}
  if(state.learning){state.room.callNotice=null;receivedCallNotices.delete(`${state.roomCode}:player1`);receivedCallNotices.delete(`${state.roomCode}:player2`);}
  animatePlayedHandCard(card,launchOrigin);
  state.localHands[player]=(state.localHands[player]||[]).filter((item)=>item.id!==card.id);state.hand=[...state.localHands[player]];state.room.playedCount=(state.room.playedCount||0)+1;
  state.room.trickCards=[...(state.room.trickCards||[]),{playerId:player,name:state.room.players[player].name,card}];state.room.deckCount--;
  if(state.room.trickCards.length===2){
    const first=state.room.trickCards[0],second=state.room.trickCards[1],winner=cardStrength(first.card,state.room.muestra)===cardStrength(second.card,state.room.muestra)?null:(cardStrength(first.card,state.room.muestra)>cardStrength(second.card,state.room.muestra)?first.playerId:second.playerId);
    state.room.tricks=[...(state.room.tricks||[]),{winner,played:[...state.room.trickCards]}];
    const handWinner=settleHand(state.room.tricks,state.room);
    if(winner)state.room.feed.unshift({text:`${state.room.players[winner].name} se lleva la ronda.`,time:Date.now()});
    state.room.resolvingTrick=true;state.room.resolutionId=crypto.randomUUID();state.room.resolutionEndsAt=gameTime()+(state.learning?PRACTICE_PAUSE_MS:TRICK_PAUSE_MS);state.room.resolvedTrickWinner=winner;state.room.handComplete=!!handWinner;
    const resolvingRoom=state.room;
    scheduleLocalTransition(resolvingRoom,()=>{if(!state.localGame||state.room!==resolvingRoom)return;state.room.resolvingTrick=false;state.room.resolutionEndsAt=null;state.room.handComplete=false;state.room.trickCards=[];if(handWinner){localFinishHand(handWinner,state.room.trucoLevel||1);return;}else{state.room.turn=winner||state.room.mano;state.room.trickNo++;}state.hand=[...(state.localHands[state.playerId]||[])];renderGame();},state.learning?PRACTICE_PAUSE_MS:TRICK_PAUSE_MS);
  }else state.room.turn=player==='player1'?'player2':'player1';
  renderGame();
}
function localFinishHand(winner,points,ending='rounds'){
  // Whoever said wrong flor points also loses the hand, as with the envido.
  const florLie=florAuditResult(state.room,state.localOriginalHands||{});
  if(florLie.liars.length){winner=florLie.winner;points=Number(points)||Number(state.room.trucoLevel)||1;}
  const room=state.room,before={...room,scores:{...room.scores}},groups=buildEndEvidence(room,state.localOriginalHands||{}),auditResult=envidoAuditResult(room,state.localTruth||{});
  room.scores=settleAuditedHand(room,room.scores,state.localTruth||{},winner,points);room.envidoAudit=null;
  room.scores=capScores(room,settleSingleFlor(room,room.scores));
  if(room.florAudit)room.florAudit={...room.florAudit,settled:true};
  const loserName=room.players[otherPlayer(winner)]?.name||'El rival';
  const reason=florLie.liars.length?`${trucoPointsText(points,room.trucoLevel)} (${room.players[florLie.liars[0]].name} dijo mal los puntos de la flor)`:auditResult.liars.length?`${trucoPointsText(points,room.trucoLevel)} (${room.players[auditResult.liars[0]].name} dijo mal los puntos del envido)`:ending==='fold'?`${loserName} se fue al mazo: ${ptsText(points)}${Number(room.trucoLevel)>1?' del '+trucoName(room.trucoLevel):''}`:ending==='declined'?`${ptsText(points)} por ${trucoName(Number(points)+1)} no querido`:ending==='timeout'?`${loserName} no jugó a tiempo: ${ptsText(points)}`:ending==='flor'?'3 puntos por flor':'';
  room.lastHandScore=buildHandSummary(before,room.scores,reason,state.localTruth||{});room.handScoreEntries=[];
  if(florLie.liars.length)localFeed(`${room.players[florLie.liars[0]].name} dijo mal los puntos de la flor: dijo ${before.florAudit.reveals[florLie.liars[0]]} y tenía ${florLie.truth[florLie.liars[0]]}.`);
  room.handScoreHistory=handScoreHistory(room,room.lastHandScore);
  queueLearningPoints(before,room.scores,room.lastHandScore.entries);
  if(state.learning?.stage===0){state.learning.completedHands=(state.learning.completedHands||0)+1;if(state.learning.completedHands>=3&&!state.learning.hasCalledTruco){state.learning.trucoReminderPending=true;state.learning.trucoReminderAfterHand=room.handNumber;}}
  if(groups.length){localShowEvidence(groups);renderGame();return;}
  localDealAfterHand();
}
function localShowEvidence(groups){
  const room=state.room,delay=state.learning?PRACTICE_PAUSE_MS:REVEAL_PAUSE_MS;
  room.status='revealing';room.pendingBet=null;room.trickCards=[];room.turn=null;room.endReveal={id:crypto.randomUUID(),endsAt:gameTime()+delay,groups};
  scheduleLocalTransition(room,()=>{if(!state.localGame||state.room!==room||room.status!=='revealing')return;localDealAfterHand();},delay);
}
function localDealAfterHand(){
  if(state.learning&&(state.learning.scoreMessages?.length||state.learning.activeScoreMessage)){
    state.learning.afterScoreMessage=localDealAfterHand;renderGame();return;
  }
  if(finishLearningHand())return;
  const room=state.room;
  if(Math.max(...Object.values(room.scores))>=targetPoints(room)){room.status='complete';room.pendingBet=null;room.endReveal={done:true};renderGame();return;}
  let deck=learningDeck(room);
  for(let tries=0;tries<60&&!florDealAllowed(room,deck);tries++)deck=learningDeck(room);
  const mano=otherPlayer(room.mano);
  state.localHands={player1:deck.slice(0,3),player2:deck.slice(3,6)};
  state.localOriginalHands=structuredClone(state.localHands);
  state.localTruth={player1:handEnvido(state.localHands.player1,deck[6]),player2:handEnvido(state.localHands.player2,deck[6])};
  Object.assign(room,{status:'started',resolutionEndsAt:null,resolvingTrick:false,endReveal:null,mano,dealer:otherPlayer(mano),turn:mano,handNumber:room.handNumber+1,tricks:[],trickCards:[],trickNo:1,muestra:deck[6],deckCount:33,playedCount:0,trucoLevel:1,pendingBet:null,lastTrucoCaller:null,flors:{},florCompared:false,florSettled:false,florDeferred:null,florWinner:null,florAudit:null,envidoClosed:false,callNotice:null});
  countHandFlowers(room);
  state.hand=[...state.localHands[state.playerId]];
  localFeed(`${room.players[room.dealer].name} reparte. Empieza ${room.players[mano].name}.`);localAction('auto-flor');renderGame();
}


function opponentCardCount(room,playerId=otherPlayer(state.playerId)){
  if(!room||room.status!=='started')return 0;
  const count=room.handCounts?.[playerId];
  if(Number.isInteger(count)&&count>=0&&count<=3)return count;
  // Only public plays are counted; an opponent's private hand is never read.
  const played=new Set();
  for(const item of [...(room.tricks||[]).flatMap(trick=>trick.played||[]),...(room.trickCards||[])]){
    if(item.playerId===playerId&&item.card?.id)played.add(item.card.id);
  }
  return Math.max(0,3-played.size);
}
// Your sung flor sits just right of your cards, in 1v1 and 2v2 alike.
function placeMyFlor(){
  const flor=$('my-flor'),room=state.room;if(!flor)return;
  const cards=[...$('hand').querySelectorAll('.hand-card')];
  const show=!!room&&room.status==='started'&&room.flors?.[state.playerId]!=null&&cards.length>0&&$('game-view').classList.contains('active');
  flor.classList.toggle('hidden',!show);if(!show)return;
  if(!flor.innerHTML)flor.innerHTML=$('opponent-flor').innerHTML;
  requestAnimationFrame(()=>{
    const rects=[...$('hand').querySelectorAll('.hand-card')].map(card=>card.getBoundingClientRect()).filter(rect=>rect.width);if(!rects.length)return;
    const base=(flor.offsetParent||document.body).getBoundingClientRect();
    flor.style.left=(Math.max(...rects.map(rect=>rect.right))-base.left+4)+'px';
    flor.style.top=((Math.min(...rects.map(rect=>rect.top))+Math.max(...rects.map(rect=>rect.bottom)))/2-base.top)+'px';
  });
}
globalThis.addEventListener?.('resize',()=>placeMyFlor());
// The back that player won and uses, seen by everyone (none: the one of this device).
function backClass(person){const id=person?.uid?profiles.backOf(profiles.profileOf(person.uid,person.name)):null;return id?' backs-'+id:'';}
function showRivalBack(){
  const hand=$('opponent-hand');if(!hand||!state.room||!state.playerId)return;
  const cls=backClass(state.room.players?.[otherPlayer(state.playerId)]).trim();
  for(const old of [...hand.classList])if(old.startsWith('backs-')&&old!==cls)hand.classList.remove(old);
  if(cls)hand.classList.add(cls);
}
function renderOpponentHand(room){
  const hand=$('opponent-hand');if(!hand)return;
  const count=opponentCardCount(room),name=room.players?.[otherPlayer(state.playerId)]?.name||'Tu rival';
  hand.setAttribute('aria-label',`${name}: ${count} ${count===1?'carta':'cartas'} boca abajo`);
  while(hand.children.length>count)hand.lastElementChild.remove();
  while(hand.children.length<count){const card=document.createElement('i');card.className='opponent-card-back';card.setAttribute('aria-hidden','true');hand.append(card);}
  [...hand.children].forEach((card,index)=>{
    card.style.setProperty('--fan-index',index-(count-1)/2);
  });
  showRivalBack();
  // The rival sang flor this hand.
  const flor=$('opponent-flor'),sang=room.flors?.[otherPlayer(state.playerId)]!=null&&room.status==='started';
  flor.classList.toggle('hidden',!sang);flor.setAttribute('aria-label',sang?`${name} cantó flor`:'');
}
function syncMobileGameHeader(){
  const badge=$('turn-badge'),parent=document.querySelector('.game-topbar');
  if(parent&&badge.parentElement!==parent)parent.append(badge);
}
function readMobileTallyPosition(){
  try{const p=JSON.parse(localStorage.getItem('truco-mobile-tally-position'));if(p&&Number.isFinite(p.x)&&Number.isFinite(p.y))return {x:Math.max(0,Math.min(1,p.x)),y:Math.max(0,Math.min(1,p.y))};}catch{}
  return null;
}
function mobileTallyCoordinates(position,width,height,markerWidth,markerHeight){
  return {x:6+Math.max(0,Math.min(1,position.x))*Math.max(0,width-markerWidth-12),y:6+Math.max(0,Math.min(1,position.y))*Math.max(0,height-markerHeight-12)};
}
// The tally stays where it was dragged only for that match: every new match (new table or rematch) starts it
// back at the top left. The match it belongs to is kept too, so a reload in the middle of a match keeps it.
function tallyMatchKey(){
  const r=state.room;if(!r)return '';
  return (state.localGame?'local':state.roomCode||'')+':'+(r.createdAt||'')+':'+(r.creditMatch?.id||'')+':'+(r.matchNumber||0);
}
function syncTallyMatch(){
  const key=tallyMatchKey();if(!key)return;
  let saved='';try{saved=localStorage.getItem('truco-mobile-tally-match')||'';}catch{}
  if(saved===key)return;
  mobileTallyPosition=null;
  try{localStorage.removeItem('truco-mobile-tally-position');localStorage.setItem('truco-mobile-tally-match',key);}catch{}
}
function applyMobileTallyPosition(){
  const marker=document.querySelector('.mobile-score'),felt=$('felt-area');if(!marker||!felt)return;
  if(!mobileTallyDrag)syncTallyMatch();
  marker.classList.toggle('tally-moved',!!mobileTallyPosition);
  if(!mobileTallyPosition)return;
  const bounds=felt.getBoundingClientRect(),rect=marker.getBoundingClientRect();
  const p=mobileTallyCoordinates(mobileTallyPosition,bounds.width,bounds.height,rect.width,rect.height);
  marker.style.setProperty('--tally-user-x',p.x+'px');marker.style.setProperty('--tally-user-y',p.y+'px');
}
function installMobileTallyDrag(marker){
  marker.title='Arrastrá para mover. Tocá para ver el historial de puntos.';
  marker.addEventListener('pointerdown',event=>{
    if(event.button!==0||!event.isPrimary)return;
    const bounds=$('felt-area').getBoundingClientRect(),rect=marker.getBoundingClientRect();
    mobileTallyDrag={id:event.pointerId,x:event.clientX,y:event.clientY,left:rect.left-bounds.left,top:rect.top-bounds.top,width:rect.width,height:rect.height,prior:mobileTallyPosition,moved:false};
    marker.setPointerCapture(event.pointerId);
  });
  marker.addEventListener('pointermove',event=>{
    const drag=mobileTallyDrag;if(!drag||drag.id!==event.pointerId)return;
    const dx=event.clientX-drag.x,dy=event.clientY-drag.y;
    if(!drag.moved&&Math.hypot(dx,dy)<6)return;
    event.preventDefault();drag.moved=true;marker.classList.add('tally-dragging');
    const bounds=$('felt-area').getBoundingClientRect();
    mobileTallyPosition={x:Math.max(0,Math.min(1,(drag.left+dx-6)/Math.max(1,bounds.width-drag.width-12))),y:Math.max(0,Math.min(1,(drag.top+dy-6)/Math.max(1,bounds.height-drag.height-12)))};
    applyMobileTallyPosition();
  });
  const end=event=>{
    const drag=mobileTallyDrag;if(!drag||drag.id!==event.pointerId)return;
    mobileTallyDrag=null;marker.classList.remove('tally-dragging');
    if(marker.hasPointerCapture(event.pointerId))marker.releasePointerCapture(event.pointerId);
    if(!drag.moved)return;
    tallyIgnoreClickUntil=Date.now()+500;
    if(event.type==='pointercancel')mobileTallyPosition=drag.prior;
    else try{localStorage.setItem('truco-mobile-tally-position',JSON.stringify(mobileTallyPosition));}catch{}
    applyMobileTallyPosition();
  };
  marker.addEventListener('pointerup',end);marker.addEventListener('pointercancel',end);
  marker.addEventListener('lostpointercapture',event=>end({pointerId:event.pointerId,type:'pointercancel'}));
}

function mobileBoardGeometry(width,height){
  const deckHeight=Math.max(60,Math.min(84,height*.13))*1.05;
  const handHeight=Math.max(82,Math.min(166,(height-300)*.4))*1.05;
  const rivalCenter=Math.max(42,Math.min(50,height*.085));
  const playedHeight=deckHeight;
  const handCenter=height-114-handHeight*.56,noticeHeight=height<560?42:50;
  const ownNoticeBottom=handCenter-handHeight*.58-8,rivalNoticeTop=rivalCenter+deckHeight*.6+10;
  // Reserve BOTH message slots permanently, even when no message is visible.
  const minimum=rivalNoticeTop+noticeHeight+5+playedHeight/2;
  const maximum=ownNoticeBottom-noticeHeight-5-playedHeight/2;
  const tableCenter=minimum<=maximum?Math.max(minimum,Math.min(height*.395,maximum)):(minimum+maximum)/2;
  return {deckHeight,deckWidth:deckHeight*58/84,handHeight,handWidth:handHeight*280/435,
    rivalCenter,tableCenter,playedHeight,markerTop:tableCenter+playedHeight/2+28,
    handCenter,noticeHeight,ownNoticeX:width/2,ownNoticeBottom,rivalNoticeTop};
}
function desktopBoardGeometry(width,height){
  const scale=Math.min(1,height/700),deckHeight=Math.min(160,height*.17);
  const handHeight=Math.min(210,height*.25),rivalCenter=deckHeight*.55+12*scale;
  const handCenter=height-100*scale-handHeight*.56,noticeHeight=42*scale;
  const ownNoticeBottom=handCenter-handHeight*.58-8*scale,rivalNoticeTop=rivalCenter+deckHeight*.6+10*scale;
  const minimum=rivalNoticeTop+noticeHeight+5*scale+deckHeight/2;
  const maximum=ownNoticeBottom-noticeHeight-5*scale-deckHeight/2;
  const tableCenter=minimum<=maximum?Math.max(minimum,Math.min(height*.43,maximum)):(minimum+maximum)/2;
  return {deckHeight,deckWidth:deckHeight*58/84,playedHeight:deckHeight,handHeight,handWidth:handHeight*280/435,
    rivalCenter,tableCenter,markerTop:12,handCenter,noticeHeight,ownNoticeX:width/2,ownNoticeBottom,rivalNoticeTop};
}
function positionMobileCallNotice(){
  if(!state.room)return;
  const felt=$('felt-area'),frame=$('game-view').getBoundingClientRect(),bounds=felt.getBoundingClientRect();
  const layout=(matchMedia('(max-width:700px)').matches?mobileBoardGeometry:desktopBoardGeometry)(bounds.width,bounds.height),notice=$('call-notice');
  const own=notice.getAttribute('data-speaker')==='self';
  // The message reads the board's slots; it never moves cards or measures buttons.
  notice.style.setProperty('--call-anchor-x',(own?layout.ownNoticeX:bounds.width/2)+bounds.left-frame.left+'px');
  notice.style.setProperty('--call-anchor-top',(own?layout.ownNoticeBottom:layout.rivalNoticeTop)+bounds.top-frame.top+'px');
  notice.style.setProperty('--call-max-height',layout.noticeHeight+'px');
}
function positionMobileTable(){
  if(!state.room)return;
  const felt=$('felt-area'),bounds=felt.getBoundingClientRect();
  const layout=(matchMedia('(max-width:700px)').matches?mobileBoardGeometry:desktopBoardGeometry)(bounds.width,bounds.height);
  for(const [name,value] of Object.entries(layout))felt.style.setProperty('--board-'+name,value+'px');
  applyMobileTallyPosition();
}
function clearOpponentFlight(key){
  const flight=opponentFlights.get(key);if(!flight)return;
  opponentFlights.delete(key);flight.animation?.cancel();flight.node.remove();flight.target.style.visibility='';
}
function animateOpponentCard(card,playerId,target,key){
  const source=$('opponent-hand')?.lastElementChild;
  if(!source||!source.getBoundingClientRect().width)return;
  const rect=source.getBoundingClientRect(),destination=target.getBoundingClientRect();
  const width=source.offsetWidth,height=source.offsetHeight;
  const transform=getComputedStyle(source).transform,matrix=transform==='none'?null:new DOMMatrixReadOnly(transform);
  const angle=matrix?Math.atan2(matrix.b,matrix.a)*180/Math.PI:0;
  const flight=document.createElement('div');flight.className='opponent-launch-flight';flight.setAttribute('aria-hidden','true');
  Object.assign(flight.style,{left:(rect.left+rect.width/2-width/2)+'px',top:(rect.top+rect.height/2-height/2)+'px',width:width+'px',height:height+'px'});
  const front=createPlayedCard(card,playerId);front.className='sprite-card opponent-flight-face';
  const back=document.createElement('div');back.className='opponent-card-back opponent-flight-face'+backClass(state.room?.players?.[playerId]);
  flight.append(front,back);document.body.append(flight);target.style.visibility='hidden';
  const dx=destination.left+destination.width/2-(rect.left+rect.width/2),dy=destination.top+destination.height/2-(rect.top+rect.height/2);
  const landingTransform=getComputedStyle(target).transform,landingMatrix=landingTransform==='none'?null:new DOMMatrixReadOnly(landingTransform);
  const landingAngle=landingMatrix?Math.atan2(landingMatrix.b,landingMatrix.a)*180/Math.PI:0;
  const duration=matchMedia('(prefers-reduced-motion: reduce)').matches?100:260;
  const animation=flight.animate([{transform:`translate3d(0,0,0) rotate(${angle}deg) scale(1)`},{transform:`translate3d(${dx}px,${dy}px,0) rotate(${landingAngle}deg) scale(${target.offsetWidth/width},${target.offsetHeight/height})`}],{duration,easing:'cubic-bezier(.22,.61,.36,1)',fill:'forwards'});
  front.animate([{opacity:0},{opacity:1,offset:.3},{opacity:1}],{duration,fill:'forwards'});
  back.animate([{opacity:1},{opacity:0,offset:.3},{opacity:0}],{duration,fill:'forwards'});
  opponentFlights.set(key,{node:flight,target,animation});
  animation.finished.then(()=>{if(opponentFlights.get(key)?.node===flight)clearOpponentFlight(key);}).catch(()=>{});
}

function handFanPose(count,index){
  const middle=(count-1)/2;
  return {angle:(index-middle)*(count===2?15:12),y:count===3?(index===1?-2:7):0};
}
function renderPlayerHand(cards,myTurn){
  const container=$('hand'),visible=cards.filter(card=>card.id!==state.launchingCardId);
  const oldNodes=[...container.children],oldKeys=oldNodes.map(node=>node.dataset.card),keys=visible.map(card=>card.id);
  const changed=oldKeys.join('|')!==keys.join('|')||!!state.handDropPositions;
  const before=state.handDropPositions||new Map();
  // Going between the fan and the pile: a longer, softer slide than a plain reorder.
  const morph=!!state.handMorph;state.handDropPositions=null;state.handMorph=false;
  if(changed)for(const node of oldNodes){
    if(!before.has(node.dataset.card))before.set(node.dataset.card,{rect:node.getBoundingClientRect(),transform:getComputedStyle(node).transform});
    node._centerAnimation?.cancel();
  }
  const existing=new Map(oldNodes.map(node=>[node.dataset.card,node]));
  visible.forEach((card,index)=>{
    let node=existing.get(card.id);
    if(!node){node=document.createElement('button');node.type='button';node.dataset.card=card.id;}
    existing.delete(card.id);
    node.className=`hand-card sprite-card ${card.red?'card-red':''} ${state.pendingCardId===card.id?'card-pending':''}`;
    node.setAttribute('aria-label',cardAccessibleName(card));node.setAttribute('aria-disabled',String(!myTurn));
    // Preserve nodes, so repeated snapshots cannot restart the centering animation.
    const image=cardImageStyle(card);if(node._cardImage!==image){node.style.cssText=image;node._cardImage=image;}
    const pose=handFanPose(visible.length,index);
    node.style.setProperty('--hand-fan-angle',pose.angle+'deg');node.style.setProperty('--hand-fan-y',pose.y+'px');
    if(container.children[index]!==node)container.insertBefore(node,container.children[index]||null);
  });
  for(const node of existing.values()){node._centerAnimation?.cancel();node.remove();}
  layoutOreja(container,visible);
  if(!changed||matchMedia('(prefers-reduced-motion: reduce)').matches)return;
  for(const node of container.children){
    const prior=before.get(node.dataset.card);if(!prior)continue;
    const finalTransform=getComputedStyle(node).transform;
    node.style.transform=prior.transform;
    const placed=node.getBoundingClientRect();node.style.removeProperty('transform');
    const dx=prior.rect.left-placed.left,dy=prior.rect.top-placed.top;
    node._centerAnimation=node.animate([{transform:`translate(${dx}px,${dy}px) ${prior.transform==='none'?'':prior.transform}`},{transform:finalTransform}],
      morph?{duration:320,easing:'cubic-bezier(.22,.61,.36,1)'}:{duration:180,easing:'ease-out'});
    node._centerAnimation.finished.catch(()=>{});
  }
}

let activeCardFlight=null;
function removeCardFlight(){
  const flight=activeCardFlight;
  if(!flight)return;
  activeCardFlight=null;state.launchingCardId=null;
  flight.animation?.cancel();flight.node.remove();
  $('hand').querySelector('[data-card="'+CSS.escape(flight.cardId)+'"]')?.classList.remove('launching-card');
}
function createPlayedCard(card,playerId){
  const node=document.createElement('div');
  node.className=`played-card played-card-${playerId||'player1'} ${playerId===state.playerId?'is-own-play':'is-opponent-play'} sprite-card ${card.red?'card-red':''}`;
  node.style.cssText=cardImageStyle(card);
  node.setAttribute('role','img');node.setAttribute('aria-label',cardAccessibleName(card));
  node.dataset.playedKey=playerId+':'+card.id;
  return node;
}
// Practice: while a round result shows, the winning card is framed and labelled (a tie frames both).
function trickWinnerMark(room,playerId){
  const learning=state.learning;
  if(!learning||learning.whoWins===false||!room?.resolvingTrick||(room.trickCards||[]).length!==2)return {framed:false,label:''};
  const winner=room.resolvedTrickWinner;
  if(!winner)return {framed:true,label:playerId===state.playerId?'Empate':''};
  if(playerId!==winner)return {framed:false,label:''};
  return {framed:true,label:winner===state.playerId?'Ganás vos':'Gana el rival'};
}
function markTrickWinner(room,container){
  if(state.botActing||!state.learning)return;
  for(const node of container.children){
    const {framed,label}=trickWinnerMark(room,node.dataset.playedKey?.split(':')[0]);
    node.classList.toggle('trick-winner',framed);
    let tag=node.querySelector('.trick-winner-label');
    if(!label){tag?.remove();continue;}
    if(tag?.dataset.round!==room.resolutionId){
      tag?.remove();
      // Text, a link to the card guide with both cards, and a bar that runs out with the pause.
      tag=document.createElement('span');tag.className='trick-winner-label';tag.dataset.round=room.resolutionId;
      const text=document.createElement('span'),why=document.createElement('button'),bar=document.createElement('span');
      text.className='trick-winner-text';why.type='button';why.className='trick-winner-why';why.textContent='¿Por qué?';bar.className='trick-winner-timer';
      why.addEventListener('click',event=>{event.stopPropagation();openTrickGuide(room);});
      const left=Math.max(0,(roundPauseInfo(room)?.endsAt??gameTime())-gameTime());
      bar.style.setProperty('--trick-left',left+'ms');
      tag.append(text,why,bar);node.append(tag);
    }
    tag.querySelector('.trick-winner-text').textContent=label;
    tag.classList.toggle('is-paused',!!state.learning.paused);
    // If the practice checkboxes sit where the label goes, it moves to the card's other side.
    tag.classList.remove('on-left');
    const options=$('learning-options')?.getBoundingClientRect(),spot=tag.getBoundingClientRect();
    if(options?.width&&spot.right>options.left-6&&spot.left<options.right&&spot.bottom>options.top&&spot.top<options.bottom)tag.classList.add('on-left');
  }
}
function openTrickGuide(room){
  if(!state.learning||!room.trickCards?.length)return;
  state.learning.activeTutorial={roundCards:structuredClone(room.trickCards),trickGuide:true};
  openStudySheet();
}
function renderPlayedCards(room){
  const container=$('trick-cards'),cards=room.trickCards||[];
  const scope=[state.roomCode,state.playerId,room.matchNumber||1,room.handNumber].join(':');
  const sameHand=opponentPlaySnapshot.scope===scope;
  const publicKeys=new Set(cards.map(({card,playerId})=>playerId+':'+card.id));
  for(const key of opponentFlights.keys())if(!sameHand||room.status!=='started'||!publicKeys.has(key))clearOpponentFlight(key);
  if(activeCardFlight&&(activeCardFlight.room!==state.roomCode||activeCardFlight.hand!==room.handNumber||!['started'].includes(room.status)))removeCardFlight();
  const existing=new Map([...container.children].map(node=>[node.dataset.playedKey,node]));
  for(const {card,playerId} of cards){
    const key=playerId+':'+card.id;
    let node=existing.get(key);
    if(!node){
      node=createPlayedCard(card,playerId);container.append(node);
      if(sameHand&&room.status==='started'&&playerId!==state.playerId&&!opponentPlaySnapshot.keys.has(key))animateOpponentCard(card,playerId,node,key);
    }
    existing.delete(key);
    const flying=activeCardFlight?.cardId===card.id&&activeCardFlight.playerId===playerId;
    if(flying&&activeCardFlight.finished)removeCardFlight();
    node.style.visibility=(flying&&activeCardFlight)||opponentFlights.has(key)?'hidden':'';
  }
  // Cards picked up from the table (end of a round or of the hand) go to the deck.
  const leaving=[...existing.values()].filter(node=>node.style.visibility!=='hidden');
  const match=key=>String(key||'').split(':').slice(0,3).join(':');
  if(leaving.length&&match(opponentPlaySnapshot.scope)===match(scope)&&$('game-view').classList.contains('active'))flyCardsToDeck(leaving,60);
  for(const node of existing.values())node.remove();
  markTrickWinner(room,container);
  opponentPlaySnapshot={scope,keys:publicKeys};
}
function animatePlayedHandCard(card,origin=null){
  const source=$('hand').querySelector('[data-card="'+CSS.escape(card.id)+'"]');
  if(!source)return;
  removeCardFlight();
  const rect=origin?.cardId===card.id?origin.rect:source.getBoundingClientRect();
  const width=source.offsetWidth,height=source.offsetHeight;
  const transform=getComputedStyle(source).transform;
  const matrix=transform==='none'?null:new DOMMatrixReadOnly(transform);
  const startAngle=matrix?Math.atan2(matrix.b,matrix.a)*180/Math.PI:0;
  const target=createPlayedCard(card,state.playerId);
  target.style.visibility='hidden';$('trick-cards').append(target);
  const targetRect=target.getBoundingClientRect(),targetWidth=target.offsetWidth,targetHeight=target.offsetHeight;
  const landingTransform=getComputedStyle(target).transform,landingMatrix=landingTransform==='none'?null:new DOMMatrixReadOnly(landingTransform);
  const endAngle=landingMatrix?Math.atan2(landingMatrix.b,landingMatrix.a)*180/Math.PI:0;
  target.remove();
  const flight=createPlayedCard(card,state.playerId);
  flight.className='sprite-card played-card launch-flight';
  Object.assign(flight.style,{left:(rect.left+rect.width/2-width/2)+'px',top:(rect.top+rect.height/2-height/2)+'px',width:width+'px',height:height+'px'});
  flight.setAttribute('aria-hidden','true');
  const dx=targetRect.left+targetRect.width/2-(rect.left+rect.width/2);
  const dy=targetRect.top+targetRect.height/2-(rect.top+rect.height/2);
  state.launchingCardId=card.id;source.classList.add('launching-card');
  document.body.append(flight);
  const context={node:flight,cardId:card.id,playerId:state.playerId,room:state.roomCode,hand:state.room?.handNumber,finished:false};
  activeCardFlight=context;
  context.animation=flight.animate([
    {transform:`translate3d(0,0,0) rotate(${startAngle}deg) scale(1)`},
    {transform:`translate3d(${dx}px,${dy}px,0) rotate(${endAngle}deg) scale(${targetWidth/width},${targetHeight/height})`}
  ],{duration:matchMedia('(prefers-reduced-motion: reduce)').matches?100:420,easing:'cubic-bezier(.22,.61,.36,1)',fill:'forwards'});
  context.animation.finished.then(()=>{
    if(activeCardFlight!==context)return;
    context.finished=true;
    if(state.room)renderPlayedCards(state.room);else removeCardFlight();
  }).catch(()=>{});
  renderPlayerHand(orderedHand(),false);
}
// "Orejear" (not in Aprender): the cards in one pile, the front one whole and only the top edge of the
// ones behind; pull the front ones down to see the ones behind. Holding a card one second in the middle of the
// three turns it on, dragging a card sideways goes back to the fan. The last view used is the one a hand starts in.
const OREJA_KEY='truco-hand-view';
let orejaPreferred=(()=>{try{return localStorage.getItem(OREJA_KEY)==='oreja';}catch{return false;}})();
// firstDone: the first pull of the hand happened (in it the second card comes down with the first one).
const oreja={key:null,drops:new Map(),ys:new Map(),firstDone:false};
// A card left almost on top of another one slides (smoothly) until this much of the other shows.
const OREJA_MIN_PEEK=4;
// In the first pull of three cards, the second one starts coming down once the first one went this far.
const OREJA_FIRST_FOLLOW=15;
function orejaAllowed(){return !state.learning;}
function orejaOn(){return orejaPreferred&&orejaAllowed();}
function setOreja(on){orejaPreferred=on;oreja.drops.clear();oreja.ys.clear();oreja.firstDone=false;try{localStorage.setItem(OREJA_KEY,on?'oreja':'normal');}catch{}}
function layoutOreja(container,visible){
  const key=(state.roomCode||'local')+':'+(state.room?.handNumber||1);
  if(oreja.key!==key){oreja.key=key;oreja.drops.clear();oreja.ys.clear();oreja.firstDone=false;}
  const on=orejaOn()&&visible.length>1,nodes=[...container.children];
  container.classList.toggle('hand-oreja',on);
  if(!on){for(const node of nodes)node.style.removeProperty('z-index');return;}
  // Straight up, each card behind showing only 5 px above the one in front. A card keeps its place in the
  // pile until the pile is made again: when one is played the others stay just where they were.
  if(nodes.some(node=>!oreja.ys.has(node.dataset.card)))oreja.ys=new Map(nodes.map((node,i)=>[node.dataset.card,-i*5]));
  nodes.forEach((node,i)=>{
    node.style.setProperty('--oreja-y',oreja.ys.get(node.dataset.card)+'px');node.style.setProperty('--oreja-dx','0px');
    node.style.setProperty('--oreja-drop',(oreja.drops.get(node.dataset.card)||0)+'px');
    node.style.zIndex=String(10-i);
  });
}
// The pile while a card is pulled: only that card moves (the others never go up or down with it), except in the
// first pull of the hand, where the second card comes down with the first one. The last card never goes down. The pulled card follows the finger sideways too; held 0.3 s still off to a
// side, the pile goes back to the fan.
function orejaDrag(drag,dx,dy,x,y){
  const ids=drag.originalOrder,k=ids.indexOf(drag.cardId),last=ids.length-1;
  // The card at the back never goes down behind the others, but it can go up to be played.
  if(k===last){
    const val=Math.min(0,dy),node=handSurface.querySelector('[data-card="'+CSS.escape(drag.cardId)+'"]');
    drag.orejaVal=val;drag.liveDrops=null;
    node?.style.setProperty('--oreja-drop',(drag.baseDrops.get(drag.cardId)||0)+val+'px');node?.style.setProperty('--oreja-dx',dx+'px');
    return;
  }
  const val=Math.min(drag.h*.85,drag.startDrop+dy);
  drag.orejaVal=val;drag.liveDrops=new Map();
  // The first pull of the three cards just dealt, with the front one: past 15 px the second one comes down too.
  const first=!oreja.firstDone&&ids.length===3&&k===0&&ids.every(id=>!(drag.baseDrops.get(id)||0));
  drag.firstPull=first;
  const drops=ids.map((id,j)=>j===k?val:first&&j===1?Math.min(drag.h*.6,Math.max(0,val-OREJA_FIRST_FOLLOW)):drag.baseDrops.get(id)||0);
  ids.forEach((id,j)=>{
    const d=drops[j];drag.liveDrops.set(id,Math.max(0,d));
    const node=handSurface.querySelector('[data-card="'+CSS.escape(id)+'"]');
    node?.style.setProperty('--oreja-drop',d+'px');if(j===k)node?.style.setProperty('--oreja-dx',dx+'px');
  });
  if(Math.abs(dx)<drag.w*.6){clearTimeout(drag.exitTimer);drag.exitTimer=null;return;}
  if(drag.exitTimer&&Math.hypot(x-drag.exitX,y-drag.exitY)<14)return;
  clearTimeout(drag.exitTimer);drag.exitX=x;drag.exitY=y;
  drag.exitTimer=setTimeout(()=>{if(handGesture!==drag)return;snapshotHand();endHandGestureQuietly(drag);setOreja(false);renderGame();},300);
}
// A card let go almost exactly over another one (less than OREJA_MIN_PEEK apart) would hide it: a card in front
// slides down until OREJA_MIN_PEEK of the one behind shows above it; a card behind slides up to show above the one
// in front. Only the cards just moved slide; the CSS transition makes it a soft move.
function settleOreja(ids,drops,moved){
  const out=new Map(drops),top=id=>(oreja.ys.get(id)??-ids.indexOf(id)*5)+(out.get(id)||0);
  for(let round=0;round<4;round++){
    let changed=false;
    for(const id of moved){
      const k=ids.indexOf(id);if(k<0)continue;
      for(let j=0;j<ids.length;j++){
        if(j===k)continue;const gap=top(ids[j])-top(id);
        if(Math.abs(gap)>=OREJA_MIN_PEEK)continue;
        if(j>k)out.set(id,(out.get(id)||0)+gap+OREJA_MIN_PEEK);
        else out.set(id,Math.max(0,(out.get(id)||0)+gap-OREJA_MIN_PEEK));
        changed=true;
      }
    }
    if(!changed)break;
  }
  return out;
}
// Where each card is now, so the next render slides them from here to their new place (pile ↔ fan without a jump).
function snapshotHand(){
  state.handDropPositions=new Map(handCards().map(node=>[node.dataset.card,{rect:node.getBoundingClientRect(),transform:getComputedStyle(node).transform}]));
  state.handMorph=true;
}
function endHandGestureQuietly(drag){
  clearTimeout(drag.holdTimer);clearTimeout(drag.exitTimer);handGesture=null;state.handGestureActive=false;
  try{handSurface.releasePointerCapture(drag.pointerId);}catch{}
  handSurface.classList.remove('oreja-live');clearHandPreview();ignoreHandClickUntil=Date.now()+700;
}
function enterOreja(drag){
  if(handGesture!==drag)return;
  const order=[drag.cardId,...(drag.previewOrder||drag.originalOrder).filter(id=>id!==drag.cardId)];
  snapshotHand();saveHandOrder(order);setOreja(true);navigator.vibrate?.(15);
  clearTimeout(drag.holdTimer);drag.holdTimer=null;clearHandPreview();
  state.handGestureActive=false;renderGame();state.handGestureActive=true;
  // The finger is still on the card: the same drag goes on in the pile (sideways takes it back to the fan).
  Object.assign(drag,{oreja:true,fromHold:true,moved:false,startX:drag.holdX,startY:drag.holdY,originalOrder:order,previewOrder:order,baseDrops:new Map(),startDrop:0,liveDrops:null,orejaVal:0});
  ignoreHandClickUntil=Date.now()+700;
}
// A moment still (0.3 s) with the card over the middle place of the three, or between the two when two are left.
function armOrejaHold(drag,x,y){
  const n=drag.slots.length;if(drag.oreja||!orejaAllowed()||(n!==3&&n!==2))return;
  const from=drag.originalOrder.indexOf(drag.cardId),center=drag.slots[from].x+(x-drag.startX);
  const middle=n===3?drag.slots[1].x:(drag.slots[0].x+drag.slots[1].x)/2;
  if(Math.abs(center-middle)>drag.w*(n===3?.22:.12)||y-drag.startY<-35){clearTimeout(drag.holdTimer);drag.holdTimer=null;return;}
  if(drag.holdTimer&&Math.hypot(x-drag.holdX,y-drag.holdY)<14)return;
  clearTimeout(drag.holdTimer);drag.holdX=x;drag.holdY=y;drag.holdTimer=setTimeout(()=>enterOreja(drag),300);
}
let handGesture=null,ignoreHandClickUntil=0;
const handSurface=$('hand');
function handCards(){return [...handSurface.querySelectorAll('.hand-card')];}
function updateHandPreview(drag,dx){
  if(!drag.slots.length)return;
  const from=drag.originalOrder.indexOf(drag.cardId);
  const center=drag.slots[from].x+dx;
  let to=0;
  for(let i=1;i<drag.slots.length;i++){
    if(Math.abs(center-drag.slots[i].x)<Math.abs(center-drag.slots[to].x))to=i;
  }
  const order=[...drag.originalOrder];
  order.splice(from,1);order.splice(to,0,drag.cardId);
  drag.previewOrder=order;
  for(const el of handCards()){
    if(el.dataset.card===drag.cardId)continue;
    const initial=drag.originalOrder.indexOf(el.dataset.card),preview=order.indexOf(el.dataset.card);
    if(initial<0||preview<0)continue;
    el.style.setProperty('--preview-x',(drag.slots[preview].x-drag.slots[initial].x)+'px');
  }
}
function clearHandPreview(){
  handCards().forEach(el=>{
    el.classList.remove('dragging','card-touch');
    for(const key of ['--drag-x','--drag-y','--preview-x'])el.style.removeProperty(key);
  });
}
function finishHandGesture(event,cancelled=false){
  const drag=handGesture;if(!drag||drag.pointerId!==event.pointerId)return;
  const dragged=handSurface.querySelector('[data-card="'+CSS.escape(drag.cardId)+'"]');
  const launchRect=dragged?.getBoundingClientRect();
  handGesture=null;state.handGestureActive=false;clearTimeout(drag.holdTimer);clearTimeout(drag.exitTimer);handSurface.classList.remove('oreja-live');
  try{handSurface.releasePointerCapture(event.pointerId);}catch{}
  const dx=event.clientX-drag.startX,dy=event.clientY-drag.startY;
  const moved=drag.moved||Math.abs(dx)>9||Math.abs(dy)>9;
  if(cancelled){clearHandPreview();renderGame();return;}
  // Let go right after the pile formed: nothing is played.
  if(drag.fromHold&&!moved){clearHandPreview();renderGame();ignoreHandClickUntil=Date.now()+400;return;}
  if(drag.oreja&&moved){
    oreja.firstDone=true;
    // Pulled up past its place: played. Otherwise the pile stays as it was left.
    if(drag.orejaVal<=-40){
      state.cardLaunchOrigin=launchRect?{cardId:drag.cardId,rect:launchRect}:null;
      clearHandPreview();ignoreHandClickUntil=Date.now()+500;
      const played=state.hand.find(item=>item.id===drag.cardId);
      if(played)playCard(played);
      return;
    }
    if(drag.liveDrops)oreja.drops=settleOreja(drag.originalOrder,drag.liveDrops,drag.firstPull?[drag.cardId,drag.originalOrder[1]]:[drag.cardId]);
    clearHandPreview();renderGame();ignoreHandClickUntil=Date.now()+400;
    return;
  }
  if(moved){
    if(dy<=-40){
      state.cardLaunchOrigin=launchRect?{cardId:drag.cardId,rect:launchRect}:null;
      clearHandPreview();
      ignoreHandClickUntil=Date.now()+500;
      const played=state.hand.find(item=>item.id===drag.cardId);
      if(played)playCard(played);
      return;
    }
    updateHandPreview(drag,dx);
    state.handDropPositions=new Map(handCards().map(node=>[node.dataset.card,{rect:node.getBoundingClientRect(),transform:getComputedStyle(node).transform}]));
    saveHandOrder(drag.previewOrder||drag.originalOrder);
    clearHandPreview();renderGame();
    ignoreHandClickUntil=Date.now()+400;
    return;
  }
  clearHandPreview();
  ignoreHandClickUntil=Date.now()+500;
  const played=state.hand.find(item=>item.id===drag.cardId);
  if(played)playCard(played);
}
handSurface.addEventListener('pointerdown',event=>{
  const card=event.target.closest('.hand-card');
  if(liveActionsBlocked()||state.liveAction||handGesture||state.playActionInFlight||!card||!state.hand.some(item=>item.id===card.dataset.card))return;
  if(event.button!=null&&event.button!==0)return;
  for(const el of handCards())el._centerAnimation?.cancel();
  const originalOrder=orderedHand().map(item=>item.id);
  const slots=originalOrder.map(id=>{
    const el=handSurface.querySelector('[data-card="'+CSS.escape(id)+'"]'),r=el.getBoundingClientRect();
    return {x:r.left+r.width/2};
  });
  const pile=handSurface.classList.contains('hand-oreja');
  handGesture={pointerId:event.pointerId,cardId:card.dataset.card,startX:event.clientX,startY:event.clientY,moved:false,originalOrder,slots,previewOrder:originalOrder,
    w:card.offsetWidth,h:card.offsetHeight,oreja:pile,baseDrops:new Map(oreja.drops),startDrop:oreja.drops.get(card.dataset.card)||0};
  state.handGestureActive=true;card.classList.add('card-touch');
  try{handSurface.setPointerCapture(event.pointerId);}catch{}
  armOrejaHold(handGesture,event.clientX,event.clientY);
});
handSurface.addEventListener('pointermove',event=>{
  const drag=handGesture;if(!drag||drag.pointerId!==event.pointerId)return;
  const dx=event.clientX-drag.startX,dy=event.clientY-drag.startY;
  if(!drag.moved&&Math.hypot(dx,dy)<7)return;
  drag.moved=true;
  if(drag.oreja){
    handSurface.classList.add('oreja-live');orejaDrag(drag,dx,dy,event.clientX,event.clientY);return;
  }
  armOrejaHold(drag,event.clientX,event.clientY);
  const card=handSurface.querySelector('[data-card="'+CSS.escape(drag.cardId)+'"]');
  if(card){card.classList.add('dragging');card.style.setProperty('--drag-x',dx+'px');card.style.setProperty('--drag-y',dy+'px');}
  updateHandPreview(drag,dx);
});
handSurface.addEventListener('pointerup',event=>finishHandGesture(event));
handSurface.addEventListener('pointercancel',event=>finishHandGesture(event,true));
handSurface.addEventListener('click',event=>{
  if(Date.now()<ignoreHandClickUntil)event.preventDefault();
});
handSurface.addEventListener('keydown',event=>{
  const card=event.target.closest('.hand-card');
  if(!card||!['Enter',' '].includes(event.key))return;
  event.preventDefault();const played=state.hand.find(item=>item.id===card.dataset.card);if(played)playCard(played);
});

document.querySelectorAll('.scoreboard,.mobile-score').forEach(marker=>{
  marker.setAttribute('role','button');marker.setAttribute('tabindex','0');marker.setAttribute('aria-label','Ver historial de puntos de todas las manos');
  marker.addEventListener('click',event=>{if(Date.now()<tallyIgnoreClickUntil){event.preventDefault();return;}openScoreDetails();});
  if(marker.classList.contains('mobile-score'))installMobileTallyDrag(marker);
  marker.addEventListener('keydown',event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();openScoreDetails();}});
});
$('close-score-details').addEventListener('click',()=>$('score-details').close());
$('dismiss-score-details').addEventListener('click',()=>$('score-details').close());
$('score-details').addEventListener('click',event=>{if(event.target===$('score-details'))$('score-details').close();});
$('play-bot').addEventListener('change',updateBotSetup);
$('points-picker-trigger').addEventListener('click',()=>{const menu=$('points-picker-menu'),opening=menu.classList.contains('hidden');menu.classList.toggle('hidden',!opening);$('points-picker-trigger').setAttribute('aria-expanded',String(opening));});
$('create-room').addEventListener('click',()=>{warmGameConnection();configureSetup();});
for(const list of ['open-room-list'])$(list).addEventListener('click',(event)=>{if(event.target.closest('[data-search-people]')){void searchPeople();return;}const locked=event.target.closest('[data-level-locked]');if(locked){toast('Esta mesa es para nivel '+locked.dataset.levelLocked+' o más.',true,2600);return;}const button=event.target.closest('[data-room][data-seat]');if(button)joinOpenRoom(button.dataset.room,button.dataset.seat,button.dataset.team);});

$('back-home').addEventListener('click',()=>{showView('welcome-view');openLobby();});
$('fold-hand').addEventListener('click',event=>runLiveAction(event.currentTarget,foldHand));
$('enter-room').addEventListener('click',()=>{rememberTableChoice();return createChosenTable();});
$('waiting-chat-toggle').addEventListener('click',()=>{waitingChat.open=!waitingChat.open;if(waitingChat.open)waitingChat.unread=0;renderWaitingChat();if(waitingChat.open)$('waiting-chat-input').focus();});
$('waiting-chat-form').addEventListener('submit',sendWaitingChat);
$('waiting-chat-close').addEventListener('click',()=>{waitingChat.open=false;renderWaitingChat();});
$('leave-room').addEventListener('click',async()=>{if(state.pendingCreate&&state.pendingCreate===state.roomCode){state.cancelAfterCreate=state.roomCode;return;}if(state.room?.managedCredits){const waiting=state.room.status==='waiting';if(waiting)state.cancelingWaitingRoom=state.roomCode;try{await creditCommand({kind:'cancel'});if(waiting&&state.cancelingWaitingRoom)returnToLobby();}catch(error){state.cancelingWaitingRoom=null;if(waiting&&/No pertenec/.test(error?.message||''))returnToLobby();return;}return;}stopRoomPresence();stopBot();state.roomWatchVersion=(state.roomWatchVersion||0)+1;state.navigationEpoch=(state.navigationEpoch||0)+1;forgetRoomSeat();if(state.unsubscribe)state.unsubscribe();if(state.privateUnsubscribe)state.privateUnsubscribe();state.privateUnsubscribe=null;state.privateHandKey=null;state.room=null;state.localGame=false;showView('welcome-view');openLobby();});
$('game-home').addEventListener('click',()=>{
  if(!state.room){returnToLobby();return;}
  if(matchFinished(state.room)){closeFinishedRoom();return;}
  pauseLearning();$('abandon-error').textContent='';$('abandon-dialog').showModal();
});
let abandoningMatch=false;
$('abandon-cancel').addEventListener('click',()=>{if(!abandoningMatch)$('abandon-dialog').close();});
$('abandon-dialog').addEventListener('cancel',event=>{if(abandoningMatch)event.preventDefault();});
$('abandon-dialog').addEventListener('close',resumeLearning);
$('abandon-accept').addEventListener('click',async()=>{
  if(abandoningMatch||!state.room)return;
  abandoningMatch=true;$('abandon-accept').disabled=true;$('abandon-cancel').disabled=true;$('abandon-accept').textContent='Saliendo…';
  const code=state.roomCode,player=state.playerId,uid=state.uid,matchNumber=Number(state.room.matchNumber||1);
  try{
    if(state.room.managedCredits)await creditCommand({kind:'abandon'});
    else if(!state.localGame){
      const fb=state.firebase;
      const result=await fb.runTransaction(fb.ref(fb.db,`rooms/${code}/public`),room=>{
        if(room===null)return null;
        if(room.players?.[player]?.uid!==uid||Number(room.matchNumber||1)!==matchNumber||room.status==='closed'||matchFinished(room))return;
        if(room.status==='drawing')return {...room,status:'closed',closedAt:gameTime(),closeReason:'draw-left'};
        const winner=otherPlayer(player),message=(room.players[player].name||'El jugador')+' abandonó la partida.';
        return {...room,status:'complete',scores:{...room.scores,[winner]:targetPoints(room)},matchResult:{winner,loser:player,reason:'abandon',message},endReveal:{done:true},turn:null,turnClock:null,pendingBet:null,pendingNextHand:null,resolvingTrick:false,resolutionEndsAt:null,rematch:null,feed:topFeed(room,message)};
      },{applyLocally:false});
      if(!result.committed)throw new Error('La partida cambió. Volvé a intentarlo.');
    }
    $('abandon-dialog').close();if(state.roomCode===code)returnToLobby();
  }catch(error){
    // The room listener can confirm departure before a delayed callable fails.
    // Do not leave an obsolete error dialog over the already confirmed lobby.
    if(state.roomCode!==code||!state.room||matchFinished(state.room)){
      $('abandon-dialog').close();if(!state.room||state.roomCode===code)returnToLobby();
    }else $('abandon-error').textContent=firebaseError(error);
  }
  finally{abandoningMatch=false;$('abandon-accept').disabled=false;$('abandon-cancel').disabled=false;$('abandon-accept').textContent='Aceptar';}
});
function limitMuestraOffset(x,y){
  const distance=Math.hypot(x,y),scale=distance>10?10/distance:1;
  return {x:x*scale,y:y*scale};
}
function beginMuestraDrag(event){
  const card=$('muestra-card'); if(card.classList.contains('hidden')) return;
  if(event.button!=null&&event.button!==0)return;
  event.preventDefault();event.stopPropagation();
  try{card.setPointerCapture?.(event.pointerId);}catch{}card.classList.add('dragging');
  card._drag={pointerId:event.pointerId,startX:event.clientX,startY:event.clientY,baseX:parseFloat(getComputedStyle(card).getPropertyValue('--muestra-dx'))||0,baseY:parseFloat(getComputedStyle(card).getPropertyValue('--muestra-dy'))||0};
}
$('muestra-card').addEventListener('pointerdown',beginMuestraDrag);
$('deck-stack').addEventListener('pointerdown',beginMuestraDrag);
$('muestra-card').addEventListener('pointermove',(event)=>{
  const card=$('muestra-card'),drag=card._drag; if(!drag||drag.pointerId!==event.pointerId)return;
  const offset=limitMuestraOffset(drag.baseX+event.clientX-drag.startX,drag.baseY+event.clientY-drag.startY);
  card.style.setProperty('--muestra-dx',`${offset.x}px`);
  card.style.setProperty('--muestra-dy',`${offset.y}px`);
});
const endMuestraDrag=(event)=>{const card=$('muestra-card');if(card._drag?.pointerId===event.pointerId){try{card.releasePointerCapture?.(event.pointerId);}catch{}card._drag=null;card.classList.remove('dragging');}};
$('muestra-card').addEventListener('pointerup',endMuestraDrag);
$('muestra-card').addEventListener('pointercancel',endMuestraDrag);
// Prevent browser zoom without discarding rapid button taps.
for(const type of ['gesturestart','gesturechange','gestureend']){
  document.addEventListener(type,event=>event.preventDefault(),{passive:false});
}
document.addEventListener('dblclick',event=>event.preventDefault());
// Card backs: a short tap on the deck (no drag) goes to the next one: red, blue and those won with the level.
// Red and blue stay on this device; a won one is kept with the profile, so the rivals see it too.
let cardBack='rojo';
function applyCardBack(id){
  const root=document.documentElement;for(const old of [...root.classList])if(old.startsWith('backs-'))root.classList.remove(old);
  cardBack=id;if(id!=='rojo')root.classList.add('backs-'+(id==='azul'?'blue':id));
  try{localStorage.setItem('truco-card-back',id);}catch{}
}
try{const saved=localStorage.getItem('truco-card-back');if(/^(azul|esmeralda|rubi|noche|carnaval)$/.test(saved||''))applyCardBack(saved);}catch{}
// The profile arrived or changed (also from another device).
function syncCardBack(){
  if(!profiles.ready())return;const won=profiles.backOf(profiles.mine());
  if(won&&won!==cardBack)applyCardBack(won);else if(!won&&cardBack!=='rojo'&&cardBack!=='azul')applyCardBack('rojo');
}
let deckTap=null;
$('deck-stack').addEventListener('pointerdown',event=>{if(event.button==null||event.button===0)deckTap={id:event.pointerId,x:event.clientX,y:event.clientY,at:performance.now()};},true);
window.addEventListener('pointerup',event=>{
  const tap=deckTap;deckTap=null;
  if(!tap||tap.id!==event.pointerId||performance.now()-tap.at>450||Math.hypot(event.clientX-tap.x,event.clientY-tap.y)>8)return;
  const own=profiles.ready()?profiles.ownBacks():[],all=['rojo','azul',...own],next=all[(all.indexOf(cardBack)+1)%all.length];
  applyCardBack(next);if(own.length)profiles.saveBack(own.includes(next)?next:null);
  const deck=$('deck-stack');deck.classList.remove('back-swap');void deck.offsetWidth;deck.classList.add('back-swap');
});
window.addEventListener('pointercancel',()=>{deckTap=null;});
$('player-sound-toggle').addEventListener('click',()=>{
  soundEnabled=!soundEnabled;
  if(soundEnabled)unlockVoice();
  localStorage.setItem('truco-call-sound',soundEnabled?'on':'off');
  if(!soundEnabled){window.speechSynthesis?.cancel();nativeVoice()?.stop();}
  renderCallNotice();
});
document.addEventListener('click',event=>{if(event.isTrusted)unlockVoice();},{capture:true});
document.addEventListener('touchend',event=>{if(event.isTrusted)unlockVoice();},{capture:true,passive:true});
$('sound-toggle').addEventListener('click',()=>$('player-sound-toggle').click());
// Holding the sound button 2 seconds invites the table to a voice call (voice-call.js).
voiceCall=installVoiceCall({button:$('player-sound-toggle'),live:()=>liveTables(),toast,
  context:()=>({uid:state.uid,live:!!state.room?.managedCredits}),
  setSound:on=>{if(on&&!soundEnabled){soundEnabled=true;unlockVoice();try{localStorage.setItem('truco-call-sound','on');}catch{}renderCallNotice();}},
  // After a call the microphone may leave iOS audio stuck: the voice and the clip sounds start over on the next tap.
  onEnd:()=>{voiceUnlocked=false;try{window.speechSynthesis?.cancel();}catch{}if(chatAudioContext){try{chatAudioContext.close().catch(()=>{});}catch{}chatAudioContext=null;}}});
// Holding the chat button opens quick messages under it; the one under the finger on release is sent.
const CHAT_HOLD_MS=380,chatHold={timer:null,open:false,pointer:null,suppressClick:false};
document.body.append($('chat-hold-menu'));
function chatHoldTarget(event){return document.elementFromPoint(event.clientX,event.clientY)?.closest('[data-hold-message]')||null;}
function openChatHoldMenu(){
  if(!chatAvailable()||chatMuted||peerChatMuted()||liveActionsBlocked()||matchChat.sending)return;
  const rect=$('chat-toggle').getBoundingClientRect(),menu=$('chat-hold-menu');
  menu.style.top=`${rect.bottom+8}px`;menu.style.right=`${Math.max(8,innerWidth-rect.right)}px`;
  // Sound messages: only once unlocked and switched on, and never to someone who muted the chat.
  const muted=someoneMutedChat();for(const button of menu.querySelectorAll('[data-sound]'))button.hidden=muted||!profiles.soundActive(button.dataset.sound);
  closeMatchChat();menu.classList.remove('hidden');chatHold.open=true;chatHold.suppressClick=true;navigator.vibrate?.(12);
}
function closeChatHoldMenu(){
  clearTimeout(chatHold.timer);chatHold.timer=null;chatHold.open=false;chatHold.pointer=null;
  $('chat-hold-menu').classList.add('hidden');for(const button of $('chat-hold-menu').querySelectorAll('button'))button.classList.remove('active');
}
$('chat-toggle').addEventListener('pointerdown',event=>{
  if(event.button>0)return;
  chatHold.pointer=event.pointerId;chatHold.suppressClick=false;clearTimeout(chatHold.timer);chatHold.timer=setTimeout(openChatHoldMenu,CHAT_HOLD_MS);
});
document.addEventListener('pointermove',event=>{
  if(!chatHold.open||event.pointerId!==chatHold.pointer)return;
  const target=chatHoldTarget(event);for(const button of $('chat-hold-menu').querySelectorAll('button'))button.classList.toggle('active',button===target);
});
document.addEventListener('pointerup',event=>{
  if(event.pointerId!==chatHold.pointer)return;
  const target=chatHold.open&&chatHoldTarget(event);closeChatHoldMenu();
  if(target){touchFeedback(target);sendMatchChat(null,target.dataset.holdMessage);}
});
document.addEventListener('pointercancel',event=>{if(event.pointerId===chatHold.pointer)closeChatHoldMenu();});
$('chat-toggle').addEventListener('contextmenu',event=>event.preventDefault());
$('chat-toggle').addEventListener('click',()=>{if(chatHold.suppressClick){chatHold.suppressClick=false;return;}matchChat.open?closeMatchChat():openMatchChat();});
$('chat-close').addEventListener('click',()=>{closeMatchChat();$('chat-toggle').focus();});
$('chat-backdrop').addEventListener('click',()=>{closeMatchChat();$('chat-toggle').focus();});
$('chat-form').addEventListener('submit',sendMatchChat);
$('chat-input').addEventListener('input',()=>{$('chat-input').value=$('chat-input').value.slice(0,CHAT_LIMIT);$('chat-count').textContent=`${$('chat-input').value.length}/${CHAT_LIMIT}`;});
$('chat-muted').addEventListener('change',()=>{chatMuted=$('chat-muted').checked;if(chatMuted)clearChatNotices();updateChatUnread();renderChatComposer();publishChatMute();});
$('chat-player-blocked')?.addEventListener('change',changeChatPlayerBlock);
$('chat-report-mode')?.addEventListener('click',()=>{setChatReporting(!matchChat.reporting);$('chat-options').open=false;});
$('match-chat').addEventListener('click',event=>{const options=$('chat-options');if(options.open&&!options.contains(event.target))options.open=false;});
$('match-chat').addEventListener('keydown',event=>{if(event.key==='Escape'){closeMatchChat();$('chat-toggle').focus();}});
$('close-config').addEventListener('click',()=>showView('setup-view'));
$('save-config').addEventListener('click',()=>{try{const cfg=JSON.parse($('firebase-config').value);if(!firebaseConfigValid(cfg))throw new Error('missing');state.config=cfg;localStorage.setItem(storageKey,JSON.stringify(cfg));toast('Configuración guardada.',true);runPendingAction();}catch{toast('Pegá una configuración Firebase válida.',true);}});
if(new URLSearchParams(location.search).has('mesa'))showView('invite-view');
state.config=loadConfig();
setupSuitIcons();renderPointsPicker();



document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'&&state.room){renderGame();renderTurnTimer();if(!state.localGame&&isCoordinator())scheduleTableResolution();}});
window.addEventListener('offline',()=>{state.connectionReady=false;state.connectionEpoch=(state.connectionEpoch||0)+1;if(state.room)renderGame();});
window.addEventListener('online',()=>{if(state.room){refreshLiveConnection();renderGame();}else retryRoomRestore();});



const LEARNING_STAGES=[
  {title:'Lo básico',intro:'Reciben 3 cartas cada uno.\nEl que gane 2 de 3 manos (rondas) gana los puntos en juego.\nSe comienza jugando por 1 punto.\nEl que gane una mano y empate otra mano también gana.'},
  {title:'Sumamos el envido',intro:'Ahora podés cantar envido antes de tirar tu primera carta.\nSi el rival acepta, el que tenga más tantos de envido gana 2 puntos; si no acepta, vos ganás 1 punto.\nLuego el partido se sigue jugando con normalidad.\nYa te mostraremos cómo sumar tus puntos.'},
  {title:'Sumamos la flor',intro:'Se juega con envido y flor. Tenés flor con 3 cartas del mismo palo, 2 o más piezas, o una pieza y 2 cartas comunes del mismo palo. Con flor no se juega envido. Para sumar varias piezas: la mayor vale completa y las otras aportan su última cifra.'}
];
function learningDeck(room){
  let deck;do{deck=shuffleDeck();}while(room?.practiceRules?.envido&&room.practiceRules.flor===false&&(hasFlor(deck.slice(0,3),deck[6])||hasFlor(deck.slice(3,6),deck[6])));
  return deck;
}
function roomHasFlor(room,hand){return room?.practiceRules?.flor!==false&&hasFlor(hand,room?.muestra);}
// Flowers dealt to each player in this match (sung or not). They stay private and show when the match ends.
function countHandFlowers(room){
  // Counted from the first hand only, so a match is never shown half counted.
  if(Number(room.handNumber)<=1){state.localFlorCount={};state.localFlorRun={};}
  if(!state.localFlorCount)return;
  state.localFlorRun||={};
  for(const p of ['player1','player2']){
    const had=roomHasFlor(room,state.localHands?.[p]||[]);
    if(had)state.localFlorCount[p]=(state.localFlorCount[p]||0)+1;
    state.localFlorRun[p]=had?(state.localFlorRun[p]||0)+1:0;
  }
}
// Most flowers one player can be dealt in a match, by its points (a 10: 2, a 20: 3, 30 and 40: 4, 50: 5, 60: 6).
function florLimit(room){const t=targetPoints(room);return {10:2,20:3,30:4,40:4,50:5,60:6}[t]||Math.max(2,Math.round(t/10));}
// The deal stays random: it is dealt again only when it gives a flower to someone who already reached
// the limit of the match or had a flower in each of the last two hands.
function florDealAllowed(room,deck){
  if(state.learning||!state.localFlorCount||!Number(room?.handNumber)||room?.practiceRules?.flor===false)return true;
  const limit=florLimit(room);
  return ['player1','player2'].every((p,i)=>!hasFlor(deck.slice(i*3,i*3+3),deck[6])||((state.localFlorCount[p]||0)<limit&&(state.localFlorRun?.[p]||0)<2));
}
// A player holding a flower that was not sung yet must sing it before throwing any card.
function mustSingFlor(room,player,hand){
  if(!room||room.status!=='started'||room.flors?.[player]!=null||room.florSettled||hand?.length!==3||!roomHasFlor(room,hand))return false;
  return room.mode==='2v2'?!room.florClosed&&!(Number(room.playedBy?.[player])>0):true;
}
// Going to the deck (or running out of time) with an unsung flower sings it first:
// with no flower on the other side it is worth 3; if the rival also holds one, the rival's wins.
function hasStartedLearningPractice(){
  if(state.learningPracticeStarted)return true;
  try{return localStorage.getItem('truco-learning-started-v1')==='true';}catch{return false;}
}
function rememberLearningPractice(){
  state.learningPracticeStarted=true;
  try{localStorage.setItem('truco-learning-started-v1','true');}catch{}
}
function renderLearningMenu(){
  const started=hasStartedLearningPractice();
  $('learn-free').classList.toggle('hidden',started);
  $('learn-path-note').classList.toggle('hidden',started);
  $('learn-game-modes').classList.toggle('hidden',!started);
}
function openLearning(){
  state.navigationEpoch=(state.navigationEpoch||0)+1;
  $('learn-coach-dialog').close();
  if(state.learning){stopBot();clearTimeout(state.resolutionTimer);state.room=null;state.localGame=false;}
  renderLearningMenu();showView('learn-view');
  if(!learnVideosSeen())openLearnVideos();
}
const LEARN_VIDEOS=[
  {src:'assets/tutorial/1-baraja.mp4',title:'La baraja'},
  {src:'assets/tutorial/2-reparto.mp4',title:'El reparto'},
  {src:'assets/tutorial/3-puntos.mp4',title:'¿Cómo ganar puntos?'},
  {src:'assets/tutorial/4-ganar-mano.mp4',title:'Ganar una mano'},
  {src:'assets/tutorial/5-valor-cartas.mp4',title:'El valor de las cartas'},
  {src:'assets/tutorial/6-a-practicar.mp4',title:'¡Vamos a practicar!'},
];
let learnVideoIndex=0;
function learnVideosSeen(){try{return localStorage.getItem('truco-learn-videos-seen-v1')==='true';}catch{return true;}}
function showLearnVideo(index){
  learnVideoIndex=Math.max(0,Math.min(LEARN_VIDEOS.length-1,index));
  const video=$('learn-videos-player'),item=LEARN_VIDEOS[learnVideoIndex],last=learnVideoIndex===LEARN_VIDEOS.length-1;
  video.src=item.src;video.setAttribute('aria-label',item.title);video.play?.()?.catch?.(()=>{});
  $('learn-videos-step').textContent=`${learnVideoIndex+1} de ${LEARN_VIDEOS.length} · ${item.title}`;
  $('learn-videos-prev').disabled=learnVideoIndex===0;
  $('learn-videos-next').textContent=last?'Listo':'Siguiente';
}
function openLearnVideos(index=0){
  trackUsage('aprender-game-videos');
  try{localStorage.setItem('truco-learn-videos-seen-v1','true');}catch{}
  if(!$('learn-videos-dialog').open)$('learn-videos-dialog').showModal();
  showLearnVideo(index);
}
async function startLearning(stage=0){
  if(state.learningStarting)return;state.learningStarting=true;
  try{
    $('learn-coach-dialog').close();
    if(!await startLocalBotGame())return;
    rememberLearningPractice();trackUsage('aprender-game-stage-'+stage);
    state.learning={stage,hints:true,pointsInfo:true,whoWins:true,roundMessages:[],paused:true,pausedAt:gameTime(),complete:false,scoreMessages:[],tutorialMessages:[{title:'Guía de cartas',pointAtGuide:true,text:'Podés tocar este ícono cuando quieras para abrir la guía. Te ayuda a reconocer tus cartas y saber cuáles son más poderosas.'},{title:'Ayudas',pointAtOptions:true,text:'Aquí podés deshabilitar las ayudas cuando vayas entendiendo.'},{title:'Elegí una carta para empezar',introLast:true,text:'Seleccioná cualquier carta de tu mano para empezar a jugar.'}]};
    // The table drew once before this was a practice: its first-table tips would open under the practice help.
    closeTableTips();
    state.bot=true;state.botDifficulty='normal';state.botMemory=null;
    state.room.players={player1:{name:cleanName($('player-name').value||savedPlayerName(),'Vos')},player2:{name:'Bot de práctica'}};
    Object.assign(state.room,{targetPoints:10,status:'started',openingDraw:null,createdAt:gameTime(),matchNumber:1,turnClock:null,practiceRules:{envido:stage>=1,flor:stage>=2}});
    if(stage===1){
      const deck=learningDeck(state.room);state.localHands={player1:deck.slice(0,3),player2:deck.slice(3,6)};
      state.localOriginalHands=structuredClone(state.localHands);state.room.muestra=deck[6];
      state.localTruth={player1:handEnvido(state.localHands.player1,deck[6]),player2:handEnvido(state.localHands.player2,deck[6])};
    }
    state.hand=[...state.localHands.player1];
    state.dismissedMatchEnd=null;state.focusedMatchEnd=null;
    renderGame();showView('game-view');if(stage>=1)openLearningHelp();else resumeLearning();
  }catch(error){console.error('[truco:learning]',error);toast('No se pudo iniciar la práctica. Volvé a intentar.');}
  finally{state.learningStarting=false;}
}
function learningGuidance(){
  const room=state.room,learning=state.learning;if(!learning||!room)return [];
  const original=state.localOriginalHands?.player1||state.hand,muestra=room.muestra,bet=room.pendingBet;
  if(learning.complete){
    const winner=matchWinner(room),name=room.players?.[winner]?.name||'El jugador';
    return [name+' ganó. Resultado: '+room.scores.player1+' a '+room.scores.player2+'. La partida era a 10.',
      learning.stage===0?'Podés seguir practicando lo básico o sumar el envido.':learning.stage===1?'Podés seguir con envido, volver a lo básico o sumar la flor.':'Podés seguir con todas las reglas, quitar la flor o volver a lo básico.'];
  }
  if(bet?.revealMode&&bet.revealTurn==='player1')return ['Arrastrá los números y tocá DECLARAR. Si no superás al rival, podés decir SON BUENAS.',explainEnvido(original,muestra).explanation];
  if(bet?.responder==='player1'){
    if(bet.type==='truco'){
      const stake=Number(bet.stake)||2,declined=stake-1;
      const text='QUIERO hace que jueguen por '+stake+' puntos. NO QUIERO le da '+declined+' '+(declined===1?'punto':'puntos')+' al rival y se vuelve a repartir.';
      const raise=stake<4?({2:'RETRUCO',3:'VALE CUATRO'}[stake]+' es una pregunta al rival: si acepta, juegan por '+(stake+1)+' puntos; si no acepta, ganás '+stake+' puntos.'):'';
      return [text,...(raise?[raise]:[])];
    }
    if(bet.type==='envido'){const points=Number(bet.stake)||2,declined=Number(bet.accepted)||1;return ['Si aceptás, el que sume más tantos de envido gana '+points+' puntos. Si no aceptás, el rival gana '+declined+' '+(declined===1?'punto':'puntos')+'.'];}
    if(bet.type==='flor'){const points=Number(bet.stake)||3,declined=declinedFlorPoints(bet);return [bet.single&&!roomHasFlor(room,original)?'Si no tenés flor, el rival gana 3 puntos.':'Si aceptás, el que sume más tantos de flor gana '+points+' puntos. Si no aceptás, el rival gana '+declined+' '+(declined===1?'punto':'puntos')+'.'];}
  }
  if(bet)return ['Esperá la respuesta del bot. No hay límite de tiempo.'];
  if(roomHasFlor(room,original)&&!room.florSettled&&!room.flors?.player1)return ['Tenés FLOR de '+florValue(original,muestra)+' tantos. Si querés cantarla, hacelo antes de tirar. Podés jugar sin declararla; después de tu primera carta ya no podés reclamarla. Con flor declarada no se juega envido.',explainFlor(original,muestra).explanation];
  if(room.resolvingTrick||room.pendingNextHand||room.status==='revealing')return ['Mirá las cartas y el resultado de la ronda. Cerrá este mensaje para continuar.'];
  const guidance=[];
  if(canCallFirstRoundEnvido(room,'player1',state.hand))guidance.push('Tenés '+handEnvido(original,muestra)+(handEnvido(original,muestra)===1?' tanto':' tantos')+'. Podés cantar ENVIDO antes de tirar tu primera carta.');
  if(room.turn==='player1'&&state.hand.length){
    const opponent=(room.trickCards||[]).find(item=>item.playerId==='player2')?.card;
    const sorted=[...state.hand].sort((a,b)=>cardStrength(a,muestra)-cardStrength(b,muestra));
    const choice=opponent?sorted.find(card=>cardStrength(card,muestra)>cardStrength(opponent,muestra)):sorted[sorted.length-1];
    guidance.push(choice?'Podés probar '+cardStudyName(choice)+(pieceOrder(choice,muestra)?', una pieza.':opponent?' para ganar esta ronda.':', tu carta más fuerte.'):'No podés superar esa carta. Podés guardar tu mejor carta para otra ronda.');
  }else guidance.push('Ahora juega el bot. Mirá cómo se resuelve la ronda.');
  return guidance;
}
function learningMessageKey(){
  return JSON.stringify([state.room?.handNumber,state.room?.trickNo,learningGuidance()]);
}
function queueLearningPoints(before,after,entries){
  if(!state.learning||state.learning.pointsInfo===false)return;
  for(const player of ['player1','player2']){
    const points=(after[player]||0)-(before.scores[player]||0);if(points<=0)continue;
    const details=(entries||[]).slice((before.handScoreEntries||[]).length).filter(entry=>entry.player===player).map(entry=>entry.detail);
    const wonRounds=(before.tricks||[]).filter(round=>round.winner===player).length;
    const reason=details.map(detail=>{
      if(!detail.startsWith('Mano ganada'))return detail;
      const level=Number(before.trucoLevel)||1;
      if(level>1)return 'Se jugó '+({2:'truco',3:'retruco',4:'vale cuatro'}[level]||'truco')+'. '+({2:'Truco = 2 puntos',3:'Retruco = 3 puntos',4:'Vale cuatro = 4 puntos'}[level]||'');
      if(wonRounds>=2)return (player==='player1'?'Ganaste':'Ganó')+' dos rondas.';
      if(wonRounds===1)return 'Ganó una ronda y la otra empató. Una ronda ganada y una empatada alcanzan para ganar la mano.';
      return 'El rival se fue al mazo o no quiso el truco. La mano sin truco vale 1 punto.';
    }).join('\n');
    const subject=player==='player1'?'Sumaste':(before.players?.[player]?.name||'El bot')+' sumó';
    state.learning.scoreMessages??=[];
    const terminal=Math.max(...Object.values(after))>=targetPoints(before);
    const explanation=terminal?reason.replace(/Se vuelve a repartir\.?/gi,'').trim():reason;
    state.learning.scoreMessages.push(subject+' '+points+' '+(points===1?'punto':'puntos')+'.\n'+(explanation||'Por los puntos de esta mano.')+(after[player]>=targetPoints(before)?'\n'+(player==='player1'?'Ganaste la partida.':(before.players?.[player]?.name||'El bot')+' ganó la partida.'):''));
  }
}
function positionLearningScoreArrow(){
  positionLearningControls();
  const header=document.querySelector('#game-view .game-topbar');
  const top=(header?.getBoundingClientRect().bottom||80)+10;
  // Both coaching dialogs share the rival zone; neither participates in board layout.
  for(const hint of [$('learning-hint'),$('learning-points-tip')]){
    if(!hint.open)continue;
    const marker=document.querySelector('.mobile-score').getBoundingClientRect();
    const points=hint.id==='learning-points-tip'||state.learning?.activeScoreMessage;
    const guide=state.learning?.activeTutorial?.pointAtGuide;
    const left=Math.max(16,marker.right+56),available=window.innerWidth-left-16;
    const beside=points&&available>=240;
    hint.style.width=Math.min(380,beside?available:window.innerWidth-32)+'px';
    hint.style.left=(beside?left:(window.innerWidth-parseFloat(hint.style.width))/2)+'px';
    hint.style.right='auto';
    hint.style.top=(points?(beside?top+48:Math.max(top+100,marker.bottom+56)):guide?top+90:top+24)+'px';
  }
  const tipActive=$('learning-points-tip').open;
  $('learning-points-arrow').classList.toggle('hidden',!tipActive);
  if(tipActive)$('learning-score-arrow').classList.add('hidden');
  const dialog=tipActive?$('learning-points-tip'):$('learning-hint'),arrow=$(tipActive?'learning-points-arrow':'learning-score-arrow'),path=$(tipActive?'learning-points-arrow-path':'learning-score-arrow-path');
  const scoreActive=dialog.open&&state.learning?.activeScoreMessage,trucoActive=dialog.open&&state.learning?.activeTutorial?.pointAtTruco;
  const guideActive=dialog.open&&state.learning?.activeTutorial?.pointAtGuide,optionsActive=dialog.open&&state.learning?.activeTutorial?.pointAtOptions;
  const active=tipActive||scoreActive||trucoActive||guideActive||optionsActive;
  arrow.classList.toggle('hidden',!active);
  document.querySelectorAll('.scoreboard,.mobile-score').forEach(marker=>marker.classList.toggle('learning-score-highlight',!!scoreActive));
  if(!active)return;
  {
    const targetElement=guideActive?$('game-sheet'):optionsActive?$('learn-hints').closest('label'):trucoActive?$('player-actions').querySelector('[data-action="truco"]'):[...document.querySelectorAll('.mobile-score,.scoreboard')].find(el=>el.getBoundingClientRect().width&&el.getBoundingClientRect().height);
    if(!targetElement){arrow.classList.add('hidden');return;}
    const target=targetElement.getBoundingClientRect();
    if(!target.width||!target.height){arrow.classList.add('hidden');return;}
    arrow.setAttribute('viewBox','0 0 '+window.innerWidth+' '+window.innerHeight);
    path.removeAttribute('marker-end');
    path.setAttribute('d',learningArrowPath(dialog.getBoundingClientRect(),target));
    return;
  }
}
function learningArrowPath(box,target){
  // Join the nearest visible edges. Control points stay between the endpoints,
  // including when the tally sits against the left edge of a narrow screen.
  const clamp=(value,min,max)=>Math.max(min,Math.min(max,value));
  const cx=target.left+target.width/2,cy=target.top+target.height/2;
  let x1,y1,x2,y2;
  if(target.bottom<box.top||target.top>box.bottom){
    const below=target.top>box.bottom;
    x1=clamp(cx,box.left+16,box.right-16);y1=below?box.bottom:box.top;
    x2=clamp(x1,target.left+4,target.right-4);y2=below?target.top-7:target.bottom+7;
    const mid=(y1+y2)/2;
    const direction=below?1:-1;
    return `M ${x1} ${y1} C ${x1} ${mid} ${x2} ${mid} ${x2} ${y2} M ${x2-6} ${y2-direction*10} L ${x2} ${y2} L ${x2+6} ${y2-direction*10}`;
  }
  const right=cx>box.left+box.width/2;
  x1=right?box.right:box.left;y1=clamp(cy,box.top+16,box.bottom-16);
  x2=right?target.left-7:target.right+7;y2=clamp(y1,target.top+4,target.bottom-4);
  const mid=(x1+x2)/2;
  const direction=right?1:-1;
  return `M ${x1} ${y1} C ${mid} ${y1} ${mid} ${y2} ${x2} ${y2} M ${x2-direction*10} ${y2-6} L ${x2} ${y2} L ${x2-direction*10} ${y2+6}`;
}
const learningSeen=new Set((()=>{try{return JSON.parse(localStorage.getItem('truco-learning-seen-v1')||'[]');}catch{return [];}})());
function learningHelpTopic(bet=state.room?.pendingBet){
  return ['response',bet?.type,bet?.called,bet?.stake,!!bet?.single,!!bet?.revealMode,!!bet?.suspendedBet].join(':');
}
function enqueueLearningHelp(message,topic,repeat=false){
  const learning=state.learning;
  if(!learning?.hints||(!repeat&&learningSeen.has(topic)))return;
  learning.tutorialMessages??=[];
  if(!learning.tutorialMessages.some(item=>item.topic===topic))learning.tutorialMessages.push({...message,topic});
}
function rememberLearningHelp(topic){
  if(!topic)return;
  learningSeen.add(topic);
  try{localStorage.setItem('truco-learning-seen-v1',JSON.stringify([...learningSeen]));}catch{}
}
function queueLearningAction(action,bet=state.room?.pendingBet){
  const learning=state.learning,room=state.room;
  if(!learning?.hints||state.playerId!=='player1'||!room)return;
  // The score popup already explains a declined bet or folding.
  if(learning.pointsInfo!==false&&(action==='no'||action==='fold'||(action==='yes'&&bet?.type==='flor')))return;
  const pointsText=value=>value+' '+(value===1?'punto':'puntos');
  const stake=Number(bet?.stake)||1;
  const declined=bet?.type==='truco'?Math.max(1,stake-1):bet?.type==='flor'?declinedFlorPoints(bet):Number(bet?.accepted)||1;
  let title,text;
  if(action==='fold'){
    title='Te fuiste al mazo';text='El rival gana los puntos que estaban en juego hasta ese momento. Se vuelve a repartir.';
  }else if(action==='declare'||action==='good'){
    title=action==='good'?'Dijiste SON BUENAS':'Declaraste tus tantos';
    text=action==='good'?'Aceptaste que el rival tiene más tantos. Los puntos del envido se verifican al terminar la mano.':'El rival compara sus tantos con los que declaraste. Gana quien tenga más; si empatan, gana quien es mano. Los tantos se verifican al terminar la mano.';
  }else if(action==='yes'||action==='no'){
    const singleFlor=bet?.type==='flor'&&bet.single;
    title=singleFlor&&action==='no'?'Dijiste TIENE':bet?.type==='flor'&&bet.called==='flor'&&action==='yes'?'Dijiste LA MÍA ES FLOR':'Dijiste '+(action==='yes'?'QUIERO':'NO QUIERO');
    if(action==='no')text='El rival gana '+pointsText(declined)+'. '+(bet?.type==='truco'?'Se vuelve a repartir.':'La mano sigue jugando con normalidad.');
    else if(bet?.type==='truco')text='Aceptaste jugar la mano por '+pointsText(stake)+'.';
    else text='El que tenga más tantos de '+(bet?.type==='flor'?'flor':'envido')+' gana '+pointsText(stake)+'. Si empatan, gana quien es mano. '+(bet?.type==='envido'?'Ahora hay que declarar los tantos.':'Después se sigue jugando la mano.');
  }else if(bet&&['envido','flor'].includes(bet.type)){
    title='Dijiste '+betCallNames(bet).join(' + ').toUpperCase();
    text='Si el rival acepta, el que tenga más tantos de '+bet.type+' gana '+pointsText(stake)+'. Si no acepta, ganás '+pointsText(declined)+'. Después se sigue jugando la mano.';
    if(bet.suspendedBet?.type==='truco')text+=' Primero se resuelve el '+bet.type+' y después se responde el truco.';
  }else return;
  enqueueLearningHelp({title,text},['action',action,bet?.type,bet?.called,stake,!!bet?.single,!!bet?.suspendedBet].join(':'));
}
function queueLearningTrucoCall(stake,player){
  const learning=state.learning;
  if(!learning||player!=='player1')return;
  learning.hasCalledTruco=true;learning.trucoReminderPending=false;
  if(!learning.hints)return;
  const name={2:'TRUCO',3:'RETRUCO',4:'VALE 4'}[stake],declined=stake-1;
  enqueueLearningHelp({title:'Dijiste '+name,text:'Si el rival acepta, juegan por '+stake+' puntos. Si el rival no acepta, ganás '+declined+' '+(declined===1?'punto':'puntos')+' y se vuelve a repartir.'},'truco-call:'+stake,true);
}
function queueLearningTrucoReminder(){
  const learning=state.learning,room=state.room;
  if(!learning||learning.stage!==0||!learning.hints||!learning.trucoReminderPending||Number(room.handNumber)<=Number(learning.trucoReminderAfterHand)||learning.hasCalledTruco||learning.trucoReminderShown||room.status!=='started'||room.pendingBet||room.resolvingTrick||room.pendingNextHand||room.endReveal&&!room.endReveal.done)return;
  learning.trucoReminderPending=false;learning.trucoReminderShown=true;
  learning.tutorialMessages??=[];
  learning.tutorialMessages.push({title:'Podés gritar TRUCO',pointAtTruco:true,text:'Si tocás TRUCO, podés aumentar los puntos en juego. Sin truco se juega por 1 punto. Con truco se juega por 2 puntos. El rival tiene que aceptar; si no acepta, ganás 1 punto.'});
}
function setLearningWhoWins(enabled){
  if(!state.learning)return;
  state.learning.whoWins=enabled;
  $('learn-who-wins').checked=enabled;
  if(!enabled){
    state.learning.roundMessages=[];
    if(state.learning.activeTutorial?.roundCards&&$('learning-hint').open)$('learning-hint').close();
  }
  renderLearning();
}
// Practice: each answer button with one short line on what it does, in the order shown below.
function learningAnswerOptions(room,bet){
  const pts=n=>n+' '+(Number(n)===1?'punto':'puntos');
  if(bet.type==='truco'){
    const stake=Number(bet.stake)||2,options=[['QUIERO','Juegan esta mano por '+pts(stake)+'.'],['NO QUIERO','El bot gana '+pts(stake-1)+' y se reparte de nuevo.']];
    if(stake<4)options.push([stake===2?'RETRUCO':'VALE 4','Subís a '+pts(stake+1)+'. Si el bot no quiere, ganás '+pts(stake)+'.']);
    return options;
  }
  if(bet.type==='envido'){
    const options=[['QUIERO','Gana quien tenga más tantos: '+pts(Number(bet.stake)||2)+'.'],['NO QUIERO','El bot gana '+pts(Number(bet.accepted)||1)+'.']];
    if(canRaiseEnvido(bet)&&!Object.keys(room.flors||{}).length)options.push(['ENVIDO · REAL · FALTA','Subís los puntos en juego.']);
    return options;
  }
  if(bet.type==='flor'){
    const hand=state.localOriginalHands?.player1||state.hand,stake=Number(bet.stake)||3;
    const texts={yes:bet.single?'Cantás tu flor y compiten las dos.':bet.called==='flor'?'Siguen jugando. Al final, la flor más alta gana '+pts(stake)+'.':'La flor más alta gana '+pts(stake)+'.',
      no:bet.single?'No tenés flor: el bot gana 3 puntos.':'El bot gana '+pts(declinedFlorPoints(bet))+'.',
      'raise-conflor':'Apostás '+pts(florBetPoints(room,'conflor'))+' a la flor más alta.','raise-faltaflor':'Apostás la partida a la flor más alta.'};
    return florAnswers(bet,roomHasFlor(room,hand)).map(([action,label])=>[label,texts[action]||'']);
  }
  return [];
}
function learningResponseTitle(room,bet){
 if(!bet)return 'Antes de responder';
 if(bet.revealMode&&bet.caller===state.playerId)return 'Declarar tus tantos de envido';
 if(bet.revealMode&&bet.caller==null)return 'Declarar tus tantos de envido';
 const name=state.localGame&&bet.caller==='player2'?'El bot':room.players?.[bet.caller]?.name||'El rival';
 if(bet.type==='truco')return name+(Number(bet.stake)===2?' gritó ':' dice ')+({2:'TRUCO',3:'RETRUCO',4:'VALE 4'}[bet.stake]||'TRUCO');
 if(bet.type==='flor')return name+' cantó '+betCallNames(bet).join(' + ').toUpperCase();
 if(bet.type==='envido')return name+' dijo '+betCallNames(bet).join(' + ').toUpperCase();
 return 'Antes de responder';
}
function showLearningMessage(){
  if(!state.learning||state.learning.paused||state.learning.complete||document.querySelector('.learn-coach-dialog[open]'))return;
  if(state.learning.pointsInfo===false)state.learning.scoreMessages=[];
  if(!state.learning.hints)state.learning.tutorialMessages=[];
  queueLearningTrucoReminder();
  const roundMessage=state.learning.whoWins!==false?state.learning.roundMessages?.shift():null;
  const tutorial=roundMessage||state.learning.tutorialMessages?.shift();
  const room=state.room,bet=room.pendingBet,scoreMessage=tutorial?null:state.learning.scoreMessages?.shift();
  if(!tutorial&&!scoreMessage&&!state.learning.hints)return;
  // Explain actual scoring and new calls; ordinary turns and round pauses need no popup.
  if(!tutorial&&!scoreMessage&&(!bet||(bet.revealMode?bet.revealTurn!=='player1':bet.responder!=='player1')))return;
  const key=tutorial?'tutorial:'+crypto.randomUUID():scoreMessage?'score:'+crypto.randomUUID():learningMessageKey();
  if(!tutorial&&!scoreMessage&&(state.learning.acknowledgedMessage===key||(bet?.type!=='truco'&&learningSeen.has(learningHelpTopic(bet)))))return;
  if(!scoreMessage&&!roundMessage){const topic=tutorial?.topic||learningHelpTopic(bet);rememberLearningHelp(topic);}
  pauseLearning();state.learning.activeMessage=key;state.learning.activeScoreMessage=!!scoreMessage;state.learning.activeTutorial=tutorial||null;
  $('learning-message-title').textContent=scoreMessage?'':tutorial?.title||learningResponseTitle(room,bet);
  $('learning-message-title').classList.toggle('hidden',!!scoreMessage);
  $('learning-hint').classList.toggle('score-message',!!scoreMessage);
  if(scoreMessage){$('learning-hint').removeAttribute('aria-labelledby');$('learning-hint').setAttribute('aria-label','Puntos de la mano');}
  else{$('learning-hint').removeAttribute('aria-label');$('learning-hint').setAttribute('aria-labelledby','learning-message-title');}
  const body=$('learning-message-body');body.replaceChildren();
  const answers=!tutorial&&!scoreMessage&&bet&&!bet.revealMode&&bet.responder==='player1'?learningAnswerOptions(room,bet):[];
  $('learning-hint').classList.toggle('answer-message',answers.length>0);
  if(answers.length){
    const ask=document.createElement('p'),list=document.createElement('ul');
    ask.className='learning-answer-ask';ask.textContent='¿Qué respondés?';list.className='learning-answers';
    for(const [label,text] of answers){const item=document.createElement('li'),name=document.createElement('strong'),detail=document.createElement('span');name.textContent=label;detail.textContent=text;item.append(name,detail);list.append(item);}
    body.append(ask,list);
  }else (tutorial?[tutorial.text]:scoreMessage?[scoreMessage]:learningGuidance()).flatMap(text=>text.replace(/\.\s*/g,'.\n').split('\n')).filter(text=>text.trim()).forEach(text=>{const p=document.createElement('p');p.textContent=text;body.append(p);});
  const studyButton=$('learning-message-study'),kind=!tutorial&&!scoreMessage&&['envido','flor'].includes(bet?.type)?bet.type:null;
  studyButton.classList.toggle('hidden',!kind);
  studyButton.dataset.studyKind=kind||'';
  studyButton.textContent=kind==='flor'?'Cómo sumar mis puntos de flor':'Cómo sumar mis puntos de envido';
  $('learning-round-guide').classList.toggle('hidden',!roundMessage);
  $('learning-round-disable').classList.toggle('hidden',!roundMessage);
  $('learning-hint').showModal();
  renderCallNotice();
  requestAnimationFrame(positionLearningScoreArrow);
}
function positionLearningControls(){
  if(!state.learning||!state.localGame)return;
  const game=$('game-view'),box=game.getBoundingClientRect(),header=game.querySelector('.game-topbar'),hand=$('hand').getBoundingClientRect();
  if(header)game.style.setProperty('--learning-exit-top',(header.getBoundingClientRect().bottom-box.top+10)+'px');
  const exit=$('learn-menu').getBoundingClientRect(),feltBox=$('felt-area').getBoundingClientRect();
  game.style.setProperty('--learning-marker-top',Math.max(12,exit.bottom-feltBox.top+12)+'px');
  game.style.setProperty('--learning-options-top',(hand.top+hand.height/2-box.top)+'px');
  const cards=[...$('hand').querySelectorAll('.hand-card')].map(card=>card.getBoundingClientRect());
  if(cards.length){
    const felt=$('felt-area').getBoundingClientRect(),rounds=$('learning-rounds');
    rounds.style.top=(Math.min(...cards.map(card=>card.top))-felt.top-18)+'px';
    rounds.style.left=((Math.min(...cards.map(card=>card.left))+Math.max(...cards.map(card=>card.right)))/2-felt.left)+'px';
  }
}
function renderLearningRounds(){
  const el=$('learning-rounds'),active=!!(state.learning&&state.localGame);
  el.classList.toggle('hidden',!active);
  if(!active){el.replaceChildren();return;}
  const rounds=state.room?.tricks||[],labels=[];
  el.innerHTML=[0,1,2].map(index=>{
    const round=rounds[index],result=!round?'pending':round.winner===state.playerId?'won':round.winner?'lost':'tied';
    labels.push('Ronda '+(index+1)+': '+({pending:'pendiente',won:'ganada',lost:'perdida',tied:'empate'}[result]));
    return '<i class="inactivity-circle round-'+result+'" aria-hidden="true"></i>';
  }).join('');
  el.setAttribute('aria-label',labels.join('. '));
}
function renderLearning(){
  const active=!!(state.learning&&state.localGame);
  $('learning-toolbar').classList.toggle('hidden',!active);$('game-view').classList.toggle('learning-mode',active);
  renderLearningRounds();
  if(!active){if($('learning-hint').open)$('learning-hint').close();return;}
  $('learn-hints').checked=state.learning.hints;
  $('learn-points-info').checked=state.learning.pointsInfo!==false;
  $('learn-who-wins').checked=state.learning.whoWins!==false;
  requestAnimationFrame(positionLearningControls);
  showLearningMessage();
  if(state.learning.paused)return;
  if(!state.learning.complete&&state.room.status==='complete'&&(!state.room.endReveal||state.room.endReveal.done)){
    const room=state.room;queueMicrotask(()=>{if(state.room===room&&room.status==='complete'&&(!room.endReveal||room.endReveal.done))finishLearningHand();});
  }
}
function armLearningTransition(transition){
  transition.dueAt=gameTime()+transition.remaining;
  transition.timer=setTimeout(()=>{
    if(!state.learning||state.learning.transition!==transition||state.room!==transition.room||state.learning.paused)return;
    state.learning.transition=null;transition.callback();
  },transition.remaining);
  return transition.timer;
}
function scheduleLocalTransition(room,callback,delay){
  if(!state.learning)return setTimeout(callback,delay);
  clearTimeout(state.learning.transition?.timer);
  const transition={room,callback,remaining:Math.max(0,delay),timer:null,dueAt:null};
  state.learning.transition=transition;
  return state.learning.paused?null:armLearningTransition(transition);
}
function pauseLearning(){
  const learning=state.learning;if(!learning)return;
  if(!learning.paused){learning.pausedAt=gameTime();learning.paused=true;}
  for(const tag of document.querySelectorAll('.trick-winner-label'))tag.classList.add('is-paused');
  clearTimeout(state.botTimer);state.botTimer=null;
  const transition=learning.transition;
  if(transition?.timer!=null){
    transition.remaining=Math.max(0,transition.dueAt-gameTime());
    clearTimeout(transition.timer);transition.timer=null;
  }
}
function resumeLearning(){
  const learning=state.learning;
  if(!learning||learning.complete||document.querySelector('.learn-coach-dialog[open]'))return;
  if(learning.paused){
    const elapsed=Math.max(0,gameTime()-(learning.pausedAt??gameTime())),room=state.room;
    if(room?.resolutionEndsAt)room.resolutionEndsAt+=elapsed;
    if(room?.pendingNextHand?.endsAt)room.pendingNextHand.endsAt+=elapsed;
    if(room?.endReveal?.endsAt)room.endReveal.endsAt+=elapsed;
    learning.paused=false;learning.pausedAt=null;
    if(learning.transition)armLearningTransition(learning.transition);
  }
  renderGame();
  if(!learning.paused&&!document.querySelector('.learn-coach-dialog[open]')&&learning.afterScoreMessage){
    const callback=learning.afterScoreMessage;learning.afterScoreMessage=null;callback();
  }
}
function openLearningHelp(){
  if(!state.learning)return;
  pauseLearning();state.learning.acknowledgedMessage=learningMessageKey();
  const stage=state.learning.stage,lesson=LEARNING_STAGES[stage],complete=state.learning.complete;
  $('learn-coach-step').textContent='Etapa '+(stage+1)+' de 3';
  $('learn-coach-title').textContent=complete?'Partida terminada':lesson.title;
  $('learn-coach-body').replaceChildren();
  (complete?learningGuidance():stage===1?['Primero vamos a practicar cómo sumar los puntos. Cuando estés listo, podés cerrar la práctica y seguimos jugando con envido.']:stage===0?lesson.intro.split('\n'):['Sumamos la flor. Se juega con envido y flor. Si algún jugador tiene flor, se cancelan las opciones del envido.','Tenés flor cuando tenés 3 cartas del mismo palo. Las piezas son comodines.']).forEach(text=>{const p=document.createElement('p');p.textContent=text;$('learn-coach-body').append(p);});
  $('learn-coach-continue').textContent=complete?'Seguir jugando así - Etapa '+(stage+1)+'/3':stage===1?'Practicar envido':stage===2?'Practicar la flor':'Entendido, a jugar';
  $('learn-coach-next').classList.toggle('hidden',!complete);
  $('learn-coach-next').textContent=stage===0?'Sumar el envido - Etapa 2/3':stage===1?'Sumar la flor - Etapa 3/3':'Quitar la flor - Etapa 2/3';
  $('learn-coach-previous').classList.toggle('hidden',!complete||stage===0);
  $('learn-coach-previous').textContent='Volver a la Etapa 1 sin envido';
  const actions=$('learn-coach-continue').parentElement;
  const stageButtons=stage===2?['learn-coach-previous','learn-coach-next','learn-coach-continue']:['learn-coach-previous','learn-coach-continue','learn-coach-next'];
  stageButtons.forEach(id=>actions.insertBefore($(id),$('learn-coach-menu')));

  if(!$('learn-coach-dialog').open)$('learn-coach-dialog').showModal();
}
function finishLearningHand(){
  if(!state.learning||Math.max(...Object.values(state.room?.scores||{}))<10)return false;
  if(state.learning.complete)return true;
  state.learning.complete=true;pauseLearning();trackUsage('aprender-game-finish-'+state.learning.stage);
  Object.assign(state.room,{status:'complete',pendingBet:null,turn:null,turnClock:null,endReveal:{done:true}});
  renderGame();openLearningHelp();return true;
}
function cardStudyName(card){return String(card.rank)+' de '+({'♦':'oro','♥':'copa','♠':'espada','♣':'basto'}[card.suit]||card.suit);}
function explainEnvido(hand,muestra){
  const pieces=hand.filter(card=>pieceOrder(card,muestra)),value=handEnvido(hand,muestra);
  const zeroNote=hand.some(card=>[10,11,12].includes(Number(card.rank))&&!pieceOrder(card,muestra))?' El 10, 11 y 12 comunes valen 0.':'';
  if(pieces.length===1){
    const piece=pieces[0],other=hand.filter(card=>card.id!==piece.id).sort((a,b)=>envidoValue(b,muestra)-envidoValue(a,muestra))[0];
    return {value,explanation:cardStudyName(piece)+' es pieza: vale '+envidoValue(piece,muestra)+' pts. Sumás '+envidoValue(other,muestra)+' pts del '+cardStudyName(other)+': '+envidoValue(piece,muestra)+' + '+envidoValue(other,muestra)+' = '+value+'.'+zeroNote};
  }
  let pair=null,best=-1;
  for(let a=0;a<hand.length;a++)for(let b=a+1;b<hand.length;b++)if(hand[a].suit===hand[b].suit){const sum=envidoValue(hand[a],muestra)+envidoValue(hand[b],muestra);if(sum>best){best=sum;pair=[hand[a],hand[b]];}}
  if(pair)return {value,explanation:'Elegís las dos mejores cartas del mismo palo: '+cardStudyName(pair[0])+' y '+cardStudyName(pair[1])+'. Sumás 20 + '+envidoValue(pair[0],muestra)+' + '+envidoValue(pair[1],muestra)+' = '+value+'.'+zeroNote};
  return {value,explanation:'No hay piezas ni dos cartas del mismo palo. Tus cartas valen '+hand.map(card=>envidoValue(card,muestra)).join(', ')+': elegís el mayor, '+value+'.'+zeroNote};
}
function explainFlor(hand,muestra){
  const pieces=hand.filter(card=>pieceOrder(card,muestra)),common=hand.filter(card=>!pieceOrder(card,muestra));
  const value=hasFlor(hand,muestra),replacement=pieces.find(card=>Number(card.rank)===12);
  const pieceNote=replacement?' El '+cardStudyName(replacement)+' es una pieza porque toma el valor del '+cardStudyName(muestra)+' que está en la muestra.':'';
  let explanation;
  if(pieces.length>=2)explanation='Es flor porque tenés '+pieces.length+' piezas: '+pieces.map(cardStudyName).join(', ')+'. La muestra es '+cardStudyName(muestra)+'.';
  else if(hand.every(card=>card.suit===hand[0].suit))explanation='Es flor porque las 3 cartas son del mismo palo.';
  else if(pieces.length===1&&common[0].suit===common[1].suit)explanation='Es flor: '+cardStudyName(pieces[0])+' es pieza y las otras 2 cartas son del mismo palo.';
  else explanation=pieces.length===1?'No es flor: tenés una pieza, pero las otras 2 cartas son de palos diferentes.':'No es flor: las 3 cartas no son del mismo palo y no tenés piezas para formar otra combinación.';
  return {value,explanation:explanation+pieceNote};
}
function explainFlorPoints(hand,muestra){
  const pieces=hand.filter(card=>pieceOrder(card,muestra)).sort((a,b)=>envidoValue(b,muestra)-envidoValue(a,muestra));
  const common=hand.filter(card=>!pieceOrder(card,muestra)),value=florValue(hand,muestra);
  const parts=pieces.length?[envidoValue(pieces[0],muestra),...pieces.slice(1).map(card=>envidoValue(card,muestra)%10),...common.map(card=>envidoValue(card,muestra))]:[20,...common.map(card=>envidoValue(card,muestra))];
  let explanation=pieces.length?'Contás el valor completo de la pieza más alta: '+cardStudyName(pieces[0])+' vale '+envidoValue(pieces[0],muestra)+' pts.':'Las 3 cartas son del mismo palo. Sumás 20 más el valor de las 3 cartas.';
  if(pieces.length>1)explanation+=' De las otras piezas sumás solo la última cifra: '+pieces.slice(1).map(card=>cardStudyName(card)+' aporta '+(envidoValue(card,muestra)%10)+' pts').join('; ')+'.';
  if(pieces.length&&common.length)explanation+=' Sumás las cartas comunes: '+common.map(card=>cardStudyName(card)+' vale '+envidoValue(card,muestra)+' pts').join('; ')+'.';
  if(common.some(card=>[10,11,12].includes(Number(card.rank))))explanation+=' El 10, 11 y 12 comunes valen 0.';
  const replacement=pieces.find(card=>Number(card.rank)===12);
  if(replacement)explanation+=' El '+cardStudyName(replacement)+' es una pieza porque toma el valor del '+cardStudyName(muestra)+' que está en la muestra.';
  return {value,explanation:explanation+' Total: '+parts.join(' + ')+' = '+value+' pts.'};
}
let studyExercise=null;
function makeStudyExercise(kind){
  // Envido exercises exclude flor hands, which belong to the flor practice.
  let pool,hand,muestra;const wantFlor=kind==='flor-points'||(kind==='flor'&&Math.random()<0.5);
  do{pool=shuffleDeck();hand=pool.slice(0,3);muestra=pool[3];}while(kind==='envido'?hasFlor(hand,muestra):hasFlor(hand,muestra)!==wantFlor);
  return {kind,hand,muestra,answered:false};
}
function openStudy(kind){trackUsage('aprender-game-'+kind);pauseLearning();nextStudy(kind);if(!$('learn-study-dialog').open)$('learn-study-dialog').showModal();}
function nextStudy(kind=studyExercise?.kind||'envido'){
  studyExercise=makeStudyExercise(kind);
  $('learn-study-title').textContent=kind==='envido'?'¿Cuántos tantos tenés?':kind==='flor-points'?'¿Cuántos puntos tiene tu flor?':'¿Tenés flor?';
  $('learn-study-count-help').textContent=kind==='flor'?'Cómo saber si tenés flor':kind==='flor-points'?'Cómo sumar los puntos de la flor':'Cómo contar el envido';
  const cards=$('learn-study-cards');cards.replaceChildren();
  const add=(card,label)=>{const wrap=document.createElement('div'),caption=document.createElement('span'),image=document.createElement('div');wrap.className='study-card';caption.textContent=label;image.className='sprite-card';image.style.cssText=cardImageStyle(card);image.setAttribute('role','img');image.setAttribute('aria-label',cardAccessibleName(card));wrap.append(caption,image);cards.append(wrap);};
  studyExercise.hand.forEach((card,index)=>add(card,'Carta '+(index+1)));
  // The muestra lies face up under the deck, as on the table.
  const deck=document.createElement('div'),label=document.createElement('span'),stack=document.createElement('div'),muestra=document.createElement('div'),back=document.createElement('div');
  deck.className='study-deck';label.textContent='Muestra';stack.className='study-deck-stack';
  muestra.className='sprite-card study-muestra';muestra.style.cssText=cardImageStyle(studyExercise.muestra);muestra.setAttribute('role','img');muestra.setAttribute('aria-label',cardAccessibleName(studyExercise.muestra)+', muestra');
  back.className='study-deck-back';back.setAttribute('aria-hidden','true');stack.append(muestra,back);deck.append(label,stack);cards.append(deck);
  $('learn-study-envido').classList.toggle('hidden',kind==='flor');$('learn-study-flor').classList.toggle('hidden',kind!=='flor');
  $('learn-study-value').max=kind==='flor-points'?'47':'37';$('learn-study-value').value='';$('learn-study-check').disabled=false;
  $('learn-study-feedback').textContent='';$('learn-study-feedback').className='study-feedback';
  $('learn-study-next').classList.add('hidden');
  $('learn-study-flor').querySelectorAll('button').forEach(button=>button.disabled=false);
}
function checkStudy(answer){
  if(!studyExercise||studyExercise.answered)return;
  const exercise=studyExercise,result=exercise.kind==='envido'?explainEnvido(exercise.hand,exercise.muestra):exercise.kind==='flor-points'?explainFlorPoints(exercise.hand,exercise.muestra):explainFlor(exercise.hand,exercise.muestra);
  const max=exercise.kind==='flor-points'?47:37;
  if(exercise.kind!=='flor'&&(!Number.isInteger(answer)||answer<0||answer>max)){ $('learn-study-feedback').textContent=`Escribí un número entero entre 0 y ${max}.`;return;}
  const correct=answer===result.value;exercise.answered=true;
  const feedback=(correct?'¡Correcto! ':exercise.kind!=='flor'?'Tu respuesta fue '+answer+'. '+(exercise.kind==='flor-points'?'Tu flor suma '+result.value+' pts. ':'Tenés '+result.value+(result.value===1?' tanto. ':' tantos. ')):result.value?'Esta mano sí tiene flor. ':'Esta mano no tiene flor. ')+result.explanation;
  // The verdict first, in green or red, and the explanation under it.
  const verdict=document.createElement('strong'),body=document.createElement('span');
  verdict.className='study-verdict';verdict.textContent=correct?'Correcto':'Incorrecto';body.textContent=feedback.replace(/^¡Correcto! /,'').replace(/\.\s*/g,'.\n').trim();
  $('learn-study-feedback').replaceChildren(verdict,body);
  $('learn-study-feedback').className='study-feedback '+(correct?'study-correct':'study-incorrect');
  $('learn-study-check').disabled=true;$('learn-study-flor').querySelectorAll('button').forEach(button=>button.disabled=true);
  $('learn-study-next').classList.remove('hidden');
}
function openFlorPointsHelp(){pauseLearning();if(!$('learn-flor-points-help-dialog').open)$('learn-flor-points-help-dialog').showModal();}
function openFlorCountHelp(){pauseLearning();if(!$('learn-flor-help-dialog').open)$('learn-flor-help-dialog').showModal();}
function openEnvidoCountHelp(){pauseLearning();if(!$('learn-envido-help-dialog').open)$('learn-envido-help-dialog').showModal();}
function markPracticeGuideCards(){
  const roundGuide=!!state.learning?.activeTutorial?.roundCards;
  const hand=!roundGuide&&state.learning&&state.localGame&&$('game-view').classList.contains('active')?localHand('player1'):[];
  for(const row of $('learn-sheet-dialog').querySelectorAll('[data-guide-strength]')){
    row.querySelector('.guide-owned-cards')?.remove();
    row.querySelector('.guide-played-cards')?.remove();
    const played=state.learning?.activeTutorial?.roundCards||[];
    const matches=played.filter(item=>cardStrength(item.card,state.room?.muestra)===Number(row.dataset.guideStrength));
    row.classList.toggle('guide-played',matches.length>0);
    if(matches.length){
      const label=document.createElement('span');label.className='guide-played-cards';
      label.textContent=matches.map(item=>(item.playerId==='player1'?'Vos jugaste: ':'El rival jugó: ')+cardStudyName(item.card)).join(' · ');
      (row.tagName==='TR'?row.cells[0]:row).append(label);
    }
    const cards=hand.filter(card=>cardStrength(card,state.room?.muestra)===Number(row.dataset.guideStrength));
    row.classList.toggle('guide-owned',cards.length>0);
    if(!cards.length)continue;
    const label=document.createElement('span');label.className='guide-owned-cards';
    label.textContent='Tenés: '+cards.map(cardStudyName).join(' · ');
    (row.tagName==='TR'?row.cells[0]:row).append(label);
  }
}
function renderGuidePlayedCards(){
  const el=$('guide-played-round');el.replaceChildren();
  const played=state.learning?.activeTutorial?.roundCards||[];
  el.classList.toggle('hidden',!played.length);
  if(!played.length)return;
  const heading=document.createElement('p');heading.textContent='Cartas jugadas en esta ronda';el.append(heading);
  const cards=document.createElement('div');cards.className='guide-round-cards';
  for(const item of played){
    const wrap=document.createElement('div'),label=document.createElement('span'),card=document.createElement('div');
    label.textContent=item.playerId==='player1'?'Tu carta':'Carta del rival';
    card.className='sprite-card';card.style.cssText=cardImageStyle(item.card);card.setAttribute('role','img');card.setAttribute('aria-label',cardAccessibleName(item.card));
    wrap.append(label,card);cards.append(wrap);
  }
  el.append(cards);
}
// From the Aprender menu the guide is "Cartas y Señas": each card with a sign shows the face
// doing it, and tapping that line plays it. During a game it stays the plain card guide.
function openStudySheet(signs=false){trackUsage('aprender-game-guide');pauseLearning();renderGuidePlayedCards();markPracticeGuideCards();showCardSigns(signs===true);if(!$('learn-sheet-dialog').open)$('learn-sheet-dialog').showModal();}
function showCardSigns(on){
  const dialog=$('learn-sheet-dialog');dialog.classList.toggle('with-signs',on);closeCardSign();
  $('learn-sheet-title').textContent=on?'Cartas y Señas':'Guía de cartas';
  dialog.querySelector('.card-guide-intro').textContent=on?'Las cartas están ordenadas de más poderosas a menos poderosas. Tocá una carta para ver su seña.':'Las cartas están ordenadas de más poderosas a menos poderosas.';
  for(const row of dialog.querySelectorAll('[data-guide-strength]')){
    row.querySelector('.guide-sign')?.remove();
    const sign=CARD_SIGNS[row.dataset.guideStrength];
    row.classList.toggle('guide-has-sign',on&&!!sign);
    if(!on||!sign){row.removeAttribute('tabindex');row.removeAttribute('role');continue;}
    const icon=document.createElement(row.tagName==='TR'?'td':'span');icon.className='guide-sign';icon.innerHTML=signFaceSvg(sign.kind,{pose:true});
    row.append(icon);row.tabIndex=0;row.setAttribute('role','button');
  }
}
function guideCardName(row){return (row.tagName==='TR'?row.cells[0].firstChild?.textContent:row.firstChild?.textContent)?.trim()||'';}
function openCardSign(row){
  const sign=CARD_SIGNS[row.dataset.guideStrength];if(!sign)return;
  const name=guideCardName(row),strength=Number(row.dataset.guideStrength);
  // The common cards are listed by number alone: "El 3".
  $('sign-viewer-title').textContent=(strength<87?'El ':'')+name.charAt(0).toUpperCase()+name.slice(1);
  $('sign-viewer-face').innerHTML=signFaceSvg(sign.kind,{label:sign.text});$('sign-viewer-text').textContent=sign.text;
  $('sign-viewer').classList.remove('hidden');$('sign-viewer-close').focus();
}
function closeCardSign(){$('sign-viewer').classList.add('hidden');$('sign-viewer-face').replaceChildren();}
$('learn-sheet-dialog').addEventListener('click',event=>{
  if(!$('learn-sheet-dialog').classList.contains('with-signs'))return;
  if(event.target.closest('#sign-viewer-close')||event.target.id==='sign-viewer'){closeCardSign();return;}
  const row=event.target.closest('.guide-has-sign');if(row)openCardSign(row);
});
// Escape closes the open sign first, then the guide.
$('learn-sheet-dialog').addEventListener('cancel',event=>{if(!$('sign-viewer').classList.contains('hidden')){event.preventDefault();closeCardSign();}});
$('learn-sheet-dialog').addEventListener('keydown',event=>{
  const row=event.target.closest?.('.guide-has-sign');if(row&&(event.key==='Enter'||event.key===' ')){event.preventDefault();openCardSign(row);}
});
function continueLearningStage(){
  const stage=state.learning?.stage||0,complete=state.learning?.complete;
  if(!complete&&stage>=1)openStudy(stage===2?'flor':'envido');
  $('learn-coach-dialog').close();
  if(complete)startLearning(stage);
}
$('learn-game').addEventListener('click',()=>{trackUsage('aprender-game-open');openLearning();});
$('seats').addEventListener('click',async event=>{
  // Someone who joined a 2 vs 2 table moves to an empty seat while it fills.
  const move=event.target.closest('[data-move-seat]');
  if(move&&!move.disabled){move.disabled=true;try{await creditCommand({kind:'move-seat',seat:move.dataset.moveSeat});}catch{}finally{if(move.isConnected)move.disabled=false;}return;}
  const button=event.target.closest('[data-add-bot]');if(!button||button.disabled)return;
  button.disabled=true;
  // A successful add redraws the seats; otherwise the button must work again.
  try{
    // A table created a moment ago gets its match id when the server confirms it; until then the command would be dropped.
    for(let i=0;i<50&&!state.room?.creditMatch?.id;i++)await new Promise(resolve=>setTimeout(resolve,100));
    await creditCommand({kind:'add-bot',seat:button.dataset.addBot});
  }catch{}finally{if(button.isConnected)button.disabled=false;}
});
$('learn-videos').addEventListener('click',()=>openLearnVideos(0));
$('learn-videos-close').addEventListener('click',()=>$('learn-videos-dialog').close());
$('learn-videos-prev').addEventListener('click',()=>showLearnVideo(learnVideoIndex-1));
$('learn-videos-next').addEventListener('click',()=>{if(learnVideoIndex===LEARN_VIDEOS.length-1){trackUsage('aprender-game-videos-end');$('learn-videos-dialog').close();}else showLearnVideo(learnVideoIndex+1);});
// Tapping the video pauses it, resumes it, or replays it once it ended.
$('learn-videos-player').addEventListener('click',event=>{const video=event.currentTarget;if(video.paused||video.ended)video.play?.()?.catch?.(()=>{});else video.pause();});
$('learn-videos-dialog').addEventListener('close',()=>{const video=$('learn-videos-player');video.pause();video.removeAttribute('src');video.load();});
// Floating island (phones): tap an icon or slide the finger across them; the pill follows the finger
// and the section opens when the finger lifts. Leaving a section goes through its own back button; the new
// navigation stops that back button's late lobby load from pulling the player back to the home.
// The house, when already at the home: back to the top of the open tables, whatever is scrolled there.
function scrollHomeToTop(){
  const behavior=matchMedia('(prefers-reduced-motion:reduce)').matches?'auto':'smooth',view=$('welcome-view');
  for(const el of [document.scrollingElement,view,...view.querySelectorAll('*')])if(el?.scrollTop>0)el.scrollTo({top:0,behavior});
}
function openIslandTab(tab){const current=views.find(name=>$(name).classList.contains('active'));if(tab?.id==='tab-home'&&current==='welcome-view')scrollHomeToTop();if(!tab||current===tab.dataset.view)return;const back={'scorer-view':'scorer-back','learn-view':'learn-back','friends-view':'friends-back'}[current];if(back)$(back).click();if(tab.dataset.open){state.navigationEpoch=(state.navigationEpoch||0)+1;$(tab.dataset.open).click();}placeIslandPill();$('tab-island').classList.remove('compact');}
function placeIslandPill(tab=document.querySelector('.tab-island-item.active')){const pill=document.querySelector('.tab-island-pill');if(!pill)return;pill.hidden=!tab;if(tab)pill.style.setProperty('--i',[...tab.parentNode.querySelectorAll('.tab-island-item')].indexOf(tab));}
{
 const island=$('tab-island'),tabs=[...island.querySelectorAll('.tab-island-item')];let sliding=null;
 // The pill rides under the finger (clamped to the first and last icon) until the finger lifts.
 const follow=x=>{const pill=island.querySelector('.tab-island-pill'),box=island.getBoundingClientRect(),w=pill.offsetWidth,pad=pill.offsetLeft,scale=box.width/island.offsetWidth||1;pill.style.setProperty('--x',Math.max(0,Math.min((x-box.left)/scale-pad-w/2,w*(tabs.length-1)))+'px');};
 const mark=tab=>tabs.forEach(t=>t.classList.toggle('under',t===tab));
 const tabAt=x=>tabs.reduce((best,tab)=>{const r=tab.getBoundingClientRect(),d=Math.abs(x-(r.left+r.width/2));return !best||d<best.d?{tab,d}:best;},null)?.tab;
 island.addEventListener('pointerdown',event=>{if(event.button>0)return;sliding={id:event.pointerId,tab:tabAt(event.clientX)};island.setPointerCapture(event.pointerId);placeIslandPill(sliding.tab);follow(event.clientX);mark(sliding.tab);island.classList.add('sliding');});
 island.addEventListener('pointermove',event=>{if(sliding?.id!==event.pointerId)return;follow(event.clientX);const tab=tabAt(event.clientX);if(tab!==sliding.tab){sliding.tab=tab;placeIslandPill(tab);mark(tab);navigator.vibrate?.(5);}});
 const finish=(event,open)=>{if(sliding?.id!==event.pointerId)return;const tab=sliding.tab;sliding=null;mark(null);island.classList.remove('sliding');if(open)openIslandTab(tab);else placeIslandPill();};
 island.addEventListener('pointerup',event=>finish(event,true));
 island.addEventListener('pointercancel',event=>finish(event,false));
 // Scrolling a section down shrinks the island; scrolling up, reaching the top or touching it restores it.
 const lastTop=new WeakMap();
 document.addEventListener('scroll',event=>{const el=event.target===document?document.scrollingElement:event.target;if(!el||el.closest?.('dialog'))return;const top=el.scrollTop,prev=lastTop.get(el)??top;lastTop.set(el,top);if(top<24)island.classList.remove('compact');else if(top-prev>6)island.classList.add('compact');else if(prev-top>6)island.classList.remove('compact');},{capture:true,passive:true});
 island.addEventListener('pointerdown',()=>island.classList.remove('compact'),{capture:true});
 // Keyboards still press the buttons; pointer taps were already handled above.
 tabs.forEach(tab=>tab.addEventListener('click',event=>{if(event.detail===0)openIslandTab(tab);}));
}
$('learn-back').addEventListener('click',()=>{stopBot();showView('welcome-view');openLobby();});
$('learn-free').addEventListener('click',()=>startLearning(0));
// "Piques de la mesa": each button opens its short animated demo.
$('learn-howto')?.addEventListener('click',event=>{const button=event.target.closest('[data-howto]');if(!button)return;trackUsage('howto-'+button.dataset.howto);showHowTo(button.dataset.howto);});
$('account-features')?.addEventListener('click',openFeatures);
$('learn-game-modes').addEventListener('click',event=>{const button=event.target.closest('[data-learning-stage]');if(button)startLearning(Number(button.dataset.learningStage));});
window.addEventListener('resize',()=>{syncMobileGameHeader();positionLearningScoreArrow();positionLearningControls();alignHandWithControls();positionMobileCallNotice();if(state.room)positionDealerDeck($,state.room.dealer||(state.room.mode==='2v2'?'player4':otherPlayer(state.room.mano||'player1')),state.playerId,state.room.mode==='2v2',[state.roomCode,state.room.matchNumber,state.room.handNumber].join(':'));});
function indicateLearningMessageClose(event){
  const dialog=event.currentTarget;
  if(!dialog.open)return;
  const box=dialog.getBoundingClientRect();
  if(event.clientX>=box.left&&event.clientX<=box.right&&event.clientY>=box.top&&event.clientY<=box.bottom)return;
  const button=dialog.querySelector('.learn-close');
  if(!button)return;
  dialog._closeShake?.cancel();
  dialog._closeShake=dialog.animate?.([{translate:'0 0'},{translate:'-5px 0'},{translate:'5px 0'},{translate:'-4px 0'},{translate:'4px 0'},{translate:'0 0'}],{duration:450,easing:'ease-out'});
  button.getAnimations?.().forEach(animation=>animation.cancel());
  clearTimeout(button._closeHintTimer);
  button.classList.add('close-required');
  button.animate?.([{translate:'0 0'},{translate:'-4px 0'},{translate:'4px 0'},{translate:'-3px 0'},{translate:'3px 0'},{translate:'0 0'}],{duration:450,easing:'ease-out'});
  button._closeHintTimer=setTimeout(()=>button.classList.remove('close-required'),450);
}
for(const dialog of document.querySelectorAll('.learning-message')){
  dialog.addEventListener('pointerdown',indicateLearningMessageClose);
  dialog.addEventListener('close',()=>dialog._closeShake?.cancel());
}
$('learning-message-close').addEventListener('click',()=>$('learning-hint').close());
$('learning-message-study').addEventListener('click',event=>{const kind=event.currentTarget.dataset.studyKind;if(kind==='envido'||kind==='flor')openStudy(kind);});
$('learning-hint').addEventListener('close',()=>{if(state.learning){state.learning.acknowledgedMessage=state.learning.activeMessage;state.learning.activeMessage=null;state.learning.activeScoreMessage=false;state.learning.activeTutorial=null;}positionLearningScoreArrow();resumeLearning();});
$('learn-menu').addEventListener('click',openLearning);
$('game-sheet').addEventListener('click',()=>{if(state.learning)openStudySheet();});
$('learn-sheet-menu').addEventListener('click',()=>openStudySheet(true));
$('learn-sheet-close').addEventListener('click',()=>$('learn-sheet-dialog').close());
$('learn-sheet-dialog').addEventListener('close',()=>{if(state.learning?.activeTutorial?.trickGuide)state.learning.activeTutorial=null;});
$('learn-envido-study').addEventListener('click',()=>openStudy('envido'));
$('learn-flor-study').addEventListener('click',()=>openStudy('flor'));
$('learn-flor-points-study').addEventListener('click',()=>openStudy('flor-points'));
$('learn-flor-points-help-close').addEventListener('click',()=>$('learn-flor-points-help-dialog').close());
$('learn-study-close').addEventListener('click',()=>$('learn-study-dialog').close());
$('learn-study-sheet').addEventListener('click',openStudySheet);
$('learn-study-count-help').addEventListener('click',()=>studyExercise?.kind==='flor-points'?openFlorPointsHelp():studyExercise?.kind==='flor'?openFlorCountHelp():openEnvidoCountHelp());
$('learn-flor-help-close').addEventListener('click',()=>$('learn-flor-help-dialog').close());
$('learn-envido-help-close').addEventListener('click',()=>$('learn-envido-help-dialog').close());
$('learn-study-next').addEventListener('click',()=>nextStudy());
$('learn-study-envido').addEventListener('submit',event=>{event.preventDefault();const raw=$('learn-study-value').value.trim();if(raw===''){$('learn-study-feedback').textContent='Escribí tus tantos antes de comprobar.';return;}checkStudy(Number(raw));});
$('learn-study-yes').addEventListener('click',()=>checkStudy(true));
$('learn-study-no').addEventListener('click',()=>checkStudy(false));
$('learning-round-guide').addEventListener('click',openStudySheet);
$('learning-round-disable').addEventListener('click',()=>setLearningWhoWins(false));
$('learn-who-wins').addEventListener('change',event=>setLearningWhoWins(event.target.checked));
$('learn-hints').addEventListener('change',event=>{if(state.learning){state.learning.hints=event.target.checked;renderLearning();}});
$('learn-points-info').addEventListener('change',event=>{
  if(!state.learning)return;
  state.learning.pointsInfo=event.target.checked;
  if(!event.target.checked){
    state.learning.scoreMessages=[];
    if($('learning-hint').open)$('learning-hint').close();
    pauseLearning();
    $('learning-points-tip').showModal();
    requestAnimationFrame(positionLearningScoreArrow);
    return;
  }
  renderLearning();
});
$('learning-points-tip-close').addEventListener('click',()=>$('learning-points-tip').close());
$('learning-points-tip').addEventListener('close',()=>{positionLearningScoreArrow();resumeLearning();});
for(const id of ['learn-coach-dialog','learn-study-dialog','learn-sheet-dialog','learn-envido-help-dialog','learn-flor-help-dialog','learn-flor-points-help-dialog'])$(id).addEventListener('close',resumeLearning);
$('learn-coach-continue').addEventListener('click',continueLearningStage);
$('learn-coach-next').addEventListener('click',()=>{const stage=state.learning.stage;$('learn-coach-dialog').close();startLearning(stage===2?1:stage+1);});
$('learn-coach-previous').addEventListener('click',()=>{$('learn-coach-dialog').close();startLearning(0);});
$('learn-coach-menu').addEventListener('click',openLearning);

async function initializePage(){
  const releaseLoading=()=>{
    $('app').inert=!(account.isReady()||account.isGuest());
    $('startup-loading').hidden=true;
    document.documentElement.classList.remove('page-loading');
  };
  const slowTimer=setTimeout(()=>{account.loadingSlow(state.authLoadingStage||'config');releaseLoading();},12000);
  try{
    try{
      const bundled=await import('./firebase-config.js?v=20261016-auth-domain');
      if(firebaseConfigValid(bundled.firebaseConfig))state.config=bundled.firebaseConfig;
    }catch{ /* Optional during initial setup. */ }
    const fb=await firebaseServices();
    // Artwork and a cached profile's refresh need not delay the first wallet.
    preloadCardImages().catch(error=>console.error('[truco:startup-cards]',error));
    const profileLoad=account.observe(fb,fb.auth.currentUser);
    if(!account.isReady())await profileLoad;
    else profileLoad.catch(error=>console.warn('[truco:profile-refresh]',error));
    await account.whenReady();
    await account.startRequestedAppleLogin();
  }catch(error){console.error('[truco:startup]',error);account.failed(error);}
  finally{clearTimeout(slowTimer);releaseLoading();}
}

await initializePage();




function loadCreditFunctions(){
  return creditFunctionsPromise??=import('https://www.gstatic.com/firebasejs/12.4.0/firebase-functions.js').catch(error=>{creditFunctionsPromise=null;throw error;});
}
function warmGameConnection(){
 if(!state.uid||state.firebaseConnected!==true||Date.now()-(state.gameWarmAt||0)<60000)return;
 state.gameWarmAt=Date.now();void creditApi('creditGame',{operation:'warm'}).catch(error=>{state.gameWarmAt=0;console.warn('[truco:warmup]',error.code||error.message);});
}
async function creditApi(name,data){
  if(['creditCreateTable','creditJoinTable','creditTableAction'].includes(name)){
    const result=await liveTableApi(name,data);
    if(name!=='creditTableAction')void credits.sync().catch(error=>console.error('[truco:wallet-sync]',error));
    return result;
  }
  const started=performance.now();
  const fb=await firebaseServices();
  const {getFunctions,httpsCallable}=await loadCreditFunctions();
  let result;
  try{result=(await httpsCallable(getFunctions(fb.auth.app,'us-central1'),name,{timeout:20000})(data)).data;}
  catch(error){throw connectionError(error);}
  if(data?.command?.kind!=='tick')console.info('[truco:request]',JSON.stringify({operation:data?.command?.kind||name,elapsedMs:Math.round(performance.now()-started),server:result?.timing}));
  // The wallet subscription supplies balance changes. A refresh must never
  // hold a played card/call (or every background tick) behind another request.
  if(['creditCreateTable','creditJoinTable'].includes(name))void credits.sync().catch(error=>console.error('[truco:wallet-sync]',error));
  return result;
}
function isOlderRoom(incoming,current){
  return !!(incoming?.managedCredits&&current?.managedCredits&&(Number(incoming.matchNumber||1)<Number(current.matchNumber||1)||(incoming.creditMatch?.id===current.creditMatch?.id&&Number(incoming.revision)<Number(current.revision))));
}
// 2 vs 2 waiting room: whoever changed seats keeps following their own seat.
function followMySeat(){
  const r=state.room;if(!r?.managedCredits||r.status!=='waiting'||!state.uid)return;
  const seat=roomSeatForUid(r,state.uid);
  if(seat&&seat!==state.playerId){state.playerId=seat;rememberRoomSeat();}
}
function applyActionReceipt(result,code){
  if(state.roomCode!==code||!result?.room||state.room?.tableClosed||isOlderRoom(result.room,state.room))return;
  state.room={...result.room,...(state.room?.connectionPresence?{connectionPresence:state.room.connectionPresence}:{})};followMySeat();
  if(result.privateHand&&Number(result.privateHand.revision)>=Number(state.privateDeal?.revision||0))state.privateDeal=result.privateHand;
  // A waiting room (e.g. after "Usar bot") redraws its seats instead of the game table.
  if(state.room.status==='waiting'){renderWaiting();return;}
  syncPrivateHand();renderGame();
}
// A table just created shows before the server confirms it; wait for its match id.
async function confirmedMatchId(code){
  for(let waited=0;waited<15000;waited+=100){
    if(state.roomCode!==code)return null;
    const id=state.room?.creditMatch?.id;if(id)return id;
    await new Promise(resolve=>setTimeout(resolve,100));
  }
  return null;
}
// Closing the page while the result is on screen leaves the table, as the × does, so the
// others see it at once; the table server also notices the dropped connection.
window.addEventListener('pagehide',()=>{
  const room=state.room;
  if(!room?.managedCredits||state.localGame||room.tableClosed||!matchFinished(room)||!roomSeats(room).includes(state.playerId))return;
  creditCommand({kind:'cancel'}).catch(()=>{});
});
async function creditCommand(command){
  const code=state.roomCode;let matchId=state.room?.creditMatch?.id;
  if(code&&!matchId&&command.kind!=='tick'&&state.room?.managedCredits)matchId=await confirmedMatchId(code);
  if(!code||!matchId)return;
  if(liveActionsBlocked()&&command.kind!=='tick')throw new Error('Esperá a recuperar la conexión.');
  if(command.kind==='tick'&&(creditTickPending||state.liveAction||state.playActionInFlight||state.foldInFlight))return;
  if(command.kind==='tick')creditTickPending=true;
  try{const result=await creditApi('creditTableAction',{code,command,expectedMatchId:matchId,requestId:crypto.randomUUID()});
    // The server already applied the move: a problem redrawing the table must not report it as failed.
    try{applyActionReceipt(result,code);}catch(error){console.error('[truco:render]',error);}
    return result;}
  catch(error){if(command.kind!=='tick'&&error?.code!=='closed')toast(firebaseError(error),true);throw error;}
  finally{if(command.kind==='tick')creditTickPending=false;}
}
function openCreditJoin(code,room){
  state.joining=true;state.selectedRoom=code;state.joinConfirmed=false;state.joinPassword='';
  $('join-credit-submit').textContent='Entrar';
  // What the table is and what entering costs, before any credit moves.
  let cost=$('join-credit-cost');if(!cost){cost=document.createElement('dl');cost.id='join-credit-cost';cost.className='join-summary';$('join-credit-form').insertBefore(cost,$('join-credit-password-row'));}
  const stake=Number(room.creditMatch.stake)||0,balance=credits.wallet()?.balance,plural=n=>n+' crédito'+(n===1?'':'s');
  const rows=[['Mesa',(room.mode==='2v2'?'2 vs 2':'1 vs 1')+(room.creditMatch.hasPassword?' · privada':' · pública')],['Se juega a',(Number(room.targetPoints)||30)+' puntos'],...(stake>0?[['Apuesta',plural(stake)+' por jugador'],['Pozo',plural(Number(room.creditMatch.pot)||stake*(room.mode==='2v2'?4:2))],['Tus créditos',Number.isFinite(balance)?plural(balance)+(balance>=stake?' · te quedan '+(balance-stake)+' al entrar':''):'—']]:[])];
  cost.replaceChildren(...rows.flatMap(([k,v])=>{const dt=document.createElement('dt'),dd=document.createElement('dd');dt.textContent=k;dd.textContent=v;return [dt,dd];}));
  let teams=$('join-credit-team-row');
  if(!teams){teams=document.createElement('label');teams.id='join-credit-team-row';teams.textContent='Elegí tu equipo';const select=document.createElement('select');select.id='join-credit-team';select.className='table-mode-select';teams.append(select);$('join-credit-form').insertBefore(teams,$('join-credit-password-row'));}
  teams.hidden=room.mode!=='2v2';
  if(room.mode==='2v2')$('join-credit-team').innerHTML=['player1','player2'].map((t,i)=>{const names=TEAM_SEATS.filter(p=>playerTeam(p)===t&&room.players?.[p]).map(p=>room.players[p].name);return '<option value="'+t+'" '+(names.length===2?'disabled':'')+'>Equipo '+(i+1)+' · '+escapeHtml(names.join(' + ')||'Disponible')+'</option>';}).join('');
  if(room.mode==='2v2'){const select=$('join-credit-team'),choice=[...select.options].find(option=>!option.disabled&&option.value===state.joinTeam)||[...select.options].find(option=>!option.disabled);if(choice)select.value=choice.value;}
  $('join-credit-password-row').hidden=!room.creditMatch.hasPassword;
  $('join-credit-password').value='';setPasswordVisible('join-credit-password',false);$('join-credit-error').textContent='';
  // A friend's invitation brings the password of a private table.
  if(state.invitePassword?.code===code){$('join-credit-password').value=state.invitePassword.password;state.invitePassword=null;}
  const wallet=credits.wallet();$('join-credit-submit').disabled=stake>0&&(!wallet||(wallet.balance<room.creditMatch.stake)||wallet.locked>0);
  if($('join-credit-submit').disabled&&stake>0)$('join-credit-error').textContent='No tenés créditos disponibles para esta apuesta.';
  $('join-credit-dialog').showModal();
}
$('join-credit-form').addEventListener('submit',async event=>{
  event.preventDefault();if(state.joinSubmitting||state.enteringRoom||$('join-credit-submit').disabled)return;
  state.joinSubmitting=true;state.joinPassword=$('join-credit-password').value;state.joinConfirmed=true;
  $('join-credit-error').textContent='';$('join-credit-submit').disabled=true;$('join-credit-submit').textContent='Entrando…';
  $('join-credit-close').disabled=true;$('join-credit-password').disabled=true;$('join-credit-form').setAttribute('aria-busy','true');
  try{await enterRoom();}
  finally{
    state.joinSubmitting=false;state.joinPassword='';state.joinConfirmed=false;
    $('join-credit-submit').disabled=false;$('join-credit-submit').textContent='Entrar';
    $('join-credit-close').disabled=false;$('join-credit-password').disabled=false;$('join-credit-form').removeAttribute('aria-busy');
    if($('join-credit-dialog').open)$('join-credit-password').focus();
  }
});
$('join-credit-close').addEventListener('click',()=>{if(!state.joinSubmitting)$('join-credit-dialog').close();});
$('join-credit-dialog').addEventListener('cancel',event=>{if(state.joinSubmitting)event.preventDefault();});
$('join-credit-dialog').addEventListener('close',()=>{state.joinPassword='';state.joinConfirmed=false;
  // Closed (cross, Escape) without sitting down while coming from a link or the BAR: back to where they came from.
  setTimeout(()=>{if(stuckOnInvitation())void leaveInvitation();},0);});
$('join-credit-password').addEventListener('input',()=>{$('join-credit-error').textContent='';});
$('table-visibility').addEventListener('change',()=>{$('table-password-row').hidden=$('table-visibility').value!=='password';});
function managedTickDue(room,now=gameTime()){
  if(!room?.managedCredits||room.status==='closed'||room.tableClosed)return false;
  if(room.status==='waiting')return now-Number(room.createdAt)>=600000;
  if(room.status==='drawing'||room.status==='timed-out')return true;
  if(room.resolvingTrick&&now>=Number(room.resolutionEndsAt))return true;
  if(room.pendingNextHand&&now>=Number(room.pendingNextHand.endsAt))return true;
  if(['revealing','complete'].includes(room.status)&&room.endReveal&&!room.endReveal.done&&now>=Number(room.endReveal.endsAt))return true;
  if(room.status==='complete'&&!room.endReveal)return true;
  if(room.status==='started'&&room.turnClock&&now-Number(room.turnClock.startedAt)>=TURN_LIMIT_MS)return true;
  // A disconnected rival only matters while the game is on: once it ended there is nothing to forfeit.
  if(room.status==='complete')return false;
  return Object.entries(room.connectionPresence||{}).some(([seat,p])=>p?.online===false&&p.uid===room.players?.[seat]?.uid&&Number(p.matchNumber)===Number(room.matchNumber||1)&&Number.isFinite(p.disconnectedAt)&&now-p.disconnectedAt>=45000);
}
// A tick every 2 seconds while a timer is due; if the table did not change since the last one (the server
// already handles it, or it is not due there yet), the next waits 15 seconds: each one costs the server.
let lastTick={key:null,at:0};
setInterval(()=>{
  const room=state.room;if(!(state.firebaseConnected===true&&navigator.onLine!==false&&document.visibilityState==='visible'&&managedTickDue(room)))return;
  const key=[state.roomCode,room.matchNumber,room.revision,room.status].join(':'),now=Date.now();
  if(key===lastTick.key&&now-lastTick.at<15000)return;
  lastTick={key,at:now};creditCommand({kind:'tick'}).catch(()=>{});
},2000);

function updateStakeControl(){
  const wallet=credits.wallet(),maximum=Math.max(0,Math.floor(wallet?.balance||0));
  // Tables are played without credits: the stake is always 0.
  const value=0;void maximum;
  $('table-stake').value=String(value);$('table-stake').max=String(maximum);$('table-stake').style.width=Math.max(2,String(value).length)+'ch';
  const unavailable=!wallet||wallet.locked>0;
  $('stake-minus').disabled=unavailable||value<=1;
  $('stake-plus').disabled=unavailable||value>=maximum;
}
function installStakeStepper(){
  let timer=null,started=0,holding=null;
  const stop=()=>{clearTimeout(timer);timer=null;holding=null;};
  const step=(direction)=>{
    updateStakeControl();
    if($(direction>0?'stake-plus':'stake-minus').disabled)return false;
    $('table-stake').value=String(Number($('table-stake').value)+direction);
    updateStakeControl();return true;
  };
  for(const [id,direction] of [['stake-minus',-1],['stake-plus',1]]){
    const button=$(id);
    button.addEventListener('pointerdown',event=>{
      if(event.button!==0||holding!==null)return;
      event.preventDefault();stop();holding=event.pointerId;started=performance.now();
      button.setPointerCapture(event.pointerId);step(direction);
      const repeat=()=>{
        if(holding===null||document.hidden||!$('setup-view').classList.contains('active')||!step(direction)){stop();return;}
        const elapsed=performance.now()-started;
        timer=setTimeout(repeat,elapsed<1200?250:elapsed<2500?130:elapsed<4000?80:45);
      };
      timer=setTimeout(repeat,450);
    });
    button.addEventListener('click',event=>{if(event.detail===0)step(direction);});
    button.addEventListener('contextmenu',event=>event.preventDefault());
    for(const event of ['pointerup','pointercancel','lostpointercapture'])button.addEventListener(event,stop);
  }
  window.addEventListener('blur',stop);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)stop();});
  updateStakeControl();
}
installStakeStepper();

function setPasswordVisible(id,visible){
  const input=$(id),button=document.querySelector('[data-password-toggle="'+id+'"]');
  input.type=visible?'text':'password';button.setAttribute('aria-pressed',String(visible));button.setAttribute('aria-label',visible?'Ocultar clave':'Mostrar clave');
}
for(const button of document.querySelectorAll('[data-password-toggle]')){
  button.addEventListener('pointerdown',event=>event.preventDefault());
  button.addEventListener('click',event=>{
    event.preventDefault();const id=button.dataset.passwordToggle;if($(id).disabled)return;
    setPasswordVisible(id,$(id).type==='password');
  });
}

installScorer({document,showView,renderTally:renderCompactTally,onEvent:(event,extra)=>trackUsage('anotador-game-'+event,extra),
  people:()=>[$('account-username').textContent,...friends.friendNames()],
  onShare:score=>matchPhoto.start(()=>score)});

// Mis estadísticas also counts the tournament cups (cups/{uid}): shown once the person has one, or sees the Torneos section.
installPlayerPanel({document,api:creditApi,getState:()=>state,versus,profiles,divisions,openCard:f=>friendCard.open(f),cups:async()=>{
  if(!state.uid)return null;const fb=await firebaseServices();
  const snap=await fb.get(fb.ref(fb.db,'cups/'+state.uid)),n=Object.keys(snap.val()||{}).length;
  return n>0||tournamentScreen?.sectionOn?.()?n:null;
}});
const matchNotebook=installMatchNotebook({document,getState:()=>state,relationOf:uid=>friends.relationOf(uid),versus,divisions,now:()=>gameTime()});

// Online features ask a guest to sign in first.
$('guest-signin-open').addEventListener('click',()=>account.askSignIn());
$('guest-online-signin').addEventListener('click',()=>{$('guest-online-dialog').close();account.askSignIn();});
// "Lobby Virtual": the BAR in 3D (trucouruguayo.uy/bar). Only on the web: the apps never show it. It holds
// 50 people at once (the server refuses the 51st); the button asks first, to say so before leaving.
// The Lobby Virtual (the 3D BAR): also in the apps (1.0.14 on), when the phone can run it (import maps and WebGL).
const barSupported=()=>{try{return (!globalThis.trucoNative?.isNative||HTMLScriptElement.supports?.('importmap'))&&!!document.createElement('canvas').getContext('webgl');}catch{return false;}};
if(barSupported())$('virtual-lobby').hidden=false;
$('virtual-lobby').addEventListener('click',async()=>{
  if(account.isGuest()){$('guest-online-dialog').showModal();return;}
  const button=$('virtual-lobby');if(button.dataset.busy)return;button.dataset.busy='1';
  try{
    const status=await fetch(LIVE_SERVER_URL+'/bar/status',{cache:'no-store'}).then(r=>r.ok?r.json():null).catch(()=>null);
    if(status&&Number(status.inside)>=Number(status.max)){$('vlobby-full-count').textContent=status.max+'/'+status.max;$('vlobby-full').showModal();return;}
    trackUsage('lobby-virtual-open');location.href=globalThis.trucoNative?.isNative?'/bar/index.html':'/bar';
  }finally{delete button.dataset.busy;}
});
$('vlobby-full-ok').addEventListener('click',()=>$('vlobby-full').close());
// Rating the app (apps only): the store's page from Mi cuenta.
if(appReview.available())$('account-rate').hidden=false;
$('account-rate').addEventListener('click',()=>{appReview.openStore().catch(()=>toast('No pudimos abrir la tienda.',true,2600));});
// Private tournaments (tournament-ui.js): the first of the two players to arrive opens the table, then both enter it as a friend's invitation.
var tournamentScreen=installTournamentScreen({document,$,showView,services:firebaseServices,getState:()=>state,api:creditApi,liveTables,toast:(message,error=false)=>toast(message,true,2600),
  // An open tournament: the person opens a table of it and waits there for the first rival.
  hostOpen:async tid=>{
    if(state.roomCode){toast('Salí de tu mesa actual para jugar el torneo.',true);return;}
    await firebaseServices();const live=liveTables();
    for(let attempt=0;attempt<5;attempt++){
      const code=newTableCode();
      try{await live.call(code,'create',{tournament:tid});state.invitePassword=null;state.directJoin=code;await openInvitation(code);return;}
      catch(error){live.closeTable(code);if(error.code!=='code-taken')throw error;}
    }
    throw new Error('No pudimos abrir la mesa. Volvé a intentar.');
  },
  enterMatch:async code=>{
    if(state.roomCode&&state.roomCode!==code){toast('Salí de tu mesa actual para jugar la partida del torneo.',true);return;}
    await creditApi('creditJoinTable',{code,password:''});
    state.invitePassword=null;state.directJoin=code;await openInvitation(code);
  }});
void tournamentScreen.follow().catch(()=>{});
// Torneo relámpago (flash-tourney.js): only the people added in the admin see its card in the lobby.
var flashTourney=installFlashTourney({$,showView,services:firebaseServices,getState:()=>state,api:creditApi,toast:(message,error=false)=>toast(message,true,2600),trackUsage,
  enterMatch:async code=>{
    if(state.roomCode&&state.roomCode!==code){toast('Salí de tu mesa actual para jugar la partida del torneo.',true);return;}
    await creditApi('creditJoinTable',{code,password:''});
    state.invitePassword=null;state.directJoin=code;await openInvitation(code);
  }});
void flashTourney.follow().catch(()=>{});
// Torneo de eliminación por rondas (cup-tourney.js): after each match the result stays 5 seconds and the game goes back to it.
var cupTourney=installCupTourney({$,showView,services:firebaseServices,getState:()=>state,api:creditApi,liveTables,cardStyle:cardImageStyle,toast:(message,error=false)=>toast(message,true,2600),trackUsage,
  leaveFinished:()=>closeFinishedRoom(),
  enterMatch:async code=>{
    if(state.roomCode&&state.roomCode!==code){toast('Salí de tu mesa actual para jugar la partida del torneo.',true);return;}
    await creditApi('creditJoinTable',{code,password:''});
    state.invitePassword=null;state.directJoin=code;await openInvitation(code);
  }});
void cupTourney.follow().catch(()=>{});
var adsBanner=installAdsBanner({$,services:firebaseServices,getState:()=>state});
void adsBanner.follow().catch(()=>{});
$('guest-online-bot').addEventListener('click',()=>$('guest-online-dialog').close());
// "Avisale a …": a notification to the rival (and a notice in their game), at most once a minute.
$('invite-friend').addEventListener('click',async event=>{
  const rival=tournamentRival(),tour=state.room?.tournament;if(!tour)return;
  event.stopImmediatePropagation();if(!rival)return;
  const button=$('invite-friend');if(button.disabled)return;button.disabled=true;
  try{const result=await creditApi('tournamentPlayer',{action:'nudge',tid:tour.tid,code:state.roomCode});toast(result?.notified?'Le avisamos a '+rival.name+'.':'Le avisamos a '+rival.name+': lo va a ver cuando abra el juego.',true,2600);}
  catch(error){toast(error?.message||'No pudimos avisarle.',true,2600);}
  finally{setTimeout(()=>{button.disabled=false;},1500);}
},true);
for(const id of ['open-friends','level-open'])$(id).addEventListener('click',event=>{if(!account.isGuest())return;event.stopImmediatePropagation();account.askSignIn();},true);

// Visible choices keep the underlying values used by online and bot games.
document.querySelectorAll('[data-table-mode]').forEach(button=>button.addEventListener('click',()=>{
  if(account.isGuest()&&button.dataset.tableMode!=='bot'){$('guest-online-dialog').showModal();return;}
  $('play-bot').checked=button.dataset.tableMode==='bot';
  if(!$('play-bot').checked)$('table-mode').value=button.dataset.tableMode;
  $('table-mode').dispatchEvent(new Event('change'));
  updateBotSetup();
}));
$('table-mode').addEventListener('change',()=>{
  document.querySelectorAll('[data-table-mode]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.tableMode===($('play-bot').checked?'bot':$('table-mode').value))));
});
function setMinLevel(value){$('table-level-row').dataset.levelChoice=value;document.querySelectorAll('button[data-min-level]').forEach(option=>option.setAttribute('aria-pressed',String(option.dataset.minLevel===value)));}
document.querySelectorAll('button[data-min-level]').forEach(button=>button.addEventListener('click',()=>setMinLevel(button.dataset.minLevel)));
document.querySelectorAll('[data-visibility]').forEach(button=>button.addEventListener('click',()=>{
  $('table-visibility').value=button.dataset.visibility;
  $('table-visibility').dispatchEvent(new Event('change'));
  document.querySelectorAll('[data-visibility]').forEach(option=>option.setAttribute('aria-pressed',String(option===button)));
}));


