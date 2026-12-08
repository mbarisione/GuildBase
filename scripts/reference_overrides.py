"""Apply bounded factual verification overlays, failing closed on source drift."""
import copy,hashlib,json

def load(path):
 raw=path.read_bytes().replace(b'\r\n',b'\n');data=json.loads(raw);assert data['version']==1
 return data,{'sha256':hashlib.sha256(raw).hexdigest(),'hash_format':'UTF-8 LF; archive hashes remain raw-byte SHA-256','checked_at':data['checked_at'],'sources':data['sources'],'redistribution':data['redistribution']}

def recipes(rows,overlay):
 lookup={r['id']:r for r in rows}
 for fix in overlay.get('recipes',[]):
  row=lookup[fix['id']]
  for key,expected in fix['expected'].items():
   actual=sorted([m['id'],m['quantity']] for m in row['materials']) if key=='materials' else row.get(key)
   assert actual==expected,('Verified recipe source drift',fix['id'],key)
  fields=fix['fields'];assert set(fields)<= {'learn_skill','learning_status','orange','yellow','green','grey','model_start','learning','verification_sources'}
  assert 1<=fields['learn_skill']<=fields['model_start']<=fields['yellow']<=fields['green']<fields['grey']
  assert row['planner_eligible'] and row['yield']>0 and row['mapping'] in ['derived_exact','explicit_reference']
  row.update(copy.deepcopy(fields));row['verification_note']=fix['reason']

def dungeons(records,npcs,overlay):
 for value in overlay.get('dungeons',[]):
  old=records.get(value['id'])
  # This supplement fills an absent partition; future upstream content must be reviewed.
  assert old is None,('New upstream dungeon data needs reconciliation',value['id'])
  records[value['id']]=copy.deepcopy(value)
 for key,value in overlay.get('npcs',{}).items():
  old=npcs.get(key,{})
  assert not old.get('name') or old['name']==value['name'],('NPC identity drift',key)
  npcs[key]={**old,**copy.deepcopy(value)}
