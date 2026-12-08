const {test}=require('node:test'),assert=require('node:assert/strict');
const {armoryDestination,wikiDestination}=require('../web/app.js');
test('Armory uses only the viewed character canonical slug and encodes Unicode once',()=>{
const base='https://worldofwarcraft.blizzard.com/en-us/forever/eu/armory';
assert.deepEqual(armoryDestination({id:'1',slug:'muriz-zone'}),{url:base+'/character/muriz-zone',direct:true});
assert.equal(armoryDestination({id:'2',slug:'burro-loco'}).url,base+'/character/burro-loco');
assert.equal(armoryDestination({slug:'m\u00f9riz-zone'}).url,base+'/character/m%C3%B9riz-zone');
for(const slug of [null,undefined,'','..','a/b','a?b','a#b','a%20b','a b'])assert.deepEqual(armoryDestination({slug}),{url:base,direct:false});
});
test('wiki series preferred, verified first quest fallback, missing pages plain text, foreign URLs excluded',()=>{
const series='https://questing.wiki/wow-forever/quests/series/65/',first='https://questing.wiki/wow-forever/quests/65/';
assert.equal(wikiDestination({series_url:series,first_quest_url:first}),series);
assert.equal(wikiDestination({series_url:null,first_quest_url:first}),first);
assert.equal(wikiDestination({name:'Verified but missing'}),null);
assert.equal(wikiDestination({url:'https://questing.wiki.evil/wow-forever/npcs/1/'}),null);
});

test('profile freshness never substitutes scan/build time or an invalid/missing observation',()=>{
const {profileObservation}=require('../web/app.js'),now=Date.parse('2026-12-07T10:00:00Z');
assert.equal(profileObservation({freshness:{profile:'2026-12-01T10:00:00Z'}},now),'2026-12-01T10:00:00Z');
for(const profile of [null,undefined,'bad','2027-01-01T00:00:00Z'])assert.equal(profileObservation({freshness:{profile},last_success_at:'2026-12-07T10:00:00Z'},now),null);
});

test('growth starting score uses a valid successful profession observation; zero and unknown differ',()=>{
const {growthStartingScore}=require('../web/app.js');const m={freshness:{professions:'2026-12-01T10:00:00Z'},primary_professions:[{id:164,current:130}]};assert.equal(growthStartingScore(m,164),130);m.primary_professions[0].current=0;assert.equal(growthStartingScore(m,164),0);m.primary_professions[0].current=null;assert.equal(growthStartingScore(m,164),null);m.primary_professions[0].current=130;delete m.freshness.professions;assert.equal(growthStartingScore(m,164),null);
});

test('compact timestamps retain Rome calendar and DST instead of host time',()=>{
const {compactDate}=require('../web/app.js');assert.equal(compactDate('2026-12-07T08:06:00Z'),'7/12, 09:06');assert.equal(compactDate('2026-07-07T08:06:00Z'),'7/7, 10:06');assert.equal(compactDate(null),'Data non disponibile');
});

test('roster observation uses only successful roster fields and tolerates missing profiles',()=>{
const {latestRosterObservation}=require('../web/app.js');assert.equal(latestRosterObservation({members:[{freshness:{roster:'2026-12-01T10:00:00Z'}},{freshness:{profile:'2026-12-07T10:00:00Z',roster:'2026-12-02T10:00:00Z'}}]}),'2026-12-02T10:00:00Z');assert.equal(latestRosterObservation({members:[],generated_at:'2026-12-07T00:00:00Z'}),null);
});
test('learning costs are counted once; unverified fees never silently become zero',()=>{
const {routeCost}=require('../web/app.js');const step=fee=>({recipe:{id:1,learning:{verified:true,fee_verified:fee!==null,fee_copper:fee}},materials:[{copper:300}]});assert.equal(routeCost([step(200)],true).total_copper,500);assert.equal(routeCost([step(0)],true).total_copper,300);assert.equal(routeCost([step(null)],true).total_copper,null);assert.equal(routeCost([step(null)],true).material_copper,300);assert.equal(routeCost([step(200),step(200)],true).fees,200);assert.equal(routeCost([step(200)],false).total_copper,300);
});

test('five Rome calendar dates honor midnight and both DST shifts without mutating history',()=>{
const {fiveDayEvents,romeTime}=require('../web/app.js');
for(const [now,inside,outside] of [
 ['2026-12-07T22:59:59Z','2026-12-02T23:00:00Z','2026-12-02T22:59:59Z'],
 ['2026-12-07T23:00:00Z','2026-12-03T23:00:00Z','2026-12-03T22:59:59Z'],
 ['2026-10-25T23:30:00Z','2026-10-21T22:00:00Z','2026-10-21T21:59:59Z'],
 ['2026-03-29T22:30:00Z','2026-03-25T23:00:00Z','2026-03-25T22:59:59Z']]){
const events=[{id:'yes',observed_at:inside},{id:'old',observed_at:outside},{id:'future',observed_at:'2027-01-01T00:00:00Z'}];assert.deepEqual(fiveDayEvents(events,new Date(now)).map(e=>e.id),['yes']);assert.equal(events.length,3);}
assert.equal(romeTime('2026-12-07T08:06:00Z'),'09:06');assert.equal(romeTime('2026-07-07T08:06:00Z'),'10:06');
});
test('preparation contains only explicitly verified Alliance or both-faction chains, deduplicated',()=>{
const {preparationQuests}=require('../web/app.js'),guides=require('../web/guides.js');const before=JSON.stringify(guides.links);assert.equal(preparationQuests(guides.links['the-deadmines']).length,8);assert.equal(preparationQuests(guides.links['razorfen-kraul']).length,3);assert.equal(JSON.stringify(guides.links),before);
const q={name:'Verified',faction:'Alliance',faction_verified:true,series_url:'series'};assert.equal(preparationQuests({quests:[q,{...q}, {name:'Unknown'},{name:'Unverified',faction:'Alliance'},{name:'Horde',faction:'Horde',faction_verified:true}]}).length,1);
});
