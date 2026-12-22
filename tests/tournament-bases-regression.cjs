'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs');
const core=require('../functions/tournament-core.cjs'),flash=require('../functions/flash-core.cjs');
const {createTournamentService}=require('../functions/tournament.cjs');
const load=()=>import('data:text/javascript,'+encodeURIComponent(fs.readFileSync(path.join(__dirname,'../bases.js'),'utf8')));
test('Bases: titles, subtitles, text, lists and highlights are told apart',async()=>{
 const {parseBases}=await load();
 assert.deepEqual(parseBases('# Copa\r\n## Premio\nUna línea\notra\n\nOtro párrafo\n- a\n- b\n1. uno\n2) dos\n> ojo\n---\n#hola').map(b=>[b.type,b.text||b.lines||b.items?.map(i=>i.text)]),
  [['title','Copa'],['sub','Premio'],['p',['Una línea','otra']],['p',['Otro párrafo']],['ul',['a','b']],['ol',['uno','dos']],['note',['ojo']],['hr',undefined],['title','hola']]);
 assert.deepEqual(parseBases('Texto viejo\nsin marcas'),[{type:'p',lines:['Texto viejo','sin marcas']}]);assert.deepEqual(parseBases(''),[]);
});
test('Bases: the tournament data is filled in and unknown keys stay',async()=>{
 const {fillBases,flashBases}=await load(),t={name:'Copa',startsAt:Date.UTC(2027,0,2,0,0),closesAt:Date.UTC(2027,0,2,1,30),targetPoints:20,price:1500,prize:'Un vale'};
 assert.equal(fillBases('{nombre} {inicio} {fin} {puntos} {inscripcion} {premio} {otra}',t),'Copa 21:00 22:30 20 $U 1.500 Un vale {otra}');
 assert.match(fillBases('{dia}',t),/viernes.*1 de enero/);assert.equal(fillBases('{inscripcion}{constructor}',{}),'gratis{constructor}');
 assert.match(flashBases({prize:'x'}),/## Premio/);assert.doesNotMatch(flashBases({}),/## Premio/);assert.equal(flashBases({rules:'mías'}),'mías');
});
test('Bases: what is written is drawn as text, never as HTML',async()=>{
 const src=require('node:fs').readFileSync(path.join(__dirname,'../bases.js'),'utf8');assert.doesNotMatch(src,/innerHTML|insertAdjacentHTML/);
});
test('Bases: a relámpago keeps its own, and any tournament can be corrected while it is played',async()=>{
 const f={kind:'flash',name:'Copa',targetPoints:10,startsAt:Date.UTC(2027,0,1),closesAt:Date.UTC(2027,0,1,1)};
 assert.equal(flash.cleanFlash(f).rules,'');assert.equal(flash.cleanFlash({...f,rules:' # Hola '}).rules,'# Hola');
 assert.equal(core.cleanRules({rules:'x'.repeat(9000),showRules:true}).rules.length,8000);
 const writes=[],data={'tournaments/a':{kind:'signup',status:'playing'},'tournaments/b':{kind:'flash',status:'playing'}};
 const db={ref:p=>({once:async()=>({val:()=>data[p]??null}),get:async()=>({val:()=>data[p]??null}),update:async v=>{writes.push([p,v]);}})};
 const s=createTournamentService({db,mpToken:()=>'T',liveSecret:()=>'s',webhookUrl:'h',fetchImpl:async()=>({}),now:()=>1});
 await s.setRules('a',{rules:'# Hola',showRules:true});await s.setRules('b',{rules:'',showRules:false});
 assert.deepEqual(writes,[['tournaments/a',{rules:'# Hola',showRules:true}],['tournaments/b',{rules:''}]]);
 await assert.rejects(s.setRules('a',{rules:'',showRules:true}),/Escribí las bases/);await assert.rejects(s.setRules('z',{rules:'x'}),/no existe/);
});
