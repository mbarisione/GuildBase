"""Join reusable static facts by typed IDs; no network, credentials or character ownership."""
import argparse,copy,hashlib,json,re,subprocess,xml.etree.ElementTree as ET
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
def read(p):return json.loads(Path(p).read_text(encoding='utf-8'))
def write(p,v):Path(p).parent.mkdir(parents=True,exist_ok=True);Path(p).write_bytes((json.dumps(v,ensure_ascii=False,sort_keys=True,separators=(',',':'))+'\n').encode('utf-8'))
def useful(v):return isinstance(v,str) and v.strip() and not re.match(r'^(Item|NPC|Recipe|Quest|Catena di quest) #?\d+',v)
def ev(source,status):return {'source':source,'status':status}
def complete(cache,project=ROOT/'reference'):
 ledger=read(cache/'acquisition.json');assert ledger['gets']<=30 and ledger['bytes']<=100000000
 for key,entry in ledger['entries'].items():assert hashlib.sha256((cache/key).read_bytes()).hexdigest()==entry['sha256'],key
 items=read(project/'archive/items.json');npcs=read(project/'archive/npcs.json');quests=read(project/'archive/quests.json');native=read(project/'archive/recipes.json');objects=read(project/'archive/objects.json')
 wowpin=read(cache/'wowsims-tree.json')['sha'];classicpin=read(cache/'classic-tree.json')['sha'];sourcewow='wowsims-forever:'+wowpin;sourceclassic='classic-items:'+classicpin
 links={}
 for el in ET.fromstring((cache/'questing-sitemap.xml').read_bytes()).iter():
  if el.tag.rsplit('}',1)[-1]!='loc' or not el.text:continue
  match=re.fullmatch(r'https://questing\.wiki/wow-forever/(npcs|quests|items)/(\d+)/',el.text)
  if match:links[(match[1],int(match[2]))]=el.text
 wow={}
 for filename in ['wowsims-db.json','wowsims-leftover_db.json']:
  data=read(cache/filename)
  for row in data.get('items',[])+data.get('itemIcons',[]):
   if type(row.get('id')) is int and row['id'] not in wow:wow[row['id']]=row
  for row in data.get('npcs',[]):
   id=str(row['id'])
   if id in npcs and not useful(npcs[id].get('name')) and useful(row.get('name')):npcs[id]['name']=row['name'];npcs[id]['evidence']['name']=ev(sourcewow,'forever_verified')
 classic={r['itemId']:r for r in read(cache/'classic-items.json') if type(r.get('itemId')) is int}
 partitions={p.stem:read(p) for p in (project/'professions').glob('*.json')}
 # Complete names from the original Blizzard payloads as well as the normalized archive.
 raw=read(ROOT/'artifacts/reference-import/acquired-responses.json')
 for entry in raw['responses'].values():
  data=entry.get('data') or {}
  for r in [data.get('crafted_item',{})]+[m.get('reagent',{}) for m in data.get('reagents',[])]:
   if type(r.get('id')) is int and useful(r.get('name')):
    it=items.setdefault(str(r['id']),{'id':r['id']});
    if not useful(it.get('name')):it['name']=r['name'];it.setdefault('field_evidence',{})['name']=ev('cached_blizzard','forever_verified')
 manifest=read(ROOT/'docs/game-assets.json')
 for id in [11287,4470,2841,10938,2880,3466]:
  blob=(cache/f'art/item-{id}.jpg').read_bytes();assert blob[:2]==b'\xff\xd8'
  (ROOT/f'web/assets/game/item-{id}.jpg').write_bytes(blob)
  manifest['assets'][f'item-{id}']={'source':ledger['entries'][f'art/item-{id}.jpg']['url'],'identity_source':sourcewow if id==11287 else sourceclassic,'sha256':hashlib.sha256(blob).hexdigest(),'attribution':'Blizzard Entertainment artwork; metadata mapping has a separate MIT notice'}
 write(ROOT/'docs/game-assets.json',manifest)
 conflicts=[]
 for id,it in items.items():
  iid=int(id);candidate=wow.get(iid) or classic.get(iid);origin=sourcewow if iid in wow else sourceclassic
  if candidate and useful(candidate.get('name')):
   if not useful(it.get('name')):it['name']=candidate['name'];it.setdefault('field_evidence',{})['name']=ev(origin,'forever_verified' if iid in wow else 'classic_inherited')
   icon=candidate.get('icon')
   if isinstance(icon,str) and 'questionmark' not in icon and 'placeholder' not in icon and re.fullmatch(r'[a-z0-9_]+',icon) and candidate['name'].casefold()==it['name'].casefold():
    it['icon']={'url':f'assets/game/item-{iid}.jpg' if f'item-{iid}' in manifest['assets'] else f'https://render.worldofwarcraft.com/classic-us/icons/56/{icon}.jpg','name':icon,'evidence':ev(origin,'forever_verified' if iid in wow else 'classic_inherited'),'artwork':'Blizzard Entertainment; not relicensed by the metadata MIT notice'}
   elif icon:it.pop('icon',None);conflicts.append({'type':'item','id':iid,'field':'icon','reason':'source name disagreement; no icon inferred','retained':it.get('name'),'candidate':candidate.get('name')})
  if ('items',iid) in links:it['url']=links['items',iid]
 def npc(nid):
  n=npcs.get(str(nid),{});loc=next((x for x in reversed(n.get('locations',[])) if x.get('zone')),None)
  return {'id':nid,'name':n.get('name'),'zone':loc.get('zone') if loc else None,'coordinates':{'x':loc['x'],'y':loc['y'],'map_id':loc['map_id'],'frame':loc['frame']} if loc and isinstance(loc.get('x'),(int,float)) and isinstance(loc.get('y'),(int,float)) else None,'npc_url':links.get(('npcs',nid)),'observed_side':n.get('observed_side'),'evidence':n.get('evidence',{})}
 def public_item(iid):
  v=items.get(str(iid),{});return {k:v[k] for k in ['id','name','icon','url','field_evidence','evidence'] if k in v}
 def best_observation(edge):
  observed=[o for o in edge['observations'] if o['evidence']['status']=='forever_verified'];return observed[-1] if observed else edge['observations'][-1]
 def option(edge):
  n=npc(edge['npc_id']);o=best_observation(edge)
  return {'method':edge['kind'],'npc_id':edge['npc_id'],'name':n['name'],'zone':n['zone'],'coordinates':n['coordinates'],'npc_url':n['npc_url'],'observed_side':n['observed_side'],'required_skill':o['requirements'].get('skill_rank'),'costs':o['costs'] if isinstance(o['costs'],list) else [o['costs']],'evidence':o['evidence']}
 def score(o):return (o.get('observed_side')=='Horde',o.get('observed_side')!='Alliance',o['evidence']['status']!='forever_verified',o['npc_id'])
 public_items={}
 for pid,part in partitions.items():
  used=set();people=set()
  for r in part['recipes']:
   if r.get('item_id'):used.add(r['item_id'])
   for m in r['materials']:
    used.add(m['id']);name=items.get(str(m['id']),{}).get('name')
    if not useful(m.get('name')) and useful(name):m['name']=name
   nr=native.get(str(r.get('spell_id')),{});options=[option(e) for e in r.get('learning_sources',[])];teaching=[]
   for iid in nr.get('teaching_item_ids',[]):
    used.add(iid);it=items.get(str(iid),{});teaching.append(public_item(iid))
    for id,edge in it.get('vendor_edges',{}).items():
     n=npc(int(id));options.append({'method':'vendor','npc_id':int(id),'name':n['name'],'zone':n['zone'],'coordinates':n['coordinates'],'npc_url':n['npc_url'],'observed_side':n['observed_side'],'recipe_item_id':iid,'recipe_item_name':it.get('name'),'required_skill':None,'costs':[{'standing':standing,'copper':price} for standing,price in edge['costs'].items()],'other_costs':edge.get('bartered'),'evidence':edge['evidence']})
   options=[o for o in options if useful(o['name'])];options.sort(key=score);r['learning_options']=options;r['teaching_items']=teaching
   facts=r.get('learning') or {}
   if not facts and options:
    first=options[0];facts={'verified':True,'method':first['method'],'status':first['evidence']['status'],'fee_verified':False,'fee_copper':None,'source':first['evidence']['source'],'zone':first['zone']}
    if first['method']=='trainer':facts.update(trainer_id=first['npc_id'],trainer_name=first['name'],npc_url=first['npc_url'])
    else:facts['vendors']=[]
    r['learning']=facts
   if not facts and teaching:
    facts={'verified':True,'method':'recipe_item','items':teaching,'fee_verified':False,'fee_copper':None,'status':'classic_inherited'};r['learning']=facts
   if not facts and nr.get('auto_learned'):
    facts={'verified':True,'method':'automatic','fee_verified':False,'fee_copper':None,'status':'unknown','source':'NorgannonDB schema1.9: learned with profession or skill increase'};r['learning']=facts
   if not facts and nr.get('teaching_quest_ids'):
    facts={'verified':True,'method':'quest','quests':[{'id':i,'name':quests.get(str(i),{}).get('name'),'url':links.get(('quests',i))} for i in nr['teaching_quest_ids']],'fee_verified':False,'fee_copper':None,'status':'classic_inherited'};r['learning']=facts
   if facts.get('trainer_id'):
    n=npc(facts['trainer_id']);people.add(facts['trainer_id']);facts['trainer_name']=facts.get('trainer_name') or n['name'];facts['zone']=facts.get('zone') or n['zone'];facts['npc_url']=facts.get('npc_url') or n['npc_url']
   if facts.get('method')=='vendor':
    vendors={v['id']:v for v in facts.get('vendors',[])}
    for o in options:
     if o['method']=='vendor':vendors.setdefault(o['npc_id'],{'id':o['npc_id']})
    for id,v in vendors.items():
     n=npc(id)
     for field in ['name','zone','coordinates','npc_url']:v[field]=v.get(field) or n.get(field)
     people.add(id)
    facts['vendors']=list(vendors.values())
   if not isinstance(r.get('learn_skill'),int):
    ranks={o['required_skill'] for o in options if o['method']=='trainer' and o['evidence']['status']=='forever_verified' and type(o['required_skill']) is int and 0<=o['required_skill']<=300}
    if len(ranks)==1:r['learn_skill']=ranks.pop();r['learning_status']='forever_verified'
    elif type(nr.get('skill_required')) is int and 0<=nr['skill_required']<=300 and nr.get('evidence',{}).get('skill_required',{}).get('source','').startswith('norgannondb:'):r['learn_skill']=nr['skill_required'];r['learning_status']='classic_inherited'
   people.update(o['npc_id'] for o in options)
  part['npcs']={str(i):{**part.get('npcs',{}).get(str(i),{}),**npc(i)} for i in people};part['items']={str(i):public_item(i) for i in sorted(used)};public_items.update(part['items']);write(project/'professions'/(pid+'.json'),part)
 guides=json.loads(subprocess.check_output(['node','-e',"process.stdout.write(JSON.stringify(require('./web/guides.js')))"],cwd=ROOT))
 def quest(qid):
  q=quests.get(str(qid),{});v={'id':qid,'name':q.get('name'),'url':links.get(('quests',qid)),'pickup_options':[npc(i) for i in q.get('pickup_npc_ids',[])],'turnin_options':[npc(i) for i in q.get('turnin_npc_ids',[])],'pickup_objects':[{'id':i,'name':objects.get(str(i),{}).get('name')} for i in q.get('pickup_object_ids',[])],'pickup_items':[public_item(i) for i in q.get('start_item_ids',[])]}
  v['pickup']=v['pickup_options'][0] if len(v['pickup_options'])==1 else None;v['turnin']=v['turnin_options'][0] if len(v['turnin_options'])==1 else None;return v
 for p in (project/'dungeons').glob('*.json'):
  d=read(p);old=guides['links'].get(d['id'],{});questids={q['id'] for q in d['quests']}|{i for g in old.get('quests',[]) for i in g.get('quest_ids',[])};bossids={b['npc_id'] for b in d['bosses']}
  bossids.update(int(m[1]) for b in old.get('bosses',[]) if (m:=re.search(r'/npcs/(\d+)',b.get('url') or b.get('npc_url') or '')))
  d['entities']={'quests':{str(i):quest(i) for i in sorted(questids)},'bosses':{str(i):npc(i) for i in sorted(bossids)}}
  for b in d['bosses']:
   n=npc(b['npc_id'])
   if not useful(b.get('name')) and useful(n['name']):b['name']=n['name']
   if n['npc_url']:b['npc_url']=n['npc_url']
  for q in d['quests']:
   facts=quest(q['id'])
   if not useful(q.get('name')) and useful(facts['name']):q['name']=facts['name']
   for field in ['url','pickup','turnin']:
    if not q.get(field):q[field]=facts[field]
   for field in ['pickup_options','turnin_options','pickup_objects','pickup_items']:q[field]=facts[field]
  for group in d.get('quest_groups',[]):
   for step in group.get('preparation_chain',[]):
    if not step.get('url'):step['url']=links.get(('quests',step['id']))
   for field in ['pickup','turnin','dungeon_pickup']:
    if group.get(field):
     n=npc(group[field]['id'])
     for k in ['name','zone','npc_url','coordinates']:
      if not group[field].get(k):group[field][k]=n.get(k)
  write(p,d)
 write(project/'items.json',public_items);write(project/'archive/items.json',items);write(project/'archive/npcs.json',npcs);write(project/'archive/metadata-conflicts.json',conflicts)
 archive_manifest=read(project/'archive/manifest.json');archive_manifest['counts']['items']=len(items);write(project/'archive/manifest.json',archive_manifest)
 meta=read(project/'manifest.json');meta['archive']['counts']['items']=len(items)
 for name,file,pin,attribution in [('wowsimsforever','wowsims-LICENSE.txt',wowpin,'2022 wowsims team; adapted ID/name/icon metadata only'),('classicitems','classic-LICENSE.txt',classicpin,'nexus-devs; adapted Classic ID/name/icon metadata only')]:
  blob=(cache/file).read_bytes();notice=name+'-MIT.txt';(project/'licenses'/notice).write_bytes(blob);meta['sources'][name]={'version':pin,'license':'MIT','notice_file':notice,'license_sha256':hashlib.sha256(blob).hexdigest(),'attribution':attribution}
 write(project/'manifest.json',meta)
 supplement={'sources':ledger,'pins':{'wowsimsforever':wowpin,'classicitems':classicpin},'restrictions':'Only typed IDs, English names and icon identifiers imported from the MIT metadata. No stats, prose, tooltips or artwork licence inferred. Artwork remains Blizzard property. Sitemap proves URL presence, not page contents.','items_projected':len(public_items),'conflicts':len(conflicts)};write(project/'archive/static-supplement.json',supplement)
 print(json.dumps({'items_projected':len(public_items),'item_icons':sum(bool(i.get('icon')) for i in public_items.values()),'link_index':len(links),'conflicts':len(conflicts),'gets':ledger['gets'],'bytes':ledger['bytes']}))
if __name__=='__main__':
 p=argparse.ArgumentParser(description=__doc__);p.add_argument('--cache',type=Path,required=True);a=p.parse_args();complete(a.cache)
