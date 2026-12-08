const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const {rankGrowthAlternatives,growthCostPerPoint}=require('../web/app.js');
test('alternatives rank by modeled material cost per expected point, never by assuming unknown prices are zero',()=>{
 const step=(id,cost,expected=2,crafts=2,start=1,target=3)=>({recipe:{id},materials_copper:cost,expected,crafts,start,target});
 const input=[step(8,null),step(2,40),step(3,10),step(4,30),step(7,null)];
 const ranked=rankGrowthAlternatives(input);assert.deepEqual(ranked.slice(0,3).map(s=>s.recipe.id),[3,4,2]);assert.equal(input[0].recipe.id,8);
 assert.equal(growthCostPerPoint(step(9,null)),null);assert.equal(growthCostPerPoint(step(9,0)),0);assert.equal(growthCostPerPoint(step(9,20,3.5,4,10,12)),8.75);
 assert.deepEqual(rankGrowthAlternatives([step(2,10),step(1,10)]).map(s=>s.recipe.id),[1,2]);
});
test('ordinary background render retains the same planner form and its current member/profession/target',()=>{
 const c=vm.createContext({module:{exports:{}},URL,Date,Map,Set,setTimeout,clearTimeout,console});vm.runInContext(fs.readFileSync('web/app.js','utf8'),c);
 vm.runInContext(`var form={dataset:{generation:String(accountGeneration)},member:'Wazza Gana',profession:197,target:125};var target={querySelector:()=>form,replaceChildren:()=>{throw Error('must not rebuild the open form')}};`,c);
 c.document={querySelector:()=>c.target};vm.runInContext('renderGrowth();renderGrowth()',c);assert.equal(c.form.member,'Wazza Gana');assert.equal(c.form.profession,197);assert.equal(c.form.target,125);
});

test('quote controls share 44px square styling and source time stays outside the right rail',()=>{
 const s=fs.readFileSync('web/app.js','utf8'),css=fs.readFileSync('web/styles.css','utf8');
 assert.ok(s.includes('rail.append(button, refreshQuoteButton);'));
 assert.ok(s.includes('body.append(quoteObservation(item.observed_at));'));
 assert.equal((s.match(/classList\.add\([^;]*"auction-icon-button"/g)||[]).length,3);
 assert.match(css,/\.auction-card \.auction-icon-button\{[^}]*width:44px;[^}]*height:44px;[^}]*border-radius:10px/);
});
