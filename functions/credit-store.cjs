'use strict';
// Where Cloud Functions read and edit credits. Before the switch they live in
// creditEconomy (Realtime Database); after it, in the Cloudflare credit bank,
// reached through the table server's internal routes. If the bank's state
// cannot be confirmed the call fails instead of writing the frozen copy.
const {LIVE_SERVER_URL}=require('./live-server.cjs');
const {loadedTransaction}=require('./loaded-transaction.cjs');

function createCreditStore({db,secret,fetchImpl=(...args)=>fetch(...args),baseUrl=LIVE_SERVER_URL,cacheMs=30000,recentMs=60000,clock=()=>Date.now(),retryDelayMs=400}){
 let active=null,checkedAt=0,recent=null;
 // The bank sometimes fails for a moment (a Durable Object restarting, a network
 // blip): those answers carry no error of the bank's own, so they are tried again.
 // Patches are safe to retry: they only apply on the exact base they were sent with.
 // Never again for the whole ledger: when it fails it is because it did not fit in the
 // bank's memory, and each try restarts the bank (every player's live balance drops).
 const tries=path=>path==='export'?1:3;
 async function call(path,{method='GET',body}={}){
  for(let attempt=1;;attempt++){
   let res=null,data={};
   try{res=await fetchImpl(baseUrl+'/internal/bank/'+path,{method,headers:{'content-type':'application/json','x-internal-secret':secret()},body:body===undefined?undefined:JSON.stringify(body)});data=await res.json().catch(()=>({}));}
   catch(error){if(attempt>=tries(path))throw error;}
   if(res?.ok)return data;
   const transient=!res||(res.status>=500&&!data.error);
   if(!transient||attempt>=tries(path)){
    if(res&&!data.error)console.error('[credit-store] bank '+path+' answered '+res.status);
    throw Object.assign(new Error(data.error||'El banco de créditos no respondió.'),{code:data.code||null});
   }
   await new Promise(done=>setTimeout(done,retryDelayMs*attempt));
  }
 }
 async function isActive(){
  if(active!==null&&clock()-checkedAt<cacheMs)return active;
  active=(await call('status')).active===true;checkedAt=clock();return active;
 }
 // The whole ledger, from the bank's backup copy in Firebase (creditBank, a couple of
 // seconds behind). Asking the bank for it no longer fits in its memory (20/12/2026: the
 // matches alone are ~30 MB) and restarting it drops every player's connection.
 // The bank itself is asked only if there is no copy at all (tests, a fresh bank).
 async function bankLedger(){
  const copy=(await db.ref('creditBank').get()).val();
  if(copy&&typeof copy==='object'){const {meta,...ledger}=copy;return ledger;}
  return (await call('export')).ledger||{};
 }
 // A patch carries only the rows that change (each with its value before and after):
 // sending the whole ledger twice did not fit either. The bank checks those rows
 // against its own, so a copy a moment behind only means "changed, try again".
 const ROW_BRANCHES=['wallets','matches','tables','history','peaks','adminAudit'];
 const same=(a,b)=>JSON.stringify(a??null)===JSON.stringify(b??null);
 function changedRows(base,next){
  const before={},after={};
  const put=(target,path,value)=>{let o=target;for(const k of path.slice(0,-1))o=o[k]??={};o[path.at(-1)]=value;};
  const diff=path=>(a,b)=>{for(const id of new Set([...Object.keys(a||{}),...Object.keys(b||{})]))if(!same(a?.[id],b?.[id])){
   if(a&&Object.hasOwn(a,id))put(before,[...path,id],a[id]);if(b&&Object.hasOwn(b,id))put(after,[...path,id],b[id]);}};
  for(const branch of ROW_BRANCHES)diff([branch])(base[branch],next[branch]);
  for(const uid of new Set([...Object.keys(base.walletMovements||{}),...Object.keys(next.walletMovements||{})]))diff(['walletMovements',uid])(base.walletMovements?.[uid],next.walletMovements?.[uid]);
  for(const branch of new Set([...Object.keys(base),...Object.keys(next)]))if(!ROW_BRANCHES.includes(branch)&&branch!=='walletMovements'&&!same(base[branch],next[branch])){
   if(Object.hasOwn(base,branch))before[branch]=base[branch];if(Object.hasOwn(next,branch))after[branch]=next[branch];}
  // A changed wallet's record high travels with it (the bank keeps it for the wallet's trail).
  for(const uid of Object.keys({...before.wallets,...after.wallets})){
   if(!before.peaks?.[uid]&&base.peaks?.[uid]!==undefined)put(before,['peaks',uid],base.peaks[uid]);
   if(!after.peaks?.[uid]&&next.peaks?.[uid]!==undefined)put(after,['peaks',uid],next.peaks[uid]);
  }
  return {base:before,next:after};
 }
 async function sendPatch(base,next){const rows=changedRows(base,next);if(!Object.keys(rows.base).length&&!Object.keys(rows.next).length)return;await call('patch',{method:'POST',body:rows});}
 // Writes only the rows that changed; retried when another writer touched them.
 async function patchBank(update){
  recent=null;
  for(let attempt=0;attempt<5;attempt++){
   const base=await bankLedger(),next=update(structuredClone(base));
   if(next===undefined)return {committed:false,value:base};
   try{await sendPatch(base,next);return {committed:true,value:next};}
   catch(error){if(error.code!=='conflict')throw error;await new Promise(done=>setTimeout(done,retryDelayMs*3*(attempt+1)));}
  }
  throw new Error('Los créditos cambiaron. Volvé a intentar.');
 }
 return {
  isActive,
  // The admin panel only shows the ledger: one read serves every request for a minute
  // (a page of users, the tables, the chat), so opening the panel reads the bank once.
  // Edits always read it fresh, and any edit from here drops this copy.
  async recentLedger(){
   if(!recent||clock()-recent.at>=recentMs){const at=clock(),value=this.readLedger();recent={at,value};value.catch(()=>{if(recent?.value===value)recent=null;});}
   return structuredClone(await recent.value);
  },
  async readLedger(){return await isActive()?bankLedger():(await db.ref('creditEconomy').get()).val()||{};},
  // One player's part of the ledger (same shape), without reading the whole bank.
  async playerLedger(uid){return await isActive()?(await call('player?uid='+encodeURIComponent(uid))).ledger||{}:(await db.ref('creditEconomy').get()).val()||{};},
  async wallet(uid){return await isActive()?(await call('wallet?uid='+encodeURIComponent(uid))).wallet??null:(await db.ref('creditEconomy/wallets/'+uid).get()).val();},
  patchBank,
  // Changes only the credit ledger, wherever it lives (account deletion). update
  // returns the new ledger, or undefined to leave it as it is. Before the switch an
  // unloaded (null) ledger is never replaced: empty reports that case.
  async patchLedger(update){
   recent=null;
   if(await isActive())return patchBank(update);
   let empty=false;
   const result=await loadedTransaction(db.ref('creditEconomy'),current=>{empty=current===null;return empty?undefined:update(current);});
   return {committed:result.committed,value:result.snapshot.val(),empty};
  },
  // The whole database plus credits (kept for older callers). With the bank active
  // the credit part is written to the bank after the database part commits;
  // deletion steps are idempotent and the deletion job retries a failed write.
  async readRoot(){
   const root=(await db.ref().get()).val()||{};
   return await isActive()?{...root,creditEconomy:await bankLedger()}:root;
  },
  async rootTransaction(update){
   if(!await isActive())return loadedTransaction(db.ref(),update);
   const base=await bankLedger();let credit;
   const result=await loadedTransaction(db.ref(),root=>{
    credit=undefined;if(!root)return undefined;
    const next=update({...root,creditEconomy:structuredClone(base)});
    if(next===undefined)return undefined;
    credit=next.creditEconomy;return {...next,creditEconomy:root.creditEconomy??null};
   });
   if(result.committed&&credit)await sendPatch(base,credit);
   const value=result.snapshot.val();
   return {committed:result.committed,snapshot:{val:()=>value&&{...value,creditEconomy:credit??base},exists:()=>value!=null}};
  }
 };
}
module.exports={createCreditStore};
