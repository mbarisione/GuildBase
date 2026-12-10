import {test} from 'node:test';import assert from 'node:assert/strict';import Auction from '../backend/src/testing/legacy/auction.ts';import {localDB} from '../backend/src/testing/legacy/values.ts';import {MARKET} from '../backend/src/testing/legacy/values.ts';
test('history sorts/deduplicates times, retains equal prices, distinguishes gaps/empty and bounds to 30',()=>{
const points=Array.from({length:35},(_,i)=>({ts:new Date(Date.UTC(2026,0,1,i)).toISOString(),min_unit:100,quantity:1}));points.reverse();points.push(points[0]);points.push({ts:'not-a-date',min_unit:2});const r=Auction.historyPoints(points);assert.equal(r.length,30);assert.ok(r.every(p=>p.copper===100));assert.ok(r[0].observed_at<r[29].observed_at);
assert.equal(Auction.historyPoints([{ts:'2026-01-01T00:00:00Z',min_unit:100,quantity:0}])[0].copper,null);
assert.equal(Auction.historyPoints([{ts:'2026-01-01T00:00:00Z',quantity:1}])[0].quantity,1);
});
test('shared history warm read has no upstream; outage retains points and original source times',async()=>{
const env={DB:localDB()},now=new Date();let calls=0;
try{env.TEST_AUCTION_FETCH=async url=>{calls++;if(url.endsWith('/v1/houses'))return Response.json([{house_key:18,house_id:110,region:'eu',house_type:'real',name:MARKET.house_name}]);return Response.json({house:{house_key:18,house_id:110,region:'eu',house_type:'real',name:MARKET.house_name},item:{item_id:17056},resolution:'hour',points:[{ts:new Date(now-3600000).toISOString(),min_unit:100,quantity:2}]})};
const first=await Auction.history(env,17056,now,{deadline:Date.now()+30000});assert.equal(first.points.length,1);const before=calls;const warm=await Auction.history(env,17056,now,{});assert.equal(calls,before);assert.equal(warm.from_cache,true);
env.TEST_AUCTION_FETCH=async()=>{throw Error('fixture outage')};await env.DB.prepare('UPDATE auction_gate SET next_at=0').run();const failed=await Auction.history(env,17056,new Date(+now+3600000),{deadline:Date.now()+30000});assert.equal(failed.stale,true);assert.deepEqual(failed.points,first.points);
}finally{env.DB.close()}});

test('new history and planner quote routes reject signed-out callers',async()=>{
 const {handle}=await import(process.env.GUILDBASE_WORKER_MODULE||'../backend/src/testing/legacy/worker.ts');const env={DB:localDB()};
 try{for(const path of ['/auction/history/17056','/auction/quotes?ids=2841,2319'])assert.equal((await handle(new Request('https://fixture.invalid'+path),env)).status,401);}finally{env.DB.close()}
});
