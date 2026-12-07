const {test}=require('node:test'),assert=require('node:assert/strict');
const {historyReferenceTicks,historyPointTime,auctionGroupFreshness,auctionResultCount,priceSeries}=require('../web/app.js');
test('six-hour Rome reference ticks are independent of scans, collision bounded and DST aware',()=>{
const p=(a,b)=>[{observed_at:a},{observed_at:b}];
const ticks=historyReferenceTicks(p('2026-12-06T22:17:00Z','2026-12-07T17:43:00Z'),600);assert.deepEqual(ticks.map(t=>t.label),['07/12','06','12','18']);assert.equal(ticks[0].observed_at,'2026-12-06T23:00:00.000Z');assert.ok(ticks.every(t=>!t.observed_at.includes(':17:')));
for(const [a,b,hours] of [['2026-03-28T23:00:00Z','2026-03-29T04:00:00Z',5],['2026-10-24T22:00:00Z','2026-10-25T05:00:00Z',7]]){const t=historyReferenceTicks(p(a,b),600);assert.equal(t.length,2);assert.equal((Date.parse(t[1].observed_at)-Date.parse(t[0].observed_at))/3600000,hours);assert.equal(t[1].label,'06');}
const narrow=historyReferenceTicks(p('2026-12-04T22:17:00Z','2026-12-07T17:43:00Z'),210);assert.ok(narrow.every((t,i)=>!i||t.x-narrow[i-1].x>=44));assert.equal(historyReferenceTicks([]).length,0);assert.equal(historyReferenceTicks([{observed_at:'2026-12-07T07:17:00Z'}]).length,0);
assert.equal(historyPointTime('2026-12-07T17:14:59Z'),'07/12/26 \u00b7 18:14');assert.equal(historyPointTime('2026-07-07T17:14:59Z'),'07/07/26 \u00b7 19:14');
});
test('group freshness reports shared versus most recent source observations, not refresh time',()=>{
const old='2026-12-06T17:14:59Z',latest='2026-12-07T17:14:59Z';assert.match(auctionGroupFreshness([{observed_at:latest},{observed_at:latest}]),/^Ultima rilevazione: 7 dicembre 2026.*18:14$/);assert.match(auctionGroupFreshness([{observed_at:old,stale:true},{observed_at:latest}]),/^Rilevazione pi\u00f9 recente:/);assert.match(auctionGroupFreshness([{observed_at:latest},{}]),/^Rilevazione pi\u00f9 recente:/);assert.equal(auctionGroupFreshness([]),'');assert.equal(auctionGroupFreshness([{}]),'Rilevazione della fonte non disponibile');
});
test('counts describe the capped displayed list and chart retains genuine observations and gaps',()=>{
assert.equal(auctionResultCount([]),'Nessun oggetto trovato');assert.match(auctionResultCount([{}]),/^1 oggetto visualizzato/);assert.match(auctionResultCount(Array(10).fill({})),/^10 oggetti visualizzati/);const points=[{observed_at:'2026-12-07T00:14:00Z',copper:100},{observed_at:'2026-12-07T01:14:00Z',copper:null},{observed_at:'2026-12-07T04:14:00Z',copper:200}];const r=priceSeries(points,280);assert.equal(r.length,3);assert.equal(r[1].x,35+210/4);assert.equal(r[1].copper,null);assert.equal(points.length,3);
});
