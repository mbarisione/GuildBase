"""Bounded offline joins for the gaps recorded at53c259d. No network or ownership inference."""
import argparse,copy,hashlib,json,re,zipfile,subprocess,xml.etree.ElementTree as ET
from pathlib import Path
from archive_lua import packed,table
from reference_lua import Reader,walk
ROOT=Path(__file__).resolve().parents[1]
def read(p):return json.loads(Path(p).read_text(encoding='utf-8'))
def write(p,v):Path(p).write_bytes((json.dumps(v,ensure_ascii=False,sort_keys=True,separators=(',',':'))+'\n').encode('utf-8'))
def valid_icon(v):return isinstance(v,str) and re.fullmatch(r'[a-z0-9_]+',v) and 'questionmark' not in v and 'placeholder' not in v
def spelling(v):return re.sub(r'[^a-z0-9]','',v.casefold())
def compatible_name(a,b):
 return spelling(a)==spelling(b) or spelling(re.sub(r"'s\b",'',a))==spelling(re.sub(r"'s\b",'',b)) or spelling(a).rstrip('s')==spelling(b).rstrip('s')
def run(cache=ROOT/'artifacts/static-completion',snapshot=ROOT/'dist/data/site.json'):
 base=ROOT/'reference';archive=base/'archive';items=read(archive/'items.json');public=read(base/'items.json');native=read(archive/'recipes.json');npcs=read(archive/'npcs.json');audit=[]
 wow={}
 for file in ['wowsims-db.json','wowsims-leftover_db.json']:
  data=read(cache/file)
  for key in ['items','itemIcons']:
   for row in data.get(key,[]):
    if type(row.get('id')) is not int:continue
    old=wow.setdefault(row['id'],{})
    for field in ['name','icon']:
     if row.get(field) and not old.get(field):old[field]=row[field]
 classic={r['itemId']:r for r in read(cache/'classic-items.json') if type(r.get('itemId')) is int};pins=read(archive/'static-supplement.json')['pins']
 # Join the icon field by typed item ID. A differing display name is retained separately.
 for id,item in items.items():
  iid=int(id)
  if item.get('icon'):continue
  preferred=wow.get(iid,{});fallback=classic.get(iid,{})
  if valid_icon(preferred.get('icon')):
   origin='wowsims-forever:'+pins['wowsimsforever'];row=preferred;status='forever_verified';proof='typed Forever item ID; display-name disagreement is independent'
  elif valid_icon(fallback.get('icon')) and compatible_name(fallback['name'],item.get('name') or ''):
   origin='classic-items:'+pins['classicitems'];row=fallback;status='classic_inherited';proof='typed item ID and compatible English spelling; field-level fallback'
  else:continue
  item['icon']={'name':row['icon'],'url':'https://render.worldofwarcraft.com/classic-us/icons/56/'+row['icon']+'.jpg','evidence':{'source':origin,'status':status,'join':proof},'artwork':'Blizzard Entertainment'}
  audit.append({'type':'item','id':iid,'field':'icon','cause':'field_join','proof':proof,'source_name':row.get('name'),'retained_name':item.get('name')})
 def item_projection(iid):return {k:v for k,v in items.get(str(iid),{}).items() if k in ['id','name','icon','url','evidence','field_evidence']}
 # Snapshot-known items may have no static recipe definition; they still need an item entry.
 snapshot_data=read(snapshot);snapshot_ids={i for r in snapshot_data.get('craftables',[]) for i in [r.get('crafted_item',{}).get('id')]+[m.get('item_id') for m in r.get('reagents',[])] if type(i) is int}
 for iid in snapshot_ids|{int(i) for i in public}:
  if str(iid) in items:
   if str(iid) not in public:audit.append({'type':'item','id':iid,'field':'item_registry','cause':'generated_asset','proof':'snapshot uses item ID omitted by the recipe-only registry'})
   public[str(iid)]=item_projection(iid)
 rawbase=ROOT/'artifacts/reference-archive/norgannondb/data';rawnpc=packed((rawbase/'npcs.lua').read_text(encoding='utf-8'));zones=table((rawbase/'world.lua').read_text(encoding='utf-8'),'zones');zone_fixes={}
 for id,n in npcs.items():
  original=rawnpc.get(int(id),{});area=original.get('zone');zone=zones.get(area,{}).get('name')
  if zone and not any(l.get('zone') for l in n.get('locations',[])):
   location={'frame':'area','map_id':area,'zone':zone,'x':None,'y':None,'evidence':{'source':'norgannondb:data/npcs.lua+world.lua','status':'classic_inherited','scope':'named area; coordinates unknown'}}
   n.setdefault('locations',[]).append(location);zone_fixes[int(id)]=location
   audit.append({'type':'npc','id':int(id),'field':'zone','cause':'import','proof':'explicit AreaTable zone independent of unavailable spawn coordinates','area_id':area})
 def provider(id):
  n=npcs.get(str(id),{});location=next((x for x in reversed(n.get('locations',[])) if x.get('zone')),None)
  return {'id':id,'name':n.get('name'),'zone':location.get('zone') if location else None,'coordinates':{'x':location['x'],'y':location['y']} if location and isinstance(location.get('x'),(int,float)) and isinstance(location.get('y'),(int,float)) else None,'location':location}
 # Inspect typed cached ATT NPC/recipe nesting, rejecting unobtainable/removed blocks.
 missing=json.loads(subprocess.check_output(['git','show','53c259d:docs/static-metadata-gaps.json'],cwd=ROOT).decode('utf-8'))['gaps'];targets={g['spell_id'] for g in missing if g['type']=='recipe' and g['field']=='method'};relationships={};blocked=[]
 with zipfile.ZipFile(ROOT/'artifacts/reference-import/allthethings.zip') as z:
  for file in z.namelist():
   if not file.endswith('.lua') or '/Camelot/Categories/' not in file:continue
   text=z.read(file).decode('utf-8');starts=list(re.finditer(r'\b[nq]\(\s*\d+\s*,',text));positions={}
   for sid in targets:
    for match in re.finditer(r'\br\(\s*'+str(sid)+r'\s*,',text):
     for m in reversed(starts):
      if m.start()<match.start():positions[m.start()]=True;break
   for start in positions:
    node=Reader(text[start:]).value()
    for child,parents in walk(node):
     if child.get('call')!='r' or child['args'][0] not in targets:continue
     sid=child['args'][0];fields=child['args'][1];chain=[*parents,child];flags=[p.get('args',[0,{}])[1] for p in chain if len(p.get('args',[]))>1 and isinstance(p['args'][1],dict)]
     if any(v.get('u') or v.get('rwp') for v in flags):blocked.append({'spell_id':sid,'source':file,'reason':'cached relationship is flagged unavailable/removed; not admitted as current Forever learning'});continue
     parent=next((p for p in reversed(parents) if p.get('call')=='n'),None)
     if parent and fields.get('requireSkill'):
      relationships[sid]={'npc_id':parent['args'][0],'profession_id':fields['requireSkill'],'required_skill':fields.get('learnedAt'),'source':file,'status':'classic_inherited'}
 changes=[]
 for p in (base/'professions').glob('*.json'):
  part=read(p)
  for iid in list(part.get('items',{})):
   if iid in items:part['items'][iid]=item_projection(int(iid))
  for id,n in part.get('npcs',{}).items():
   if int(id) in zone_fixes and not n.get('zone'):n.update(provider(int(id)))
  for r in part['recipes']:
   facts=r.get('learning') or {};sid=r.get('spell_id');rel=relationships.get(sid)
   if not facts and rel and rel['profession_id']==r['profession_id']:
    n=provider(rel['npc_id']);facts={'verified':True,'method':'npc_instruction','npc_id':rel['npc_id'],'npc_name':n['name'],'npc_url':part.get('npcs',{}).get(str(rel['npc_id']),{}).get('npc_url') or ('https://questing.wiki/wow-forever/npcs/'+str(rel['npc_id'])+'/' if ('https://questing.wiki/wow-forever/npcs/'+str(rel['npc_id'])+'/') in (cache/'questing-sitemap.xml').read_text(encoding='utf-8') else None),'zone':n['zone'],'fee_verified':False,'fee_copper':None,'status':'classic_inherited','source':rel['source']};r['learning']=facts;part.setdefault('npcs',{})[str(rel['npc_id'])]=n;changes.append({'recipe_id':r['id'],'spell_id':sid,**rel})
   id=facts.get('trainer_id') or facts.get('npc_id')
   if id in zone_fixes and not facts.get('zone'):facts['zone']=zone_fixes[id]['zone']
   for v in facts.get('vendors',[]):
    if v['id'] in zone_fixes and not v.get('zone'):v['zone']=zone_fixes[v['id']]['zone']
   for o in r.get('learning_options',[]):
    if o['npc_id'] in zone_fixes and not o.get('zone'):o['zone']=zone_fixes[o['npc_id']]['zone']
   if facts.get('method')=='automatic':facts['fee_applicability']='not_applicable';facts['fee_applicability_reason']='No separate recipe purchase; profession acquisition/rank costs are outside this route'
  write(p,part)
 def fill_locations(value):
  if isinstance(value,dict):
   id=value.get('id');n=npcs.get(str(id),{})
   if id in zone_fixes and value.get('name')==n.get('name') and not value.get('zone'):
    value['zone']=zone_fixes[id]['zone'];value['coordinates']=None
   for child in list(value.values()):fill_locations(child)
  elif isinstance(value,list):
   for child in value:fill_locations(child)
 root_npcs=read(base/'npcs.json')
 for id,n in root_npcs.items():
  if int(id) in zone_fixes and not n.get('zone'):n.update(provider(int(id)))
 write(base/'npcs.json',root_npcs)
 for file in (base/'dungeons').glob('*.json'):
  d=read(file);fill_locations(d);write(file,d)
 write(archive/'items.json',items);write(base/'items.json',public);write(archive/'npcs.json',npcs)
 previous=read(archive/'gap-joins.json') if (archive/'gap-joins.json').exists() else {}
 audit=list({(r['type'],r['id'],r['field']):r for r in previous.get('changes',[])+audit}.values())
 changes=list({r['recipe_id']:r for r in previous.get('learning_relationships_added',[])+changes}.values())
 zone_fixes={**{int(k):v for k,v in previous.get('zone_fixes',{}).items()},**zone_fixes}
 report={'base':'53c259d','changes':audit,'learning_relationships_added':changes,'learning_candidates_excluded':blocked,'zone_fixes':zone_fixes,'snapshot_sha256':hashlib.sha256(snapshot.read_bytes()).hexdigest(),'scope':'Typed ID field joins only; no item quantities, spell mappings, character knowledge or thresholds changed'};write(archive/'gap-joins.json',report)
 print(json.dumps({'icon_joins':sum(v['field']=='icon' for v in audit),'item_registry_joins':sum(v['field']=='item_registry' for v in audit),'zones':len(zone_fixes),'learning_methods':len(changes),'blocked_learning_candidates':len(blocked)}))
if __name__=='__main__':
 p=argparse.ArgumentParser(description=__doc__);p.add_argument('--cache',type=Path,default=ROOT/'artifacts/static-completion');p.add_argument('--snapshot',type=Path,default=ROOT/'dist/data/site.json');a=p.parse_args();run(a.cache,a.snapshot)
