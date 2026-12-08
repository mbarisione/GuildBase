"""Offline, deterministic inventory of frozen reference gaps; no network access."""
import argparse,collections,hashlib,json,subprocess,re
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
def read(path):return json.loads(Path(path).read_text(encoding='utf-8'))
def node(js):return json.loads(subprocess.check_output(['node','-e',js],cwd=ROOT,text=True,encoding='utf-8'))
def audit(acquired,snapshot):
 state=read(acquired);manifest=read(ROOT/'reference/manifest.json');rejected=read(ROOT/'reference/reconciliation.json')['rejected'];native=read(ROOT/'reference/native-abilities.json')['records'];site=read(snapshot)
 recipes={r['id']:r for f in (ROOT/'reference/professions').glob('*.json') for r in read(f)['recipes']}
 visible={r['recipe_id'] for r in site['craftables']};known=collections.defaultdict(list)
 for member in site['members']:
  for p in member.get('primary_professions',[])+member.get('secondary_professions',[]):
   for r in p.get('known_recipes',[]):known[r['id']].append({'character_id':str(member['id']),'profession_id':p['id'],'skill':p.get('current')})
 names={}
 def walk(v):
  if isinstance(v,dict):
   href=v.get('key',{}).get('href','')
   if '/data/wow/recipe/' in href and 'id' in v:names[v['id']]=v.get('name')
   for value in v.values():walk(value)
  elif isinstance(v,list):
   for value in v:walk(value)
 walk(state['responses'])
 mappings=[]
 for row in rejected:
  recipe=recipes[row['recipe_id']];fields=[]
  candidates=[n for n in native if n['spell_id'] in row.get('output_candidates_not_authoritative',[])]
  if not recipe.get('item_id'):reason='upstream_non_item_enchantment_has_no_crafted_item; current crosswalk requires output ID'
  elif len(row.get('candidate_spells',[]))>1 or len(row.get('matching_blizzard_ids',[]))>1:reason='ambiguous_bidirectional_signature'
  elif candidates:
   reason='conflicting_name_or_reagent_signature'
   for c in candidates:
    fields.append({'spell_id':c['spell_id'],'name':c['name'],'materials':c['materials']})
  else:reason='no_native_output_candidate'
  mappings.append({'entity':'recipe','id':recipe['id'],'name':recipe['name'],'profession_id':recipe['profession_id'],'missing_field':'unambiguous_native_spell_mapping','reason':reason,'visible_craftable':recipe['id'] in visible,'observed_knowledge':known.get(recipe['id'],[]),'impact':'excluded from planner; existing character knowledge remains unchanged','evidence':row,'native_candidates':fields})
 failures=[]
 for f in read(ROOT/'reference/acquisition-failures.json'):
  rid=int(f['endpoint'].rsplit('/',1)[1]);membership=[{'profession_id':int(pid),**rows[str(rid)]} for pid,rows in state['memberships'].items() if str(rid) in rows]
  failures.append({'entity':'recipe','id':rid,'name':names.get(rid),'missing_field':'complete_recipe_definition','reason':'transport_failure_no_HTTP_response; subtype not retained','visible_craftable':rid in visible,'observed_knowledge':known.get(rid,[]),'membership':membership,'native_name_candidates_not_mappings':[{'spell_id':n['spell_id'],'difficulty':n['difficulty']} for n in native if n['name']==names.get(rid) and n['profession_id'] in [m['profession_id'] for m in membership]],'reference_union_gap':False,'impact':'definition unavailable; alternatives preserve profession interval union; character-specific route not inferred','request':f})
 guides=node("console.log(JSON.stringify(require('./web/guides.js')))");dungeons=read(ROOT/'dungeons.json')['dungeons'];npcs=read(ROOT/'reference/npcs.json');dungeon_rows=[]
 for d in dungeons:
  imported=read(ROOT/'reference/dungeons'/ (d['id']+'.json')) if (ROOT/'reference/dungeons'/(d['id']+'.json')).exists() else None
  old=guides.get('links',{}).get(d['id'],{});oldquests=old.get('quests',[]);covered={i for q in oldquests for i in q.get('quest_ids',[])};quests=oldquests+[q for q in (imported or {}).get('quests',[]) if q['id'] not in covered]
  bosses=list(old.get('bosses',[]));bosses += [b for b in (imported or {}).get('bosses',[]) if not any(x.get('npc_id')==b['npc_id'] or '/npcs/'+str(b['npc_id'])+'/' in x.get('url',x.get('npc_url','')) for x in bosses)]
  fields=[]
  if not bosses:fields.append('bosses')
  if not quests:fields.extend(['quests','quest_chain_entry','quest_faction','pickup_location','turnin_location'])
  if not old.get('dungeon_url'):fields.append('verified_dungeon_link')
  if not (imported or {}).get('drops') and not old.get('drops'):fields.append('boss_drop_associations')
  scoped=(imported or {}).get('shared_instance_scope',[])
  if scoped:fields.append('individual_wing_association')
  missing_quests=[]
  for q in quests:
   absent=[]
   if q.get('name','').startswith(('Quest #','Catena di quest #')):absent.append('English_name')
   if not q.get('series_url') and not q.get('first_quest_url') and not q.get('url'):absent.append('verified_player_link')
   if q.get('faction_verified') is not True:absent.append('faction')
   if not q.get('pickup_location') and not q.get('pickup'):absent.append('displayable_pickup_location')
   if not q.get('turnin_location') and not q.get('turnin'):absent.append('turnin_location')
   if q.get('pickup') and not q['pickup'].get('coordinates'):absent.append('pickup_coordinates')
   if absent:missing_quests.append({'ids':q.get('quest_ids',[q.get('id')]),'name':q.get('name'),'fields':absent,'pickup_npc_ids':q.get('pickup_npc_ids',[]),'reason':'some structured pickup IDs/coordinates exist upstream but old renderer does not display them; turnin absent from importer'})
  dungeon_rows.append({'entity':'dungeon','id':d['id'],'name':d['name'],'imported_bosses':len((imported or {}).get('bosses',[])),'imported_quests':len((imported or {}).get('quests',[])),'retained_bosses':len(old.get('bosses',[])),'retained_quest_rows':len(oldquests),'retained_quest_ids':len(covered),'rendered_boss_rows':len(bosses),'quest_ids_union':len(covered|{q['id'] for q in (imported or {}).get('quests',[])}),'missing_fields':fields,'shared_scope':scoped,'reason':'source scope absent from pinned archives' if not imported else 'partial fields and/or generation/display gap','quest_gaps':missing_quests})
 # Real observed knowledge with deterministic unknown prices; NOT account preference or live price evidence.
 recommendations=node("const fs=require('fs'),g=require('./web/growth.js'),s=JSON.parse(fs.readFileSync("+json.dumps(str(snapshot))+"));let out=[];for(const m of s.members)for(const p of [...m.primary_professions,...m.secondary_professions]){const path='reference/professions/'+p.id+'.json';if(!fs.existsSync(path)||!Number.isInteger(p.current)||p.current>=p.max)continue;g.install(JSON.parse(fs.readFileSync(path)));const k=g.knowledge(m,s.craftables),to=Math.min(p.max,p.current+10),plan=g.plan(p.current,to,k,[],p.id);out.push({character_id:String(m.id),profession_id:p.id,from:p.current,to,gaps:plan.gaps,recipes:plan.steps.map(s=>s.recipe.id)})}console.log(JSON.stringify(out))")
 def icon_status(item):
  if not item:return 'not_applicable_no_output_item'
  mapping=guides.get('item_icons',{}).get(str(item)) or site.get('item_icons',{}).get(str(item))
  if not mapping:return 'unavailable_mapping; named fallback intentional'
  url=mapping.get('url','')
  if url==f'assets/game/item-{item}.jpg' and (ROOT/'web'/url).exists():return 'verified_local_mapping_and_file; browser_decode_not_claimed'
  if re.fullmatch(r'https://render\.worldofwarcraft\.com/forever-eu/icons/56/\d+\.jpg',url):return 'allowed_source_mapping; live_response_or_decode_unverified'
  return 'mapping_rejected_by_renderer; visible fallback'
 recommended=[]
 for rid in sorted({i for r in recommendations for i in r['recipes']}|{7999,4293}):
  r=recipes[rid];learning=r.get('learning',{});item=r.get('item_id');local=guides.get('item_icons',guides.get('items',{}))
  icon=(site.get('item_icons',{}).get(str(item)) or local.get(str(item))) if item else None
  recommended.append({'entity':'recipe','id':rid,'name':r['name'],'spell_id':r.get('spell_id'),'item_id':item,'recommended_in_unknown_price_fixture':any(rid in x['recipes'] for x in recommendations),'missing_fields':[k for k,ok in [('verified_learning_rank',r.get('learn_skill') is not None),('trainer_or_vendor',learning.get('verified')),('fee',learning.get('fee_verified')),('output_icon',icon)] if not ok],'icon_status':icon_status(item),'reagent_icons':[{'id':m['id'],'name':m['name'],'status':icon_status(m['id'])} for m in r['materials']],'learning':learning})
 ench=[{'recipe_id':r['id'],'name':r['name'],'spell_id':r.get('spell_id'),'model_start':r.get('model_start'),'learn_skill':r.get('learn_skill'),'mapping':r['mapping'],'eligible':r['planner_eligible'],'reason':'conservative model starts at yellow because native orange=1 sentinel and learning rank excluded as borrowed' if r.get('spell_id') and r.get('model_start',0)>65 else 'no non-item crosswalk / output identity'} for r in recipes.values() if r['profession_id']==333 and (r['id'] in (7999,4293) or ('model_start' in r and r['model_start']<=75 and r.get('grey',0)>65))]
 candidates=[]
 for n in native:
  bands=n.get('difficulty') or []
  if n['profession_id']!=333 or len(bands)!=4 or bands[1]>115 or bands[3]<=65:continue
  matches=[r for r in recipes.values() if r['profession_id']==333 and r['name']==n['name'] and sorted([m['id'],m['quantity']] for m in r['materials'])==n['materials']]
  if not matches:continue
  candidates.append({'entity':'native_ability','spell_id':n['spell_id'],'name':n['name'],'native_thresholds':bands,'native_learning_rank':n['learn_skill'],'candidate_api_ids_not_authoritative':[r['id'] for r in matches],'current_recipe_states':[{'recipe_id':r['id'],'mapping':r['mapping'],'eligible':r['planner_eligible'],'model_start':r.get('model_start'),'learn_skill':r.get('learn_skill')} for r in matches],'reason':'candidate comparison only; unknown borrowed rank/output identity cannot establish an eligible route or character knowledge'})
 return {'base':'9265a6c368f94846c7618132e5a2d62a11236032','acquisition_sha256':hashlib.sha256(Path(acquired).read_bytes()).hexdigest(),'counts':manifest['counts'],'snapshot_observed_recipes':len(known),'snapshot_visible_craftables':len(visible),'enchanting_65_75':ench,'enchanting_native_candidates':candidates,'unresolved_mappings':mappings,'failed_acquisition':failures,'dungeons':dungeon_rows,'reference_recommendations_unknown_prices':recommendations,'recommended_recipe_gaps':recommended,'summary':{'unresolved':len(mappings),'unresolved_visible':sum(x['visible_craftable'] for x in mappings),'unresolved_observed':sum(bool(x['observed_knowledge']) for x in mappings),'failed_visible':sum(x['visible_craftable'] for x in failures),'failed_observed':sum(bool(x['observed_knowledge']) for x in failures),'recommended_recipes':sum(r['recommended_in_unknown_price_fixture'] for r in recommended),'priority_recipe_records_included':len(recommended),'missing_dungeons':[x['id'] for x in dungeon_rows if not x['rendered_boss_rows'] and not x['quest_ids_union']]}}
if __name__=='__main__':
 p=argparse.ArgumentParser(description=__doc__);p.add_argument('--acquired',type=Path,required=True);p.add_argument('--snapshot',type=Path,required=True);p.add_argument('--out',type=Path,required=True);a=p.parse_args();result=audit(a.acquired,a.snapshot);a.out.parent.mkdir(parents=True,exist_ok=True);a.out.write_text(json.dumps(result,ensure_ascii=False,sort_keys=True,separators=(',',':'))+'\n',encoding='utf-8');print(json.dumps(result['summary']))
