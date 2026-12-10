import {test} from 'node:test';import assert from 'node:assert/strict';import {createRequire} from 'node:module';import {localDB} from '../backend/src/testing/legacy/values.ts';import Auction from '../backend/src/testing/legacy/auction.ts';
const require=createRequire(import.meta.url),{priceSeries}=require('../web/app.js'),growth=require('../web/growth.js');
test('line positions reflect actual elapsed time, duplicates collapse, gaps and a lone observation remain honest',()=>{
const points=priceSeries([{observed_at:'2026-12-01T00:00:00Z',copper:100},{observed_at:'2026-12-01T01:00:00Z',copper:null},{observed_at:'2026-12-01T04:00:00Z',copper:200},{observed_at:'2026-12-01T04:00:00Z',copper:200}]);assert.equal(points.length,3);assert.equal(points[1].x,35+530/4);assert.equal(points[1].copper,null);assert.equal(priceSeries([points[0]])[0].x,300);
});
test('known Battle Axe covers Burro-style 120 to 140; missing coverage and unknown costs stay explicit',()=>{
const member={primary_professions:[{id:164,max:150,recipes:[{id:5341},{id:1868}]}]};const plan=growth.plan(120,140,member);assert.equal(plan.gaps.length,0);assert.equal(plan.steps.length,1);assert.equal(plan.steps[0].recipe.id,5341);assert.equal(plan.steps[0].crafts,20);assert.equal(plan.total_copper,null);assert.deepEqual(growth.plan(170,175,member).gaps,[{from:170,to:175}]);
});
test('price alert runtime entry points are removed while their historical tables remain',async()=>{
const db=localDB();try{
assert.equal(Auction.checkWatches,undefined);
assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name IN ('auction_watches','auction_alert_outbox')").first()).n,2);
}finally{db.close()}});
