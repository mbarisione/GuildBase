import {test} from 'node:test';
import assert from 'node:assert/strict';
const {handle}=await import(process.env.GUILDBASE_WORKER_MODULE||'../backend/src/testing/legacy/worker.ts');
import Accounts from '../backend/src/testing/legacy/accounts.ts';
import {localDB} from '../backend/src/testing/legacy/values.ts';
import {agendaSlots} from '../backend/src/testing/legacy/values.ts';
const NOW=new Date('2026-11-30T20:00:00.000Z'),HOST='https://guildbase.test';
function setup(){
 const options={subject:'123',name:'SameName#1234',profileStatus:200,profile:null,userinfoStatus:200,tokenStatus:200};let exchanges=0;
 const env={DB:localDB(),ORGANIZERS_ENABLED:'true',ORGANIZER_KEY:'fixture-authorized-organizer-key-0000000000',BLIZZARD_CLIENT_ID:'fixture-client',BLIZZARD_CLIENT_SECRET:'fixture-secret',BNET_TOKEN_KEY:'ab'.repeat(32),TEST_ROSTER:{members:[{id:'101',name:'Alpha'},{id:'102',name:'Beta'},{id:'103',name:'Alt'}]},TEST_CATALOG:{dungeons:[{id:'a',party_size:5},{id:'b',party_size:5}]}};
 env.TEST_BNET_FETCH=async(url,request)=>{
  assert.equal(request.redirect,'manual');
  assert.ok(url.startsWith('https://oauth.battle.net/')||url==='https://eu.api.blizzard.com/profile/user/wow?namespace=profile-forever-eu&locale=en_US');
  if(url.endsWith('/token')){exchanges++;assert.equal(new URLSearchParams(request.body).get('grant_type'),'authorization_code');assert.ok(request.headers.Authorization.startsWith('Basic '));return new Response(JSON.stringify({access_token:'fixture-blizzard-token',refresh_token:'fixture-refresh-token',expires_in:3600,scope:'openid wow.profile'}),{status:options.tokenStatus});}
  if(url.endsWith('/userinfo'))return new Response(JSON.stringify({sub:options.subject,battletag:options.name}),{status:options.userinfoStatus});
  assert.equal(request.headers.Authorization,'Bearer fixture-blizzard-token');return new Response(JSON.stringify(options.profile??{wow_accounts:[{id:1,characters:[{id:options.subject==='123'?101:102},{id:999999}]}]}),{status:options.profileStatus});
 };
 async function call(path,{cookie,body,now=NOW,origin=HOST,headers={}}={}){return handle(new Request(HOST+path,{method:body?'POST':'GET',headers:{...(cookie?{Cookie:cookie}:{}),...(origin?{Origin:origin}:{}),...(body?{'Content-Type':'application/json'}:{}),...headers},...(body?{body:JSON.stringify(body)}:{})}),env,now);}
 async function start(){const response=await call('/auth/login');assert.equal(response.status,302);const state=new URL(response.headers.get('Location')).searchParams.get('state');return {state,cookie:response.headers.get('set-cookie').split(';')[0],response};}
 async function finish(flow,extra='',now=NOW){const response=await call('/auth/battlenet/callback?state='+flow.state+'&code=fixture-code'+extra,{cookie:flow.cookie,now});const value=response.headers.getSetCookie().find(s=>s.startsWith('__Host-guildbase-session='));return {response,cookie:value?.split(';')[0]};}
 async function login(subject='123'){options.subject=subject;const flow=await start(),result=await finish(flow);assert.ok(result.cookie,'Fixture OAuth login failed');const response=await call('/account/me',{cookie:result.cookie});const me=await response.json();assert.equal(response.status,200);return {...result,me,flow};}
 async function post(path,user,body,extra={}){return call(path,{cookie:user.cookie,body,headers:{'X-GuildBase-CSRF':user.me.csrf_token},...extra});}
 return {env,options,call,start,finish,login,post,get exchanges(){return exchanges},close(){env.DB.close()}};
}

