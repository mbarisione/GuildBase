import {test} from 'node:test';import assert from 'node:assert/strict';
const {handle}=await import(process.env.GUILDBASE_WORKER_MODULE||'../backend/src/testing/legacy/worker.ts');
test('isolated opt-in roster refresh uses published read-only data, forwards only validators, and keeps catalog local',async()=>{
 const calls=[],assets=[];const env={GUILDBASE_ENV:'test',ISOLATED_GAME_DATA:'true',ROSTER_URL:'https://mbarisione.github.io/GuildBase/data/site.json',ASSETS:{fetch:async r=>{assets.push(r.url);return Response.json({bundled:true,generated_at:'2026-12-07T08:06:22Z'})}},TEST_GAME_FETCH:async(url,options)=>{calls.push({url,headers:options.headers});return options.headers.get('If-None-Match')==='"latest"'?new Response(null,{status:304,headers:{ETag:'"latest"'}}):Response.json({members:[{id:'one',level:38}],generated_at:'2026-12-08T20:25:31Z'},{headers:{ETag:'"latest"'}})}};
 const call=(path,headers={})=>handle(new Request('https://fixture/app/'+path,{headers:{Cookie:'private',Authorization:'private',...headers}}),env);
 for(const path of ['data/site.json','data/dashboard.json','data/craftables.123456abcdef.json']){const r=await call(path);assert.equal(r.status,200);assert.equal((await r.json()).generated_at,'2026-12-08T20:25:31Z');}
 assert.equal((await call('data/site.json',{'If-None-Match':'"latest"'})).status,304);assert.ok(calls.every(r=>!r.headers.has('Cookie')&&!r.headers.has('Authorization')));
 await call('data/catalog.json');await call('data/dungeons.json');assert.equal(calls.length,4);assert.ok(assets.length>=2);
 env.TEST_GAME_FETCH=async()=>new Response('outage',{status:503});const fallback=await call('data/site.json');assert.equal((await fallback.json()).generated_at,'2026-12-07T08:06:22Z');
 delete env.ROSTER_URL;env.TEST_GAME_FETCH=()=>{throw Error('must stay isolated')};assert.equal((await(await call('data/site.json')).json()).bundled,true);
});
