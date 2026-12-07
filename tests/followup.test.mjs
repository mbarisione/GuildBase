import {test} from 'node:test';import assert from 'node:assert/strict';import {createRequire} from 'node:module';import {localDB} from '../backend/local-db.mjs';import Auction from '../backend/auction.mjs';
const require=createRequire(import.meta.url),{priceSeries}=require('../web/app.js'),growth=require('../web/growth.js');
test('line positions reflect actual elapsed time, duplicates collapse, gaps and a lone observation remain honest',()=>{
const points=priceSeries([{observed_at:'2026-12-01T00:00:00Z',copper:100},{observed_at:'2026-12-01T01:00:00Z',copper:null},{observed_at:'2026-12-01T04:00:00Z',copper:200},{observed_at:'2026-12-01T04:00:00Z',copper:200}]);assert.equal(points.length,3);assert.equal(points[1].x,35+530/4);assert.equal(points[1].copper,null);assert.equal(priceSeries([points[0]])[0].x,300);
});
test('known Battle Axe covers Burro-style 120 to 140; missing coverage and unknown costs stay explicit',()=>{
const member={primary_professions:[{id:164,max:150,recipes:[{id:5341},{id:1868}]}]};const plan=growth.plan(120,140,member);assert.equal(plan.gaps.length,0);assert.equal(plan.steps.length,1);assert.equal(plan.steps[0].recipe.id,5341);assert.equal(plan.steps[0].crafts,20);assert.equal(plan.total_copper,null);assert.deepEqual(growth.plan(170,175,member).gaps,[{from:170,to:175}]);
});
test('simultaneous watch scans and repeat snapshots enqueue each crossing once; watches and history share price cache',async()=>{
const env={DB:localDB()},now=new Date(),stamp=now.toISOString();try{
await env.DB.prepare("INSERT INTO participants VALUES ('p','Fixture','hash',?)").bind(stamp).run();await env.DB.prepare("INSERT INTO accounts VALUES ('a','fixture','subject','p','Fixture',?,?,NULL)").bind(stamp,stamp).run();
await env.DB.prepare("INSERT INTO auction_watches(id,account_id,item_id,target_copper,operator,created_at,updated_at) VALUES ('w','a',17056,200,'gte',?,?)").bind(stamp,stamp).run();
await env.DB.prepare('INSERT INTO auction_cache VALUES (?,?,?,0)').bind('quote:18:17056',JSON.stringify({id:17056,name:'Light Feather',copper:300,quantity:12,kind:'listed',observed_at:stamp}),stamp).run();
let calls=0;env.TEST_AUCTION_FETCH=async()=>{calls++;throw Error('must not fetch')};
await Promise.all([Auction.checkWatches(env,now),Auction.checkWatches(env,now)]);assert.equal((await env.DB.prepare('SELECT COUNT(*) AS n FROM auction_alert_outbox').first()).n,1);
await Auction.checkWatches(env,new Date(+now+61000));assert.equal((await env.DB.prepare('SELECT COUNT(*) AS n FROM auction_alert_outbox').first()).n,1);assert.equal(calls,0);
const watch=await env.DB.prepare("SELECT last_observed_at FROM auction_watches WHERE id='w'").first();assert.equal(watch.last_observed_at,stamp);
}finally{env.DB.close()}});
