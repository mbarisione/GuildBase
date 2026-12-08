"""Bounded pinned raw-file acquisition. No archives, credentials or runtime access."""
import argparse,hashlib,json,time,urllib.request,urllib.error
from pathlib import Path
PINS={'norgannondb':'d3d144a8b2d32ae7fb6a0390141f35b3aa55d216','eg-link':'2a8e1ca08a230b202298e07fc6be4247e8e27ec8'}
REPOS={'norgannondb':'zmarotrix/NorgannonDB','eg-link':'JIVESCORP/eg-link-output-wowf'}
NORG=['data/info.lua','data/world.lua','data/recipes.lua','data/quests.lua','data/npcs.lua','data/objects.lua','data/items.lua','data/provenance.lua','data/variants.lua','NOTICE.md','LICENSE','SPEC.md']
EG_BUILDS={'1.60.1.70938','1.60.1.70959','1.60.1.71037','1.60.1.71091','1.60.1.71139','1.60.1.71309'}
EG_DATASETS={'trainers','vendors','npcs','creatures','encounters','loot','quest_prerequisites','quests.enUS','creature_details.enUS','object_details.enUS'}
def digest(raw):return hashlib.sha256(raw).hexdigest()
class Acquire:
 def __init__(self,root):
  self.root=root;root.mkdir(parents=True,exist_ok=True);self.path=root/'acquisition.json';self.state=json.loads(self.path.read_text(encoding='utf-8')) if self.path.exists() else {'version':1,'pins':PINS,'started':time.time(),'gets':0,'bytes':0,'entries':{},'status':'in_progress'}
  if self.state['pins']!=PINS:raise ValueError('Different source pins require a separate explicit acquisition run')
  self.last=0
 def save(self):self.path.write_bytes((json.dumps(self.state,sort_keys=True,indent=2)+'\n').encode())
 def get(self,source,path):
  if source not in PINS or '..' in Path(path).parts or path.startswith('/') or path.endswith('.zip'):raise ValueError('Non-allowlisted source/path')
  if source=='norgannondb' and path not in NORG:raise ValueError('Norgannon path not allowed')
  if source=='eg-link' and path not in ['data/index.json','DATASETS.md','LICENSE','README.md'] and not (len(path.split('/'))==4 and path.split('/')[:2]==['data','wowf'] and path.split('/')[2] in EG_BUILDS and path.endswith('.json') and path.rsplit('/',1)[1][:-5] in EG_DATASETS):raise ValueError('EG dataset not allowed')
  key=source+'/'+path;file=self.root/key;entry=self.state['entries'].get(key)
  if entry and file.exists() and digest(file.read_bytes())==entry.get('sha256'):return file
  if self.state['gets']>=150 or self.state['bytes']>=250000000 or time.time()-self.state['started']>1200:raise RuntimeError('Acquisition budget reached; no further GET')
  url='https://raw.githubusercontent.com/'+REPOS[source]+'/'+PINS[source]+'/'+path
  time.sleep(max(0,1-(time.time()-self.state.get('last_request_at',0))));self.state['last_request_at']=time.time();self.state['gets']+=1;self.save()
  request=urllib.request.Request(url,headers={'User-Agent':'MAGAZ-offline-reference/1 (+https://github.com/mbarisione/GuildBase)','Accept':'application/json,text/plain','Accept-Encoding':'identity'})
  try:
   with urllib.request.urlopen(request,timeout=30) as response:
    cap=min(80000000,250000000-self.state['bytes']);parts=[];size=0
    while True:
     part=response.read(min(1024*1024,cap-size+1))
     if not part:break
     size+=len(part);self.state['bytes']+=len(part)
     if size>80000000 or self.state['bytes']>250000000 or time.time()-self.state['started']>1200:raise RuntimeError('Acquisition byte/time budget exceeded')
     parts.append(part)
    raw=b''.join(parts);file.parent.mkdir(parents=True,exist_ok=True);file.write_bytes(raw)
    self.state['entries'][key]={'url':url,'source_version':PINS[source],'status':response.status,'bytes':len(raw),'sha256':digest(raw),'etag':response.headers.get('ETag'),'last_modified':response.headers.get('Last-Modified'),'checked_at':time.time()};self.save();print(json.dumps({'file':key,'bytes':len(raw),'gets':self.state['gets']}),flush=True);return file
  except Exception as error:
   self.state['status']='stopped';self.state['failure']={'key':key,'type':type(error).__name__,'status':getattr(error,'code',None),'retry_after':getattr(error,'headers',{}).get('Retry-After')};self.save();raise
if __name__=='__main__':
 p=argparse.ArgumentParser(description=__doc__);p.add_argument('--cache',type=Path,required=True);p.add_argument('--phase',choices=['metadata','norg','eg'],required=True);p.add_argument('--eg-paths',type=Path);args=p.parse_args();a=Acquire(args.cache)
 if args.phase=='metadata':
  for source,paths in [('norgannondb',['data/info.lua','NOTICE.md','LICENSE','SPEC.md']),('eg-link',['data/index.json','DATASETS.md','LICENSE','README.md'])]:
   for path in paths:a.get(source,path)
 elif args.phase=='norg':
  for path in NORG:a.get('norgannondb',path)
 else:
  for path in (json.loads(args.eg_paths.read_text(encoding='utf-8')) if args.eg_paths else [f'data/wowf/{build}/{dataset}.json' for build in sorted(EG_BUILDS) for dataset in sorted(EG_DATASETS)]):a.get('eg-link',path)
 a.state['status']='cached_'+args.phase;a.save();print(json.dumps({'status':a.state['status'],'gets':a.state['gets'],'bytes':a.state['bytes'],'elapsed_seconds':round(time.time()-a.state['started'],2)}))
