"""Focused offline/archive and acquisition-budget regressions; no network."""
import hashlib,json,tempfile,unittest,sys
from pathlib import Path
from unittest.mock import patch
from acquire_archive import Acquire,PINS
from archive_lua import packed,table
ROOT=Path(__file__).resolve().parents[1]
def read(path):return json.loads((ROOT/path).read_text(encoding="utf-8"))
class ArchiveTests(unittest.TestCase):
 def test_literal_decoder_handles_nil_and_name_only_records(self):
  self.assertEqual(packed('R(1,"Name") R(2,nil,[[id=2]])')[2]['id'],2)
  with self.assertRaises(ValueError):packed('R(1,unsupported())')
 def test_cache_hash_and_limits_prevent_unapproved_get(self):
  with tempfile.TemporaryDirectory() as tmp:
   root=Path(tmp);file=root/'norgannondb/data/info.lua';file.parent.mkdir(parents=True);file.write_bytes(b'cached')
   state={'pins':PINS,'gets':150,'bytes':249999999,'started':0,'entries':{'norgannondb/data/info.lua':{'sha256':hashlib.sha256(b'cached').hexdigest()}}}
   (root/'acquisition.json').write_text(json.dumps(state),encoding='utf-8')
   a=Acquire(root)
   with patch('urllib.request.urlopen') as get:
    self.assertEqual(a.get('norgannondb','data/info.lua'),file)
    with self.assertRaises(RuntimeError):a.get('norgannondb','data/world.lua')
    with self.assertRaises(ValueError):a.get('eg-link','data/beta/1.0/trainers.json')
    with self.assertRaises(ValueError):a.get('norgannondb','anything.zip')
    file.write_bytes(b'changed')
    with self.assertRaises(RuntimeError):a.get('norgannondb','data/info.lua')
    get.assert_not_called()
 def test_complete_source_ledger_and_normalized_counts(self):
  m=read('reference/archive/manifest.json');self.assertEqual(m['acquisition']['gets'],76);self.assertLess(m['acquisition']['bytes'],250000000)
  self.assertTrue(all(v['sha256'] and v['source_version'] and v['bytes']<80000000 for v in m['raw_files'].values()))
  for file,key in [('recipes','recipes'),('npcs','npcs'),('items','items'),('quests','quests'),('learning','learning_edges')]:self.assertEqual(len(read('reference/archive/'+file+'.json')),m['counts'][key])
 def test_wand_full_chain_and_unknown_coordinate(self):
  r=read('reference/archive/recipes.json')['14293'];self.assertEqual(r['blizzard_recipe_id'],7999);self.assertEqual(r['output']['quantity'],1)
  self.assertEqual(r['reagents'],[{'item_id':4470,'quantity':1},{'item_id':10938,'quantity':1}])
  edge=read('reference/archive/learning.json')['14293:trainer:257020'];self.assertEqual(edge['observations'][-1]['costs']['copper'],50)
  npc=read('reference/archive/npcs.json')['257020'];self.assertEqual(npc['name'],'Nasalanna Windsinger');self.assertEqual(npc['locations'][0]['zone'],'Zephras Isle');self.assertEqual(npc['locations'][0]['evidence']['status'],'classic_inherited');self.assertEqual(npc['locations'][0]['x'],43.24)
  self.assertTrue(any(not n.get('locations') for n in read('reference/archive/npcs.json').values()))
 def test_no_invented_recipe_binding_or_output(self):
  p=read('reference/professions/333.json');row=next(r for r in p['recipes'] if r['id']==4293);self.assertIsNone(row.get('spell_id'));self.assertFalse(row['planner_eligible'])
  cross=read('reference/archive/crosswalk.json');native=read('reference/archive/recipes.json');lib={r['spell_id']:r for r in read('reference/native-abilities.json')['records']}
  pairs=set()
  for row in cross:
   self.assertNotIn((row['recipe_id'],row['spell_id']),pairs);pairs.add((row['recipe_id'],row['spell_id']))
   if row['method']=='derived_effect_exact':
    n=native[str(row['spell_id'])];self.assertEqual(row['proof']['name'],n['name']);self.assertEqual(sorted(row['proof']['reagents']),sorted(lib[row['spell_id']]['materials']));self.assertEqual(n['output']['kind'],'enchantment');self.assertIsNone(n['output']['quantity'])
 def test_dungeon_identity_scopes_and_conflicting_boss_retained(self):
  c=read('reference/archive/dungeon-coverage.json');self.assertEqual(len(c),35);self.assertTrue(all(d['source_key'] for d in c))
  self.assertTrue(next(d for d in c if d['id']=='stratholme-live')['shared_scope'])
  for id in ['dire-maul-east','lower-blackrock-spire','scarlet-monastery-library']:self.assertFalse(next(d for d in c if d['id']==id)['shared_scope'])
  conflicts=read('reference/archive/conflicts.json');self.assertTrue(any(c['retained_npc_id']==270884 and c['candidate_npc_id']==260042 for c in conflicts))
 def test_inherited_and_forever_evidence_remain_distinct(self):
  learning=read('reference/archive/learning.json');seen={o['evidence']['status'] for e in learning.values() for o in e['observations']};self.assertTrue({'classic_inherited','forever_verified'}<=seen)
  self.assertTrue(any(isinstance(o['costs'],list) and any(str(c['standing'])=='6' for c in o['costs']) for e in learning.values() for o in e['observations']))
if __name__=='__main__':unittest.main()
