// The functions send the bank only the rows an edit changes (credit-store.cjs): the bank must
// apply them as it applied a whole-ledger patch, and refuse them when its rows moved on.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createBankCore} from '../src/bank-core.js';
import {memoryStore} from './memory-store.js';
const {createCreditStore}=createRequire(import.meta.url)('../../functions/credit-store.cjs');

const source=()=>({wallets:{a:{balance:50,locked:0},b:{balance:20,locked:0}},peaks:{a:{balance:60}},
 matches:{m1:{player1:'a',player2:'b',status:'finished'}},walletMovements:{a:{x1:{amount:5}}},settings:{fee:1}});
async function setup(){
 const core=createBankCore(memoryStore());await core.importLedger(source());
 let sent=null,copy=null;
 const db={ref:path=>({get:async()=>({val:()=>path==='creditBank'?structuredClone(copy):null})})};
 const fetchImpl=async(url,init)=>{
  const path=url.split('/internal/bank/')[1];
  try{
   if(path==='status')return Response.json({active:true});
   if(path==='patch'){sent=JSON.parse(init.body);await core.patch(sent.base,sent.next);return Response.json({ok:true});}
   if(path==='export')return Response.json(await core.exportLedger());
  }catch(error){return Response.json({ok:false,error:error.message,code:error.code||null},{status:409});}
  return new Response('', {status:404});
 };
 const store=createCreditStore({db,secret:()=>'s',fetchImpl,retryDelayMs:1});
 const refresh=async()=>{copy=(await core.exportLedger()).ledger;};
 await refresh();
 return {core,store,refresh,sent:()=>sent,setCopy:c=>{copy=c;}};
}

test('An admin edit sends only the changed rows and the bank applies them',async()=>{
 const {core,store,sent}=await setup();
 const result=await store.patchBank(l=>{l.wallets.a.balance=45;l.wallets.b.balance=25;l.settings.fee=2;return l;});
 assert.equal(result.committed,true);
 const body=sent();
 assert.deepEqual(Object.keys(body.next).sort(),['peaks','settings','wallets']);
 assert.equal(body.next.matches,undefined);assert.equal(body.base.walletMovements,undefined);
 const after=(await core.exportLedger()).ledger;
 assert.equal(after.wallets.a.balance,45);assert.equal(after.wallets.b.balance,25);assert.equal(after.settings.fee,2);
 assert.deepEqual(after.matches,source().matches);assert.deepEqual(after.walletMovements.a.x1,{amount:5});
});

test('A new row and a new player movement go through; nothing else is touched',async()=>{
 const {core,store}=await setup();
 await store.patchBank(l=>{l.matches.m2={player1:'b',player2:'a',status:'open'};(l.walletMovements.b??={}).y1={amount:-3};return l;});
 const after=(await core.exportLedger()).ledger;
 assert.equal(after.matches.m2.status,'open');assert.deepEqual(after.walletMovements.b.y1,{amount:-3});
 assert.equal(after.matches.m1.status,'finished');
});

test('With a copy behind the bank the edit is refused, then retried on a fresh copy',async()=>{
 const {core,store,refresh,setCopy}=await setup();
 const stale=(await core.exportLedger()).ledger;
 await core.patch({wallets:{a:{balance:50,locked:0}}},{wallets:{a:{balance:40,locked:0}}});
 setCopy(stale);
 let tries=0;
 const pending=store.patchBank(l=>{tries++;if(tries===2)void 0;l.wallets.a.balance+=1;return l;});
 setTimeout(()=>{void refresh();},5);
 await pending;
 assert.ok(tries>=2);
 assert.equal((await core.exportLedger()).ledger.wallets.a.balance,41);
});
