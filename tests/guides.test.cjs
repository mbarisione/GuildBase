const {test}=require('node:test'),assert=require('node:assert/strict'),guides=require('../web/guides.js');
test('attributable static chain uses stable IDs and ordered prerequisites with no fabricated character status',()=>{
const quests=guides.dungeons['the-deadmines'];assert.deepEqual(quests.map(q=>q.id),[65,132,135,141,142,155,166]);for(let i=0;i<quests.length;i++){assert.equal(quests[i].prerequisite,i?quests[i-1].id:null);assert.ok(guides.npcs[quests[i].start_npc]);assert.ok(quests[i].source.startsWith('https://'));assert.equal(quests[i].completed,undefined);assert.equal(quests[i].active,undefined);}
});
