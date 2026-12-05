const {test}=require('node:test'),assert=require('node:assert/strict');
const {featuredEquipment}=require('../web/app.js');
test('featured equipment excludes missing/required levels; retains ties and a single verified item',()=>{
assert.deepEqual(featuredEquipment([{required_level:60},{item_level:null}]),[]);
assert.equal(featuredEquipment([{item_level:10,slot:'HEAD'}]).length,1);
const r=featuredEquipment([{item_level:15,slot:'HEAD'},{item_level:15,slot:'BACK'},{item_level:5,slot:'FEET'},{item_level:0}]);assert.equal(r[0][1].length,2);assert.equal(r[1][1][0].slot,'FEET');
});
