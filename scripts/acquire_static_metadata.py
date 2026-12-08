"""Acquire only the approved checksummed supplemental files. No retries or credentials."""
import argparse,hashlib,json,time,urllib.request
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
def acquire(root,plan):
 root.mkdir(parents=True,exist_ok=True);p=root/'acquisition.json';state=json.loads(p.read_text(encoding='utf-8')) if p.exists() else {'started':time.time(),'gets':0,'bytes':0,'entries':{}}
 for key,source in plan['sources'].items():
  file=root/key
  if file.exists() and hashlib.sha256(file.read_bytes()).hexdigest()==source['sha256']:continue
  cap=plan['limits']
  if state['gets']>=cap['gets'] or state['bytes']+source['bytes']>cap['bytes'] or source['bytes']>cap['file_bytes'] or time.time()-state['started']>cap['seconds']:raise RuntimeError('Acquisition budget reached')
  if '..' in Path(key).parts or key.lower().endswith('.zip'):raise ValueError('Unsafe acquisition path')
  time.sleep(max(0,cap['minimum_interval_seconds']-(time.time()-state.get('last',0))));state['gets']+=1;state['last']=time.time();p.write_text(json.dumps(state),encoding='utf-8')
  with urllib.request.urlopen(urllib.request.Request(source['url'],headers={'User-Agent':'MAGAZ-offline-reference/1','Accept-Encoding':'identity'}),timeout=30) as response:
   data=response.read(min(cap['file_bytes'],cap['bytes']-state['bytes'])+1);state['bytes']+=len(data);p.write_text(json.dumps(state),encoding='utf-8')
   if len(data)!=source['bytes'] or hashlib.sha256(data).hexdigest()!=source['sha256']:raise ValueError('Source version/checksum changed; explicit review required')
   file.parent.mkdir(parents=True,exist_ok=True);file.write_bytes(data);state['entries'][key]=source;p.write_text(json.dumps(state,indent=2),encoding='utf-8')
 return {'gets':state['gets'],'bytes':state['bytes']}
if __name__=='__main__':
 p=argparse.ArgumentParser(description=__doc__);p.add_argument('--cache',type=Path,required=True);a=p.parse_args();print(json.dumps(acquire(a.cache,json.loads((ROOT/'reference/static-source-plan.json').read_text(encoding='utf-8')))))
