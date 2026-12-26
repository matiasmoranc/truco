'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../share-designs.js'),'utf8');
const cut=(from,to)=>{const a=source.indexOf(from),b=source.indexOf(to,a);assert.ok(a>=0&&b>a,from);return source.slice(a,b);};
// The real sharing code, with a phone that asks for a fresh tap once the recording is over.
function phone({tap=true,refuse='NotAllowedError'}={}){
 const p={fresh:true,shared:[],saved:0,recorded:0,toasts:[],els:{}},el=id=>p.els[id]??={style:{},hidden:false,textContent:'Compartir'};
 const navigator={canShare:()=>true,share:async({files})=>{if(tap&&!p.fresh){const e=new Error('no');e.name=refuse;throw e;}p.shared.push(files[0]);}};
 const a=()=>({click(){p.saved++;},remove(){}}),document={createElement:a,body:{append(){}}};
 const make=new Function('navigator','document','File','URL','setTimeout','$','toast','recordVideo','drawDesign','console',`
  ${cut('async function shareBlob','// The picker. data()')}
  let design='video',show={versus:true},data={versus:null},assets={},tl={duration:1},recording=false;const canvas={},busy=$('share-busy');
  const stop=()=>{},render=()=>{label();},fileName=ext=>'truco.'+ext;
  ${cut('  // The finished film is kept',"  $('share-go').onclick")}
  return {output,change:()=>{show={versus:false};render();}};`);
 const api=make(navigator,document,class{constructor(parts,name,o){Object.assign(this,{name,type:o.type});}},{createObjectURL:()=>'blob:',revokeObjectURL(){}},()=>0,el,t=>p.toasts.push(t),
  async()=>{p.recorded++;p.fresh=false;return {type:'video/mp4'};},()=>{},{error(){}});
 return Object.assign(p,api,{press:async download=>{p.fresh=true;await api.output(download);},go:()=>el('share-go').textContent});
}
test('Share video: the iPhone asks for a second tap, which shares the same film at once',async()=>{
 const p=phone();await p.press(false);assert.equal(p.shared.length,0);assert.equal(p.go(),'Video listo: compartir');assert.deepEqual(p.toasts,[]);
 await p.press(false);assert.equal(p.recorded,1);assert.equal(p.shared[0].name,'truco.mp4');assert.equal(p.go(),'Compartir');
});
test('Share video: where one tap is enough it is shared directly, and saving reuses the film',async()=>{
 const p=phone({tap:false});await p.press(false);assert.equal(p.shared.length,1);assert.equal(p.go(),'Compartir');
 await p.press(true);assert.equal(p.recorded,1);assert.equal(p.saved,1);
});
test('Share video: changing what it shows records it again, and other errors are told',async()=>{
 const p=phone();await p.press(false);p.change();assert.equal(p.go(),'Compartir');await p.press(false);assert.equal(p.recorded,2);
 const q=phone({refuse:'DataError'});await q.press(false);assert.deepEqual(q.toasts,['No se pudo compartir.']);
});
