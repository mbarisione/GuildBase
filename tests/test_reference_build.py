import copy,json,unittest
from scripts.build import project_snapshot
class ReferenceBuildTests(unittest.TestCase):
 def sample(self):
  return {"members":[{"id":"guild-id","freshness":{"professions":"2026-12-01T10:00:00Z"}}],"craftables":[{"recipe_id":1,"profession_id":164,"name":"Fixture","crafters":[{"id":"guild-id"}],"crafted_item":{"id":2,"name":"Fixture","combat_stats_observed_at":"2026-12-01T10:00:00Z","combat_stats_checked_at":"2026-12-02T10:00:00Z"},"reagents":[{"item_id":3,"quantity":2}]}]}
 def test_projection_preserves_membership_and_observations_without_changing_collector_state(self):
  source=self.sample();before=copy.deepcopy(source);dashboard,body,stamp=project_snapshot(source);self.assertEqual(source,before);self.assertEqual(dashboard['members'],source['members']);self.assertEqual(dashboard['craftables'][0]['crafters'],source['craftables'][0]['crafters']);self.assertEqual(dashboard['craftables'][0]['crafted_item']['combat_stats_observed_at'],'2026-12-01T10:00:00Z');definition=json.loads(body)['recipes'][0];self.assertNotIn('crafters',definition);self.assertNotIn('combat_stats_checked_at',definition['crafted_item']);self.assertEqual(definition['reagents'][0]['quantity'],2)
 def test_check_only_or_membership_changes_reuse_reference_version_but_definition_changes_invalidate(self):
  source=self.sample();_,_,first=project_snapshot(source);source['craftables'][0]['crafted_item']['combat_stats_checked_at']='2026-12-03T10:00:00Z';source['craftables'][0]['crafters']=[];_,_,same=project_snapshot(source);self.assertEqual(first,same);source['craftables'][0]['reagents'][0]['quantity']=3;_,_,corrected=project_snapshot(source);self.assertNotEqual(first,corrected)
 def test_unknown_quantities_are_not_changed_to_zero(self):
  source=self.sample();source['craftables'][0]['reagents'][0]['quantity']=None;_,body,_=project_snapshot(source);self.assertIsNone(json.loads(body)['recipes'][0]['reagents'][0]['quantity'])
