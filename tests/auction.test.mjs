import {test} from 'node:test';
import assert from 'node:assert/strict';
const {handle}=await import(process.env.GUILDBASE_WORKER_MODULE||'../backend/worker.mjs');
import {localDB} from '../backend/local-db.mjs';
import Auction from '../backend/auction.mjs';
import {MARKET} from '../backend/auction-config.mjs';
import {createRequire} from 'node:module';
const {formatCopper}=createRequire(import.meta.url)('../web/app.js');
const HOST='https://guildbase.test';
const hash=async s=>Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))).toString('hex');
async function setup(){
 const now=new Date(),env={DB:localDB(),TEST_ROSTER:{members:[{id:'101'},{id:'102'}]}},state={calls:[],status:200,quantity:3420,price:282,ts:now.toISOString(),rows:true,empty:false,wrong:false};
 const users=[];for(const [id,char]of [['a','101'],['b','102']]){
  const token=(id==='a'?'a':'b').repeat(64),csrf=id+'-csrf',expires=new Date(now.getTime()+86400000).toISOString();
  await env.DB.batch([env.DB.prepare('INSERT INTO participants VALUES (?,?,?,?)').bind(id,id,'fixture-'+id,now.toISOString()),env.DB.prepare('INSERT INTO accounts VALUES (?,?,?,?,?,?,?,NULL)').bind(id,'https://oauth.battle.net','fixture-'+id,id,id,now.toISOString(),now.toISOString()),env.DB.prepare('INSERT INTO account_preferences(account_id,selected_ids,main_id) VALUES (?,?,?)').bind(id,JSON.stringify([char]),char),env.DB.prepare('INSERT INTO account_sessions VALUES (?,?,?,?,?,?)').bind(await hash(token),id,id,csrf,now.toISOString(),expires),env.DB.prepare('INSERT INTO participant_characters VALUES (?,?)').bind(id,char),env.DB.prepare('INSERT INTO ownership_proofs VALUES (?,?,?,?,1)').bind(id,char,now.toISOString(),expires)]);users.push({id,csrf,cookie:'__Host-guildbase-session='+token});
 }
 env.TEST_AUCTION_FETCH=async(url,request)=>{
  state.calls.push(url);assert.equal(request.headers.Authorization,undefined);assert.equal(request.headers.Cookie,undefined);assert.equal(request.redirect,'manual');
  if(state.status!==200)return new Response('{}',{status:state.status,headers:{'Retry-After':'120'}});
  await env.DB.prepare('DELETE FROM auction_gate').run();
  if(url.endsWith('/icon'))return new Response(Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j32UAAAAASUVORK5CYII='),c=>c.charCodeAt(0)),{headers:{'Content-Type':'image/png'}});
  if(url.endsWith('/v1/houses'))return Response.json([{house_key:18,house_id:110,region:'eu',house_type:'real',name:'Alliance Auction House'}]);
  if(url.includes('/items/search?')){const q=new URL(url).searchParams.get('q');return Response.json(q==='missing'?[]:[q==='7067'?{item_id:7067,name:'Elemental Earth'}:{item_id:17056,name:'Light Feather'}]);}
  if(url.includes('/market?'))return Response.json({house:{house_key:state.wrong?33:18,house_id:110,region:'eu',house_type:'real',name:'Alliance Auction House'},as_of:state.ts,rows:state.rows?[{item:{item_id:17056,name:'Light Feather'},current:{ts:state.ts,min_unit:state.price,quantity:state.quantity}}]:[]});
  if(url.endsWith('/auctions'))return Response.json({as_of:state.ts,total_auctions:state.empty?0:1,total_quantity:state.empty?0:null,rows:state.empty?[]:[{}]});
  return Response.json({item_id:17056,name:'Light Feather'});
 };
 async function call(path,user=users[0],body,at=now,headers={}){return handle(new Request(HOST+path,{method:body?'POST':'GET',headers:{Origin:HOST,...(user?{Cookie:user.cookie,'X-GuildBase-CSRF':user.csrf}:{}),...headers},...(body?{body:JSON.stringify(body)}:{})}),env,at);}
 return {env,state,users,now,call,close(){env.DB.close()}};
}
test('pinned real EU PvP Alliance house and integer copper formatting; unknown and zero stay distinct',()=>{
 assert.equal(MARKET.house_id,110);assert.equal(MARKET.house_key,18);assert.equal(Auction.house({house_key:33,house_id:0,region:'eu',house_type:'unified'}),false);
 assert.equal(formatCopper(73),'73 copper');assert.equal(formatCopper(123456),'12 gold 34 silver 56 copper');assert.equal(formatCopper(10000),'1 gold');assert.equal(formatCopper(4973),'49 silver 73 copper');assert.equal(formatCopper(282),'2 silver 82 copper');assert.equal(formatCopper(null),'Prezzo non disponibile');
 const base={item:{item_id:1,name:'Fixture'},current:{ts:new Date().toISOString(),min_unit:100,quantity:null}};
 assert.equal(Auction.quote(base).quantity,null);assert.equal(Auction.quote({...base,current:{...base.current,quantity:0}}).kind,'empty');assert.equal(Auction.quote({...base,current:{...base.current,min_unit:1.5}}).copper,null);
});
test('anonymous, non-members, forged ownership and missing CSRF cannot access auction accounts',async()=>{const s=await setup();try{
 assert.equal((await s.call('/auction/favorites',null)).status,401);assert.equal((await s.call('/auction/favorites',s.users[0],{item_id:17056,saved:true},s.now,{'X-GuildBase-CSRF':'bad'})).status,403);
 await s.env.DB.prepare('UPDATE ownership_proofs SET active=0 WHERE account_id=?').bind('a').run();assert.equal((await s.call('/auction/search?q=Light')).status,403);assert.equal(s.state.calls.length,0);
 }finally{s.close()}});
test('partial-name search, save/reload/change character, separate accounts and idempotent removal',async()=>{const s=await setup();try{
 const found=await(await s.call('/auction/search?q=Light%20Fea')).json();assert.equal(found.items[0].name,'Light Feather');assert.equal(found.items[0].copper,282);assert.equal(found.items[0].observed_at,s.state.ts);
 const command={item_id:17056,saved:true,account_id:'b'};await s.call('/auction/favorites',s.users[0],command);await s.call('/auction/favorites',s.users[0],command);
 await s.env.DB.prepare('UPDATE account_preferences SET main_id=? WHERE account_id=?').bind('another-display','a').run();const fav=await(await s.call('/auction/favorites')).json();assert.deepEqual(fav.favorite_ids,[17056]);assert.equal(fav.items[0].name,'Light Feather');assert.deepEqual((await(await s.call('/auction/favorites',s.users[1])).json()).favorite_ids,[]);
 const before=s.state.calls.length;await s.call('/auction/favorites');assert.equal(s.state.calls.length,before);
 for(let i=0;i<2;i++)await s.call('/auction/favorites',s.users[0],{item_id:17056,saved:false});assert.deepEqual((await(await s.call('/auction/favorites')).json()).favorite_ids,[]);
 assert.equal((await(await s.call('/auction/search?q=7067')).json()).items[0].id,7067);
 }finally{s.close()}});
test('missing listings are unknown until a timestamped empty auction response confirms zero',async()=>{const s=await setup();try{
 s.state.rows=false;let r=await(await s.call('/auction/search?q=Light')).json();assert.equal(r.items[0].kind,'unknown');assert.equal(r.items[0].quantity,null);assert.equal(r.items[0].lookup_failed,true);
 s.state.empty=true;r=await(await s.call('/auction/search?q=Light',s.users[0],null,new Date(s.now.getTime()+901000))).json();assert.equal(r.items[0].kind,'empty');assert.equal(r.items[0].quantity,0);assert.equal(r.items[0].observed_at,s.state.ts);
 }finally{s.close()}});
test('15-minute cache is shared, unchanged observations do not advance time, outages preserve quotes and Retry-After',async()=>{const s=await setup();try{
 const first=await(await s.call('/auction/search?q=Light')).json(),count=s.state.calls.length;
 await s.call('/auction/search?q=Light',s.users[1]);assert.equal(s.state.calls.length,count);
 s.state.price=900;let r=await(await s.call('/auction/search?q=Light',s.users[0],null,new Date(s.now.getTime()+901000))).json();assert.equal(r.items[0].copper,282);assert.equal(r.items[0].observed_at,first.items[0].observed_at);
 s.state.status=429;r=await(await s.call('/auction/search?q=Light',s.users[0],null,new Date(s.now.getTime()+1802000))).json();assert.equal(r.items[0].copper,282);assert.equal(r.items[0].stale,true);assert.equal(r.items[0].lookup_failed,true);assert.ok((await s.env.DB.prepare('SELECT next_at FROM auction_gate').first()).next_at>Date.now()+100000);const diagnostic=JSON.parse((await s.env.DB.prepare("SELECT value FROM auction_cache WHERE key='diagnostic:18'").first()).value);assert.equal(diagnostic.http_status,429);assert.equal(diagnostic.reason,'http');assert.ok(!diagnostic.path.includes('?'));assert.ok(!JSON.stringify(diagnostic).includes('fixture-secret'));
 }finally{s.close()}});
test('wrong-market responses never replace a valid price; newer verified observations do',async()=>{const s=await setup();try{
 await s.call('/auction/search?q=Light');s.state.wrong=true;s.state.price=10;let r=await(await s.call('/auction/search?q=Light',s.users[0],null,new Date(s.now.getTime()+901000))).json();assert.equal(r.items[0].copper,282);assert.equal(r.items[0].lookup_failed,true);
 s.state.wrong=false;s.state.ts=new Date(s.now.getTime()+60000).toISOString();r=await(await s.call('/auction/search?q=Light',s.users[0],null,new Date(s.now.getTime()+1802000))).json();assert.equal(r.items[0].copper,10);assert.equal(r.items[0].observed_at,s.state.ts);
 }finally{s.close()}});
test('a late shared-cache refresh cannot overwrite a newer observation', {timeout:5000}, async()=>{const s=await setup();try{
 await s.call('/auction/search?q=Light');const original=s.env.TEST_AUCTION_FETCH;let order=0,release,started;const waiting=new Promise(r=>started=r),hold=new Promise(r=>release=r);
 s.env.TEST_AUCTION_FETCH=async(url,request)=>{if(!url.includes('/market?'))return original(url,request);await s.env.DB.prepare('DELETE FROM auction_gate').run();const first=++order===1,ts=new Date(s.now.getTime()+(first?30000:60000)).toISOString();if(first){started();await hold;}return Response.json({house:{house_key:18,house_id:110,region:'eu',house_type:'real',name:'Alliance Auction House'},as_of:ts,rows:[{item:{item_id:17056,name:'Light Feather'},current:{ts,min_unit:first?999:123,quantity:10}}]});};
 const later=new Date(s.now.getTime()+901000),early=s.call('/auction/search?q=Light',s.users[0],null,later);await waiting;const newer=await(await s.call('/auction/search?q=Light',s.users[1],null,later)).json();release();const late=await(await early).json();assert.equal(newer.items[0].copper,123);assert.equal(late.items[0].copper,123);assert.equal(late.items[0].observed_at,newer.items[0].observed_at);
 }finally{s.close()}});
test('a provider response beyond the former eight-second limit still returns a valid quote', {timeout:12000},async()=>{const s=await setup();try{
 const original=s.env.TEST_AUCTION_FETCH;s.env.TEST_AUCTION_FETCH=async(url,request)=>{if(url.includes('/market?'))await new Promise((resolve,reject)=>{const timer=setTimeout(resolve,8200);request.signal.addEventListener('abort',()=>{clearTimeout(timer);reject(request.signal.reason)},{once:true});});return original(url,request);};
 const result=await(await s.call('/auction/search?q=Light')).json();assert.equal(result.items[0].copper,282);assert.equal(result.items[0].lookup_failed,false);
 }finally{s.close()}});
test('a failed lookup recovers after a short cooldown without expiring successful 15-minute quotes',async()=>{const s=await setup();try{
 const first=await(await s.call('/auction/search?q=Light')).json();assert.equal(first.items[0].from_cache,false);
 const warm=await(await s.call('/auction/search?q=Light')).json();assert.equal(warm.items[0].from_cache,true);
 s.state.status=500;const later=new Date(s.now.getTime()+901000);const failed=await(await s.call('/auction/search?q=Light',s.users[0],null,later)).json();assert.equal(failed.items[0].lookup_failed,true);assert.equal(failed.items[0].copper,282);
 s.state.status=200;s.state.ts=new Date(s.now.getTime()+60000).toISOString();s.state.price=333;
 const recovered=await(await s.call('/auction/search?q=Light',s.users[0],null,new Date(later.getTime()+61000))).json();assert.equal(recovered.search_unavailable,false);assert.equal(recovered.items[0].lookup_failed,false);assert.equal(recovered.items[0].copper,333);assert.equal(recovered.items[0].observed_at,s.state.ts);
 }finally{s.close()}});
test('item icons require guild membership and share a bounded server cache without leaking private data',async()=>{const s=await setup();try{
 assert.equal((await s.call('/auction/icon/17056',null)).status,401);
 let response=await s.call('/auction/icon/17056');assert.equal(response.status,200);assert.equal(response.headers.get('Content-Type'),'image/png');assert.equal(response.headers.get('Cache-Control'),'private, max-age=86400');const count=s.state.calls.length;
 response=await s.call('/auction/icon/17056',s.users[1]);assert.equal(response.status,200);assert.equal(s.state.calls.length,count);
 s.state.status=404;response=await s.call('/auction/icon/7067');assert.equal(response.status,204);const failedCount=s.state.calls.length;assert.equal((await s.call('/auction/icon/7067')).status,204);assert.equal(s.state.calls.length,failedCount);
 }finally{s.close()}});
test('optional icon 503s do not disable price lookup, while explicit provider retry instructions remain global',async()=>{const s=await setup();try{
 const original=s.env.TEST_AUCTION_FETCH;let retry=false;s.env.TEST_AUCTION_FETCH=async(url,request)=>url.endsWith('/icon')?new Response(null,{status:503,headers:retry?{'Retry-After':'120'}:{}}):original(url,request);
 assert.equal((await s.call('/auction/icon/17056')).status,204);assert.ok((await s.env.DB.prepare('SELECT next_at FROM auction_gate').first()).next_at<Date.now()+5000);
 const result=await(await s.call('/auction/search?q=Light')).json();assert.equal(result.items[0].copper,282);assert.equal(result.items[0].lookup_failed,false);
 retry=true;assert.equal((await s.call('/auction/icon/7067')).status,204);assert.ok((await s.env.DB.prepare('SELECT next_at FROM auction_gate').first()).next_at>Date.now()+100000);
 }finally{s.close()}});

test('measured cold/warm history and stale stored series do not wait on unrelated refresh; watch read has no upstream',async()=>{
const s=await setup();try{
await s.call('/auction/search?q=Light%20Fea');const fetcher=s.env.TEST_AUCTION_FETCH;
s.env.TEST_AUCTION_FETCH=async(url,request)=>{
 if(url.includes('/history?')){s.state.calls.push(url);await new Promise(r=>setTimeout(r,400));return Response.json({house:{house_key:18,house_id:110,region:'eu',house_type:'real',name:'Alliance Auction House'},item:{item_id:17056},resolution:'hour',points:[{ts:s.state.ts,min_unit:282,quantity:34}]});}
 return fetcher(url,request);
};
let start=performance.now();const cold=await (await s.call('/auction/history/17056')).json();const coldMs=performance.now()-start;assert.equal(cold.points.length,1);const calls=s.state.calls.length;
start=performance.now();const warm=await (await s.call('/auction/history/17056')).json();const warmMs=performance.now()-start;assert.deepEqual(warm.points,cold.points);assert.equal(s.state.calls.length,calls);
await s.env.DB.prepare("UPDATE auction_cache SET checked_at=datetime('now','-1 hour') WHERE key LIKE 'history:%'").run();start=performance.now();const stale=await (await s.call('/auction/history/17056')).json();const staleMs=performance.now()-start;assert.equal(stale.stale,true);assert.deepEqual(stale.points,cold.points);assert.equal(s.state.calls.length,calls);assert.ok(staleMs<200,'stored series must not await delayed provider');
await s.call('/auction/watches');assert.equal(s.state.calls.length,calls);
const background=[];start=performance.now();const response=await handle(new Request(HOST+'/auction/history/17056',{headers:{Cookie:s.users[0].cookie}}),s.env,s.now,{waitUntil:p=>background.push(p)});const backgroundMs=performance.now()-start;assert.equal((await response.json()).refresh_pending,true);assert.ok(backgroundMs<200);await Promise.all(background);
console.log(JSON.stringify({fixture:'400ms delayed upstream',cold_history_ms:Math.round(coldMs),warm_history_ms:Math.round(warmMs),stale_series_ms:Math.round(staleMs),background_response_ms:Math.round(backgroundMs)}));
}finally{s.close()}});

test('watch-only cards retain source time, quantity and independent account state without a refresh',async()=>{
const s=await setup();try{
await s.call('/auction/search?q=Light%20Fea');const response=await s.call('/auction/watches',s.users[0],{item_id:17056,target_copper:200,operator:'gte',enabled:true});assert.equal(response.status,200);const calls=s.state.calls.length;
const own=await(await s.call('/auction/watches')).json();assert.equal(own.watches[0].observed_at,s.state.ts);assert.equal(own.watches[0].quantity,s.state.quantity);assert.equal(own.watches[0].copper,s.state.price);assert.equal(s.state.calls.length,calls);assert.equal((await(await s.call('/auction/watches',s.users[1])).json()).watches.length,0);
}finally{s.close()}});
