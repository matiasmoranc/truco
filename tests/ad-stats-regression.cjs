'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {adEventUpdates,adStatsSummary}=require('../functions/ad-stats.cjs');
const inc=n=>({inc:n});
const NOW=Date.parse('2026-12-15T15:00:00-03:00');
test('views and taps add up per day and ad, people only when first',()=>{
 const u=adEventUpdates({now:NOW,increment:inc,events:[{ad:'abc',kind:'view',first:true},{ad:'abc',kind:'view',first:false},{ad:'invite',kind:'tap',first:true},{ad:'req-XYZ_1',kind:'view',first:false},{ad:'invite-bar2',kind:'view',first:true}]});
 assert.deepEqual(u,{'2026-12-15/abc/views':{inc:2},'2026-12-15/abc/viewers':{inc:1},'2026-12-15/invite/taps':{inc:1},'2026-12-15/invite/tappers':{inc:1},'2026-12-15/req-XYZ_1/views':{inc:1},'2026-12-15/invite-bar2/views':{inc:1},'2026-12-15/invite-bar2/viewers':{inc:1}});
});
test('bad events are refused',()=>{
 for(const events of [[],null,[{ad:'a/b',kind:'view',first:true}],[{ad:'a',kind:'click',first:true}],[{ad:'a',kind:'view'}],Array(31).fill({ad:'a',kind:'view',first:true})])
  assert.throws(()=>adEventUpdates({now:NOW,increment:inc,events}));
});
test('summary adds the days asked for',()=>{
 const s=adStatsSummary({'2026-12-15':{a:{views:3,viewers:2,taps:1,tappers:1}},'2026-12-14':{a:{views:1,viewers:1}},'2026-11-01':{a:{views:50}}},['2026-12-15','2026-12-14']);
 assert.equal(s.a.views,4);assert.equal(s.a.viewers,3);assert.equal(s.a.taps,1);assert.deepEqual(Object.keys(s.a.days),['2026-12-15','2026-12-14']);
});
