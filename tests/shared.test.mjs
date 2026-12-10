import {test} from 'node:test';
import assert from 'node:assert/strict';
const {handle,cleanup}=await import(process.env.GUILDBASE_WORKER_MODULE||'../backend/src/testing/legacy/worker.ts');
import {localDB} from '../backend/src/testing/legacy/values.ts';
import {agendaSlots,romeStart} from '../backend/src/testing/legacy/values.ts';
import {seedAccount} from './support/session.mjs';
const NOW=new Date('2026-11-30T16:00:00Z'),HOST='http://127.0.0.1:8080';
async function setup(){
 const env={DB:localDB(),ALLOWED_ORIGINS:HOST,TEST_ROSTER:{members:Array.from({length:8},(_,i)=>({id:String(i)})).concat({id:'alt0'})},TEST_CATALOG:{dungeons:[{id:'a',party_size:5},{id:'b',party_size:5}]}};
 async function call(path,user,body,now=NOW){const response=await handle(new Request(HOST+path,{method:body?'POST':'GET',headers:{...(user?user.headers(HOST,body?'POST':'GET'):{Origin:HOST}),'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})}),env,now);return {status:response.status,data:await response.json()};}
 const users=[];for(let i=0;i<8;i++)users.push(await seedAccount(env.DB,{id:'fixture-'+i,nickname:'Fixture '+i,characterIds:i===0?['0','alt0']:[String(i)],now:NOW}));
 const slot=agendaSlots(NOW)[0].slot;
 const cmd=body=>({request_id:crypto.randomUUID(),...body});
 const propose=(i=0,extra={})=>call('/propose',users[i],cmd({slot,dungeon_id:'a',...extra}));
 const reserve=(i,role,extra={})=>call('/reserve',users[i],cmd({slot,character_id:String(i),role,revision:1,...extra}));
 return {env,call,users,slot,cmd,propose,reserve};
}
test('14 daily Rome slots replace each expired departure with its counterpart seven local days later',()=>{
 for(const boundary of ['2026-12-02T21:00:00Z','2026-12-02T23:00:00Z','2026-03-28T23:00:00Z','2026-10-24T22:00:00Z']){
  const at=new Date(boundary),before=agendaSlots(new Date(at-1)),after=agendaSlots(at);
  assert.equal(before.length,14);assert.equal(after.length,14);
  assert.equal(new Set(after.map(s=>s.slot)).size,14);
  assert.equal(Date.parse(before[0].starts_at)+3600000,+at);
  assert.deepEqual(after.slice(0,13),before.slice(1));
  const date=new Date(before[0].slot.slice(0,10)+'T00:00:00Z');date.setUTCDate(date.getUTCDate()+7);
  assert.equal(after[13].slot,date.toISOString().slice(0,10)+before[0].slot.slice(10));
 }
 assert.equal(romeStart('2026-03-29',21),'2026-03-29T19:00:00.000Z');
 assert.equal(romeStart('2026-10-25',23),'2026-10-25T22:00:00.000Z');
 for(const stamp of ['2026-03-28T20:30:00Z','2026-10-24T19:30:00Z']){
  const slots=agendaSlots(new Date(stamp));assert.equal(slots.length,14);
  assert.ok(slots.every(s=>Date.parse(s.expires_at)>Date.parse(stamp)));
  assert.equal(new Set(slots.map(s=>new Date(s.slot.slice(0,10)).getUTCDay())).size,7);
 }
});

test('Wednesday proposal joins during grace, respects capacity and expires at the exact shared boundary',async()=>{
 const s=await setup();try{
  const slot='2026-12-02/23:00',at=new Date('2026-12-02T12:00:00Z');
  const created=await s.call('/propose',s.users[0],s.cmd({slot,dungeon_id:'a',character_id:'0',role:'tank'}),at);
  assert.equal(created.status,200);const id=created.data.groups.find(g=>g.slot===slot).proposal_id;
  const grace=new Date('2026-12-02T22:59:59.999Z'),expiry=new Date('2026-12-02T23:00:00Z');
  assert.equal((await s.call('/proposals/'+id,s.users[1],null,grace)).data.status,'active');
  const reserve=i=>s.cmd({slot,character_id:String(i),role:'healer',revision:1});
  assert.equal((await s.call('/reserve',s.users[1],reserve(1),grace)).status,200);
  assert.equal((await s.call('/reserve',s.users[2],reserve(2),grace)).status,409);
  assert.equal((await s.call('/reserve',s.users[2],s.cmd({slot,character_id:'2',role:'dps',revision:1}),expiry)).status,409);
  assert.equal((await s.call('/proposals/'+id,s.users[1],null,expiry)).data.status,'expired');
  const before=(await s.call('/agenda',null,null,grace)).data,after=(await s.call('/agenda',null,null,expiry)).data;
  assert.ok(before.slots.some(s=>s.slot===slot));assert.ok(!after.slots.some(s=>s.slot===slot));
  assert.ok(after.slots.some(s=>s.slot==='2026-12-09/23:00'));assert.equal(after.groups.find(g=>g.slot===slot).participants.length,2);
  assert.equal((await s.call('/propose',s.users[2],s.cmd({slot:'2026-12-02/21:00',dungeon_id:'a'}),new Date('2026-12-02T20:30:00Z'))).status,400);
 }finally{s.env.DB.close()}
});

test('two competing proposals create only one group and atomic optional reservation',async()=>{
 const s=await setup();try{const results=await Promise.all([s.propose(0,{character_id:'0',role:'tank'}),s.propose(1,{character_id:'1',role:'tank'})]);assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);const snapshot=await s.call('/agenda');assert.equal(snapshot.data.groups.length,1);assert.equal(snapshot.data.groups[0].participants.length,1);}finally{s.env.DB.close()}
});
test('two participants competing for last DPS place cannot overbook',async()=>{
 const s=await setup();try{await s.propose();await s.reserve(0,'dps');await s.reserve(1,'dps');const results=await Promise.all([s.reserve(2,'dps'),s.reserve(3,'dps')]);assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);const group=(await s.call('/agenda')).data.groups[0];assert.equal(group.participants.length,3);assert.equal(group.participants.every(p=>p.role==='dps'),true);}finally{s.env.DB.close()}
});
test('simultaneous duplicate submission is idempotent, including across devices',async()=>{
 const s=await setup();try{await s.propose();const body=s.cmd({slot:s.slot,character_id:'0',role:'tank',revision:1});const results=await Promise.all([s.call('/reserve',s.users[0],body),s.call('/reserve',s.users[0],body)]);assert.equal(results.every(r=>r.status===200),true);assert.equal((await s.call('/agenda')).data.groups[0].participants.length,1);assert.equal((await s.call('/reserve',s.users[0],{...body,role:'dps'})).status,409);assert.equal((await s.call('/me',s.users[0])).data.id,s.users[0].id);}finally{s.env.DB.close()}
});
test('one participant cannot occupy multiple places through alts; role change is atomic',async()=>{
 const s=await setup();try{await s.propose();await s.reserve(0,'tank');await s.reserve(1,'healer');const failed=await s.reserve(0,'healer',{character_id:'alt0'});assert.equal(failed.status,409);let group=(await s.call('/agenda')).data.groups[0];assert.equal(group.participants.find(p=>p.participant_id===s.users[0].id).role,'tank');assert.equal((await s.reserve(0,'dps',{character_id:'alt0'})).status,200);group=(await s.call('/agenda')).data.groups[0];assert.equal(group.participants.length,2);assert.equal(group.participants.find(p=>p.participant_id===s.users[0].id).character_id,'alt0');assert.equal((await s.call('/leave',s.users[0],s.cmd({slot:s.slot}))).status,200);assert.equal((await s.call('/agenda')).data.groups[0].participants.length,1);}finally{s.env.DB.close()}
});
test('dungeon change invalidates confirmations and stale client revisions cannot join',async()=>{
 const s=await setup();try{await s.propose();await s.reserve(1,'healer');const changed=await s.call('/change-dungeon',s.users[0],s.cmd({slot:s.slot,dungeon_id:'b',revision:1}));assert.equal(changed.status,200);const group=changed.data.groups[0];assert.equal(group.revision,2);assert.equal(group.participants[0].confirmed_revision,1);assert.equal((await s.reserve(2,'dps')).status,409);assert.equal((await s.reserve(1,'healer',{revision:2})).status,200);assert.equal((await s.call('/agenda')).data.groups[0].participants[0].confirmed_revision,2);}finally{s.env.DB.close()}
});
test('only creator cancels; cancelled slot can be proposed again',async()=>{
 const s=await setup();try{await s.propose();await s.reserve(1,'healer');assert.equal((await s.call('/cancel',s.users[1],s.cmd({slot:s.slot,revision:1}))).status,409);assert.equal((await s.call('/cancel',s.users[0],s.cmd({slot:s.slot,revision:1}))).status,200);assert.equal((await s.call('/agenda')).data.groups[0].participants.length,0);assert.equal((await s.propose(2)).status,200);assert.equal((await s.call('/agenda')).data.groups[0].creator_id,s.users[2].id);}finally{s.env.DB.close()}
});
test('past events are read-only and expired records are actually deleted',async()=>{
 const s=await setup();try{await s.propose();const later=new Date('2026-12-02T12:00:00Z');assert.equal((await s.call('/reserve',s.users[1],s.cmd({slot:s.slot,character_id:'1',role:'healer',revision:1}),later)).status,409);assert.equal((await s.call('/agenda',null,null,later)).data.groups.length,1);await cleanup(s.env,new Date('2027-01-03T00:00:00Z'));assert.equal((await s.env.DB.prepare('SELECT COUNT(*) n FROM groups').first()).n,0);}finally{s.env.DB.close()}
});
test('manual completion confirmations are shared and correctable, never automatic',async()=>{
 const s=await setup();try{const body=s.cmd({character_id:'0',dungeon_id:'a',completed:true});assert.equal((await s.call('/completion',s.users[0],body)).status,200);await s.call('/completion',s.users[0],body);assert.equal((await s.call('/agenda')).data.manual_completions.length,1);assert.equal((await s.call('/completion',s.users[1],s.cmd({character_id:'0',dungeon_id:'a',completed:false}))).status,403);await s.call('/completion',s.users[0],s.cmd({character_id:'0',dungeon_id:'a',completed:false}));assert.equal((await s.call('/agenda')).data.manual_completions.length,0);}finally{s.env.DB.close()}
});

test('explicit negative corrections persist and automatic mode removes the override safely',async()=>{
 const s=await setup();try{
  const command=value=>s.cmd({character_id:'0',dungeon_id:'a',completed:value});
  await s.call('/completion',s.users[0],command(true));
  let r=await s.call('/completion',s.users[0],command(false));assert.equal(r.status,200);assert.equal(r.data.manual_completions.length,0);assert.equal(r.data.completion_overrides.length,1);
  r=await s.call('/agenda');assert.equal(r.data.completion_overrides.length,1);
  assert.equal((await s.call('/completion',s.users[1],command(null))).status,403);
  r=await s.call('/completion',s.users[0],command(null));assert.equal(r.status,200);assert.equal(r.data.completion_overrides.length,0);
  await s.call('/completion',s.users[0],command(false));r=await s.call('/completion',s.users[0],command(true));assert.equal(r.data.manual_completions.length,1);assert.equal(r.data.completion_overrides.length,0);
 }finally{s.env.DB.close()}
});
test('session credentials stay private and an organizer account can correct reservations',async()=>{
 const s=await setup();try{await s.propose();await s.reserve(1,'healer');const snapshot=await s.call('/agenda');assert.equal(JSON.stringify(snapshot.data).includes(s.users[1].token),false);assert.equal(JSON.stringify(snapshot.data).includes(s.users[1].csrf),false);
  s.env.ORGANIZERS_ENABLED='true';const organizer=await seedAccount(s.env.DB,{id:'fixture-organizer',nickname:'Fixture organizer',now:NOW,organizer:true});
  assert.equal((await s.call('/admin/correct',s.users[1],s.cmd({slot:s.slot,participant_id:s.users[1].id}))).status,403);
  assert.equal((await s.call('/admin/correct',organizer,s.cmd({slot:s.slot,participant_id:s.users[1].id}))).status,200);assert.equal((await s.call('/agenda')).data.groups[0].participants.length,0);}finally{s.env.DB.close()}
});
test('local preferences do not grant ownership; CORS and backend failure are explicit',async()=>{
 const s=await setup();try{await s.propose();assert.equal((await s.reserve(1,'dps',{character_id:'0'})).status,403);const no=await handle(new Request(HOST+'/agenda',{headers:{Origin:'https://untrusted.example'}}),s.env,NOW);assert.equal(no.status,403);const unavailable=await handle(new Request(HOST+'/agenda'),{},NOW);assert.equal(unavailable.status,503);}finally{s.env.DB.close()}
});

test('legacy invite and organizer-key login is gone; removed admin writes fall through to not found',async()=>{
 const s=await setup();try{
  s.env.ORGANIZER_KEY='fixture-organizer-key-not-for-production-000';s.env.ORGANIZERS_ENABLED='true';
  const bearer={Origin:HOST,Authorization:'Bearer '+s.env.ORGANIZER_KEY,'Content-Type':'application/json'};
  const legacy=await handle(new Request(HOST+'/admin/participants',{headers:bearer}),s.env,NOW);assert.equal(legacy.status,401);assert.equal((await legacy.json()).error,'Accedi con Battle.net per continuare.');
  assert.equal((await handle(new Request(HOST+'/me',{headers:bearer}),{...s.env,LEGACY_AUTH_ENABLED:'true'},NOW)).status,401);
  const page=await handle(new Request(HOST+'/organizer'),s.env,NOW);assert.equal(page.status,303);assert.equal(new URL(page.headers.get('Location')).pathname+new URL(page.headers.get('Location')).hash,'/app/#account');
  const organizer=await seedAccount(s.env.DB,{id:'fixture-organizer',nickname:'Fixture organizer',now:NOW,organizer:true});
  assert.equal((await s.call('/admin/participants',organizer)).status,200);assert.equal((await s.call('/admin/roster',organizer)).status,200);
  for(const path of ['/admin/participants','/admin/rotate','/admin/characters','/admin/revoke']){const r=await s.call(path,organizer,s.cmd({nickname:'Nuovo',character_ids:[],participant_id:s.users[1].id}));assert.equal(r.status,404,path);assert.equal(r.data.error,'Operazione non trovata.');}
  assert.equal((await s.call('/admin/participants',s.users[1])).status,403);
 }finally{s.env.DB.close()}
});

test('isolated snapshot assets are used only on the explicit test environment',async()=>{
 let calls=[];const assets={fetch:async request=>{calls.push(new URL(request.url).pathname);return Response.json({craftables:[{name:'Actual snapshot'}]});}};
 const env={GUILDBASE_ENV:'test',ISOLATED_GAME_DATA:'true',ASSETS:assets,TEST_GAME_FETCH:async()=>{throw Error('Must not fetch production');}};
 const response=await handle(new Request('https://test.workers.dev/app/data/site.json'),env,NOW);
 assert.equal(response.status,200);assert.equal((await response.json()).craftables[0].name,'Actual snapshot');assert.deepEqual(calls,['/data/site.json']);
 calls=[];const production={...env,GUILDBASE_ENV:'production',TEST_GAME_FETCH:async()=>Response.json({craftables:[]})};
 assert.deepEqual((await (await handle(new Request('https://test.workers.dev/app/data/site.json'),production,NOW)).json()).craftables,[]);
 assert.deepEqual(calls,[]);
});
