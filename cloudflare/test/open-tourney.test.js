import {test} from 'node:test';
import assert from 'node:assert/strict';
import {openRefusal,busyElsewhere,openListing} from '../src/open-tourney.js';

const t={kind:'open',status:'playing',startsAt:1000,closesAt:5000,champions:{c:{name:'Cris'}}};
test('Open tournament: who may open or join a table, and when',()=>{
 const ok={t,uid:'a',now:2000,everyone:false,viewer:true,busy:false};
 assert.equal(openRefusal(ok),null);
 assert.equal(openRefusal({...ok,everyone:true,viewer:null}),null);
 assert.match(openRefusal({...ok,viewer:null}),/acceso/);
 assert.match(openRefusal({...ok,now:500}),/todavía no empezó/);
 assert.match(openRefusal({...ok,now:5000}),/ya terminó/);
 assert.match(openRefusal({...ok,uid:'c'}),/campeón/);
 assert.match(openRefusal({...ok,busy:true}),/otra mesa/);
 assert.match(openRefusal({...ok,t:{...t,kind:'signup'}}),/no existe/);
 assert.match(openRefusal({...ok,t:{...t,status:'canceled'}}),/canceló/);
});
test('Open tournament: one table at a time, and what the game lists',()=>{
 const tables={AAAAA:{host:{uid:'a'}},BBBBB:{host:{uid:'b'},guest:{uid:'c'}}};
 assert.equal(busyElsewhere(tables,'a','AAAAA'),false);
 assert.equal(busyElsewhere(tables,'a','CCCCC'),true);
 assert.equal(busyElsewhere(tables,'c','CCCCC'),true);
 assert.equal(busyElsewhere(tables,'z','CCCCC'),false);
 const table={open:true,players:[{uid:'a',name:'Ana'}],targetPoints:20,openedAt:7,result:null};
 const m={status:'waiting',players:{player1:{uid:'a'}}};
 assert.deepEqual(openListing(table,m,{player1:{uid:'a',online:true}}),{host:{uid:'a',name:'Ana'},guest:null,status:'waiting',online:true,targetPoints:20,at:7});
 assert.equal(openListing(table,m,{player1:{uid:'a',online:false}}).online,false);
 const both={...table,players:[{uid:'a',name:'Ana'},{uid:'b',name:'Bea'}]};
 assert.equal(openListing(both,{status:'reserved',players:{player1:{uid:'a'},player2:{uid:'b'}}},{}).status,'playing');
 assert.equal(openListing({...table,result:{winner:null}},m,{}),null);
 assert.equal(openListing({...table,open:false},m,{}),null);
});
