import copy,json,unittest,tempfile
from pathlib import Path
import reference_overrides as overrides
ROOT=Path(__file__).resolve().parents[1]
class VerifiedOverrides(unittest.TestCase):
 def setUp(self):
  self.data,_=overrides.load(ROOT/'reference/verified-overrides.json')
  expected=self.data['recipes'][0]['expected'];self.row={**copy.deepcopy(expected),'id':7999,'planner_eligible':True,'materials':[{'id':i,'quantity':q} for i,q in expected['materials']]}
 def test_valid_identity_preserves_id_mapping_and_quantity(self):
  overrides.recipes([self.row],self.data);self.assertEqual(self.row['id'],7999);self.assertEqual(self.row['mapping'],'derived_exact');self.assertEqual(self.row['yield'],1);self.assertEqual(self.row['model_start'],10)
 def test_identity_reagent_and_quantity_drift_fail_closed(self):
  for key in ['spell_id','item_id','yield']:
   row=copy.deepcopy(self.row);row[key]+=1
   with self.assertRaises(AssertionError):overrides.recipes([row],self.data)
  row=copy.deepcopy(self.row);row['materials'][0]['quantity']=2
  with self.assertRaises(AssertionError):overrides.recipes([row],self.data)
 def test_upstream_dungeon_or_npc_conflict_is_not_silently_overwritten(self):
  with self.assertRaises(AssertionError):overrides.dungeons({'the-drowned-city':{}},{},self.data)
  with self.assertRaises(AssertionError):overrides.dungeons({}, {'733':{'name':'Different NPC'}},self.data)

 def test_authored_supplement_hash_is_line_ending_stable(self):
  raw=(ROOT/'reference/verified-overrides.json').read_bytes().replace(b'\r\n',b'\n')
  with tempfile.TemporaryDirectory() as directory:
   lf=Path(directory)/'lf.json';crlf=Path(directory)/'crlf.json'
   lf.write_bytes(raw);crlf.write_bytes(raw.replace(b'\n',b'\r\n'))
   self.assertEqual(overrides.load(lf),overrides.load(crlf))
