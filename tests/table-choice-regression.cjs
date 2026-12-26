'use strict';
// Crear mesa opens with the last choice: the real functions of app.js over a stand-in for the page.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const app=fs.readFileSync(path.join(__dirname,'../app.js'),'utf8').replace(/\r\n/g,'\n'),from=app.indexOf("const TABLE_CHOICE_KEY="),code=app.slice(from,app.indexOf('\nfunction firebaseConfigValid(',from));
function phone(store={}){
 const els={},el=id=>els[id]??={value:'',checked:false,hidden:false,dataset:{}},env={level:8,guest:false};
 const context=vm.createContext({$:el,state:{},JSON,TABLE_MIN_LEVEL:6,document:{querySelectorAll:()=>[]},localStorage:{getItem:k=>store[k]??null,setItem:(k,v)=>{store[k]=v;}},
  account:{isGuest:()=>env.guest},profiles:{mine:()=>null,levelOf:()=>({level:env.level})},renderPointsPicker(){},updateBotSetup(){},showView(){},setMinLevel:v=>{el('table-level-row').dataset.levelChoice=v;}});
 vm.runInContext(code+'\nthis.open=configureSetup;this.save=rememberTableChoice;',context);
 const seen=()=>({mode:el('play-bot').checked?'bot':el('table-mode').value,points:el('target-points').value,visibility:el('table-visibility').value,level:el('table-level-row').dataset.levelChoice});
 return {env,store,seen,open:o=>{context.open(o);return seen();},choose:c=>{if(c.mode){el('play-bot').checked=c.mode==='bot';if(c.mode!=='bot')el('table-mode').value=c.mode;}if(c.points)el('target-points').value=c.points;if(c.visibility)el('table-visibility').value=c.visibility;if(c.level)el('table-level-row').dataset.levelChoice=c.level;},save:()=>context.save(),key:()=>el('table-password-row').hidden};
}
const START={mode:'1v1',points:'20',visibility:'public',level:'0'};
test('Crear mesa: the first time it opens as always, then with the last table created, also after closing the game',()=>{
 const store={},a=phone(store);assert.deepEqual(a.open(),START);
 a.choose({points:'40',level:'6'});assert.deepEqual(a.open(),START);// only a table that was created counts
 a.choose({mode:'2v2',points:'40',visibility:'password',level:'6'});a.save();
 const b=phone(store);assert.deepEqual(b.open(),{mode:'2v2',points:'40',visibility:'password',level:'6'});assert.equal(b.key(),false);assert.doesNotMatch(JSON.stringify(store),/clave|password":/);
});
test('Crear mesa: a table against a bot keeps the choice of who may enter',()=>{
 const a=phone();a.open();a.choose({level:'6'});a.save();a.open();a.choose({mode:'bot',points:'10'});a.save();assert.deepEqual(a.open(),{...START,mode:'bot',points:'10',level:'6'});
});
test('Crear mesa: below level 6 (or before the level is known) nobody gets "Nivel 6 o más", and the choice is not lost',()=>{
 const a=phone();a.open();a.choose({level:'6'});a.save();a.env.level=1;assert.equal(a.open().level,'0');a.save();a.env.level=8;assert.equal(a.open().level,'6');
});
test('Crear mesa: inviting a friend or coming from the BAR does not use nor change what must not',()=>{
 const a=phone();a.open();a.choose({mode:'bot',points:'30',level:'6'});a.save();a.choose({mode:'1v1'});a.open();a.choose({mode:'1v1',level:'6'});a.save();a.open();a.choose({mode:'bot'});a.save();const was=JSON.stringify(a.store);
 assert.deepEqual(a.open({friend:true}),{...START,points:'30'});a.save();assert.equal(JSON.stringify(a.store),was);assert.deepEqual(a.open({fresh:true}),START);
});
test('Crear mesa: a guest only plays the bot and that is not kept as their kind of table; a broken record is ignored',()=>{
 const a=phone();a.env.guest=true;assert.equal(a.open().mode,'bot');a.choose({points:'30'});a.save();a.env.guest=false;assert.deepEqual(a.open(),{...START,points:'30'});
 for(const bad of ['{','null','{"mode":"x","points":"99","visibility":1,"level":"9"}'])assert.deepEqual(phone({'truco-table-choice':bad}).open(),START);
});