test('proposal destinations survive login and denied consent, reject arbitrary redirects and require guild membership',async()=>{
 const s=setup();try{
  const id='a'.repeat(32),start=await s.call('/auth/login?proposal='+id),state=new URL(start.headers.get('Location')).searchParams.get('state'),flow={state,cookie:start.headers.get('set-cookie').split(';')[0]};
  const result=await s.finish(flow);assert.equal(result.response.headers.get('Location'),HOST+'/app/#calendar?proposal='+id);
  assert.equal((await s.call('/proposals/'+id)).status,401);assert.equal((await s.call('/proposals/'+id,{cookie:result.cookie})).status,404);
  s.options.profile={wow_accounts:[]};await s.env.DB.prepare('UPDATE ownership_status SET observed_at=?').bind('2026-01-01').run();assert.equal((await s.call('/proposals/'+id,{cookie:result.cookie})).status,403);
  const denied=await s.call('/auth/login?proposal='+id),ds=new URL(denied.headers.get('Location')).searchParams.get('state');const d=await s.call('/auth/battlenet/callback?state='+ds+'&error=access_denied',{cookie:denied.headers.get('set-cookie').split(';')[0]});assert.equal(d.headers.get('Location'),HOST+'/app/#account?login=denied&proposal='+id);
  const external=await s.call('/auth/login?proposal=https://evil.example/');assert.equal((await s.env.DB.prepare('SELECT COUNT(*) n FROM oauth_destinations').first()).n,2);assert.equal(external.status,302);
 }finally{s.close();}
});
test('authorization uses documented endpoints, exact callback, openid/wow.profile and a first-party secure cookie',async()=>{
 const s=setup();try{const f=await s.start(),url=new URL(f.response.headers.get('Location'));assert.equal(url.origin,'https://oauth.battle.net');assert.equal(url.pathname,'/authorize');assert.equal(url.searchParams.get('redirect_uri'),HOST+'/auth/battlenet/callback');assert.equal(url.searchParams.get('scope'),'openid wow.profile');assert.match(f.response.headers.get('set-cookie'),/Secure; HttpOnly; SameSite=Lax/);assert.equal(url.searchParams.has('client_secret'),false);}finally{s.close()}
});
test('state is browser-bound, expiring, single-use and safe against concurrent/replayed callbacks',async()=>{
 const s=setup();try{const f=await s.start();let r=await s.call('/auth/battlenet/callback?state='+f.state+'&code=x',{cookie:'__Host-guildbase-oauth='+'f'.repeat(64)});assert.match(r.headers.get('Location'),/invalid_state/);assert.equal(s.exchanges,0);
 const results=await Promise.all([s.finish(f),s.finish(f)]);assert.equal(results.filter(r=>r.cookie).length,1);assert.equal(s.exchanges,1);
 const expired=await s.start();r=(await s.finish(expired,'',new Date(NOW.getTime()+301000))).response;assert.match(r.headers.get('Location'),/invalid_state/);assert.equal(s.exchanges,1);
 }finally{s.close()}
});
test('denied consent consumes transaction without authenticating or calling provider',async()=>{
 const s=setup();try{const f=await s.start();const r=await s.call('/auth/battlenet/callback?state='+f.state+'&error=access_denied',{cookie:f.cookie});assert.match(r.headers.get('Location'),/denied/);assert.equal(s.exchanges,0);assert.equal((await s.finish(f)).cookie,undefined);}finally{s.close()}
});
test('identity uses issuer/subject, not BattleTag; tokens are encrypted and absent from JSON/cookies',async()=>{
 const s=setup();try{const a=await s.login(),b=await s.login('456');assert.notEqual(a.me.account_id,b.me.account_id);assert.notEqual(a.me.id,b.me.id);assert.equal(a.me.organizer,false);assert.deepEqual(a.me.character_ids,['101']);assert.deepEqual(b.me.character_ids,['102']);
 const tokens=(await s.env.DB.prepare('SELECT * FROM account_tokens').all()).results;assert.equal(tokens.length,2);assert.ok(tokens.every(t=>!JSON.stringify(t).includes('fixture-blizzard-token')&&!JSON.stringify(t).includes('fixture-refresh-token')));assert.ok(!JSON.stringify(a.me).includes('fixture-blizzard-token'));assert.ok(!a.cookie.includes('fixture-blizzard-token'));
 s.options.name='Renamed#9999';const same=await s.login('123');assert.equal(same.me.account_id,a.me.account_id);assert.equal(same.me.id,a.me.id);
 await assert.rejects(()=>Accounts.sealed(s.env,b.me.account_id,'access',tokens[0].access_cipher,true));
 }finally{s.close()}
});
test('successful identity and unavailable/failed/empty Forever discovery remain distinct',async()=>{
 for(const [profileStatus,profile,outcome]of [[404,null,'failed'],[200,{},'unavailable'],[200,{wow_accounts:[]},'empty'],[200,{wow_accounts:[{id:1}]},'partial'],[200,{_links:{self:{href:'https://eu.api.blizzard.com/profile/user/wow?namespace=profile-eu'}},wow_accounts:[]},'unavailable']]){
 const s=setup();try{s.options.profileStatus=profileStatus;s.options.profile=profile;const user=await s.login();assert.equal(user.me.subject,'123');assert.equal(user.me.ownership.outcome,outcome);assert.equal(user.me.ownership.http_status,profileStatus);assert.deepEqual(user.me.character_ids,[]);}finally{s.close()}}
});
test('failed discovery preserves proof timestamp; a valid empty result withdraws permission without deleting bookings',async()=>{
 const s=setup();try{const user=await s.login();const actor=await Accounts.session(new Request(HOST,{headers:{Cookie:user.cookie}}),s.env,NOW);const slot=agendaSlots(NOW).find(s=>s.starts_at>NOW.toISOString()).slot;
 let r=await s.post('/propose',user,{request_id:crypto.randomUUID(),slot,dungeon_id:'a',character_id:'101',role:'tank'});assert.equal(r.status,200);
 s.options.profileStatus=503;await Accounts.discover(s.env,{id:user.me.account_id,participant_id:user.me.id},'fixture-blizzard-token',new Date(NOW.getTime()+1000));const p=await s.env.DB.prepare('SELECT verified_at FROM ownership_proofs WHERE account_id=?').bind(user.me.account_id).first();assert.equal(p.verified_at,NOW.toISOString());
 s.options.profileStatus=200;s.options.profile={wow_accounts:[]};await Accounts.discover(s.env,{id:user.me.account_id,participant_id:user.me.id},'fixture-blizzard-token',new Date(NOW.getTime()+2000));assert.deepEqual(await Accounts.owned(s.env,actor,new Date(NOW.getTime()+2000)),[]);assert.equal((await s.env.DB.prepare('SELECT COUNT(*) AS n FROM reservations').first()).n,1);
 }finally{s.close()}
});
test('CSRF and cross-origin credentialed requests are rejected; anonymous public reads remain available',async()=>{
 const s=setup();try{const user=await s.login();let r=await s.call('/account/preferences',{cookie:user.cookie,body:{ids:['101'],mainId:'101',dismissed:true,version:0}});assert.equal(r.status,403);
 r=await s.post('/account/preferences',user,{ids:['101'],mainId:'101',dismissed:true,version:0},{origin:'https://mbarisione.github.io'});assert.equal(r.status,403);
 r=await s.call('/account/me',{cookie:user.cookie,origin:'https://mbarisione.github.io'});assert.equal(r.status,403);assert.equal((await s.call('/agenda',{origin:'https://mbarisione.github.io'})).status,200);
 }finally{s.close()}
});
test('cross-device preferences synchronize, conflict safely and cannot establish ownership',async()=>{
 const s=setup();try{const a=await s.login(),b=await s.login();let r=await s.post('/account/preferences',a,{ids:['101'],mainId:'101',dismissed:true,version:0});assert.equal(r.status,200);
 r=await s.call('/account/me',{cookie:b.cookie});const me=await r.json();assert.deepEqual(me.preferences.ids,['101']);assert.equal(me.preferences.mainId,'101');assert.equal(me.preferences.version,1);
 assert.equal((await s.post('/account/preferences',b,{ids:[],mainId:null,dismissed:true,version:0})).status,409);
 assert.equal((await s.post('/account/preferences',a,{ids:['102'],mainId:'102',dismissed:true,version:1})).status,403);
 }finally{s.close()}
});
test('logout, logout-all and absolute expiry revoke opaque sessions',async()=>{
 const s=setup();try{const a=await s.login(),b=await s.login();assert.equal((await s.post('/auth/logout',a,{})).status,200);assert.equal((await s.call('/account/me',{cookie:a.cookie})).status,401);assert.equal((await s.call('/account/me',{cookie:b.cookie})).status,200);
 assert.equal((await s.post('/account/logout-all',b,{})).status,200);assert.equal((await s.call('/account/me',{cookie:b.cookie})).status,401);const c=await s.login();assert.equal((await s.call('/account/me',{cookie:c.cookie,now:new Date(NOW.getTime()+31*86400000)})).status,401);
 }finally{s.close()}
});
test('organizer role requires explicit existing authority and verified account; first login grants nothing',async()=>{
 const s=setup();try{const a=await s.login(),b=await s.login('456');assert.equal((await s.call('/account/admin/accounts',{cookie:a.cookie})).status,403);
 assert.equal((await s.post('/account/bootstrap-organizer',a,{key:'incorrect'})).status,403);assert.equal((await s.post('/account/bootstrap-organizer',a,{key:s.env.ORGANIZER_KEY})).status,200);
 assert.equal((await s.post('/account/bootstrap-organizer',b,{key:s.env.ORGANIZER_KEY})).status,409);
 assert.equal((await s.post('/account/admin/roles',a,{account_id:a.me.account_id,role:'member'})).status,409);
 assert.equal((await s.post('/account/admin/roles',a,{account_id:b.me.account_id,role:'organizer'})).status,200);
 assert.equal((await s.post('/account/admin/roles',a,{account_id:a.me.account_id,role:'member'})).status,200);
 assert.equal((await s.call('/account/admin/accounts',{cookie:a.cookie})).status,403);
 assert.equal((await s.post('/account/admin/revoke-sessions',b,{account_id:a.me.account_id})).status,200);assert.equal((await s.call('/account/me',{cookie:a.cookie})).status,401);
 }finally{s.close()}
});
test('booking and manual completion require verified ownership, not roster membership or local selections',async()=>{
 const s=setup();try{const user=await s.login(),slot=agendaSlots(NOW).find(s=>s.starts_at>NOW.toISOString()).slot;
 assert.equal((await s.post('/propose',user,{request_id:crypto.randomUUID(),slot,dungeon_id:'a',character_id:'102',role:'tank'})).status,403);
 assert.equal((await s.post('/propose',user,{request_id:crypto.randomUUID(),slot,dungeon_id:'a',character_id:'101',role:'tank'})).status,200);
 assert.equal((await s.post('/completion',user,{request_id:crypto.randomUUID(),dungeon_id:'a',character_id:'102',completed:true})).status,403);
 assert.equal((await s.post('/completion',user,{request_id:crypto.randomUUID(),dungeon_id:'a',character_id:'101',completed:true})).status,200);
 }finally{s.close()}
});
test('legacy linking preserves IDs/bookings and needs both credential and complete owned-character proof',async()=>{
 const s=setup();try{const invite='fixture-prior-invite';const h=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(invite)))).map(b=>b.toString(16).padStart(2,'0')).join('');
 await s.env.DB.batch([s.env.DB.prepare('INSERT INTO participants VALUES (?,?,?,?)').bind('legacy','Legacy nickname',h,NOW.toISOString()),s.env.DB.prepare('INSERT INTO participant_characters VALUES (?,?)').bind('legacy','101')]);
 const slot=agendaSlots(NOW)[0];await s.env.DB.batch([s.env.DB.prepare('INSERT INTO groups VALUES (?,?,?,?,1,0,?)').bind(slot.slot,slot.starts_at,'a','legacy',NOW.toISOString()),s.env.DB.prepare('INSERT INTO reservations VALUES (?,?,?,?,1,?)').bind(slot.slot,'legacy','101',0,NOW.toISOString())]);
 const user=await s.login();assert.deepEqual(user.me.character_ids,[]);assert.deepEqual(user.me.association_conflicts,['101']);
 assert.equal((await s.post('/account/link-legacy',user,{invite:'wrong'})).status,403);
 const r=await s.post('/account/link-legacy',user,{invite});assert.equal(r.status,200);const me=await (await s.call('/account/me',{cookie:user.cookie})).json();assert.equal(me.id,'legacy');assert.deepEqual(me.character_ids,['101']);assert.equal((await s.env.DB.prepare('SELECT participant_id FROM reservations').first()).participant_id,'legacy');
 const replay=await s.post('/account/link-legacy',user,{invite});assert.equal(replay.status,403);
 }finally{s.close()}
});
test('retention removes expired tokens/proofs/transactions without deleting account identity or bookings',async()=>{
 const s=setup();try{await s.login();await Accounts.cleanup(s.env,new Date(NOW.getTime()+31*86400000));assert.equal((await s.env.DB.prepare('SELECT COUNT(*) AS n FROM account_tokens').first()).n,0);assert.equal((await s.env.DB.prepare('SELECT COUNT(*) AS n FROM ownership_proofs').first()).n,0);assert.equal((await s.env.DB.prepare('SELECT COUNT(*) AS n FROM accounts').first()).n,1);}finally{s.close()}
});
test('provider redirects are rejected without forwarding credentials and retained diagnostics contain no tokens',async()=>{
 const s=setup();let calls=0;try{s.env.TEST_BNET_FETCH=async()=>{calls++;return new Response(null,{status:302,headers:{Location:'https://untrusted.example/collect'}})};const f=await s.start();const result=await s.finish(f);assert.match(result.response.headers.get('Location'),/failed_token_exchange_302/);assert.equal(calls,1);const row=await s.env.DB.prepare("SELECT value FROM account_settings WHERE key='oauth_last_failure'").first();const diagnostic=JSON.parse(row.value);assert.equal(diagnostic.http_status,302);assert.equal(diagnostic.stage,'token_exchange');assert.ok(!row.value.includes('fixture-secret'));assert.ok(!row.value.includes('fixture-code'));assert.ok(!row.value.includes('Authorization'));}finally{s.close()}
});
test('only members observed in the latest guild roster qualify, not retained former members',()=>{
 const stamp=new Date().toISOString();const result=Accounts.currentRoster({last_success_at:stamp,members:[{id:'current',freshness:{roster:stamp}},{id:'retained',freshness:{roster:'2026-01-01T00:00:00Z'}},{id:'missing',freshness:{}}]});assert.deepEqual(result.members.map(m=>m.id),['current']);
});
test('expired ownership is honest while account login and preferences remain persistent',async()=>{
 const s=setup();try{const u=await s.login();const response=await s.call('/account/me',{cookie:u.cookie,now:new Date(NOW.getTime()+2*86400000)});assert.equal(response.status,200);const me=await response.json();assert.equal(me.ownership.outcome,'expired');assert.deepEqual(me.character_ids,[]);assert.equal(me.account_id,u.me.account_id);}finally{s.close()}
});
test('default production configuration has no organizers, no bootstrap and no legacy-key/invite login',async()=>{
 const s=setup();try{delete s.env.ORGANIZERS_ENABLED;const u=await s.login();assert.equal(u.me.organizer,false);assert.equal(u.me.bootstrap_available,false);assert.equal((await s.post('/account/bootstrap-organizer',u,{key:s.env.ORGANIZER_KEY})).status,403);assert.equal((await s.call('/admin/participants',{headers:{Authorization:'Bearer '+s.env.ORGANIZER_KEY}})).status,401);}finally{s.close()}
});
test('more than six proposals preserve audit, idempotency, slot uniqueness and concurrent creation',async()=>{
 const s=setup();try{const a=await s.login(),slots=agendaSlots(NOW).filter(s=>s.starts_at>NOW.toISOString());
 for(let i=0;i<7;i++)assert.equal((await s.post('/propose',a,{request_id:crypto.randomUUID(),slot:slots[i].slot,dungeon_id:'a'})).status,200);
 const body={request_id:crypto.randomUUID(),slot:slots[7].slot,dungeon_id:'a'};
 const results=await Promise.all([s.post('/propose',a,body),s.post('/propose',a,{...body,request_id:crypto.randomUUID(),slot:slots[8].slot})]);assert.deepEqual(results.map(r=>r.status),[200,200]);
 assert.equal((await s.post('/propose',a,body)).status,200);
 assert.equal((await s.post('/propose',a,{...body,request_id:crypto.randomUUID()})).status,409);
 assert.equal((await s.env.DB.prepare("SELECT COUNT(*) AS n FROM audit WHERE action='/propose'").first()).n,9);
 assert.equal((await s.post('/cancel',a,{request_id:crypto.randomUUID(),slot:slots[0].slot,revision:1})).status,200);
 assert.equal((await s.post('/propose',a,{...body,request_id:crypto.randomUUID(),slot:slots[9].slot})).status,200);
 const me=await(await s.call('/account/me',{cookie:a.cookie})).json();assert.ok(!('proposal_quota' in me));
 const agenda=await(await s.call('/agenda')).json();assert.ok(!('proposal_policy' in agenda));
 }finally{s.close()}
});

