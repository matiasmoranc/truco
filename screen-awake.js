// The phone does not turn its screen off while the game is on screen (every view, and the Lobby Virtual). The phone may
// refuse (battery saver) or take it back: it is asked for again when coming back to the game and with each touch.
export function keepScreenAwake({document=globalThis.document,navigator=globalThis.navigator,window=globalThis}={}){
  let lock=null,pending=false;
  const visible=()=>document.visibilityState==='visible';
  const drop=held=>{held?.release?.().catch(()=>{});};
  async function ask(){
    if(lock||pending||!visible()||!navigator?.wakeLock?.request)return;
    pending=true;
    try{
      const next=await navigator.wakeLock.request('screen');
      if(!visible())drop(next);
      else{lock=next;next.addEventListener('release',()=>{if(lock===next)lock=null;});}
    }catch{/* Refused: the next touch asks again. */}
    pending=false;
  }
  document.addEventListener('visibilitychange',()=>{if(visible())void ask();else{const held=lock;lock=null;drop(held);}});
  window.addEventListener('pageshow',()=>{void ask();});
  document.addEventListener('pointerdown',()=>{void ask();},{capture:true,passive:true});
  void ask();
}
