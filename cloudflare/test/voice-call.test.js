import {test} from 'node:test';
import assert from 'node:assert/strict';
import {voicePeople,inviteRefusal,createCall,answerCall,endReason,voiceDeadline,RING_MS,VOICE_OFFLINE_MS} from '../src/voice-call.js';

const duel={status:'reserved',players:{player1:{uid:'a',name:'Ana'},player2:{uid:'b',name:'Beto'}}};
const team={status:'reserved',players:{t1a:{uid:'a',name:'Ana'},t1b:{uid:'bot:1',name:'Bot',bot:true},t2a:{uid:'c',name:'Caro'},t2b:{uid:'d',name:'Dani'}}};
const all=()=>true;

test('Voice: only the people at the table, never the bots',()=>{
 assert.deepEqual(voicePeople(team).map(p=>p.uid),['a','c','d']);
 assert.deepEqual(voicePeople({status:'reserved',players:{player1:{uid:'a'},player2:{uid:'house_santi'}}}).map(p=>p.uid),['a']);
});

test('Voice: who may invite, and when',()=>{
 const ok={match:duel,finished:false,uid:'a',call:null,capable:all};
 assert.equal(inviteRefusal(ok),null);
 assert.equal(inviteRefusal({...ok,match:{...duel,status:'settled'}}),null);
 assert.match(inviteRefusal({...ok,match:{...duel,status:'waiting'}}),/durante la partida/);
 assert.match(inviteRefusal({...ok,finished:true}),/durante la partida/);
 assert.match(inviteRefusal({...ok,uid:'z'}),/Solo los jugadores/);
 assert.match(inviteRefusal({...ok,match:{status:'reserved',players:{player1:{uid:'a'},player2:{uid:'house_x'}}}}),/No hay otras personas/);
 assert.match(inviteRefusal({...ok,call:{status:'active'}}),/en curso/);
 assert.match(inviteRefusal({...ok,capable:uid=>uid!=='b'}),/Beto no puede recibir/);
});

test('Voice: the call starts only when everyone accepted; one no ends it',()=>{
 let call=createCall({match:team,uid:'a',now:0,id:'x'});
 assert.equal(call.status,'ringing');assert.deepEqual(call.accepted,['a']);
 call=answerCall(call,'c',true,1);assert.equal(call.status,'ringing');
 assert.equal(answerCall(call,'d',false,2).status,'ended');
 assert.equal(answerCall(call,'d',false,2).reason,'declined');
 call=answerCall(call,'d',true,3);assert.equal(call.status,'active');assert.equal(call.startedAt,3);
 assert.throws(()=>answerCall(call,'d',true,4),/ya no está vigente/);
 assert.throws(()=>answerCall(createCall({match:duel,uid:'a',now:0,id:'y'}),'z',true,1),/no es para vos/);
});

test('Voice: ends when someone leaves, the table closes, nobody answers or a connection stays down',()=>{
 const ringing=createCall({match:duel,uid:'a',now:0,id:'x'}),active=answerCall(ringing,'b',true,1);
 const base={match:duel,finished:false,presence:{},now:10};
 assert.equal(endReason(active,base),null);
 // The rematch window keeps the call.
 assert.equal(endReason(active,{...base,match:{...duel,status:'settled'}}),null);
 assert.equal(endReason(active,{...base,finished:true}),'left');
 assert.equal(endReason(active,{...base,match:{...duel,players:{player1:duel.players.player1,player2:{uid:'z',name:'Zoe'}}}}),'left');
 assert.equal(endReason(ringing,{...base,now:RING_MS}),'timeout');
 const presence={player2:{uid:'b',online:false,disconnectedAt:100}};
 assert.equal(endReason(active,{...base,presence,now:100+VOICE_OFFLINE_MS-1}),null);
 assert.equal(endReason(active,{...base,presence,now:100+VOICE_OFFLINE_MS}),'left');
 assert.equal(voiceDeadline(active,presence),100+VOICE_OFFLINE_MS);
 assert.equal(voiceDeadline(ringing,{}),RING_MS);
 assert.equal(voiceDeadline(null,presence),null);
});
