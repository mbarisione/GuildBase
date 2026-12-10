// No Playwright routing: interception disables the browser HTTP cache.
// This benchmark uses only isolated public fixtures, never a production session.
const {chromium}=require('playwright-core'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),crypto=require('node:crypto');
const {once}=require('node:events'),{pathToFileURL}=require('node:url');
(async()=>{
 const source=process.env.QA_SOURCE_ROOT||path.resolve(__dirname,'..');
 const {handle}=await import(pathToFileURL(path.join(source,'backend/src/testing/legacy/worker.ts')));
 const {localDB}=await import(pathToFileURL(path.join(source,'backend/src/testing/legacy/values.ts')));
 const data=JSON.parse(fs.readFileSync(path.join(__dirname,'fixtures/site.json'))),catalog=JSON.parse(fs.readFileSync(path.join(source,'dungeons.json')));
 data.last_success_at=new Date().toISOString();data.item_icons={};data.craftables=[{recipe_id:900,name:'Copper Dagger',profession_id:164,profession:'Blacksmithing',crafted_item:{id:910,name:'Copper Dagger'},reagents:[{item_id:2840,name:'Copper Bar',quantity:2}],crafters:[{id:data.members[0].id,name:data.members[0].name}]}];
 let generation=1;const records=[];const env={DB:localDB(),TEST_ROSTER:data,TEST_CATALOG:catalog};
 function response(body,type,headers){const etag='"'+crypto.createHash('sha256').update(body).digest('hex')+'"';return new Response(headers.get('If-None-Match')===etag?null:body,{status:headers.get('If-None-Match')===etag?304:200,headers:{'Content-Type':type,ETag:etag,'Cache-Control':'public, max-age=0'}})}
 env.ASSETS={fetch:async r=>{const name=new URL(r.url).pathname.slice(1);let body=fs.readFileSync(path.join(source,'web',name));if(name==='app.js')body=Buffer.concat([body,Buffer.from('\nglobalThis.__cacheRelease='+generation+';')]);return response(body,name.endsWith('.html')?'text/html':name.endsWith('.webmanifest')?'application/manifest+json':name.endsWith('.js')?'application/javascript':name.endsWith('.css')?'text/css':name.endsWith('.svg')?'image/svg+xml':name.endsWith('.jpg')?'image/jpeg':'image/png',r.headers)}};
 env.TEST_GAME_FETCH=async(url,options)=>response(JSON.stringify(url.endsWith('site.json')?data:url.endsWith('dungeons.json')?catalog:{version:1,players:[]}), 'application/json',new Headers(options?.headers));
 let base;const server=http.createServer(async(req,res)=>{try{const start=performance.now();const result=await handle(new Request(base+req.url,{headers:req.headers}),env);const bytes=Buffer.from(await result.arrayBuffer());records.push({path:new URL(base+req.url).pathname,status:result.status,bytes:bytes.length,server_ms:performance.now()-start});res.writeHead(result.status,Object.fromEntries(result.headers));res.end(bytes)}catch(_){res.writeHead(500);res.end()}});
 server.listen(0,'127.0.0.1');await once(server,'listening');base='http://127.0.0.1:'+server.address().port;
 const browser=await chromium.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true});
 try{
  const context=await browser.newContext({viewport:{width:390,height:900},isMobile:true,hasTouch:true});const p=await context.newPage(),errors=[];p.on('pageerror',e=>errors.push(e.message));const phases={};
  async function measure(name,action){const from=records.length,start=performance.now();await action();const usable=performance.now()-start;await p.waitForTimeout(100);const rows=records.slice(from),images=rows.filter(r=>/\.(?:jpg|png|svg)$/.test(r.path));phases[name]={ui_ms:Math.round(usable),worker_requests:rows.length,body_bytes:rows.reduce((n,r)=>n+r.bytes,0),not_modified:rows.filter(r=>r.status===304).length,image_requests:images.length,image_bytes:images.reduce((n,r)=>n+r.bytes,0),server_ms:Math.round(rows.reduce((n,r)=>n+r.server_ms,0)*10)/10};return rows}
  async function ready(){await p.waitForFunction(()=>typeof shared!=='undefined'&&shared.catalog&&!shared.busy)}
  await measure('cold',async()=>{await p.goto(base+'/app/#home',{waitUntil:'networkidle'});await ready()});
  const warm=await measure('warm',async()=>{await p.reload({waitUntil:'networkidle'});await ready()});
  assert.equal(await p.evaluate(()=>globalThis.__cacheRelease),1);
  const {go}=require('./ui-journey.cjs');
  const navigation=await measure('navigation',async()=>{for(const route of ['news','guild','professions','dungeons','calendar','home','guild'])await go(p,route)});
  assert.ok(!navigation.some(r=>r.path.includes('/data/')));
  const details=await measure('character_equipment_details',async()=>{await p.locator('#player-groups [data-character-id="1"]').click();await p.locator('#character-dialog[open]').waitFor();await p.keyboard.press('Escape')});
  assert.ok(!details.some(r=>!r.path.includes('/assets/')));
  const recipes=await measure('recipe_reagent_search',async()=>{await go(p,'professions');await p.locator('[data-profession-page="craftables"]').click();for(const query of ['Copper','Dag','Copper Bar','Copper'])await p.locator('#craftable-search').fill(query)});
  assert.ok(!recipes.some(r=>!r.path.includes('/assets/')&&!/\.(?:jpg|png|svg)$/.test(r.path)),JSON.stringify(recipes.map(r=>r.path)));
  // Same browser/cache/clock: first open, repeat and return for each view.
  for(const kind of ['character','dungeon','growth']) {
    async function open(){
      if(kind==='character'){await go(p,'guild');await p.locator('#player-groups [data-character-id="1"]').click();await p.locator('#character-dialog[open] .armory-link').waitFor();}
      if(kind==='dungeon'){await go(p,'dungeons');await p.locator('#dungeon-reset').click();const card=p.locator('[data-dungeon-id="the-deadmines"]');const toggle=card.getByRole('button',{name:'Dettagli di The Deadmines',exact:true});if(await toggle.getAttribute('aria-expanded')!=='true')await toggle.click();await card.locator('.quest-guide').waitFor();}
      if(kind==='growth'){await p.evaluate(()=>{state.professionPage='growth';navigate('professions/growth');renderGrowth()});await p.getByLabel('Punteggio iniziale',{exact:true}).waitFor();}
    }
    for(const phase of ['first','repeat','return']) {
      if(kind==='character' && await p.locator('#character-dialog').getAttribute('open')!==null)await p.keyboard.press('Escape');
      await go(p,'home');
      const rows=await measure(kind+'_'+phase,open);
      assert.equal(rows.filter(r=>!r.path.includes('/assets/')&&!/\.(?:jpg|png|svg)$/.test(r.path)).length,0,kind+' '+phase+' '+JSON.stringify(rows));
    }
    if(kind==='character')await p.keyboard.press('Escape');
  }
  generation=2;const previous=data.members[0].level;data.members[0].level=previous+1;
  await measure('updated_release',async()=>{await p.reload({waitUntil:'networkidle'});await ready()});assert.equal(await p.evaluate(()=>globalThis.__cacheRelease),2);assert.equal(await p.evaluate(()=>state.data.members[0].level),previous+1);
  if(!process.env.QA_SOURCE_ROOT){for(const path of ['/app/app.js','/app/styles.css','/app/data/site.json'])assert.ok(warm.some(r=>r.path===path&&r.status===304),'conditional warm '+path)}
  assert.deepEqual(errors,[]);const output={fixture:'public HTTP cache enabled, 390px, no routed requests',phases};if(process.env.QA_CACHE_METRICS)fs.writeFileSync(process.env.QA_CACHE_METRICS,JSON.stringify(output,null,2));console.log(JSON.stringify(output));await context.close();
 }finally{await browser.close();server.closeAllConnections();server.close();env.DB.close()}
})().catch(error=>{console.error(error.stack);process.exitCode=1});
