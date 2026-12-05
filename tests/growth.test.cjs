const {test}=require('node:test'),assert=require('node:assert/strict'),growth=require('../web/growth.js');
const member={primary_professions:[{id:164,current:130,max:225,recipes:[{id:1653},{id:4847}]}]};
test('Muriz-style observed 130 to 140 route arithmetic, known recipe and rank, integer copper totals',()=>{
const quotes=[{id:2841,copper:100,kind:'listed'},{id:2319,copper:200,kind:'listed'},{id:2880,copper:50,kind:'listed'}];const r=growth.route(growth.recipes[0],130,140,member,quotes);
let independent=0;for(let skill=130;skill<140;skill++)independent+=30/(155-skill);assert.equal(r.crafts,Math.ceil(independent));assert.equal(r.guaranteed,false);assert.equal(r.prerequisite,true);assert.equal(r.fees_copper,0);assert.equal(r.total_copper,r.crafts*(5*100+2*200+4*50));assert.equal(r.materials[0].total_quantity,r.crafts*5);
});
test('unknown prices/acquisition never become zero; guaranteed interval and alternatives retain yields',()=>{
assert.equal(growth.route(growth.recipes[0],130,140,member).total_copper,null);assert.equal(growth.route(growth.recipes[0],110,120,member).guaranteed,true);assert.equal(growth.route(growth.recipes[0],154,156,member),null);const r=growth.route(growth.recipes[1],125,129,member);assert.equal(r.output,r.crafts*2);assert.equal(growth.route(growth.recipes[0],130,140,{}).fees_copper,null);
});
