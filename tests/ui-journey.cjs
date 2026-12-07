// Read-only interaction shared by public and real-session browser acceptance.
const assert=require('node:assert/strict');
const routes=['home','characters','news','guild','professions','dungeons','calendar','auction'];
const labels=['Il Magazza','Il mio piggì','Cosa combiniamo','I ragazzi','Professioni','Istanzie','Quando?','Smazzi'];
async function go(p,route){if(await p.locator('#main-navigation').isHidden())await p.locator('#sidebar-toggle').click();await p.locator(`[data-route=${route}]`).click();}
async function check(p,{authenticated=false}={}){
 await p.waitForFunction(()=>typeof shared!=='undefined'&&state.data&&shared.catalog&&!shared.busy);
 assert.deepEqual(await p.locator('.navigation a').evaluateAll(nodes=>nodes.map(n=>n.childNodes[n.childNodes.length-1].textContent)),labels);
 assert.equal(await p.locator('.brand a').innerText(),'Il Magazzino');assert.equal(await p.locator('.brand p,#roster-count,#refresh-date,#guild-search').count(),0);
 if(authenticated){assert.equal(await p.locator('#bnet-entry').innerText(),await p.evaluate(()=>shared.me.display_name));await p.locator('#bnet-entry').click();assert.equal(await p.locator('#header-logout').isVisible(),true);await p.keyboard.press('Escape');}
 else assert.equal(await p.locator('#bnet-entry').innerText(),'Connettiti a Battle.net');
 const saved=await p.evaluate(()=>JSON.stringify(state.selection));
 for(const route of routes){await go(p,route);assert.equal(await p.locator(`#${route}-title`).innerText(),labels[routes.indexOf(route)]);assert.equal(await p.title(),`${labels[routes.indexOf(route)]} · Il Magazzino`);assert.equal(await p.locator(`#view-${route} > #source-status`).count(),1);assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);}
 await go(p,'guild');const otherId=await p.evaluate(()=>{const main=personalMain(state.data,state.selection);return [...document.querySelectorAll('#player-groups [data-member-id]')].map(e=>e.dataset.memberId).find(id=>id!==String(main?.id));});assert.ok(otherId);
 await p.locator(`#player-groups [data-member-id="${otherId}"] button`).click();assert.equal(await p.locator('#character-dialog[open]').count(),1);assert.equal(await p.locator('#dialog-content input,#dialog-content select').count(),0);assert.equal(await p.evaluate(()=>JSON.stringify(state.selection)),saved);await p.getByRole('button',{name:'Torna a I ragazzi',exact:true}).click();assert.equal(await p.locator('#view-guild').isVisible(),true);
 await go(p,'home');const own=await p.evaluate(()=>personalMain(state.data,state.selection)?.id);if(own){assert.equal(await p.locator('#home-main .character-card').getAttribute('data-member-id'),String(own));await p.locator('#home-main [data-character-id]').click();if(await p.locator('#personal-details').isHidden())await p.locator('#selected-characters [data-character-id]').click();assert.equal(await p.locator('#personal-details').isVisible(),true);assert.equal(await p.locator('#selected-characters .character-card').getAttribute('data-member-id'),String(own));}
 await go(p,'professions');assert.equal(await p.locator('#profession-list details').count(),0);const peek=p.locator('.character-peek').first();if(await peek.count()){await peek.click();assert.equal(await peek.getAttribute('aria-expanded'),'true');assert.equal(await peek.locator('.character-tooltip').isVisible(),true);await peek.focus();assert.ok(await peek.getAttribute('aria-label'));}
 // The old auction bookmark still opens the renamed view.
 await p.evaluate(()=>{location.hash='#auction'});await p.locator('#view-auction').waitFor({state:'visible'});assert.equal(await p.locator('#auction-title').innerText(),'Smazzi');
 assert.equal(await p.evaluate(()=>JSON.stringify(state.selection)),saved);
 return {views:8,readonlyMemberDetails:true,personalSelectionUnchanged:true,professionNames:true,auctionBookmark:true};
}
module.exports={check,go};
