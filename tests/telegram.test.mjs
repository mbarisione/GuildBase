import {test} from 'node:test';
import assert from 'node:assert/strict';
import Telegram from '../backend/telegram.mjs';
const {handle,cleanup}=await import(process.env.GUILDBASE_WORKER_MODULE||'../backend/worker.mjs');
import {localDB} from '../backend/local-db.mjs';
import {agendaSlots} from '../backend/calendar.mjs';
const NOW=new Date('2026-12-01T10:00:00Z');
async function setup(kind='supergroup'){
 let now=NOW,dbNow=NOW.getTime();
 const env={DB:localDB(':memory:',{clock:()=>dbNow}),LEGACY_AUTH_ENABLED:'true',ORGANIZER_KEY:'isolated-fixture-key-000000000000000000',TELEGRAM_ENABLED:'true',TELEGRAM_BOT_TOKEN:'123456:'+ 'x'.repeat(30),TELEGRAM_CHAT_ID:'-100123456',TELEGRAM_CHAT_TYPE:kind,TEST_ROSTER:{members:Array.from({length:7},(_,i)=>({id:String(i),name:'Character '+i}))},TEST_CATALOG:{dungeons:[{id:'a',name:'Hall of Thanes',party_size:5},{id:'b',name:'The Deadmines',party_size:5}]}};
 const calls=[],messages=new Map();let fail=null,onSend=null,nextId=1;
 env.TEST_TELEGRAM_FETCH=async(url,request)=>{const method=url.split('/').pop(),body=JSON.parse(request.body);calls.push({method,body});if(fail){const f=await fail(method,body);if(f)return f;}
  let result;if(method==='getMe')result={id:123456,is_bot:true};else if(method==='getChat')result={id:Number(env.TELEGRAM_CHAT_ID),type:kind,permissions:{can_send_messages:true}};else if(method==='getChatMember')result={status:kind==='channel'?'administrator':'member',can_post_messages:true,can_edit_messages:false,user:{id:123456,is_bot:true}};else {if(onSend)await onSend();const id=body.message_id||nextId++;messages.set(id,body);result={message_id:id,chat:{id:Number(env.TELEGRAM_CHAT_ID)}};}return Response.json({ok:true,result});};
 async function call(path,credential,body){const r=await handle(new Request('https://api.local'+path,{method:body?'POST':'GET',headers:{...(credential?{Authorization:'Bearer '+credential}:{}),'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})}),env,now);return {status:r.status,data:await r.json()};}
 const users=[];for(let i=0;i<7;i++)users.push((await call('/admin/participants',env.ORGANIZER_KEY,{nickname:'Fixture '+i,character_ids:[String(i)]})).data);
 const slot=agendaSlots(NOW)[0].slot,cmd=body=>({request_id:crypto.randomUUID(),slot,...body});
 const propose=(extra={})=>call('/propose',users[0].credential,cmd({dungeon_id:'a',...extra}));
 const reserve=(i,role,revision=1)=>call('/reserve',users[i].credential,cmd({character_id:String(i),role,revision}));
 async function drain(seconds=4){now=new Date(now.getTime()+seconds*1000);dbNow+=seconds*1000;return Telegram.drain(env,now);}
 async function job(){return env.DB.prepare('SELECT * FROM telegram_outbox ORDER BY rowid DESC LIMIT 1').first();}
 return {env,call,users,slot,cmd,propose,reserve,drain,job,calls,messages,setFail:f=>fail=f,onSend:f=>onSend=f,now:()=>now,clock:()=>dbNow,advance:ms=>dbNow+=ms,close:()=>env.DB.close()};
}

// Hooks run immediately before SQLite executes a prepared statement. Advancing
// its injected clock here reproduces expiry after preparation/earlier reads.
function beforeSQL(s,match,hook){
 const prepare=s.env.DB.prepare;let armed=true;
 s.env.DB.prepare=(sql,...args)=>{
  const wrap=statement=>({...statement,bind(...values){return wrap(statement.bind(...values));},...Object.fromEntries(['run','first','all'].map(method=>[method,async()=>{if(armed&&match(sql)){armed=false;await hook();}return statement[method]();}]))});
  return wrap(prepare(sql,...args));
 };
}
async function snapshot(s){return {control:await s.env.DB.prepare('SELECT * FROM telegram_control').first(),job:await s.job()};}
async function replaceLease(s){
 s.advance(120000);
 const acquired=await s.env.DB.prepare("UPDATE telegram_control SET lease_token='replacement-holder',lease_until=?,next_at=?,config_hash='newer-config',bot_id=987,paused=0 WHERE id=1 AND lease_until<=?").bind(s.clock()+120000,s.clock()+60000,s.clock()).run();assert.equal(acquired.meta.changes,1);
}

test('idle ticks read once without acquiring or releasing the lease',async()=>{
 const s=await setup();try{const before=await snapshot(s),sql=[],prepare=s.env.DB.prepare;s.env.DB.prepare=(query,...args)=>{sql.push(query);return prepare(query,...args);};for(let i=0;i<5;i++)assert.equal((await s.drain()).state,'idle');assert.equal(sql.length,5);assert.equal(sql.every(query=>query.startsWith('SELECT ')),true);assert.equal(s.calls.length,0);assert.deepEqual(await snapshot(s),before);
 }finally{s.close();}
});
test('deferred, blocked and paused work causes no idle lease writes or upstream calls',async()=>{
 for(const variant of ['deferred','blocked','paused','rate_limited']){const s=await setup();try{await s.propose();if(variant==='deferred')await s.env.DB.prepare('UPDATE telegram_outbox SET next_at=?').bind(s.clock()+60000).run();if(variant==='blocked')await s.env.DB.prepare("UPDATE telegram_outbox SET state='blocked'").run();if(variant==='paused')await s.env.DB.prepare('UPDATE telegram_control SET paused=1').run();if(variant==='rate_limited')await s.env.DB.prepare('UPDATE telegram_control SET next_at=?').bind(s.clock()+60000).run();const before=await snapshot(s);await s.drain();assert.deepEqual(await snapshot(s),before,variant);assert.equal(s.calls.length,0);
 }finally{s.close();}}
});
test('enqueue after an idle read is recovered by the next scheduled drain',async()=>{
 const s=await setup();try{const prepare=s.env.DB.prepare;s.env.DB.prepare=(sql,...args)=>{const statement=prepare(sql,...args);if(sql.startsWith('SELECT ')&&sql.includes(' AS has_work'))return {...statement,async first(){const result=await statement.first();s.env.DB.prepare=prepare;assert.equal((await s.propose()).status,200);return result;}};return statement;};assert.equal((await s.drain()).state,'idle');assert.equal(s.calls.length,0);assert.equal((await s.drain()).state,'delivered');assert.equal(s.messages.size,1);
 }finally{s.close();}
});
test('work disappearing after the ready read cannot acquire an idle lease',async()=>{
 const s=await setup();try{await s.propose();const before=(await snapshot(s)).control;beforeSQL(s,sql=>sql.startsWith('UPDATE telegram_control SET lease_token=?'),async()=>s.env.DB.prepare("UPDATE telegram_outbox SET state='disabled'").run());assert.equal((await s.drain()).state,'busy');assert.deepEqual((await snapshot(s)).control,before);assert.equal(s.calls.length,0);await s.reserve(1,'healer');assert.equal((await s.drain()).state,'delivered');
 }finally{s.close();}
});
test('interrupted known-message edits remain eligible and never create another announcement',async()=>{
 const s=await setup();try{await s.propose();await s.drain();await s.reserve(1,'healer');await s.env.DB.prepare("UPDATE telegram_outbox SET state='sending'").run();assert.equal((await s.drain()).state,'delivered');assert.equal((await s.job()).state,'synced');assert.equal(s.calls.filter(c=>c.method==='sendMessage').length,1);assert.equal(s.calls.filter(c=>c.method==='editMessageText').length,1);
 }finally{s.close();}
});
test('explicit queue resume validates the actual destination even without pending proposals',async()=>{
 const s=await setup();try{await s.env.DB.prepare("UPDATE telegram_control SET paused=2,config_hash='stale-validation'").run();assert.equal((await s.drain()).state,'queue_resumed');assert.equal((await snapshot(s)).control.paused,0);assert.deepEqual(s.calls.map(c=>c.method),['getMe','getChat','getChatMember']);assert.equal(s.messages.size,0);
 }finally{s.close();}
});
test('configured channels require the exact destination, bot identity, administrator and posting permission',async()=>{
 for(const variant of ['member','no_post','wrong_bot','not_bot','wrong_id','wrong_type']){const s=await setup('channel');try{await s.propose();s.setFail(method=>method==='getMe'&&variant==='not_bot'?Response.json({ok:true,result:{id:123456,is_bot:false}}):method==='getChat'&&['wrong_id','wrong_type'].includes(variant)?Response.json({ok:true,result:{id:variant==='wrong_id'?-999:-100123456,type:variant==='wrong_type'?'supergroup':'channel'}}):method==='getChatMember'?Response.json({ok:true,result:{status:variant==='member'?'member':'administrator',can_post_messages:variant!=='no_post',can_edit_messages:true,user:{id:variant==='wrong_bot'?999:123456,is_bot:true}}}):null);assert.equal((await s.drain()).state,'blocked',variant);assert.equal((await snapshot(s)).control.paused,1);assert.equal(s.messages.size,0);
 }finally{s.close();}}
});
test('channel permission loss and restoration edit the original post after fresh validation',async()=>{
 const s=await setup('channel');try{await s.propose();await s.drain();assert.equal(s.calls.find(c=>c.method==='getChatMember').body.user_id,123456);await s.reserve(1,'healer');s.setFail(method=>method==='editMessageText'?Response.json({ok:false,error_code:403},{status:403}):null);assert.equal((await s.drain()).state,'blocked');assert.equal((await snapshot(s)).control.paused,1);
  await s.env.DB.prepare("UPDATE telegram_outbox SET state='pending',attempts=0").run();await s.env.DB.prepare('UPDATE telegram_control SET paused=2,config_hash=NULL').run();s.setFail(method=>method==='getChatMember'?Response.json({ok:true,result:{status:'administrator',can_post_messages:false,user:{id:123456,is_bot:true}}}):null);s.advance((await s.job()).next_at-s.clock()+1);assert.equal((await s.drain(0)).state,'blocked');assert.equal((await snapshot(s)).control.paused,1);
  await s.env.DB.prepare("UPDATE telegram_outbox SET state='pending'").run();await s.env.DB.prepare('UPDATE telegram_control SET paused=2,config_hash=NULL').run();s.setFail(null);s.advance((await s.job()).next_at-s.clock()+1);assert.equal((await s.drain(0)).state,'delivered');assert.equal((await s.job()).message_id,1);assert.equal(s.messages.size,1);assert.equal(s.calls.filter(c=>c.method==='sendMessage').length,1);assert.match([...s.messages.values()][0].text,/Healer/);
 }finally{s.close();}
});
test('switching a channel destination cannot silently move an existing message binding',async()=>{
 const s=await setup('channel');try{await s.propose();await s.drain();await s.reserve(1,'healer');s.env.TELEGRAM_CHAT_ID='-100999999';assert.equal((await s.drain()).state,'blocked');const row=await s.job();assert.equal(row.chat_id,'-100123456');assert.equal(row.message_id,1);assert.match(row.last_error,/destination_changed/);assert.equal(s.calls.filter(c=>c.method==='sendMessage').length,1);assert.equal(s.calls.filter(c=>c.method==='editMessageText').length,0);
 }finally{s.close();}
});
test('test announcements use the explicit test app and never fall back to production',async()=>{
 for(const valid of [true,false]){const s=await setup('channel');try{s.env.GUILDBASE_ENV='test';if(valid)s.env.APP_URL='https://guildbase-telegram-test.personal-migration.workers.dev/app/';await s.propose();assert.equal((await s.drain()).state,valid?'delivered':'blocked');if(valid)assert.match([...s.messages.values()][0].reply_markup.inline_keyboard[0][0].url,/^https:\/\/guildbase-telegram-test\.personal-migration\.workers\.dev\/app\/#calendar\?proposal=/);else assert.equal(s.messages.size,0);
 }finally{s.close();}}
});
test('queue resume fails closed on permissions, destination mismatch and an unconfigured channel',async()=>{
 for(const variant of ['denied','wrong_chat','channel','restricted_left']){const s=await setup();try{await s.env.DB.prepare('UPDATE telegram_control SET paused=2').run();s.setFail(method=>variant==='restricted_left'&&method==='getChatMember'?Response.json({ok:true,result:{status:'restricted',can_send_messages:true,is_member:false}}):variant==='denied'&&method==='getChatMember'?Response.json({ok:false,error_code:403},{status:403}):method==='getChat'&&['wrong_chat','channel'].includes(variant)?Response.json({ok:true,result:{id:variant==='wrong_chat'?-999:-100123456,type:variant==='channel'?'channel':'supergroup'}}):null);assert.equal((await s.drain()).state,'blocked');assert.equal((await snapshot(s)).control.paused,1);const calls=s.calls.length;await s.drain(500);assert.equal(s.calls.length,calls);assert.equal(s.messages.size,0);
 }finally{s.close();}}
});
test('queue validation respects rate limits, retries transient failure and cannot resume on an expired lease',async()=>{
 const s=await setup();try{await s.env.DB.prepare('UPDATE telegram_control SET paused=2,next_at=?').bind(s.clock()+120000).run();assert.equal((await s.drain()).state,'busy');assert.equal(s.calls.length,0);s.advance(120000);s.setFail(method=>method==='getMe'?new Response('{}',{status:503}):null);assert.equal((await s.drain(0)).state,'preflight_retry');let ctl=(await snapshot(s)).control;assert.equal(ctl.paused,2);assert.equal(ctl.next_at,s.clock()+300000);const calls=s.calls.length;await s.drain(30);assert.equal(s.calls.length,calls);s.advance(300000);s.setFail(null);beforeSQL(s,sql=>sql.startsWith('UPDATE telegram_control SET config_hash='),()=>s.advance(120000));assert.equal((await s.drain(0)).state,'lease_lost');assert.equal((await snapshot(s)).control.paused,2);assert.equal((await s.drain()).state,'queue_resumed');assert.equal(s.messages.size,0);
 }finally{s.close();}
});
test('permission recovery revalidates before editing a reviewed pending proposal and never sends another announcement',async()=>{
 const s=await setup();try{await s.propose();await s.drain();await s.reserve(1,'healer');s.setFail(method=>method==='editMessageText'?Response.json({ok:false,error_code:403},{status:403}):null);assert.equal((await s.drain()).state,'blocked');await s.env.DB.prepare("UPDATE telegram_outbox SET state='pending',attempts=0,last_error=NULL").run();const calls=s.calls.length;await s.drain();assert.equal(s.calls.length,calls);await s.env.DB.prepare('UPDATE telegram_control SET paused=2,config_hash=NULL').run();s.setFail(null);s.advance(Math.max((await s.job()).next_at,(await snapshot(s)).control.next_at)-s.clock()+1);assert.equal((await s.drain(0)).state,'delivered');assert.equal((await snapshot(s)).control.paused,0);assert.equal((await s.job()).state,'synced');assert.equal(s.calls.filter(c=>c.method==='getChatMember').length,2);assert.equal(s.calls.filter(c=>c.method==='sendMessage').length,1);assert.equal(s.messages.size,1);
 }finally{s.close();}
});
test('queue-only preflight 429 uses the provider deadline; malformed retry_after uses a safe cooldown',async()=>{
 for(const retry of [600,0,-1,'invalid',1e30]){const s=await setup();try{await s.env.DB.prepare('UPDATE telegram_control SET paused=2').run();s.setFail(method=>method==='getMe'?Response.json({ok:false,error_code:429,parameters:{retry_after:retry}},{status:429}):null);assert.equal((await s.drain()).state,'preflight_retry');const ctl=(await snapshot(s)).control;assert.equal(ctl.paused,2);assert.equal(ctl.next_at,s.clock()+(retry===600?600:60)*1000);const calls=s.calls.length;await s.drain(0);assert.equal(s.calls.length,calls);
 }finally{s.close();}}
});
test('roster, catalog and preflight outages back off without spending seven prior delivery failures',async()=>{
 for(const stage of ['roster','catalog','preflight']){const s=await setup();try{await s.propose();await s.drain();await s.reserve(1,'healer');await s.env.DB.prepare('UPDATE telegram_outbox SET attempts=7').run();if(stage==='preflight'){await s.env.DB.prepare('UPDATE telegram_control SET config_hash=NULL').run();s.setFail(method=>method==='getMe'?new Response('{}',{status:503}):null);}else{s.env[stage==='roster'?'TEST_ROSTER':'TEST_CATALOG']=null;s.env.TEST_GAME_FETCH=async()=>new Response('{}',{status:503});}
  for(let i=0;i<9;i++){if(i)s.advance(Math.max((await s.job()).next_at,(await snapshot(s)).control.next_at)-s.clock()+1);assert.equal((await s.drain(i?0:4)).state,'pending',stage);const job=await s.job(),error=JSON.parse(job.last_error);assert.equal(job.attempts,7);assert.equal(error.stage,stage==='preflight'?'preflight':'source');if(stage!=='preflight')assert.equal(error.dataset,stage);assert.equal(error.retry_count,i+1);assert.equal(job.next_at-s.clock(),Math.min(3600,30*2**Math.min(i,7))*1000);assert.equal((await snapshot(s)).control.next_at>=job.next_at,true);const count=s.calls.length;await s.drain(0);assert.equal(s.calls.length,count);}
  assert.equal(s.calls.filter(c=>c.method==='editMessageText').length,0);
 }finally{s.close();}}
});
test('actual edits exhaust their budget at eight failures while 429 rejection does not consume it',async()=>{
 const s=await setup();try{await s.propose();await s.drain();await s.reserve(1,'healer');s.setFail(method=>method==='editMessageText'?new Response('{}',{status:503}):null);for(let n=1;n<=8;n++){if(n>1)s.advance(Math.max((await s.job()).next_at,(await snapshot(s)).control.next_at)-s.clock()+1);assert.equal((await s.drain(n===1?4:0)).state,n===8?'blocked':'pending');assert.equal((await s.job()).attempts,n);}const count=s.calls.length;await s.drain(7200);assert.equal(s.calls.length,count);assert.equal(s.messages.size,1);
 }finally{s.close();}
 const r=await setup();try{await r.propose();await r.drain();await r.reserve(1,'healer');await r.env.DB.prepare('UPDATE telegram_outbox SET attempts=7').run();r.setFail(method=>method==='editMessageText'?Response.json({ok:false,error_code:429,parameters:{retry_after:120}},{status:429}):null);assert.equal((await r.drain()).state,'pending');assert.equal((await r.job()).attempts,7);assert.equal((await r.job()).next_at,r.clock()+120000);const count=r.calls.length;for(let i=0;i<4;i++)await r.drain(10);assert.equal(r.calls.length,count);r.advance(120000);r.setFail(method=>method==='editMessageText'?new Response('{}',{status:503}):null);assert.equal((await r.drain(0)).state,'blocked');assert.equal((await r.job()).attempts,8);
 }finally{r.close();}
});
test('preflight 429 never spends delivery budget and paid broadcasts are explicitly disabled',async()=>{
 const s=await setup();try{await s.propose();await s.env.DB.prepare('UPDATE telegram_outbox SET attempts=7').run();s.setFail(method=>method==='getMe'?Response.json({ok:false,error_code:429,parameters:{retry_after:600}},{status:429}):null);assert.equal((await s.drain()).state,'pending');assert.equal((await s.job()).attempts,7);assert.equal((await snapshot(s)).control.next_at,s.clock()+600000);assert.equal(JSON.parse((await s.job()).last_error).stage,'preflight');s.advance(600000);s.setFail(null);assert.equal((await s.drain(0)).state,'delivered');assert.equal(s.calls.find(c=>c.method==='sendMessage').body.allow_paid_broadcast,false);
 }finally{s.close();}
});
test('a concurrent proposal update cannot discard a preflight retry_after deadline',async()=>{
 const s=await setup();try{await s.propose();s.setFail(async method=>{if(method==='getMe'){s.setFail(null);assert.equal((await s.reserve(1,'healer')).status,200);return Response.json({ok:false,error_code:429,parameters:{retry_after:600}},{status:429});}});await s.drain();assert.equal((await s.job()).version,2);assert.equal((await s.job()).attempts,0);assert.equal((await snapshot(s)).control.next_at,s.clock()+600000);const count=s.calls.length;await s.drain(500);assert.equal(s.calls.length,count);s.advance(100000);assert.equal((await s.drain(0)).state,'delivered');assert.equal(s.messages.size,1);
 }finally{s.close();}
});
test('proposal/outbox retention is measured from departure, not proposal creation',async()=>{
 const s=await setup();try{await s.propose();const id=(await s.job()).proposal_id,p=await Telegram.readProposal(s.env,id);await s.env.DB.prepare("UPDATE proposal_instances SET created_at='2026-09-01T00:00:00Z'").run();await Telegram.cleanup(s.env,NOW);assert.ok(await s.job());await Telegram.cleanup(s.env,new Date(Date.parse(p.starts_at)+30*86400000-1));assert.ok(await s.job());await Telegram.cleanup(s.env,new Date(Date.parse(p.starts_at)+30*86400000+1));assert.equal(await s.job(),null);
 }finally{s.close();}
});

test('lease expires during preflight: no validation persistence, send, pacing or release by expired holder',async()=>{
 const s=await setup();try{await s.propose();s.setFail(method=>{if(method==='getChatMember')s.advance(120000);});assert.equal((await s.drain()).state,'lease_lost');const a=await snapshot(s);assert.equal(a.control.config_hash,null);assert.ok(a.control.lease_token);assert.equal(a.control.lease_until,s.clock());assert.equal(a.control.next_at,0);assert.equal(a.job.state,'pending');assert.equal(s.messages.size,0);
 }finally{s.close();}
});
test('database clock rejects a preflight write prepared before expiration or a replacement lease',async()=>{
 for(const replacement of [false,true]){const s=await setup();try{await s.propose();let newer;beforeSQL(s,sql=>sql.startsWith('UPDATE telegram_control SET config_hash='),async()=>{if(replacement)await replaceLease(s);else s.advance(120000);newer=await snapshot(s);});assert.equal((await s.drain()).state,'lease_lost');assert.deepEqual(await snapshot(s),newer);assert.equal(s.messages.size,0);
 }finally{s.close();}}
});
test('accepted first send loses lease before acknowledgement: next holder classifies ambiguity without resend',async()=>{
 const s=await setup();try{await s.propose();s.onSend(()=>s.advance(120000));assert.equal((await s.drain()).state,'lease_lost');assert.equal(s.messages.size,1);assert.equal((await s.job()).state,'sending');assert.equal((await s.job()).message_id,null);s.onSend(null);await s.reserve(1,'healer');await s.drain();assert.equal((await s.job()).state,'ambiguous');await s.drain(500);assert.equal(s.calls.filter(c=>c.method==='sendMessage').length,1);
 }finally{s.close();}
});
test('stale sender resumes after another real drain acquired the expired lease',async()=>{
 const s=await setup();try{await s.propose();let newer;s.onSend(async()=>{s.onSend(null);s.advance(120000);assert.equal((await s.drain(0)).state,'idle');assert.equal((await s.job()).state,'ambiguous');newer=await snapshot(s);});assert.equal((await s.drain()).state,'lease_lost');assert.deepEqual(await snapshot(s),newer);assert.equal(s.messages.size,1);await s.drain();assert.equal(s.calls.filter(c=>c.method==='sendMessage').length,1);
 }finally{s.close();}
});
test('replacement lease fences interrupted classification, suppression, claim and acknowledgement',async()=>{
 const stages=[
  ['classification',sql=>sql.startsWith("UPDATE telegram_outbox SET state=CASE WHEN message_id IS NULL")],
  ['suppression',sql=>sql.startsWith("UPDATE telegram_outbox SET state='suppressed'")],
  ['claim',sql=>sql.startsWith("UPDATE telegram_outbox SET state='sending'")],
  ['acknowledgement',sql=>sql.startsWith('UPDATE telegram_outbox SET message_id=')]
 ];
 for(const [stage,match] of stages)for(const replacement of [false,true]){const s=await setup();try{await s.propose();if(stage==='classification')await s.env.DB.prepare("UPDATE telegram_outbox SET state='sending'").run();if(stage==='suppression')await s.call('/cancel',s.users[0].credential,s.cmd({revision:1}));let newer;beforeSQL(s,match,async()=>{if(replacement)await replaceLease(s);else s.advance(120000);newer=await snapshot(s);});assert.notEqual((await s.drain()).state,'delivered',stage);assert.ok(newer,stage);assert.deepEqual(await snapshot(s),newer,stage);assert.equal(s.calls.filter(c=>c.method==='sendMessage').length,stage==='acknowledgement'?1:0,stage);
 }finally{s.close();}}
});
test('atomic version claim rejects proposal changes after rendering and before the send mutation',async()=>{
 const s=await setup();try{await s.propose();beforeSQL(s,sql=>sql.startsWith("UPDATE telegram_outbox SET state='sending'"),async()=>{assert.equal((await s.reserve(1,'healer')).status,200);});assert.equal((await s.drain()).state,'superseded');assert.equal(s.messages.size,0);assert.equal((await s.job()).version,2);await s.drain();assert.match([...s.messages.values()][0].text,/Healer/);assert.match([...s.messages.values()][0].text,/4 posti liberi/);
 }finally{s.close();}
});
test('concurrent first-send update keeps the delivered ID and edits the newer version instead of sending again',async()=>{
 const s=await setup();try{await s.propose();s.onSend(async()=>{s.onSend(null);await s.reserve(1,'healer');});assert.equal((await s.drain()).state,'delivered');let job=await s.job();assert.equal(job.state,'pending');assert.equal(job.version,2);assert.equal(job.delivered_version,1);assert.equal(job.message_id,1);await s.drain();job=await s.job();assert.equal(job.state,'synced');assert.equal(job.delivered_version,2);assert.equal(s.messages.size,1);assert.equal(s.calls.filter(c=>c.method==='sendMessage').length,1);
 }finally{s.close();}
});
test('an older failure cannot block, back off or pause a concurrently updated proposal',async()=>{
 const s=await setup();try{await s.propose();s.setFail(async method=>{if(method==='sendMessage'){s.setFail(null);await s.reserve(1,'healer');return Response.json({ok:false,error_code:403},{status:403});}});assert.equal((await s.drain()).state,'pending');const job=await s.job();assert.equal(job.version,2);assert.equal(job.next_at,0);assert.equal(job.attempts,0);assert.equal((await snapshot(s)).control.paused,0);await s.drain();assert.equal((await s.job()).state,'synced');assert.equal(s.messages.size,1);
 }finally{s.close();}
});
test('stale failure handlers cannot persist errors, pause, rate-limit or reschedule a replacement holder',async()=>{
 const stages=[['failure',sql=>sql.startsWith('UPDATE telegram_outbox SET state=CASE WHEN version='),503],['pause',sql=>sql.startsWith('UPDATE telegram_control SET paused=1'),403],['retry',sql=>sql.startsWith('UPDATE telegram_control SET next_at=MAX'),429]];
 for(const [stage,match,status] of stages)for(const replacement of [false,true]){const s=await setup();try{await s.propose();s.setFail(method=>method==='sendMessage'?Response.json({ok:false,error_code:status,parameters:{retry_after:120}},{status}):null);let newer;beforeSQL(s,match,async()=>{if(replacement)await replaceLease(s);else s.advance(120000);newer=await snapshot(s);});assert.notEqual((await s.drain()).state,'delivered',stage);assert.ok(newer,stage);assert.deepEqual(await snapshot(s),newer,stage);
 }finally{s.close();}}
});
test('expired holder cannot release its lease or apply final pacing after a successful acknowledgement',async()=>{
 const s=await setup();try{await s.propose();let newer;beforeSQL(s,sql=>sql.startsWith('UPDATE telegram_control SET lease_until=0'),async()=>{s.advance(120000);newer=await snapshot(s);});assert.equal((await s.drain()).state,'delivered');assert.deepEqual(await snapshot(s),newer);assert.ok(newer.control.lease_token);assert.equal(newer.job.state,'synced');
 }finally{s.close();}
});
test('one committed proposal, actual seats, idempotent submissions and quiet same-message updates',async()=>{
 for(const kind of ['group','supergroup','channel']){const s=await setup(kind);try{
  const body=s.cmd({dungeon_id:'a'});assert.equal((await s.call('/propose',s.users[0].credential,body)).status,200);await s.call('/propose',s.users[0].credential,body);assert.equal((await s.job()).version,1);
  await Promise.all([s.drain(),s.drain()]);assert.equal(s.messages.size,1);let msg=[...s.messages.values()][0];assert.match(msg.text,/Nessun posto prenotato/);assert.match(msg.text,/5 posti liberi.*1 Tank.*1 Healer.*3 DPS/);assert.match(msg.reply_markup.inline_keyboard[0][0].url,/#calendar\?proposal=[a-f0-9-]+$/);
  assert.equal((await s.reserve(0,'tank')).status,200);assert.equal((await s.reserve(1,'healer')).status,200);await s.drain();msg=[...s.messages.values()][0];assert.match(msg.text,/Character 0 si è prenotato come Tank/);assert.match(msg.text,/3 posti liberi.*3 DPS/);assert.equal(s.messages.size,1);assert.equal(s.calls.filter(c=>c.method==='sendMessage').length,1);assert.equal(s.calls.at(-1).method,'editMessageText');
  await s.reserve(0,'dps');await s.drain();assert.match([...s.messages.values()][0].text,/1 Tank/);
  await s.call('/leave',s.users[0].credential,s.cmd({}));await s.reserve(2,'tank');await s.reserve(3,'dps');await s.reserve(4,'dps');await s.reserve(5,'dps');await s.drain();assert.match([...s.messages.values()][0].text,/al completo/);
  await s.call('/leave',s.users[5].credential,s.cmd({}));await s.drain();assert.match([...s.messages.values()][0].text,/1 posto libero.*1 DPS/);
  await s.call('/change-dungeon',s.users[0].credential,s.cmd({dungeon_id:'b',revision:1}));await s.drain();assert.match([...s.messages.values()][0].text,/The Deadmines/);assert.match([...s.messages.values()][0].text,/Da riconfermare/);await s.reserve(1,'healer',2);await s.drain();assert.doesNotMatch([...s.messages.values()][0].text,/Character 1[^\n]*Da riconfermare/);
  const original=(await s.job()).proposal_id;await s.call('/cancel',s.users[0].credential,s.cmd({revision:2}));await s.drain();assert.match([...s.messages.values()][0].text,/annullata/);await s.propose();assert.notEqual((await s.job()).proposal_id,original);assert.equal((await s.call('/proposals/'+original,s.users[1].credential)).data.status,'cancelled');
 }finally{s.close();}}
});
test('failed or concurrent bookings cannot enqueue uncommitted state; newest version wins',async()=>{
 const s=await setup();try{await s.propose({character_id:'0',role:'tank'});await s.drain();const v=(await s.job()).version;assert.equal((await s.reserve(1,'tank')).status,409);assert.equal((await s.job()).version,v);
  await Promise.all([s.reserve(1,'dps'),s.reserve(2,'dps')]);await s.reserve(3,'dps');const results=await Promise.all([s.reserve(4,'healer'),s.reserve(5,'healer')]);assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
  s.onSend(async()=>{s.onSend(null);await s.call('/leave',s.users[3].credential,s.cmd({}));});await s.drain();assert.equal((await s.job()).state,'pending');await s.drain();assert.equal((await s.job()).state,'synced');assert.match([...s.messages.values()][0].text,/1 posto libero.*1 DPS/);
 }finally{s.close();}
});
test('ambiguous first send and interrupted first send never blindly duplicate a message',async()=>{
 for(const variant of ['timeout','503','crash']){const s=await setup();try{await s.propose();s.setFail(method=>{if(method==='sendMessage'){if(variant==='timeout')throw Error('SECRET must never be retained');return new Response('{}',{status:503});}});
  if(variant==='crash')await s.env.DB.prepare("UPDATE telegram_outbox SET state='sending'").run();await s.drain();assert.equal((await s.job()).state,'ambiguous');await s.reserve(1,'healer');await s.drain(500);assert.equal((await s.job()).state,'ambiguous');assert.equal(s.calls.filter(c=>c.method==='sendMessage').length,variant==='crash'?0:1);assert.doesNotMatch((await s.job()).last_error||'',/SECRET|token|Authorization/);
 }finally{s.close();}}
});
test('a D1 acknowledgement failure after accepted send cannot cause another announcement',async()=>{
 const s=await setup();try{await s.propose();const prepare=s.env.DB.prepare;let fail=true;s.env.DB.prepare=(...args)=>{const statement=prepare(...args);if(args[0].startsWith('UPDATE telegram_outbox SET message_id='))return {bind(...values){const bound=statement.bind(...values);return {...bound,async run(){if(fail){fail=false;throw Error('private database details');}return bound.run();}};}};return statement;};
  assert.equal((await s.drain()).state,'ambiguous');assert.equal(s.messages.size,1);assert.equal((await s.job()).state,'ambiguous');assert.match((await s.job()).last_error,/delivery_unconfirmed/);assert.doesNotMatch((await s.job()).last_error,/private database/);await s.reserve(1,'healer');await s.drain(500);assert.equal(s.calls.filter(c=>c.method==='sendMessage').length,1);
 }finally{s.close();}
});
test('conflicting first-send acknowledgement cannot steal another binding or automatically resend',async()=>{
 const s=await setup();try{await s.propose();const original=(await s.job()).proposal_id,other='b'.repeat(32);
  await s.env.DB.prepare('INSERT INTO proposal_instances VALUES (?,?,?,?,?,?,?,?,?,?)').bind(other,'other-slot','2026-12-22T20:00:00Z','a',s.users[0].id,1,0,1,'now','now').run();
  await s.env.DB.prepare("INSERT INTO telegram_outbox(proposal_id,state,bot_id,chat_id,message_id,delivered_version,updated_at) VALUES (?,'synced',123456,'-100123456',1,1,'now')").bind(other).run();
  const before=await s.env.DB.prepare('SELECT * FROM telegram_outbox WHERE proposal_id=?').bind(other).first();
  assert.equal((await s.drain()).state,'ambiguous');const losing=await s.env.DB.prepare('SELECT * FROM telegram_outbox WHERE proposal_id=?').bind(original).first();assert.equal(losing.message_id,null);assert.equal(losing.delivered_version,0);assert.match(losing.last_error,/message_binding_conflict/);
  assert.deepEqual(await s.env.DB.prepare('SELECT * FROM telegram_outbox WHERE proposal_id=?').bind(other).first(),before);await s.reserve(1,'healer');await s.drain(500);assert.equal(s.calls.filter(c=>c.method==='sendMessage').length,1);assert.equal((await s.env.DB.prepare('SELECT COUNT(*) n FROM telegram_outbox WHERE message_id=1').first()).n,1);
 }finally{s.close();}
});
test('conflicting edit acknowledgement blocks delivery while preserving both existing bindings',async()=>{
 const s=await setup();try{await s.propose();await s.drain();const original=(await s.job()).proposal_id,other='c'.repeat(32);
  await s.env.DB.prepare('INSERT INTO proposal_instances VALUES (?,?,?,?,?,?,?,?,?,?)').bind(other,'other-slot','2026-12-22T20:00:00Z','a',s.users[0].id,1,0,1,'now','now').run();await s.env.DB.prepare("INSERT INTO telegram_outbox(proposal_id,state,bot_id,chat_id,message_id,updated_at) VALUES (?,'synced',123456,'-100123456',2,'now')").bind(other).run();
  await s.reserve(1,'healer');s.setFail(method=>method==='editMessageText'?Response.json({ok:true,result:{message_id:2,chat:{id:-100123456}}}):null);assert.equal((await s.drain()).state,'blocked');const row=await s.env.DB.prepare('SELECT * FROM telegram_outbox WHERE proposal_id=?').bind(original).first();assert.equal(row.message_id,1);assert.match(row.last_error,/message_binding_conflict/);await s.drain(500);assert.equal(s.calls.filter(c=>c.method==='sendMessage').length,1);assert.equal((await s.env.DB.prepare('SELECT message_id FROM telegram_outbox WHERE proposal_id=?').bind(other).first()).message_id,2);
 }finally{s.close();}
});
test('rate limit respects retry_after, edits recover from outage, permissions pause and deleted messages block',async()=>{
 const s=await setup();try{await s.propose();let once=true;s.setFail(method=>{if(method==='sendMessage'&&once){once=false;return Response.json({ok:false,error_code:429,parameters:{retry_after:120}},{status:429});}});await s.drain();assert.equal((await s.job()).state,'pending');let calls=s.calls.length;await s.drain(30);assert.equal(s.calls.length,calls);await s.drain(100);assert.equal((await s.job()).state,'synced');
  await s.reserve(1,'healer');s.setFail(method=>method==='editMessageText'?new Response('{}',{status:503}):null);await s.drain();assert.equal((await s.job()).state,'pending');s.setFail(null);await s.drain(61);assert.equal((await s.job()).state,'synced');assert.equal(s.messages.size,1);
  await s.reserve(2,'dps');s.setFail(method=>method==='editMessageText'?Response.json({ok:false,error_code:403},{status:403}):null);await s.drain();assert.equal((await s.job()).state,'blocked');assert.equal((await s.env.DB.prepare('SELECT paused FROM telegram_control').first()).paused,1);
  await s.env.DB.prepare('UPDATE telegram_control SET paused=0').run();await s.env.DB.prepare("UPDATE telegram_outbox SET state='pending',next_at=0").run();s.setFail(method=>method==='editMessageText'?Response.json({ok:false,error_code:400,description:'message to edit not found'},{status:400}):null);await s.drain();assert.equal((await s.job()).state,'blocked');assert.equal(s.messages.size,1);
 }finally{s.close();}
});
test('disabled integration, cancelled unsent proposals, expiry and retention are honest',async()=>{
 const s=await setup();try{s.env.TELEGRAM_ENABLED='false';await s.propose();assert.equal((await s.job()).state,'disabled');assert.equal((await s.drain()).state,'disabled');assert.equal(s.calls.length,0);s.env.TELEGRAM_ENABLED='true';await s.call('/cancel',s.users[0].credential,s.cmd({revision:1}));await s.drain();assert.equal((await s.job()).state,'suppressed');assert.equal(s.messages.size,0);const id=(await s.job()).proposal_id;assert.equal((await s.call('/proposals/'+id)).status,401);await s.propose();const p=await Telegram.readProposal(s.env,(await s.job()).proposal_id);assert.equal(Telegram.status(p,new Date('2027-01-01')),'expired');await cleanup(s.env,new Date('2027-02-01'));assert.equal((await s.env.DB.prepare('SELECT COUNT(*) n FROM telegram_outbox').first()).n,0);
 }finally{s.close();}
});
test('DST-aware Italian message uses actual confirmed booking state and a stable read-only link',()=>{
 const p={id:'a'.repeat(32),starts_at:'2026-12-22T20:00:00Z',dungeon_id:'a',revision:1,is_current:1,cancelled:0,participants:[{character_id:'1',role:'tank',confirmed_revision:1}]};const result=Telegram.message(p,{members:[{id:'1',name:'Muriz Zone'}]},{dungeons:[{id:'a',name:'Hall of Thanes'}]},undefined,NOW);assert.match(result.text,/22 dicembre 2026, ore 21:00/);assert.match(result.text,/4 posti liberi.*1 Healer.*3 DPS/);assert.doesNotMatch(result.reply_markup.inline_keyboard[0][0].url,/reserve/);
});

test('Telegram proposal links and announcement status retain grace until exact expiry',()=>{
 const p={id:'a'.repeat(32),starts_at:'2026-12-02T22:00:00.000Z',dungeon_id:'a',revision:1,is_current:1,cancelled:0,participants:[]};
 const before=new Date('2026-12-02T22:59:59.999Z'),after=new Date('2026-12-02T23:00:00.000Z');
 assert.equal(Telegram.status(p,before),'active');assert.equal(Telegram.status(p,after),'expired');
 const roster={members:[]},catalog={dungeons:[{id:'a',name:'Hall of Thanes'}]};
 const live=Telegram.message(p,roster,catalog,undefined,before),expired=Telegram.message(p,roster,catalog,undefined,after);
 assert.match(live.text,/5 posti liberi/);assert.doesNotMatch(live.text,/Partenza passata/);
 assert.match(expired.text,/Partenza passata/);assert.ok(live.reply_markup.inline_keyboard[0][0].url.endsWith(p.id));
});

// v1 candidate: only creation and a real explicit withdrawal publish new posts.
const vacancyJob=s=>s.env.DB.prepare('SELECT * FROM telegram_vacancies ORDER BY rowid DESC LIMIT 1').first();
const leave=(s,i,body)=>s.call('/leave',s.users[i].credential,body||s.cmd({}));
async function withdrawn(){const s=await setup('channel');assert.equal((await s.propose()).status,200);await s.reserve(1,'healer');assert.equal((await s.drain()).state,'delivered');assert.equal((await leave(s,1)).status,200);assert.equal((await s.drain()).state,'delivered');return s;}
test('one explicit withdrawal edits the original then posts one role vacancy with the same stable link',async()=>{
const s=await withdrawn();try{
assert.equal(s.calls.filter(c=>c.method==='sendMessage').length,1);const original=await s.job();assert.equal(original.message_id,1);
const attempt=await s.drain();const job=await vacancyJob(s);assert.equal(attempt.state,'delivered',JSON.stringify(job));assert.equal(job.message_id,2);assert.equal(job.state,'synced');
const posts=s.calls.filter(c=>c.method==='sendMessage');assert.equal(posts.length,2);assert.match(posts[1].body.text,/posto Healer per Hall of Thanes/);assert.equal(posts[1].body.reply_markup.inline_keyboard[0][0].url,posts[0].body.reply_markup.inline_keyboard[0][0].url);assert.equal(posts[1].body.allow_paid_broadcast,false);assert.equal((await s.job()).message_id,1);
assert.equal((await leave(s,1)).status,200);await s.drain();await s.drain();assert.equal(s.messages.size,2);
}finally{s.close()}});
test('replayed withdrawal, ordinary joins, role edits and whole-event cancellation cannot emit extra vacancy posts',async()=>{
const s=await setup('channel');try{
await s.propose();await s.reserve(1,'healer');await s.drain();const command=s.cmd({});await leave(s,1,command);await leave(s,1,command);assert.equal((await s.env.DB.prepare('SELECT COUNT(*) AS n FROM telegram_vacancies').first()).n,1);
await s.reserve(2,'healer');await s.drain();assert.equal((await s.drain()).state,'suppressed');await s.reserve(2,'tank');await s.drain();await s.call('/cancel',s.users[0].credential,s.cmd({revision:1}));await s.drain();await s.drain();assert.equal(s.calls.filter(c=>c.method==='sendMessage').length,1);assert.match(s.messages.get(1).text,/annullat/i);
}finally{s.close()}});
test('cancelled, expired, closed and refilled vacancies never post, even when a filled seat later becomes empty',async()=>{
for(const variant of ['cancelled','expired','closed','refilled']){const s=await withdrawn();try{
if(variant==='cancelled')await s.call('/cancel',s.users[0].credential,s.cmd({revision:1}));
if(variant==='expired')await s.drain(8*86400);
if(variant==='closed'){await s.env.DB.prepare('INSERT INTO day_proposals VALUES (?,?,?,?,?)').bind(s.slot,'2026-12-01',null,1,'2026-12-02T00:00:00Z').run(); // fixture inserts a closed historical group
await s.env.DB.prepare('UPDATE telegram_vacancies SET obsolete=1').run();}
if(variant==='refilled'){await s.reserve(2,'healer');await s.reserve(2,'tank');}
await s.drain();await s.drain();assert.equal(s.calls.filter(c=>c.method==='sendMessage').length,1,variant);assert.equal((await vacancyJob(s)).state,'suppressed',variant);
}finally{s.close()}}});
test('vacancy claims fence expiry, changed booking state and replacement lease at database execution time',async()=>{
for(const variant of ['expiry','replacement','refill','proposal']){const s=await withdrawn();try{
beforeSQL(s,sql=>sql.startsWith("UPDATE telegram_vacancies SET state='sending'"),async()=>{
if(variant==='expiry')s.advance(120000);else if(variant==='replacement')await replaceLease(s);else if(variant==='refill')await s.reserve(2,'healer');else await s.call('/change-dungeon',s.users[0].credential,s.cmd({dungeon_id:'b',revision:1}));
});assert.equal((await s.drain()).state,'superseded');assert.equal(s.calls.filter(c=>c.method==='sendMessage').length,1);
}finally{s.close()}}});
test('vacancy first-send ambiguity and lost acknowledgements never automatically send twice',async()=>{
for(const variant of ['timeout','lease','db']){const s=await withdrawn();try{
if(variant==='timeout')s.setFail(method=>{if(method==='sendMessage')throw Error('fixture ambiguous transport');});
if(variant==='lease')s.onSend(()=>s.advance(120000));
if(variant==='db')beforeSQL(s,sql=>sql.startsWith('UPDATE telegram_vacancies SET message_id='),()=>{throw Error('fixture acknowledgement loss');});
assert.equal((await s.drain()).state,variant==='lease'?'lease_lost':'ambiguous');s.setFail(null);s.onSend(null);s.advance(3600000);await s.drain(0);assert.equal((await vacancyJob(s)).state,'ambiguous');assert.equal(s.calls.filter(c=>c.method==='sendMessage').length,2);
}finally{s.close()}}});
test('vacancy retries respect 429, preserve booking success during outage and block cross-category binding conflicts',async()=>{
const s=await withdrawn();try{
s.setFail(method=>method==='sendMessage'?Response.json({ok:false,error_code:429,parameters:{retry_after:120}},{status:429}):null);assert.equal((await s.drain()).state,'pending');const row=await vacancyJob(s);assert.equal(row.attempts,0);assert.ok(row.next_at>=s.clock()+120000);assert.equal((await s.reserve(3,'dps')).status,200);await s.drain(0);s.advance(120000);s.setFail(null);await s.drain(0);assert.equal((await s.drain()).state,'delivered');
const binding=(await vacancyJob(s)).message_id;await assert.rejects(()=>s.env.DB.prepare('UPDATE telegram_outbox SET message_id=?').bind(binding).run(),/UNIQUE/);
}finally{s.close()}});
test('queued historical auction alerts cannot send through the new scheduled runtime',async()=>{
const s=await setup('channel');try{
await s.env.DB.prepare("INSERT INTO accounts VALUES ('a','fixture','subject',?,'Fixture',?,?,NULL)").bind(s.users[0].participant_id||s.users[0].id,NOW.toISOString(),NOW.toISOString()).run();
await s.env.DB.prepare("INSERT INTO auction_watches(id,account_id,item_id,target_copper,operator,created_at,updated_at) VALUES ('w','a',17056,200,'gte',?,?)").bind(NOW.toISOString(),NOW.toISOString()).run();
await s.env.DB.prepare("INSERT INTO auction_alert_outbox(id,watch_id,account_id,item_id,item_name,operator,target_copper,observed_copper,observed_at,state,created_at,updated_at) VALUES ('old','w','a',17056,'Light Feather','gte',200,300,?,'pending',?,?)").bind(NOW.toISOString(),NOW.toISOString(),NOW.toISOString()).run();
let upstream=0;s.env.TEST_AUCTION_FETCH=async()=>{upstream++;throw Error('must not fetch')};const pending=[];const runtime=(await import(process.env.GUILDBASE_WORKER_MODULE||'../backend/worker.mjs')).default;runtime.scheduled({cron:'* * * * *'},s.env,{waitUntil:p=>pending.push(p)});await Promise.all(pending);assert.equal(s.calls.length,0);assert.equal(upstream,0);assert.equal((await s.env.DB.prepare("SELECT state FROM auction_alert_outbox WHERE id='old'").first()).state,'pending');assert.equal(Telegram.drainAuctionAlerts,undefined);
}finally{s.close()}});
