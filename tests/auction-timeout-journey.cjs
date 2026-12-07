const assert=require('node:assert/strict');
module.exports=async function(p){
 // Only the isolated fixture replaces the timeout; production always uses 35 seconds.
 await p.getByLabel('Nome dell\u2019oggetto',{exact:true}).fill('17056');await p.getByRole('button',{name:'Cerca',exact:true}).click();await p.waitForFunction(()=>!auction.searching);await p.locator('#auction-results [data-item-id="17056"]').waitFor();
 const snapshot=await p.locator('#auction-results .auction-observation time').last().getAttribute('datetime');let release;
 await p.route('**/auction/search?q=stall',async route=>{await new Promise(r=>release=r);try{await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({favorite_ids:[],items:[]})});}catch(_){/* The client intentionally aborted this obsolete request. */}});
 await p.evaluate(()=>{window.originalAuctionApi=auctionApi;auctionApi=(path,body,controller)=>originalAuctionApi(path,body,controller,path.endsWith('q=stall')?100:35000);});
 await p.getByLabel('Nome dell\u2019oggetto',{exact:true}).fill('stall');await p.getByRole('button',{name:'Cerca',exact:true}).click();
 assert.equal(await p.locator('#auction-results [data-item-id="17056"]').count(),1);await p.waitForFunction(()=>!auction.searching&&auction.searchStatus.includes('Tempo di attesa esaurito'));
 assert.equal(await p.locator('#auction-results .auction-observation time').last().getAttribute('datetime'),snapshot);assert.match(await p.locator('#auction-results').innerText(),/Ultimo prezzo noto/);
 await p.route('**/auction/search?q=offline',route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({favorite_ids:[],items:[],search_unavailable:true})}));await p.getByLabel('Nome dell\u2019oggetto',{exact:true}).fill('offline');await p.getByRole('button',{name:'Cerca',exact:true}).click();await p.waitForFunction(()=>!auction.searching);assert.equal(await p.locator('#auction-results [data-item-id="17056"]').count(),1);assert.equal(await p.locator('#auction-results .auction-observation time').last().getAttribute('datetime'),snapshot);assert.match(await p.locator('#auction-search-status').innerText(),/temporaneamente non disponibile/);await p.unroute('**/auction/search?q=offline');
 await p.getByLabel('Nome dell\u2019oggetto',{exact:true}).fill('7067');await p.getByRole('button',{name:'Cerca',exact:true}).click();await p.waitForFunction(()=>!auction.searching);await p.locator('#auction-results [data-item-id="7067"]').waitFor();release();await p.waitForTimeout(100);
 assert.equal(await p.locator('#auction-results [data-item-id="17056"]').count(),0);assert.equal(await p.locator('#auction-results [data-item-id="7067"]').count(),1);
 await p.unroute('**/auction/search?q=stall');await p.evaluate(()=>{auctionApi=originalAuctionApi;delete window.originalAuctionApi;});
};
