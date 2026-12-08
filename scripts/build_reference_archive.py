"""Normalize pinned data into a linked offline archive and project MAGAZ features."""
import argparse,collections,copy,hashlib,json,re,subprocess
from pathlib import Path
from archive_lua import table,packed
from reference_lua import values
ROOT=Path(__file__).resolve().parents[1]
def read(p):return json.loads(Path(p).read_text(encoding='utf-8'))
def write(p,v):p.parent.mkdir(parents=True,exist_ok=True);p.write_bytes((json.dumps(v,ensure_ascii=False,sort_keys=True,separators=(',',':'))+'\n').encode())
def evidence(source,status,field=None):return {'source':source,'status':status,**({'field':field} if field else {})}
def sig(pid,name,materials,kind):return (pid,name,tuple(sorted((int(i),int(q)) for i,q in materials)),kind)
BASE='73d177c'
# Owner hold: a candidate name/signature is not sufficient to release this association.
HELD_RECIPE_IDS={4293}
def baseline(path):return json.loads(subprocess.check_output(['git','show',BASE+':reference/'+path],cwd=ROOT).decode('utf-8'))
def build(raw,out,project):
 ledger=read(raw/'acquisition.json');assert ledger['gets']<=150 and ledger['bytes']<=250000000
 for key,entry in ledger['entries'].items():assert hashlib.sha256((raw/key).read_bytes()).hexdigest()==entry['sha256'],key
 ng=raw/'norgannondb/data';world=(ng/'world.lua').read_text(encoding='utf-8');enums=table(world,'enums');zones=table(world,'zones');maps=table(world,'maps');inst=table(world,'instances');native=table((ng/'recipes.lua').read_text(encoding='utf-8'),'recipes')
 nodes={kind:packed((ng/(kind+'.lua')).read_text(encoding='utf-8')) for kind in ['npcs','quests','items','objects']}
 source_ng='norgannondb:'+ledger['pins']['norgannondb'];sources={source_ng:{'version':ledger['pins']['norgannondb'],'license':'GPL-3.0','attribution':'Maro; QuestieDB/Questie, pfQuest, CMaNGOS; DungeonJournal by Exehn1.7.4 (permission with credit)','generated':'2026-11-22','status':'mixed_compilation; field-level verification not implied'}}
 npc={str(i):{'id':i,'name':r.get('name'),'reaction':r.get('reaction'),'locations':[{'frame':'area','map_id':area,'zone':zones.get(area,{}).get('name'),'x':point.get(1),'y':point.get(2),'evidence':evidence(source_ng,'classic_inherited')} for area,points in r.get('spawns',{}).items() for point in values(points) if isinstance(point,dict) and isinstance(point.get(1),(int,float)) and point[1]>=0 and isinstance(point.get(2),(int,float)) and point[2]>=0][:8],'evidence':{'name':evidence(source_ng,'unknown'),'reaction':evidence(source_ng,'classic_inherited')}} for i,r in nodes['npcs'].items()}
 items={str(i):{'id':i,'name':r.get('name'),'teaches_spell':r.get('teachesSpell'),'evidence':evidence(source_ng,'unknown')} for i,r in nodes['items'].items()}
 old_npcs=baseline('npcs.json')
 for id,n in old_npcs.items():
  if id not in npc:npc[id]={'id':int(id),'name':n.get('name'),'locations':[],'evidence':{}}
 for id,n in old_npcs.items():
  if n.get('zone') and not npc[id]['locations']:
   pin=n.get('coordinates') or {};npc[id]['locations'].append({'frame':'unknown' if not pin else 'curated','map_id':None,'zone':n['zone'],'x':pin.get('x'),'y':pin.get('y'),'evidence':evidence('verified-overrides' if id=='257020' else 'retained_guides',n.get('status','unknown'))})
 learning={};conflicts=[];observed_npc={};eg_quests={};eg_relations={};observed_encounters={};observed_loot={}
 def put_learning(sid,nid,kind,requirements,costs,source,status):
  key=f'{sid}:{kind}:{nid}';edge=learning.setdefault(key,{'id':key,'spell_id':sid,'kind':kind,'npc_id':nid,'observations':[]});edge['observations'].append({'requirements':requirements,'costs':costs,'evidence':evidence(source,status)})
 for sid,r in native.items():
  for nid,copper in r.get('trainers',{}).items():put_learning(sid,nid,'trainer',{'skill_id':r.get('skill'),'skill_rank':r.get('learn')},{'copper':copper,'standing':None},source_ng,'classic_inherited')
 ui_names={int(i):zones.get(a,{}).get('name') for i,a in maps.get('uiMapToArea',{}).items() if isinstance(a,int)}
 egroot=raw/'eg-link/data/wowf'
 for folder in sorted(egroot.iterdir(),key=lambda p:[int(x) for x in p.name.split('.')]):
  for file in sorted(folder.glob('*.json')):
   data=read(file);meta=data['meta'];assert meta['product']=='wowf' and meta['schemaVersion']==1
   source='eg:'+folder.name+':'+file.stem;sources[source]={'version':ledger['pins']['eg-link'],'build':folder.name,'dataset':file.stem,'license':'CC-BY-4.0','attribution':'Efficient Games (https://efficient.games); adapted by MAGAZ','source_file':'eg-link/'+str(file.relative_to(raw/'eg-link')).replace('\\','/')}
   # Unlocalized UI window names may be Korean or other languages: do not replace English names.
   if file.stem=='creature_details.enUS':
    for id,row in data.get('creatures',{}).items():
     if row.get('name'):
      n=npc.setdefault(id,{'id':int(id),'locations':[],'evidence':{}});n['name']=row['name'];n['evidence']['name']=evidence(source,'forever_verified')
   if file.stem in ['npcs','trainers','vendors']:
    for id,row in data.get(file.stem,{}).items():
     n=npc.setdefault(id,{'id':int(id),'name':None,'locations':[],'evidence':{}})
     locations=[{'frame':'uimap','map_id':p.get('uiMap'),'zone':ui_names.get(p.get('uiMap')),'x':round(p['mapX']*100,3),'y':round(p['mapY']*100,3),'evidence':evidence(source,'forever_verified')} for p in row.get('positions',[]) if isinstance(p.get('mapX'),(int,float)) and isinstance(p.get('mapY'),(int,float)) and 0<=p['mapX']<=1 and 0<=p['mapY']<=1 and p.get('uiMap')]
     if locations:
      merged={(v['frame'],v['map_id'],v['x'],v['y']):v for v in n.get('locations',[])+locations}
      n['locations']=list(merged.values())[-16:];n['evidence']['locations']=evidence(source,'forever_verified')
     if row.get('side') in ['Alliance','Horde']:n['observed_side']=row['side'];n['evidence']['side']=evidence(source,'forever_verified')
     if file.stem=='npcs':observed_npc[id]={'row':row,'source':source}
     if file.stem=='trainers':
      for sid,service in row.get('services',{}).items():
       if int(sid) not in native:continue
       put_learning(int(sid),int(id),'trainer',{'skill_id':native[int(sid)].get('skill'),'skill_rank':service.get('skillRank'),'level':service.get('level') or None},[{'standing':standing,'copper':price} for standing,price in service.get('costs',{}).items()],source,'forever_verified')
     if file.stem=='vendors':
      for key,entry in row.get('entries',{}).items():
       iid=entry.get('itemId')
       if not iid:continue
       it=items.setdefault(str(iid),{'id':iid,'name':None});it.setdefault('vendor_edges',{})[id]={'npc_id':int(id),'costs':entry.get('costs',{}),'bartered':entry.get('bartered',{}),'stack':entry.get('stack'),'stock':entry.get('count'),'evidence':evidence(source,'forever_verified')}
   if file.stem=='quests.enUS':
    for id,row in data.get('quests',{}).items():eg_quests[id]={'row':row,'source':source}
   if file.stem=='quest_prerequisites':
    for id,row in data.get('quests',{}).items():eg_relations[id]={'row':row,'source':source}
   if file.stem=='encounters':
    for id,row in data.get('encounters',{}).items():observed_encounters[id]={'row':row,'source':source}
   if file.stem=='loot':
    # Retain empirical records and sample size, not inferred probability0.
    for key,row in data.get('rolls',{}).items():observed_loot[key]={'row':row,'source':source}
 quests={}
 def faction(mask):
  if mask is None or mask==0:return 'Both' # Norg schema: nil/zero means unrestricted
  a=enums['factionRaceMasks']['Alliance'];h=enums['factionRaceMasks']['Horde'];return 'Both' if mask&a and mask&h else 'Alliance' if mask&a else 'Horde' if mask&h else None
 for id,r in nodes['quests'].items():
  quests[str(id)]={'id':id,'name':r.get('name'),'hidden':r.get('hidden'),'faction':faction(r.get('races')),'race_mask':r.get('races'),'prerequisites':{'all':values(r.get('prerequisites',{}).get('all',{})),'any':values(r.get('prerequisites',{}).get('any',{}))},'lead_in':values(r.get('leadIn',{})),'pickup_npc_ids':values(r.get('starters',{}).get('npcs',{})),'turnin_npc_ids':values(r.get('finishers',{}).get('npcs',{})),'pickup_object_ids':values(r.get('starters',{}).get('objects',{})),'start_item_ids':values(r.get('starters',{}).get('items',{})),'minimum_level':r.get('minLevel'),'class_mask':r.get('classes'),'base_variant':{'faction':'Alliance','class':'WARRIOR'},'evidence':{k:evidence(source_ng,'classic_inherited') for k in ['name','prerequisites','pickup','turnin','faction']}}
 for id,entry in eg_quests.items():
  r=entry['row'];q=quests.setdefault(id,{'id':int(id),'prerequisites':{'all':[],'any':[]},'pickup_npc_ids':[],'turnin_npc_ids':[],'evidence':{}})
  for field,key in [('title','name'),('minLevel','minimum_level'),('nextQuestId','next_quest_id')]:
   if r.get(field) is not None:q[key]=r[field];q['evidence'][key]=evidence(entry['source'],'forever_verified')
  mask=r.get('raceMask')
  if isinstance(mask,str):
   try:q['faction']=faction(int(mask,16));q['race_mask']=mask;q['evidence']['faction']=evidence(entry['source'],'forever_verified')
   except ValueError:pass
  if id in eg_relations:q['observed_before']=eg_relations[id] # never treat co-completed quests as mandatory prerequisites
 # NPC quest-window schema does not establish pickup/turn-in here; retain explicit Norg relations only.
 recipes={}
 for sid,r in native.items():
  recipes[str(sid)]={'spell_id':sid,'name':r['name'],'profession_id':r['skill'],'skill_required':r.get('learn'),'thresholds':values(r.get('levels',{})),'specialization_spell_id':r.get('spec'),'output':{'kind':'item','item_id':r['item'],'quantity':r.get('count'),'quantity_rule':'explicit' if r.get('count') is not None else 'source_contract_default1; requires corroboration for planner'} if r.get('item') else {'kind':'enchantment' if r['skill']==333 and r['name'].startswith('Enchant ') else 'unknown','effect_spell_id':sid,'quantity':None},'reagents':[{'item_id':v[1],'quantity':v[2]} for v in values(r.get('reagents',{}))],'learning_ids':[key for key,v in learning.items() if v['spell_id']==sid],'teaching_item_ids':values(r.get('items',{})),'teaching_quest_ids':values(r.get('quests',{})),'auto_learned':r.get('auto',False),'evidence':{'definition':evidence(source_ng,'unknown'),'learning':evidence(source_ng,'classic_inherited')}}
 # Existing native Forever table corroborates non-item signatures without output-item guesses.
 lib={r['spell_id']:r for r in read(ROOT/'reference/native-abilities.json')['records']};by_sig=collections.defaultdict(list)
 for sid,r in lib.items():
  if str(sid) in recipes:continue
  kind='item' if r.get('item_id') else 'enchantment' if r['profession_id']==333 and r['name'].startswith('Enchant ') else 'unknown'
  recipes[str(sid)]={'spell_id':sid,'name':r['name'],'profession_id':r['profession_id'],'skill_required':r.get('learn_skill'),'thresholds':r.get('difficulty',[]),'specialization_spell_id':r.get('required_spec'),'output':{'kind':kind,**({'item_id':r['item_id']} if kind=='item' else {'effect_spell_id':sid}),'quantity':None},'reagents':[{'item_id':i,'quantity':q} for i,q in r['materials']],'learning_ids':[],'teaching_item_ids':[r['teaching_item_id']] if r.get('teaching_item_id') else [],'teaching_quest_ids':[],'evidence':{'definition':evidence('pinned_libprofessiondb','forever_verified')}}
 sources.update({'pinned_libprofessiondb':{'version':'1.10.1','client_build':'1.60.1.70938','license':'MIT','source_path':'reference/native-abilities.json','archive_sha256':'fa3add2bf667b1499cdac7f9c0abe323571620536ec72ee26c6dec26d3ae98d6'},'cached_blizzard':{'namespace':'static-1.60.1_70399-forever-eu','version':'checksummed prior acquisition','license':'Blizzard API terms; game content copyright Blizzard'},'verified-overrides':{'version':BASE,'path':'reference/verified-overrides.json'},'retained_guides':{'version':BASE,'path':'web/guides.js'}})

 for r in recipes.values():
  if r['output']['kind']=='enchantment' and lib.get(r['spell_id'],{}).get('profession_id')==r['profession_id'] and lib[r['spell_id']]['name']==r['name'] and not lib[r['spell_id']].get('item_id') and lib[r['spell_id']].get('materials')==sorted([m['item_id'],m['quantity']] for m in r['reagents']):by_sig[sig(r['profession_id'],r['name'],[(m['item_id'],m['quantity']) for m in r['reagents']],'enchantment')].append(r)
 partitions={p.stem:baseline('professions/'+p.name) for p in (project/'professions').glob('*.json')};api_sigs=collections.Counter();api_rows=[]
 for part in partitions.values():
  for row in part['recipes']:
   if row['profession_id']==333 and row['id'] not in HELD_RECIPE_IDS and not row.get('item_id') and row['name'].startswith('Enchant ') and row['materials']:
    api_sigs[sig(333,row['name'],[(m['id'],m['quantity']) for m in row['materials']],'enchantment')]+=1
 crosswalk=[];mapping_gaps=[]
 for part in partitions.values():
  for row in part['recipes']:
   sid=row.get('spell_id')
   if not sid and row['id'] not in HELD_RECIPE_IDS and row['profession_id']==333 and not row.get('item_id') and row['materials']:
    key=sig(333,row['name'],[(m['id'],m['quantity']) for m in row['materials']],'enchantment');matches=by_sig.get(key,[])
    if len(matches)==1 and api_sigs[key]==1:
     n=matches[0];sid=n['spell_id'];bands=n['thresholds'];row.update(spell_id=sid,mapping='derived_effect_exact',mapping_status='bidirectional_unique_profession_name_reagents_effect_kind',output=n['output'],native_build='NorgannonDB1.9; LibProfessionDB1.60.1.70938')
     # Skill1 sentinel is not evidence that learning is possible at1.
     if len(bands)==4:
      row.update(orange=bands[0],yellow=bands[1],green=bands[2],grey=bands[3],model_start=max(bands[0],bands[1] if bands[0]==1 else bands[0]),learn_skill=n['skill_required'],learning_status='classic_inherited',planner_eligible=bool(1<=bands[0]<=bands[1]<=bands[2]<bands[3] and bands[1]<300 and not n.get('specialization_spell_id') and lib[sid]['difficulty']==bands))
     row['yield']=None;row['yield_min']=None;row['yield_max']=None
   if sid:
    crosswalk.append({'recipe_id':row['id'],'spell_id':sid,'method':row['mapping'],'proof':{'profession':row['profession_id'],'name':row['name'],'reagents':[[m['id'],m['quantity']] for m in row['materials']],'output_kind':row.get('output',{}).get('kind','item')},'sources':['cached_blizzard','pinned_libprofessiondb']+([source_ng] if row['mapping']=='derived_effect_exact' else [])})
    if str(sid) in recipes:recipes[str(sid)]['blizzard_recipe_id']=row['id']
    edges=[learning[k] for k in recipes.get(str(sid),{}).get('learning_ids',[])]
    row['learning_sources']=edges
   else:mapping_gaps.append({'recipe_id':row['id'],'reason':'no unique supported native identity'})
 # Add the independently verified trainer as a field-specific overlay.
 for part in partitions.values():
  for row in part['recipes']:
   facts=row.get('learning',{})
   if facts.get('verified') and facts.get('method')=='trainer' and row.get('spell_id'):
    sid=row['spell_id'];nid=facts['trainer_id'];key=f'{sid}:trainer:{nid}'
    put_learning(sid,nid,'trainer',{'skill_id':row['profession_id'],'skill_rank':row.get('learn_skill')},{'copper':facts.get('fee_copper') if facts.get('fee_verified') else None,'standing':None},facts['source'],'forever_verified')
    npc.setdefault(str(nid),{'id':nid,'name':facts.get('trainer_name'),'locations':[],'evidence':{}})
    if key not in recipes[str(sid)]['learning_ids']:recipes[str(sid)]['learning_ids'].append(key)
    row['learning_sources']=[learning[k] for k in recipes[str(sid)]['learning_ids']]
 # Explicit per-field source references, even where verification remains unknown.
 for rec in recipes.values():
  definition_source=rec['evidence']['definition']['source']
  rec['evidence'].update({k:evidence(definition_source,'classic_inherited' if definition_source==source_ng else 'forever_verified') for k in ['skill_required','thresholds','specialization_spell_id','teaching_item_ids','teaching_quest_ids']})
  if rec.get('blizzard_recipe_id'):
   row=next(r for r in partitions[str(rec['profession_id'])]['recipes'] if r['id']==rec['blizzard_recipe_id'])
   rec['reagents']=[{'item_id':m['id'],'quantity':m['quantity']} for m in row['materials']]
   rec['evidence']['reagents']=evidence('cached_blizzard','forever_verified')
   if row.get('item_id'):
    rec['output']={'kind':'item','item_id':row['item_id'],'quantity':row.get('yield'),'minimum':row.get('yield_min'),'maximum':row.get('yield_max')}
    rec['evidence']['output']=evidence('cached_blizzard','forever_verified')
   else:rec['evidence']['output']=evidence(source_ng,'classic_inherited')
  else:rec['evidence'].update({k:evidence(definition_source,'unknown') for k in ['reagents','output']})
 # Unknown item quantities stay null; no source default becomes a planner yield.
 for item in items.values():
  if item.get('teaches_spell') in native:
   recipe=recipes[str(item['teaches_spell'])]
   if item['id'] not in recipe['teaching_item_ids']:recipe['teaching_item_ids'].append(item['id'])
 # Raw descriptive text, artwork and addon code are never emitted.

 for name,data in [('recipes',recipes),('npcs',npc),('items',items),('quests',quests),('objects',{str(i):{'id':i,'name':r.get('name')} for i,r in nodes['objects'].items()}),('learning',learning),('instances',{k:{**{f:v for f,v in r.items() if f in ['name','forever','entrance','quests','area','map','levelRange']},'bosses':[{f:v for f,v in b.items() if f in ['id','name','loot','optional','rare']} for b in values(r.get('bosses',{}))]} for k,r in inst.items()}),('locations',{'zones':{k:{f:v for f,v in r.items() if f in ['name','uiMapId','parent']} for k,r in zones.items()},'maps':maps}),('player_variants',{axis:{value:{kind:{id:{f:v for f,v in fields.items() if f in ['nextQuestInChain','starters','finishers','spawns','zone','races','classes']} for id,fields in records.items()} for kind,records in kinds.items() if kind in ['quests','npcs']} for value,kinds in vals.items()} for axis,vals in table((ng/'variants.lua').read_text(encoding='utf-8'),'variants').items() if axis in ['faction','class']}),('crosswalk',crosswalk),('sources',sources),('conflicts',conflicts),('encounter_observations',{k:{'bosses':v['row'].get('bosses',[]),'map':v['row'].get('map'),'source':v['source']} for k,v in observed_encounters.items()})]:write(out/(name+'.json'),data)
 # Feature projections contain compact reachable facts, not raw global entities.
 def location(nid):
  n=npc.get(str(nid),{});loc=next((x for x in reversed(n.get('locations',[])) if x.get('zone')),None)
  if not n.get('name'):return None
  return {'id':nid,'name':n['name'],'zone':loc.get('zone') if loc else None,'coordinates':{'x':loc['x'],'y':loc['y'],'map_id':loc['map_id'],'frame':loc['frame']} if loc and isinstance(loc.get('x'),(int,float)) and isinstance(loc.get('y'),(int,float)) else None,'evidence':loc.get('evidence') if loc else n.get('evidence',{}).get('name')}
 def compact_npc(nid):
  n=npc.get(str(nid),{});v={'id':nid,'name':n.get('name'),'reaction':n.get('reaction'),'location':location(nid)}
  v.update({k:x for k,x in old_npcs.get(str(nid),{}).items() if x is not None})
  return v
 for pid,part in partitions.items():
  ids={e['npc_id'] for r in part['recipes'] for e in r.get('learning_sources',[])};part['npcs']={str(i):compact_npc(i) for i in ids};part['native_unmapped']=[r for r in recipes.values() if r['profession_id']==int(pid) and not r.get('blizzard_recipe_id')];part['archive_version']=1;write(project/'professions'/(pid+'.json'),part)
 alias={'the-deadmines':'deadmines','dire-maul-east':'dm-east','dire-maul-west':'dm-west','dire-maul-north':'dm-north','lower-blackrock-spire':'lbrs','upper-blackrock-spire':'ubrs','stormwind-stockade':'stockade','the-drowned-city':'drowned-city','temple-of-atalhakkar':'sunken-temple','zul-farrak':'zulfarrak','stratholme-live':'stratholme','stratholme-dead':'stratholme'}
 alias.update({'scarlet-monastery-'+wing:'sm-'+wing for wing in ['graveyard','library','armory','cathedral']})
 source_wiki=set() # Existing verified links are retained; unknown exact destinations stay unlinked.
 coverage=[];dungeon_ids=read(ROOT/'dungeons.json')['dungeons'];curated=read(ROOT/'reference/verified-overrides.json')
 for d in dungeon_ids:
  slug=d['id'];key=alias.get(slug,slug);record=inst.get(key);old=baseline('dungeons/'+slug+'.json') if slug in baseline('manifest.json')['dungeons'] else {};bosses=list(old.get('bosses',[])) if not old.get('shared_instance_scope') else []
  if record is None:coverage.append({'id':slug,'source_key':None,'unresolved':'no explicit instance key'});continue
  # Prefer verified curated IDs over an older same-name role with a conflicting ID.
  for b in values(record.get('bosses',{})):
   nid=b.get('id');name=npc.get(str(nid),{}).get('name') or b.get('name')
   existing=next((x for x in bosses if x.get('name') and x['name']==name),None)
   if existing and nid and existing['npc_id']!=nid:conflicts.append({'entity':slug,'field':'boss_identity','name':name,'retained_npc_id':existing['npc_id'],'candidate_npc_id':nid,'source':source_ng});continue
   if nid and name and not any(x['npc_id']==nid for x in bosses):bosses.append({'npc_id':nid,'name':name,'status':'unknown' if record.get('forever') else 'classic_inherited','source':source_ng})
  seed=sorted(set(values(record.get('quests',{})))|({q['id'] for q in old.get('quests',[]) if quests.get(str(q['id']),{}).get('hidden') is not True} if not old.get('shared_instance_scope') else set()));allids=set(seed);groups=collections.defaultdict(set);firsts={}
  def entry(qid,seen):
   if qid in seen:return qid
   seen.add(qid);q=quests.get(str(qid),{});p=q.get('prerequisites',{});required=p.get('all',[])+p.get('any',[])
   if len(required)==1 and str(required[0]) in quests:allids.add(required[0]);return entry(required[0],seen)
   return qid
  for qid in seed:
   path=set();first=entry(qid,path);groups[first].update(path);firsts[qid]=first
  qrows=[]
  for qid in sorted(allids):
   q=quests.get(str(qid))
   if not q or q.get('hidden') is True or not q.get('name'):continue
   starts=q.get('pickup_npc_ids',[]);ends=q.get('turnin_npc_ids',[]);qrows.append({'id':qid,'quest_ids':[qid],'name':q.get('name') or 'Quest #'+str(qid),'faction':q.get('faction') or 'Both','faction_verified':q.get('faction') is not None,'prerequisite_ids':q['prerequisites']['all']+(q['prerequisites']['any'] if len(q['prerequisites']['any'])==1 else []),'requirements':q['prerequisites'],'lead_in':q.get('lead_in',[]),'class_mask':q.get('class_mask'),'pickup_npc_ids':starts,'turnin_npc_ids':ends,'pickup':location(starts[0]) if len(starts)==1 else None,'turnin':location(ends[0]) if len(ends)==1 else None,'status':'classic_inherited','evidence':q['evidence']})
  for q in qrows:
   previous=next((x for x in old.get('quests',[]) if x['id']==q['id']),{})
   for field in ['url','first_quest_url','npc_url']:
    if previous.get(field):q[field]=previous[field]
  group_rows=[];used=set()
  for first,targets in groups.items():
   # Only group truly shared first steps; never mix different faction restrictions.
   target_rows=[q for q in qrows if q['id'] in targets];factions={q['faction'] for q in target_rows if q['faction_verified']}
   if len(targets)<2 or len(factions)!=1 or len(target_rows)!=len(targets) or not all(q['faction_verified'] for q in target_rows):continue
   members=set(targets)|{first}
   if used&members:continue
   firstrow=next((q for q in qrows if q['id']==first),None)
   if not firstrow:continue
   group_rows.append({'id':slug+'-'+str(first),'quest_ids':sorted(members),'name':firstrow['name'],'faction':next(iter(factions)),'faction_verified':True,'pickup':firstrow.get('pickup'),'turnin':target_rows[0].get('turnin'),'preparation_chain':[{'id':first,'name':firstrow['name'],'url':firstrow.get('url')}],'linked_quests':[{'id':q['id'],'name':q['name'],'requirements':{k:[{'id':i,'name':quests.get(str(i),{}).get('name')} for i in v] for k,v in q.get('requirements',{}).items()},'class_mask':quests.get(str(q['id']),{}).get('class_mask')} for q in qrows if q['id'] in members and q['id']!=first],'source':source_ng});used.update(members)
  drops=[{'npc_id':b['id'],'item_id':iid,'name':items.get(str(iid),{}).get('name') or 'Item #'+str(iid),'quest_id':None,'quantity':None,'drop_rate':None,'status':'classic_inherited','source':source_ng} for b in values(record.get('bosses',{})) if b.get('id') and any(x['npc_id']==b['id'] for x in bosses) for iid in values(b.get('loot',{})) if items.get(str(iid),{}).get('name')]
  # Keep the verified curated Drowned preparation chain, avoiding overlap with generated groups.
  special=next((x for x in curated['dungeons'] if x['id']==slug),None)
  if special:
   qmap={q['id']:q for q in qrows};qmap.update({q['id']:{**qmap.get(q['id'],{}),**q} for q in special['quests']});qrows=list(qmap.values());reserved={i for g in special['quest_groups'] for i in g['quest_ids']};group_rows=special['quest_groups']+[g for g in group_rows if not reserved.intersection(g['quest_ids'])];drops+=special.get('drops',[])
  shared=['stratholme-live','stratholme-dead'] if key=='stratholme' else []
  projected={'id':slug,'source_key':key,'instance_id':None,'bosses':bosses,'quests':qrows,'quest_groups':group_rows,'drops':drops,'archive_version':1,'npc_containers':[],'entrance_coordinates':record.get('entrance',{}),'shared_instance_scope':shared,'partial':True,'status':'unknown' if record.get('forever') else 'classic_inherited','source':source_ng,'coverage_note_it':'Copertura da archivio: fonti e campi non verificati restano distinti; prerequisiti alternativi non equivalgono a una catena obbligatoria.'}
  write(project/'dungeons'/(slug+'.json'),projected)
  coverage.append({'id':slug,'source_key':key,'bosses':len(bosses),'quests':len(qrows),'chains':len(group_rows),'faction':sum(q['faction_verified'] for q in qrows),'prerequisites':sum(bool(q.get('prerequisite_ids',[])) for q in qrows),'pickup':sum(bool(q.get('pickup_npc_ids')) for q in qrows),'turnin':sum(bool(q.get('turnin_npc_ids')) for q in qrows),'drops':len(drops),'shared_scope':shared,'exact_source_links':sum(bool(q.get('url') or q.get('first_quest_url')) for q in qrows)})
 write(out/'conflicts.json',conflicts);write(out/'dungeon-coverage.json',coverage);write(project/'npcs.json',{**old_npcs,**{id:{**r,'zone':r.get('location',{}).get('zone') if r.get('location') else None} for id,r in ((id,compact_npc(int(id))) for id in npc)}})
 manifest=baseline('manifest.json')
 for pid,part in partitions.items():
  eligible=[r for r in part['recipes'] if r['planner_eligible']];intervals=[]
  for a,b in sorted({(r['model_start'],min(300,r['grey'])) for r in eligible}):
   if intervals and a<=intervals[-1][1]:intervals[-1][1]=max(b,intervals[-1][1])
   else:intervals.append([a,b])
  part['intervals']=intervals;part['skill_index']={str(b):[r['id'] for r in eligible if r['model_start']<b+10 and r['grey']>b] for b in range(0,300,10)};write(project/'professions'/(pid+'.json'),part)
  manifest['professions'][pid].update(eligible=len(eligible),mapped=sum(bool(r.get('spell_id')) for r in part['recipes']),intervals=intervals)
 for c in coverage:
  if c.get('source_key'):manifest['dungeons'][c['id']]={'bosses':c['bosses'],'quests':c['quests'],'scope':c['shared_scope'],'status':'partial'}
 manifest['counts']['eligible']=sum(sum(bool(r['planner_eligible']) for r in p['recipes']) for p in partitions.values())
 manifest['counts']['derived_effect_exact']=sum(r.get('mapping')=='derived_effect_exact' for p in partitions.values() for r in p['recipes'])
 manifest['counts']['rejected']=len(mapping_gaps)
 manifest['counts']['mapped_recipes']=len(crosswalk)
 manifest['counts']['unmapped_recipes']=len(mapping_gaps)
 summary={'raw_files':ledger['entries'],'version':1,'sources':sources,'acquisition':{'gets':ledger['gets'],'bytes':ledger['bytes'],'individual_entity_reads':0,'zip_archives':0,'elapsed_seconds':round(max(e['checked_at'] for e in ledger['entries'].values())-ledger['started'],2)},'counts':{'recipes':len(recipes),'api_recipes':sum(len(p['recipes']) for p in partitions.values()),'crosswalk':len(crosswalk),'unresolved':len(mapping_gaps),'learning_edges':len(learning),'npcs':len(npc),'items':len(items),'quests':len(quests),'dungeons':len(coverage),'conflicts':len(conflicts)},'mapping_gaps':mapping_gaps,'limits':'Norgannon compiled fields retain unknown/classic status; unlocalized EG names excluded; standing-specific prices are not base prices; quantities without corroboration are not invented'}
 write(out/'manifest.json',summary)
 for id,file,license in [('norgannondb','norgannondb/LICENSE','GPL-3.0'),('eglink','eg-link/LICENSE','CC-BY-4.0')]:
  notice=(raw/file).read_bytes()
  if id=='norgannondb':notice+=b'\n'+(raw/'norgannondb/NOTICE.md').read_bytes()
  else:notice+=b'\nAdapted and normalized by MAGAZ. Credit Efficient Games https://efficient.games . Blizzard game content remains Blizzard property.\n'
  filename=id+'-NOTICE.txt';(project/'licenses'/filename).write_bytes(notice)
  manifest['sources'][id]={'version':ledger['pins']['norgannondb' if id=='norgannondb' else 'eg-link'],'license':license,'notice_file':filename,'license_sha256':hashlib.sha256(notice).hexdigest(),'source_url':'https://github.com/'+('zmarotrix/NorgannonDB' if id=='norgannondb' else 'JIVESCORP/eg-link-output-wowf'),'attribution':sources[source_ng]['attribution'] if id=='norgannondb' else 'Efficient Games https://efficient.games; adapted by MAGAZ'}
 manifest['archive']={k:summary[k] for k in ['version','counts','acquisition','limits']};write(project/'manifest.json',manifest);print(json.dumps(summary['counts']))
if __name__=='__main__':
 p=argparse.ArgumentParser(description=__doc__);p.add_argument('--raw',type=Path,required=True);p.add_argument('--out',type=Path,required=True);p.add_argument('--project',type=Path,required=True);a=p.parse_args();build(a.raw,a.out,a.project)
