import {test} from 'node:test';
import assert from 'node:assert/strict';
import {localDB} from '../backend/local-db.mjs';
import {agendaDays} from '../backend/calendar.mjs';
import Telegram from '../backend/telegram.mjs';
const {handle}=await import(process.env.GUILDBASE_WORKER_MODULE||'../backend/worker.mjs');
async function setup(){
 const now=new Date('2026-12-05T20:00:00Z');
 const env={DB:localDB(),LEGACY_AUTH_ENABLED:'true',ORGANIZER_KEY:'fixture-only-123456789012345678901234567890',TEST_ROSTER:{members:[{id:'a'},{id:'b'}]},TEST_CATALOG:{dungeons:[{id:'d',party_size:5},{id:'e',party_size:5}]}};
 const call=async(path,body,credential,at=now)=>{const r=await handle(new Request('https://fixture.invalid'+path,{method:body?'POST':'GET',headers:{...(credential?{Authorization:'Bearer '+credential}:{}),'Content-Type':'application/json'},...(body?{body:JSON.stringify({request_id:crypto.randomUUID(),...body})}:{})}),env,at);return {status:r.status,...await r.json()}};
 const a=await call('/admin/participants',{nickname:'A',character_ids:['a']},env.ORGANIZER_KEY),b=await call('/admin/participants',{nickname:'B',character_ids:['b']},env.ORGANIZER_KEY);
 return {env,now,call,a,b};
}
test('seven Rome dates use local midnight across both DST changes',()=>{
 for(const [stamp,hours] of [['2026-03-28T23:30:00Z',23],['2026-10-24T22:30:00Z',25]]){
 const days=agendaDays(new Date(stamp));assert.equal(days.length,7);assert.equal((Date.parse(days[0].expires_at)-Date.parse(days[0].starts_at))/3600000,hours);
 }
});
test('three concurrent proposals, fourth rejected; cancellation releases capacity; retries stable',async()=>{
 const s=await setup();try{
 const body={date:'2026-12-05',dungeon_id:'d'};
 const results=await Promise.all(Array.from({length:4},()=>s.call('/propose',body,s.a.credential)));assert.deepEqual(results.map(r=>r.status).sort(),[200,200,200,409]);
 let agenda=await s.call('/agenda');const g=agenda.groups[0];assert.equal(g.slot,g.proposal_id);assert.equal(g.suggested_time,null);
 assert.equal((await s.call('/cancel',{proposal_id:g.proposal_id,revision:1},s.a.credential)).status,200);
 const command={...body,request_id:crypto.randomUUID()};assert.equal((await s.call('/propose',command,s.a.credential)).status,200);assert.equal((await s.call('/propose',command,s.a.credential)).status,200);
 agenda=await s.call('/agenda');assert.equal(agenda.groups.filter(g=>!g.cancelled).length,3);assert.equal(agenda.groups.length,4);
 }finally{s.env.DB.close()}
});
test('suggested time does not expire; close/reopen same ID; midnight rejects joins; reconfirmation retained',async()=>{
 const s=await setup();try{
 const made=await s.call('/propose',{date:'2026-12-05',dungeon_id:'d',suggested_time:'10:00'},s.a.credential),g=made.groups[0],base={proposal_id:g.proposal_id,revision:1};
 assert.equal((await s.call('/reserve',{...base,character_id:'b',role:'healer'},s.b.credential)).status,200);
 assert.equal((await s.call('/enrollment',{...base,closed:true},s.a.credential)).status,200);
 assert.equal((await s.call('/reserve',{...base,character_id:'a',role:'tank'},s.a.credential)).status,409);
 assert.equal((await s.call('/enrollment',{...base,closed:false},s.a.credential)).status,200);
 assert.equal((await s.call('/suggested-time',{...base,suggested_time:null},s.a.credential)).status,200);
 const changed=await s.call('/change-dungeon',{...base,dungeon_id:'e'},s.a.credential);assert.equal(changed.groups[0].participants[0].confirmed_revision,1);assert.equal(changed.groups[0].revision,2);
 const p=await Telegram.readProposal(s.env,g.proposal_id);assert.equal(p.id,g.proposal_id);assert.equal(Telegram.status(p,s.now),'active');
 assert.equal((await s.call('/reserve',{...base,revision:2,character_id:'a',role:'tank'},s.a.credential,new Date('2026-12-05T23:00:00Z'))).status,409);
 assert.equal(Telegram.status(p,new Date('2026-12-05T23:00:00Z')),'expired');
 }finally{s.env.DB.close()}
});

