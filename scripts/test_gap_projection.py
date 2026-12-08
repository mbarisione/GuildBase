import json,unittest,sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from scripts.build import project_snapshot
class GapProjectionTests(unittest.TestCase):
 def test_snapshot_only_recipe_output_keeps_its_static_item_metadata(self):
  source={'craftables':[{'recipe_id':2387,'profession_id':197,'crafted_item':{'id':4316,'name':'Heavy Woolen Pants'},'crafters':[{'id':'fixture'}]}]}
  result,feature,stamp=project_snapshot(source);data=json.loads(feature)
  self.assertTrue(data['items']['4316']['icon']['url']);self.assertEqual(result['craftables'][0]['crafters'],source['craftables'][0]['crafters']);self.assertEqual(data['recipes'][0]['crafted_item']['id'],4316)
if __name__=='__main__':unittest.main()
