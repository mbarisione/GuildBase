import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {handle}=await import(process.env.GUILDBASE_WORKER_MODULE||'../backend/src/testing/legacy/worker.ts');
const {publicJSON}=createRequire(import.meta.url)('../web/app.js');

test('public fetches coalesce, revalidate after completion, and recover after failure',async()=>{
 const original=globalThis.fetch;let calls=0,release,fail=false;
 globalThis.fetch=async(url,options)=>{calls++;assert.equal(options.cache,'no-cache');assert.equal(options.credentials,'omit');await new Promise(r=>release=r);return new Response(JSON.stringify({version:calls}),{status:fail?503:200})};
 try{const a=publicJSON('https://fixture/data/site.json'),b=publicJSON('https://fixture/data/site.json');assert.equal(calls,1);release();assert.deepEqual(await a,await b);
 fail=true;const c=publicJSON('https://fixture/data/site.json');release();await assert.rejects(c);
 fail=false;const d=publicJSON('https://fixture/data/site.json');release();assert.equal((await d).version,3);
 }finally{globalThis.fetch=original}
});

test('public Worker paths preserve validators and asset updates, without forwarding private headers',async()=>{
 let version='one',requests=[];
 const source=request=>{requests.push(request);const etag='"'+version+'"';return new Response(request.headers.get('If-None-Match')===etag?null:JSON.stringify({version}),{status:request.headers.get('If-None-Match')===etag?304:200,headers:{ETag:etag,'Last-Modified':'Thu, 03 Dec 2026 12:00:00 GMT'}})};
 const env={ASSETS:{fetch:async r=>source(r)},TEST_GAME_FETCH:async(url,options)=>source(new Request(url,options))};
 const call=(path,headers={})=>handle(new Request('https://fixture/app/'+path,{headers:{Cookie:'must-not-forward',Authorization:'must-not-forward',...headers}}),env);
 for(const path of ['app.js','styles.css','data/site.json','data/players.json','data/dungeons.json','assets/game/class-11.jpg','assets/game/item-3486.jpg','assets/game/item-2838.jpg','assets/game/item-2850.jpg']){
  version='one';let response=await call(path);assert.equal(response.status,200);assert.equal(response.headers.get('Cache-Control'),'public, no-cache');assert.equal(response.headers.get('ETag'),'"one"');
  response=await call(path,{'If-None-Match':'"one"','If-Modified-Since':'Thu, 03 Dec 2026 12:00:00 GMT'});assert.equal(response.status,304);assert.equal(await response.text(),'');
  version='two';response=await call(path,{'If-None-Match':'"one"'});assert.equal(response.status,200);assert.equal((await response.json()).version,'two');
 }
 assert.equal((await call('assets/game/item-1.jpg')).status,404);
 assert.ok(requests.every(r=>!r.headers.has('Cookie')&&!r.headers.has('Authorization')));
 const config=await call('service.json'),etag=config.headers.get('ETag');assert.equal((await call('service.json',{'If-None-Match':etag})).status,304);
 assert.equal((await call('')).headers.get('Cache-Control'),'no-store');
});

 test('only versioned public reference assets get immutable caching; account paths remain no-store',async()=>{
 const env={ASSETS:{fetch:async()=>new Response('public reference')}};
 for(const path of ['guides.js','growth.js','data/catalog.json','assets/game/item-2838.jpg']){const r=await handle(new Request('https://fixture/app/'+path+'?v=123456abcdef'),env);assert.equal(r.status,200);assert.equal(r.headers.get('Cache-Control'),'public, max-age=31536000, immutable');}
 assert.equal((await handle(new Request('https://fixture/auction/favorites?cached=1&v=123456abcdef'),{DB:(await import('../backend/src/testing/legacy/values.ts')).localDB()})).headers.get('Cache-Control'),'no-store');
 });

test('first release bridges missing Pages lazy files from its own valid bundle without masking site failures',async()=>{const assets=[];const env={ASSETS:{fetch:async r=>{assets.push(new URL(r.url).pathname);return Response.json({last_success_at:'2026-12-08T20:25:31Z',bundled:true})}},TEST_GAME_FETCH:async()=>new Response('not yet published',{status:404})};for(const path of ['data/dashboard.json','data/craftables.123456abcdef.json']){const r=await handle(new Request('https://fixture/app/'+path),env);assert.equal(r.status,200);assert.equal((await r.json()).last_success_at,'2026-12-08T20:25:31Z');}assert.equal((await handle(new Request('https://fixture/app/data/site.json'),env)).status,503);assert.equal(assets.length,2);});