test('expired sessions cannot write bookings or preferences; uncertain commands replay once after fresh login',async()=>{
 const s=setup();try{const a=await s.login(),slot=agendaSlots(NOW).find(x=>x.starts_at>NOW.toISOString()).slot;
 const command={request_id:crypto.randomUUID(),slot,dungeon_id:'a',character_id:'101',role:'tank'};
 // Simulate an accepted transaction whose response never reached the browser.
 assert.equal((await s.post('/propose',a,command)).status,200);
 await s.env.DB.prepare('UPDATE account_sessions SET expires_at=? WHERE account_id=?').bind(new Date(NOW.getTime()-1).toISOString(),a.me.account_id).run();
 assert.equal((await s.post('/account/preferences',a,{ids:['101'],mainId:'101',dismissed:true,version:0})).status,401);
 assert.equal((await s.post('/reserve',a,{request_id:crypto.randomUUID(),slot,character_id:'101',role:'healer',revision:1})).status,401);
 assert.equal((await s.env.DB.prepare('SELECT seat FROM reservations WHERE slot=?').bind(slot).first()).seat,0);
 const fresh=await s.login();assert.equal(fresh.me.account_id,a.me.account_id);assert.deepEqual(fresh.me.preferences,a.me.preferences);
 assert.equal((await s.post('/propose',fresh,command)).status,200);
 assert.equal((await s.env.DB.prepare("SELECT COUNT(*) AS n FROM audit WHERE action='/propose'").first()).n,1);
 assert.equal((await s.env.DB.prepare('SELECT COUNT(*) AS n FROM reservations WHERE slot=?').bind(slot).first()).n,1);
 }finally{s.close()}
});
