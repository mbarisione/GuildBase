import unittest
from collector.collect import equipment_list, public_equipped_details
class CandidateEquipmentTests(unittest.TestCase):
 def test_instance_values_override_cached_definition_without_inventing_item_level(self):
  item=equipment_list({'equipped_items':[{'slot':{'type':'HEAD'},'item':{'id':1},'name':'Fixture','armor':{'value':12},'level':{'value':29},'requirements':{'level':{'value':24}},'stats':[{'type':{'name':'Stamina'},'value':3}],'spells':[{'description':'Equip: Test effect'}]}]})[0]
  state={'craftable_item_details':{'1':{'armor':40,'item_level':100,'stats':[{'name':'Strength','value':2}]}}}
  result=public_equipped_details(item,state);self.assertEqual(result['armor'],12);self.assertEqual(result['item_level'],29);self.assertEqual(result['required_level'],24);self.assertEqual(result['effects'],['Equip: Test effect']);self.assertEqual(result['stats'][0]['name'],'Stamina')
  self.assertNotIn('item_level',public_equipped_details({'item_id':1},state))
