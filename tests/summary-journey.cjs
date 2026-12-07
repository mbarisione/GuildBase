const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
module.exports=async function(p){
 const {go}=require('./ui-journey.cjs'),errors=[],requests=[];const track=r=>requests.push(r.url());p.on('request',track);
 const member=await p.evaluate(()=>personalMain(state.data,state.selection));assert.ok(member);
 for(const width of [320,390,1440]){await p.setViewportSize({width,height:1000});await p.waitForTimeout(250);for(const theme of ['light','dark']){
 await p.evaluate(t=>{document.documentElement.dataset.theme=t},theme);
 await go(p,'home');await p.locator('#home-main .character-card').waitFor();
 const markup=await p.locator('#home-main .character-card').evaluate(e=>e.outerHTML),size=await p.locator('#home-main .character-card').boundingBox();
 const freshness=await p.locator('#home-main .summary-freshness').innerText();assert.match(await p.locator('#home-main .summary-freshness').getAttribute('aria-label'),/2026/);
 assert.ok(await p.locator('#home-main .compact-profession-name').count());assert.equal(await p.locator('#home-title').innerText(),'Il Magazza');
 const from=requests.length;await p.locator('#home-main [data-character-id]').click();await p.locator('#personal-details').waitFor();
 assert.equal(await p.locator('#selected-characters .character-card').evaluate(e=>e.outerHTML),markup);
 const other=await p.locator('#selected-characters .character-card').boundingBox();assert.ok(Math.abs(size.width-other.width)<1);assert.ok(Math.abs(size.height-other.height)<1);
 assert.equal(await p.locator('#selected-characters .summary-freshness').innerText(),freshness);
 for(const selector of ['#edit-selection','#personal-details .armory-link']){const rect=await p.locator(selector).boundingBox(),panel=await p.locator('#selected-characters').boundingBox();assert.ok(Math.abs(rect.width-panel.width)<2,selector+' full width');}
 assert.equal(await p.locator('#personal-details').getByText(/Variazione osservata tra/).count(),0);
 const button=p.locator('#bnet-entry'),align=await button.evaluate(e=>getComputedStyle(e).alignItems);assert.equal(align,'center');
 await p.locator('#project-info').focus();await p.keyboard.press('Enter');await p.locator('#project-dialog[open]').waitFor();assert.match(await p.locator('#project-content').innerText(),/non affiliato a Blizzard/);await p.keyboard.press('Escape');assert.equal(await p.locator('#project-info').evaluate(e=>document.activeElement===e),true);
 await p.locator('#project-info').click();await p.locator('#project-dialog').getByRole('button',{name:'Chiudi',exact:true}).click();assert.equal(await p.locator('#project-info').evaluate(e=>document.activeElement===e),true);
 assert.equal(requests.slice(from).filter(u=>/\/data\/|\/account\//.test(u)).length,0);
 assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'overflow '+width);
 if(process.env.QA_SUMMARY_SHOTS&&width<700){fs.mkdirSync(process.env.QA_SUMMARY_SHOTS,{recursive:true});for(const route of ['home','characters']){await go(p,route);if(route==='characters')await p.evaluate(()=>{state.personalDetails=false;renderPersonal()});await p.screenshot({path:path.join(process.env.QA_SUMMARY_SHOTS,route+'-'+width+'-'+theme+'.png'),fullPage:true});}}
 await go(p,'guild');const own=p.locator('#player-groups .character-card[data-member-id="'+member.id+'"]');if(await own.count())assert.equal(await own.evaluate(e=>e.outerHTML),markup);await p.locator('.brand-home .magaz-logo:visible').click();assert.equal(new URL(p.url()).hash,'#home');assert.equal(await p.locator('.brand-home').count(),1);
 console.log('PASS matching summaries/footer/header '+width+'px '+theme);
 }}
 // A failed/partial scan cannot replace an older successful profile timestamp.
 await p.evaluate(()=>{const m=personalMain(state.data,state.selection);m.freshness={...m.freshness,profile:'2026-12-01T10:00:00Z',professions:'2026-11-30T09:00:00Z'};state.data.scan.status='partial';state.data.last_success_at='2026-12-07T10:00:00Z';renderHome();});await go(p,'home');assert.match(await p.locator('#home-main .summary-freshness').innerText(),/1\/12/);
 await p.locator('#project-info').click();const text=await p.locator('#project-content').innerText();assert.match(text,/30 nov/);await p.keyboard.press('Escape');
 await p.evaluate(()=>{delete personalMain(state.data,state.selection).freshness.profile;renderHome()});assert.equal(await p.locator('#home-main .summary-freshness').innerText(),'Aggiornamento profilo non disponibile');
 p.off('request',track);await p.setViewportSize({width:390,height:950});await p.waitForTimeout(250);
};
