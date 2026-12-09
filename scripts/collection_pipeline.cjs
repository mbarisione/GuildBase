const fs=require('node:fs');
module.exports=async({github,context,core,stage,success=false,requestId=null})=>{
 const target=context.payload.inputs?.target||'production';
 const base=target==='test'?'https://guildbase-telegram-test.personal-migration.workers.dev':'https://guildbase-api.personal-migration.workers.dev';
 async function post(path,body){
  // Finish is idempotent and fenced by request/run identity. A transient OIDC
  // verification failure must not strand an otherwise published collection.
  for(let attempt=0;attempt<2;attempt++){
   const token=await core.getIDToken(base+'/collection');core.setSecret(token);
   const response=await fetch(base+'/collection/pipeline/'+path,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(30000)});
   if(response.ok)return response.json();
   if(path==='finish' && attempt===0 && (response.status===401 || response.status>=500)){
    await new Promise(resolve=>setTimeout(resolve,2000));continue;
   }
   const diagnostic=await response.json().catch(()=>({}));
   // Only the Worker's fixed verification phase is safe to include, never tokens.
   const phase=/\((token|claims|keys|signature)\)/.exec(diagnostic.error||'')?.[1];
   throw Error('Collection '+path+' failed (HTTP '+response.status+(phase?'; '+phase:'')+').');
  }
 }
 if(stage==='claim'){
  const {data:run}=await github.rest.actions.getWorkflowRun({...context.repo,run_id:context.runId});
  const result=await post('claim',{request_id:context.payload.inputs?.request_id||null,created_at:run.created_at});
  core.setOutput('collect',String(result.collect));core.setOutput('request_id',result.job?.request_id||'');
  core.info(result.collect?'Shared collection lease acquired.':'Shared collection already active or published; no duplicate scan.');return result;
 }
 const body={request_id:requestId,success};
 if(success){
  const site=JSON.parse(fs.readFileSync('dist/data/site.json','utf8'));body.observed_at=site.last_success_at;
  if(target==='test'){
   const names=['site.json','dashboard.json'];const dashboard=JSON.parse(fs.readFileSync('dist/data/dashboard.json','utf8'));if(dashboard.craftable_catalog)names.push(dashboard.craftable_catalog.split('/').pop());
   body.snapshots=names.map(name=>({name,body:fs.readFileSync('dist/data/'+name,'utf8')}));
  }
 }
 const result=await post('finish',body);core.info('Shared collection status: '+result.job.state);return result;
};
