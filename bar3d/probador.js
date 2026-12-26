// The test page of the fitting room: the same screen the BAR opens to change my doll, to try clothes and
// things before they reach the bar. Guardar keeps the look only in this browser.
import {defaultLook} from './people.js?v=20261223-cartas';
import {openFittingRoom} from './fitting-room.js?v=20261223-cartas';

let saved=null;try{saved=JSON.parse(localStorage.getItem('probador-look')||'null');}catch{}
let look={...defaultLook('probador'),g:'m',h:'short',...(saved||{})},tab='cuerpo';
const toast=t=>{const el=document.getElementById('toast');el.textContent=t;el.hidden=false;clearTimeout(toast.timer);toast.timer=setTimeout(()=>el.hidden=true,2200);};
function open(){
 openFittingRoom({look,tab,title:'Probador',
  onSave:(l,t)=>{look=l;tab=t;try{localStorage.setItem('probador-look',JSON.stringify(l));}catch{}toast('Guardado en este celular (solo para probar)');open();},
  onClose:t=>{tab=t;toast('Volvió como estaba');open();}});
}
import('./munecos.js?v=20261223-cartas').then(m=>m.loadPeople()).then(open);
