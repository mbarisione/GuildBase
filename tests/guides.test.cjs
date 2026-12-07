const {test}=require('node:test'),assert=require('node:assert/strict'),guides=require('../web/guides.js');
test('attributable static chain uses stable IDs and ordered prerequisites with no fabricated character status',()=>{
const quests=guides.dungeons['the-deadmines'];assert.deepEqual(quests.map(q=>q.id),[65,132,135,141,142,155,166]);for(let i=0;i<quests.length;i++){assert.equal(quests[i].prerequisite,i?quests[i-1].id:null);assert.ok(guides.npcs[quests[i].start_npc]);assert.ok(quests[i].source.startsWith('https://'));assert.equal(quests[i].completed,undefined);assert.equal(quests[i].active,undefined);}
});

test('expanded verified records share one packaged source and retain partial coverage',()=>{
const d=guides.links['the-deadmines'],r=guides.links['razorfen-kraul'];assert.equal(d.bosses.length,12);assert.equal(d.quests.length,8);assert.equal(r.bosses.length,8);assert.equal(r.quests.length,5);for(const g of [d,r]){assert.equal(g.partial,true);assert.ok(g.dungeon_url.startsWith('https://questing.wiki/wow-forever/dungeons/'));for(const b of g.bosses)assert.ok(b.url.startsWith('https://questing.wiki/wow-forever/npcs/'));}assert.ok(d.quests.some(q=>q.quest_ids.includes(92753)&&q.quest_ids.includes(92819)));assert.ok(r.quests.some(q=>q.quest_ids.includes(1142)));assert.ok(!r.bosses.some(b=>b.name==='Razorfen Spearhide'));
});
