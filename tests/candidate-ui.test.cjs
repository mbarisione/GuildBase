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
