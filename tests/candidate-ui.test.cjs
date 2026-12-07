const {test}=require('node:test'),assert=require('node:assert/strict');
const {armoryDestination,wikiDestination}=require('../web/app.js');
test('Armory direct mappings require the exact verified identity; other members use official search',()=>{
const member={id:'1',slug:'fixture'};
const proof={character_id:'1',slug:'fixture',region:'eu',ruleset:'forever',verified:true,checked_at:'2026-12-07',url:'https://worldofwarcraft.blizzard.com/en-us/forever/eu/character/test/fixture'};
assert.equal(armoryDestination(member,{'1':proof}).direct,true);
for(const changes of [{slug:'other'},{character_id:'2'},{ruleset:'retail'},{verified:false},{url:'https://evil.example/'}]) assert.equal(armoryDestination(member,{'1':{...proof,...changes}}).direct,false);
assert.equal(armoryDestination({id:'2',slug:'other'},{'1':proof}).direct,false);
assert.equal(armoryDestination(member,{}).url,'https://worldofwarcraft.blizzard.com/en-us/forever/eu/armory');
});
test('wiki series preferred, verified first quest fallback, missing pages plain text, foreign URLs excluded',()=>{
const series='https://questing.wiki/wow-forever/quests/series/65/',first='https://questing.wiki/wow-forever/quests/65/';
assert.equal(wikiDestination({series_url:series,first_quest_url:first}),series);
assert.equal(wikiDestination({series_url:null,first_quest_url:first}),first);
assert.equal(wikiDestination({name:'Verified but missing'}),null);
assert.equal(wikiDestination({url:'https://questing.wiki.evil/wow-forever/npcs/1/'}),null);
});
