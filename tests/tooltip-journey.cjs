const assert=require('node:assert/strict');
function luminance(value){const values=value.match(/[0-9.]+/g).slice(0,3).map(Number).map(v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4});return values[0]*.2126+values[1]*.7152+values[2]*.0722}
function contrast(a,b){const x=luminance(a),y=luminance(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05)}
module.exports=async function(p){
 const network=[];const listener=r=>{if(/blizzard\.com|forever-ah\.com|\/item-stats\//.test(r.url()))network.push(r.url())};p.on('request',listener);
 await p.evaluate(()=>{globalThis.savedTooltipCraftables=state.data.craftables;state.data.craftables=Object.keys(ITEM_QUALITIES).map((quality,index)=>({recipe_id:9000+index,name:'Fixture '+quality,profession:'Blacksmithing',profession_id:164,crafted_item:{id:8000+index,name:'Fixture '+quality,quality,item_level:12,required_level:0,armor:0,stats:[{name:'Stamina',value:3}],combat_stats_status:'available'},reagents:[{item_id:2840,name:'Copper Bar',quantity:2}],crafters:[{id:state.data.members[0].id,name:state.data.members[0].name}]}));renderCraftables(guildDisplayData())});
 try{
  const buttons=p.locator('.craftable-name');assert.equal(await buttons.count(),9);
  for(let i=0;i<9;i++){
   const button=buttons.nth(i);await button.click();const tip=button.locator('xpath=following-sibling::*[1]');assert.equal(await tip.isVisible(),true);const geometry=await tip.boundingBox(),viewport=p.viewportSize();assert.ok(geometry.x>=0&&geometry.y>=0&&geometry.x+geometry.width<=viewport.width+1&&geometry.y+geometry.height<=viewport.height+1);
   const colors=await button.evaluate(b=>({text:getComputedStyle(b).color,bg:getComputedStyle(b.closest('.craftable-row')).backgroundColor,title:getComputedStyle(b.nextElementSibling.querySelector('.craftable-tooltip-title')).color}));assert.ok(contrast(colors.text,colors.bg)>=4.5,'rarity '+i+' '+JSON.stringify(colors));assert.ok(contrast(colors.title,colors.bg)>=4.5);
   assert.match(await tip.innerText(),/Copper Bar/);await p.keyboard.press('Escape');assert.equal(await tip.isHidden(),true);assert.equal(await button.getAttribute('aria-expanded'),'false');
  }
  await p.keyboard.press('Tab');await buttons.first().focus();await buttons.first().locator('xpath=following-sibling::*[1]').waitFor({state:'visible'});await p.keyboard.press('Escape');assert.equal(await buttons.first().evaluate(b=>b===document.activeElement),true);
  await buttons.last().tap().catch(()=>buttons.last().click());assert.equal(await buttons.last().getAttribute('aria-expanded'),'true');await p.mouse.click(3,p.viewportSize().height-3);assert.equal(await buttons.last().getAttribute('aria-expanded'),'false');
  if(p.viewportSize().width>=700){await p.locator('#craftable-search').focus();await buttons.first().hover();assert.equal(await buttons.first().getAttribute('aria-expanded'),'true');await p.mouse.move(3,p.viewportSize().height-3);assert.equal(await buttons.first().getAttribute('aria-expanded'),'false');}
  assert.deepEqual(network,[]);
 }finally{p.off('request',listener);await p.evaluate(()=>{state.data.craftables=savedTooltipCraftables;delete globalThis.savedTooltipCraftables;renderCraftables(guildDisplayData())});}
};