test('legacy live groups and closed groups count toward daily cap; links stay active after suggested time',async()=>{
 const s=await setup();try{
 assert.equal((await s.call('/propose',{slot:'2026-12-05/23:00',dungeon_id:'d'},s.a.credential)).status,200);
 const a=await s.call('/propose',{date:'2026-12-05',dungeon_id:'d'},s.a.credential);const group=a.groups.find(g=>g.departure_day);
 assert.equal((await s.call('/enrollment',{proposal_id:group.proposal_id,closed:true,revision:1},s.a.credential)).status,200);
 assert.equal((await s.call('/propose',{date:'2026-12-05',dungeon_id:'d'},s.b.credential)).status,200);
 assert.equal((await s.call('/propose',{date:'2026-12-05',dungeon_id:'d'},s.b.credential)).status,409);
 assert.equal((await s.call('/proposals/'+group.proposal_id,null,s.b.credential)).status,'active');
 }finally{s.env.DB.close()}
});

test('owner proposal edit is atomic, isolated and reconfirmable; time-only saves keep confirmations',async()=>{
const s=await setup();try{
const made=await s.call('/propose',{date:'2026-12-05',dungeon_id:'d',suggested_time:'21:00',character_id:'a',role:'tank'},s.a.credential),g=made.groups[0];await s.call('/propose',{date:'2026-12-05',dungeon_id:'d',suggested_time:'21:00'},s.a.credential);
await s.call('/reserve',{proposal_id:g.proposal_id,character_id:'b',role:'healer',revision:1},s.b.credential);
const command={request_id:crypto.randomUUID(),proposal_id:g.proposal_id,revision:1,dungeon_id:'e',suggested_time:'22:30',expected_time:'21:00'};
assert.equal((await s.call('/edit-proposal',command,s.b.credential)).status,409);
assert.equal((await s.call('/edit-proposal',command,s.a.credential)).status,200);assert.equal((await s.call('/edit-proposal',command,s.a.credential)).status,200);
let agenda=await s.call('/agenda'),changed=agenda.groups.find(r=>r.proposal_id===g.proposal_id),parallel=agenda.groups.find(r=>r.proposal_id!==g.proposal_id);assert.equal(changed.dungeon_id,'e');assert.equal(changed.suggested_time,'22:30');assert.equal(changed.revision,2);assert.ok(changed.participants.every(p=>p.confirmed_revision===1));assert.equal(parallel.dungeon_id,'d');assert.equal(parallel.suggested_time,'21:00');assert.equal(parallel.participants.length,0);
assert.equal((await s.call('/reserve',{proposal_id:g.proposal_id,character_id:'b',role:'healer',revision:2},s.b.credential)).status,200);
assert.equal((await s.call('/edit-proposal',{...command,request_id:crypto.randomUUID(),revision:2,expected_time:'22:30',suggested_time:'23:00'},s.a.credential)).status,200);
assert.equal((await s.call('/edit-proposal',{...command,request_id:crypto.randomUUID(),revision:2,expected_time:'22:30',suggested_time:'20:00'},s.a.credential)).status,409);
changed=(await s.call('/agenda')).groups.find(r=>r.proposal_id===g.proposal_id);assert.equal(changed.revision,2);assert.equal(changed.participants.find(p=>p.character_id==='b').confirmed_revision,2);assert.equal(changed.suggested_time,'23:00');
assert.equal((await s.call('/reserve',{proposal_id:g.proposal_id,character_id:'b',role:'healer',revision:2,dungeon_id:'d'},s.b.credential)).status,400);
assert.equal((await s.env.DB.prepare('SELECT COUNT(*) AS n FROM proposal_instances').first()).n,2);
}finally{s.env.DB.close()}});
