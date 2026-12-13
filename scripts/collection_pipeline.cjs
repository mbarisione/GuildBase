const fs=require('node:fs');
module.exports=async({github,context,core,stage,success=false,requestId=null})=>{
 const target=context.payload.inputs?.target||'production';
 const base=target==='test'?'https://guildbase-telegram-test.personal-migration.workers.dev':'https://guildbase-api.personal-migration.workers.dev';
 async function post(path,body){
  // Retry confirmation only: no re-collection or Pages deployment. The same
  // body/request/run identity is retained; only a fresh OIDC token is requested.
  const delays=[2000,5000,10000];
  for(let attempt=0;attempt<=delays.length;attempt++){
   const token=await core.getIDToken(base+'/collection');core.setSecret(token);
   let response;
   try {
    response=await fetch(base+'/collection/pipeline/'+path,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(30000)});
   } catch (_) {
    if(path==='finish' && attempt===0){await new Promise(resolve=>setTimeout(resolve,delays[attempt]));continue;}
    throw Error('Collection '+path+' failed (transport_failed).');
   }
   if(response.ok)return response.json();
   const diagnostic=await response.json().catch(()=>({}));
   const safeCodes=['pages_stale','pages_fetch_failed','pages_unavailable','pages_invalid','persistence_failed'];
   const code=safeCodes.includes(diagnostic.code)?diagnostic.code:null;
   const phase=/\((token|claims|keys|signature)\)/.exec(diagnostic.error||'')?.[1];
   const transient=code==='pages_stale'||code==='pages_fetch_failed'||(response.status===401 && attempt===0);
   if(path==='finish' && response.status!==409 && transient && attempt<delays.length){
    core.info('Collection finish confirmation pending ('+(code||'identity_verification')+'); bounded retry '+(attempt+1)+'.');
    await new Promise(resolve=>setTimeout(resolve,delays[attempt]));continue;
   }
   throw Error('Collection '+path+' failed (HTTP '+response.status+(code?'; '+code:'')+(phase?'; '+phase:'')+').');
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
