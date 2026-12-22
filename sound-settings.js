// "Sonido" in Mi cuenta: which voice you hear the calls with, and which voice the others hear
// you with. "Automático" (the default) plays each player's own voice; Tomás is everyone's voice
// until they pick another one (saved in avatars/{uid}/voice, readable by the other players).
// Tomás replaced Ramón: a saved 'ramon' counts as Tomás.
const VOICES=[['tomas','Tomás'],['malena','Malena']];
const read=key=>{try{return localStorage.getItem(key);}catch{return null;}};
const write=(key,value)=>{try{localStorage.setItem(key,value);}catch{/* Private mode. */}};
const PLAY='<svg viewBox="0 0 10 12" aria-hidden="true"><path d="M0 0l10 6-10 6z"/></svg>';
export function installSoundSettings({$,getState,services,profiles,preview,toast}){
 const dialog=$('sound-dialog');if(!dialog)return {open(){}};
 const listen=()=>{const v=read('truco-voz-escucha');if(v==='ramon')return 'tomas';return VOICES.some(([id])=>id===v)?v:'auto';};
 const mine=()=>{const v=profiles.mine()?.voice||read('truco-voz-propia');return VOICES.some(([id])=>id===v)?v:'tomas';};
 const option=(group,value,title,note,on,withPlay)=>`<label class="sound-option${on?' on':''}"><input type="radio" name="${group}" value="${value}"${on?' checked':''}><span class="sound-dot"></span><span class="sound-text"><b>${title}</b>${note?`<small>${note}</small>`:''}</span>${withPlay?`<button class="sound-play" type="button" data-preview="${value}" aria-label="Escuchar a ${title}">${PLAY}</button>`:''}</label>`;
 function render(){
  const l=listen(),m=mine();
  $('sound-listen').innerHTML=option('listen','auto','Automático','La voz de cada jugador',l==='auto',false)+VOICES.map(([id,name])=>option('listen',id,name,'Todos se escuchan con '+name,l===id,true)).join('');
  $('sound-mine').innerHTML=VOICES.map(([id,name])=>option('mine',id,name,'',m===id,true)).join('');
 }
 dialog.addEventListener('click',event=>{
  const play=event.target.closest('[data-preview]');
  if(play){event.preventDefault();preview(play.dataset.preview);}
 });
 dialog.addEventListener('change',async event=>{
  const input=event.target;if(input.type!=='radio')return;
  if(input.name==='listen'){write('truco-voz-escucha',input.value);render();return;}
  write('truco-voz-propia',input.value);render();
  const uid=getState().uid;if(!uid||getState().guest)return;
  try{const fb=await services();await fb.update(fb.ref(fb.db,'avatars/'+uid),{voice:input.value});}
  catch(error){console.error('[truco:voz]',error);toast('No se pudo guardar tu voz. Probá de nuevo.');}
 });
 $('sound-back').onclick=()=>dialog.close();
 $('sound-close').onclick=()=>{dialog.close();if($('account-panel')?.open)$('account-panel').close();};
 return {open(){render();dialog.showModal();}};
}
