// Voice call among the people at a table (WebRTC, audio only).
// Holding the sound button 2 seconds asks whether to invite the table; the call starts only
// once everyone accepts. Tapping the sound button (silencing it) or holding it again hangs up.
// The table server (cloudflare/src/voice-call.js) keeps the invitation and relays the WebRTC
// messages; the audio goes straight between the phones.
const HOLD_MS=2000;
const DEFAULT_ICE=[{urls:['stun:stun.cloudflare.com:3478','stun:stun.l.google.com:19302']}];
const AUDIO={echoCancellation:true,noiseSuppression:true,autoGainControl:true};

export function voiceSupported(){
  return !!globalThis.RTCPeerConnection&&!!navigator.mediaDevices?.getUserMedia;
}

export function installVoiceCall({button,live,context,toast,setSound,onEnd=()=>{}}){
  let code=null,stopWatch=null,stopConn=null,call=null,ice=DEFAULT_ICE,stream=null;
  const peers=new Map();// uid -> {pc,id,audio,pending:[],retry}
  let holdTimer=null,suppressClick=false,dialog=null;

  const me=()=>context().uid;
  const nameOf=uid=>call?.people.find(p=>p.uid===uid)?.name||'Alguien';
  const send=data=>code?live().call(code,'voice',data):Promise.reject(new Error('No estás en una mesa.'));
  const inCall=()=>call&&call.status!=='ended'&&call.accepted.includes(me());

  // ---- Button look: holding, ringing, in call ----
  function paint(){
    const ringing=call?.status==='ringing'&&call.accepted.includes(me()),active=call?.status==='active';
    button.classList.toggle('voice-ringing',!!ringing);
    button.classList.toggle('voice-active',!!active);
    if(active)button.title='En llamada. Tocá para cortar.';
  }

  // ---- Dialog (invite / incoming) ----
  function ask({title,text,yes,no}){
    closeDialog();
    return new Promise(resolve=>{
      const d=document.createElement('dialog');
      d.className='credit-join-dialog table-invite-dialog voice-dialog';
      d.innerHTML='<h2></h2><p></p><div class="table-invite-actions"><button class="button primary" type="button"></button><button class="button secondary" type="button"></button></div>';
      d.querySelector('h2').textContent=title;d.querySelector('p').textContent=text;
      const [ok,cancel]=d.querySelectorAll('button');ok.textContent=yes;cancel.textContent=no;
      let done=false;const finish=value=>{if(done)return;done=true;if(d.open)d.close();d.remove();if(dialog===d)dialog=null;resolve(value);};
      ok.onclick=()=>finish(true);cancel.onclick=()=>finish(false);
      d.addEventListener('cancel',event=>{event.preventDefault();finish(false);});
      d.finish=finish;dialog=d;document.body.append(d);d.showModal();
    });
  }
  function closeDialog(){dialog?.finish(null);}

  // ---- Microphone ----
  async function microphone(){
    if(stream&&stream.getAudioTracks().some(t=>t.readyState==='live'))return stream;
    stream=await navigator.mediaDevices.getUserMedia({audio:AUDIO,video:false});
    return stream;
  }
  function micError(error){
    const denied=['NotAllowedError','SecurityError'].includes(error?.name);
    toast(denied?'Para la llamada tenés que permitir el micrófono.':'No pudimos usar el micrófono.',true,4000);
  }

  // Android apps play call audio through the earpiece; the app's MainActivity moves it to the loudspeaker.
  // Asked again a moment later, because the WebView may set its own route when the audio starts.
  function loudspeaker(on){
    const speaker=globalThis.trucoNative?.callSpeaker;
    if(!speaker)return;
    const set=()=>{try{speaker(on);}catch{}};
    // Asked again while the call settles: some phones move the audio back to the earpiece when it starts.
    set();if(on)for(const ms of [800,2500,6000])setTimeout(()=>{if(stream&&inCall())set();},ms);
  }

  // ---- Peers (each pair: the smaller uid sends the offer) ----
  function closePeer(uid){
    const peer=peers.get(uid);if(!peer)return;
    clearTimeout(peer.retry);try{peer.pc.close();}catch{}
    clearTimeout(peer.statsTimer);if(peer.audio){peer.audio.srcObject=null;peer.audio.remove();}
    peers.delete(uid);
  }
  function newPeer(uid,id){
    closePeer(uid);
    const pc=new RTCPeerConnection({iceServers:ice});
    const peer={pc,id,pending:[],audio:null,retry:null};peers.set(uid,peer);
    for(const track of stream?.getAudioTracks()||[])pc.addTrack(track,stream);
    pc.onicecandidate=event=>{if(event.candidate&&peers.get(uid)===peer)signal(uid,{type:'ice',id,candidate:event.candidate.toJSON()});};
    pc.ontrack=event=>{
      if(!peer.audio){peer.audio=document.createElement('audio');peer.audio.autoplay=true;peer.audio.setAttribute('playsinline','');peer.audio.className='voice-audio';document.body.append(peer.audio);}
      peer.audio.srcObject=event.streams[0]||new MediaStream([event.track]);
      peer.audio.play().catch(()=>{});
      // Play the voice as soon as it arrives: a small buffer instead of the browser growing it on bad networks.
      try{if('jitterBufferTarget' in event.receiver)event.receiver.jitterBufferTarget=0;}catch{}
      try{if('playoutDelayHint' in event.receiver)event.receiver.playoutDelayHint=0;}catch{}
      loudspeaker(true);
    };
    pc.onconnectionstatechange=()=>{
      if(peers.get(uid)!==peer)return;
      if(pc.connectionState==='connected'){peer.tries=0;loudspeaker(true);clearTimeout(peer.statsTimer);peer.statsTimer=setTimeout(()=>report(uid,peer),12000);return;}
      if(pc.connectionState==='failed')reconnect(uid,peer);
    };
    return peer;
  }
  // How the audio travels (direct or through the relay server), its round trip and the receive buffer,
  // sent once per connection so delays can be looked into. No audio or personal data is sent.
  async function report(uid,peer){
    if(peers.get(uid)!==peer||!call)return;
    try{
      const stats=await peer.pc.getStats(),byId=new Map();stats.forEach(r=>byId.set(r.id,r));
      let pair=null,inbound=null;
      stats.forEach(r=>{if(r.type==='transport'&&r.selectedCandidatePairId)pair=byId.get(r.selectedCandidatePairId);if(r.type==='inbound-rtp'&&r.kind==='audio')inbound=r;});
      if(!pair)stats.forEach(r=>{if(r.type==='candidate-pair'&&r.nominated&&r.state==='succeeded')pair=r;});
      const local=pair&&byId.get(pair.localCandidateId),remote=pair&&byId.get(pair.remoteCandidateId);
      const ms=v=>v==null?null:Math.round(v*1000);
      const data={rtt:ms(pair?.currentRoundTripTime),local:local?.candidateType||null,remote:remote?.candidateType||null,protocol:local?.protocol||null,
        buffer:inbound?.jitterBufferEmittedCount?Math.round(inbound.jitterBufferDelay/inbound.jitterBufferEmittedCount*1000):null,jitter:ms(inbound?.jitter),
        lost:inbound?.packetsLost??null,received:inbound?.packetsReceived??null,app:!!globalThis.trucoNative,ua:navigator.userAgent.slice(0,160)};
      await send({op:'stats',callId:call.id,data});
    }catch{}
  }
  function reconnect(uid,peer){
    if(!inCall()||call.status!=='active')return;
    clearTimeout(peer?.retry);
    const tries=(peer?.tries||0)+1;
    if(tries>5){toast('No pudimos conectar el audio con '+nameOf(uid)+'.',true,4000);return;}
    const later=setTimeout(()=>{if(me()<uid)offer(uid,tries);else signal(uid,{type:'hello'});},1000*tries);
    if(peer)peer.retry=later;
  }
  async function offer(uid,tries=0){
    const peer=newPeer(uid,Math.random().toString(36).slice(2));peer.tries=tries;
    try{
      await peer.pc.setLocalDescription(await peer.pc.createOffer());
      signal(uid,{type:'offer',id:peer.id,sdp:peer.pc.localDescription.sdp});
    }catch(error){console.error('[truco:voice] offer',error);}
  }
  function signal(to,data){
    if(!call||call.status!=='active')return;
    send({op:'signal',callId:call.id,to,data}).catch(error=>console.warn('[truco:voice] signal',error?.message));
  }
  async function onSignal({from,callId,data}){
    if(!call||call.id!==callId||call.status!=='active'||!stream||!data)return;
    try{
      if(data.type==='hello'){if(me()<from)await offer(from);return;}
      if(data.type==='offer'){
        const peer=newPeer(from,data.id);
        await peer.pc.setRemoteDescription({type:'offer',sdp:data.sdp});
        for(const candidate of peer.pending.splice(0))await peer.pc.addIceCandidate(candidate).catch(()=>{});
        await peer.pc.setLocalDescription(await peer.pc.createAnswer());
        signal(from,{type:'answer',id:data.id,sdp:peer.pc.localDescription.sdp});
        return;
      }
      const peer=peers.get(from);if(!peer||peer.id!==data.id)return;
      if(data.type==='answer'){
        await peer.pc.setRemoteDescription({type:'answer',sdp:data.sdp});
        for(const candidate of peer.pending.splice(0))await peer.pc.addIceCandidate(candidate).catch(()=>{});
        return;
      }
      if(data.type==='ice'){
        if(peer.pc.remoteDescription)await peer.pc.addIceCandidate(data.candidate).catch(()=>{});
        else peer.pending.push(data.candidate);
      }
    }catch(error){console.error('[truco:voice] signal in',error);}
  }
  function connectAll(){
    for(const person of call.people){
      if(person.uid===me()||peers.has(person.uid))continue;
      if(me()<person.uid)offer(person.uid);else signal(person.uid,{type:'hello'});
    }
  }

  // ---- Call lifecycle ----
  function stopMedia(){
    const had=!!stream||peers.size>0;
    for(const uid of [...peers.keys()])closePeer(uid);
    for(const track of stream?.getTracks()||[])track.stop();
    stream=null;
    if(had)loudspeaker(false);
    // The phone leaves call mode: the game's own sounds start again from the next tap.
    if(had)onEnd();
  }
  const ENDED={
    declined:c=>c.endedBy===me()?'':nameOf(c.endedBy)+' no aceptó la llamada.',
    timeout:()=>'No todos respondieron a tiempo: la llamada no empezó.',
    hangup:c=>c.endedBy===me()?'Cortaste la llamada.':nameOf(c.endedBy)+' cortó la llamada.',
    left:c=>c.endedBy&&c.endedBy!==me()?nameOf(c.endedBy)+' se fue de la mesa: la llamada terminó.':c.endedBy===me()?'':'La llamada terminó porque alguien se fue de la mesa.'
  };
  async function onCall(next){
    const previous=call;
    if(!next){if(previous)finish();return;}
    call=next;
    if(next.status==='ended'){
      const message=ENDED[next.reason]?.(next)??'La llamada terminó.';
      const wasMine=previous&&previous.accepted?.includes(me());
      finish();
      if(message&&(wasMine||['hangup','left'].includes(next.reason)||next.by===me()))toast(message,true,3500);
      return;
    }
    paint();
    if(next.status==='ringing'){
      if(next.by===me()||next.accepted.includes(me())){
        // The inviter sees who is still missing as they accept.
        const added=next.accepted.filter(uid=>!previous?.accepted?.includes(uid)&&uid!==me()&&previous?.id===next.id);
        for(const uid of added)toast(nameOf(uid)+' aceptó la llamada.',false,2200);
        return;
      }
      if(previous?.id===next.id)return;
      const others=next.people.filter(p=>p.uid!==me()&&p.uid!==next.by).map(p=>p.name);
      const text=nameOf(next.by)+' te invita a una llamada'+(others.length?' con '+others.join(' y '):'')+'. Empieza cuando todos acepten.';
      const yes=await ask({title:'Llamada de la mesa',text,yes:'Aceptar',no:'Rechazar'});
      if(yes===null||call?.id!==next.id||call.status==='ended')return;
      if(yes){try{await microphone();}catch(error){micError(error);send({op:'answer',callId:next.id,accept:false}).catch(()=>{});return;}}
      try{const result=await send({op:'answer',callId:next.id,accept:!!yes});if(result?.iceServers)ice=result.iceServers;if(result?.call)onCall(result.call);}
      catch(error){toast(error?.message||'No pudimos responder la llamada.',true);if(!inCall())stopMedia();}
      if(!yes)stopMedia();
      return;
    }
    if(next.status==='active'&&next.accepted.includes(me())){
      closeDialog();
      if(previous?.status!=='active'||previous.id!==next.id){toast('¡Llamada en curso! Tocá el botón de sonido para cortar.',true,3500);setSound(true);}
      if(!stream){
        // Back at the table after a reload: the microphone again, or the call ends.
        try{await microphone();}catch(error){micError(error);hangUp();return;}
      }
      connectAll();
    }
  }
  function finish(){
    call=null;closeDialog();stopMedia();paint();
  }
  function hangUp(left=false){
    const current=call;if(!current||current.status==='ended')return;
    if(current.accepted.includes(me())||current.status==='active')send({op:'end',callId:current.id,left}).catch(()=>{});
    else send({op:'answer',callId:current.id,accept:false}).catch(()=>{});
  }
  async function invite(){
    const ctx=context();
    if(!voiceSupported()){toast(globalThis.trucoNative?.isNative?'Este teléfono no permite llamadas.':'Este navegador no permite llamadas.',true,4000);return;}
    if(!ctx.live||!code){toast('La llamada se puede hacer en las mesas en línea.',true);return;}
    const yes=await ask({title:'Llamada',text:'¿Querés invitar a tus amigos a una llamada?',yes:'Sí',no:'No'});
    if(!yes)return;
    try{await microphone();}catch(error){micError(error);return;}
    try{
      const result=await send({op:'invite'});
      if(result?.iceServers)ice=result.iceServers;
      if(result?.call)await onCall(result.call);
      toast('Invitación enviada. La llamada empieza cuando todos acepten.',true,3500);
    }catch(error){if(!inCall())stopMedia();toast(error?.message||'No pudimos invitar a la llamada.',true,4000);}
  }

  // ---- The sound button: hold 2 s to invite (or hang up), tap to silence (and hang up) ----
  const cancelHold=()=>{clearTimeout(holdTimer);holdTimer=null;button.classList.remove('voice-holding');};
  button.addEventListener('pointerdown',event=>{
    if(event.button!=null&&event.button!==0)return;
    cancelHold();button.classList.add('voice-holding');
    holdTimer=setTimeout(()=>{
      holdTimer=null;button.classList.remove('voice-holding');suppressClick=true;
      setTimeout(()=>{suppressClick=false;},1500);
      navigator.vibrate?.(30);
      if(call&&call.status!=='ended'&&(call.accepted.includes(me())))hangUp();else invite();
    },HOLD_MS);
  });
  for(const type of ['pointerup','pointercancel','pointerleave'])button.addEventListener(type,cancelHold);
  button.addEventListener('contextmenu',event=>event.preventDefault());
  button.addEventListener('click',event=>{
    if(suppressClick){suppressClick=false;event.preventDefault();event.stopImmediatePropagation();return;}
    // Silencing the sound during a call hangs up.
    if(inCall())hangUp();
  },true);
  addEventListener('pagehide',()=>{if(inCall())hangUp(true);});

  async function ready(){
    if(!code||!voiceSupported())return;
    try{const result=await send({op:'ready'});if(result?.iceServers)ice=result.iceServers;if(result?.call)onCall(result.call);}
    catch(error){console.warn('[truco:voice] ready',error?.message);}
  }
  return {
    // The player sits at a live table (code): calls of that table reach this page.
    attach(next){
      if(code===next)return;
      this.detach();code=next;
      stopWatch=live().watchVoice(code,message=>{if(message.t==='voice')onCall(message.call);else onSignal(message);});
      stopConn=live().onTableConnection(code,connected=>{if(connected)ready();});
      ready();
    },
    // Leaving the table: the call ends for everyone.
    detach(){
      if(!code)return;
      if(call&&call.status!=='ended')hangUp(true);
      stopWatch?.();stopConn?.();stopWatch=stopConn=null;finish();code=null;
    },
    active:()=>!!inCall()
  };
}
